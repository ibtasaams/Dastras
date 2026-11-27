/**
 * Phase 8: post-assignment changes (§5 price changes, §6.1 cancellations, §16.4, §16.5, §18).
 *  S29 price increase · S30 reschedule · S31 cancellation request · A06 escalated cancellations.
 * Every status change goes through core/state; every money movement is a ledger entry.
 */
import { sql } from 'kysely';
import {
  CANCEL_REASON_LABELS,
  MAX_PRICE_INCREASES,
  formatRs,
  responsibleFor,
  type CancelReason,
  type CancellationDTO,
  type PriceIncreaseDTO,
  type RescheduleDTO,
  type Responsible,
  type TaskChanges,
} from '@dastras/shared';
import type { DB } from '../../db/client';
import type { Task } from '../../db/types';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { audit } from '../../core/audit';
import {
  SYSTEM,
  createCancellation,
  createPayment,
  createPriceChange,
  createReschedule,
  transitionCancellation,
  transitionHold,
  transitionPayment,
  transitionPriceChange,
  transitionReschedule,
  transitionTask,
  type Actor,
  type Trx,
} from '../../core/state';
import {
  Accounts,
  cancelCustomerResponsibleEntry,
  cancelNobodyEntry,
  cancelTaskerResponsibleEntry,
  owed,
  post,
  priceIncreaseEntry,
} from '../payments/ledger';
import { MockWallet } from '../payments/mock-wallet';
import { systemMessage } from '../payments/accept';

export const AUTO_ACCEPT_HOURS = 48;
type Side = 'customer' | 'tasker';

// ───────────── helpers ─────────────

async function lockTask(trx: Trx, taskId: string): Promise<Task> {
  const t = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (!t) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  return t;
}

function sideOf(task: Task, userId: string): Side {
  if (task.owner_id === userId) return 'customer';
  if (task.tasker_id && task.tasker_id === userId) return 'tasker';
  throw new DomainError('FORBIDDEN', 'Only the Customer and the assigned Tasker can do this.', 403);
}

function otherId(task: Task, side: Side): string {
  return side === 'customer' ? task.tasker_id! : task.owner_id;
}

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

async function note(trx: Trx, task: Task, body: string): Promise<void> {
  if (!task.tasker_id) return;
  const conv = await conversationFor(trx, task.owner_id, task.tasker_id);
  if (conv) await systemMessage(trx, conv, task.id, body);
}

async function notify(
  trx: Trx,
  task: Task,
  recipientId: string,
  kind: string,
  title: string,
  body = '',
): Promise<void> {
  await enqueue(trx, 'task.change', { taskId: task.id, recipientId, kind, title, body });
}

function requireLive(task: Task): void {
  if (task.status === 'CLOSED')
    throw new DomainError('TASK_CLOSED', 'Payment was released, so nothing can change now.', 409);
  if (task.status === 'DISPUTED')
    throw new DomainError('DISPUTED', 'This task is in dispute. Our team will decide.', 409);
  if (task.status !== 'ASSIGNED' && task.status !== 'COMPLETED')
    throw new DomainError('NOT_ASSIGNED', 'This only works on an assigned task.', 409);
}

// ───────────── S29 price increase ─────────────

async function increasesUsed(trx: Trx | DB, taskId: string): Promise<number> {
  const r = await trx
    .selectFrom('price_change_requests')
    .select(sql<number>`count(*)::int`.as('n'))
    .where('task_id', '=', taskId)
    .where('status', 'in', ['PENDING', 'APPROVED'])
    .executeTakeFirstOrThrow();
  return r.n;
}

