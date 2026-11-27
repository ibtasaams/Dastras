/**
 * §16 transition tables, one per entity. Edit these only together with BLUEPRINT §16.
 * Roles are checked by the engine; `authorize` ties a role to the specific user on the row.
 */
import type { Actor, Machine } from './engine';

const isAdminOrSystem = (a: Actor) => a.role === 'admin' || a.role === 'system';

// ───────────── §16.1 Task ─────────────
export const TaskMachine: Machine = {
  name: 'task',
  table: 'tasks',
  key: 'id',
  log: 'task',
  rules: [
    { from: null, event: 'create', to: 'DRAFT', roles: ['owner'] },
    // S27 rebooking: a Tasker's private offer creates a private OPEN task for a past Customer.
    {
      from: null,
      event: 'create_private',
      to: 'OPEN',
      roles: ['system'],
      stamp: ['posted_at'],
    },
    { from: ['DRAFT'], event: 'post', to: 'OPEN', roles: ['owner'], stamp: ['posted_at'] },
    { from: ['OPEN'], event: 'edit', to: 'OPEN', roles: ['owner'] },
    {
      from: ['OPEN'],
      event: 'accept_offer',
      to: 'ASSIGNED',
      roles: ['owner'],
      stamp: ['assigned_at'],
    },
    { from: ['OPEN'], event: 'cancel', to: 'CANCELLED', roles: ['owner'], stamp: ['cancelled_at'] },
    { from: ['OPEN'], event: 'expire', to: 'EXPIRED', roles: ['system'] },
    {
      from: ['ASSIGNED'],
      event: 'request_payment',
      to: 'COMPLETED',
      roles: ['tasker'],
      stamp: ['payment_requested_at'],
    },
    {
      from: ['ASSIGNED'],
      event: 'cancellation_accepted',
      to: 'CANCELLED',
      roles: ['owner', 'tasker', 'system', 'admin'],
      stamp: ['cancelled_at'],
    },
    {
      from: ['ASSIGNED'],
      event: 'admin_cancel',
      to: 'CANCELLED',
      roles: ['admin'],
      stamp: ['cancelled_at'],
    },
    {
      from: ['ASSIGNED', 'COMPLETED'],
      event: 'open_dispute',
      to: 'DISPUTED',
      roles: ['owner', 'tasker'],
      extra: (row) => ({ disputed_from_status: row.status }),
    },
    {
      from: ['COMPLETED'],
      event: 'retract_payment_request',
      to: 'ASSIGNED',
      roles: ['admin'],
      extra: () => ({ payment_requested_at: null }),
    },
    {
      from: ['COMPLETED'],
      event: 'release',
      to: 'CLOSED',
      roles: ['owner'],
      stamp: ['released_at', 'closed_at'],
    },
    {
      from: ['DISPUTED'],
      event: 'decide_payout',
      to: 'CLOSED',
      roles: ['admin'],
      stamp: ['closed_at'],
    },
    {
      from: ['DISPUTED'],
      event: 'decide_refund',
      to: 'CANCELLED',
      roles: ['admin'],
      stamp: ['cancelled_at'],
    },
    {
      from: ['DISPUTED'],
      event: 'lapse',
      to: (row) => row.disputed_from_status ?? 'ASSIGNED',
      roles: ['system', 'admin'],
      extra: () => ({ disputed_from_status: null }),
    },
  ],
  authorize: (row, a) =>
    a.role === 'owner'
      ? a.id === row.owner_id
      : a.role === 'tasker'
        ? a.id !== null && a.id === row.tasker_id
        : isAdminOrSystem(a),
};

export type TaskEvent =
  | 'create'
  | 'create_private'
  | 'post'
  | 'edit'
  | 'accept_offer'
  | 'cancel'
  | 'expire'
  | 'request_payment'
  | 'cancellation_accepted'
  | 'admin_cancel'
  | 'open_dispute'
  | 'retract_payment_request'
  | 'release'
  | 'decide_payout'
  | 'decide_refund'
  | 'lapse';

