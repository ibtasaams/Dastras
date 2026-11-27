/**
 * Offers (§22): POST /tasks/:id/offers · PATCH /offers/:id · POST /offers/:id/withdraw
 * · POST /offers/:id/extend · GET /offers/preview · GET /tasks/:id/offers (ranked)
 * · POST /offers/:id/replies · GET /me/offers?tab=
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  CreateOfferSchema,
  ExtendOfferSchema,
  MY_OFFER_TABS,
  OFFER_SORTS,
  OfferReplySchema,
  UpdateOfferSchema,
} from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { logger } from '../../lib/logger';
import {
  createOffer,
  extendOffer,
  listTaskOffers,
  logImpression,
  myTaskerItems,
  previewOffer,
  replyToOffer,
  updateOffer,
  withdrawOffer,
} from './service';

const uuid = z.string().uuid();
const IMPRESSION_THROTTLE_S = 10 * 60;

export function offersRouter(ctx: Ctx): Router {
  const { db, auth, kv } = ctx;
  const router = Router();

  router.get(
    '/offers/preview',
    auth.requireAuth,
    ah(async (req, res) => {
      const q = z
        .object({ taskId: uuid, amount: z.coerce.number().int().min(1).max(10_000_000) })
        .parse(req.query);
      res.json(await previewOffer(db, q.taskId, req.user!.id, q.amount));
    }),
  );

  router.get(
    '/tasks/:id/offers',
    auth.optionalAuth,
    ah(async (req, res) => {
      const taskId = uuid.parse(req.params.id);
      const sort = z.enum(OFFER_SORTS).default('recommended').parse(req.query.sort);
      const { impression, ...body } = await listTaskOffers(db, taskId, req.user?.id ?? null, sort);
      if (impression && req.user) {
        const fresh = await kv.setNx(`imp:${taskId}:${req.user.id}`, '1', IMPRESSION_THROTTLE_S);
        if (fresh) {
          logImpression(db, taskId, req.user.id, impression).catch((err: Error) =>
            logger.warn({ err: err.message }, 'offer impression not logged'),
          );
        }
      }
      res.json(body);
    }),
  );

  router.post(
    '/tasks/:id/offers',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      const taskId = uuid.parse(req.params.id);
      await createOffer(db, taskId, req.user!.id, CreateOfferSchema.parse(req.body));
      const { impression: _i, ...body } = await listTaskOffers(
        db,
        taskId,
        req.user!.id,
        'recommended',
      );
      void _i;
      res.status(201).json(body);
    }),
  );

  router.patch(
    '/offers/:id',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      await updateOffer(
        db,
        uuid.parse(req.params.id),
        req.user!.id,
        UpdateOfferSchema.parse(req.body),
      );
      res.status(204).end();
    }),
  );

  router.post(
    '/offers/:id/withdraw',
    auth.requireAuth,
    ah(async (req, res) => {
      await withdrawOffer(db, uuid.parse(req.params.id), req.user!.id);
      res.status(204).end();
    }),
  );

  router.post(
    '/offers/:id/extend',
    auth.requireAuth,
    auth.requireCanTransact,
    ah(async (req, res) => {
      await extendOffer(
        db,
        uuid.parse(req.params.id),
        req.user!.id,
        ExtendOfferSchema.parse(req.body),
      );
      res.status(204).end();
    }),
  );

  router.post(
    '/offers/:id/replies',
    auth.requireAuth,
    ah(async (req, res) => {
      const { body } = OfferReplySchema.parse(req.body);
      const hidden = await replyToOffer(db, uuid.parse(req.params.id), req.user!.id, body);
      res.status(201).json({ hidden });
    }),
  );

  router.get(
    '/me/offers',
    auth.requireAuth,
    ah(async (req, res) => {
      const tab = z.enum(MY_OFFER_TABS).default('pending').parse(req.query.tab);
      res.json(await myTaskerItems(db, req.user!.id, tab));
    }),
  );

  return router;
}
