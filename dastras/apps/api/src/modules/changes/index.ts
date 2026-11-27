/**
 * Phase 8 routes (§22): GET /tasks/:id/changes
 *  S29 POST /tasks/:id/price-increases (Idempotency-Key) · POST /price-increases/:id/{approve|decline|withdraw}
 *  S30 POST /tasks/:id/reschedules · POST /reschedules/:id/{accept|decline|withdraw}
 *  S31 POST /tasks/:id/cancellations · POST /cancellations/:id/{accept|reject|withdraw}
 */
import { Router } from 'express';
import { z } from 'zod';
import {
  CancellationSchema,
  DeclineSchema,
  PriceIncreaseSchema,
  RescheduleSchema,
} from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { idempotent } from '../../core/idempotency';
import {
  answerCancellation,
  answerPriceIncrease,
  answerReschedule,
  requestCancellation,
  requestPriceIncrease,
  requestReschedule,
  taskChanges,
} from './service';

const uuid = z.string().uuid();
const optionalReason = z.object({ reason: z.string().trim().max(500).optional() });

export function changesRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/tasks/:id/changes',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(await taskChanges(db, uuid.parse(req.params.id), req.user!.id));
    }),
  );

  // ── S29 ──
  router.post(
    '/tasks/:id/price-increases',
    auth.requireAuth,
    auth.requireCanTransact,
    idempotent(db, 'price-increase', async (req) => {
      const body = PriceIncreaseSchema.parse(req.body);
      const result = await requestPriceIncrease(db, {
        taskId: uuid.parse(req.params.id),
        userId: req.user!.id,
        ...body,
      });
      return { status: 201, body: result };
    }),
  );
  router.post(
    '/price-increases/:id/approve',
    auth.requireAuth,
    idempotent(db, 'price-increase-approve', async (req) => {
      await answerPriceIncrease(db, {
        requestId: uuid.parse(req.params.id),
        userId: req.user!.id,
        action: 'approve',
      });
      return { status: 200, body: { ok: true } };
    }),
  );
  router.post(
    '/price-increases/:id/decline',
    auth.requireAuth,
    ah(async (req, res) => {
      const { reason } = DeclineSchema.parse(req.body);
      await answerPriceIncrease(db, {
        requestId: uuid.parse(req.params.id),
        userId: req.user!.id,
        action: 'decline',
        reason,
      });
      res.status(204).end();
    }),
  );
  router.post(
    '/price-increases/:id/withdraw',
    auth.requireAuth,
    ah(async (req, res) => {
      await answerPriceIncrease(db, {
        requestId: uuid.parse(req.params.id),
        userId: req.user!.id,
        action: 'withdraw',
      });
      res.status(204).end();
    }),
  );

  // ── S30 ──
  router.post(
    '/tasks/:id/reschedules',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = RescheduleSchema.parse(req.body);
      res.status(201).json(
        await requestReschedule(db, {
          taskId: uuid.parse(req.params.id),
          userId: req.user!.id,
          ...body,
        }),
      );
    }),
  );
  router.post(
    '/reschedules/:id/:action',
    auth.requireAuth,
    ah(async (req, res) => {
      await answerReschedule(db, {
        requestId: uuid.parse(req.params.id),
        userId: req.user!.id,
        action: z.enum(['accept', 'decline', 'withdraw']).parse(req.params.action),
      });
      res.status(204).end();
    }),
  );

  // ── S31 ──
  router.post(
    '/tasks/:id/cancellations',
    auth.requireAuth,
    ah(async (req, res) => {
      const body = CancellationSchema.parse(req.body);
      res.status(201).json(
        await requestCancellation(db, {
          taskId: uuid.parse(req.params.id),
          userId: req.user!.id,
          ...body,
        }),
      );
    }),
  );
  router.post(
    '/cancellations/:id/:action',
    auth.requireAuth,
    ah(async (req, res) => {
      const { reason } = optionalReason.parse(req.body ?? {});
      await answerCancellation(db, {
        requestId: uuid.parse(req.params.id),
        userId: req.user!.id,
        action: z.enum(['accept', 'reject', 'withdraw']).parse(req.params.action),
        reason,
      });
      res.status(204).end();
    }),
  );

  return router;
}
