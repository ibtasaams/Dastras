/**
 * S12 "Invite Taskers" (Phase 9.4): GET /tasks/:id/recommended-taskers · POST /tasks/:id/invites.
 * Recommendation = has the category skill (or the parent's), then distance, rating, jobs done.
 * The task stays public; an invite only notifies the Tasker.
 */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { displayName } from '../users/serialize';

const uuid = z.string().uuid();
const MAX_INVITES = 10;

export interface RecommendedTasker {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  areaText: string | null;
  distanceKm: number | null;
  rating: number | null;
  ratingCount: number;
  tasksCompleted: number;
  idVerified: boolean;
  bio: string | null;
  invited: boolean;
}

async function ownedOpenTask(db: DB, taskId: string, userId: string) {
  const t = await db
    .selectFrom('tasks')
    .select(['id', 'owner_id', 'status', 'category_id', 'is_online', 'is_private'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!t || t.owner_id !== userId) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  if (t.status !== 'OPEN')
    throw new DomainError('NOT_OPEN', 'You can invite Taskers while the task is open.', 409);
  if (t.is_private)
    throw new DomainError(
      'PRIVATE_TASK',
      'This is a private offer; invites are for public tasks.',
      409,
    );
  return t;
}

export async function recommendedTaskers(
  db: DB,
  taskId: string,
  userId: string,
): Promise<RecommendedTasker[]> {
  await ownedOpenTask(db, taskId, userId);
  const rows = await sql<{
    id: string;
    first_name: string;
    last_name: string;
    avatar_url: string | null;
    area_text: string | null;
    km: number | null;
    rating_sum: number;
    rating_count: number;
    tasks_completed: number;
    id_verified: boolean;
    bio: string | null;
    invited: boolean;
  }>`
    WITH t AS (
      SELECT t.id, t.geo, t.owner_id, c.slug, p.slug AS parent_slug
      FROM tasks t
      LEFT JOIN categories c ON c.id = t.category_id
      LEFT JOIN categories p ON p.id = c.parent_id
      WHERE t.id = ${taskId}
    )
    SELECT u.id, u.first_name, u.last_name, u.avatar_url, u.area_text,
           CASE WHEN t.geo IS NULL OR u.home_geo IS NULL THEN NULL
                ELSE round((ST_Distance(t.geo, u.home_geo) / 1000)::numeric, 1)::float END AS km,
           COALESCE(s.rating_sum, 0) AS rating_sum, COALESCE(s.rating_count, 0) AS rating_count,
           COALESCE(s.tasks_completed, 0) AS tasks_completed,
           tp.id_verified, tp.bio,
           EXISTS (SELECT 1 FROM task_invites i WHERE i.task_id = t.id AND i.tasker_id = u.id) AS invited
    FROM t
    JOIN tasker_profiles tp ON tp.setup_completed_at IS NOT NULL
      AND (tp.skills && ARRAY[t.slug, t.parent_slug]::text[])
    JOIN users u ON u.id = tp.user_id AND u.status IN ('ACTIVE', 'WARNED')
    LEFT JOIN user_stats s ON s.user_id = u.id AND s.role = 'tasker'
    WHERE u.id <> t.owner_id
      AND NOT EXISTS (SELECT 1 FROM offers o WHERE o.task_id = t.id AND o.tasker_id = u.id)
      AND (t.geo IS NULL OR u.home_geo IS NULL OR ST_DWithin(t.geo, u.home_geo, 50000))
    ORDER BY (CASE WHEN t.geo IS NULL OR u.home_geo IS NULL THEN 10
                   ELSE ST_Distance(t.geo, u.home_geo) / 1000 END)
             - COALESCE(s.rating_sum::float / NULLIF(s.rating_count, 0), 4) * 2
             - LEAST(COALESCE(s.tasks_completed, 0), 30) / 10.0
             - CASE WHEN tp.id_verified THEN 2 ELSE 0 END
    LIMIT 8`.execute(db);
  return rows.rows.map((r) => ({
    id: r.id,
    displayName: displayName(r.first_name, r.last_name),
    avatarUrl: r.avatar_url,
    areaText: r.area_text,
    distanceKm: r.km,
    rating: r.rating_count ? Math.round((r.rating_sum / r.rating_count) * 10) / 10 : null,
    ratingCount: r.rating_count,
    tasksCompleted: r.tasks_completed,
    idVerified: r.id_verified,
    bio: r.bio,
    invited: r.invited,
  }));
}

export function invitesRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/tasks/:id/recommended-taskers',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(await recommendedTaskers(db, uuid.parse(req.params.id), req.user!.id));
    }),
  );

  router.post(
    '/tasks/:id/invites',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      const taskId = uuid.parse(req.params.id);
      const { taskerId } = z.object({ taskerId: uuid }).parse(req.body);
      await db.transaction().execute(async (trx) => {
        const t = await ownedOpenTask(trx as unknown as DB, taskId, req.user!.id);
        if (taskerId === t.owner_id)
          throw new DomainError('SELF_INVITE', 'You can’t invite yourself.', 422);
        const tasker = await trx
          .selectFrom('tasker_profiles')
          .select('user_id')
          .where('user_id', '=', taskerId)
          .where('setup_completed_at', 'is not', null)
          .executeTakeFirst();
        if (!tasker) throw new DomainError('NOT_A_TASKER', 'That person isn’t a Tasker.', 422);
        const n = await trx
          .selectFrom('task_invites')
          .select(sql<number>`count(*)::int`.as('n'))
          .where('task_id', '=', taskId)
          .executeTakeFirstOrThrow();
        if (n.n >= MAX_INVITES)
          throw new DomainError(
            'INVITE_LIMIT',
            `You can invite up to ${MAX_INVITES} Taskers.`,
            422,
          );
        const ins = await trx
          .insertInto('task_invites')
          .values({ task_id: taskId, tasker_id: taskerId })
          .onConflict((oc) => oc.doNothing())
          .returning('task_id')
          .executeTakeFirst();
        if (ins) await enqueue(trx, 'task.invited', { taskId, taskerId, ownerId: t.owner_id });
      });
      res.status(204).end();
    }),
  );

  return router;
}
