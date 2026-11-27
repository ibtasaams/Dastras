/**
 * Idempotency-Key handling for money endpoints (CLAUDE.md rule 4, §19.5).
 *
 *  - The key is required (header `Idempotency-Key`, 8–128 chars) and scoped per user.
 *  - First request: a row is reserved, the handler runs, and a 2xx response is stored.
 *  - Same key again: the stored response is replayed exactly (no second charge).
 *  - Same key with a different body: 422. Same key while the first is still running: 409.
 *  - If the handler fails (e.g. 402 payment failed) the reservation is removed, so the client
 *    can retry with the same key after fixing the problem.
 */
import { createHash } from 'node:crypto';
import type { Request, RequestHandler, Response } from 'express';
import type { DB } from '../db/client';
import { ah } from './auth';
import { DomainError } from './errors';

export interface IdempotentResult {
  status: number;
  body: unknown;
}

function requestHash(req: Request): string {
  return createHash('sha256')
    .update(`${req.method} ${req.baseUrl}${req.path}\n${JSON.stringify(req.body ?? {})}`)
    .digest('hex');
}

export function idempotent(
  db: DB,
  endpoint: string,
  handler: (req: Request, res: Response) => Promise<IdempotentResult>,
): RequestHandler {
  return ah(async (req, res) => {
    const key = req.get('Idempotency-Key');
    if (!key || key.length < 8 || key.length > 128 || !/^[\w:.-]+$/.test(key)) {
      throw new DomainError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Missing or invalid Idempotency-Key header.',
        400,
      );
    }
    const userId = req.user!.id;
    const hash = requestHash(req);

    const reserved = await db
      .insertInto('idempotency_keys')
      .values({ key, user_id: userId, endpoint, request_hash: hash })
      .onConflict((oc) => oc.columns(['user_id', 'key']).doNothing())
      .returning('key')
      .executeTakeFirst();

    if (!reserved) {
      const prior = await db
        .selectFrom('idempotency_keys')
        .select(['request_hash', 'status_code', 'response', 'endpoint'])
        .where('user_id', '=', userId)
        .where('key', '=', key)
        .executeTakeFirst();
      if (!prior) {
        // Reservation vanished between our insert and read (a failed attempt cleaned up): retry.
        throw new DomainError('IDEMPOTENCY_RETRY', 'Please try again.', 409);
      }
      if (prior.request_hash !== hash || prior.endpoint !== endpoint) {
        throw new DomainError(
          'IDEMPOTENCY_MISMATCH',
          'This Idempotency-Key was used for a different request.',
          422,
        );
      }
      if (prior.status_code === null) {
        throw new DomainError('IN_PROGRESS', 'This payment is already being processed.', 409);
      }
      res.setHeader('Idempotent-Replay', 'true');
      res.status(prior.status_code).json(prior.response);
      return;
    }

    try {
      const result = await handler(req, res);
      await db
        .updateTable('idempotency_keys')
        .set({ status_code: result.status, response: JSON.stringify(result.body ?? null) })
        .where('user_id', '=', userId)
        .where('key', '=', key)
        .execute();
      res.status(result.status).json(result.body);
    } catch (err) {
      await db
        .deleteFrom('idempotency_keys')
        .where('user_id', '=', userId)
        .where('key', '=', key)
        .execute();
      throw err;
    }
  });
}
