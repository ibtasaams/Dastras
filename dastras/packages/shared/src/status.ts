/** Status enums mirror BLUEPRINT §16 exactly. DB CHECK constraints use the same values. */
export const TASK_STATUS = [
  'DRAFT',
  'OPEN',
  'ASSIGNED',
  'COMPLETED',
  'CLOSED',
  'CANCELLED',
  'EXPIRED',
  'DISPUTED',
] as const;
export type TaskStatus = (typeof TASK_STATUS)[number];

export const OFFER_STATUS = [
  'PENDING',
  'WITHDRAWN',
  'EXPIRED',
  'ACCEPTED',
  'NOT_SELECTED',
  'CLOSED',
] as const;
export type OfferStatus = (typeof OFFER_STATUS)[number];

export const HOLD_STATUS = [
  'PENDING',
  'HELD',
  'FAILED',
  'FROZEN',
  'RELEASED',
  'REFUNDED',
  'SPLIT',
] as const;
export type HoldStatus = (typeof HOLD_STATUS)[number];

export const CANCELLATION_STATUS = [
  'PENDING',
  'ACCEPTED',
  'REJECTED',
  'WITHDRAWN',
  'AUTO_ACCEPTED',
  'ESCALATED',
  'RESOLVED',
] as const;
export type CancellationStatus = (typeof CANCELLATION_STATUS)[number];

export const PRICE_CHANGE_STATUS = ['PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN'] as const;
export type PriceChangeStatus = (typeof PRICE_CHANGE_STATUS)[number];

export const RESCHEDULE_STATUS = ['PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN'] as const;
export type RescheduleStatus = (typeof RESCHEDULE_STATUS)[number];

export const DISPUTE_STATUS = [
  'AWAITING_FORMS',
  'UNDER_REVIEW',
  'DECIDED',
  'CLOSED',
  'LAPSED',
  'ENDED_FOR_MISCONDUCT',
] as const;
export type DisputeStatus = (typeof DISPUTE_STATUS)[number];

export const REVIEW_STATUS = ['HIDDEN', 'PUBLISHED'] as const;
export type ReviewStatus = (typeof REVIEW_STATUS)[number];

export const VERIFICATION_STATUS = [
  'NOT_STARTED',
  'SUBMITTED',
  'APPROVED',
  'REJECTED',
  'EXPIRED',
] as const;
export type VerificationStatus = (typeof VERIFICATION_STATUS)[number];

export const ACCOUNT_STATUS = [
  'ACTIVE',
  'WARNED',
  'LIMITED',
  'SUSPENDED',
  'DEACTIVATED',
  'CLOSED',
] as const;
export type AccountStatus = (typeof ACCOUNT_STATUS)[number];

export const REBOOKING_STATUS = ['PENDING', 'OFFERED', 'DECLINED', 'AUTO_DECLINED'] as const;
export type RebookingStatus = (typeof REBOOKING_STATUS)[number];

export const STAFF_ROLES = ['admin', 'support', 'tns', 'finance', 'dispute', 'super'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