/** Charge the Customer for an increase and add it to the Protected Payment (§16.3 HELD → HELD). */
async function payIncrease(
  trx: Trx,
  task: Task,
  req: { id: string; amount_add: number },
): Promise<void> {
  const key = `price-increase:${req.id}`;
  const amount = req.amount_add;
  const payment = await createPayment(
    trx,
    {
      task_id: task.id,
      payer_id: task.owner_id,
      purpose: 'price_increase',
      amount,
      idempotency_key: key,
    },
    SYSTEM,
  );
  const charge = await new MockWallet(trx).charge(task.owner_id, amount, key);
  if (!charge.ok) {
    // Throwing rolls back the request, the payment row and everything else.
    throw new DomainError(
      'PAYMENT_FAILED',
      charge.failureMessage ?? 'The payment didn’t go through.',
      402,
    );
  }
  await transitionPayment(trx, payment.id, 'succeed', SYSTEM, {
    set: { provider_ref: charge.providerRef },
  });
  await post(
    trx,
    priceIncreaseEntry({ requestId: req.id, taskId: task.id, customerId: task.owner_id, amount }),
  );
  const hold = await trx
    .selectFrom('payment_holds')
    .select('amount')
    .where('task_id', '=', task.id)
    .executeTakeFirstOrThrow();
  await transitionHold(trx, task.id, 'price_increase_paid', SYSTEM, {
    set: { amount: hold.amount + amount },
    data: { amount, requestId: req.id },
  });
  await trx
    .updateTable('tasks')
    .set({
      price_current: (task.price_current ?? 0) + amount,
      price_increase_count: sql`price_increase_count + 1`,
    })
    .where('id', '=', task.id)
    .execute();
  await trx
    .updateTable('price_change_requests')
    .set({ payment_id: payment.id })
    .where('id', '=', req.id)
    .execute();
}

export async function requestPriceIncrease(
  db: DB,
  p: { taskId: string; userId: string; amountAdd: number; reason: string },
): Promise<{ id: string; status: string; newPrice: number | null }> {
  return db.transaction().execute(async (trx) => {
    const task = await lockTask(trx, p.taskId);
    const side = sideOf(task, p.userId);
    requireLive(task);
    if (side === 'tasker' && task.status === 'COMPLETED') {
      throw new DomainError(
        'AFTER_PAYMENT_REQUEST',
        'After requesting payment only the Customer can increase the price. Ask Support to undo the request first.',
        403,
      );
    }
    if ((await increasesUsed(trx, task.id)) >= MAX_PRICE_INCREASES) {
      throw new DomainError(
        'INCREASE_LIMIT',
        `A task can have at most ${MAX_PRICE_INCREASES} price increases.`,
        422,
      );
    }
    const amount = p.amountAdd * 100;
    const values = {
      task_id: task.id,
      requested_by: p.userId,
      requested_by_role: side,
      amount_add: amount,
      reason: p.reason,
    };
    const actor: Actor = { id: p.userId, role: 'requester' };

    if (side === 'customer') {
      const req = (await createPriceChange(trx, 'pay_now', values, actor)) as {
        id: string;
        amount_add: number;
      };
      await payIncrease(trx, task, req);
      await note(trx, task, `The Customer added ${formatRs(amount)} to the price: ${p.reason}`);
      await notify(
        trx,
        task,
        task.tasker_id!,
        'price.increased',
        `The price for ${task.title} went up by ${formatRs(amount)}`,
        p.reason,
      );
      return { id: req.id, status: 'APPROVED', newPrice: (task.price_current ?? 0) + amount };
    }

    const pending = await trx
      .selectFrom('price_change_requests')
      .select('id')
      .where('task_id', '=', task.id)
      .where('status', '=', 'PENDING')
      .executeTakeFirst();
    if (pending)
      throw new DomainError('ALREADY_PENDING', 'You already have a price request waiting.', 409);
    const req = (await createPriceChange(trx, 'request', values, actor)) as { id: string };
    await note(trx, task, `The Tasker asked to add ${formatRs(amount)}: ${p.reason}`);
    await notify(
      trx,
      task,
      task.owner_id,
      'price.requested',
      `Price increase request: +${formatRs(amount)} for ${task.title}`,
      p.reason,
    );
    return { id: req.id, status: 'PENDING', newPrice: null };
  });
}

async function lockRequest<
  T extends 'price_change_requests' | 'reschedule_requests' | 'cancellation_requests',
