/**
 * Admin console API (§14, §22). Staff only; every mutation needs a reason and writes audit_log.
 * A01 /overview · A04 /moderation · A05 /verifications · A07 /disputes · A08 /ledger, /payouts,
 * /credits · A11 /audit · A02 /users
 */
import { Router } from 'express';
import { dailyAnalytics, topCategories } from './analytics';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { audit } from '../../core/audit';
import { transitionTicket } from '../../core/state';
import { idempotent } from '../../core/idempotency';
import { DomainError } from '../../core/errors';
import { runPayouts } from '../payments/completion';
import { decideVerification } from '../trust/verification';
import { signedFileUrl } from '../trust/private-files';
import { decideDispute, lapseDispute } from '../disputes/service';
import { disputeView } from '../disputes';
import { displayName } from '../users/serialize';
import { ResolveCancellationSchema } from '@dastras/shared';
import { cancellationQueue, resolveCancellation } from '../changes/service';
import { JOB_NAMES, runJob } from '../jobs';
import {
  accountAction,
  approveCredit,
  auditLog,
  creditRequests,
  ledgerEntries,
  ledgerSummary,
  moderate,
  moderationQueue,
  overview,
  payoutAction,
  payoutsList,
  requestCredit,
  searchUsers,
  toCsv,
  userDetail,
} from './service';

const uuid = z.string().uuid();
const Reason = z.string().trim().min(3, 'Add a reason').max(500);

