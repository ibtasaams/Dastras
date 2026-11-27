/** Notifications (§22, S28): GET /notifications · POST /notifications/read */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';

export function notificationsRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/notifications',
    auth.requireAuth,
    ah(async (req, res) => {
      const me = req.user!.id;
      const [items, unread] = await Promise.all([
        db
          .selectFrom('notifications')
          .select(['id', 'type', 'title', 'body', 'link', 'read_at', 'created_at'])
          .where('user_id', '=', me)
          .orderBy('created_at', 'desc')
          .limit(50)
          .execute(),
        db
          .selectFrom('notifications')
          .select(sql<number>`count(*)::int`.as('n'))
          .where('user_id', '=', me)
          .where('read_at', 'is', null)
          .executeTakeFirstOrThrow(),
      ]);
      res.json({
        unread: unread.n,
        items: items.map((n) => ({
          id: n.id,
          type: n.type,
          title: n.title,
          body: n.body,
          link: n.link,
          readAt: n.read_at?.toISOString() ?? null,
          createdAt: n.created_at.toISOString(),
        })),
      });
    }),
  );

  router.post(
    '/notifications/read',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = z
        .object({
          ids: z.array(z.string().uuid()).max(200).optional(),
          all: z.boolean().optional(),
        })
        .parse(req.body ?? {});
      let q = db
        .updateTable('notifications')
        .set({ read_at: new Date() })
        .where('user_id', '=', req.user!.id)
        .where('read_at', 'is', null);
      if (!body.all)
        q = q.where(
          'id',
          'in',
          body.ids?.length ? body.ids : ['00000000-0000-0000-0000-000000000000'],
        );
      const r = await q.returning('id').execute();
      res.json({ read: r.length });
    }),
  );

  return router;
}