// ───────────── §16.2 Offer ─────────────
export const OfferMachine: Machine = {
  name: 'offer',
  table: 'offers',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'submit', to: 'PENDING', roles: ['tasker'] },
    { from: ['PENDING'], event: 'update', to: 'PENDING', roles: ['tasker'] },
    { from: ['PENDING'], event: 'withdraw', to: 'WITHDRAWN', roles: ['tasker'] },
    { from: ['PENDING'], event: 'expire', to: 'EXPIRED', roles: ['system'] },
    { from: ['EXPIRED'], event: 'extend', to: 'PENDING', roles: ['tasker'] },
    { from: ['PENDING'], event: 'accept', to: 'ACCEPTED', roles: ['owner'] },
    { from: ['PENDING', 'EXPIRED'], event: 'not_selected', to: 'NOT_SELECTED', roles: ['system'] },
    { from: ['PENDING', 'EXPIRED'], event: 'close', to: 'CLOSED', roles: ['system'] },
  ],
  // Owner-of-task is verified by the accept transaction, which has the task row.
  authorize: (row, a) => (a.role === 'tasker' ? a.id !== null && a.id === row.tasker_id : true),
};
export type OfferEvent =
  'submit' | 'update' | 'withdraw' | 'expire' | 'extend' | 'accept' | 'not_selected' | 'close';

// ───────────── §16.3 Payment hold ─────────────
export const HoldMachine: Machine = {
  name: 'payment_hold',
  table: 'payment_holds',
  key: 'task_id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'charge_initiated', to: 'PENDING', roles: ['system'] },
    { from: ['PENDING'], event: 'provider_confirms', to: 'HELD', roles: ['system'] },
    { from: ['PENDING'], event: 'provider_fails', to: 'FAILED', roles: ['system'] },
    { from: ['HELD'], event: 'price_increase_paid', to: 'HELD', roles: ['system'] },
    { from: ['HELD'], event: 'dispute_opened', to: 'FROZEN', roles: ['system'] },
    { from: ['FROZEN'], event: 'dispute_lapsed', to: 'HELD', roles: ['system'] },
    { from: ['HELD', 'FROZEN'], event: 'release', to: 'RELEASED', roles: ['system'] },
    { from: ['HELD', 'FROZEN'], event: 'refund', to: 'REFUNDED', roles: ['system'] },
    { from: ['FROZEN'], event: 'split', to: 'SPLIT', roles: ['system'] },
  ],
};
export type HoldEvent =
  | 'charge_initiated'
  | 'provider_confirms'
  | 'provider_fails'
  | 'price_increase_paid'
  | 'dispute_opened'
  | 'dispute_lapsed'
  | 'release'
  | 'refund'
  | 'split';

/** Shared authorize for request tables (requested_by column). */
const requestAuthorize = (row: Record<string, unknown>, a: Actor) =>
  a.role === 'requester'
    ? a.id === row.requested_by
    : a.role === 'other_party'
      ? a.id !== null && a.id !== row.requested_by
      : isAdminOrSystem(a);

// ───────────── §16.4 Cancellation request ─────────────
export const CancellationMachine: Machine = {
  name: 'cancellation_request',
  table: 'cancellation_requests',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'request', to: 'PENDING', roles: ['requester'] },
    { from: ['PENDING'], event: 'accept', to: 'ACCEPTED', roles: ['other_party'] },
    { from: ['PENDING'], event: 'reject', to: 'REJECTED', roles: ['other_party'] },
    { from: ['PENDING'], event: 'withdraw', to: 'WITHDRAWN', roles: ['requester'] },
    { from: ['PENDING'], event: 'auto_accept', to: 'AUTO_ACCEPTED', roles: ['system'] },
    { from: ['REJECTED'], event: 'escalate', to: 'ESCALATED', roles: ['system'] },
    { from: ['ESCALATED'], event: 'resolve', to: 'RESOLVED', roles: ['admin'] },
  ],
  authorize: requestAuthorize,
};

// ───────────── §16.5 Price change request ─────────────
export const PriceChangeMachine: Machine = {
  name: 'price_change_request',
  table: 'price_change_requests',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'request', to: 'PENDING', roles: ['requester'] },
    // Customer-initiated increases skip PENDING (paid immediately).
    { from: null, event: 'pay_now', to: 'APPROVED', roles: ['requester'] },
    { from: ['PENDING'], event: 'approve', to: 'APPROVED', roles: ['other_party'] },
    { from: ['PENDING'], event: 'decline', to: 'DECLINED', roles: ['other_party'] },
    { from: ['PENDING'], event: 'withdraw', to: 'WITHDRAWN', roles: ['requester'] },
  ],
  authorize: requestAuthorize,
};

