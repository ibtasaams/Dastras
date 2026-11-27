/**
 * Tasks (§22, S10–S12, S19–S20, §16.1 DRAFT→OPEN, edit, cancel).
 * Text is masked before it is stored publicly (§19.8); the exact address is returned only to
 * the owner and the assigned Tasker.
 */
import { sql } from 'kysely';
import {
  FLEXIBLE_DUE_DAYS,
  MY_TASK_FILTERS,
  type CreateTaskInput,
  type TaskCard,
  type TaskDetail,
  type UpdateTaskInput,
} from '@dastras/shared';
import type { z } from 'zod';
import type { CreateTaskSchema, UpdateTaskSchema } from '@dastras/shared';
import type { DB } from '../../db/client';
import type { TaskUpdate } from '../../db/types';
import { DomainError } from '../../core/errors';
import { enqueue } from '../../core/outbox';
import {
  SYSTEM,
  createTask,
  transitionOffer,
  transitionTask,
  type Actor,
  type Trx,
} from '../../core/state';
import { flagHits, flagLowballBudget, maskText, type Masked } from '../trust/moderation';
import { roleStats } from '../users/profile';
import { displayName } from '../users/serialize';
import { cardQuery, pointFrom, toCard } from './cards';

type CreateInput = z.output<typeof CreateTaskSchema>;
type UpdateInput = z.output<typeof UpdateTaskSchema>;
export type { CreateTaskInput, UpdateTaskInput };

const TASK_EXPIRY_DAYS_AFTER_DUE = 7;

function addDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const today = () => new Date().toISOString().slice(0, 10);

/** Photos must be our own uploads, not arbitrary URLs. */
function assertOwnUploads(urls: string[]): void {
  for (const u of urls) {
    if (!/^https?:\/\/[^/]+\/uploads\//.test(u)) {
      throw new DomainError('BAD_PHOTO', 'Upload photos through Dastras.', 422);
    }
  }
}

async function assertCategory(db: DB, categoryId: string | null | undefined): Promise<void> {
  if (!categoryId) return;
  const c = await db
    .selectFrom('categories')
    .select('id')
    .where('id', '=', categoryId)
    .where('active', '=', true)
    .executeTakeFirst();
  if (!c) throw new DomainError('UNKNOWN_CATEGORY', 'Pick a category from the list.', 422);
}

async function replacePhotos(trx: Trx, taskId: string, ownerId: string, urls: string[]) {
  await trx
    .deleteFrom('task_attachments')
    .where('task_id', '=', taskId)
    .where('kind', '=', 'photo')
    .execute();
  if (urls.length) {
    await trx
      .insertInto('task_attachments')
      .values(
        urls.map((url) => ({ task_id: taskId, url, kind: 'photo' as const, uploaded_by: ownerId })),
      )
      .execute();
  }
}

function locationColumns(v: Partial<CreateInput>): Partial<TaskUpdate> {
  if (v.isOnline === true) {
    return { is_online: true, geo: null, address_text: null, area_text: null, city: null };
  }
  const out: Partial<TaskUpdate> = {};
  if (v.isOnline === false) out.is_online = false;
  if (v.lat != null && v.lng != null) out.geo = pointFrom(v.lat, v.lng);
  if (v.addressText !== undefined) out.address_text = v.addressText;
  if (v.areaText !== undefined) out.area_text = v.areaText;
  if (v.city !== undefined) out.city = v.city;
  return out;
}

function dueColumns(v: Partial<CreateInput>): Partial<TaskUpdate> {
  if (!v.dateType) return {};
  return {
    date_type: v.dateType,
    due_date:
      v.dateType === 'flexible' ? (v.dueDate ?? addDays(today(), FLEXIBLE_DUE_DAYS)) : v.dueDate!,
    ...(v.timeOfDay !== undefined ? { time_of_day: v.timeOfDay } : {}),
  };
}

// ───────────── create / update / post / cancel / similar ─────────────

