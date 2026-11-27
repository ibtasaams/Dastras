/**
 * Request payment (S23) → Release (S16) → payout (§5, §16.1, §18).
 * There is no automatic release (§16.1): the Customer releases, Support chases if they don't.
 */
import { sql } from 'kysely';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import {
  SYSTEM,
  createPayment,
  createPayout,
  transitionHold,
  transitionPayment,
  transitionPayout,
  transitionTask,
  type Trx,
} from '../../core/state';
import { Accounts, bonusEntry, owed, payoutEntry, post, releaseEntry, serviceFee } from './ledger';
import { MockWallet } from './mock-wallet';
import { systemMessage } from './accept';

async function conversationFor(trx: Trx, a: string, b: string): Promise<string | null> {
  const [low, high] = a < b ? [a, b] : [b, a];
  const c = await trx
    .selectFrom('conversations')
    .select('id')
    .where('user_low', '=', low)
    .where('user_high', '=', high)
    .executeTakeFirst();
  return c?.id ?? null;
}

export async function requestPayment(
  db: DB,
  taskId: string,
  taskerId: string,
  photos: string[],
): Promise<void> {
  for (const u of photos) {
    if (!/^https?:\/\/[^/]+\/uploads\//.test(u))
      throw new DomainError('BAD_PHOTO', 'Upload photos through Dastras.', 422);
  }
  await db.transaction().execute(async (trx) => {
    const task = await trx
      .selectFrom('tasks')
      .selectAll()
      .where('id', '=', taskId)
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found', 404);
    if (task.tasker_id !== taskerId)
      throw new DomainError('FORBIDDEN', 'Only the assigned Tasker can request payment.', 403);
    await transitionTask(trx, taskId, 'request_payment', { id: taskerId, role: 'tasker' });
    if (photos.length) {
      await trx
        .insertInto('task_attachments')
        .values(
          photos.map((url) => ({
            task_id: taskId,
            url,
            kind: 'completion_proof' as const,
            uploaded_by: taskerId,
          })),
        )
        .execute();
    }
    const conv = await conversationFor(trx, task.owner_id, taskerId);
    if (conv)
      await systemMessage(
        trx,
        conv,
        taskId,
        'Payment requested. Check the work, then release the payment.',
      );
    await enqueue(trx, 'payment.requested', { taskId, ownerId: task.owner_id, taskerId });
  });
}

/** S23 "Remind" — at most once per 24 h (rate-limited by the caller through KV). */
export async function remindToRelease(db: DB, taskId: string, taskerId: string): Promise<void> {
  const task = await db
    .selectFrom('tasks')
    .select(['owner_id', 'tasker_id', 'status'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!task || task.tasker_id !== taskerId)
    throw new DomainError('FORBIDDEN', 'Only the assigned Tasker can send a reminder.', 403);
  if (task.status !== 'COMPLETED')
    throw new DomainError('NOT_COMPLETED', 'Request payment first.', 409);
  await enqueue(db, 'payment.requested', {
    taskId,
    ownerId: task.owner_id,
    taskerId,
    reminder: true,
  });
}

export interface ReleaseResult {
  taskId: string;
  status: 'CLOSED';
  released: number;
  serviceFee: number;
  taskerReceives: number;
  bonus: number;
}

export async function releasePayment(
  db: DB,
  taskId: string,
  ownerId: string,
  bonusRupees: number,
): Promise<ReleaseResult> {
  return db.transaction().execute(async (trx) => {
    const task = await trx
      .selectFrom('tasks')
      .selectAll()
      .where('id', '=', taskId)
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found', 404);
    if (task.owner_id !== ownerId)
      throw new DomainError('FORBIDDEN', 'Only the task owner can release payment.', 403);
    if (task.status === 'CLOSED')
      throw new DomainError('ALREADY_RELEASED', 'This payment was already released.', 409);
    if (task.status === 'DISPUTED')
      throw new DomainError('DISPUTED', 'Payment is frozen while a dispute is open.', 409);
    if (task.status !== 'COMPLETED') {
      throw new DomainError(
        'NOT_COMPLETED',
        'You can release payment once the Tasker requests it.',
        409,
      );
    }
    const taskerId = task.tasker_id!;
    const held = await owed(trx, Accounts.held(taskId));
    const rate = task.tasker_fee_rate!;
    const fee = serviceFee(held, rate);
    const bonus = bonusRupees * 100;

    if (bonus > 0) {
      const key = `bonus:${taskId}`;
      const payment = await createPayment(
        trx,
        {
          task_id: taskId,
          payer_id: ownerId,
          purpose: 'bonus',
          amount: bonus,
          idempotency_key: key,
        },
        SYSTEM,
      );
      const pay = await new MockWallet(trx).charge(ownerId, bonus, key);
      if (!pay.ok)
        throw new DomainError('PAYMENT_FAILED', pay.failureMessage ?? 'Bonus payment failed.', 402);
      await transitionPayment(trx, payment.id, 'succeed', SYSTEM, {
        set: { provider_ref: pay.providerRef },
      });
      await post(trx, bonusEntry({ taskId, taskerId, bonus }));
    }

    // §18 entry 2 at the LOCKED rate, on everything held (price + any increases).
    await post(
      trx,
      releaseEntry({
        taskId,
        taskerId,
        held,
        rateBps: rate,
        connectionFee: task.connection_fee ?? 0,
      }),
    );
    await transitionHold(trx, taskId, 'release', SYSTEM, { data: { held, fee, bonus } });
    await transitionTask(
      trx,
      taskId,
      'release',
      { id: ownerId, role: 'owner' },
      { data: { held, fee, bonus } },
    );

    // Tier window (§19.2): the released task price counts toward the next 30 days.
    await trx
      .insertInto('earnings_events')
      .values({ tasker_id: taskerId, task_id: taskId, amount: held })
      .execute();

    // Stats + contacts (rebooking detection)
    const catKey = task.category_id ?? 'none';
    await sql`UPDATE user_stats SET tasks_completed = tasks_completed + 1,
                category_counts = jsonb_set(category_counts, ${`{${catKey}}`}::text[],
                  to_jsonb(COALESCE((category_counts->>${catKey})::int, 0) + 1))
              WHERE user_id = ${taskerId} AND role = 'tasker'`.execute(trx);
    await sql`UPDATE user_stats SET tasks_completed = tasks_completed + 1
              WHERE user_id = ${ownerId} AND role = 'customer'`.execute(trx);
    await trx
      .updateTable('contacts')
      .set({
        completed_tasks: sql`completed_tasks + 1`,
        last_task_id: taskId,
        updated_at: new Date(),
      })
      .where('customer_id', '=', ownerId)
      .where('tasker_id', '=', taskerId)
      .execute();

    const conv = await conversationFor(trx, ownerId, taskerId);
    if (conv)
      await systemMessage(trx, conv, taskId, 'Payment released. Please leave each other a review.');
    await enqueue(trx, 'payment.released', { taskId, ownerId, taskerId, net: held - fee + bonus });

    return {
      taskId,
      status: 'CLOSED',
      released: held,
      serviceFee: fee,
      taskerReceives: held - fee + bonus,
      bonus,
    };
  });
}

/**
 * Payouts (§20 payout.batch; POST /admin/payouts/run for the demo).
 * Pays each positive tasker:payable balance. Taskers without an approved ID get a HELD_ID payout
 * instead (Airtasker rule: ID before first payout); verification approval releases it.
 */
export async function runPayouts(
  db: DB,
): Promise<{ sent: number; heldForId: number; total: number }> {
  const balances = await sql<{ code: string; owed: number }>`
    SELECT account_code AS code, -SUM(amount)::bigint AS owed
    FROM ledger_lines WHERE account_code LIKE 'tasker:%:payable'
    GROUP BY account_code HAVING -SUM(amount) > 0`.execute(db);

  let sent = 0;
  let heldForId = 0;
  let total = 0;

  // 1) Payouts already SCHEDULED (e.g. released by an ID approval) go out first.
  const scheduled = await db
    .selectFrom('payouts')
    .select(['id', 'tasker_id', 'amount'])
    .where('status', '=', 'SCHEDULED')
    .execute();
  for (const p of scheduled) {
    await db.transaction().execute(async (trx) => {
      const res = await new MockWallet(trx).payout(p.tasker_id, p.amount, `payout:${p.id}`);
      if (!res.ok) {
        await transitionPayout(trx, p.id, 'fail', SYSTEM, {
          set: { failure_reason: res.failureMessage ?? 'failed' },
        });
        return;
      }
      await post(trx, payoutEntry({ payoutId: p.id, taskerId: p.tasker_id, amount: p.amount }));
      await transitionPayout(trx, p.id, 'send', SYSTEM, { set: { provider_ref: res.providerRef } });
      sent++;
      total += p.amount;
    });
  }

  // 2) New positive balances.
  for (const b of balances.rows) {
    const taskerId = b.code.split(':')[1]!;
    await db.transaction().execute(async (trx) => {
      await sql`SELECT pg_advisory_xact_lock(hashtext(${'payout:' + taskerId}))`.execute(trx);
      const pending = await trx
        .selectFrom('payouts')
        .select(sql<string>`COALESCE(SUM(amount), 0)`.as('s'))
        .where('tasker_id', '=', taskerId)
        .where('status', 'in', ['SCHEDULED', 'HELD_ID', 'HELD'])
        .executeTakeFirstOrThrow();
      const due = (await owed(trx, Accounts.payable(taskerId))) - Number(pending.s);
      if (due <= 0) return;

      const verified = await trx
        .selectFrom('tasker_profiles')
        .select('id_verified')
        .where('user_id', '=', taskerId)
        .executeTakeFirst();
      if (!verified?.id_verified) {
        await createPayout(trx, 'hold_for_id', { tasker_id: taskerId, amount: due }, SYSTEM);
        heldForId++;
        return;
      }
      const payout = await createPayout(
        trx,
        'schedule',
        { tasker_id: taskerId, amount: due },
        SYSTEM,
      );
      const res = await new MockWallet(trx).payout(taskerId, due, `payout:${payout.id}`);
      if (!res.ok) {
        await transitionPayout(trx, payout.id, 'fail', SYSTEM, {
          set: { failure_reason: res.failureMessage ?? 'failed' },
        });
        return;
      }
      await post(trx, payoutEntry({ payoutId: payout.id, taskerId, amount: due }));
      await transitionPayout(trx, payout.id, 'send', SYSTEM, {
        set: { provider_ref: res.providerRef },
      });
      sent++;
      total += due;
    });
  }
  return { sent, heldForId, total };
}
