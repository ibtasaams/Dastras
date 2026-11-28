/**
 * Kysely table types, mirroring migrations/0002_core_schema.sql (§17).
 * Money columns are BIGINT paisa parsed to safe-integer numbers (db/client.ts).
 * Rates are INT basis points. Geography columns are only read through PostGIS functions.
 */
import type { ColumnType, Generated, Insertable, Selectable, Updateable } from 'kysely';
import type {
  AccountStatus,
  CancellationStatus,
  DisputeStatus,
  HoldStatus,
  OfferStatus,
  PriceChangeStatus,
  RebookingStatus,
  RescheduleStatus,
  ReviewStatus,
  TaskStatus,
  VerificationStatus,
} from '@dastras/shared';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type NullableTimestamp = ColumnType<
  Date | null,
  Date | string | null | undefined,
  Date | string | null
>;
type CreatedAt = ColumnType<Date, Date | string | undefined, never>;
type Json<T = unknown> = ColumnType<T, string | T | undefined, string | T>;
/** Geography is written with sql`ST_SetSRID(ST_MakePoint(lng, lat), 4326)` and read via ST_X/ST_Y. */
type Geo = ColumnType<string | null, unknown, unknown>;
type Status<S extends string> = ColumnType<S, S | undefined, S>;

export interface UsersTable {
  id: Generated<string>;
  phone: string;
  email: string | null;
  first_name: string | null;
  last_name: string | null;
  avatar_url: string | null;
  home_geo: Geo;
  area_text: string | null;
  city: string | null;
  locale: Generated<'en' | 'ur'>;
  status: Status<AccountStatus>;
  roles: Generated<string[]>;
  intent: 'customer' | 'tasker' | 'both' | null;
  terms_accepted_at: NullableTimestamp;
  onboarded_at: NullableTimestamp;
  last_seen_at: NullableTimestamp;
  created_at: CreatedAt;
  updated_at: Timestamp;
  date_of_birth: string | null;
  interests: Generated<string[]>;
  languages: Generated<string[]>;
}

export interface TaskerProfilesTable {
  user_id: string;
  bio: string | null;
  skills: Generated<string[]>;
  languages: Generated<string[]>;
  transport: Generated<string[]>;
  education: string | null;
  portfolio_urls: Generated<string[]>;
  response_rate: number | null;
  payout_method_id: string | null;
  id_verified: Generated<boolean>;
  police_verified: Generated<boolean>;
  setup_completed_at: NullableTimestamp;
  created_at: CreatedAt;
  updated_at: Timestamp;
  experience_years: number | null;
  availability: Generated<string[]>;
}

export interface UserStatsTable {
  user_id: string;
  role: 'tasker' | 'customer';
  rating_sum: Generated<number>;
  rating_count: Generated<number>;
  completion_rate: number | null;
  last20: Json<unknown[]>;
  tasks_completed: Generated<number>;
  category_counts: Json<Record<string, number>>;
  offers_sent: Generated<number>;
  offers_won: Generated<number>;
  rebookings: Generated<number>;
  updated_at: Timestamp;
}

export interface RefreshTokensTable {
  id: Generated<string>;
  user_id: string;
  family_id: string;
  token_hash: string;
  replaced_by: string | null;
  revoked_at: NullableTimestamp;
  expires_at: Timestamp;
  user_agent: string | null;
  created_at: CreatedAt;
}

export interface MembershipsTable {
  id: Generated<string>;
  user_id: string;
  plan: 'customer' | 'business';
  starts_at: Timestamp;
  ends_at: Timestamp;
  created_at: CreatedAt;
}

