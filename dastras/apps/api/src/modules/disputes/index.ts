/**
 * Disputes (§22, S32): POST /tasks/:id/disputes · POST /disputes/:id/submission · GET /disputes/:id
 * · GET /tasks/:id/dispute
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { signedFileUrl } from '../trust/private-files';
import { displayName } from '../users/serialize';
import { Accounts, owed } from '../payments/ledger';
import { FORMS_DUE_HOURS, REVIEW_SLA_DAYS, openDispute, submitForm } from './service';

const uuid = z.string().uuid();
const FormSchema = z.object({
  agreed: z.string().trim().min(10, 'Say what was agreed').max(3000),
  statement: z.string().trim().min(10, 'Say what went wrong').max(5000),
  proposedToTasker: z.number().int().min(0),
  evidenceKeys: z.array(z.string().max(200)).max(10).default([]),
});
const OpenSchema = FormSchema.extend({ workStarted: z.boolean(), triedToResolve: z.boolean() });

/** Case view (participants see both forms only once the case is decided; staff always). */
export async function disputeView(
  db: DB,
  disputeId: string,
  viewerId: string,
  isStaff: boolean,
  secret: string,
) {
  const d = await db
    .selectFrom('disputes')
    .selectAll()
    .where('id', '=', disputeId)
    .executeTakeFirst();
  if (!d) throw new DomainError('NOT_FOUND', 'Dispute not found', 404);
  const t = await db
    .selectFrom('tasks')
    .select(['id', 'title', 'owner_id', 'tasker_id', 'status', 'price_current', 'tasker_fee_rate'])
    .where('id', '=', d.task_id)
    .executeTakeFirstOrThrow();
  const participant = viewerId === t.owner_id || viewerId === t.tasker_id;
  if (!participant && !isStaff) throw new DomainError('NOT_FOUND', 'Dispute not found', 404);
  const forms = await db
    .selectFrom('dispute_submissions as s')
    .innerJoin('users as u', 'u.id', 's.user_id')
    .select([
      's.user_id',
      's.agreed',
      's.statement',
      's.proposed_to_tasker',
      's.evidence_keys',
      's.created_at',
      'u.first_name',
      'u.last_name',
    ])
    .where('s.dispute_id', '=', disputeId)
    .execute();
  const visible =
    isStaff || d.status !== 'AWAITING_FORMS' ? forms : forms.filter((f) => f.user_id === viewerId);
  return {
    id: d.id,
    status: d.status,
    task: { id: t.id, title: t.title, status: t.status },
    openedBy: d.opened_by,
    formsDueAt: d.forms_due_at.toISOString(),
    reviewStartedAt: d.review_started_at?.toISOString() ?? null,
    slaEndsAt: d.review_started_at
      ? new Date(d.review_started_at.getTime() + REVIEW_SLA_DAYS * 864e5).toISOString()
      : null,
    held: await owed(db, Accounts.held(t.id)),
    customerId: t.owner_id,
    taskerId: t.tasker_id,
    myFormSubmitted: forms.some((f) => f.user_id === viewerId),
    forms: visible.map((f) => ({
      userId: f.user_id,
      role: f.user_id === t.owner_id ? 'customer' : 'tasker',
      name: displayName(f.first_name, f.last_name),
      agreed: f.agreed,
      statement: f.statement,
      proposedToTasker: f.proposed_to_tasker,
      evidence: f.evidence_keys.map((k) => signedFileUrl(secret, k)),
      createdAt: f.created_at.toISOString(),
    })),
    decision:
      d.decision_to_tasker !== null
        ? {
            toTasker: d.decision_to_tasker,
            refund: d.decision_refund,
            reason: d.decision_reason,
            decidedAt: d.decided_at?.toISOString() ?? null,
          }
        : null,
  };
}

export function disputesRouter(ctx: Ctx): Router {
  const { db, auth, config } = ctx;
  const router = Router();
  const isStaff = (roles?: string[]) => !!roles?.length;

  router.post(
    '/tasks/:id/disputes',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = OpenSchema.parse(req.body);
      const id = await openDispute(db, {
        taskId: uuid.parse(req.params.id),
        userId: req.user!.id,
        workStarted: body.workStarted,
        triedToResolve: body.triedToResolve,
        form: body,
      });
      res.status(201).json({ id, formsDueInHours: FORMS_DUE_HOURS });
    }),
  );

  router.get(
    '/tasks/:id/dispute',
    auth.requireAuth,
    ah(async (req, res) => {
      const d = await db
        .selectFrom('disputes')
        .select('id')
        .where('task_id', '=', uuid.parse(req.params.id))
        .orderBy('created_at', 'desc')
        .executeTakeFirst();
      if (!d) throw new DomainError('NOT_FOUND', 'No dispute', 404);
      res.json(
        await disputeView(
          db,
          d.id,
          req.user!.id,
          isStaff(req.user!.roles),
          config.jwtRefreshSecret,
        ),
      );
    }),
  );

  router.get(
    '/disputes/:id',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(
        await disputeView(
          db,
          uuid.parse(req.params.id),
          req.user!.id,
          isStaff(req.user!.roles),
          config.jwtRefreshSecret,
        ),
      );
    }),
  );

  router.post(
    '/disputes/:id/submission',
    auth.requireAuth,
    ah(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await submitForm(db, id, req.user!.id, FormSchema.parse(req.body));
      res.json(
        await disputeView(db, id, req.user!.id, isStaff(req.user!.roles), config.jwtRefreshSecret),
      );
    }),
  );

  return router;
}
