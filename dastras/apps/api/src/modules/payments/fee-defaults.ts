/**
 * Pakistan defaults (§23 + CLAUDE.md), seeded into fee_rules as version 1 and editable in A09.
 * All amounts are paisa; rates are basis points.
 */
import { rupees } from '@dastras/shared';

export const PK_FEE_RULES_V1 = {
  connection_band: {
    // (min task price, fee), sorted by min. Rs 99 < Rs 1,500 ≤ Rs 149 < Rs 5,000 ≤ Rs 199.
    bands: [
      { min: rupees(0), fee: rupees(99) },
      { min: rupees(1_500), fee: rupees(149) },
      { min: rupees(5_000), fee: rupees(199) },
    ],
  },
  tier: {
    // Released earnings in the last 30 days; minCompletion = completion rating over the last 20.
    tiers: [
      { name: 'Bronze', minEarnings: rupees(0), rateBps: 1000, minCompletion: 0 },
      { name: 'Silver', minEarnings: rupees(30_000), rateBps: 900, minCompletion: 0.8 },
      { name: 'Gold', minEarnings: rupees(75_000), rateBps: 800, minCompletion: 0.85 },
      { name: 'Platinum', minEarnings: rupees(150_000), rateBps: 700, minCompletion: 0.9 },
    ],
  },
  repeat: { rateBps: 300, rebookConnectionFee: rupees(49) },
  cancellation: { feeEqualsConnectionFee: true },
  limits: {
    maxPriceIncreases: 3,
    twoPersonRefundAbove: rupees(20_000),
    offersPerDay: 30,
    offerExpiryMinHours: 4,
    offerExpiryMaxHours: 168,
    reviewWindowDays: 14,
    taskExpiryDaysAfterDue: 7,
  },
} as const;