export function adminRouter(ctx: Ctx): Router {
  const { db, auth, config } = ctx;
  const router = Router();
  router.use(auth.requireAuth, auth.requireRole('admin', 'support', 'tns', 'finance', 'dispute'));
  const me = (req: { user?: { id: string } }) => req.user!.id;

  // A01
  router.get(
    '/overview',
    ah(async (_req, res) => void res.json(await overview(db))),
  );

  // A04
  router.get(
    '/moderation',
    auth.requireRole('tns', 'admin'),
    ah(async (_req, res) => void res.json(await moderationQueue(db))),
  );
  router.post(
    '/moderation/:kind/:id',
    auth.requireRole('tns', 'admin'),
    ah(async (req, res) => {
      const body = z
        .object({
          action: z.enum(['approve', 'remove', 'remove_warn', 'escalate']),
          reason: Reason,
        })
        .parse(req.body);
      await moderate(db, {
        kind: z.enum(['flag', 'report']).parse(req.params.kind),
        id: uuid.parse(req.params.id),
        adminId: me(req),
        ...body,
      });
      res.status(204).end();
    }),
  );

  // A05
  router.get(
    '/verifications',
    auth.requireRole('tns', 'admin'),
    ah(async (req, res) => {
      const status = z
        .enum(['SUBMITTED', 'APPROVED', 'REJECTED'])
        .default('SUBMITTED')
        .parse(req.query.status);
      const rows = await db
        .selectFrom('verifications as v')
        .innerJoin('users as u', 'u.id', 'v.user_id')
        .select([
          'v.id',
          'v.type',
          'v.status',
          'v.cnic_last4',
          'v.private_doc_keys',
          'v.details',
          'v.reject_reason',
          'v.created_at',
          'u.id as user_id',
          'u.first_name',
          'u.last_name',
          'u.avatar_url',
        ])
        .where('v.status', '=', status)
        .orderBy('v.created_at')
        .limit(100)
        .execute();
      res.json(
        rows.map((r) => ({
          id: r.id,
          type: r.type,
          status: r.status,
          // CNIC 12345-1234567-1: only the last 4 digits are stored, shown as •••••-••••567-1
          cnicMasked: r.cnic_last4
            ? `•••••-••••${r.cnic_last4.slice(0, 3)}-${r.cnic_last4.slice(3)}`
            : null,
          documents: r.private_doc_keys.map((k) => `${signedFileUrl(config.jwtRefreshSecret, k)}`),
          certificateName: (r.details as { name?: string } | null)?.name ?? null,
          rejectReason: r.reject_reason,
          createdAt: r.created_at.toISOString(),
          user: {
            id: r.user_id,
            name: displayName(r.first_name, r.last_name),
            avatarUrl: r.avatar_url,
          },
        })),
      );
    }),
  );
  router.post(
    '/verifications/:id/decide',
    auth.requireRole('tns', 'admin'),
    ah(async (req, res) => {
      const body = z
        .object({ approve: z.boolean(), reason: z.string().trim().max(500).default('') })
        .parse(req.body);
      const id = uuid.parse(req.params.id);
      const result = await decideVerification(db, {
        id,
        adminId: me(req),
        approve: body.approve,
        reason: body.reason,
      });
      await audit(db, {
        adminId: me(req),
        action: body.approve ? 'verification.approve' : 'verification.reject',
        target: `verification:${id}`,
        after: result,
        reason: body.reason || (body.approve ? 'Documents match' : ''),
      });
      res.json(result);
    }),
  );

  // A07
  router.get(
    '/disputes',
    auth.requireRole('dispute', 'admin'),
    ah(async (_req, res) => {
      const rows = await db
        .selectFrom('disputes as d')
        .innerJoin('tasks as t', 't.id', 'd.task_id')
        .select([
          'd.id',
          'd.status',
          'd.forms_due_at',
          'd.review_started_at',
          'd.created_at',
          't.id as task_id',
          't.title',
          't.price_current',
        ])
        .orderBy('d.created_at', 'desc')
        .limit(100)
        .execute();
      res.json(
        rows.map((r) => ({
          id: r.id,
          status: r.status,
          formsDueAt: r.forms_due_at.toISOString(),
          reviewStartedAt: r.review_started_at?.toISOString() ?? null,
          createdAt: r.created_at.toISOString(),
          task: { id: r.task_id, title: r.title, price: r.price_current },
        })),
      );
    }),
  );
  router.get(
    '/disputes/:id',
    auth.requireRole('dispute', 'admin'),
    ah(async (req, res) => {
      const view = await disputeView(
        db,
        uuid.parse(req.params.id),
        me(req),
        true,
        config.jwtRefreshSecret,
      );
      const [events, transcript] = await Promise.all([
        db
          .selectFrom('task_events')
          .select(['event', 'from_status', 'to_status', 'actor_role', 'at'])
          .where('task_id', '=', view.task.id)
          .orderBy('id')
          .execute(),
        view.customerId && view.taskerId
          ? db
              .selectFrom('messages as m')
              .innerJoin('conversations as c', 'c.id', 'm.conversation_id')
              .select(['m.sender_id', 'm.kind', 'm.body', 'm.created_at'])
              .where('c.user_low', '=', [view.customerId, view.taskerId].sort()[0]!)
              .where('c.user_high', '=', [view.customerId, view.taskerId].sort()[1]!)
              .orderBy('m.created_at')
              .limit(300)
              .execute()
          : Promise.resolve([]),
      ]);
      res.json({
        ...view,
        timeline: events.map((e) => ({ ...e, at: e.at.toISOString() })),
        transcript: transcript.map((m) => ({
          senderId: m.sender_id,
          kind: m.kind,
          body: m.body,
          at: m.created_at.toISOString(),
        })),
      });
    }),
  );
  router.post(
    '/disputes/:id/decide',
    auth.requireRole('dispute', 'admin'),
    ah(async (req, res) => {
      const body = z
        .object({
          toTasker: z.number().int().min(0),
          refund: z.number().int().min(0),
          reason: Reason,
          misconductBy: z.enum(['customer', 'tasker']).optional(),
        })
        .parse(req.body);
      const id = uuid.parse(req.params.id);
      const result = await decideDispute(db, {
        disputeId: id,
        adminId: me(req),
        toTasker: body.toTasker * 100,
        refund: body.refund * 100,
        reason: body.reason,
        misconductBy: body.misconductBy,
      });
      await audit(db, {
        adminId: me(req),
        action: body.misconductBy ? 'dispute.misconduct' : 'dispute.decide',
        target: `dispute:${id}`,
        after: result,
        reason: body.reason,
      });
      res.json(result);
    }),
  );
  router.post(
    '/disputes/:id/lapse',
    auth.requireRole('dispute', 'admin'),
    ah(async (req, res) => {
      const { reason } = z.object({ reason: Reason }).parse(req.body);
      const id = uuid.parse(req.params.id);
      const r = await lapseDispute(db, id, { id: me(req), role: 'admin' });
      if (r === 'noop')
        throw new DomainError('NOT_AWAITING', 'Only disputes waiting for forms can lapse.', 409);
      await audit(db, {
        adminId: me(req),
        action: 'dispute.lapse',
        target: `dispute:${id}`,
        after: { result: r },
        reason,
      });
      res.json({ result: r });
    }),
  );

  // A08
  router.get(
    '/ledger',
    auth.requireRole('finance', 'admin'),
    ah(async (req, res) => {
      const q = z
        .object({
          taskId: uuid.optional(),
          userId: uuid.optional(),
          account: z.string().max(120).optional(),
          limit: z.coerce.number().int().min(1).max(200).default(50),
        })
        .parse(req.query);
      res.json(await ledgerEntries(db, q));
    }),
  );
  router.get(
    '/ledger/summary',
    auth.requireRole('finance', 'admin'),
    ah(async (_req, res) => void res.json(await ledgerSummary(db))),
  );
  router.get(
    '/payouts',
    auth.requireRole('finance', 'admin'),
    ah(
      async (req, res) =>
        void res.json(await payoutsList(db, z.string().max(20).optional().parse(req.query.status))),
    ),
  );
  router.post(
    '/payouts/run',
    auth.requireRole('finance', 'admin'),
    idempotent(db, 'admin-payouts-run', async (req) => {
      const { reason } = z
        .object({ reason: z.string().trim().min(1).default('Manual payout run') })
        .parse(req.body ?? {});
      const result = await runPayouts(db);
      await audit(db, {
        adminId: me(req),
        action: 'payouts.run',
        target: 'payouts',
        after: result,
        reason,
      });
      return { status: 200, body: result };
    }),
  );
  router.post(
    '/payouts/:id/:action',
    auth.requireRole('finance', 'admin'),
    ah(async (req, res) => {
      const action = z.enum(['retry', 'hold']).parse(req.params.action);
      const { reason } = z.object({ reason: Reason }).parse(req.body);
      await payoutAction(db, { id: uuid.parse(req.params.id), action, adminId: me(req), reason });
      res.status(204).end();
    }),
  );
  router.get(
    '/credits',
    auth.requireRole('finance', 'admin'),
    ah(async (_req, res) => void res.json(await creditRequests(db))),
  );
  router.post(
    '/credits',
    auth.requireRole('finance', 'admin'),
    idempotent(db, 'admin-credit', async (req) => {
      const body = z
        .object({ userId: uuid, amount: z.number().int().min(1).max(1_000_000), reason: Reason })
        .parse(req.body);
      return {
        status: 201,
        body: await requestCredit(db, {
          userId: body.userId,
          amount: body.amount * 100,
          adminId: me(req),
          reason: body.reason,
        }),
      };
    }),
  );
  router.post(
    '/credits/:id/approve',
    auth.requireRole('finance', 'admin'),
    idempotent(db, 'admin-credit-approve', async (req) => {
      const { reason } = z.object({ reason: Reason }).parse(req.body);
      await approveCredit(db, { id: uuid.parse(req.params.id), adminId: me(req), reason });
      return { status: 200, body: { ok: true } };
    }),
  );

  // A11
  router.get(
    '/audit',
    auth.requireRole('super', 'admin'),
    ah(async (req, res) => {
      const q = z
        .object({
          action: z.string().max(60).optional(),
          format: z.enum(['json', 'csv']).default('json'),
        })
        .parse(req.query);
      const rows = await auditLog(db, { action: q.action, limit: q.format === 'csv' ? 5000 : 200 });
      if (q.format === 'csv') {
        res
          .set({
            'Content-Type': 'text/csv; charset=utf-8',
            'Content-Disposition': 'attachment; filename="dastras-audit.csv"',
          })
          .send(toCsv(rows));
        return;
      }
      res.json(rows);
    }),
  );

  // A02
  router.get(
    '/users',
    auth.requireRole('support', 'tns', 'admin'),
    ah(
      async (req, res) =>
        void res.json(await searchUsers(db, z.string().max(80).default('').parse(req.query.q))),
    ),
  );
  router.get(
    '/users/:id',
    auth.requireRole('support', 'tns', 'admin'),
    ah(async (req, res) => void res.json(await userDetail(db, uuid.parse(req.params.id)))),
  );
  router.post(
    '/users/:id/actions',
    auth.requireRole('support', 'tns', 'admin'),
    ah(async (req, res) => {
      const body = z
        .object({ action: z.enum(['warn', 'limit', 'suspend', 'reactivate']), reason: Reason })
        .parse(req.body);
      await accountAction(db, {
        userId: uuid.parse(req.params.id),
        action: body.action,
        adminId: me(req),
        reason: body.reason,
      });
      res.status(204).end();
    }),
  );

  // A01 analytics: 30 days of money, revenue and demand (charts on the overview page)
  router.get(
    '/analytics',
    ah(async (_req, res) => {
      const days = await dailyAnalytics(db);
      const cats = await topCategories(db);
      const rows = days.rows;
      const sum = (k: 'gmv' | 'revenue' | 'posted' | 'assigned') =>
        rows.reduce((a, r) => a + Number(r[k]), 0);
      const gmv = sum('gmv');
      const revenue = sum('revenue');
      res.json({
        days: rows.map((r) => ({
          day: r.day,
          gmv: Number(r.gmv),
          revenue: Number(r.revenue),
          posted: r.posted,
          assigned: r.assigned,
        })),
        totals: {
          gmv,
          revenue,
          takeRateBps: gmv ? Math.round((revenue / gmv) * 10_000) : 0,
          posted: sum('posted'),
          assigned: sum('assigned'),
        },
        topCategories: cats.rows,
      });
    }),
  );

  // A06 cancellations (escalated requests)
  router.get(
    '/cancellations',
    auth.requireRole('support', 'admin', 'dispute'),
    ah(async (_req, res) => void res.json(await cancellationQueue(db))),
  );
  router.post(
    '/cancellations/:id/resolve',
    auth.requireRole('support', 'admin', 'dispute'),
    ah(async (req, res) => {
      const body = ResolveCancellationSchema.parse(req.body);
      await resolveCancellation(db, {
        requestId: uuid.parse(req.params.id),
        adminId: me(req),
        outcome: body.outcome,
        responsible: body.responsible,
        waiveFee: body.waiveFee,
        reason: body.reason,
      });
      res.status(204).end();
    }),
  );

  // A10 support tickets (minimal: list + close)
  router.get(
    '/tickets',
    auth.requireRole('support', 'admin'),
    ah(async (_req, res) => {
      const rows = await db
        .selectFrom('support_tickets as s')
        .leftJoin('tasks as t', 't.id', 's.task_id')
        .select([
          's.id',
          's.subject',
          's.body',
          's.source',
          's.status',
          's.task_id',
          's.created_at',
          't.title as task_title',
        ])
        .orderBy('s.created_at', 'desc')
        .limit(100)
        .execute();
      res.json(
        rows.map((r) => ({
          id: r.id,
          subject: r.subject,
          body: r.body,
          source: r.source,
          status: r.status,
          taskId: r.task_id,
          taskTitle: r.task_title,
          createdAt: r.created_at.toISOString(),
        })),
      );
    }),
  );
  router.post(
    '/tickets/:id/close',
    auth.requireRole('support', 'admin'),
    ah(async (req, res) => {
      const { reason } = z.object({ reason: Reason }).parse(req.body);
      const id = uuid.parse(req.params.id);
      await db.transaction().execute(async (trx) => {
        const before = await trx
          .selectFrom('support_tickets')
          .select('status')
          .where('id', '=', id)
          .forUpdate()
          .executeTakeFirst();
        if (!before) throw new DomainError('NOT_FOUND', 'Ticket not found', 404);
        await transitionTicket(
          trx,
          id,
          'close',
          { id: me(req), role: 'admin' },
          {
            set: { updated_at: new Date() },
            data: { reason },
          },
        );
        await audit(trx, {
          adminId: me(req),
          action: 'ticket.close',
          target: `support_ticket:${id}`,
          before,
          after: { status: 'CLOSED' },
          reason,
        });
      });
      res.status(204).end();
    }),
  );

  // Dev-only time travel (§20): fire one job now. Disabled in production.
  router.post(
    '/dev/time-travel',
    auth.requireRole('admin'),
    ah(async (req, res) => {
      if (config.nodeEnv === 'production') throw new DomainError('NOT_FOUND', 'Not available', 404);
      const body = z
        .object({ job: z.enum(JOB_NAMES), id: z.string().uuid().optional() })
        .parse(req.body);
      const result = await runJob(db, body.job, body.id);
      await audit(db, {
        adminId: me(req),
        action: 'dev.time_travel',
        target: `${body.job}:${body.id ?? '-'}`,
        after: result,
        reason: 'Demo time travel',
      });
      res.json(result ?? {});
    }),
  );

  return router;
}
