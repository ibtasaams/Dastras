import { Router } from 'express';
import type { Ctx } from '../../http/context';

/** offers module. TODO: built in a later phase (see docs/IMPLEMENTATION_PLAN.md). */
export function offersRouter(_deps: Ctx): Router {
  void _deps;
  const router = Router();
  return router;
}