export async function createDraft(db: DB, ownerId: string, input: CreateInput): Promise<string> {
  await assertCategory(db, input.categoryId);
  assertOwnUploads(input.photos);
  const title = maskText(input.title);
  const details = maskText(input.details);
  const owner: Actor = { id: ownerId, role: 'owner' };

  return db.transaction().execute(async (trx) => {
    const task = await createTask(
      trx,
      {
        owner_id: ownerId,
        category_id: input.categoryId ?? null,
        title: title.masked,
        title_original: title.original,
        details: details.masked,
        details_original: details.original,
        budget: input.budget * 100,
        invited_tasker_id: input.inviteTaskerId ?? null,
        ...dueColumns(input),
        ...locationColumns(input),
      } as never,
      owner,
    );
    await replacePhotos(trx, task.id, ownerId, input.photos);
    await flagHits(trx, {
      targetType: 'task',
      targetId: task.id,
      taskId: task.id,
      authorId: ownerId,
      results: [title.scan, details.scan],
    });
    return task.id;
  });
}

async function lockOwned(trx: Trx, taskId: string, userId: string) {
  const task = await trx
    .selectFrom('tasks')
    .selectAll()
    .where('id', '=', taskId)
    .forUpdate()
    .executeTakeFirst();
  if (!task) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  if (task.owner_id !== userId)
    throw new DomainError('FORBIDDEN', 'Only the task owner can do that.', 403);
  return task;
}

export async function updateTask(
  db: DB,
  taskId: string,
  userId: string,
  input: UpdateInput,
): Promise<void> {
  await assertCategory(db, input.categoryId);
  if (input.photos) assertOwnUploads(input.photos);
  const masks: Masked[] = [];
  const set: Partial<TaskUpdate> = { ...dueColumns(input), ...locationColumns(input) };
  if (input.title !== undefined) {
    const m = maskText(input.title);
    masks.push(m);
    set.title = m.masked;
    set.title_original = m.original;
  }
  if (input.details !== undefined) {
    const m = maskText(input.details);
    masks.push(m);
    set.details = m.masked;
    set.details_original = m.original;
  }
  if (input.categoryId !== undefined) set.category_id = input.categoryId;
  if (input.budget !== undefined) set.budget = input.budget * 100;

  await db.transaction().execute(async (trx) => {
    const task = await lockOwned(trx, taskId, userId);
    if (task.status === 'OPEN') {
      // §16.1 OPEN --edit--> OPEN; Taskers with live offers are told about the change.
      await transitionTask(trx, taskId, 'edit', { id: userId, role: 'owner' }, { set });
      await enqueue(trx, 'task.edited', { taskId });
    } else if (task.status === 'DRAFT') {
      if (Object.keys(set).length)
        await trx.updateTable('tasks').set(set).where('id', '=', taskId).execute();
    } else {
      throw new DomainError('TASK_LOCKED', 'A task can only be edited before it is assigned.', 409);
    }
    if (input.photos) await replacePhotos(trx, taskId, userId, input.photos);
    await flagHits(trx, {
      targetType: 'task',
      targetId: taskId,
      taskId,
      authorId: userId,
      results: masks.map((m) => m.scan),
    });
  });
}

export async function postTask(db: DB, taskId: string, userId: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const task = await lockOwned(trx, taskId, userId);
    if (task.status !== 'DRAFT')
      throw new DomainError('ALREADY_POSTED', 'This task is already posted.', 409);
    if (!task.is_online && !task.geo) {
      throw new DomainError(
        'LOCATION_REQUIRED',
        'Add where the task is, or mark it as online.',
        422,
      );
    }
    const due = task.due_date ?? addDays(today(), FLEXIBLE_DUE_DAYS);
    const expiresAt = new Date(`${addDays(due, TASK_EXPIRY_DAYS_AFTER_DUE)}T23:59:59+05:00`);

    await transitionTask(
      trx,
      taskId,
      'post',
      { id: userId, role: 'owner' },
      {
        set: { due_date: due, expires_at: expiresAt },
      },
    );

    if (task.category_id) {
      const cat = await trx
        .selectFrom('categories')
        .select('budget_min')
        .where('id', '=', task.category_id)
        .executeTakeFirst();
      if (cat && task.budget < cat.budget_min) {
        await flagLowballBudget(trx, {
          taskId,
          authorId: userId,
          budget: task.budget,
          categoryMin: cat.budget_min,
          title: task.title,
        });
      }
    }
    if (task.invited_tasker_id && task.invited_tasker_id !== userId) {
      await trx
        .insertInto('task_invites')
        .values({ task_id: taskId, tasker_id: task.invited_tasker_id })
        .onConflict((oc) => oc.doNothing())
        .execute();
    }
    await enqueue(trx, 'task.posted', {
      taskId,
      ownerId: userId,
      invitedTaskerId: task.invited_tasker_id,
    });
  });
}

