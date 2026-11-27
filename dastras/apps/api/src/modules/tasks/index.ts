/**
 * Tasks (§22): POST /tasks (draft) · POST /tasks/:id/post · GET /tasks (feed) · GET /tasks/recent
 * · GET /tasks/:id · GET /tasks/:id/edit · PATCH /tasks/:id · POST /tasks/:id/cancel
 * · POST /tasks/:id/similar · GET /me/tasks?role=customer&status=
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  CreateTaskSchema,
  FeedQuerySchema,
  MY_TASK_FILTERS,
  UpdateTaskSchema,
} from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { feed } from './feed';
import {
  cancelOpenTask,
  createDraft,
  getTask,
  getTaskForEdit,
  myPostedTasks,
  postSimilar,
  postTask,
  recentOpenTasks,
  updateTask,
} from './service';

const uuid = z.string().uuid();

export function tasksRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/tasks',
    auth.optionalAuth,
    ah(async (req, res) => {
      res.json(await feed(db, FeedQuerySchema.parse(req.query), req.user?.id ?? null));
    }),
  );

  router.get(
    '/tasks/recent',
    ah(async (req, res) => {
      const limit = z.coerce.number().int().min(1).max(20).default(8).parse(req.query.limit);
      res.set('Cache-Control', 'public, max-age=30').json(await recentOpenTasks(db, limit));
    }),
  );

  router.post(
    '/tasks',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      const id = await createDraft(db, req.user!.id, CreateTaskSchema.parse(req.body));
      res.status(201).json(await getTask(db, id, req.user!.id));
    }),
  );

  router.get(
    '/tasks/:id',
    auth.optionalAuth,
    ah(async (req, res) => {
      res.json(await getTask(db, uuid.parse(req.params.id), req.user?.id ?? null));
    }),
  );

  router.get(
    '/tasks/:id/edit',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(await getTaskForEdit(db, uuid.parse(req.params.id), req.user!.id));
    }),
  );

  router.patch(
    '/tasks/:id',
    auth.requireAuth,
    ah(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await updateTask(db, id, req.user!.id, UpdateTaskSchema.parse(req.body));
      res.json(await getTask(db, id, req.user!.id));
    }),
  );

  router.post(
    '/tasks/:id/post',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await postTask(db, id, req.user!.id);
      res.json(await getTask(db, id, req.user!.id));
    }),
  );

  router.post(
    '/tasks/:id/cancel',
    auth.requireAuth,
    ah(async (req, res) => {
      const id = uuid.parse(req.params.id);
      await cancelOpenTask(db, id, req.user!.id);
      res.json(await getTask(db, id, req.user!.id));
    }),
  );

  router.post(
    '/tasks/:id/similar',
    auth.requireAuth,
    ah(async (req, res) => {
      const newId = await postSimilar(db, uuid.parse(req.params.id), req.user!.id);
      res.status(201).json({ id: newId });
    }),
  );

  router.get(
    '/me/tasks',
    auth.requireAuth,
    ah(async (req, res) => {
      const q = z
        .object({
          role: z.enum(['customer']).default('customer'),
          status: z.enum(MY_TASK_FILTERS).default('all'),
        })
        .parse(req.query);
      res.json(await myPostedTasks(db, req.user!.id, q.status));
    }),
  );

  return router;
}