export interface CategoriesTable {
  id: Generated<string>;
  parent_id: string | null;
  slug: string;
  name_en: string;
  name_ur: string;
  budget_min: number;
  budget_max: number;
  keywords: Generated<string[]>;
  icon: string | null;
  sort: Generated<number>;
  active: Generated<boolean>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface FeeRulesTable {
  id: Generated<string>;
  version: number;
  kind: 'connection_band' | 'tier' | 'repeat' | 'cancellation' | 'limits';
  params: Json;
  effective_from: Timestamp;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface TasksTable {
  id: Generated<string>;
  owner_id: string;
  category_id: string | null;
  title: string;
  title_original: string | null;
  details: Generated<string>;
  details_original: string | null;
  date_type: Generated<'on' | 'before' | 'flexible'>;
  due_date: ColumnType<string | null, string | null | undefined, string | null>;
  time_of_day: 'morning' | 'midday' | 'afternoon' | 'evening' | null;
  is_online: Generated<boolean>;
  address_text: string | null;
  area_text: string | null;
  city: string | null;
  geo: Geo;
  budget: number;
  status: Status<TaskStatus>;
  disputed_from_status: 'ASSIGNED' | 'COMPLETED' | null;
  price_current: number | null;
  assigned_offer_id: string | null;
  tasker_id: string | null;
  connection_fee: number | null;
  tasker_fee_rate: number | null;
  fee_rule_version: number | null;
  cancel_responsible: 'customer' | 'tasker' | 'nobody' | null;
  is_private: Generated<boolean>;
  is_rebooking: Generated<boolean>;
  invited_tasker_id: string | null;
  offers_count: Generated<number>;
  price_increase_count: Generated<number>;
  search_tsv: ColumnType<string | null, never, never>;
  posted_at: NullableTimestamp;
  assigned_at: NullableTimestamp;
  payment_requested_at: NullableTimestamp;
  released_at: NullableTimestamp;
  closed_at: NullableTimestamp;
  cancelled_at: NullableTimestamp;
  expires_at: NullableTimestamp;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface TaskAttachmentsTable {
  id: Generated<string>;
  task_id: string;
  url: string;
  kind: 'photo' | 'file' | 'completion_proof';
  uploaded_by: string;
  created_at: CreatedAt;
}

export interface TaskInvitesTable {
  task_id: string;
  tasker_id: string;
  invited_at: Timestamp;
  responded_at: NullableTimestamp;
}

export interface TaskEventsTable {
  id: Generated<string>;
  task_id: string;
  actor_id: string | null;
  actor_role: string;
  event: string;
  from_status: string | null;
  to_status: string;
  data: Json<Record<string, unknown>>;
  at: CreatedAt;
}

export interface EntityEventsTable {
  id: Generated<string>;
  entity_type: string;
  entity_id: string;
  task_id: string | null;
  actor_id: string | null;
  actor_role: string;
  event: string;
  from_status: string | null;
  to_status: string;
  data: Json<Record<string, unknown>>;
  at: CreatedAt;
}

export interface OffersTable {
  id: Generated<string>;
  task_id: string;
  tasker_id: string;
  amount: number;
  message: string;
  message_original: string | null;
  status: Status<OfferStatus>;
  expires_at: NullableTimestamp;
  rank_score: Generated<number>;
  is_top: Generated<boolean>;
  version: Generated<number>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface OfferRevisionsTable {
  id: Generated<string>;
  offer_id: string;
  amount: number;
  message: string;
  version: number;
  created_at: CreatedAt;
}

export interface OfferImpressionsTable {
  id: Generated<string>;
  task_id: string;
  viewer_id: string | null;
  offer_ids: string[];
  scores: number[];
  chosen_offer_id: string | null;
  created_at: CreatedAt;
}

export interface TaskQuestionsTable {
  id: Generated<string>;
  task_id: string;
  author_id: string;
  parent_id: string | null;
  offer_id: string | null;
  body: string;
  body_original: string | null;
  is_hidden: Generated<boolean>;
  created_at: CreatedAt;
}

export interface ConversationsTable {
  id: Generated<string>;
  user_low: string;
  user_high: string;
  last_message_at: NullableTimestamp;
  created_at: CreatedAt;
}

export interface MessagesTable {
  id: Generated<string>;
  conversation_id: string;
  sender_id: string | null;
  task_id: string | null;
  kind: Generated<'text' | 'private_offer' | 'rebook_request' | 'system'>;
  body: Generated<string>;
  body_original: string | null;
  payload: Json<Record<string, unknown> | null>;
  attachments: Generated<string[]>;
  flagged: Generated<boolean>;
  read_at: NullableTimestamp;
  created_at: CreatedAt;
}

export interface ContactsTable {
  customer_id: string;
  tasker_id: string;
  completed_tasks: Generated<number>;
  last_task_id: string | null;
  updated_at: Timestamp;
}

export interface RebookingRequestsTable {
  id: Generated<string>;
  customer_id: string;
  tasker_id: string;
  conversation_id: string | null;
  note: string | null;
  task_id: string | null;
  status: Status<RebookingStatus>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface PaymentMethodsTable {
  id: Generated<string>;
  user_id: string;
  provider: string;
  token: string;
  label: string;
  kind: Generated<'payment' | 'payout'>;
  is_default: Generated<boolean>;
  created_at: CreatedAt;
}

export type PaymentStatus = 'PENDING' | 'SUCCEEDED' | 'FAILED';
export interface PaymentsTable {
  id: Generated<string>;
  task_id: string | null;
  payer_id: string;
  purpose: 'task' | 'price_increase' | 'bonus' | 'membership';
  amount: number;
  fee_amount: Generated<number>;
  credits_used: Generated<number>;
  provider_ref: string | null;
  idempotency_key: string;
  status: Status<PaymentStatus>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface PaymentHoldsTable {
  task_id: string;
  status: Status<HoldStatus>;
  amount: number;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export type PayoutStatus = 'SCHEDULED' | 'SENT' | 'FAILED' | 'HELD_ID' | 'HELD';
export interface PayoutsTable {
  id: Generated<string>;
  tasker_id: string;
  amount: number;
  method_id: string | null;
  status: Status<PayoutStatus>;
  provider_ref: string | null;
  scheduled_for: Timestamp;
  sent_at: NullableTimestamp;
  failure_reason: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface RefundsTable {
  id: Generated<string>;
  payment_id: string | null;
  user_id: string;
  amount: number;
  destination: 'credit' | 'original';
  status: Status<'PENDING' | 'APPROVED' | 'PROCESSED' | 'REJECTED'>;
  requested_by: string | null;
  approved_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface EarningsEventsTable {
  id: Generated<string>;
  tasker_id: string;
  task_id: string | null;
  amount: number;
  released_at: Timestamp;
}

export interface MockWalletTxnsTable {
  id: Generated<string>;
  user_id: string;
  kind: 'fund' | 'charge' | 'refund' | 'payout';
  amount: number;
  idempotency_key: string;
  created_at: CreatedAt;
}

export interface LedgerAccountsTable {
  code: string;
  type: 'asset' | 'liability' | 'income';
  created_at: CreatedAt;
}

export interface LedgerEntriesTable {
  id: Generated<string>;
  idempotency_key: string;
  kind: string;
  description: string;
  task_id: string | null;
  reverses_entry_id: string | null;
  created_by: string | null;
  created_at: CreatedAt;
}

export interface LedgerLinesTable {
  id: Generated<string>;
  entry_id: string;
  account_code: string;
  amount: number;
  created_at: CreatedAt;
}

export interface IdempotencyKeysTable {
  key: string;
  user_id: string;
  endpoint: string;
  request_hash: string;
  status_code: number | null;
  response: Json | null;
  created_at: CreatedAt;
}

export interface PriceChangeRequestsTable {
  id: Generated<string>;
  task_id: string;
  requested_by: string;
  requested_by_role: 'customer' | 'tasker';
  amount_add: number;
  reason: string;
  decline_reason: string | null;
  status: Status<PriceChangeStatus>;
  payment_id: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface RescheduleRequestsTable {
  id: Generated<string>;
  task_id: string;
  requested_by: string;
  new_date: string;
  time_of_day: 'morning' | 'midday' | 'afternoon' | 'evening' | null;
  note: string | null;
  status: Status<RescheduleStatus>;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export type CancellationReason =
  | 'customer_no_longer_needs'
  | 'customer_unavailable'
  | 'customer_not_responding'
  | 'tasker_unavailable'
  | 'tasker_not_responding'
  | 'unsafe_or_illegal'
  | 'mutual_agreement'
  | 'other';

export interface CancellationRequestsTable {
  id: Generated<string>;
  task_id: string;
  requested_by: string;
  reason_code: CancellationReason;
  details: string | null;
  responsible: 'customer' | 'tasker' | 'nobody';
  status: Status<CancellationStatus>;
  fee_amount: Generated<number>;
  fee_waived: Generated<boolean>;
  decided_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface DisputesTable {
  id: Generated<string>;
  task_id: string;
  opened_by: string;
  status: Status<DisputeStatus>;
  forms_due_at: Timestamp;
  review_started_at: NullableTimestamp;
  decision_to_tasker: number | null;
  decision_refund: number | null;
  decision_reason: string | null;
  decided_by: string | null;
  decided_at: NullableTimestamp;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface DisputeSubmissionsTable {
  id: Generated<string>;
  dispute_id: string;
  user_id: string;
  agreed: string;
  statement: string;
  proposed_to_tasker: number;
  evidence_keys: Generated<string[]>;
  created_at: CreatedAt;
}

export interface ReviewsTable {
  id: Generated<string>;
  task_id: string;
  reviewer_id: string;
  reviewee_id: string;
  reviewee_role: 'tasker' | 'customer';
  stars: number;
  body: string | null;
  photos: Generated<string[]>;
  status: Status<ReviewStatus>;
  published_at: NullableTimestamp;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface VerificationsTable {
  id: Generated<string>;
  user_id: string;
  type: 'id' | 'police' | 'skill' | 'licence';
  status: Status<VerificationStatus>;
  private_doc_keys: Generated<string[]>;
  cnic_last4: string | null;
  details: Json<Record<string, unknown>>;
  reviewer_id: string | null;
  reject_reason: string | null;
  expires_at: NullableTimestamp;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface ReportsTable {
  id: Generated<string>;
  reporter_id: string;
  target_type: 'user' | 'task' | 'offer' | 'question' | 'message' | 'review';
  target_id: string;
  reason: 'spam' | 'contact_details' | 'offensive' | 'scam' | 'unsafe' | 'other';
  note: string | null;
  status: Generated<'OPEN' | 'APPROVED' | 'REMOVED' | 'ESCALATED'>;
  reviewed_by: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface ModerationFlagsTable {
  id: Generated<string>;
  target_type: 'task' | 'offer' | 'question' | 'message' | 'review' | 'user';
  target_id: string;
  task_id: string | null;
  author_id: string | null;
  rule: string;
  excerpt: string;
  original: string | null;
  status: Generated<'OPEN' | 'APPROVED' | 'REMOVED' | 'ESCALATED'>;
  reviewed_by: string | null;
  reviewed_at: NullableTimestamp;
  created_at: CreatedAt;
}

export interface AccountActionsTable {
  id: Generated<string>;
  user_id: string;
  action: 'WARNED' | 'LIMITED' | 'SUSPENDED' | 'DEACTIVATED' | 'REACTIVATED' | 'NOTE';
  reason: string;
  admin_id: string | null;
  until: NullableTimestamp;
  appeal_status: 'NONE' | 'REQUESTED' | 'UPHELD' | 'OVERTURNED' | null;
  created_at: CreatedAt;
}

export interface AuditLogTable {
  id: Generated<string>;
  admin_id: string | null;
  action: string;
  target: string;
  before: Json | null;
  after: Json | null;
  reason: string;
  at: CreatedAt;
}

export interface SupportTicketsTable {
  id: Generated<string>;
  user_id: string | null;
  task_id: string | null;
  subject: string;
  body: string;
  source: Generated<string>;
  status: Generated<'OPEN' | 'ASSIGNED' | 'CLOSED'>;
  assigned_to: string | null;
  created_at: CreatedAt;
  updated_at: Timestamp;
}

export interface TaskAlertsTable {
  id: Generated<string>;
  user_id: string;
  keywords: Generated<string[]>;
  category_ids: Generated<string[]>;
  center: Geo;
  radius_km: Generated<number>;
  mode: Generated<'in_person' | 'online' | 'both'>;
  active: Generated<boolean>;
  label: string | null;
  area_text: string | null;
  created_at: CreatedAt;
}

export interface JobUpdatesTable {
  id: Generated<string>;
  task_id: string;
  stage: 'on_the_way' | 'arrived' | 'started';
  eta_minutes: number | null;
  created_by: string;
  created_at: CreatedAt;
}

export interface NotificationsTable {
  id: Generated<string>;
  user_id: string;
  type: string;
  title: string;
  body: Generated<string>;
  link: string | null;
  dedupe_key: string | null;
  read_at: NullableTimestamp;
  created_at: CreatedAt;
}

export interface NotificationPrefsTable {
  user_id: string;
  type: string;
  channel: 'in_app' | 'push' | 'email' | 'sms';
  enabled: Generated<boolean>;
}

export interface OutboxTable {
  id: Generated<string>;
  event: string;
  payload: Json<Record<string, unknown>>;
  created_at: CreatedAt;
  processed_at: NullableTimestamp;
  attempts: Generated<number>;
  last_error: string | null;
  available_at: Timestamp;
}

export interface Database {
  users: UsersTable;
  tasker_profiles: TaskerProfilesTable;
  user_stats: UserStatsTable;
  refresh_tokens: RefreshTokensTable;
  memberships: MembershipsTable;
  categories: CategoriesTable;
  fee_rules: FeeRulesTable;
  tasks: TasksTable;
  task_attachments: TaskAttachmentsTable;
  task_invites: TaskInvitesTable;
  task_events: TaskEventsTable;
  entity_events: EntityEventsTable;
  offers: OffersTable;
  offer_revisions: OfferRevisionsTable;
  offer_impressions: OfferImpressionsTable;
  task_questions: TaskQuestionsTable;
  conversations: ConversationsTable;
  messages: MessagesTable;
  contacts: ContactsTable;
  rebooking_requests: RebookingRequestsTable;
  payment_methods: PaymentMethodsTable;
  payments: PaymentsTable;
  payment_holds: PaymentHoldsTable;
  payouts: PayoutsTable;
  refunds: RefundsTable;
  earnings_events: EarningsEventsTable;
  mock_wallet_txns: MockWalletTxnsTable;
  ledger_accounts: LedgerAccountsTable;
  ledger_entries: LedgerEntriesTable;
  ledger_lines: LedgerLinesTable;
  idempotency_keys: IdempotencyKeysTable;
  price_change_requests: PriceChangeRequestsTable;
  reschedule_requests: RescheduleRequestsTable;
  cancellation_requests: CancellationRequestsTable;
  disputes: DisputesTable;
  dispute_submissions: DisputeSubmissionsTable;
  reviews: ReviewsTable;
  verifications: VerificationsTable;
  reports: ReportsTable;
  moderation_flags: ModerationFlagsTable;
  account_actions: AccountActionsTable;
  audit_log: AuditLogTable;
  support_tickets: SupportTicketsTable;
  task_alerts: TaskAlertsTable;
  job_updates: JobUpdatesTable;
  notifications: NotificationsTable;
  notification_prefs: NotificationPrefsTable;
  outbox: OutboxTable;
}

export type Task = Selectable<TasksTable>;
export type NewTask = Insertable<TasksTable>;
export type TaskUpdate = Updateable<TasksTable>;
export type Offer = Selectable<OffersTable>;
export type User = Selectable<UsersTable>;
export type Category = Selectable<CategoriesTable>;
export type LedgerEntry = Selectable<LedgerEntriesTable>;
export type LedgerLine = Selectable<LedgerLinesTable>;