>(trx: Trx, table: T, id: string) {
  const r = await trx
    .selectFrom(table as 'price_change_requests')
    .select(['id', 'task_id', 'requested_by'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst();
  if (!r) throw new DomainError('NOT_FOUND', 'Request not found', 404);
  return r;
}

export async function answerPriceIncrease(
  db: DB,
  p: {
    requestId: string;
    userId: string;
    action: 'approve' | 'decline' | 'withdraw';
    reason?: string;
  },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const r = await lockRequest(trx, 'price_change_requests', p.requestId);
    const task = await lockTask(trx, r.task_id);
    sideOf(task, p.userId);
    const role = p.action === 'withdraw' ? 'requester' : 'other_party';
    const actor: Actor = { id: p.userId, role };
    if (p.action === 'approve') {
      requireLive(task);
      const req = (await transitionPriceChange(trx, r.id, 'approve', actor)) as {
        id: string;
        amount_add: number;
      };
      await payIncrease(trx, task, req);
      await note(trx, task, `Price increase of ${formatRs(req.amount_add)} approved and paid.`);
      await notify(
        trx,
        task,
        r.requested_by,
        'price.approved',
        `Your price increase of ${formatRs(req.amount_add)} was approved`,
      );
    } else if (p.action === 'decline') {
      if (!p.reason) throw new DomainError('REASON_REQUIRED', 'Add a short reason.', 422);
      const req = (await transitionPriceChange(trx, r.id, 'decline', actor, {
        set: { decline_reason: p.reason },
      })) as { amount_add: number };
      await note(trx, task, `Price increase of ${formatRs(req.amount_add)} declined: ${p.reason}`);
      await notify(
        trx,
        task,
        r.requested_by,
        'price.declined',
        'Your price increase was declined',
        p.reason,
      );
    } else {
      await transitionPriceChange(trx, r.id, 'withdraw', actor);
      await note(trx, task, 'The price increase request was withdrawn.');
    }
  });
}

// ───────────── S30 reschedule ─────────────

function todayPk(): string {
  return new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10);
}

export async function requestReschedule(
  db: DB,
  p: { taskId: string; userId: string; newDate: string; timeOfDay: string | null; note?: string },
): Promise<{ id: string }> {
  return db.transaction().execute(async (trx) => {
    const task = await lockTask(trx, p.taskId);
    const side = sideOf(task, p.userId);
    if (task.status !== 'ASSIGNED')
      throw new DomainError('NOT_ASSIGNED', 'You can reschedule an assigned task only.', 409);
    if (p.newDate < todayPk())
      throw new DomainError('DATE_PAST', 'Pick today or a later date.', 422);
    const pending = await trx
      .selectFrom('reschedule_requests')
      .select('id')
      .where('task_id', '=', task.id)
      .where('status', '=', 'PENDING')
      .executeTakeFirst();
    if (pending)
      throw new DomainError('ALREADY_PENDING', 'A reschedule request is already waiting.', 409);
    const req = (await createReschedule(
      trx,
      {
        task_id: task.id,
        requested_by: p.userId,
        new_date: p.newDate,
        time_of_day: p.timeOfDay as 'morning' | null,
        note: p.note || null,
      },
      { id: p.userId, role: 'requester' },
    )) as { id: string };
    const when = `${p.newDate}${p.timeOfDay ? `, ${p.timeOfDay}` : ''}`;
    await note(
      trx,
      task,
      `${side === 'customer' ? 'The Customer' : 'The Tasker'} asked to move the task to ${when}.`,
    );
    await notify(
      trx,
      task,
      otherId(task, side),
      'reschedule.requested',
      `Reschedule request: ${task.title} → ${when}`,
      p.note ?? '',
    );
    return { id: req.id };
  });
}

export async function answerReschedule(
  db: DB,
  p: { requestId: string; userId: string; action: 'accept' | 'decline' | 'withdraw' },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const r = await lockRequest(trx, 'reschedule_requests', p.requestId);
    const task = await lockTask(trx, r.task_id);
    sideOf(task, p.userId);
    const actor: Actor = {
      id: p.userId,
      role: p.action === 'withdraw' ? 'requester' : 'other_party',
    };
    const req = (await transitionReschedule(trx, r.id, p.action, actor)) as {
      new_date: string;
      time_of_day: string | null;
    };
    if (p.action === 'accept') {
      if (task.status !== 'ASSIGNED')
        throw new DomainError('NOT_ASSIGNED', 'The task is no longer assigned.', 409);
      await trx
        .updateTable('tasks')
        .set({
          due_date: req.new_date,
          time_of_day: req.time_of_day as 'morning' | null,
          date_type: 'on',
        })
        .where('id', '=', task.id)
        .execute();
      await note(
        trx,
        task,
        `New date agreed: ${req.new_date}${req.time_of_day ? `, ${req.time_of_day}` : ''}.`,
      );
      await notify(
        trx,
        task,
        r.requested_by,
        'reschedule.accepted',
        `New date agreed for ${task.title}`,
      );
    } else if (p.action === 'decline') {
      await note(trx, task, 'The reschedule request was declined. The original date stands.');
      await notify(
        trx,
        task,
        r.requested_by,
        'reschedule.declined',
        'Your reschedule request was declined',
      );
    } else {
      await note(trx, task, 'The reschedule request was withdrawn.');
    }
  });
}

