/**
 * Offers (§22, S12/S13/S20/S21/S22, §16.2). Every status change goes through transitionOffer;
 * ranking is recomputed in the same transaction whenever an offer changes (§19.3).
 */
import { sql } from 'kysely';
import type { z } from 'zod';
import type {
  Badge,
  CreateOfferSchema,
  ExtendOfferSchema,
  OfferDTO,
  OfferPreview,
  OfferReplyDTO,
  OfferTaskerProfile,
  TaskCard,
  TaskOffersResponse,
  UpdateOfferSchema,
} from '@dastras/shared';
import type { DB } from '../../db/client';
import type { Offer } from '../../db/types';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import { SYSTEM, createOffer as createOfferRow, transitionOffer, type Trx } from '../../core/state';
import { currentFeeRules, displayRating, serviceRate } from '../payments/fees';
import { serviceFee } from '../payments/ledger';
import { flagHits, maskText } from '../trust/moderation';
import { displayName } from '../users/serialize';
import { cardQuery, toCard } from '../tasks/cards';
import { isLive, recomputeTaskRanking } from './ranking';

type CreateInput = z.output<typeof CreateOfferSchema>;
type UpdateInput = z.output<typeof UpdateOfferSchema>;
type ExtendInput = z.output<typeof ExtendOfferSchema>;

export const OFFERS_PER_DAY = 30;
const LOWBALL_MESSAGE = 'This offer looks too low. Please enter a fair total price.';

const expiryFrom = (hours: number | null | undefined) =>
  hours ? new Date(Date.now() + hours * 3600 * 1000) : null;

// ───────────── shared checks ─────────────

async function lockTask(trx: Trx, taskId: string) {
  const task = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (!task || task.status === 'DRAFT' || task.is_private)
    throw new DomainError('NOT_FOUND', 'This task isn’t available.', 404);
  return task;
}

async function lockOwnOffer(trx: Trx, offerId: string, taskerId: string) {
  const offer = await trx
    .selectFrom('offers')
    .selectAll()
    .where('id', '=', offerId)
    .forUpdate()
    .executeTakeFirst();
  if (!offer) throw new DomainError('NOT_FOUND', 'Offer not found', 404);
  if (offer.tasker_id !== taskerId)
    throw new DomainError('FORBIDDEN', 'This isn’t your offer.', 403);
  return offer;
}

/** Offers past their expiry move PENDING → EXPIRED (the §20 job does this too; this is the lazy path). */
export async function expireDueOffers(trx: Trx, taskId: string): Promise<void> {
  const due = await trx
    .selectFrom('offers')
    .select('id')
    .where('task_id', '=', taskId)
    .where('status', '=', 'PENDING')
    .where('expires_at', '<=', new Date())
    .execute();
  for (const o of due) await transitionOffer(trx, o.id, 'expire', SYSTEM);
}

/**
 * §19.8 lowball: block if amount < 50% of the budget AND below the category's p10
 * (accepted offers, 90 days, ≥ 20 samples; cold start: category.budget_min).
 */
export async function lowballThreshold(
  trx: Trx | DB,
  categoryId: string | null,
  city: string | null,
): Promise<number> {
  if (!categoryId) return 0;
  const row = await sql<{ n: number; p10: number | null; budget_min: number }>`
    SELECT c.budget_min,
           (SELECT count(*)::int FROM offers o JOIN tasks t ON t.id = o.task_id
             WHERE o.status = 'ACCEPTED' AND t.category_id = c.id
               AND (${city}::text IS NULL OR t.city = ${city})
               AND t.assigned_at > now() - interval '90 days') AS n,
           (SELECT percentile_cont(0.1) WITHIN GROUP (ORDER BY o.amount) FROM offers o JOIN tasks t ON t.id = o.task_id
             WHERE o.status = 'ACCEPTED' AND t.category_id = c.id
               AND (${city}::text IS NULL OR t.city = ${city})
               AND t.assigned_at > now() - interval '90 days') AS p10
    FROM categories c WHERE c.id = ${categoryId}`.execute(trx);
  const r = row.rows[0];
  if (!r) return 0;
  return r.n >= 20 && r.p10 !== null ? Number(r.p10) : Number(r.budget_min);
}

