import type { Router } from 'express';
import type { Ctx } from '../http/context';
import { authRouter } from './auth';
import { usersRouter } from './users';
import { categoriesRouter } from './categories';
import { tasksRouter } from './tasks';
import { questionsRouter } from './questions';
import { offersRouter } from './offers';
import { paymentsRouter } from './payments';
import { messagingRouter } from './messaging';
import { reviewsRouter } from './reviews';
import { trustRouter } from './trust';
import { notificationsRouter } from './notifications';
import { alertsRouter } from './alerts';
import { disputesRouter } from './disputes';
import { adminRouter } from './admin';
import { changesRouter } from './changes';
import { invitesRouter } from './invites';
import { rebookingRouter } from './rebooking';
import { accountRouter } from './account';
import { trackingRouter } from './tracking';

/**
 * Mount points under /api/v1. Most modules own several top-level paths (§22: /tasks, /me/tasks,
 * /offers …), so they mount at "/" and declare full paths inside. Admin is isolated under /admin.
 */
export function moduleRouters(deps: Ctx): [string, Router][] {
  return [
    ['/auth', authRouter(deps)],
    ['/admin', adminRouter(deps)],
    ['/', usersRouter(deps)],
    ['/', categoriesRouter(deps)],
    ['/', tasksRouter(deps)],
    ['/', questionsRouter(deps)],
    ['/', offersRouter(deps)],
    ['/', paymentsRouter(deps)],
    ['/', messagingRouter(deps)],
    ['/', reviewsRouter(deps)],
    ['/', trustRouter(deps)],
    ['/', notificationsRouter(deps)],
    ['/', alertsRouter(deps)],
    ['/', disputesRouter(deps)],
    ['/', changesRouter(deps)],
    ['/', invitesRouter(deps)],
    ['/', rebookingRouter(deps)],
    ['/', accountRouter(deps)],
    ['/', trackingRouter(deps)],
  ];
}
