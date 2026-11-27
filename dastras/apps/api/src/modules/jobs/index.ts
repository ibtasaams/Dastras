/**
 * §20 timers and background jobs.
 *
 * Decision (PROGRESS.md #67): there is no Redis in the demo setup, so instead of BullMQ delayed
 * jobs we run a sweeper every minute. The schedule IS the data (expires_at, payment_requested_at,
 * created_at + 48 h …), so rescheduling never leaves a stale job behind, and a restart loses
 * nothing. Every handler re-reads the row in its own transaction and does nothing if it no longer
 * applies (CLAUDE.md rule 11). `runJob` fires one job for one row now (dev time travel).
 */
import type { DB } from '../../db/client';
import type { KV } from '../../lib/kv';
import { logger } from '../../lib/logger';
import { enqueue } from '../../core/outbox';
import { DomainError } from '../../core/errors';
import { SYSTEM, transitionOffer, transitionTask, transitionVerification } from '../../core/state';
import { expireDueOffers } from '../offers/service';
import { recomputeTaskRanking } from '../offers/ranking';
import { publishReview } from '../reviews';
import { lapseDispute } from '../disputes/service';
import { runPayouts } from '../payments/completion';
import { trialBalance, unbalancedEntries } from '../payments/ledger';
import { autoAcceptCancellation } from '../changes/service';
import { autoDeclineRebook } from '../rebooking';

const H = 3600_000;
const ago = (ms: number) => new Date(Date.now() - ms);

export const JOB_NAMES = [
  'offer.expire',
  'task.expire',
  'cancellation.auto_accept',
  'release.reminder',
  'release.escalate',
  'review.publish',
  'dispute.forms_due',
  'dispute.sla',
  'badge.expire',
  'rebook.auto_decline',
  'payout.batch',
  'ledger.reconcile',
] as const;
export type JobName = (typeof JOB_NAMES)[number];

// ───────────── handlers (id = one row; force = ignore the clock) ─────────────

async function offerExpireTask(db: DB, taskId: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    await expireDueOffers(trx, taskId);
    await recomputeTaskRanking(trx, taskId);
  });
}

async function taskExpire(db: DB, taskId: string, force: boolean): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const t = await trx
      .selectFrom('tasks')
      .select(['id', 'status', 'expires_at', 'owner_id'])
      .where('id', '=', taskId)
      .forUpdate()
      .executeTakeFirst();
    if (!t || t.status !== 'OPEN') return false;
    if (!force && (!t.expires_at || t.expires_at > new Date())) return false;
    await transitionTask(trx, t.id, 'expire', SYSTEM);
    const live = await trx
      .selectFrom('offers')
      .select('id')
      .where('task_id', '=', t.id)
      .where('status', 'in', ['PENDING', 'EXPIRED'])
      .execute();
    for (const o of live) await transitionOffer(trx, o.id, 'close', SYSTEM);
    await enqueue(trx, 'task.expired', { taskId: t.id, ownerId: t.owner_id });
    return true;
  });
}

