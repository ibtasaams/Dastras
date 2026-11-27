/**
 * Admin console services (§14): A01 overview (§7 KPIs), A04 moderation, A08 payments,
 * A11 audit, A02 users. Every mutation calls audit() (CLAUDE.md rule 9).
 */
import { sql } from 'kysely';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { audit } from '../../core/audit';
import {
  SYSTEM,
  createRefund,
  transitionAccount,
  transitionModeration,
  transitionPayout,
  transitionRefund,
  type Trx,
} from '../../core/state';
import {
  Accounts,
  balanceLike,
  owed,
  post,
  trialBalance,
  unbalancedEntries,
} from '../payments/ledger';
import { MockWallet } from '../payments/mock-wallet';
import { displayName } from '../users/serialize';

export const TWO_PERSON_ABOVE = 2_000_000; // Rs 20,000 in paisa (§14 A08)

const n = (v: unknown) => Number(v ?? 0);

// ───────────── A01 overview ─────────────
export async function overview(db: DB) {
  const r = await sql<Record<string, unknown>>`
    WITH win AS (SELECT now() - interval '30 days' AS d30, now() - interval '7 days' AS d7, date_trunc('day', now()) AS today)
    SELECT
      (SELECT count(*) FROM tasks, win WHERE posted_at >= win.today) AS posted_today,
      (SELECT count(*) FROM tasks, win WHERE assigned_at >= win.today) AS assigned_today,
      (SELECT COALESCE(sum(price_current), 0) FROM tasks, win WHERE assigned_at >= win.d7) AS gmv_7d,
      (SELECT COALESCE(sum(price_current), 0) FROM tasks, win WHERE assigned_at >= win.d30) AS gmv_30d,
      (SELECT count(*) FROM tasks, win WHERE posted_at >= win.d30) AS posted_30d,
      (SELECT count(*) FROM tasks, win WHERE assigned_at >= win.d30) AS assigned_30d,
      (SELECT COALESCE(avg(offers_count), 0) FROM tasks WHERE status = 'OPEN') AS offers_per_open_task,
      (SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY extract(epoch FROM (fo.first_at - t.posted_at)))
         FROM tasks t, win, LATERAL (SELECT min(created_at) AS first_at FROM offers WHERE task_id = t.id) fo
         WHERE t.posted_at >= win.d30 AND fo.first_at IS NOT NULL) AS median_first_offer_s,
      (SELECT count(*) FROM tasks, win WHERE status = 'CANCELLED' AND assigned_at IS NOT NULL AND cancelled_at >= win.d30) AS cancelled_after_assign_30d,
      (SELECT count(*) FROM disputes, win WHERE created_at >= win.d30) AS disputes_30d,
      (SELECT COALESCE(-sum(l.amount), 0) FROM ledger_lines l, win WHERE l.account_code IN ('revenue:connection', 'revenue:service') AND l.created_at >= win.d30) AS revenue_30d,
      (SELECT count(*) FROM disputes WHERE status IN ('AWAITING_FORMS', 'UNDER_REVIEW')) AS open_disputes,
      (SELECT count(*) FROM moderation_flags WHERE status = 'OPEN') + (SELECT count(*) FROM reports WHERE status = 'OPEN') AS flagged,
      (SELECT count(*) FROM verifications WHERE status = 'SUBMITTED') AS pending_verifications,
      (SELECT count(*) FROM cancellation_requests WHERE status = 'ESCALATED') AS escalated_cancellations
  `.execute(db);
  const k = r.rows[0]!;
  const gmv30 = n(k.gmv_30d);
  const assigned30 = n(k.assigned_30d);
  return {
    postedToday: n(k.posted_today),
    assignedToday: n(k.assigned_today),
    gmv7d: n(k.gmv_7d),
    gmv30d: gmv30,
    monetisationRate: gmv30 ? n(k.revenue_30d) / gmv30 : null,
    fillRate: n(k.posted_30d) ? assigned30 / n(k.posted_30d) : null,
    offersPerOpenTask: Math.round(n(k.offers_per_open_task) * 10) / 10,
    medianTimeToFirstOfferMin:
      k.median_first_offer_s === null ? null : Math.round(n(k.median_first_offer_s) / 60),
    cancellationRate: assigned30 ? n(k.cancelled_after_assign_30d) / assigned30 : null,
    disputeRate: assigned30 ? n(k.disputes_30d) / assigned30 : null,
    moneyHeldNow: -(await balanceLike(db, 'task:%:held')),
    openDisputes: n(k.open_disputes),
    flaggedItems: n(k.flagged),
    pendingVerifications: n(k.pending_verifications),
    escalatedCancellations: n(k.escalated_cancellations),
    trialBalance: await trialBalance(db),
  };
}

