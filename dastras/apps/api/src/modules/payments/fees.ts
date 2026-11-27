/**
 * Fee engine (§19.1, §19.2, §19.4, CLAUDE.md rule 5).
 * Every number comes from fee_rules (versioned). Fees are computed here and LOCKED on the task at
 * assignment; nothing recalculates them later.
 */
import { sql, type Kysely } from 'kysely';
import { assertPaisa, type Paisa } from '@dastras/shared';
import type { Database } from '../../db/types';
import { DomainError } from '../../core/errors';

type Executor = Kysely<Database>;

export interface ConnectionBand {
  min: Paisa;
  fee: Paisa;
}
export interface Tier {
  name: string;
  minEarnings: Paisa;
  rateBps: number;
  minCompletion: number;
}
export interface FeeRuleSet {
  version: number;
  bands: ConnectionBand[];
  tiers: Tier[];
  repeat: { rateBps: number; rebookConnectionFee: Paisa };
  cancellation: { feeEqualsConnectionFee: boolean };
  limits: {
    maxPriceIncreases: number;
    twoPersonRefundAbove: Paisa;
    offersPerDay: number;
    offerExpiryMinHours: number;
    offerExpiryMaxHours: number;
    reviewWindowDays: number;
    taskExpiryDaysAfterDue: number;
  };
}

// ───────────── pure algorithms ─────────────

/** Index of the first element whose key is > x (binary search, O(log n)). */
export function upperBound(sortedKeys: readonly number[], x: number): number {
  let lo = 0;
  let hi = sortedKeys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedKeys[mid]! <= x) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** §19.1: membership → 0; rebooking → flat fee; else the last band whose min ≤ price. */
export function connectionFeeFor(
  rules: Pick<FeeRuleSet, 'bands' | 'repeat'>,
  price: Paisa,
  ctx: { isMember?: boolean; isRebooking?: boolean } = {},
): Paisa {
  assertPaisa(price, 'price');
  if (ctx.isMember) return 0;
  if (ctx.isRebooking) return rules.repeat.rebookConnectionFee;
  const i =
    upperBound(
      rules.bands.map((b) => b.min),
      price,
    ) - 1;
  const band = rules.bands[Math.max(0, i)];
  if (!band) throw new Error('fee_rules has no connection bands');
  return band.fee;
}

/** Highest tier whose earnings AND completion thresholds are met (falls back to the lowest). */
export function tierFor(
  tiers: readonly Tier[],
  projectedEarnings: Paisa,
  completionRating: number,
): Tier {
  const sorted = [...tiers].sort((a, b) => a.minEarnings - b.minEarnings);
  let best = sorted[0];
  if (!best) throw new Error('fee_rules has no tiers');
  for (const t of sorted) {
    if (projectedEarnings >= t.minEarnings && completionRating >= t.minCompletion) best = t;
  }
  return best;
}

export interface ServiceRateResult {
  rateBps: number;
  /** Tier this task would be charged at (offer counted toward earnings). */
  tier: string;
  /** Tier on current 30-day earnings alone. */
  currentTier: string;
  isRepeat: boolean;
  earned30d: Paisa;
  nextTier: { name: string; minEarnings: Paisa; rateBps: number } | null;
}

/** §19.2 (pure): repeat rate for rebookings, else tier from earnings + this offer. */
export function serviceRateFor(
  rules: Pick<FeeRuleSet, 'tiers' | 'repeat'>,
  p: { earned30d: Paisa; offerAmount: Paisa; completionRating: number; isRebooking?: boolean },
): ServiceRateResult {
  const current = tierFor(rules.tiers, p.earned30d, p.completionRating);
  const projected = tierFor(rules.tiers, p.earned30d + p.offerAmount, p.completionRating);
  const sorted = [...rules.tiers].sort((a, b) => a.minEarnings - b.minEarnings);
  const next = sorted.find((t) => t.minEarnings > p.earned30d) ?? null;
  const base = {
    tier: projected.name,
    currentTier: current.name,
    earned30d: p.earned30d,
    nextTier: next && { name: next.name, minEarnings: next.minEarnings, rateBps: next.rateBps },
  };
  if (p.isRebooking) return { ...base, rateBps: rules.repeat.rateBps, isRepeat: true };
  return { ...base, rateBps: projected.rateBps, isRepeat: false };
}

/** §19.4 display rating: plain average, null when there are no ratings. */
export function displayRating(ratingSum: number, ratingCount: number): number | null {
  return ratingCount > 0 ? ratingSum / ratingCount : null;
}

/** §19.4 ranking rating: Bayesian (C = 5, m = 4.0). Used only for ranking. */
export function rankingRating(ratingSum: number, ratingCount: number): number {
  return (5 * 4.0 + ratingSum) / (5 + ratingCount);
}