// ───────────── S31 cancellation ─────────────

/** §18 cancel entry by responsibility; fee waived → treated as nobody for money. */
async function applyCancellation(
  trx: Trx,
  task: Task,
  responsible: Responsible,
  feeWaived: boolean,
  actor: Actor,
  data: Record<string, unknown>,
): Promise<void> {
  if (task.status !== 'ASSIGNED')
    throw new DomainError('NOT_ASSIGNED', 'Only an assigned task can be cancelled this way.', 409);
  const held = await owed(trx, Accounts.held(task.id));
  const connectionFee = task.connection_fee ?? 0;
  const money: Responsible = feeWaived ? 'nobody' : responsible;
  const common = { taskId: task.id, customerId: task.owner_id, held, connectionFee };
  const entry =
    money === 'customer'
      ? cancelCustomerResponsibleEntry(common)
      : money === 'tasker'
        ? cancelTaskerResponsibleEntry({ ...common, taskerId: task.tasker_id! })
        : cancelNobodyEntry(common);
  await post(trx, entry, actor.role === 'admin' ? actor.id : null);
  await transitionHold(trx, task.id, 'refund', SYSTEM, { data: { responsible, feeWaived } });
  await transitionTask(
    trx,
    task.id,
    actor.role === 'admin' ? 'admin_cancel' : 'cancellation_accepted',
    actor,
    {
      set: { cancel_responsible: responsible },
      data,
    },
  );
  const refunded = money === 'customer' ? held : held + connectionFee;
  await note(
    trx,
    task,
    `Task cancelled. ${formatRs(refunded)} went back to the Customer as Dastras credit.${
      money === 'tasker'
        ? ` The Tasker is charged a ${formatRs(connectionFee)} cancellation fee.`
        : ''
    }`,
  );
  for (const uid of [task.owner_id, task.tasker_id!]) {
    await notify(
      trx,
      task,
      uid,
      'task.cancelled',
      `${task.title} was cancelled`,
      `${formatRs(refunded)} refunded as credit.`,
    );
  }
}

export async function requestCancellation(
  db: DB,
  p: { taskId: string; userId: string; reasonCode: CancelReason; details?: string },
): Promise<{ id: string; responsible: Responsible; feeAmount: number }> {
  return db.transaction().execute(async (trx) => {
    const task = await lockTask(trx, p.taskId);
    const side = sideOf(task, p.userId);
    if (task.status === 'COMPLETED')
      throw new DomainError(
        'AFTER_PAYMENT_REQUEST',
        'Payment has been requested. Release it, or report a problem instead.',
        409,
      );
    if (task.status !== 'ASSIGNED')
      throw new DomainError(
        'NOT_ASSIGNED',
        'Only an assigned task needs a cancellation request.',
        409,
      );
    const open = await trx
      .selectFrom('cancellation_requests')
      .select('id')
      .where('task_id', '=', task.id)
      .where('status', 'in', ['PENDING', 'ESCALATED'])
      .executeTakeFirst();
    if (open)
      throw new DomainError('ALREADY_PENDING', 'A cancellation request is already open.', 409);
    const responsible = responsibleFor(p.reasonCode, side);
    const feeAmount = responsible === 'nobody' ? 0 : (task.connection_fee ?? 0);
    const req = (await createCancellation(
      trx,
      {
        task_id: task.id,
        requested_by: p.userId,
        reason_code: p.reasonCode,
        details: p.details || null,
        responsible,
        fee_amount: feeAmount,
      },
      { id: p.userId, role: 'requester' },
    )) as { id: string };
    await note(
      trx,
      task,
      `${side === 'customer' ? 'The Customer' : 'The Tasker'} asked to cancel: ${CANCEL_REASON_LABELS[p.reasonCode]}.`,
    );
    await notify(
      trx,
      task,
      otherId(task, side),
      'cancellation.requested',
      `Cancellation request for ${task.title}`,
      `Accept or reject within ${AUTO_ACCEPT_HOURS} hours, or it is accepted automatically.`,
    );
    return { id: req.id, responsible, feeAmount };
  });
}