export async function cancelOpenTask(db: DB, taskId: string, userId: string): Promise<void> {
  await db.transaction().execute(async (trx) => {
    const task = await lockOwned(trx, taskId, userId);
    if (task.status !== 'OPEN') {
      throw new DomainError(
        'CANNOT_CANCEL',
        task.status === 'DRAFT'
          ? 'Drafts aren’t posted yet, so there’s nothing to cancel.'
          : 'After assignment, send a cancellation request instead.',
        409,
      );
    }
    await transitionTask(trx, taskId, 'cancel', { id: userId, role: 'owner' });
    const live = await trx
      .selectFrom('offers')
      .select('id')
      .where('task_id', '=', taskId)
      .where('status', 'in', ['PENDING', 'EXPIRED'])
      .execute();
    for (const o of live) await transitionOffer(trx, o.id, 'close', SYSTEM);
    await enqueue(trx, 'task.cancelled', { taskId, offerIds: live.map((o) => o.id) });
  });
}

export async function postSimilar(db: DB, taskId: string, userId: string): Promise<string> {
  const t = await db.selectFrom('tasks').selectAll().where('id', '=', taskId).executeTakeFirst();
  if (!t || t.owner_id !== userId) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  return db.transaction().execute(async (trx) => {
    const copy = await createTask(
      trx,
      {
        owner_id: userId,
        category_id: t.category_id,
        title: t.title,
        title_original: t.title_original,
        details: t.details,
        details_original: t.details_original,
        date_type: 'flexible',
        due_date: addDays(today(), FLEXIBLE_DUE_DAYS),
        time_of_day: t.time_of_day,
        is_online: t.is_online,
        address_text: t.address_text,
        area_text: t.area_text,
        city: t.city,
        geo: t.geo ? sql`${t.geo}::geography` : null,
        budget: t.budget,
      } as never,
      { id: userId, role: 'owner' },
    );
    const photos = await trx
      .selectFrom('task_attachments')
      .select('url')
      .where('task_id', '=', taskId)
      .where('kind', '=', 'photo')
      .execute();
    await replacePhotos(
      trx,
      copy.id,
      userId,
      photos.map((p) => p.url),
    );
    return copy.id;
  });
}

// ───────────── reads ─────────────

export async function getTask(
  db: DB,
  taskId: string,
  viewerId: string | null,
): Promise<TaskDetail> {
  const row = await db
    .selectFrom('tasks as t')
    .innerJoin('users as o', 'o.id', 't.owner_id')
    .leftJoin('categories as c', 'c.id', 't.category_id')
    .select([
      't.id',
      't.title',
      't.details',
      't.status',
      't.area_text',
      't.city',
      't.address_text',
      't.is_online',
      't.is_private',
      't.budget',
      't.price_current',
      't.date_type',
      't.due_date',
      't.time_of_day',
      't.offers_count',
      't.posted_at',
      't.created_at',
      't.expires_at',
      't.tasker_id',
      't.title_original',
      't.details_original',
      'o.id as owner_id',
      'o.first_name',
      'o.last_name',
      'o.avatar_url',
      'c.id as cat_id',
      'c.slug as cat_slug',
      'c.name_en as cat_en',
      'c.name_ur as cat_ur',
      sql<number | null>`ST_Y(t.geo::geometry)`.as('lat'),
      sql<number | null>`ST_X(t.geo::geometry)`.as('lng'),
    ])
    .where('t.id', '=', taskId)
    .executeTakeFirst();

  const isOwner = !!row && viewerId === row.owner_id;
  const isAssignedTasker = !!row && !!viewerId && viewerId === row.tasker_id;
  if (!row || ((row.status === 'DRAFT' || row.is_private) && !isOwner && !isAssignedTasker)) {
    throw new DomainError('NOT_FOUND', 'This task isn’t available.', 404);
  }
  const canSeeExact = isOwner || isAssignedTasker;

  const [photos, ownerStats] = await Promise.all([
    db
      .selectFrom('task_attachments')
      .select(['id', 'url'])
      .where('task_id', '=', taskId)
      .where('kind', '=', 'photo')
      .orderBy('created_at')
      .execute(),
    roleStats(db, row.owner_id, 'customer'),
  ]);

  const round = (n: number | null) => (n === null ? null : Math.round(n * 100) / 100);
  return {
    id: row.id,
    title: row.title,
    details: row.details,
    status: row.status,
    areaText: row.area_text,
    city: row.city,
    isOnline: row.is_online,
    budget: row.budget,
    priceCurrent: row.price_current,
    dateType: row.date_type,
    dueDate: row.due_date,
    timeOfDay: row.time_of_day,
    offersCount: row.offers_count,
    postedAt: row.posted_at?.toISOString() ?? null,
    createdAt: row.created_at.toISOString(),
    expiresAt: row.expires_at?.toISOString() ?? null,
    distanceKm: null,
    approxLat: row.is_online ? null : round(row.lat),
    approxLng: row.is_online ? null : round(row.lng),
    exactLat: canSeeExact ? row.lat : null,
    exactLng: canSeeExact ? row.lng : null,
    addressText: canSeeExact ? row.address_text : null,
    category: row.cat_id
      ? { id: row.cat_id, slug: row.cat_slug!, nameEn: row.cat_en!, nameUr: row.cat_ur! }
      : null,
    owner: {
      id: row.owner_id,
      displayName: displayName(row.first_name, row.last_name),
      avatarUrl: row.avatar_url,
      rating: ownerStats.rating,
      ratingCount: ownerStats.ratingCount,
      completionRate: ownerStats.completionRate,
    },
    taskerId: canSeeExact ? row.tasker_id : null,
    thumbnailUrl: photos[0]?.url ?? null,
    photos,
    viewer: { isOwner, isAssignedTasker, loggedIn: !!viewerId },
    hiddenContactDetails: isOwner && !!(row.title_original || row.details_original),
  };
}

