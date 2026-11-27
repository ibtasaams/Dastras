/**
 * §19.5 Accepting an offer: the most important transaction.
 * Two things must never happen: two Taskers assigned to one task, or a Customer charged twice.
 *   - Row locks (SELECT … FOR UPDATE on task + offer) serialise concurrent accepts.
 *   - The HTTP layer's Idempotency-Key makes retries replay instead of re-running.
 *   - The wallet charge, ledger entry and every status change share ONE transaction: if the
 *     payment fails, nothing changes (402).
 */
import { sql } from 'kysely';
import type { AcceptQuote, AcceptResult } from '@dastras/shared';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import {
  SYSTEM,
  createHold,
  createPayment,
  transitionHold,
  transitionOffer,
  transitionPayment,
  transitionTask,
  type Trx,
} from '../../core/state';
import { displayName } from '../users/serialize';
import { connectionFeeFor, loadFeeRules, serviceRate, type FeeRuleSet } from './fees';
import { acceptEntry, Accounts, owed, post } from './ledger';
import { MockWallet } from './mock-wallet';

async function hasActiveMembership(trx: Trx | DB, userId: string): Promise<boolean> {
  const m = await trx
    .selectFrom('memberships')
    .select('id')
    .where('user_id', '=', userId)
    .where('starts_at', '<=', new Date())
    .where('ends_at', '>', new Date())
    .executeTakeFirst();
  return !!m;
}

async function feesFor(
  trx: Trx | DB,
  rules: FeeRuleSet,
  task: { is_rebooking: boolean; owner_id: string },
  amount: number,
) {
  return connectionFeeFor(rules, amount, {
    isMember: await hasActiveMembership(trx, task.owner_id),
    isRebooking: task.is_rebooking,
  });
}

/** S14: price + connection fee + what credits and wallet are available, before paying. */
export async function acceptQuote(
  db: DB,
  taskId: string,
  offerId: string,
  ownerId: string,
): Promise<AcceptQuote> {
  const row = await db
    .selectFrom('offers as o')
    .innerJoin('tasks as t', 't.id', 'o.task_id')
    .innerJoin('users as u', 'u.id', 'o.tasker_id')
    .select([
      'o.id',
      'o.amount',
      'o.status',
      'o.expires_at',
      't.owner_id',
      't.status as task_status',
      't.is_rebooking',
      'u.id as tasker_id',
      'u.first_name',
      'u.last_name',
      'u.avatar_url',
    ])
    .where('o.id', '=', offerId)
    .where('o.task_id', '=', taskId)
    .executeTakeFirst();
  if (!row || row.owner_id !== ownerId) throw new DomainError('NOT_FOUND', 'Offer not found', 404);
  const rules = await loadFeeRules(db);
  const fee = await feesFor(
    db,
    rules,
    { is_rebooking: row.is_rebooking, owner_id: ownerId },
    row.amount,
  );
  return {
    offerId,
    tasker: {
      id: row.tasker_id,
      displayName: displayName(row.first_name, row.last_name),
      avatarUrl: row.avatar_url,
    },
    price: row.amount,
    connectionFee: fee,
    total: row.amount + fee,
    creditsAvailable: Math.max(0, await owed(db, Accounts.credit(ownerId))),
    walletBalance: await new MockWallet(db).balance(ownerId),
    feeRuleVersion: rules.version,
  };
}

async function findOrCreateConversation(trx: Trx, a: string, b: string): Promise<string> {
  const [low, high] = a < b ? [a, b] : [b, a];
  const row = await trx
    .insertInto('conversations')
    .values({ user_low: low, user_high: high, last_message_at: new Date() })
    .onConflict((oc) =>
      oc.columns(['user_low', 'user_high']).doUpdateSet({ last_message_at: new Date() }),
    )
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
}

export async function systemMessage(
  trx: Trx,
  conversationId: string,
  taskId: string,
  body: string,
): Promise<void> {
  await trx
    .insertInto('messages')
    .values({ conversation_id: conversationId, task_id: taskId, kind: 'system', body })
    .execute();
  await trx
    .updateTable('conversations')
    .set({ last_message_at: new Date() })
    .where('id', '=', conversationId)
    .execute();
}