export async function answerCancellation(
  db: DB,
  p: {
    requestId: string;
    userId: string;
    action: 'accept' | 'reject' | 'withdraw';
    reason?: string;
  },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const r = await lockRequest(trx, 'cancellation_requests', p.requestId);
    const task = await lockTask(trx, r.task_id);
    sideOf(task, p.userId);
    const actor: Actor = {
      id: p.userId,
      role: p.action === 'withdraw' ? 'requester' : 'other_party',
    };
    const req = (await transitionCancellation(trx, r.id, p.action, actor, {
      data: p.reason ? { reason: p.reason } : undefined,
    })) as { responsible: Responsible; fee_waived: boolean };
    if (p.action === 'accept') {
      const owner = task.owner_id === p.userId;
      await applyCancellation(
        trx,
        task,
        req.responsible,
        req.fee_waived,
        {
          id: p.userId,
          role: owner ? 'owner' : 'tasker',
        },
        { requestId: r.id },
      );
    } else if (p.action === 'reject') {
      await transitionCancellation(trx, r.id, 'escalate', SYSTEM);
      await note(
        trx,
        task,
        'The cancellation request was rejected. Dastras Support will review it.',
      );
      await notify(
        trx,
        task,
        r.requested_by,
        'cancellation.rejected',
        'Your cancellation request was rejected',
        'Our Support team will review it and decide.',
      );
    } else {
      await note(trx, task, 'The cancellation request was withdrawn.');
    }
  });
}

/** §20 cancellation.auto_accept: an unanswered request is accepted after 48 h. */
export async function autoAcceptCancellation(
  db: DB,
  requestId: string,
  force = false,
): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const r = await trx
      .selectFrom('cancellation_requests')
      .selectAll()
      .where('id', '=', requestId)
      .forUpdate()
      .executeTakeFirst();
    if (!r || r.status !== 'PENDING') return false; // answered already: no-op
    if (!force && r.created_at.getTime() > Date.now() - AUTO_ACCEPT_HOURS * 3600_000) return false;
    const task = await lockTask(trx, r.task_id);
    if (task.status !== 'ASSIGNED') return false;
    await transitionCancellation(trx, r.id, 'auto_accept', SYSTEM);
    await applyCancellation(trx, task, r.responsible as Responsible, r.fee_waived, SYSTEM, {
      requestId: r.id,
      auto: true,
    });
    return true;
  });
}

/** A06: an admin decides an escalated request (cancel with responsibility / waive, or keep). */
export async function resolveCancellation(
  db: DB,
  p: {
    requestId: string;
    adminId: string;
    outcome: 'cancel' | 'keep';
    responsible: Responsible;
    waiveFee: boolean;
    reason: string;
  },
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const r = await trx
      .selectFrom('cancellation_requests')
      .selectAll()
      .where('id', '=', p.requestId)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new DomainError('NOT_FOUND', 'Request not found', 404);
    const task = await lockTask(trx, r.task_id);
    const admin: Actor = { id: p.adminId, role: 'admin' };
    const fee = p.waiveFee || p.responsible === 'nobody' ? 0 : (task.connection_fee ?? 0);
    await transitionCancellation(trx, r.id, 'resolve', admin, {
      set: {
        responsible: p.responsible,
        fee_waived: p.waiveFee,
        fee_amount: fee,
        decided_by: p.adminId,
      },
      data: { outcome: p.outcome, reason: p.reason },
    });
    if (p.outcome === 'cancel') {
      await applyCancellation(trx, task, p.responsible, p.waiveFee, admin, {
        requestId: r.id,
        reason: p.reason,
      });
    } else {
      await note(
        trx,
        task,
        'Dastras Support reviewed the cancellation request: the task continues.',
      );
    }
    await audit(trx, {
      adminId: p.adminId,
      action: 'cancellation.resolve',
      target: `cancellation_request:${r.id}`,
      before: { status: r.status, responsible: r.responsible, fee_waived: r.fee_waived },
      after: { outcome: p.outcome, responsible: p.responsible, fee_waived: p.waiveFee, fee },
      reason: p.reason,
    });
  });
}

// ───────────── reads ─────────────