/** Raw editable values for the owner's edit form (S12 More options → Edit). */
export async function getTaskForEdit(db: DB, taskId: string, userId: string) {
  const t = await db
    .selectFrom('tasks')
    .select([
      'id',
      'status',
      'owner_id',
      'title',
      'details',
      'category_id',
      'date_type',
      'due_date',
      'time_of_day',
      'is_online',
      'address_text',
      'area_text',
      'city',
      'budget',
      sql<number | null>`ST_Y(geo::geometry)`.as('lat'),
      sql<number | null>`ST_X(geo::geometry)`.as('lng'),
    ])
    .where('id', '=', taskId)
    .executeTakeFirst();
  if (!t || t.owner_id !== userId) throw new DomainError('NOT_FOUND', 'Task not found', 404);
  const photos = await db
    .selectFrom('task_attachments')
    .select('url')
    .where('task_id', '=', taskId)
    .where('kind', '=', 'photo')
    .orderBy('created_at')
    .execute();
  return {
    id: t.id,
    status: t.status,
    title: t.title,
    details: t.details,
    categoryId: t.category_id,
    dateType: t.date_type,
    dueDate: t.due_date,
    timeOfDay: t.time_of_day,
    isOnline: t.is_online,
    addressText: t.address_text,
    areaText: t.area_text,
    city: t.city,
    lat: t.lat,
    lng: t.lng,
    budget: t.budget / 100,
    photos: photos.map((p) => p.url),
  };
}

const MY_TASK_STATUSES: Record<(typeof MY_TASK_FILTERS)[number], string[] | null> = {
  all: null,
  open: ['OPEN'],
  assigned: ['ASSIGNED', 'DISPUTED'],
  completed: ['COMPLETED', 'CLOSED'],
  cancelled: ['CANCELLED', 'EXPIRED'],
  drafts: ['DRAFT'],
};

export async function myPostedTasks(
  db: DB,
  userId: string,
  filter: (typeof MY_TASK_FILTERS)[number],
): Promise<TaskCard[]> {
  let q = cardQuery(db, null).where('t.owner_id', '=', userId);
  const statuses = MY_TASK_STATUSES[filter];
  if (statuses) q = q.where('t.status', 'in', statuses as never);
  const rows = await q.orderBy('t.created_at', 'desc').limit(100).execute();
  return rows.map(toCard);
}

export async function recentOpenTasks(db: DB, limit: number): Promise<TaskCard[]> {
  const rows = await cardQuery(db, null)
    .where('t.status', '=', 'OPEN')
    .where('t.is_private', '=', false)
    .orderBy('t.posted_at', 'desc')
    .limit(limit)
    .execute();
  return rows.map(toCard);
}
