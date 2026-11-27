/**
 * §19.3 offer ranking ("Top Offer"). A weighted score over the factors Airtasker publishes:
 * price FIT (not cheapness), Bayesian rating, completion over the last 20, category experience,
 * trust, response, rebookings, plus a cold-start boost so newcomers can win.
 */
import { sql } from 'kysely';
import type { Trx } from '../../core/state';
import { rankingRating } from '../payments/fees';

export interface RankFeatures {
  amount: number; // paisa
  budget: number; // paisa
  categoryMedian: number | null; // paisa
  ratingSum: number;
  ratingCount: number;
  /** finished assignments in the last 20 and how many of them the tasker cancelled */
  last20Total: number;
  last20Bad: number;
  tasksInCategory: number;
  idVerified: boolean;
  policeBadge: boolean;
  breaches90d: number;
  responseRate: number | null; // 0..1
  rebookings: number;
  tasksCompleted: number;
}

/** 1.0 at the reference price, falling off smoothly when far above OR far below. */
export function priceFit(amount: number, budget: number, categoryMedian: number | null): number {
  const ref = categoryMedian ? Math.sqrt(budget * categoryMedian) : budget; // geometric mean
  if (amount <= 0 || ref <= 0) return 0;
  const x = Math.log(amount / ref);
  return Math.exp(-(x * x) / (2 * 0.35 * 0.35));
}

export const WEIGHTS = {
  p: 0.25,
  r: 0.2,
  c: 0.15,
  exp: 0.12,
  tr: 0.12,
  rs: 0.1,
  rb: 0.06,
} as const;
export const COLD_START_BOOST = 0.05;
const COMPLETION_PRIOR = 0.9;
const NEW_TASKER_BELOW = 3;

export function offerScore(f: RankFeatures): number {
  const p = priceFit(f.amount, f.budget, f.categoryMedian);
  const r = rankingRating(f.ratingSum, f.ratingCount) / 5;
  const c = f.last20Total < 5 ? COMPLETION_PRIOR : (f.last20Total - f.last20Bad) / f.last20Total;
  const exp = Math.min(1, Math.log(1 + f.tasksInCategory) / Math.log(21));
  const tr =
    0.5 * Number(f.idVerified) + 0.3 * Number(f.policeBadge) + 0.2 * Number(f.breaches90d === 0);
  const rs = f.responseRate ?? 0.5;
  const rb = Math.min(1, f.rebookings / 10);
  let s =
    WEIGHTS.p * p +
    WEIGHTS.r * r +
    WEIGHTS.c * c +
    WEIGHTS.exp * exp +
    WEIGHTS.tr * tr +
    WEIGHTS.rs * rs +
    WEIGHTS.rb * rb;
  if (f.tasksCompleted < NEW_TASKER_BELOW) s += COLD_START_BOOST;
  return Math.round(s * 10_000) / 10_000;
}

/** Live = pending and not past its expiry. Only live offers can be Top Offer. */
export const isLive = (o: { status: string; expires_at: Date | null }, now = new Date()) =>
  o.status === 'PENDING' && (!o.expires_at || o.expires_at > now);

/**
 * Recompute rank_score + is_top for every offer on a task, inside the caller's transaction.
 * One query gathers every feature (the DB is far away, so no per-offer round-trips).
 */
export async function recomputeTaskRanking(trx: Trx, taskId: string): Promise<void> {
  const rows = await sql<{
    id: string;
    status: string;
    expires_at: Date | null;
    amount: number;
    budget: number;
    category_median: number | null;
    rating_sum: number;
    rating_count: number;
    last20_total: number;
    last20_bad: number;
    tasks_in_category: number;
    id_verified: boolean;
    police_verified: boolean;
    breaches_90d: number;
    response_rate: number | null;
    rebookings: number;
    tasks_completed: number;
  }>`
    WITH task AS (
      SELECT t.id, t.budget, t.category_id,
             COALESCE(c.parent_id, c.id) AS root_category
      FROM tasks t LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.id = ${taskId}
    ),
    median AS (
      SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY o2.amount)::bigint AS m, count(*) AS n
      FROM offers o2 JOIN tasks t2 ON t2.id = o2.task_id, task
      WHERE o2.status = 'ACCEPTED' AND t2.category_id = task.category_id
        AND t2.assigned_at > now() - interval '90 days'
    )
    SELECT o.id, o.status, o.expires_at, o.amount, task.budget,
           CASE WHEN median.n >= 20 THEN median.m END AS category_median,
           COALESCE(us.rating_sum, 0) AS rating_sum,
           COALESCE(us.rating_count, 0) AS rating_count,
           COALESCE(us.tasks_completed, 0) AS tasks_completed,
           COALESCE(us.rebookings, 0) AS rebookings,
           COALESCE(tp.id_verified, false) AS id_verified,
           COALESCE(tp.police_verified, false) AS police_verified,
           tp.response_rate,
           l20.total AS last20_total, l20.bad AS last20_bad,
           (SELECT count(*)::int FROM tasks tc LEFT JOIN categories cc ON cc.id = tc.category_id
             WHERE tc.tasker_id = o.tasker_id AND tc.status = 'CLOSED'
               AND COALESCE(cc.parent_id, cc.id) = task.root_category) AS tasks_in_category,
           (SELECT count(*)::int FROM account_actions aa
             WHERE aa.user_id = o.tasker_id AND aa.action IN ('WARNED','LIMITED','SUSPENDED')
               AND aa.created_at > now() - interval '90 days') AS breaches_90d
    FROM offers o
    CROSS JOIN task CROSS JOIN median
    LEFT JOIN user_stats us ON us.user_id = o.tasker_id AND us.role = 'tasker'
    LEFT JOIN tasker_profiles tp ON tp.user_id = o.tasker_id
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS total,
             count(*) FILTER (WHERE x.status = 'CANCELLED' AND x.cancel_responsible = 'tasker')::int AS bad
      FROM (SELECT status, cancel_responsible FROM tasks
            WHERE tasker_id = o.tasker_id AND assigned_at IS NOT NULL AND status IN ('CLOSED','CANCELLED')
            ORDER BY assigned_at DESC LIMIT 20) x
    ) l20 ON true
    WHERE o.task_id = ${taskId}
  `.execute(trx);

  const now = new Date();
  const scored = rows.rows.map((r) => ({
    id: r.id,
    live: isLive(r, now),
    score: offerScore({
      amount: Number(r.amount),
      budget: Number(r.budget),
      categoryMedian: r.category_median === null ? null : Number(r.category_median),
      ratingSum: r.rating_sum,
      ratingCount: r.rating_count,
      last20Total: r.last20_total,
      last20Bad: r.last20_bad,
      tasksInCategory: r.tasks_in_category,
      idVerified: r.id_verified,
      policeBadge: r.police_verified,
      breaches90d: r.breaches_90d,
      responseRate: r.response_rate,
      rebookings: r.rebookings,
      tasksCompleted: r.tasks_completed,
    }),
  }));
  const live = scored
    .filter((s) => s.live)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const topId = live.length >= 2 ? live[0]!.id : null;
  if (!scored.length) return;

  // One UPDATE for all offers (rank columns only, never status).
  await sql`
    UPDATE offers AS o SET rank_score = v.score, is_top = v.is_top
    FROM (VALUES ${sql.join(
      scored.map((s) => sql`(${s.id}::uuid, ${s.score}::real, ${s.id === topId}::boolean)`),
    )}) AS v(id, score, is_top)
    WHERE o.id = v.id`.execute(trx);
}
