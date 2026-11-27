/** Phase 8 (§5 price changes, §6.1 cancellations, S29–S31, A06). Amounts in DTOs are paisa. */
import { z } from 'zod';
import { TIMES_OF_DAY } from './tasks';

export const MAX_PRICE_INCREASES = 3;

export const PriceIncreaseSchema = z.object({
  /** Amount to ADD (not the new total), whole rupees. */
  amountAdd: z.number().int('Whole rupees only').min(1, 'Enter an amount').max(1_000_000),
  reason: z.string().trim().min(3, 'Say what the extra work is').max(500),
});
export type PriceIncreaseInput = z.input<typeof PriceIncreaseSchema>;

export const DeclineSchema = z.object({
  reason: z.string().trim().min(3, 'Add a short reason').max(500),
});

export const RescheduleSchema = z.object({
  newDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Pick a date'),
  timeOfDay: z.enum(TIMES_OF_DAY).nullable().default(null),
  note: z.string().trim().max(500).optional(),
});
export type RescheduleInput = z.input<typeof RescheduleSchema>;

export const CANCEL_REASONS = [
  'customer_no_longer_needs',
  'customer_unavailable',
  'customer_not_responding',
  'tasker_unavailable',
  'tasker_not_responding',
  'unsafe_or_illegal',
  'mutual_agreement',
  'other',
] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number];
export type Responsible = 'customer' | 'tasker' | 'nobody';

export const CANCEL_REASON_LABELS: Record<CancelReason, string> = {
  customer_no_longer_needs: 'The Customer no longer needs it done',
  customer_unavailable: 'The Customer is unavailable',
  customer_not_responding: 'The Customer is not responding',
  tasker_unavailable: 'The Tasker is unavailable',
  tasker_not_responding: 'The Tasker is not responding',
  unsafe_or_illegal: 'It’s unsafe or illegal to do',
  mutual_agreement: 'We both agreed to cancel',
  other: 'Something else',
};

/**
 * §16.4 reason → responsible. "other" makes the requester responsible (the person asking to
 * cancel caused it unless they say otherwise); mutual agreement defaults to the Customer.
 */
export function responsibleFor(
  reason: CancelReason,
  requester: 'customer' | 'tasker',
): Responsible {
  switch (reason) {
    case 'customer_no_longer_needs':
    case 'customer_unavailable':
    case 'customer_not_responding':
    case 'mutual_agreement':
      return 'customer';
    case 'tasker_unavailable':
    case 'tasker_not_responding':
      return 'tasker';
    case 'unsafe_or_illegal':
      return 'nobody';
    case 'other':
      return requester;
  }
}

export const CancellationSchema = z.object({
  reasonCode: z.enum(CANCEL_REASONS),
  details: z.string().trim().max(1000).optional(),
});
export type CancellationInput = z.input<typeof CancellationSchema>;

export const ResolveCancellationSchema = z.object({
  outcome: z.enum(['cancel', 'keep']),
  responsible: z.enum(['customer', 'tasker', 'nobody']).default('customer'),
  waiveFee: z.boolean().default(false),
  reason: z.string().trim().min(3, 'Add a reason').max(500),
});
export type ResolveCancellationInput = z.input<typeof ResolveCancellationSchema>;

export interface PriceIncreaseDTO {
  id: string;
  requestedBy: 'customer' | 'tasker';
  amountAdd: number;
  reason: string;
  declineReason: string | null;
  status: 'PENDING' | 'APPROVED' | 'DECLINED' | 'WITHDRAWN';
  createdAt: string;
}

export interface RescheduleDTO {
  id: string;
  requestedBy: 'customer' | 'tasker';
  newDate: string;
  timeOfDay: string | null;
  note: string | null;
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';
  createdAt: string;
}

export interface CancellationDTO {
  id: string;
  requestedBy: 'customer' | 'tasker';
  reasonCode: CancelReason;
  details: string | null;
  responsible: Responsible;
  feeAmount: number;
  feeWaived: boolean;
  status:
    'PENDING' | 'ACCEPTED' | 'REJECTED' | 'WITHDRAWN' | 'AUTO_ACCEPTED' | 'ESCALATED' | 'RESOLVED';
  /** When an unanswered request is accepted automatically (48 h). */
  autoAcceptAt: string | null;
  createdAt: string;
}

export interface TaskChanges {
  viewerRole: 'customer' | 'tasker';
  taskStatus: string;
  increasesUsed: number;
  increasesLeft: number;
  canIncrease: boolean;
  canReschedule: boolean;
  canCancel: boolean;
  connectionFee: number;
  priceIncreases: PriceIncreaseDTO[];
  reschedules: RescheduleDTO[];
  cancellations: CancellationDTO[];
}
