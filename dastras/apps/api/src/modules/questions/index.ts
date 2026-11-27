import { Router } from 'express';
import type { Ctx } from '../../http/context';

/** questions module. TODO: built in a later phase (see docs/IMPLEMENTATION_PLAN.md). */
export function questionsRouter(_deps: Ctx): Router {
  void _deps;
  const router = Router();
  return router;
}