export function isLowball(amount: number, budget: number, p10: number): boolean {
  return amount < 0.5 * budget && amount < p10;
}

async function assertTaskerReady(trx: Trx, taskerId: string): Promise<void> {
  const r = await trx
    .selectFrom('users as u')
    .leftJoin('tasker_profiles as tp', 'tp.user_id', 'u.id')
    .select(['u.avatar_url', 'tp.setup_completed_at'])
    .where('u.id', '=', taskerId)
    .executeTakeFirst();
  if (!r?.setup_completed_at || !r.avatar_url) {
    throw new DomainError(
      'TASKER_SETUP_REQUIRED',
      'Finish your Tasker profile (with a photo) before making offers.',
      403,
    );
  }
}

// ───────────── commands ─────────────

export async function createOffer(
  db: DB,
  taskId: string,
  taskerId: string,
  input: CreateInput,
): Promise<string> {
  const m = maskText(input.message);
  return db.transaction().execute(async (trx) => {
    const task = await lockTask(trx, taskId);
    if (task.owner_id === taskerId)
      throw new DomainError('OWN_TASK', 'You can’t make an offer on your own task.', 422);
    if (task.status !== 'OPEN')
      throw new DomainError('TASK_NOT_OPEN', 'This task isn’t taking offers any more.', 409);
    await assertTaskerReady(trx, taskerId);

    const existing = await trx
      .selectFrom('offers')
      .select('id')
      .where('task_id', '=', taskId)
      .where('tasker_id', '=', taskerId)
      .executeTakeFirst();
    if (existing)
      throw new DomainError(
        'OFFER_EXISTS',
        'You already made an offer on this task. Update it instead.',
        409,
      );

    const today = await trx
      .selectFrom('offers')
      .select(sql<number>`count(*)::int`.as('n'))
      .where('tasker_id', '=', taskerId)
      .where('created_at', '>', new Date(Date.now() - 24 * 3600 * 1000))
      .executeTakeFirstOrThrow();
    if (today.n >= OFFERS_PER_DAY) {
      throw new DomainError(
        'OFFER_LIMIT',
        `You can make up to ${OFFERS_PER_DAY} offers a day. Try again tomorrow.`,
        429,
      );
    }

    const amount = input.amount * 100;
    if (isLowball(amount, task.budget, await lowballThreshold(trx, task.category_id, task.city))) {
      throw new DomainError('LOWBALL', LOWBALL_MESSAGE, 422, { field: 'amount' });
    }

    const offer = await createOfferRow(
      trx,
      {
        task_id: taskId,
        tasker_id: taskerId,
        amount,
        message: m.masked,
        message_original: m.original,
        expires_at: expiryFrom(input.expiresInHours),
      },
      { id: taskerId, role: 'tasker' },
    );
    await trx
      .insertInto('offer_revisions')
      .values({ offer_id: offer.id, amount, message: m.masked, version: 1 })
      .execute();
    await trx
      .updateTable('tasks')
      .set({ offers_count: sql`offers_count + 1` })
      .where('id', '=', taskId)
      .execute();
    await trx
      .updateTable('user_stats')
      .set({ offers_sent: sql`offers_sent + 1` })
      .where('user_id', '=', taskerId)
      .where('role', '=', 'tasker')
      .execute();
    await flagHits(trx, {
      targetType: 'offer',
      targetId: offer.id,
      taskId,
      authorId: taskerId,
      results: [m.scan],
    });
    await recomputeTaskRanking(trx, taskId);
    await enqueue(trx, 'offer.created', {
      taskId,
      offerId: offer.id,
      ownerId: task.owner_id,
      taskerId,
      amount,
    });
    return offer.id;
  });
}

