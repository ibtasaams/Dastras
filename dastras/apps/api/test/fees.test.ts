import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { rupees } from '@dastras/shared';
import {
  completionRate,
  completionStats,
  connectionFeeFor,
  displayRating,
  earningsLast30Days,
  loadFeeRules,
  rankingRating,
  serviceRate,
  serviceRateFor,
  tierFor,
  upperBound,
  type FeeRuleSet,
} from '../src/modules/payments/fees';
import { PK_FEE_RULES_V1 } from '../src/modules/payments/fee-defaults';
import type { DB } from '../src/db/client';
import { describeDb, openTestDb, resetDb } from './helpers/db';
import { makeTask, makeUser } from './helpers/fixtures';

const rules = {
  bands: [...PK_FEE_RULES_V1.connection_band.bands],
  tiers: [...PK_FEE_RULES_V1.tier.tiers],
  repeat: PK_FEE_RULES_V1.repeat,
} as unknown as FeeRuleSet;

describe('§19.1 connection fee (binary search over bands)', () => {
  it('upperBound finds the first key greater than x', () => {
    expect(upperBound([0, 150_000, 500_000], 0)).toBe(1);
    expect(upperBound([0, 150_000, 500_000], 149_999)).toBe(1);
    expect(upperBound([0, 150_000, 500_000], 150_000)).toBe(2);
    expect(upperBound([0, 150_000, 500_000], 9_999_999)).toBe(3);
  });

  it.each([
    [1, 99],
    [1_499, 99],
    [1_500, 149],
    [2_500, 149],
    [4_999, 149],
    [5_000, 199],
    [250_000, 199],
  ])('Rs %i → Rs %i', (price, fee) => {
    expect(connectionFeeFor(rules, rupees(price))).toBe(rupees(fee));
  });

  it('members pay nothing; rebookings pay the flat Rs 49', () => {
    expect(connectionFeeFor(rules, rupees(2500), { isMember: true })).toBe(0);
    expect(connectionFeeFor(rules, rupees(2500), { isRebooking: true })).toBe(rupees(49));
  });
});

describe('§19.2 tier and service fee', () => {
  it('Rs 29,000 earned + Rs 2,000 offer → projected Silver (9%)', () => {
    const r = serviceRateFor(rules, {
      earned30d: rupees(29_000),
      offerAmount: rupees(2_000),
      completionRating: 1,
    });
    expect(r).toMatchObject({
      rateBps: 900,
      tier: 'Silver',
      currentTier: 'Bronze',
      isRepeat: false,
    });
  });

  it('a new Tasker on a Rs 2,500 offer pays 10%', () => {
    expect(
      serviceRateFor(rules, { earned30d: 0, offerAmount: rupees(2_500), completionRating: 1 })
        .rateBps,
    ).toBe(1000);
  });

  it('tier edges: Rs 75,000 → Gold 8%, Rs 150,000 → Platinum 7%', () => {
    expect(
      serviceRateFor(rules, {
        earned30d: rupees(74_000),
        offerAmount: rupees(1_000),
        completionRating: 1,
      }).rateBps,
    ).toBe(800);
    expect(
      serviceRateFor(rules, {
        earned30d: rupees(149_999),
        offerAmount: rupees(1),
        completionRating: 1,
      }).rateBps,
    ).toBe(700);
  });

  it('a low completion rating holds the Tasker back a tier', () => {
    expect(tierFor(rules.tiers, rupees(160_000), 0.86).name).toBe('Gold');
    expect(tierFor(rules.tiers, rupees(160_000), 0.5).name).toBe('Bronze');
  });

  it('rebookings use the 3% repeat rate', () => {
    expect(
      serviceRateFor(rules, {
        earned30d: 0,
        offerAmount: rupees(2_500),
        completionRating: 1,
        isRebooking: true,
      }),
    ).toMatchObject({ rateBps: 300, isRepeat: true });
  });

  it('reports the next tier for the S24 tier card', () => {
    expect(
      serviceRateFor(rules, { earned30d: rupees(10_000), offerAmount: 0, completionRating: 1 })
        .nextTier,
    ).toEqual({ name: 'Silver', minEarnings: rupees(30_000), rateBps: 900 });
  });
});

describe('§19.4 ratings and completion', () => {
  it('display rating is the plain average; ranking rating is Bayesian', () => {
    expect(displayRating(0, 0)).toBeNull();
    expect(displayRating(116, 24)).toBeCloseTo(4.833, 3);
    expect(rankingRating(0, 0)).toBe(4);
    expect(rankingRating(5, 1)).toBeCloseTo(25 / 6, 5);
  });
  it('completion rate counts only cancellations the person caused', () => {
    expect(completionRate(0, 0)).toBeNull();
    expect(completionRate(20, 2)).toBe(0.9);
  });
});

describeDb('fee engine with data', () => {
  let db: DB;
  let taskerId: string;
  let customer: string;

  beforeAll(async () => {
    db = openTestDb();
    await resetDb(db);
    taskerId = await makeUser(db, 'Tier');
    customer = await makeUser(db, 'Cust');
  });
  afterAll(() => db.destroy());

  it('loads fee_rules v1 from the seed', async () => {
    const loaded = await loadFeeRules(db);
    expect(loaded.version).toBe(1);
    expect(connectionFeeFor(loaded, rupees(2500))).toBe(rupees(149));
    expect(loaded.limits.maxPriceIncreases).toBe(3);
  });

  it('only earnings in the last 30 days count', async () => {
    const day = 24 * 3600 * 1000;
    await db
      .insertInto('earnings_events')
      .values([
        {
          tasker_id: taskerId,
          amount: rupees(20_000),
          released_at: new Date(Date.now() - 2 * day),
        },
        {
          tasker_id: taskerId,
          amount: rupees(9_000),
          released_at: new Date(Date.now() - 29 * day),
        },
        {
          tasker_id: taskerId,
          amount: rupees(50_000),
          released_at: new Date(Date.now() - 31 * day),
        },
      ])
      .execute();
    expect(await earningsLast30Days(db, taskerId)).toBe(rupees(29_000));
    const r = await serviceRate(db, await loadFeeRules(db), taskerId, rupees(2_000));
    expect(r).toMatchObject({ rateBps: 900, tier: 'Silver' });
  });

  it('completion stats look at the last 20 finished assignments', async () => {
    for (let i = 0; i < 3; i++) {
      const id = await makeTask(db, { ownerId: customer, taskerId, status: 'CLOSED' });
      await db.updateTable('tasks').set({ assigned_at: new Date() }).where('id', '=', id).execute();
    }
    const bad = await makeTask(db, { ownerId: customer, taskerId, status: 'CANCELLED' });
    await db
      .updateTable('tasks')
      .set({ assigned_at: new Date(), cancel_responsible: 'tasker' })
      .where('id', '=', bad)
      .execute();
    expect(await completionStats(db, taskerId, 'tasker')).toEqual({ total: 4, bad: 1, rate: 0.75 });
    // the customer did not cause it
    expect(await completionStats(db, customer, 'customer')).toEqual({ total: 4, bad: 0, rate: 1 });
  });
});
