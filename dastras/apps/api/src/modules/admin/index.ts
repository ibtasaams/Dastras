/**
 * Admin (§14, §22). Phase 5 adds only the demo payout trigger; Phase 7 builds the console.
 * Every mutation writes audit_log.
 */
import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';
import { audit } from '../../core/audit';
import { runPayouts } from '../payments/completion';

export function adminRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();
  router.use(auth.requireAuth);

  router.post(
    '/payouts/run',
    auth.requireRole('finance', 'admin'),
    ah(async (req, res) => {
      const { reason } = z
        .object({ reason: z.string().trim().min(1).default('Manual payout run') })
        .parse(req.body ?? {});
      const result = await runPayouts(db);
      await audit(db, {
        adminId: req.user!.id,
        action: 'payouts.run',
        target: 'payouts',
        after: result,
        reason,
      });
      res.json(result);
    }),
  );

  return router;
}