export async function taskChanges(db: DB, taskId: string, userId: string): Promise<TaskChanges> {
  const task = await db.selectFrom('tasks').selectAll().where('id', '=', taskId).executeTakeFirst();
  if (!task) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  const side = sideOf(task, userId);
  const roleOf = (uid: string): Side => (uid === task.owner_id ? 'customer' : 'tasker');

  const [pcs, rss, ccs] = await Promise.all([
    db
      .selectFrom('price_change_requests')
      .selectAll()
      .where('task_id', '=', taskId)
      .orderBy('created_at', 'desc')
      .execute(),
    db
      .selectFrom('reschedule_requests')
      .selectAll()
      .where('task_id', '=', taskId)
      .orderBy('created_at', 'desc')
      .execute(),
    db
      .selectFrom('cancellation_requests')
      .selectAll()
      .where('task_id', '=', taskId)
      .orderBy('created_at', 'desc')
      .execute(),
  ]);
  const used = pcs.filter((x) => x.status === 'PENDING' || x.status === 'APPROVED').length;
  const live = task.status === 'ASSIGNED' || task.status === 'COMPLETED';
  const openCancel = ccs.some((c) => c.status === 'PENDING' || c.status === 'ESCALATED');

  return {
    viewerRole: side,
    taskStatus: task.status,
    increasesUsed: used,
    increasesLeft: Math.max(0, MAX_PRICE_INCREASES - used),
    canIncrease:
      live &&
      used < MAX_PRICE_INCREASES &&
      (side === 'customer' ||
        (task.status === 'ASSIGNED' && !pcs.some((x) => x.status === 'PENDING'))),
    canReschedule: task.status === 'ASSIGNED' && !rss.some((x) => x.status === 'PENDING'),
    canCancel: task.status === 'ASSIGNED' && !openCancel,
    connectionFee: task.connection_fee ?? 0,
    priceIncreases: pcs.map((x): PriceIncreaseDTO => ({
      id: x.id,
      requestedBy: x.requested_by_role as Side,
      amountAdd: x.amount_add,
      reason: x.reason,
      declineReason: x.decline_reason,
      status: x.status as PriceIncreaseDTO['status'],
      createdAt: x.created_at.toISOString(),
    })),
    reschedules: rss.map((x): RescheduleDTO => ({
      id: x.id,
      requestedBy: roleOf(x.requested_by),
      newDate: x.new_date,
      timeOfDay: x.time_of_day,
      note: x.note,
      status: x.status as RescheduleDTO['status'],
      createdAt: x.created_at.toISOString(),
    })),
    cancellations: ccs.map((x): CancellationDTO => ({
      id: x.id,
      requestedBy: roleOf(x.requested_by),
      reasonCode: x.reason_code as CancelReason,
      details: x.details,
      responsible: x.responsible as Responsible,
      feeAmount: x.fee_amount,
      feeWaived: x.fee_waived,
      status: x.status as CancellationDTO['status'],
      autoAcceptAt:
        x.status === 'PENDING'
          ? new Date(x.created_at.getTime() + AUTO_ACCEPT_HOURS * 3600_000).toISOString()
          : null,
      createdAt: x.created_at.toISOString(),
    })),
  };
}

/** A06 queue: escalated (and still pending) cancellation requests. */
export async function cancellationQueue(db: DB) {
  const rows = await db
    .selectFrom('cancellation_requests as c')
    .innerJoin('tasks as t', 't.id', 'c.task_id')
    .innerJoin('users as o', 'o.id', 't.owner_id')
    .leftJoin('users as k', 'k.id', 't.tasker_id')
    .select([
      'c.id',
      'c.task_id',
      'c.reason_code',
      'c.details',
      'c.responsible',
      'c.fee_amount',
      'c.status',
      'c.created_at',
      'c.requested_by',
      't.title',
      't.owner_id',
      't.price_current',
      't.connection_fee',
      'o.first_name as owner_first',
      'o.last_name as owner_last',
      'k.first_name as tasker_first',
      'k.last_name as tasker_last',
    ])
    .where('c.status', 'in', ['ESCALATED', 'PENDING'])
    .orderBy('c.created_at')
    .execute();
  return rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    title: r.title,
    status: r.status,
    reasonCode: r.reason_code,
    reasonLabel: CANCEL_REASON_LABELS[r.reason_code as CancelReason] ?? r.reason_code,
    details: r.details,
    responsible: r.responsible,
    feeAmount: r.fee_amount,
    requestedBy: r.requested_by === r.owner_id ? 'customer' : 'tasker',
    customer: `${r.owner_first} ${r.owner_last?.[0] ?? ''}.`,
    tasker: r.tasker_first ? `${r.tasker_first} ${r.tasker_last?.[0] ?? ''}.` : null,
    price: r.price_current,
    connectionFee: r.connection_fee,
    createdAt: r.created_at.toISOString(),
  }));
}
