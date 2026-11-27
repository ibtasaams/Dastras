/** S21 make / update offer (§22 Offers). Amounts are whole rupees. */
import { z } from 'zod';
import type { OfferStatus } from '../status';
import type { MiniUser } from '../dto-tasks';
import type { Badge } from '../dto';

/** Offer expiry choices in hours (4 h – 7 days, §6.4). */
export const OFFER_EXPIRY_HOURS = [4, 12, 24, 72, 168] as const;

export const CreateOfferSchema = z.object({
  amount: z
    .number()
    .int('Offers are whole rupees')
    .min(100, 'Minimum offer is Rs 100')
    .max(10_000_000),
  message: z.string().trim().min(1, 'Tell the Customer why you’re a good fit').max(1500),
  expiresInHours: z.number().int().min(4).max(168).nullable().optional(),
});
export type CreateOfferInput = z.input<typeof CreateOfferSchema>;

export const UpdateOfferSchema = CreateOfferSchema.partial();
export type UpdateOfferInput = z.input<typeof UpdateOfferSchema>;

export const ExtendOfferSchema = z.object({
  expiresInHours: z.number().int().min(4).max(168).nullable(),
});

export const OfferReplySchema = z.object({ body: z.string().trim().min(1).max(1500) });

export const OFFER_SORTS = ['recommended', 'price', 'rating'] as const;
export const MY_OFFER_TABS = [
  'pending',
  'assigned',
  'awaiting_release',
  'completed',
  'cancelled',
] as const;

export interface OfferPreview {
  /** paisa */
  amount: number;
  serviceRateBps: number;
  serviceFee: number;
  youReceive: number;
  tier: string;
  currentTier: string;
  isRepeat: boolean;
  earned30d: number;
  nextTier: { name: string; minEarnings: number; rateBps: number } | null;
}

export interface OfferTaskerProfile extends MiniUser {
  rating: number | null;
  ratingCount: number;
  /** null until 5 finished assignments */
  completionRate: number | null;
  tasksInCategory: number;
  tasksCompleted: number;
  badges: Badge[];
  responseRate: number | null;
}

export interface OfferReplyDTO {
  id: string;
  body: string;
  author: MiniUser;
  createdAt: string;
  isOwner: boolean;
}

export interface OfferDTO {
  id: string;
  taskId: string;
  status: OfferStatus;
  /** paisa */
  amount: number;
  message: string;
  expiresAt: string | null;
  isExpired: boolean;
  isTop: boolean;
  rankScore: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  tasker: OfferTaskerProfile;
  replies: OfferReplyDTO[];
  /** Only in the tasker's own view: "You'll receive" at the current projection. */
  youReceive?: number;
}

export interface TaskOffersResponse {
  /** Owner: every offer. Others: [] plus their own offer in `mine`. */
  offers: OfferDTO[];
  count: number;
  mine: OfferDTO | null;
}
