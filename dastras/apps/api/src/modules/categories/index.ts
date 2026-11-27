/** Categories (§22): GET /categories (2-level tree). Price suggestion arrives in Phase 3. */
import { Router } from 'express';
import type { CategoryNode } from '@dastras/shared';
import type { Ctx } from '../../http/context';
import { ah } from '../../core/auth';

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

  return router;
}
