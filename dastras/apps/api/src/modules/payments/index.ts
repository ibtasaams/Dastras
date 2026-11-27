/**
 * Assignment and money (§22): POST /tasks/:id/accept · GET /tasks/:id/accept-quote
 * · POST /tasks/:id/request-payment · POST /tasks/:id/remind · POST /tasks/:id/release
 * · GET /tasks/:id/receipt · GET /me/payments · /me/earnings · /me/payouts · /me/credits
 * · GET /me/wallet (demo MockWallet balance)
 */
import { Router } from 'express';
import { z } from 'zod';
import { AcceptSchema, ReleaseSchema, RequestPaymentSchema } from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { idempotent } from '../../core/idempotency';
import { acceptOffer, acceptQuote } from './accept';
import { releasePayment, remindToRelease, requestPayment } from './completion';
import { MockWallet } from './mock-wallet';
import { myCredits, myEarnings, myPayments, myPayouts, receipt } from './queries';

const uuid = z.string().uuid();
const REMIND_EVERY_S = 24 * 3600;

export function paymentsRouter(ctx: Ctx): Router {
  const { db, auth, kv } = ctx;
  const router = Router();

  router.get(
    '/tasks/:id/accept-quote',
    auth.requireAuth,
    ah(async (req, res) => {
      const offerId = uuid.parse(req.query.offerId);
      res.json(await acceptQuote(db, uuid.parse(req.params.id), offerId, req.user!.id));
    }),
  );

  router.post(
    '/tasks/:id/accept',
    auth.requireAuth,
    auth.requireCanTransact,
    idempotent(db, 'accept', async (req) => {
      const body = AcceptSchema.parse(req.body);
      const result = await acceptOffer(db, {
        taskId: uuid.parse(req.params.id),
        offerId: body.offerId,
        ownerId: req.user!.id,
        useCredits: body.useCredits,
      });
      return { status: 200, body: result };
    }),
  );

  router.post(
    '/tasks/:id/request-payment',
    auth.requireAuth,
    ah(async (req, res) => {
      const { photos } = RequestPaymentSchema.parse(req.body ?? {});
      await requestPayment(db, uuid.parse(req.params.id), req.user!.id, photos);
      res.status(204).end();
    }),
  );

  router.post(
    '/tasks/:id/remind',
    auth.requireAuth,
    ah(async (req, res) => {
      const taskId = uuid.parse(req.params.id);
      const fresh = await kv.setNx(`remind:${taskId}`, '1', REMIND_EVERY_S);
      if (!fresh) {
        const ttl = await kv.ttl(`remind:${taskId}`);
        throw new DomainError(
          'REMIND_LIMIT',
          `You can send one reminder a day. Try again in ${Math.ceil(ttl / 3600)} h.`,
          429,
        );
      }
      try {
        await remindToRelease(db, taskId, req.user!.id);
      } catch (err) {
        await kv.del(`remind:${taskId}`);
        throw err;
      }
      res.status(204).end();
    }),
  );

  router.post(
    '/tasks/:id/release',
    auth.requireAuth,
    idempotent(db, 'release', async (req) => {
      const { bonus } = ReleaseSchema.parse(req.body ?? {});
      return {
        status: 200,
        body: await releasePayment(db, uuid.parse(req.params.id), req.user!.id, bonus),
      };
    }),
  );

  router.get(
    '/tasks/:id/receipt',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(await receipt(db, uuid.parse(req.params.id), req.user!.id));
    }),
  );

  router.get(
    '/me/payments',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await myPayments(db, req.user!.id))),
  );
  router.get(
    '/me/earnings',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await myEarnings(db, req.user!.id))),
  );
  router.get(
    '/me/payouts',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await myPayouts(db, req.user!.id))),
  );
  router.get(
    '/me/credits',
    auth.requireAuth,
    ah(async (req, res) => void res.json(await myCredits(db, req.user!.id))),
  );
  router.get(
    '/me/wallet',
    auth.requireAuth,
    ah(
      async (req, res) =>
        void res.json({
          balance: await new MockWallet(db).balance(req.user!.id),
          provider: 'Dastras Wallet (demo)',
        }),
    ),
  );

  return router;
}
