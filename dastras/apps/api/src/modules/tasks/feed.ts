/**
 * §19.7 browse feed: status + distance + text (tsvector OR trigram, for Roman Urdu) + budget +
 * categories, four sorts, keyset pagination (no OFFSET).
 */
import { sql, type RawBuilder } from 'kysely';
import { FeedQuerySchema, type Page, type TaskCard } from '@dastras/shared';
import type { z } from 'zod';
import type { DB } from '../../db/client';
import { DomainError } from '../../core/errors';
import { cardQuery, pointFrom, toCard, type Origin } from './cards';

type Feed = z.output<typeof FeedQuerySchema>;

interface SortSpec {
  key: RawBuilder<unknown>;
  dir: 'asc' | 'desc';
  /** Cast for the cursor value so the tuple comparison types line up. */
  cast: (v: unknown) => RawBuilder<unknown>;
  read: (row: Record<string, unknown>) => unknown;
}

function sortSpec(sort: Feed['sort'], origin: Origin): SortSpec {
  switch (sort) {
    case 'closest':
      if (origin) {
        return {
          key: sql`COALESCE(ST_Distance(t.geo, ${origin}), 1e12)`,
          dir: 'asc',
          cast: (v) => sql`${Number(v)}::float8`,
          read: (r) => r.sort_key,
        };
      }
      return sortSpec('newest', null);
    case 'due_soon':
      return {
        key: sql`COALESCE(t.due_date, DATE '9999-12-31')`,
        dir: 'asc',
        cast: (v) => sql`${String(v)}::date`,
        read: (r) => r.sort_key,
      };
    case 'price_desc':
      return {
        key: sql`t.budget`,
        dir: 'desc',
        cast: (v) => sql`${Number(v)}::bigint`,
        read: (r) => r.sort_key,
      };
    default:
      return {
        key: sql`t.posted_at`,
        dir: 'desc',
        cast: (v) => sql`${String(v)}::timestamptz`,
        read: (r) => r.sort_key,
      };
  }
}

const encode = (v: unknown, id: string) =>
  Buffer.from(JSON.stringify({ v: v instanceof Date ? v.toISOString() : v, id })).toString(
    'base64url',
  );

function decode(cursor: string): { v: unknown; id: string } {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as {
      v: unknown;
      id: string;
    };
    if (typeof parsed.id !== 'string') throw new Error('bad cursor');
    return parsed;
  } catch {
    throw new DomainError('BAD_CURSOR', 'This list has changed. Please reload.', 400);
  }
}

export async function feed(db: DB, q: Feed, viewerId: string | null): Promise<Page<TaskCard>> {
  const origin: Origin =
    q.lat !== undefined && q.lng !== undefined
      ? pointFrom(q.lat, q.lng)
      : viewerId
        ? sql`(SELECT home_geo FROM users WHERE id = ${viewerId})`
        : null;
  const spec = sortSpec(q.sort, origin);

  let query = cardQuery(db, origin)
    .select(spec.key.as('sort_key'))
    .where('t.is_private', '=', false)
    .where('t.status', 'in', q.available ? ['OPEN'] : ['OPEN', 'ASSIGNED', 'COMPLETED']);

  if (q.mode === 'online') query = query.where('t.is_online', '=', true);
  if (q.mode === 'in_person') query = query.where('t.is_online', '=', false);
  if (origin && q.radius) {
    query = query.where(
      sql<boolean>`(t.is_online OR ST_DWithin(t.geo, ${origin}, ${q.radius * 1000}))`,
    );
  }
  if (q.q) {
    query = query.where(
      sql<boolean>`(t.search_tsv @@ websearch_to_tsquery('simple', ${q.q}) OR word_similarity(${q.q}, t.title) > 0.45)`,
    );
  }
  if (q.min !== undefined) query = query.where('t.budget', '>=', q.min * 100);
  if (q.max !== undefined) query = query.where('t.budget', '<=', q.max * 100);
  if (q.cats) {
    const slugs = q.cats
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);
    if (slugs.length) {
      query = query.where(
        sql<boolean>`t.category_id IN (
          SELECT id FROM categories WHERE slug = ANY(${slugs})
          UNION SELECT id FROM categories WHERE parent_id IN (SELECT id FROM categories WHERE slug = ANY(${slugs})))`,
      );
    }
  }
  if (q.cursor) {
    const c = decode(q.cursor);
    const op = spec.dir === 'desc' ? sql`<` : sql`>`;
    query = query.where(sql<boolean>`(${spec.key}, t.id) ${op} (${spec.cast(c.v)}, ${c.id}::uuid)`);
  }

  const dir = spec.dir === 'desc' ? sql`DESC` : sql`ASC`;
  const rows = await query
    .orderBy(sql`${spec.key} ${dir}`)
    .orderBy(sql`t.id ${dir}`)
    .limit(q.limit + 1)
    .execute();

  const page = rows.slice(0, q.limit);
  const last = page[page.length - 1];
  return {
    items: page.map(toCard),
    nextCursor:
      rows.length > q.limit && last
        ? encode(spec.read(last as Record<string, unknown>), last.id)
        : null,
  };
}
