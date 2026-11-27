/**
 * Auth middleware (§22): requireAuth, optionalAuth, requireRole, requireCanTransact.
 * The user's status and roles are re-read on every request, so an admin action (limit, suspend)
 * takes effect immediately rather than when the 15-minute access token expires.
 */
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { AccountStatus, StaffRole } from '@dastras/shared';
import type { DB } from '../db/client';
import { verifyAccess } from '../modules/auth/tokens';
import { DomainError } from './errors';

export interface AuthUser {
  id: string;
  roles: StaffRole[];
  status: AccountStatus;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

function bearer(req: Request): string | null {
  const h = req.headers.authorization;
  return h?.startsWith('Bearer ') ? h.slice(7) : null;
}

async function load(db: DB, secret: string, token: string): Promise<AuthUser> {
  const claims = verifyAccess(secret, token);
  const row = await db
    .selectFrom('users')
    .select(['id', 'status', 'roles'])
    .where('id', '=', claims.sub)
    .executeTakeFirst();
  if (!row || row.status === 'DEACTIVATED' || row.status === 'CLOSED') {
    throw new DomainError('ACCOUNT_CLOSED', 'This account is no longer active.', 401);
  }
  return { id: row.id, roles: row.roles as StaffRole[], status: row.status };
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Wrap async handlers so rejections reach the error handler. */
export const ah =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

export function makeAuth(db: DB, accessSecret: string) {
  const requireAuth: RequestHandler = ah(async (req, _res, next) => {
    const token = bearer(req);
    if (!token) throw new DomainError('UNAUTHENTICATED', 'Please log in to continue.', 401);
    const user = await load(db, accessSecret, token);
    // §16.5 account: SUSPENDED can only read.
    if (user.status === 'SUSPENDED' && !READ_METHODS.has(req.method)) {
      throw new DomainError(
        'ACCOUNT_SUSPENDED',
        'Your account is suspended. You can still read your tasks and messages.',
        403,
      );
    }
    req.user = user;
    next();
  });

  const optionalAuth: RequestHandler = ah(async (req, _res, next) => {
    const token = bearer(req);
    if (token) {
      try {
        req.user = await load(db, accessSecret, token);
      } catch {
        req.user = undefined;
      }
    }
    next();
  });

  /** Staff only. `super` passes every role check. */
  const requireRole =
    (...roles: StaffRole[]): RequestHandler =>
    (req, _res, next) => {
      const have = req.user?.roles ?? [];
      if (!req.user) return next(new DomainError('UNAUTHENTICATED', 'Please log in.', 401));
      if (have.includes('super') || roles.some((r) => have.includes(r))) return next();
      next(new DomainError('FORBIDDEN', 'Staff only.', 403));
    };

  /** Posting tasks and making offers: blocked for LIMITED and SUSPENDED accounts. */
  const requireCanTransact: RequestHandler = (req, _res, next) => {
    const s = req.user?.status;
    if (s === 'LIMITED' || s === 'SUSPENDED') {
      return next(
        new DomainError(
          'ACCOUNT_LIMITED',
          'Your account is limited, so you can’t post tasks or make offers right now.',
          403,
        ),
      );
    }
    next();
  };

  return { requireAuth, optionalAuth, requireRole, requireCanTransact };
}

export type Auth = ReturnType<typeof makeAuth>;