async function releaseReminder(db: DB, taskId: string, n: 1 | 2): Promise<boolean> {
  const t = await db
    .selectFrom('tasks')
    .select(['status', 'owner_id'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!t || t.status !== 'COMPLETED') return false;
  const sent = await db
    .selectFrom('notifications')
    .select('id')
    .where('dedupe_key', '=', `release.reminder:${t.owner_id}:${taskId}:${n}`)
    .executeTakeFirst();
  if (sent) return false;
  await enqueue(db, 'release.reminder', { taskId, ownerId: t.owner_id, n });
  return true;
}

async function ticketOnce(
  db: DB,
  p: { taskId: string; userId: string | null; source: string; subject: string; body: string },
): Promise<boolean> {
  const exists = await db
    .selectFrom('support_tickets')
    .select('id')
    .where('task_id', '=', p.taskId)
    .where('source', '=', p.source)
    .executeTakeFirst();
  if (exists) return false;
  await db
    .insertInto('support_tickets')
    .values({
      task_id: p.taskId,
      user_id: p.userId,
      source: p.source,
      subject: p.subject,
      body: p.body,
    })
    .execute();
  return true;
}

async function releaseEscalate(db: DB, taskId: string): Promise<boolean> {
  const t = await db
    .selectFrom('tasks')
    .select(['status', 'owner_id', 'title'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!t || t.status !== 'COMPLETED') return false;
  return ticketOnce(db, {
    taskId,
    userId: t.owner_id,
    source: 'release_escalation',
    subject: `Chase release: ${t.title}`,
    body: 'The Tasker requested payment 4 days ago and the Customer has not released it. Follow up by email.',
  });
}

async function reviewPublish(db: DB, taskId: string): Promise<number> {
  return db.transaction().execute(async (trx) => {
    const hidden = await trx
      .selectFrom('reviews')
      .select('id')
      .where('task_id', '=', taskId)
      .where('status', '=', 'HIDDEN')
      .forUpdate()
      .execute();
    for (const r of hidden) await publishReview(trx, r.id);
    return hidden.length;
  });
}

async function badgeExpire(db: DB, verificationId: string): Promise<boolean> {
  return db.transaction().execute(async (trx) => {
    const v = await trx
      .selectFrom('verifications')
      .select(['id', 'status', 'type', 'user_id', 'expires_at'])
      .where('id', '=', verificationId)
      .forUpdate()
      .executeTakeFirst();
    if (!v || v.status !== 'APPROVED') return false;
    await transitionVerification(trx, v.id, 'expire', SYSTEM);
    if (v.type === 'police')
      await trx
        .updateTable('tasker_profiles')
        .set({ police_verified: false })
        .where('user_id', '=', v.user_id)
        .execute();
    return true;
  });
}

async function ledgerReconcile(db: DB): Promise<{ trial: number; unbalanced: number }> {
  const [trial, bad] = await Promise.all([trialBalance(db), unbalancedEntries(db)]);
  if (trial !== 0 || bad.length) {
    logger.error({ trial, unbalanced: bad }, 'ledger.reconcile: the ledger does NOT balance');
    await db
      .insertInto('support_tickets')
      .values({
        subject: 'Ledger does not balance',
        body: `Trial balance ${trial} paisa; unbalanced entries: ${bad.join(', ') || 'none'}`,
        source: 'ledger_reconcile',
      })
      .execute();
  }
  return { trial, unbalanced: bad.length };
}

// ───────────── sweeper ─────────────

/** One pass over every timer. Each row is handled in its own transaction; failures are logged. */
export async function sweep(db: DB, kv: KV): Promise<Record<string, number>> {
  const done: Record<string, number> = {};
  const run = async (name: string, fn: () => Promise<number>) => {
    try {
      const n = await fn();
      if (n) done[name] = n;
    } catch (err) {
      logger.error({ err: (err as Error).message, job: name }, 'job failed');
    }
  };
  const each = async <T>(rows: T[], fn: (r: T) => Promise<boolean | number | void>) => {
    let n = 0;
    for (const r of rows) {
      try {
        const res = await fn(r);
        if (res !== false && res !== 0) n++;
      } catch (err) {
        logger.warn({ err: (err as Error).message }, 'job row failed');
      }
    }
    return n;
  };

  await run('offer.expire', async () => {
    const rows = await db
      .selectFrom('offers')
      .select('task_id')
      .distinct()
      .where('status', '=', 'PENDING')
      .where('expires_at', '<=', new Date())
      .limit(50)
      .execute();
    return each(rows, (r) => offerExpireTask(db, r.task_id));
  });
  await run('task.expire', async () => {
    const rows = await db
      .selectFrom('tasks')
      .select('id')
      .where('status', '=', 'OPEN')
      .where('expires_at', '<=', new Date())
      .limit(50)
      .execute();
    return each(rows, (r) => taskExpire(db, r.id, false));
  });
  await run('cancellation.auto_accept', async () => {
    const rows = await db
      .selectFrom('cancellation_requests')
      .select('id')
      .where('status', '=', 'PENDING')
      .where('created_at', '<=', ago(48 * H))
      .execute();
    return each(rows, (r) => autoAcceptCancellation(db, r.id));
  });
  await run('release.reminder', async () => {
    const rows = await db
      .selectFrom('tasks')
      .select(['id', 'payment_requested_at'])
      .where('status', '=', 'COMPLETED')
      .where('payment_requested_at', '<=', ago(24 * H))
      .execute();
    return each(rows, async (r) => {
      const age = Date.now() - r.payment_requested_at!.getTime();
      const a = await releaseReminder(db, r.id, 1);
      const b = age >= 48 * H ? await releaseReminder(db, r.id, 2) : false;
      return a || b;
    });
  });
  await run('release.escalate', async () => {
    const rows = await db
      .selectFrom('tasks')
      .select('id')
      .where('status', '=', 'COMPLETED')
      .where('payment_requested_at', '<=', ago(96 * H))
      .execute();
    return each(rows, (r) => releaseEscalate(db, r.id));
  });
  await run('review.publish', async () => {
    const rows = await db
      .selectFrom('reviews as r')
      .innerJoin('tasks as t', 't.id', 'r.task_id')
      .select('r.task_id')
      .distinct()
      .where('r.status', '=', 'HIDDEN')
      .where((eb) =>
        eb.or([
          eb('t.released_at', '<=', ago(14 * 24 * H)),
          eb('t.cancelled_at', '<=', ago(14 * 24 * H)),
        ]),
      )
      .execute();
    return each(rows, (r) => reviewPublish(db, r.task_id));
  });
  await run('dispute.forms_due', async () => {
    const rows = await db
      .selectFrom('disputes')
      .select('id')
      .where('status', '=', 'AWAITING_FORMS')
      .where('forms_due_at', '<=', new Date())
      .execute();
    return each(rows, async (r) => (await lapseDispute(db, r.id)) !== 'noop');
  });
  await run('dispute.sla', async () => {
    const rows = await db
      .selectFrom('disputes as d')
      .innerJoin('tasks as t', 't.id', 'd.task_id')
      .select(['d.id', 'd.task_id', 't.title'])
      .where('d.status', '=', 'UNDER_REVIEW')
      .where('d.review_started_at', '<=', ago(14 * 24 * H))
      .execute();
    return each(rows, (r) =>
      ticketOnce(db, {
        taskId: r.task_id,
        userId: null,
        source: 'dispute_sla',
        subject: `Dispute past its 14-day SLA: ${r.title}`,
        body: `Dispute ${r.id} has been under review for 14 days. Decide it now.`,
      }),
    );
  });
  await run('badge.expire', async () => {
    const rows = await db
      .selectFrom('verifications')
      .select('id')
      .where('status', '=', 'APPROVED')
      .where('expires_at', '<=', new Date())
      .execute();
    return each(rows, (r) => badgeExpire(db, r.id));
  });

  await run('rebook.auto_decline', async () => {
    const rows = await db
      .selectFrom('rebooking_requests')
      .select('id')
      .where('status', '=', 'PENDING')
      .where('created_at', '<=', ago(24 * H))
      .execute();
    return each(rows, (r) => autoDeclineRebook(db, r.id));
  });

  // Daily jobs: once per PKT day (payouts at 10:00, reconcile any time after midnight).
  const pk = new Date(Date.now() + 5 * H);
  const day = pk.toISOString().slice(0, 10);
  if (pk.getUTCHours() >= 10 && (await kv.setNx(`job:payout.batch:${day}`, '1', 26 * 3600))) {
    await run('payout.batch', async () => (await runPayouts(db)).sent);
  }
  if (await kv.setNx(`job:ledger.reconcile:${day}`, '1', 26 * 3600)) {
    await run('ledger.reconcile', async () => {
      await ledgerReconcile(db);
      return 1;
    });
  }
  return done;
}

export class JobRunner {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  constructor(
    private readonly db: DB,
    private readonly kv: KV,
  ) {}

  start(everyMs = 60_000): void {
    const tick = async () => {
      if (this.running) return;
      this.running = true;
      try {
        const done = await sweep(this.db, this.kv);
        if (Object.keys(done).length) logger.info({ done }, 'jobs swept');
      } catch (err) {
        logger.error({ err: (err as Error).message }, 'job sweep failed');
      } finally {
        this.running = false;
      }
    };
    this.timer = setInterval(() => void tick(), everyMs);
    setTimeout(() => void tick(), 5_000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }
}

/** Dev/demo time travel: fire one job for one row now, ignoring its clock (A12, never in prod). */
export async function runJob(db: DB, job: JobName, id: string | undefined): Promise<unknown> {
  const need = () => {
    if (!id) throw new DomainError('ID_REQUIRED', `${job} needs an id`, 422);
    return id;
  };
  switch (job) {
    case 'offer.expire': {
      const offerId = need();
      return db.transaction().execute(async (trx) => {
        const o = await trx
          .selectFrom('offers')
          .select(['task_id', 'status'])
          .where('id', '=', offerId)
          .executeTakeFirst();
        if (!o || o.status !== 'PENDING') return { changed: false };
        await transitionOffer(trx, offerId, 'expire', SYSTEM);
        await recomputeTaskRanking(trx, o.task_id);
        return { changed: true };
      });
    }
    case 'task.expire':
      return { changed: await taskExpire(db, need(), true) };
    case 'cancellation.auto_accept':
      return { changed: await autoAcceptCancellation(db, need(), true) };
    case 'release.reminder':
      return {
        changed: (await releaseReminder(db, need(), 1)) || (await releaseReminder(db, need(), 2)),
      };
    case 'release.escalate':
      return { changed: await releaseEscalate(db, need()) };
    case 'review.publish':
      return { published: await reviewPublish(db, need()) };
    case 'dispute.forms_due':
      return { result: await lapseDispute(db, need()) };
    case 'badge.expire':
      return { changed: await badgeExpire(db, need()) };
    case 'rebook.auto_decline':
      return { changed: await autoDeclineRebook(db, need(), true) };
    case 'payout.batch':
      return runPayouts(db);
    case 'ledger.reconcile':
      return ledgerReconcile(db);
    case 'dispute.sla':
      return { note: 'dispute.sla only raises a ticket; run the sweeper' };
  }
}
