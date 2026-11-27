/** S17 payment history, S24 earnings, receipts (§22). Everything is computed from the ledger. */
import { sql } from 'kysely';
import type { Earnings, PaymentRow, PayoutRow, Receipt } from '@dastras/shared';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { Accounts, owed, serviceFee } from './ledger';

export async function receipt(db: DB, taskId: string, userId: string): Promise<Receipt> {
  const t = await db
    .selectFrom('tasks as t')
    .leftJoin('payment_holds as h', 'h.task_id', 't.id')
    .select([
      't.id',
      't.title',
      't.status',
      't.owner_id',
      't.tasker_id',
      't.price_current',
      't.connection_fee',
      't.tasker_fee_rate',
      't.assigned_at',
      't.released_at',
      'h.status as hold_status',
    ])
    .where('t.id', '=', taskId)
    .executeTakeFirst();
  if (!t || (t.owner_id !== userId && t.tasker_id !== userId))
    throw new DomainError('NOT_FOUND', 'Receipt not found', 404);
  if (!t.assigned_at)
    throw new DomainError('NOT_ASSIGNED', 'There’s no payment for this task yet.', 409);

  const pays = await db
    .selectFrom('payments')
    .select(['purpose', 'amount', 'credits_used'])
    .where('task_id', '=', taskId)
    .where('status', '=', 'SUCCEEDED')
    .execute();
  const sum = (purpose: string) =>
    pays.filter((p) => p.purpose === purpose).reduce((a, p) => a + p.amount + p.credits_used, 0);
  const creditsUsed = pays.reduce((a, p) => a + p.credits_used, 0);
  const fee = t.connection_fee ?? 0;
  const price = t.price_current ?? 0;
  const increases = sum('price_increase');
  const bonus = sum('bonus');
  const basePrice = price - increases;
  const isTasker = userId === t.tasker_id;
  const svc = t.tasker_fee_rate !== null ? serviceFee(price, t.tasker_fee_rate) : null;
  return {
    taskId: t.id,
    title: t.title,
    status: t.status,
    price: basePrice,
    connectionFee: isTasker ? 0 : fee,
    priceIncreases: increases,
    bonus,
    creditsUsed: isTasker ? 0 : creditsUsed,
    totalCharged: isTasker ? 0 : pays.reduce((a, p) => a + p.amount, 0),
    serviceRateBps: t.tasker_fee_rate,
    serviceFee: svc,
    taskerReceives: svc === null ? null : price - svc + bonus,
    holdStatus: t.hold_status,
    assignedAt: t.assigned_at?.toISOString() ?? null,
    releasedAt: t.released_at?.toISOString() ?? null,
  };
}

export async function myPayments(db: DB, userId: string): Promise<PaymentRow[]> {
  const rows = await db
    .selectFrom('payments as p')
    .leftJoin('tasks as t', 't.id', 'p.task_id')
    .leftJoin('payment_holds as h', 'h.task_id', 'p.task_id')
    .select([
      'p.id',
      'p.task_id',
      't.title',
      'p.purpose',
      'p.amount',
      'p.fee_amount',
      'p.credits_used',
      'p.status',
      'h.status as hold_status',
      'p.created_at',
    ])
    .where('p.payer_id', '=', userId)
    .orderBy('p.created_at', 'desc')
    .limit(200)
    .execute();
  return rows.map((r) => ({
    id: r.id,
    taskId: r.task_id,
    taskTitle: r.title,
    purpose: r.purpose,
    amount: r.amount,
    feeAmount: r.fee_amount,
    creditsUsed: r.credits_used,
    status: r.status,
    holdStatus: r.hold_status,
    createdAt: r.created_at.toISOString(),
  }));
}

/** Next 10:00 PKT (05:00 UTC), when payout.batch runs (§20). */
function nextPayoutDate(now = new Date()): string {
  const d = new Date(now);
  d.setUTCHours(5, 0, 0, 0);
  if (d <= now) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString();
}

export async function myEarnings(db: DB, taskerId: string): Promise<Earnings> {
  const [held, awaiting, paid, heldId] = await Promise.all([
    db
      .selectFrom('tasks')
      .select(sql<string>`COALESCE(SUM(price_current), 0)`.as('s'))
      .where('tasker_id', '=', taskerId)
      .where('status', '=', 'ASSIGNED')
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('tasks')
      .select(sql<string>`COALESCE(SUM(price_current), 0)`.as('s'))
      .where('tasker_id', '=', taskerId)
      .where('status', '=', 'COMPLETED')
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('payouts')
      .select(sql<string>`COALESCE(SUM(amount), 0)`.as('s'))
      .where('tasker_id', '=', taskerId)
      .where('status', '=', 'SENT')
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('payouts')
      .select(sql<string>`COALESCE(SUM(amount), 0)`.as('s'))
      .where('tasker_id', '=', taskerId)
      .where('status', '=', 'HELD_ID')
      .executeTakeFirstOrThrow(),
  ]);
  return {
    held: Number(held.s),
    awaitingRelease: Number(awaiting.s),
    available: Math.max(0, await owed(db, Accounts.payable(taskerId))),
    paidOut: Number(paid.s),
    heldForId: Number(heldId.s),
    nextPayoutDate: nextPayoutDate(),
  };
}

export async function myPayouts(db: DB, taskerId: string): Promise<PayoutRow[]> {
  const rows = await db
    .selectFrom('payouts')
    .select(['id', 'amount', 'status', 'scheduled_for', 'sent_at'])
    .where('tasker_id', '=', taskerId)
    .orderBy('created_at', 'desc')
    .limit(100)
    .execute();
  return rows.map((r) => ({
    id: r.id,
    amount: r.amount,
    status: r.status,
    scheduledFor: r.scheduled_for.toISOString(),
    sentAt: r.sent_at?.toISOString() ?? null,
  }));
}

export async function myCredits(db: DB, userId: string): Promise<{ balance: number }> {
  return { balance: Math.max(0, await owed(db, Accounts.credit(userId))) };
}