// ───────────── §16.5 Reschedule request ─────────────
export const RescheduleMachine: Machine = {
  name: 'reschedule_request',
  table: 'reschedule_requests',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'request', to: 'PENDING', roles: ['requester'] },
    { from: ['PENDING'], event: 'accept', to: 'ACCEPTED', roles: ['other_party'] },
    { from: ['PENDING'], event: 'decline', to: 'DECLINED', roles: ['other_party'] },
    { from: ['PENDING'], event: 'withdraw', to: 'WITHDRAWN', roles: ['requester'] },
  ],
  authorize: requestAuthorize,
};

// ───────────── §16.5 Dispute ─────────────
const OPEN_DISPUTE = ['AWAITING_FORMS', 'UNDER_REVIEW', 'DECIDED'] as const;
export const DisputeMachine: Machine = {
  name: 'dispute',
  table: 'disputes',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'open', to: 'AWAITING_FORMS', roles: ['owner', 'tasker'] },
    {
      from: ['AWAITING_FORMS'],
      event: 'start_review',
      to: 'UNDER_REVIEW',
      roles: ['system', 'admin'],
      stamp: ['review_started_at'],
    },
    { from: ['AWAITING_FORMS'], event: 'lapse', to: 'LAPSED', roles: ['system', 'admin'] },
    {
      from: ['UNDER_REVIEW'],
      event: 'decide',
      to: 'DECIDED',
      roles: ['admin'],
      stamp: ['decided_at'],
    },
    { from: ['DECIDED'], event: 'close', to: 'CLOSED', roles: ['admin', 'system'] },
    {
      from: OPEN_DISPUTE,
      event: 'end_for_misconduct',
      to: 'ENDED_FOR_MISCONDUCT',
      roles: ['admin'],
      stamp: ['decided_at'],
    },
  ],
};

// ───────────── §16.5 Review ─────────────
export const ReviewMachine: Machine = {
  name: 'review',
  table: 'reviews',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'submit', to: 'HIDDEN', roles: ['user'] },
    {
      from: ['HIDDEN'],
      event: 'publish',
      to: 'PUBLISHED',
      roles: ['system'],
      stamp: ['published_at'],
    },
  ],
  authorize: (row, a) => (a.role === 'user' ? a.id === row.reviewer_id : true),
};

// ───────────── §16.5 Verification / badge ─────────────
export const VerificationMachine: Machine = {
  name: 'verification',
  table: 'verifications',
  key: 'id',
  log: 'entity',
  rules: [
    { from: null, event: 'submit', to: 'SUBMITTED', roles: ['user'] },
    { from: ['NOT_STARTED', 'REJECTED'], event: 'submit', to: 'SUBMITTED', roles: ['user'] },
    { from: ['SUBMITTED'], event: 'approve', to: 'APPROVED', roles: ['admin'] },
    { from: ['SUBMITTED'], event: 'reject', to: 'REJECTED', roles: ['admin'] },
    { from: ['APPROVED'], event: 'expire', to: 'EXPIRED', roles: ['system'] },
  ],
  authorize: (row, a) => (a.role === 'user' ? a.id === row.user_id : true),
};

// ───────────── §16.5 Account ─────────────
export const AccountMachine: Machine = {
  name: 'account',
  table: 'users',
  key: 'id',
  log: 'entity',
  rules: [
    { from: ['ACTIVE'], event: 'warn', to: 'WARNED', roles: ['admin'] },
    { from: ['ACTIVE', 'WARNED'], event: 'limit', to: 'LIMITED', roles: ['admin'] },
    { from: ['ACTIVE', 'WARNED', 'LIMITED'], event: 'suspend', to: 'SUSPENDED', roles: ['admin'] },
    {
      from: ['ACTIVE', 'WARNED', 'LIMITED', 'SUSPENDED'],
      event: 'deactivate',
      to: 'DEACTIVATED',
      roles: ['admin'],
    },
    {
      from: ['WARNED', 'LIMITED', 'SUSPENDED', 'DEACTIVATED'],
      event: 'reactivate',
      to: 'ACTIVE',
      roles: ['admin'],
    },
    { from: ['ACTIVE', 'WARNED'], event: 'close', to: 'CLOSED', roles: ['user'] },
  ],
  authorize: (row, a) => (a.role === 'user' ? a.id === row.id : true),
};