// ───────────── A04 moderation ─────────────
export async function moderationQueue(db: DB) {
  const [flags, reports] = await Promise.all([
    db
      .selectFrom('moderation_flags as f')
      .leftJoin('users as u', 'u.id', 'f.author_id')
      .select([
        'f.id',
        'f.target_type',
        'f.target_id',
        'f.task_id',
        'f.rule',
        'f.excerpt',
        'f.original',
        'f.created_at',
        'u.id as author_id',
        'u.first_name',
        'u.last_name',
      ])
      .where('f.status', '=', 'OPEN')
      .orderBy('f.created_at', 'desc')
      .limit(100)
      .execute(),
    db
      .selectFrom('reports as r')
      .innerJoin('users as u', 'u.id', 'r.reporter_id')
      .select([
        'r.id',
        'r.target_type',
        'r.target_id',
        'r.reason',
        'r.note',
        'r.created_at',
        'u.first_name',
        'u.last_name',
      ])
      .where('r.status', '=', 'OPEN')
      .orderBy('r.created_at', 'desc')
      .limit(100)
      .execute(),
  ]);
  return {
    flags: flags.map((f) => ({
      id: f.id,
      kind: 'flag' as const,
      targetType: f.target_type,
      targetId: f.target_id,
      taskId: f.task_id,
      rule: f.rule,
      excerpt: f.excerpt,
      original: f.original,
      author: f.author_id
        ? { id: f.author_id, name: displayName(f.first_name, f.last_name) }
        : null,
      createdAt: f.created_at.toISOString(),
    })),
    reports: reports.map((r) => ({
      id: r.id,
      kind: 'report' as const,
      targetType: r.target_type,
      targetId: r.target_id,
      reason: r.reason,
      note: r.note,
      reporter: displayName(r.first_name, r.last_name),
      createdAt: r.created_at.toISOString(),
    })),
  };
}

export async function moderate(
  db: DB,
  p: {
    kind: 'flag' | 'report';
    id: string;
    action: 'approve' | 'remove' | 'remove_warn' | 'escalate';
    adminId: string;
    reason: string;
  },
) {
  await db.transaction().execute(async (trx) => {
    const table = p.kind === 'flag' ? 'moderation_flags' : 'reports';
    const row = (await trx
      .selectFrom(table)
      .selectAll()
      .where('id', '=', p.id)
      .forUpdate()
      .executeTakeFirst()) as
      | {
          id: string;
          target_type: string;
          target_id: string;
          author_id?: string | null;
          status: string;
        }
      | undefined;
    if (!row) throw new DomainError('NOT_FOUND', 'Item not found', 404);
    const status =
      p.action === 'approve' ? 'APPROVED' : p.action === 'escalate' ? 'ESCALATED' : 'REMOVED';

    if (p.action === 'remove' || p.action === 'remove_warn') {
      // Content that can be hidden is hidden; masked text stays masked either way.
      if (row.target_type === 'question')
        await trx
          .updateTable('task_questions')
          .set({ is_hidden: true })
          .where('id', '=', row.target_id)
          .execute();
    }
    if (p.action === 'remove_warn') {
      const userId =
        row.author_id ?? (await authorOf(trx as unknown as DB, row.target_type, row.target_id));
      if (userId) {
        const u = await trx
          .selectFrom('users')
          .select('status')
          .where('id', '=', userId)
          .executeTakeFirstOrThrow();
        if (u.status === 'ACTIVE')
          await transitionAccount(
            trx,
            userId,
            'warn',
            { id: p.adminId, role: 'admin' },
            { data: { reason: p.reason } },
          );
        await trx
          .insertInto('account_actions')
          .values({
            user_id: userId,
            action: 'WARNED',
            reason: p.reason,
            admin_id: p.adminId,
            appeal_status: 'NONE',
          })
          .execute();
      }
    }
    const event = p.action === 'remove_warn' ? 'remove' : p.action;
    await transitionModeration(
      trx,
      p.kind,
      p.id,
      event,
      { id: p.adminId, role: 'admin' },
      {
        set:
          p.kind === 'flag'
            ? { reviewed_by: p.adminId, reviewed_at: new Date() }
            : { reviewed_by: p.adminId, updated_at: new Date() },
        data: { reason: p.reason },
      },
    );
    await audit(trx, {
      adminId: p.adminId,
      action: `moderation.${p.action}`,
      target: `${p.kind}:${p.id}`,
      before: { status: row.status },
      after: { status },
      reason: p.reason,
    });
  });
}

