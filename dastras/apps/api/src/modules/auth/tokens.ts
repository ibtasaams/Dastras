/**
 * Access JWT (15 min) + rotating refresh token (30 days, httpOnly cookie) with reuse detection:
 * presenting an already-rotated refresh token revokes the whole token family.
 */
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';

export const ACCESS_TTL_S = 15 * 60;
export const REFRESH_TTL_MS = 30 * 24 * 3600 * 1000;
export const REFRESH_COOKIE = 'dastras_rt';
/** A token rotated less than this long ago is a concurrent refresh, not a stolen token. */
export const REFRESH_RACE_GRACE_MS = 10_000;

export interface AccessClaims {
  sub: string;
  roles: string[];
}

export function signAccess(secret: string, claims: AccessClaims): string {
  return jwt.sign({ roles: claims.roles }, secret, {
    subject: claims.sub,
    expiresIn: ACCESS_TTL_S,
    algorithm: 'HS256',
  });
}

export function verifyAccess(secret: string, token: string): AccessClaims {
  try {
    const p = jwt.verify(token, secret, { algorithms: ['HS256'] }) as jwt.JwtPayload;
    if (!p.sub) throw new Error('no subject');
    return { sub: p.sub, roles: Array.isArray(p.roles) ? p.roles : [] };
  } catch {
    throw new DomainError('UNAUTHENTICATED', 'Please log in again.', 401);
  }
}

const hashToken = (raw: string) => createHash('sha256').update(raw).digest('hex');

export async function issueRefresh(
  db: DB,
  userId: string,
  opts: { familyId?: string; userAgent?: string | null } = {},
): Promise<{ raw: string; id: string }> {
  const raw = randomBytes(32).toString('base64url');
  const row = await db
    .insertInto('refresh_tokens')
    .values({
      user_id: userId,
      family_id: opts.familyId ?? randomUUID(),
      token_hash: hashToken(raw),
      expires_at: new Date(Date.now() + REFRESH_TTL_MS),
      user_agent: opts.userAgent?.slice(0, 200) ?? null,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return { raw, id: row.id };
}

/** Rotate: returns a new refresh token for the same family, or throws (and revokes on reuse). */
export async function rotateRefresh(
  db: DB,
  raw: string,
  userAgent?: string | null,
): Promise<{ userId: string; raw: string }> {
  const outcome = await db.transaction().execute(async (trx) => {
    const current = await trx
      .selectFrom('refresh_tokens')
      .selectAll()
      .where('token_hash', '=', hashToken(raw))
      .forUpdate()
      .executeTakeFirst();
    if (!current) throw new DomainError('UNAUTHENTICATED', 'Please log in again.', 401);

    if (current.revoked_at || current.replaced_by) {
      // Two tabs (or a double-fired effect) refreshing with the same cookie at the same moment:
      // the loser sees a just-rotated token. That isn't theft, so don't kill the session.
      const rotatedJustNow =
        current.replaced_by !== null &&
        current.revoked_at !== null &&
        Date.now() - current.revoked_at.getTime() < REFRESH_RACE_GRACE_MS;
      if (rotatedJustNow) {
        throw new DomainError('REFRESH_RACE', 'Your session was refreshed in another tab.', 409);
      }
      // Real reuse of a rotated token. Return (don't throw) so the revocation below is
      // committed instead of being rolled back with this transaction.
      return { kind: 'reused' as const, familyId: current.family_id };
    }
    if (current.expires_at.getTime() <= Date.now()) {
      throw new DomainError('UNAUTHENTICATED', 'Your session expired. Please log in again.', 401);
    }

    const next = await issueRefresh(trx as unknown as DB, current.user_id, {
      familyId: current.family_id,
      userAgent,
    });
    await trx
      .updateTable('refresh_tokens')
      .set({ replaced_by: next.id, revoked_at: new Date() })
      .where('id', '=', current.id)
      .execute();
    return { kind: 'ok' as const, userId: current.user_id, raw: next.raw };
  });

  if (outcome.kind === 'reused') {
    // Someone may have stolen a token: kill the whole family, then refuse.
    await db
      .updateTable('refresh_tokens')
      .set({ revoked_at: new Date() })
      .where('family_id', '=', outcome.familyId)
      .where('revoked_at', 'is', null)
      .execute();
    throw new DomainError(
      'REFRESH_REUSED',
      'Your session ended for safety. Please log in again.',
      401,
    );
  }
  return { userId: outcome.userId, raw: outcome.raw };
}

export async function revokeRefresh(db: DB, raw: string): Promise<void> {
  const row = await db
    .selectFrom('refresh_tokens')
    .select('family_id')
    .where('token_hash', '=', hashToken(raw))
    .executeTakeFirst();
  if (!row) return;
  await db
    .updateTable('refresh_tokens')
    .set({ revoked_at: new Date() })
    .where('family_id', '=', row.family_id)
    .where('revoked_at', 'is', null)
    .execute();
}