export async function acceptOffer(
  db: DB,
  p: { taskId: string; offerId: string; ownerId: string; useCredits: boolean },
): Promise<AcceptResult> {
  return db.transaction().execute(async (trx) => {
    // ── lock task + offer (FOR UPDATE) ──
    const task = await trx
      .selectFrom('tasks')
      .selectAll()
      .where('id', '=', p.taskId)
      .forUpdate()
      .executeTakeFirst();
    if (!task) throw new DomainError('NOT_FOUND', 'Task not found', 404);
    const offer = await trx
      .selectFrom('offers')
      .selectAll()
      .where('id', '=', p.offerId)
      .forUpdate()
      .executeTakeFirst();

    // ── assertions ──
    if (task.owner_id !== p.ownerId)
      throw new DomainError('FORBIDDEN', 'Only the task owner can accept offers.', 403);
    if (task.status !== 'OPEN')
      throw new DomainError('TASK_NOT_OPEN', 'This task has already been assigned or closed.', 409);
    if (!offer || offer.task_id !== task.id)
      throw new DomainError('NOT_FOUND', 'Offer not found', 404);
    if (offer.status !== 'PENDING')
      throw new DomainError('OFFER_NOT_PENDING', 'This offer can no longer be accepted.', 409);
    if (offer.expires_at && offer.expires_at <= new Date()) {
      throw new DomainError(
        'OFFER_EXPIRED',
        'This offer has expired. Ask the Tasker to extend it.',
        409,
      );
    }

    // ── fees, locked at assignment ──
    const rules = await loadFeeRules(trx);
    const fee = await feesFor(trx, rules, task, offer.amount);
    const rate = await serviceRate(trx, rules, offer.tasker_id, offer.amount, {
      isRebooking: task.is_rebooking,
    });

    // ── credits first, then the wallet for the rest ──
    const credits = p.useCredits ? Math.max(0, await owed(trx, Accounts.credit(p.ownerId))) : 0;
    const creditsUsed = Math.min(credits, offer.amount + fee);
    const charge = offer.amount + fee - creditsUsed;
    const key = `accept:${task.id}`;

    const payment = await createPayment(
      trx,
      {
        task_id: task.id,
        payer_id: p.ownerId,
        purpose: 'task',
        amount: charge,
        fee_amount: fee,
        credits_used: creditsUsed,
        idempotency_key: key,
      },
      SYSTEM,
    );
    await createHold(trx, task.id, offer.amount, SYSTEM);

    const pay = await new MockWallet(trx).charge(p.ownerId, charge, key);
    if (!pay.ok) {
      // Throwing rolls back the payment row, hold and everything else: nothing changed.
      throw new DomainError('PAYMENT_FAILED', pay.failureMessage ?? 'Payment failed.', 402, {
        code: pay.failureCode,
      });
    }
    await transitionPayment(trx, payment.id, 'succeed', SYSTEM, {
      set: { provider_ref: pay.providerRef },
    });

    // ── ledger entry 1 (§18): cash + credits → held + deferred fee ──
    await post(
      trx,
      acceptEntry({
        taskId: task.id,
        customerId: p.ownerId,
        price: offer.amount,
        connectionFee: fee,
        creditsUsed,
      }),
    );
    await transitionHold(trx, task.id, 'provider_confirms', SYSTEM);

    // ── offers: chosen → ACCEPTED, the rest → NOT_SELECTED ──
    await transitionOffer(trx, offer.id, 'accept', { id: p.ownerId, role: 'owner' });
    const others = await trx
      .selectFrom('offers')
      .select(['id', 'tasker_id'])
      .where('task_id', '=', task.id)
      .where('id', '!=', offer.id)
      .where('status', 'in', ['PENDING', 'EXPIRED'])
      .execute();
    for (const o of others) await transitionOffer(trx, o.id, 'not_selected', SYSTEM);

    // ── task → ASSIGNED with the locked fees ──
    await transitionTask(
      trx,
      task.id,
      'accept_offer',
      { id: p.ownerId, role: 'owner' },
      {
        set: {
          tasker_id: offer.tasker_id,
          assigned_offer_id: offer.id,
          price_current: offer.amount,
          connection_fee: fee,
          tasker_fee_rate: rate.rateBps,
          fee_rule_version: rules.version,
        },
        data: { offerId: offer.id, charged: charge, creditsUsed, fee, rateBps: rate.rateBps },
      },
    );

    // ── conversation, contacts, stats, ML label ──
    const conversationId = await findOrCreateConversation(trx, p.ownerId, offer.tasker_id);
    await systemMessage(
      trx,
      conversationId,
      task.id,
      `Task assigned: “${task.title}”. Your payment is protected until you release it.`,
    );
    await trx
      .insertInto('contacts')
      .values({ customer_id: p.ownerId, tasker_id: offer.tasker_id, last_task_id: task.id })
      .onConflict((oc) =>
        oc
          .columns(['customer_id', 'tasker_id'])
          .doUpdateSet({ last_task_id: task.id, updated_at: new Date() }),
      )
      .execute();
    await trx
      .updateTable('user_stats')
      .set({ offers_won: sql`offers_won + 1` })
      .where('user_id', '=', offer.tasker_id)
      .where('role', '=', 'tasker')
      .execute();
    await sql`UPDATE offer_impressions SET chosen_offer_id = ${offer.id}
              WHERE id = (SELECT id FROM offer_impressions WHERE task_id = ${task.id} ORDER BY created_at DESC LIMIT 1)`.execute(
      trx,
    );

    // ── side effects via the outbox ──
    await enqueue(trx, 'task.assigned', {
      taskId: task.id,
      ownerId: p.ownerId,
      taskerId: offer.tasker_id,
      offerId: offer.id,
      conversationId,
    });
    if (others.length) {
      await enqueue(trx, 'task.assigned_to_other', {
        taskId: task.id,
        taskerIds: others.map((o) => o.tasker_id),
      });
    }

    const tasker = await trx
      .selectFrom('users')
      .select(['first_name', 'last_name'])
      .where('id', '=', offer.tasker_id)
      .executeTakeFirstOrThrow();
    return {
      taskId: task.id,
      status: 'ASSIGNED',
      taskerId: offer.tasker_id,
      taskerName: displayName(tasker.first_name, tasker.last_name),
      price: offer.amount,
      connectionFee: fee,
      creditsUsed,
      charged: charge,
    };
  });
}
