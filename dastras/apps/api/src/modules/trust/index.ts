/** Trust (§22): POST /reports (S34). Verification + moderation arrive in Phase 7. */
import { Router } from 'express';
import { z } from 'zod';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';

const ReportSchema = z.object({
  targetType: z.enum(['user', 'task', 'offer', 'question', 'message', 'review']),
  targetId: z.string().uuid(),
  reason: z.enum(['spam', 'contact_details', 'offensive', 'scam', 'unsafe', 'other']),
  note: z.string().trim().max(1000).optional(),
});

export function trustRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.post(
    '/reports',
    auth.requireAuth,
    ah(async (req, res) => {
      const r = ReportSchema.parse(req.body);
      await db
        .insertInto('reports')
        .values({
          reporter_id: req.user!.id,
          target_type: r.targetType,
          target_id: r.targetId,
          reason: r.reason,
          note: r.note ?? null,
        })
        .execute();
      res.status(201).json({ received: true });
    }),
  );

  return router;
}
