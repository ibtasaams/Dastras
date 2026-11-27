/** Phase 5 (§22 Assignment and money + Reviews). All amounts are integer paisa. */
import { z } from 'zod';

export const AcceptSchema = z.object({
  offerId: z.string().uuid(),
  useCredits: z.boolean().default(false),
});
export type AcceptInput = z.input<typeof AcceptSchema>;

export const ReleaseSchema = z.object({
  /** Optional bonus in whole rupees, charged now and passed to the Tasker in full. */
  bonus: z.number().int().min(0).max(1_000_000).default(0),
});
export type ReleaseInput = z.input<typeof ReleaseSchema>;

export const RequestPaymentSchema = z.object({
  photos: z.array(z.string().url()).max(10).default([]),
});

export const ReviewSchema = z.object({
  stars: z.number().int().min(1, 'Pick 1 to 5 stars').max(5),
  body: z.string().trim().max(2000).optional(),
  photos: z.array(z.string().url()).max(6).default([]),
});
export type ReviewInput = z.input<typeof ReviewSchema>;

export interface AcceptQuote {
  offerId: string;
  tasker: { id: string; displayName: string; avatarUrl: string | null };
  price: number;
  connectionFee: number;
  total: number;
  creditsAvailable: number;
  walletBalance: number;
  /** Fee rule version that will be locked on the task. */
  feeRuleVersion: number;
}

export interface AcceptResult {
  taskId: string;
  status: 'ASSIGNED';
  taskerId: string;
  taskerName: string;
  price: number;
  connectionFee: number;
  creditsUsed: number;
  charged: number;
}

export interface Receipt {
  taskId: string;
  title: string;
  status: string;
  price: number;
  connectionFee: number;
  priceIncreases: number;
  bonus: number;
  creditsUsed: number;
  totalCharged: number;
  serviceRateBps: number | null;
  serviceFee: number | null;
  taskerReceives: number | null;
  holdStatus: string | null;
  assignedAt: string | null;
  releasedAt: string | null;
}

export interface PaymentRow {
  id: string;
  taskId: string | null;
  taskTitle: string | null;
  purpose: string;
  amount: number;
  feeAmount: number;
  creditsUsed: number;
  status: string;
  holdStatus: string | null;
  createdAt: string;
}

export interface Earnings {
  /** Price of tasks you're assigned to (money held, not yet requested). */
  held: number;
  /** Tasks where you've requested payment. */
  awaitingRelease: number;
  /** Released to you, not yet paid out. */
  available: number;
  paidOut: number;
  /** A payout is waiting for ID verification. */
  heldForId: number;
  nextPayoutDate: string;
}

export interface PayoutRow {
  id: string;
  amount: number;
  status: string;
  scheduledFor: string;
  sentAt: string | null;
}

export interface TaskReviewState {
  canReview: boolean;
  reason: string | null;
  windowEndsAt: string | null;
  mine: { stars: number; body: string | null; status: string } | null;
  /** The other side's review, only once both are published. */
  theirs: { stars: number; body: string | null } | null;
}