async function authorOf(db: DB, type: string, id: string): Promise<string | null> {
  if (type === 'task')
    return (
      (await db.selectFrom('tasks').select('owner_id as u').where('id', '=', id).executeTakeFirst())
        ?.u ?? null
    );
  if (type === 'offer')
    return (
      (
        await db
          .selectFrom('offers')
          .select('tasker_id as u')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.u ?? null
    );
  if (type === 'question')
    return (
      (
        await db
          .selectFrom('task_questions')
          .select('author_id as u')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.u ?? null
    );
  if (type === 'message')
    return (
      (
        await db
          .selectFrom('messages')
          .select('sender_id as u')
          .where('id', '=', id)
          .executeTakeFirst()
      )?.u ?? null
    );
  if (type === 'user') return id;
  return null;
}

// ───────────── A08 payments ─────────────
export async function ledgerEntries(
  db: DB,
  f: { taskId?: string; userId?: string; account?: string; limit: number },
) {
  let q = db
    .selectFrom('ledger_entries as e')
    .selectAll('e')
    .orderBy('e.created_at', 'desc')
    .limit(f.limit);
  if (f.taskId) q = q.where('e.task_id', '=', f.taskId);
  if (f.account)
    q = q.where((eb) =>
      eb.exists(
        eb
          .selectFrom('ledger_lines as l')
          .select('l.id')
          .whereRef('l.entry_id', '=', 'e.id')
          .where('l.account_code', '=', f.account!),
      ),
    );
  if (f.userId) {
    q = q.where((eb) =>
      eb.exists(
        eb
          .selectFrom('ledger_lines as l')
          .select('l.id')
          .whereRef('l.entry_id', '=', 'e.id')
          .where('l.account_code', 'in', [Accounts.credit(f.userId!), Accounts.payable(f.userId!)]),
      ),
    );
  }
  const entries = await q.execute();
  const lines = entries.length
    ? await db
        .selectFrom('ledger_lines')
        .select(['entry_id', 'account_code', 'amount'])
        .where(
          'entry_id',
          'in',
          entries.map((e) => e.id),
        )
        .orderBy('id')
        .execute()
    : [];
  return entries.map((e) => {
    const ls = lines.filter((l) => l.entry_id === e.id);
    return {
      id: e.id,
      key: e.idempotency_key,
      kind: e.kind,
      description: e.description,
      taskId: e.task_id,
      createdAt: e.created_at.toISOString(),
      lines: ls.map((l) => ({ account: l.account_code, amount: l.amount })),
      sum: ls.reduce((a, l) => a + l.amount, 0),
    };
  });
}

export async function ledgerSummary(db: DB) {
  const [total, unbalanced, held, deferred, credits, payable, cash, rc, rs, rcan] =
    await Promise.all([
      trialBalance(db),
      unbalancedEntries(db),
      balanceLike(db, 'task:%:held'),
      balanceLike(db, 'task:%:fee_deferred'),
      balanceLike(db, 'customer:%:credit'),
      balanceLike(db, 'tasker:%:payable'),
      balanceLike(db, Accounts.cash),
      balanceLike(db, Accounts.revenueConnection),
      balanceLike(db, Accounts.revenueService),
      balanceLike(db, Accounts.revenueCancellation),
    ]);
  return {
    trialBalance: total,
    balanced: total === 0 && unbalanced.length === 0,
    unbalancedEntries: unbalanced,
    cashAtPartner: cash,
    heldForTasks: -held,
    deferredConnectionFees: -deferred,
    customerCredits: -credits,
    owedToTaskers: -payable,
    revenue: { connection: -rc, service: -rs, cancellation: -rcan },
  };
}

export async function payoutsList(db: DB, status?: string) {
  let q = db
    .selectFrom('payouts as p')
    .innerJoin('users as u', 'u.id', 'p.tasker_id')
    .select([
      'p.id',
      'p.amount',
      'p.status',
      'p.scheduled_for',
      'p.sent_at',
      'p.failure_reason',
      'u.id as tasker_id',
      'u.first_name',
      'u.last_name',
    ])
    .orderBy('p.created_at', 'desc')
    .limit(200);
  if (status) q = q.where('p.status', '=', status as never);
  return (await q.execute()).map((p) => ({
    id: p.id,
    amount: p.amount,
    status: p.status,
    scheduledFor: p.scheduled_for.toISOString(),
    sentAt: p.sent_at?.toISOString() ?? null,
    failureReason: p.failure_reason,
    tasker: { id: p.tasker_id, name: displayName(p.first_name, p.last_name) },
  }));
}

export async function payoutAction(
  db: DB,
  p: { id: string; action: 'retry' | 'hold'; adminId: string; reason: string },
) {
  await db.transaction().execute(async (trx) => {
    const before = await trx
      .selectFrom('payouts')
      .select('status')
      .where('id', '=', p.id)
      .executeTakeFirst();
    if (!before) throw new DomainError('NOT_FOUND', 'Payout not found', 404);
    const after = await transitionPayout(trx, p.id, p.action, { id: p.adminId, role: 'admin' });
    await audit(trx, {
      adminId: p.adminId,
      action: `payout.${p.action}`,
      target: `payout:${p.id}`,
      before,
      after: { status: after.status },
      reason: p.reason,
    });
  });
}

/**
 * Goodwill credits / refunds to credit (A08). Above Rs 20,000 a second admin must approve.
 * Ledger: revenue:cancellation +X | customer:credit −X (Dastras gives up revenue).
 */
export async function requestCredit(
  db: DB,
  p: { userId: string; amount: number; adminId: string; reason: string },
) {
  return db.transaction().execute(async (trx) => {
    const refund = (await createRefund(
      trx,
      { user_id: p.userId, amount: p.amount, destination: 'credit', requested_by: p.adminId },
      { id: p.adminId, role: 'admin' },
    )) as { id: string };
    await audit(trx, {
      adminId: p.adminId,
      action: 'credit.request',
      target: `refund:${refund.id}`,
      after: { userId: p.userId, amount: p.amount },
      reason: p.reason,
    });
    if (p.amount <= TWO_PERSON_ABOVE)
      await applyCredit(trx as unknown as DB, refund.id, p.adminId, p.reason);
    return { id: refund.id, needsApproval: p.amount > TWO_PERSON_ABOVE };
  });
}

export async function approveCredit(db: DB, p: { id: string; adminId: string; reason: string }) {
  await db.transaction().execute(async (trx) => {
    const r = await trx
      .selectFrom('refunds')
      .selectAll()
      .where('id', '=', p.id)
      .forUpdate()
      .executeTakeFirst();
    if (!r) throw new DomainError('NOT_FOUND', 'Request not found', 404);
    if (r.status !== 'PENDING') throw new DomainError('NOT_PENDING', 'Already handled.', 409);
    if (r.requested_by === p.adminId)
      throw new DomainError('TWO_PERSON', 'A different admin must approve this.', 403);
    await applyCredit(trx as unknown as DB, r.id, p.adminId, p.reason);
  });
}

async function applyCredit(db: DB, refundId: string, adminId: string, reason: string) {
  const r = await db
    .selectFrom('refunds')
    .selectAll()
    .where('id', '=', refundId)
    .executeTakeFirstOrThrow();
  await post(
    db,
    {
      key: `credit:${refundId}`,
      kind: 'goodwill_credit',
      description: `Credit issued: ${reason}`,
      lines: [
        { account: Accounts.revenueCancellation, amount: r.amount },
        { account: Accounts.credit(r.user_id), amount: -r.amount },
      ],
    },
    adminId,
  );
  await transitionRefund(
    db as unknown as Trx,
    refundId,
    'process',
    { id: adminId, role: 'admin' },
    { set: { approved_by: adminId, updated_at: new Date() }, data: { reason } },
  );
  await audit(db, {
    adminId,
    action: 'credit.apply',
    target: `refund:${refundId}`,
    after: { amount: r.amount, userId: r.user_id },
    reason,
  });
}

export async function creditRequests(db: DB) {
  const rows = await db
    .selectFrom('refunds as r')
    .innerJoin('users as u', 'u.id', 'r.user_id')
    .select([
      'r.id',
      'r.amount',
      'r.status',
      'r.requested_by',
      'r.approved_by',
      'r.created_at',
      'u.first_name',
      'u.last_name',
      'u.id as user_id',
    ])
    .orderBy('r.created_at', 'desc')
    .limit(100)
    .execute();
  return rows.map((r) => ({
    id: r.id,
    amount: r.amount,
    status: r.status,
    requestedBy: r.requested_by,
    approvedBy: r.approved_by,
    createdAt: r.created_at.toISOString(),
    user: { id: r.user_id, name: displayName(r.first_name, r.last_name) },
  }));
}

// ───────────── A11 audit ─────────────
export async function auditLog(db: DB, f: { action?: string; limit: number }) {
  let q = db
    .selectFrom('audit_log as a')
    .leftJoin('users as u', 'u.id', 'a.admin_id')
    .select([
      'a.id',
      'a.action',
      'a.target',
      'a.before',
      'a.after',
      'a.reason',
      'a.at',
      'u.first_name',
      'u.last_name',
    ])
    .orderBy('a.at', 'desc')
    .limit(f.limit);
  if (f.action) q = q.where('a.action', 'like', `${f.action}%`);
  return (await q.execute()).map((a) => ({
    id: a.id,
    action: a.action,
    target: a.target,
    before: a.before,
    after: a.after,
    reason: a.reason,
    at: a.at.toISOString(),
    admin: displayName(a.first_name, a.last_name),
  }));
}

export function toCsv(rows: Record<string, unknown>[]): string {
  if (!rows.length) return '';
  const cols = Object.keys(rows[0]!);
  const esc = (v: unknown) => {
    const s = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [cols.join(','), ...rows.map((r) => cols.map((c) => esc(r[c])).join(','))].join('\n');
}

// ───────────── A02 users ─────────────
export async function searchUsers(db: DB, q: string) {
  const term = q.trim();
  let query = db
    .selectFrom('users as u')
    .select([
      'u.id',
      'u.first_name',
      'u.last_name',
      'u.phone',
      'u.status',
      'u.area_text',
      'u.created_at',
      'u.roles',
    ])
    .orderBy('u.created_at', 'desc')
    .limit(50);
  if (term) {
    const digits = term.replace(/\D/g, '');
    query = query.where((eb) =>
      eb.or([
        eb(sql`u.first_name || ' ' || COALESCE(u.last_name, '')`, 'ilike', `%${term}%`),
        ...(digits.length >= 4 ? [eb('u.phone', 'like', `%${digits.slice(-10)}%`)] : []),
        ...(digits.length === 4
          ? [
              eb.exists(
                eb
                  .selectFrom('verifications as v')
                  .select('v.id')
                  .whereRef('v.user_id', '=', 'u.id')
                  .where('v.cnic_last4', '=', digits),
              ),
            ]
          : []),
      ]),
    );
  }
  return (await query.execute()).map((u) => ({
    id: u.id,
    name: displayName(u.first_name, u.last_name),
    phone: u.phone,
    status: u.status,
    areaText: u.area_text,
    roles: u.roles,
    createdAt: u.created_at.toISOString(),
  }));
}

export async function userDetail(db: DB, id: string) {
  const u = await db.selectFrom('users').selectAll().where('id', '=', id).executeTakeFirst();
  if (!u) throw new DomainError('NOT_FOUND', 'User not found', 404);
  const [posted, assigned, offers, flags, actions] = await Promise.all([
    db
      .selectFrom('tasks')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('owner_id', '=', id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('tasks')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('tasker_id', '=', id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('offers')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('tasker_id', '=', id)
      .executeTakeFirstOrThrow(),
    db
      .selectFrom('moderation_flags')
      .select(['rule', 'excerpt', 'status', 'created_at'])
      .where('author_id', '=', id)
      .orderBy('created_at', 'desc')
      .limit(20)
      .execute(),
    db
      .selectFrom('account_actions')
      .select(['action', 'reason', 'created_at'])
      .where('user_id', '=', id)
      .orderBy('created_at', 'desc')
      .limit(20)
      .execute(),
  ]);
  return {
    id: u.id,
    name: displayName(u.first_name, u.last_name),
    phone: u.phone,
    status: u.status,
    roles: u.roles,
    areaText: u.area_text,
    createdAt: u.created_at.toISOString(),
    counts: { tasksPosted: posted.n, tasksAssigned: assigned.n, offers: offers.n },
    balances: {
      credit: await owed(db, Accounts.credit(id)),
      payable: await owed(db, Accounts.payable(id)),
      wallet: await new MockWallet(db).balance(id),
    },
    flags: flags.map((f) => ({ ...f, created_at: f.created_at.toISOString() })),
    actions: actions.map((a) => ({ ...a, created_at: a.created_at.toISOString() })),
  };
}

const ACCOUNT_EVENT: Record<
  string,
  { event: string; record: 'WARNED' | 'LIMITED' | 'SUSPENDED' | 'REACTIVATED' }
> = {
  warn: { event: 'warn', record: 'WARNED' },
  limit: { event: 'limit', record: 'LIMITED' },
  suspend: { event: 'suspend', record: 'SUSPENDED' },
  reactivate: { event: 'reactivate', record: 'REACTIVATED' },
};

export async function accountAction(
  db: DB,
  p: { userId: string; action: keyof typeof ACCOUNT_EVENT; adminId: string; reason: string },
) {
  const spec = ACCOUNT_EVENT[p.action];
  if (!spec) throw new DomainError('BAD_ACTION', 'Unknown action', 422);
  await db.transaction().execute(async (trx) => {
    const before = await trx
      .selectFrom('users')
      .select('status')
      .where('id', '=', p.userId)
      .executeTakeFirst();
    if (!before) throw new DomainError('NOT_FOUND', 'User not found', 404);
    const after = (await transitionAccount(
      trx,
      p.userId,
      spec.event,
      { id: p.adminId, role: 'admin' },
      { data: { reason: p.reason } },
    )) as { status: string };
    await trx
      .insertInto('account_actions')
      .values({
        user_id: p.userId,
        action: spec.record,
        reason: p.reason,
        admin_id: p.adminId,
        appeal_status: 'NONE',
      })
      .execute();
    await audit(trx, {
      adminId: p.adminId,
      action: `account.${p.action}`,
      target: `user:${p.userId}`,
      before,
      after: { status: after.status },
      reason: p.reason,
    });
  });
}

export { SYSTEM };