// ───────────── §16.5 Rebooking request ─────────────
export const RebookingMachine: Machine = {
  name: 'rebooking_request',
  table: 'rebooking_requests',
  key: 'id',
  log: 'entity',
  rules: [
    { from: null, event: 'request', to: 'PENDING', roles: ['owner'] },
    { from: ['PENDING'], event: 'offer', to: 'OFFERED', roles: ['tasker'] },
    { from: ['PENDING'], event: 'decline', to: 'DECLINED', roles: ['tasker'] },
    { from: ['PENDING'], event: 'auto_decline', to: 'AUTO_DECLINED', roles: ['system'] },
  ],
  authorize: (row, a) =>
    a.role === 'tasker'
      ? a.id === row.tasker_id
      : a.role === 'owner'
        ? a.id === row.customer_id
        : true,
};

// ───────────── Payments and payouts (same single-writer rule) ─────────────
export const PaymentMachine: Machine = {
  name: 'payment',
  table: 'payments',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: null, event: 'initiate', to: 'PENDING', roles: ['system'] },
    { from: ['PENDING'], event: 'succeed', to: 'SUCCEEDED', roles: ['system'] },
    { from: ['PENDING'], event: 'fail', to: 'FAILED', roles: ['system'] },
  ],
};

export const PayoutMachine: Machine = {
  name: 'payout',
  table: 'payouts',
  key: 'id',
  log: 'entity',
  rules: [
    { from: null, event: 'schedule', to: 'SCHEDULED', roles: ['system', 'admin'] },
    { from: null, event: 'hold_for_id', to: 'HELD_ID', roles: ['system', 'admin'] },
    {
      from: ['SCHEDULED'],
      event: 'send',
      to: 'SENT',
      roles: ['system', 'admin'],
      stamp: ['sent_at'],
    },
    { from: ['SCHEDULED'], event: 'fail', to: 'FAILED', roles: ['system', 'admin'] },
    { from: ['SCHEDULED'], event: 'hold_for_id', to: 'HELD_ID', roles: ['system', 'admin'] },
    { from: ['HELD_ID'], event: 'id_verified', to: 'SCHEDULED', roles: ['system', 'admin'] },
    { from: ['SCHEDULED', 'FAILED'], event: 'hold', to: 'HELD', roles: ['admin'] },
    { from: ['FAILED', 'HELD'], event: 'retry', to: 'SCHEDULED', roles: ['admin'] },
  ],
};

// ───────────── Moderation flags + user reports (A04) ─────────────
const moderationRules = [
  { from: ['OPEN', 'ESCALATED'], event: 'approve', to: 'APPROVED', roles: ['admin'] },
  { from: ['OPEN', 'ESCALATED'], event: 'remove', to: 'REMOVED', roles: ['admin'] },
  { from: ['OPEN'], event: 'escalate', to: 'ESCALATED', roles: ['admin'] },
] as const;
export const ModerationFlagMachine: Machine = {
  name: 'moderation_flag',
  table: 'moderation_flags',
  key: 'id',
  log: 'entity',
  rules: moderationRules,
};
export const ReportMachine: Machine = {
  name: 'report',
  table: 'reports',
  key: 'id',
  log: 'entity',
  rules: moderationRules,
};

// ───────────── Refunds / goodwill credits (A08, two-person rule) ─────────────
export const RefundMachine: Machine = {
  name: 'refund',
  table: 'refunds',
  key: 'id',
  log: 'entity',
  rules: [
    { from: null, event: 'request', to: 'PENDING', roles: ['admin'] },
    { from: ['PENDING'], event: 'process', to: 'PROCESSED', roles: ['admin'] },
    { from: ['PENDING'], event: 'reject', to: 'REJECTED', roles: ['admin'] },
  ],
};

// ───────────── Support tickets (A10) ─────────────
export const SupportTicketMachine: Machine = {
  name: 'support_ticket',
  table: 'support_tickets',
  key: 'id',
  log: 'entity',
  taskIdOf: (row) => row.task_id,
  rules: [
    { from: ['OPEN'], event: 'assign', to: 'ASSIGNED', roles: ['admin'] },
    { from: ['OPEN', 'ASSIGNED'], event: 'close', to: 'CLOSED', roles: ['admin'] },
  ],
};

export const ALL_MACHINES: readonly Machine[] = [
  ModerationFlagMachine,
  ReportMachine,
  RefundMachine,
  SupportTicketMachine,
  TaskMachine,
  OfferMachine,
  HoldMachine,
  CancellationMachine,
  PriceChangeMachine,
  RescheduleMachine,
  DisputeMachine,
  ReviewMachine,
  VerificationMachine,
  AccountMachine,
  RebookingMachine,
  PaymentMachine,
  PayoutMachine,
];