export async function updateOffer(
  db: DB,
  offerId: string,
  taskerId: string,
  input: UpdateInput,
): Promise<void> {
  const m = input.message !== undefined ? maskText(input.message) : null;
  await db.transaction().execute(async (trx) => {
    const offer = await lockOwnOffer(trx, offerId, taskerId);
    const task = await lockTask(trx, offer.task_id);
    if (task.status !== 'OPEN')
      throw new DomainError('TASK_NOT_OPEN', 'This task isn’t taking offers any more.', 409);
    if (!isLive(offer))
      throw new DomainError(
        'OFFER_NOT_PENDING',
        'Only a pending offer can be updated. Extend it first if it expired.',
        409,
      );

    const amount = input.amount !== undefined ? input.amount * 100 : offer.amount;
    if (
      input.amount !== undefined &&
      isLowball(amount, task.budget, await lowballThreshold(trx, task.category_id, task.city))
    ) {
      throw new DomainError('LOWBALL', LOWBALL_MESSAGE, 422, { field: 'amount' });
    }
    const version = offer.version + 1;
    const message = m ? m.masked : offer.message;
    await transitionOffer(
      trx,
      offerId,
      'update',
      { id: taskerId, role: 'tasker' },
      {
        set: {
          amount,
          message,
          ...(m ? { message_original: m.original } : {}),
          ...(input.expiresInHours !== undefined
            ? { expires_at: expiryFrom(input.expiresInHours) }
            : {}),
          version,
        },
        data: { from: offer.amount, to: amount },
      },
    );
    await trx
      .insertInto('offer_revisions')
      .values({ offer_id: offerId, amount, message, version })
      .execute();
    if (m)
      await flagHits(trx, {
        targetType: 'offer',
        targetId: offerId,
        taskId: task.id,
        authorId: taskerId,
        results: [m.scan],
      });
    await recomputeTaskRanking(trx, task.id);
    await enqueue(trx, 'offer.updated', {
      taskId: task.id,
      offerId,
      ownerId: task.owner_id,
      taskerId,
      amount,
    });
  });
}

export async function withdrawOffer(db: DB, offerId: string, taskerId: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const offer = await lockOwnOffer(trx, offerId, taskerId);
    const task = await lockTask(trx, offer.task_id);
    if (task.status !== 'OPEN')
      throw new DomainError('TASK_NOT_OPEN', 'You can only withdraw while the task is open.', 409);
    await transitionOffer(trx, offerId, 'withdraw', { id: taskerId, role: 'tasker' });
    await trx
      .updateTable('tasks')
      .set({ offers_count: sql`GREATEST(offers_count - 1, 0)` })
      .where('id', '=', task.id)
      .execute();
    await recomputeTaskRanking(trx, task.id);
    await enqueue(trx, 'offer.withdrawn', {
      taskId: task.id,
      offerId,
      ownerId: task.owner_id,
      taskerId,
    });
  });
}

/** §16.2 EXPIRED → PENDING with a new expiry ("allowed any time, even after expiry"). */
export async function extendOffer(
  db: DB,
  offerId: string,
  taskerId: string,
  input: ExtendInput,
): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const offer = await lockOwnOffer(trx, offerId, taskerId);
    const task = await lockTask(trx, offer.task_id);
    if (task.status !== 'OPEN')
      throw new DomainError('TASK_NOT_OPEN', 'This task isn’t taking offers any more.', 409);
    await expireDueOffers(trx, task.id);
    const current = await trx
      .selectFrom('offers')
      .select('status')
      .where('id', '=', offerId)
      .executeTakeFirstOrThrow();
    const expires_at = expiryFrom(input.expiresInHours);
    if (current.status === 'EXPIRED') {
      await transitionOffer(
        trx,
        offerId,
        'extend',
        { id: taskerId, role: 'tasker' },
        { set: { expires_at } },
      );
    } else {
      // Still pending: extending is just a new expiry on the same offer.
      await transitionOffer(
        trx,
        offerId,
        'update',
        { id: taskerId, role: 'tasker' },
        { set: { expires_at }, data: { extended: true } },
      );
    }
    await recomputeTaskRanking(trx, task.id);
    await enqueue(trx, 'offer.updated', {
      taskId: task.id,
      offerId,
      ownerId: task.owner_id,
      taskerId,
      extended: true,
    });
  });
}

