/** Trust Score data (shared `trustScore`) and sign-up smart alerts. */
import { sql } from 'kysely';
import { MAX_ALERTS, trustScore, type TrustScore } from '@dastras/shared';
import type { DB } from '../../db/client';
import type { Trx } from '../../core/state';
import { DomainError } from '../../core/errors';

export async function userTrust(db: DB, userId: string): Promise<TrustScore> {
  const u = await db
    .selectFrom('users as u')
    .leftJoin('tasker_profiles as tp', 'tp.user_id', 'u.id')
    .leftJoin('user_stats as s', (j) =>
      j.onRef('s.user_id', '=', 'u.id').on('s.role', '=', 'tasker'),
    )
    .select([
      'u.first_name',
      'u.last_name',
      'u.avatar_url',
      'u.email',
      'u.intent',
      'tp.id_verified',
      'tp.police_verified',
      'tp.skills',
      'tp.bio',
      'tp.setup_completed_at',
      's.rating_sum',
      's.rating_count',
    ])
    .where('u.id', '=', userId)
    .executeTakeFirst();
  if (!u) throw new DomainError('NOT_FOUND', 'User not found', 404);
  const ratingCount = u.rating_count ?? 0;
  return trustScore({
    phoneVerified: true, // every account signs in with a verified OTP
    hasName: !!(u.first_name && u.last_name),
    hasPhoto: !!u.avatar_url,
    hasEmail: !!u.email,
    idVerified: !!u.id_verified,
    policeVerified: !!u.police_verified,
    isTasker: u.intent === 'tasker' || u.intent === 'both' || !!u.setup_completed_at,
    hasSkills: (u.skills?.length ?? 0) > 0,
    hasBio: !!u.bio?.trim(),
    ratingCount,
    rating: ratingCount ? (u.rating_sum ?? 0) / ratingCount : null,
  });
}

/** One task alert per skill, 10 km around the Tasker's home area (skips ones that exist). */
export async function createSmartAlerts(
  trx: Trx,
  userId: string,
  skills: string[],
): Promise<number> {
  const u = await trx
    .selectFrom('users')
    .select(['home_geo', 'area_text'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  const cats = await trx
    .selectFrom('categories')
    .select(['id', 'name_en'])
    .where('slug', 'in', skills)
    .execute();
  const existing = await trx
    .selectFrom('task_alerts')
    .select(sql<string>`category_ids[1]`.as('cat'))
    .where('user_id', '=', userId)
    .execute();
  const have = new Set(existing.map((e) => e.cat));
  let room = MAX_ALERTS - existing.length;
  let made = 0;
  for (const c of cats) {
    if (room <= 0 || have.has(c.id)) continue;
    await trx
      .insertInto('task_alerts')
      .values({
        user_id: userId,
        keywords: [],
        category_ids: [c.id],
        center: u.home_geo,
        area_text: u.area_text,
        radius_km: 10,
        mode: 'both',
        label: `${c.name_en}${u.area_text ? ` near ${u.area_text.split(',')[0]}` : ''}`,
      })
      .execute();
    room--;
    made++;
  }
  return made;
}
