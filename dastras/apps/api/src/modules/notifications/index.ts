import { Router } from 'express';
import type { Ctx } from '../../http/context';

/** notifications module. TODO: built in a later phase (see docs/IMPLEMENTATION_PLAN.md). */
export function notificationsRouter(_deps: Ctx): Router {
  void _deps;
  const router = Router();
  return router;
}
