/**
 * Live job tracker + safety (innovation):
 *  GET  /tasks/:id/progress              timeline for the Customer and the assigned Tasker
 *  POST /tasks/:id/progress {stage, etaMinutes?}   Tasker: on the way → arrived → started
 *  POST /tasks/:id/safety {note}         either side: raise a safety report (support ticket, urgent)
 * Progress is an insert-only history in job_updates; it never touches tasks.status.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { systemMessage } from '../payments/accept';
import { displayName } from '../users/serialize';

const uuid = z.string().uuid();
const STAGES = ['on_the_way', 'arrived', 'started'] as const;
const LABEL: Record<(typeof STAGES)[number], string> = {
  on_the_way: 'is on the way',
  arrived: 'has arrived',
  started: 'has started the job',
};

async function participant(db: DB, taskId: string, userId: string) {
  const t = await db
    .selectFrom('tasks as t')
    .leftJoin('users as k', 'k.id', 't.tasker_id')
    .select([
      't.id',
      't.title',
      't.status',
      't.owner_id',
      't.tasker_id',
      'k.first_name',
      'k.last_name',
    ])
    .where('t.id', '=', taskId)
    .executeTakeFirst();
  if (!t || (userId !== t.owner_id && userId !== t.tasker_id))
    throw new DomainError('NOT_FOUND', 'Task not found', 404);
  return t;
}

export function trackingRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/tasks/:id/progress',
    auth.requireAuth,
    ah(async (req, res) => {
      const t = await participant(db, uuid.parse(req.params.id), req.user!.id);
      const rows = await db
        .selectFrom('job_updates')
        .select(['stage', 'eta_minutes', 'created_at'])
        .where('task_id', '=', t.id)
        .orderBy('created_at')
        .execute();
      res.json({
        taskerName: t.first_name ? displayName(t.first_name, t.last_name) : null,
        updates: rows.map((r) => ({
          stage: r.stage,
          etaMinutes: r.eta_minutes,
          at: r.created_at.toISOString(),
        })),
      });
    }),
  );

  router.post(
    '/tasks/:id/progress',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = z
        .object({
          stage: z.enum(STAGES),
          etaMinutes: z.number().int().min(1).max(240).nullable().optional(),
        })
        .parse(req.body);
      const t = await participant(db, uuid.parse(req.params.id), req.user!.id);
      if (t.tasker_id !== req.user!.id)
        throw new DomainError('FORBIDDEN', 'Only the assigned Tasker can update progress.', 403);
      if (t.status !== 'ASSIGNED')
        throw new DomainError('NOT_ASSIGNED', 'Progress updates are for assigned tasks.', 409);
      const last = await db
        .selectFrom('job_updates')
        .select('stage')
        .where('task_id', '=', t.id)
        .orderBy('created_at', 'desc')
        .executeTakeFirst();
      const at = last ? STAGES.indexOf(last.stage) : -1;
      if (STAGES.indexOf(body.stage) <= at && !(body.stage === 'on_the_way' && at === 0))
        throw new DomainError('STAGE_ORDER', 'That step is already done.', 409);
      const name = displayName(t.first_name, t.last_name);
      await db.transaction().execute(async (trx) => {
        await trx
          .insertInto('job_updates')
          .values({
            task_id: t.id,
            stage: body.stage,
            eta_minutes: body.stage === 'on_the_way' ? (body.etaMinutes ?? null) : null,
            created_by: req.user!.id,
          })
          .execute();
        const [low, high] =
          t.owner_id < t.tasker_id! ? [t.owner_id, t.tasker_id!] : [t.tasker_id!, t.owner_id];
        const conv = await trx
          .selectFrom('conversations')
          .select('id')
          .where('user_low', '=', low)
          .where('user_high', '=', high)
          .executeTakeFirst();
        const eta =
          body.stage === 'on_the_way' && body.etaMinutes ? ` (about ${body.etaMinutes} min)` : '';
        if (conv) await systemMessage(trx, conv.id, t.id, `${name} ${LABEL[body.stage]}${eta}.`);
        await enqueue(trx, 'task.change', {
          taskId: t.id,
          recipientId: t.owner_id,
          kind: `job.${body.stage}`,
          title: `${name} ${LABEL[body.stage]}${eta}`,
          body: t.title,
        });
      });
      res.status(201).json({ ok: true });
    }),
  );

  router.post(
    '/tasks/:id/safety',
    auth.requireAuth,
    ah(async (req, res) => {
      const { note } = z.object({ note: z.string().trim().min(3).max(1000) }).parse(req.body);
      const t = await participant(db, uuid.parse(req.params.id), req.user!.id);
      await db
        .insertInto('support_tickets')
        .values({
          user_id: req.user!.id,
          task_id: t.id,
          source: 'safety',
          subject: `URGENT safety report: ${t.title}`,
          body: note,
        })
        .execute();
      res.status(201).json({ ok: true });
    }),
  );

  return router;
}