/** §19.4 completion rate over the last 20 assigned tasks; null when there are none. */
export function completionRate(total: number, bad: number): number | null {
  return total > 0 ? (total - bad) / total : null;
}

// ───────────── fee_rules loading (versioned, cached) ─────────────

export async function loadFeeRules(db: Executor, at: Date = new Date()): Promise<FeeRuleSet> {
  const latest = await db
    .selectFrom('fee_rules')
    .select(sql<number>`MAX(version)`.as('v'))
    .where('effective_from', '<=', at)
    .executeTakeFirst();
  const version = latest?.v;
  if (!version) throw new DomainError('FEE_RULES_MISSING', 'No fee rules configured', 500);
  return loadFeeRulesVersion(db, version);
}

export async function loadFeeRulesVersion(db: Executor, version: number): Promise<FeeRuleSet> {
  const rows = await db
    .selectFrom('fee_rules')
    .selectAll()
    .where('version', '=', version)
    .execute();
  const byKind = Object.fromEntries(rows.map((r) => [r.kind, r.params])) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  for (const kind of ['connection_band', 'tier', 'repeat', 'cancellation', 'limits']) {
    if (!byKind[kind])
      throw new DomainError('FEE_RULES_MISSING', `fee_rules v${version} has no "${kind}"`, 500);
  }
  return {
    version,
    bands: [...byKind.connection_band.bands].sort(
      (a: ConnectionBand, b: ConnectionBand) => a.min - b.min,
    ),
    tiers: byKind.tier.tiers,
    repeat: byKind.repeat,
    cancellation: byKind.cancellation,
    limits: byKind.limits,
  };
}

/** In-memory cache of the current rule set. Call invalidate() after A09 edits. */
export class FeeRulesCache {
  private cached: { rules: FeeRuleSet; at: number } | null = null;
  constructor(
    private readonly db: Executor,
    private readonly ttlMs = 60_000,
  ) {}
  async get(): Promise<FeeRuleSet> {
    if (this.cached && Date.now() - this.cached.at < this.ttlMs) return this.cached.rules;
    const rules = await loadFeeRules(this.db);
    this.cached = { rules, at: Date.now() };
    return rules;
  }
  invalidate(): void {
    this.cached = null;
  }
}

// ───────────── data the algorithms need ─────────────

/** Released earnings in the sliding 30-day window (earnings_window index). */
export async function earningsLast30Days(
  db: Executor,
  taskerId: string,
  now = new Date(),
): Promise<Paisa> {
  const since = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const row = await db
    .selectFrom('earnings_events')
    .select(sql<string>`COALESCE(SUM(amount), 0)`.as('total'))
    .where('tasker_id', '=', taskerId)
    .where('released_at', '>', since)
    .executeTakeFirstOrThrow();
  return Number(row.total);
}

/**
 * Last 20 finished assignments for this role, and how many were cancellations this user caused.
 * Only CLOSED and CANCELLED-after-assignment tasks count.
 */
export async function completionStats(
  db: Executor,
  userId: string,
  role: 'tasker' | 'customer',
): Promise<{ total: number; bad: number; rate: number | null }> {
  const col = role === 'tasker' ? 'tasker_id' : 'owner_id';
  const rows = await db
    .selectFrom('tasks')
    .select(['status', 'cancel_responsible'])
    .where(col, '=', userId)
    .where('assigned_at', 'is not', null)
    .where('status', 'in', ['CLOSED', 'CANCELLED'])
    .orderBy('assigned_at', 'desc')
    .limit(20)
    .execute();
  const bad = rows.filter((r) => r.status === 'CANCELLED' && r.cancel_responsible === role).length;
  return { total: rows.length, bad, rate: completionRate(rows.length, bad) };
}

/** §19.2 with data: the rate a Tasker would pay on an offer of `offerAmount`. */
export async function serviceRate(
  db: Executor,
  rules: FeeRuleSet,
  taskerId: string,
  offerAmount: Paisa,
  ctx: { isRebooking?: boolean } = {},
): Promise<ServiceRateResult> {
  const [earned30d, stats] = await Promise.all([
    earningsLast30Days(db, taskerId),
    completionStats(db, taskerId, 'tasker'),
  ]);
  return serviceRateFor(rules, {
    earned30d,
    offerAmount,
    // No history yet: newcomers aren't blocked from tiers by a missing completion rating.
    completionRating: stats.rate ?? 1,
    isRebooking: ctx.isRebooking,
  });
}

const caches = new WeakMap<object, FeeRulesCache>();
/** Shared per-DB cache of the current fee rules (60 s TTL). */
export function currentFeeRules(db: Executor): Promise<FeeRuleSet> {
  let c = caches.get(db);
  if (!c) {
    c = new FeeRulesCache(db);
    caches.set(db, c);
  }
  return c.get();
}
