/**
 * Reviews (§6.3, §16.5, S33): POST /tasks/:id/reviews · GET /tasks/:id/reviews/state
 * Double-blind: a review stays HIDDEN until the other side reviews (then both publish together)
 * or 14 days pass (Phase 8 job). Stars without text count toward the average only.
 */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import { ReviewSchema, type TaskReviewState } from '@dastras/shared';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { SYSTEM, createReview, transitionReview, type Trx } from '../../core/state';
import { maskText, flagHits } from '../trust/moderation';

const uuid = z.string().uuid();
const WINDOW_DAYS = 14;

interface TaskForReview {
  id: string;
  owner_id: string;
  tasker_id: string | null;
  status: string;
  released_at: Date | null;
  cancelled_at: Date | null;
}

function windowEnd(t: TaskForReview): Date | null {
  const start =
    t.status === 'CLOSED'
      ? t.released_at
      : t.status === 'CANCELLED' && t.tasker_id
        ? t.cancelled_at
        : null;
  return start ? new Date(start.getTime() + WINDOW_DAYS * 864e5) : null;
}

/** Publish a HIDDEN review and add its stars to the reviewee's rating. */
export async function publishReview(trx: Trx, reviewId: string): Promise<void> {
  const r = (await transitionReview(trx, reviewId, 'publish', SYSTEM)) as {
    reviewee_id: string;
    reviewee_role: string;
    stars: number;
  };
  await sql`UPDATE user_stats SET rating_sum = rating_sum + ${r.stars}, rating_count = rating_count + 1
            WHERE user_id = ${r.reviewee_id} AND role = ${r.reviewee_role}`.execute(trx);
}

async function reviewState(db: DB, taskId: string, userId: string): Promise<TaskReviewState> {
  const t = await db
    .selectFrom('tasks')
    .select(['id', 'owner_id', 'tasker_id', 'status', 'released_at', 'cancelled_at'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!t || (userId !== t.owner_id && userId !== t.tasker_id))
    throw new DomainError('NOT_FOUND', 'Task not found', 404);
  const rows = await db
    .selectFrom('reviews')
    .select(['reviewer_id', 'stars', 'body', 'status'])
    .where('task_id', '=', taskId)
    .execute();
  const mine = rows.find((r) => r.reviewer_id === userId) ?? null;
  const theirs = rows.find((r) => r.reviewer_id !== userId) ?? null;
  const end = windowEnd(t);
  const reason = !end
    ? 'You can review once payment is released.'
    : end < new Date()
      ? 'The 14-day review window has closed.'
      : mine
        ? 'You already reviewed this task.'
        : null;
  return {
    canReview: reason === null,
    reason,
    windowEndsAt: end?.toISOString() ?? null,
    mine: mine ? { stars: mine.stars, body: mine.body, status: mine.status } : null,
    theirs:
      theirs && theirs.status === 'PUBLISHED' ? { stars: theirs.stars, body: theirs.body } : null,
  };
}

export function reviewsRouter(ctx: Ctx): Router {
  const { db, auth } = ctx;
  const router = Router();

  router.get(
    '/tasks/:id/reviews/state',
    auth.requireAuth,
    ah(async (req, res) => {
      res.json(await reviewState(db, uuid.parse(req.params.id), req.user!.id));
    }),
  );

  router.post(
    '/tasks/:id/reviews',
    auth.requireAuth,
    ah(async (req, res) => {
      const taskId = uuid.parse(req.params.id);
      const input = ReviewSchema.parse(req.body);
      const me = req.user!.id;
      const body = input.body?.trim() ? maskText(input.body.trim()) : null;

      await db.transaction().execute(async (trx) => {
        const t = await trx
          .selectFrom('tasks')
          .select(['id', 'owner_id', 'tasker_id', 'status', 'released_at', 'cancelled_at'])
          .where('id', '=', taskId)
          .forUpdate()
          .executeTakeFirst();
        if (!t || (me !== t.owner_id && me !== t.tasker_id) || !t.tasker_id)
          throw new DomainError('NOT_FOUND', 'Task not found', 404);
        const end = windowEnd(t);
        if (!end)
          throw new DomainError('REVIEW_NOT_OPEN', 'You can review once payment is released.', 409);
        if (end < new Date())
          throw new DomainError(
            'REVIEW_WINDOW_CLOSED',
            'The 14-day review window has closed.',
            409,
          );
        const isCustomer = me === t.owner_id;
        if (!isCustomer && input.photos.length)
          throw new DomainError(
            'PHOTOS_CUSTOMER_ONLY',
            'Only Customers can add photos to a review.',
            422,
          );
        const existing = await trx
          .selectFrom('reviews')
          .select('id')
          .where('task_id', '=', taskId)
          .where('reviewer_id', '=', me)
          .executeTakeFirst();
        if (existing)
          throw new DomainError('ALREADY_REVIEWED', 'You already reviewed this task.', 409);

        const created = (await createReview(
          trx,
          {
            task_id: taskId,
            reviewer_id: me,
            reviewee_id: isCustomer ? t.tasker_id : t.owner_id,
            reviewee_role: isCustomer ? 'tasker' : 'customer',
            stars: input.stars,
            body: body?.masked ?? null,
            photos: input.photos,
          },
          { id: me, role: 'user' },
        )) as { id: string };
        if (body)
          await flagHits(trx, {
            targetType: 'review',
            targetId: created.id,
            taskId,
            authorId: me,
            results: [body.scan],
          });

        // Double-blind: when both sides are in, publish both together.
        const other = await trx
          .selectFrom('reviews')
          .select(['id', 'status'])
          .where('task_id', '=', taskId)
          .where('reviewer_id', '!=', me)
          .executeTakeFirst();
        if (other && other.status === 'HIDDEN') {
          await publishReview(trx, other.id);
          await publishReview(trx, created.id);
          await enqueue(trx, 'review.published', { taskId, userIds: [t.owner_id, t.tasker_id] });
        } else {
          await enqueue(trx, 'review.submitted', {
            taskId,
            reviewerId: me,
            revieweeId: isCustomer ? t.tasker_id : t.owner_id,
          });
        }
      });
      res.status(201).json(await reviewState(db, taskId, me));
    }),
  );

  return router;
}
