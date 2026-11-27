/** S05 public profile (§10). Never exposes phone, email or exact location. */
import { sql } from 'kysely';
import type { Badge, Page, PublicProfile, PublicReview, RoleStats } from '@dastras/shared';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { completionStats, displayRating } from '../payments/fees';
import { displayName } from './serialize';

const MIN_TASKS_FOR_COMPLETION = 5;

export async function roleStats(
  db: DB,
  userId: string,
  role: 'tasker' | 'customer',
): Promise<RoleStats> {
  const s = await db
    .selectFrom('user_stats')
    .select(['rating_sum', 'rating_count', 'tasks_completed'])
    .where('user_id', '=', userId)
    .where('role', '=', role)
    .executeTakeFirst();
  const completion = await completionStats(db, userId, role);
  return {
    rating: displayRating(s?.rating_sum ?? 0, s?.rating_count ?? 0),
    ratingCount: s?.rating_count ?? 0,
    completionRate: completion.total >= MIN_TASKS_FOR_COMPLETION ? completion.rate : null,
    tasksCompleted: s?.tasks_completed ?? 0,
  };
}

export async function getPublicProfile(db: DB, userId: string): Promise<PublicProfile> {
  const u = await db
    .selectFrom('users')
    .leftJoin('tasker_profiles as tp', 'tp.user_id', 'users.id')
    .select([
      'users.id',
      'users.first_name',
      'users.last_name',
      'users.avatar_url',
      'users.area_text',
      'users.created_at',
      'users.last_seen_at',
      'users.status',
      'tp.user_id as tasker_user_id',
      'tp.bio',
      'tp.skills',
      'tp.languages',
      'tp.transport',
      'tp.education',
      'tp.portfolio_urls',
      'tp.id_verified',
      'tp.police_verified',
    ])
    .where('users.id', '=', userId)
    .executeTakeFirst();
  if (!u || u.status === 'DEACTIVATED' || u.status === 'CLOSED') {
    throw new DomainError('NOT_FOUND', 'This profile isn’t available.', 404);
  }

  const skills = u.skills?.length
    ? await db
        .selectFrom('categories')
        .select(['slug', 'name_en', 'name_ur'])
        .where('slug', 'in', u.skills)
        .orderBy('sort')
        .execute()
    : [];

  const badges: Badge[] = [];
  if (u.id_verified) {
    badges.push({
      type: 'id_verified',
      label: 'ID verified',
      description: 'CNIC and a selfie were checked by the Dastras team.',
    });
  }
  if (u.police_verified) {
    badges.push({
      type: 'police_check',
      label: 'Police certificate',
      description: 'A police character certificate was checked in the last 12 months.',
    });
  }
  const pm = await db
    .selectFrom('payment_methods')
    .select('id')
    .where('user_id', '=', userId)
    .where('kind', '=', 'payment')
    .executeTakeFirst();
  if (pm) {
    badges.push({
      type: 'payment_method',
      label: 'Payment method',
      description: 'Has a verified payment method.',
    });
  }
  const skillCerts = await db
    .selectFrom('verifications')
    .select('details')
    .where('user_id', '=', userId)
    .where('type', '=', 'skill')
    .where('status', '=', 'APPROVED')
    .execute();
  for (const c of skillCerts) {
    const name = (c.details as { name?: string } | null)?.name ?? 'Skill certificate';
    badges.push({
      type: 'skill',
      label: name,
      description: 'NAVTTC certificate checked by Dastras.',
    });
  }

  const [asTasker, asCustomer] = await Promise.all([
    roleStats(db, userId, 'tasker'),
    roleStats(db, userId, 'customer'),
  ]);

  return {
    id: u.id,
    displayName: displayName(u.first_name, u.last_name),
    avatarUrl: u.avatar_url,
    areaText: u.area_text,
    memberSince: u.created_at.toISOString(),
    lastSeenAt: u.last_seen_at?.toISOString() ?? null,
    isTasker: !!u.tasker_user_id,
    bio: u.bio ?? null,
    skills: skills.map((s) => ({ slug: s.slug, nameEn: s.name_en, nameUr: s.name_ur })),
    languages: u.languages ?? [],
    transport: u.transport ?? [],
    education: u.education ?? null,
    portfolioUrls: u.portfolio_urls ?? [],
    badges,
    asTasker,
    asCustomer,
  };
}

/** Published reviews with text (a star without text counts toward the average only, §6.3). */
export async function getPublicReviews(
  db: DB,
  userId: string,
  role: 'tasker' | 'customer',
  cursor: string | null,
  limit = 10,
): Promise<Page<PublicReview>> {
  let q = db
    .selectFrom('reviews as r')
    .innerJoin('users as a', 'a.id', 'r.reviewer_id')
    .innerJoin('tasks as t', 't.id', 'r.task_id')
    .select([
      'r.id',
      'r.stars',
      'r.body',
      'r.photos',
      'r.published_at',
      'a.id as reviewer_id',
      'a.first_name',
      'a.last_name',
      'a.avatar_url',
      't.id as task_id',
      't.title',
    ])
    .where('r.reviewee_id', '=', userId)
    .where('r.reviewee_role', '=', role)
    .where('r.status', '=', 'PUBLISHED')
    .where('r.body', 'is not', null)
    .orderBy('r.published_at', 'desc')
    .orderBy('r.id', 'desc')
    .limit(limit + 1);

  if (cursor) {
    const [at, id] = Buffer.from(cursor, 'base64url').toString().split('|');
    if (at && id) {
      q = q.where(sql<boolean>`(r.published_at, r.id) < (${new Date(at)}, ${id}::uuid)`);
    }
  }
  const rows = await q.execute();
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    items: page.map((r) => ({
      id: r.id,
      stars: r.stars,
      body: r.body,
      photos: r.photos,
      reviewer: {
        id: r.reviewer_id,
        displayName: displayName(r.first_name, r.last_name),
        avatarUrl: r.avatar_url,
      },
      task: { id: r.task_id, title: r.title },
      publishedAt: (r.published_at ?? new Date()).toISOString(),
    })),
    nextCursor:
      rows.length > limit && last
        ? Buffer.from(`${(last.published_at ?? new Date()).toISOString()}|${last.id}`).toString(
            'base64url',
          )
        : null,
  };
}
