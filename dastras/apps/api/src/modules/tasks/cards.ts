/**
 * Task card query + mapping (S01 strip, S11, S19). Cards never include the exact address or the
 * exact pin: coordinates are rounded to 2 decimals (≈1 km), as §10 S03/S04 requires.
 */
import { sql, type RawBuilder } from 'kysely';
import type { TaskCard } from '@dastras/shared';
import type { DB } from '../../db/client';
import { displayName } from '../users/serialize';

/** A geography point expression, or null for "no origin". */
export type Origin = RawBuilder<unknown> | null;

export function pointFrom(lat: number, lng: number): RawBuilder<unknown> {
  return sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)::geography`;
}

export function cardQuery(db: DB, origin: Origin) {
  return db
    .selectFrom('tasks as t')
    .innerJoin('users as o', 'o.id', 't.owner_id')
    .leftJoin('categories as c', 'c.id', 't.category_id')
    .select([
      't.id',
      't.title',
      't.status',
      't.area_text',
      't.city',
      't.is_online',
      't.budget',
      't.date_type',
      't.due_date',
      't.time_of_day',
      't.offers_count',
      't.posted_at',
      't.created_at',
      'o.id as owner_id',
      'o.first_name as owner_first',
      'o.last_name as owner_last',
      'o.avatar_url as owner_avatar',
      'c.id as cat_id',
      'c.slug as cat_slug',
      'c.name_en as cat_en',
      'c.name_ur as cat_ur',
      sql<number | null>`round(ST_Y(t.geo::geometry)::numeric, 2)::float8`.as('approx_lat'),
      sql<number | null>`round(ST_X(t.geo::geometry)::numeric, 2)::float8`.as('approx_lng'),
      (origin
        ? sql<number | null>`round((ST_Distance(t.geo, ${origin}) / 1000)::numeric, 1)::float8`
        : sql<number | null>`NULL::float8`
      ).as('distance_km'),
      sql<
        string | null
      >`(SELECT a.url FROM task_attachments a WHERE a.task_id = t.id AND a.kind = 'photo' ORDER BY a.created_at LIMIT 1)`.as(
        'thumb',
      ),
    ]);
}

type CardRow = Awaited<ReturnType<ReturnType<typeof cardQuery>['execute']>>[number];

export function toCard(r: CardRow): TaskCard {
  return {
    id: r.id,
    title: r.title,
    status: r.status,
    areaText: r.area_text,
    city: r.city,
    isOnline: r.is_online,
    budget: r.budget,
    dateType: r.date_type,
    dueDate: r.due_date ? String(r.due_date).slice(0, 10) : null,
    timeOfDay: r.time_of_day,
    offersCount: r.offers_count,
    postedAt: r.posted_at?.toISOString() ?? null,
    distanceKm: r.distance_km,
    approxLat: r.is_online ? null : r.approx_lat,
    approxLng: r.is_online ? null : r.approx_lng,
    category: r.cat_id
      ? { id: r.cat_id, slug: r.cat_slug!, nameEn: r.cat_en!, nameUr: r.cat_ur! }
      : null,
    owner: {
      id: r.owner_id,
      displayName: displayName(r.owner_first, r.owner_last),
      avatarUrl: r.owner_avatar,
    },
    thumbnailUrl: r.thumb,
  };
}
