/**
 * Task alerts (§19.6, S09, S19): GET/POST /me/task-alerts · PATCH/DELETE /me/task-alerts/:id.
 * Matching runs when the outbox delivers task.posted (see notifications/templates.ts).
 */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import {
  ALERTS_PER_DAY,
  AREAS,
  MAX_ALERTS,
  TaskAlertSchema,
  alertWords,
  type TaskAlertDTO,
} from '@dastras/shared';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';

const uuid = z.string().uuid();

async function listAlerts(db: DB, userId: string): Promise<TaskAlertDTO[]> {
  const rows = await db
    .selectFrom('task_alerts as a')
    .leftJoin('categories as c', (j) => j.on(sql<boolean>`c.id = a.category_ids[1]`))
    .select([
      'a.id',
      'a.label',
      'a.keywords',
      'a.area_text',
      'a.radius_km',
      'a.mode',
      'a.active',
      'a.created_at',
      'c.id as cat_id',
      'c.name_en as cat_en',
    ])
    .where('a.user_id', '=', userId)
    .orderBy('a.created_at', 'desc')
    .execute();
  return rows.map((r) => ({
    id: r.id,
    label: r.label ?? (r.keywords.join(' ') || r.cat_en || 'Task alert'),
    keywords: r.keywords,
    category: r.cat_id ? { id: r.cat_id, nameEn: r.cat_en! } : null,
    areaText: r.area_text,
    radiusKm: r.radius_km,
    mode: r.mode,
    active: r.active,
    createdAt: r.created_at.toISOString(),
  }));
}

/**
 * §19.6 on task.posted: alerts whose keyword set overlaps the task's words, or whose category
 * matches; then mode, distance (PostGIS), owner exclusion and the 20-a-day limit.
 * Returns the users to notify.
 */
export async function matchAlerts(db: DB, taskId: string): Promise<string[]> {
  const t = await db
    .selectFrom('tasks as t')
    .leftJoin('categories as c', 'c.id', 't.category_id')
    .select(['t.id', 't.title', 't.owner_id', 't.is_online', 't.geo', 't.category_id', 'c.name_en'])
    .where('t.id', '=', taskId)
    .where('t.status', '=', 'OPEN')
    .where('t.is_private', '=', false)
    .executeTakeFirst();
  if (!t) return [];
  const words = alertWords(`${t.title} ${t.name_en ?? ''}`);
  const rows = await sql<{ user_id: string }>`
    SELECT DISTINCT a.user_id
    FROM task_alerts a
    WHERE a.active
      AND a.user_id <> ${t.owner_id}
      AND (a.keywords && ${words}::text[]
           OR (${t.category_id}::uuid IS NOT NULL AND a.category_ids @> ARRAY[${t.category_id}::uuid]))
      AND (a.mode = 'both' OR a.mode = ${t.is_online ? 'online' : 'in_person'})
      AND (${t.is_online} OR a.center IS NULL
           OR ST_DWithin(a.center, (SELECT geo FROM tasks WHERE id = ${t.id}), a.radius_km * 1000))
      AND (SELECT count(*) FROM notifications n
           WHERE n.user_id = a.user_id AND n.type = 'task.alert'
             AND n.created_at > now() - interval '1 day') < ${ALERTS_PER_DAY}
    LIMIT 500`.execute(db);
  return rows.rows.map((r) => r.user_id);
}

export function alertsRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/me/task-alerts',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await listAlerts(db, req.user!.id))),
  );

  router.post(
    '/me/task-alerts',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = TaskAlertSchema.parse(req.body);
      const uid = req.user!.id;
      const count = await db
        .selectFrom('task_alerts')
        .select(sql<number>`count(*)::int`.as('n'))
        .where('user_id', '=', uid)
        .executeTakeFirstOrThrow();
      if (count.n >= MAX_ALERTS)
        throw new DomainError('ALERT_LIMIT', `You can have up to ${MAX_ALERTS} alerts.`, 422);
      const area = body.areaName ? AREAS.find((a) => a.name === body.areaName) : undefined;
      if (body.areaName && !area) throw new DomainError('BAD_AREA', 'Unknown area.', 422);
      const cat = body.categoryId
        ? await db
            .selectFrom('categories')
            .select(['id', 'name_en'])
            .where('id', '=', body.categoryId)
            .executeTakeFirst()
        : undefined;
      if (body.categoryId && !cat) throw new DomainError('BAD_CATEGORY', 'Unknown category.', 422);
      const keywords = alertWords(body.keywords);
      const label =
        [body.keywords.trim() || cat?.name_en, area ? `near ${area.name}` : null]
          .filter(Boolean)
          .join(' ') || 'Task alert';
      const row = await db
        .insertInto('task_alerts')
        .values({
          user_id: uid,
          keywords,
          category_ids: cat ? [cat.id] : [],
          center: area
            ? sql`ST_SetSRID(ST_MakePoint(${area.lng}, ${area.lat}), 4326)::geography`
            : null,
          area_text: area ? `${area.name}, ${area.city}` : null,
          radius_km: body.radiusKm,
          mode: body.mode,
          label,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const all = await listAlerts(db, uid);
      res.status(201).json(all.find((a) => a.id === row.id));
    }),
  );

  router.patch(
    '/me/task-alerts/:id',
    auth.requireAuth,
    ah(async (req, res) => {
      const { active } = z.object({ active: z.boolean() }).parse(req.body);
      const r = await db
        .updateTable('task_alerts')
        .set({ active })
        .where('id', '=', uuid.parse(req.params.id))
        .where('user_id', '=', req.user!.id)
        .executeTakeFirst();
      if (!r.numUpdatedRows) throw new DomainError('NOT_FOUND', 'Alert not found', 404);
      res.status(204).end();
    }),
  );

  router.delete(
    '/me/task-alerts/:id',
    auth.requireAuth,
    ah(async (req, res) => {
      const r = await db
        .deleteFrom('task_alerts')
        .where('id', '=', uuid.parse(req.params.id))
        .where('user_id', '=', req.user!.id)
        .executeTakeFirst();
      if (!r.numDeletedRows) throw new DomainError('NOT_FOUND', 'Alert not found', 404);
      res.status(204).end();
    }),
  );

  return router;
}