/** S21 "You'll receive Rs X" using §19.2 with this offer added to the 30-day earnings. */
export async function previewOffer(
  db: DB,
  taskId: string,
  taskerId: string,
  amountRupees: number,
): Promise<OfferPreview> {
  const task = await db
    .selectFrom('tasks')
    .select(['is_rebooking'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!task) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  const amount = amountRupees * 100;
  const rules = await currentFeeRules(db);
  const r = await serviceRate(db, rules, taskerId, amount, { isRebooking: task.is_rebooking });
  const fee = serviceFee(amount, r.rateBps);
  return {
    amount,
    serviceRateBps: r.rateBps,
    serviceFee: fee,
    youReceive: amount - fee,
    tier: r.tier,
    currentTier: r.currentTier,
    isRepeat: r.isRepeat,
    earned30d: r.earned30d,
    nextTier: r.nextTier,
  };
}

/** Public reply under an offer (owner ↔ the offer's Tasker), masked like questions. */
export async function replyToOffer(
  db: DB,
  offerId: string,
  userId: string,
  body: string,
): Promise<boolean> {
  const m = maskText(body);
  await db.transaction().execute(async (trx) => {
    const o = await trx
      .selectFrom('offers as o')
      .innerJoin('tasks as t', 't.id', 'o.task_id')
      .select(['o.id', 'o.task_id', 'o.tasker_id', 't.owner_id', 't.status'])
      .where('o.id', '=', offerId)
      .executeTakeFirst();
    if (!o) throw new DomainError('NOT_FOUND', 'Offer not found', 404);
    if (userId !== o.owner_id && userId !== o.tasker_id)
      throw new DomainError('FORBIDDEN', 'Only the Customer and this Tasker can reply here.', 403);
    if (o.status !== 'OPEN')
      throw new DomainError(
        'TASK_NOT_OPEN',
        'Replies close once a task is assigned. Use private messages.',
        409,
      );
    const r = await trx
      .insertInto('task_questions')
      .values({
        task_id: o.task_id,
        offer_id: offerId,
        author_id: userId,
        body: m.masked,
        body_original: m.original,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await flagHits(trx, {
      targetType: 'question',
      targetId: r.id,
      taskId: o.task_id,
      authorId: userId,
      results: [m.scan],
    });
    await enqueue(trx, 'question.answered', {
      taskId: o.task_id,
      offerId,
      replyId: r.id,
      notifyUserId: userId === o.owner_id ? o.tasker_id : o.owner_id,
    });
  });
  return m.scan.changed;
}

// ───────────── reads ─────────────

async function taskerProfiles(
  db: DB,
  taskerIds: string[],
  categoryId: string | null,
): Promise<Map<string, OfferTaskerProfile>> {
  if (!taskerIds.length) return new Map();
  const rows = await sql<{
    id: string;
    first_name: string | null;
    last_name: string | null;
    avatar_url: string | null;
    rating_sum: number;
    rating_count: number;
    tasks_completed: number;
    id_verified: boolean;
    police_verified: boolean;
    response_rate: number | null;
    l20_total: number;
    l20_bad: number;
    in_category: number;
  }>`
    SELECT u.id, u.first_name, u.last_name, u.avatar_url,
           COALESCE(us.rating_sum, 0) AS rating_sum, COALESCE(us.rating_count, 0) AS rating_count,
           COALESCE(us.tasks_completed, 0) AS tasks_completed,
           COALESCE(tp.id_verified, false) AS id_verified, COALESCE(tp.police_verified, false) AS police_verified,
           tp.response_rate, l20.total AS l20_total, l20.bad AS l20_bad,
           (SELECT count(*)::int FROM tasks tc LEFT JOIN categories cc ON cc.id = tc.category_id
             WHERE tc.tasker_id = u.id AND tc.status = 'CLOSED'
               AND COALESCE(cc.parent_id, cc.id) = (SELECT COALESCE(parent_id, id) FROM categories WHERE id = ${categoryId}::uuid)
           ) AS in_category
    FROM users u
    LEFT JOIN user_stats us ON us.user_id = u.id AND us.role = 'tasker'
    LEFT JOIN tasker_profiles tp ON tp.user_id = u.id
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE x.status = 'CANCELLED' AND x.cancel_responsible = 'tasker')::int AS bad
      FROM (SELECT status, cancel_responsible FROM tasks WHERE tasker_id = u.id AND assigned_at IS NOT NULL
              AND status IN ('CLOSED','CANCELLED') ORDER BY assigned_at DESC LIMIT 20) x
    ) l20 ON true
    WHERE u.id = ANY(${taskerIds}::uuid[])`.execute(db);
  const out = new Map<string, OfferTaskerProfile>();
  for (const r of rows.rows) {
    const badges: Badge[] = [];
    if (r.id_verified)
      badges.push({
        type: 'id_verified',
        label: 'ID verified',
        description: 'CNIC and a selfie were checked by the Dastras team.',
      });
    if (r.police_verified)
      badges.push({
        type: 'police_check',
        label: 'Police certificate',
        description: 'A police character certificate was checked in the last 12 months.',
      });
    out.set(r.id, {
      id: r.id,
      displayName: displayName(r.first_name, r.last_name),
      avatarUrl: r.avatar_url,
      rating: displayRating(r.rating_sum, r.rating_count),
      ratingCount: r.rating_count,
      completionRate: r.l20_total >= 5 ? (r.l20_total - r.l20_bad) / r.l20_total : null,
      tasksInCategory: r.in_category,
      tasksCompleted: r.tasks_completed,
      badges,
      responseRate: r.response_rate,
    });
  }
  return out;
}

async function offerReplies(
  db: DB,
  offerIds: string[],
  ownerId: string,
): Promise<Map<string, OfferReplyDTO[]>> {
  const map = new Map<string, OfferReplyDTO[]>();
  if (!offerIds.length) return map;
  const rows = await db
    .selectFrom('task_questions as q')
    .innerJoin('users as u', 'u.id', 'q.author_id')
    .select([
      'q.id',
      'q.offer_id',
      'q.body',
      'q.author_id',
      'q.created_at',
      'u.first_name',
      'u.last_name',
      'u.avatar_url',
    ])
    .where('q.offer_id', 'in', offerIds)
    .where('q.is_hidden', '=', false)
    .orderBy('q.created_at')
    .execute();
  for (const r of rows) {
    const list = map.get(r.offer_id!) ?? [];
    list.push({
      id: r.id,
      body: r.body,
      author: {
        id: r.author_id,
        displayName: displayName(r.first_name, r.last_name),
        avatarUrl: r.avatar_url,
      },
      createdAt: r.created_at.toISOString(),
      isOwner: r.author_id === ownerId,
    });
    map.set(r.offer_id!, list);
  }
  return map;
}

function toDto(o: Offer, tasker: OfferTaskerProfile, replies: OfferReplyDTO[]): OfferDTO {
  return {
    id: o.id,
    taskId: o.task_id,
    status: o.status,
    amount: o.amount,
    message: o.message,
    expiresAt: o.expires_at?.toISOString() ?? null,
    isExpired:
      o.status === 'EXPIRED' ||
      (o.status === 'PENDING' && !!o.expires_at && o.expires_at <= new Date()),
    isTop: o.is_top,
    rankScore: o.rank_score,
    version: o.version,
    createdAt: o.created_at.toISOString(),
    updatedAt: o.updated_at.toISOString(),
    tasker,
    replies,
  };
}

export async function listTaskOffers(
  db: DB,
  taskId: string,
  viewerId: string | null,
  sort: 'recommended' | 'price' | 'rating',
): Promise<TaskOffersResponse & { impression: { offerIds: string[]; scores: number[] } | null }> {
  const task = await db
    .selectFrom('tasks')
    .select(['owner_id', 'tasker_id', 'status', 'is_private', 'category_id'])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (
    !task ||
    task.status === 'DRAFT' ||
    (task.is_private && viewerId !== task.owner_id && viewerId !== task.tasker_id)
  ) {
    throw new DomainError('NOT_FOUND', 'This task isn’t available.', 404);
  }
  const isOwner = viewerId === task.owner_id;
  // Lazy expiry: offers past their expiry become EXPIRED and the ranking (Top Offer) is redone.
  const overdue = await db
    .selectFrom('offers')
    .select('id')
    .where('task_id', '=', taskId)
    .where('status', '=', 'PENDING')
    .where('expires_at', '<=', new Date())
    .executeTakeFirst();
  if (overdue) {
    await db.transaction().execute(async (trx) => {
      await trx.selectFrom('tasks').select('id').where('id', '=', taskId).forUpdate().execute();
      await expireDueOffers(trx, taskId);
      await recomputeTaskRanking(trx, taskId);
    });
  }
  const rows = await db
    .selectFrom('offers')
    .selectAll()
    .where('task_id', '=', taskId)
    .where('status', '!=', 'WITHDRAWN')
    .execute();
  const visible = isOwner ? rows : rows.filter((o) => o.tasker_id === viewerId);
  const [profiles, replies] = await Promise.all([
    taskerProfiles(db, [...new Set(visible.map((o) => o.tasker_id))], task.category_id),
    offerReplies(
      db,
      visible.map((o) => o.id),
      task.owner_id,
    ),
  ]);
  let dtos = visible.map((o) => toDto(o, profiles.get(o.tasker_id)!, replies.get(o.id) ?? []));

  const rank = (d: OfferDTO) =>
    d.status === 'ACCEPTED' ? 0 : d.isExpired || d.status !== 'PENDING' ? 2 : 1;
  dtos = dtos.sort((a, b) => {
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.isTop !== b.isTop) return a.isTop ? -1 : 1;
    if (sort === 'price') return a.amount - b.amount;
    if (sort === 'rating')
      return (
        (b.tasker.rating ?? 0) - (a.tasker.rating ?? 0) ||
        b.tasker.ratingCount - a.tasker.ratingCount
      );
    return b.rankScore - a.rankScore;
  });

  const mine = viewerId ? (dtos.find((d) => d.tasker.id === viewerId) ?? null) : null;
  return {
    offers: isOwner ? dtos : [],
    count: rows.length,
    mine,
    impression:
      isOwner && dtos.length
        ? { offerIds: dtos.map((d) => d.id), scores: dtos.map((d) => d.rankScore) }
        : null,
  };
}

/** Log (offers shown, offer chosen) for the future ML ranker (§19.3). */
export async function logImpression(
  db: DB,
  taskId: string,
  viewerId: string,
  imp: { offerIds: string[]; scores: number[] },
) {
  await db
    .insertInto('offer_impressions')
    .values({ task_id: taskId, viewer_id: viewerId, offer_ids: imp.offerIds, scores: imp.scores })
    .execute();
}

export interface MyOfferItem {
  task: TaskCard;
  offer: { id: string; amount: number; status: string; isExpired: boolean } | null;
}

/** S22 tabs: Offers pending · Assigned · Awaiting release · Completed · Cancelled. */
export async function myTaskerItems(db: DB, taskerId: string, tab: string): Promise<MyOfferItem[]> {
  const offerTabs: Record<string, { offer: string[]; task?: string[] }> = {
    pending: { offer: ['PENDING', 'EXPIRED'], task: ['OPEN'] },
    cancelled: { offer: ['WITHDRAWN', 'NOT_SELECTED', 'CLOSED'] },
  };
  const taskTabs: Record<string, string[]> = {
    assigned: ['ASSIGNED', 'DISPUTED'],
    awaiting_release: ['COMPLETED'],
    completed: ['CLOSED'],
    cancelled: ['CANCELLED'],
  };
  const items: MyOfferItem[] = [];

  if (offerTabs[tab]) {
    const spec = offerTabs[tab]!;
    let q = cardQuery(db, null)
      .innerJoin('offers as mo', 'mo.task_id', 't.id')
      .select([
        'mo.id as my_offer_id',
        'mo.amount as my_amount',
        'mo.status as my_status',
        'mo.expires_at as my_expires',
      ])
      .where('mo.tasker_id', '=', taskerId)
      .where('mo.status', 'in', spec.offer as never);
    if (spec.task) q = q.where('t.status', 'in', spec.task as never);
    const rows = await q.orderBy('mo.updated_at', 'desc').limit(100).execute();
    for (const r of rows) {
      items.push({
        task: toCard(r),
        offer: {
          id: r.my_offer_id,
          amount: r.my_amount,
          status: r.my_status,
          isExpired: r.my_status === 'EXPIRED' || (!!r.my_expires && r.my_expires <= new Date()),
        },
      });
    }
  }
  if (taskTabs[tab]) {
    const rows = await cardQuery(db, null)
      .where('t.tasker_id', '=', taskerId)
      .where('t.status', 'in', taskTabs[tab] as never)
      .orderBy('t.assigned_at', 'desc')
      .limit(100)
      .execute();
    for (const r of rows) items.push({ task: toCard(r), offer: null });
  }
  return items;
}
