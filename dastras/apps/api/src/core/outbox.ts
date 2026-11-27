/**
 * Transactional outbox (CLAUDE.md rule 10). Business code writes an outbox row inside its
 * transaction; the worker (Phase 6) delivers notifications, socket emits and job scheduling.
 */
import type { Kysely } from 'kysely';
import type { Database } from '../db/types';

export type OutboxEvent =
  | 'task.posted'
  | 'task.edited'
  | 'task.cancelled'
  | 'question.asked'
  | 'question.answered'
  | 'offer.created'
  | 'offer.updated'
  | 'offer.withdrawn'
  | 'task.assigned'
  | 'task.assigned_to_other'
  | 'payment.requested'
  | 'payment.released'
  | 'review.submitted'
  | 'review.published'
  | 'message.created'
  | 'dispute.opened'
  | 'dispute.updated'
  | 'dispute.decided'
  | 'verification.decided'
  | 'task.change'
  | 'release.reminder'
  | 'task.expired'
  | 'task.invited'
  | 'rebook.requested'
  | 'rebook.offered'
  | 'rebook.declined';

export async function enqueue(
  db: Kysely<Database>,
  event: OutboxEvent,
  payload: Record<string, unknown>,
): Promise<void> {
  await db
    .insertInto('outbox')
    .values({ event, payload: JSON.stringify(payload) })
    .execute();
}
