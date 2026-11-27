import { Router } from 'express';
import type { AppDeps } from '../../http/app';

/** reviews module. TODO: built in a later phase (see docs/IMPLEMENTATION_PLAN.md). */
export function reviewsRouter(_deps: AppDeps): Router {
  void _deps;
  const router = Router();
  return router;
}
