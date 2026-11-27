/**
 * Categories (§22): GET /categories (2-level tree with suggestion keywords)
 * · GET /categories/:id/price-suggestion?city= (§19.9)
 */
import { Router } from 'express';
import { sql } from 'kysely';
import { z } from 'zod';
import type { CategoryNode, PriceSuggestion } from '@dastras/shared';
import type { Ctx } from '../../http/context';
import type { DB } from '../../db/client';
import { ah } from '../../core/auth';
import { DomainError } from '../../core/errors';

const MIN_MARKET_SAMPLES = 20;
const WINDOW_DAYS = 90;

/** §19.9: p25/median/p75 of accepted offers (same category + city, 90 days) if ≥ 20, else the band. */
export async function priceSuggestion(
  db: DB,
  categoryId: string,
  city: string | null,
): Promise<PriceSuggestion> {
  const cat = await db
    .selectFrom('categories')
    .select(['id', 'budget_min', 'budget_max'])
    .where('id', '=', categoryId)
    .executeTakeFirst();
  if (!cat) throw new DomainError('NOT_FOUND', 'Category not found', 404);

  let q = db
    .selectFrom('offers as o')
    .innerJoin('tasks as t', 't.id', 'o.task_id')
    .select([
      sql<number>`count(*)::int`.as('n'),
      sql<number | null>`percentile_cont(0.25) WITHIN GROUP (ORDER BY o.amount)`.as('p25'),
      sql<number | null>`percentile_cont(0.5) WITHIN GROUP (ORDER BY o.amount)`.as('p50'),
      sql<number | null>`percentile_cont(0.75) WITHIN GROUP (ORDER BY o.amount)`.as('p75'),
    ])
    .where('o.status', '=', 'ACCEPTED')
    .where('t.assigned_at', '>', sql<Date>`now() - make_interval(days => ${WINDOW_DAYS})`)
    .where(
      sql<boolean>`(t.category_id = ${categoryId} OR t.category_id IN (SELECT id FROM categories WHERE parent_id = ${categoryId}))`,
    );
  if (city) q = q.where('t.city', '=', city);
  const stats = await q.executeTakeFirstOrThrow();

  // Whole rupees, so the UI never shows paisa in a suggestion.
  const rs = (paisa: number) => Math.round(paisa / 100) * 100;
  if (
    stats.n >= MIN_MARKET_SAMPLES &&
    stats.p25 !== null &&
    stats.p50 !== null &&
    stats.p75 !== null
  ) {
    return {
      low: rs(stats.p25),
      median: rs(stats.p50),
      high: rs(stats.p75),
      source: 'market',
      sampleSize: stats.n,
    };
  }
  return {
    low: cat.budget_min,
    median: rs((cat.budget_min + cat.budget_max) / 2),
    high: cat.budget_max,
    source: 'category',
    sampleSize: stats.n,
  };
}

export function categoriesRouter(ctx: Ctx): Router {
  const router = Router();

  router.get(
    '/categories',
    ah(async (_req, res) => {
      const rows = await ctx.db
        .selectFrom('categories')
        .select([
          'id',
          'parent_id',
          'slug',
          'name_en',
          'name_ur',
          'icon',
          'budget_min',
          'budget_max',
          'keywords',
          'sort',
        ])
        .where('active', '=', true)
        .orderBy('sort')
        .execute();
      const parents: CategoryNode[] = rows
        .filter((r) => !r.parent_id)
        .map((r) => ({
          id: r.id,
          slug: r.slug,
          nameEn: r.name_en,
          nameUr: r.name_ur,
          icon: r.icon,
          budgetMin: r.budget_min,
          budgetMax: r.budget_max,
          keywords: r.keywords,
          children: rows
            .filter((c) => c.parent_id === r.id)
            .map((c) => ({
              id: c.id,
              slug: c.slug,
              nameEn: c.name_en,
              nameUr: c.name_ur,
              budgetMin: c.budget_min,
              budgetMax: c.budget_max,
            })),
        }));
      res.set('Cache-Control', 'public, max-age=300').json(parents);
    }),
  );

  router.get(
    '/categories/:id/price-suggestion',
    ah(async (req, res) => {
      const id = z.string().uuid().parse(req.params.id);
      const city = z.string().trim().max(40).optional().parse(req.query.city) ?? null;
      res.json(await priceSuggestion(ctx.db, id, city));
    }),
  );

  return router;
}
