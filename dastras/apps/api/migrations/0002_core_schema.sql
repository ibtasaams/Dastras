-- 0002: every §17 table + outbox, entity_events, payment_holds, mock wallet, offer_impressions.
-- Money: BIGINT paisa. Rates: INT basis points (1000 = 10%). Ids: UUID. Locations: geography(Point,4326).
-- Status columns are written only by apps/api/src/core/state (CLAUDE.md rule 2).

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$ LANGUAGE plpgsql;

-- ───────────────────────── users & profiles ─────────────────────────
CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone text NOT NULL UNIQUE CHECK (phone ~ '^\+923[0-9]{9}$'),
  email text,
  first_name text,
  last_name text,
  avatar_url text,
  home_geo geography(Point, 4326),
  area_text text,
  city text,
  locale text NOT NULL DEFAULT 'en' CHECK (locale IN ('en', 'ur')),
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE', 'WARNED', 'LIMITED', 'SUSPENDED', 'DEACTIVATED', 'CLOSED')),
  roles text[] NOT NULL DEFAULT '{}',
  intent text CHECK (intent IN ('customer', 'tasker', 'both')),
  terms_accepted_at timestamptz,
  onboarded_at timestamptz,
  last_seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (roles <@ ARRAY['admin', 'support', 'tns', 'finance', 'dispute', 'super']::text[])
);
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE tasker_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio text,
  skills text[] NOT NULL DEFAULT '{}',        -- category slugs
  languages text[] NOT NULL DEFAULT '{}',
  transport text[] NOT NULL DEFAULT '{}',
  education text,
  portfolio_urls text[] NOT NULL DEFAULT '{}',
  response_rate real,                           -- 0..1, share of messages answered within 30 min
  payout_method_id uuid,
  id_verified boolean NOT NULL DEFAULT false,
  police_verified boolean NOT NULL DEFAULT false,
  setup_completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER tasker_profiles_updated BEFORE UPDATE ON tasker_profiles FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE user_stats (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('tasker', 'customer')),
  rating_sum integer NOT NULL DEFAULT 0,
  rating_count integer NOT NULL DEFAULT 0,
  completion_rate real,
  last20 jsonb NOT NULL DEFAULT '[]',
  tasks_completed integer NOT NULL DEFAULT 0,
  category_counts jsonb NOT NULL DEFAULT '{}',
  offers_sent integer NOT NULL DEFAULT 0,
  offers_won integer NOT NULL DEFAULT 0,
  rebookings integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, role)
);
CREATE TRIGGER user_stats_updated BEFORE UPDATE ON user_stats FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refresh_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  family_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  replaced_by uuid,
  revoked_at timestamptz,
  expires_at timestamptz NOT NULL,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_family ON refresh_tokens (family_id);

CREATE TABLE memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan text NOT NULL CHECK (plan IN ('customer', 'business')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── categories & fee rules ─────────────────────────
CREATE TABLE categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  parent_id uuid REFERENCES categories(id),
  slug text NOT NULL UNIQUE,
  name_en text NOT NULL,
  name_ur text NOT NULL,
  budget_min bigint NOT NULL CHECK (budget_min >= 0),
  budget_max bigint NOT NULL CHECK (budget_max >= budget_min),
  keywords text[] NOT NULL DEFAULT '{}',
  icon text,
  sort integer NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER categories_updated BEFORE UPDATE ON categories FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE fee_rules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  version integer NOT NULL CHECK (version > 0),
  kind text NOT NULL CHECK (kind IN ('connection_band', 'tier', 'repeat', 'cancellation', 'limits')),
  params jsonb NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (version, kind)
);

-- ───────────────────────── tasks ─────────────────────────
CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id uuid NOT NULL REFERENCES users(id),
  category_id uuid REFERENCES categories(id),
  title text NOT NULL,                        -- masked (public) text
  title_original text,                        -- original before masking (private)
  details text NOT NULL DEFAULT '',
  details_original text,
  date_type text NOT NULL DEFAULT 'flexible' CHECK (date_type IN ('on', 'before', 'flexible')),
  due_date date,
  time_of_day text CHECK (time_of_day IN ('morning', 'midday', 'afternoon', 'evening')),
  is_online boolean NOT NULL DEFAULT false,
  address_text text,                          -- exact address: owner + assigned tasker only
  area_text text,
  city text,
  geo geography(Point, 4326),
  budget bigint NOT NULL CHECK (budget > 0 AND budget % 100 = 0),
  status text NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'OPEN', 'ASSIGNED', 'COMPLETED', 'CLOSED', 'CANCELLED', 'EXPIRED', 'DISPUTED')),
  disputed_from_status text CHECK (disputed_from_status IN ('ASSIGNED', 'COMPLETED')),
  price_current bigint CHECK (price_current > 0),
  assigned_offer_id uuid,
  tasker_id uuid REFERENCES users(id),
  connection_fee bigint CHECK (connection_fee >= 0),
  tasker_fee_rate integer CHECK (tasker_fee_rate BETWEEN 0 AND 10000),
  fee_rule_version integer,
  cancel_responsible text CHECK (cancel_responsible IN ('customer', 'tasker', 'nobody')),
  is_private boolean NOT NULL DEFAULT false,
  is_rebooking boolean NOT NULL DEFAULT false,
  invited_tasker_id uuid REFERENCES users(id),
  offers_count integer NOT NULL DEFAULT 0,
  price_increase_count integer NOT NULL DEFAULT 0,
  search_tsv tsvector,
  posted_at timestamptz,
  assigned_at timestamptz,
  payment_requested_at timestamptz,
  released_at timestamptz,
  closed_at timestamptz,
  cancelled_at timestamptz,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_online OR status = 'DRAFT' OR geo IS NOT NULL)
);
CREATE TRIGGER tasks_updated BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE OR REPLACE FUNCTION tasks_search_tsv() RETURNS trigger AS $$
BEGIN
  NEW.search_tsv := to_tsvector('simple', coalesce(NEW.title, '') || ' ' || coalesce(NEW.details, ''));
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER tasks_tsv BEFORE INSERT OR UPDATE OF title, details ON tasks
  FOR EACH ROW EXECUTE FUNCTION tasks_search_tsv();

CREATE TABLE task_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  url text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('photo', 'file', 'completion_proof')),
  uploaded_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_attachments_task ON task_attachments (task_id);

CREATE TABLE task_invites (
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tasker_id uuid NOT NULL REFERENCES users(id),
  invited_at timestamptz NOT NULL DEFAULT now(),
  responded_at timestamptz,
  PRIMARY KEY (task_id, tasker_id)
);

CREATE TABLE task_events (
  id bigserial PRIMARY KEY,
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id),
  actor_role text NOT NULL,
  event text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_events_task ON task_events (task_id, at);

-- Transition log for every non-task state machine (offers, holds, requests, disputes …).
CREATE TABLE entity_events (
  id bigserial PRIMARY KEY,
  entity_type text NOT NULL,
  entity_id uuid NOT NULL,
  task_id uuid,
  actor_id uuid REFERENCES users(id),
  actor_role text NOT NULL,
  event text NOT NULL,
  from_status text,
  to_status text NOT NULL,
  data jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX entity_events_entity ON entity_events (entity_type, entity_id, at);

-- ───────────────────────── offers & questions ─────────────────────────
CREATE TABLE offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  tasker_id uuid NOT NULL REFERENCES users(id),
  amount bigint NOT NULL CHECK (amount > 0 AND amount % 100 = 0),
  message text NOT NULL,
  message_original text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'WITHDRAWN', 'EXPIRED', 'ACCEPTED', 'NOT_SELECTED', 'CLOSED')),
  expires_at timestamptz,
  rank_score real NOT NULL DEFAULT 0,
  is_top boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, tasker_id)
);
CREATE TRIGGER offers_updated BEFORE UPDATE ON offers FOR EACH ROW EXECUTE FUNCTION set_updated_at();
ALTER TABLE tasks ADD CONSTRAINT tasks_assigned_offer_fk FOREIGN KEY (assigned_offer_id) REFERENCES offers(id);

CREATE TABLE offer_revisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  offer_id uuid NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  amount bigint NOT NULL,
  message text NOT NULL,
  version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- (offers shown, offer chosen) pairs: future training data for ML ranking (§19.3).
CREATE TABLE offer_impressions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  viewer_id uuid REFERENCES users(id),
  offer_ids uuid[] NOT NULL,
  scores real[] NOT NULL,
  chosen_offer_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE task_questions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES users(id),
  parent_id uuid REFERENCES task_questions(id) ON DELETE CASCADE,
  offer_id uuid REFERENCES offers(id) ON DELETE CASCADE,  -- public reply under an offer
  body text NOT NULL,
  body_original text,
  is_hidden boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX task_questions_task ON task_questions (task_id, created_at);

-- ───────────────────────── messaging ─────────────────────────
CREATE TABLE conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_low uuid NOT NULL REFERENCES users(id),
  user_high uuid NOT NULL REFERENCES users(id),
  last_message_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (user_low < user_high),
  UNIQUE (user_low, user_high)
);

CREATE TABLE messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES users(id),        -- null for system messages
  task_id uuid REFERENCES tasks(id),
  kind text NOT NULL DEFAULT 'text' CHECK (kind IN ('text', 'private_offer', 'rebook_request', 'system')),
  body text NOT NULL DEFAULT '',
  body_original text,
  payload jsonb,
  attachments text[] NOT NULL DEFAULT '{}',
  flagged boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE contacts (
  customer_id uuid NOT NULL REFERENCES users(id),
  tasker_id uuid NOT NULL REFERENCES users(id),
  completed_tasks integer NOT NULL DEFAULT 0,
  last_task_id uuid REFERENCES tasks(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (customer_id, tasker_id)
);

CREATE TABLE rebooking_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES users(id),
  tasker_id uuid NOT NULL REFERENCES users(id),
  conversation_id uuid REFERENCES conversations(id),
  note text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'OFFERED', 'DECLINED', 'AUTO_DECLINED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER rebooking_requests_updated BEFORE UPDATE ON rebooking_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ───────────────────────── money ─────────────────────────
CREATE TABLE payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider text NOT NULL,
  token text NOT NULL,                        -- provider token, never a raw card number
  label text NOT NULL,
  kind text NOT NULL DEFAULT 'payment' CHECK (kind IN ('payment', 'payout')),
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid REFERENCES tasks(id),
  payer_id uuid NOT NULL REFERENCES users(id),
  purpose text NOT NULL CHECK (purpose IN ('task', 'price_increase', 'bonus', 'membership')),
  amount bigint NOT NULL CHECK (amount >= 0),
  fee_amount bigint NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
  credits_used bigint NOT NULL DEFAULT 0 CHECK (credits_used >= 0),
  provider_ref text,
  idempotency_key text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SUCCEEDED', 'FAILED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER payments_updated BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- §16.3: one Protected Payment hold per task. Amount is informational; the ledger is the truth.
CREATE TABLE payment_holds (
  task_id uuid PRIMARY KEY REFERENCES tasks(id),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'HELD', 'FAILED', 'FROZEN', 'RELEASED', 'REFUNDED', 'SPLIT')),
  amount bigint NOT NULL CHECK (amount >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER payment_holds_updated BEFORE UPDATE ON payment_holds FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tasker_id uuid NOT NULL REFERENCES users(id),
  amount bigint NOT NULL CHECK (amount > 0),
  method_id uuid REFERENCES payment_methods(id),
  status text NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'SENT', 'FAILED', 'HELD_ID', 'HELD')),
  provider_ref text,
  scheduled_for timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER payouts_updated BEFORE UPDATE ON payouts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id uuid REFERENCES payments(id),
  user_id uuid NOT NULL REFERENCES users(id),
  amount bigint NOT NULL CHECK (amount > 0),
  destination text NOT NULL CHECK (destination IN ('credit', 'original')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'PROCESSED', 'REJECTED')),
  requested_by uuid REFERENCES users(id),
  approved_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER refunds_updated BEFORE UPDATE ON refunds FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE earnings_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tasker_id uuid NOT NULL REFERENCES users(id),
  task_id uuid REFERENCES tasks(id),
  amount bigint NOT NULL CHECK (amount > 0),
  released_at timestamptz NOT NULL DEFAULT now()
);

-- Demo payment partner (MockWallet). Balance = SUM(amount); no balance column.
CREATE TABLE mock_wallet_txns (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('fund', 'charge', 'refund', 'payout')),
  amount bigint NOT NULL,                     -- + into the wallet, − out of it
  idempotency_key text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mock_wallet_user ON mock_wallet_txns (user_id);

-- ───────────────────────── ledger (§18) ─────────────────────────
CREATE TABLE ledger_accounts (
  code text PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('asset', 'liability', 'income')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key text NOT NULL UNIQUE,
  kind text NOT NULL,
  description text NOT NULL,
  task_id uuid REFERENCES tasks(id),
  reverses_entry_id uuid REFERENCES ledger_entries(id),
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_entries_task ON ledger_entries (task_id);

CREATE TABLE ledger_lines (
  id bigserial PRIMARY KEY,
  entry_id uuid NOT NULL REFERENCES ledger_entries(id),
  account_code text NOT NULL REFERENCES ledger_accounts(code),
  amount bigint NOT NULL CHECK (amount <> 0),   -- debit +, credit −
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ledger_lines_account ON ledger_lines (account_code);
CREATE INDEX ledger_lines_entry ON ledger_lines (entry_id);

-- Ledger rule 1: insert-only.
CREATE OR REPLACE FUNCTION ledger_insert_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger is insert-only: use a reversing entry instead of % on %', TG_OP, TG_TABLE_NAME;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_entries_no_change BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_insert_only();
CREATE TRIGGER ledger_lines_no_change BEFORE UPDATE OR DELETE ON ledger_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_insert_only();

-- Every entry's lines must sum to zero, checked at COMMIT (defense in depth behind ledger.post()).
CREATE OR REPLACE FUNCTION ledger_entry_balanced() RETURNS trigger AS $$
DECLARE total bigint;
BEGIN
  SELECT COALESCE(SUM(amount), 0) INTO total FROM ledger_lines WHERE entry_id = NEW.entry_id;
  IF total <> 0 THEN
    RAISE EXCEPTION 'ledger entry % does not balance (sum %)', NEW.entry_id, total;
  END IF;
  RETURN NULL;
END $$ LANGUAGE plpgsql;
CREATE CONSTRAINT TRIGGER ledger_lines_balanced AFTER INSERT ON ledger_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_entry_balanced();

CREATE TABLE idempotency_keys (
  key text NOT NULL,
  user_id uuid NOT NULL REFERENCES users(id),
  endpoint text NOT NULL,
  request_hash text NOT NULL,
  status_code integer,
  response jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, key)
);

-- ───────────────────────── post-assignment changes ─────────────────────────
CREATE TABLE price_change_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  requested_by_role text NOT NULL CHECK (requested_by_role IN ('customer', 'tasker')),
  amount_add bigint NOT NULL CHECK (amount_add > 0 AND amount_add % 100 = 0),
  reason text NOT NULL,
  decline_reason text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'DECLINED', 'WITHDRAWN')),
  payment_id uuid REFERENCES payments(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER price_change_requests_updated BEFORE UPDATE ON price_change_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE reschedule_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  new_date date NOT NULL,
  time_of_day text CHECK (time_of_day IN ('morning', 'midday', 'afternoon', 'evening')),
  note text,
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'WITHDRAWN')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER reschedule_requests_updated BEFORE UPDATE ON reschedule_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE cancellation_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  requested_by uuid NOT NULL REFERENCES users(id),
  reason_code text NOT NULL CHECK (reason_code IN (
    'customer_no_longer_needs', 'customer_unavailable', 'customer_not_responding',
    'tasker_unavailable', 'tasker_not_responding', 'unsafe_or_illegal', 'mutual_agreement', 'other')),
  details text,
  responsible text NOT NULL CHECK (responsible IN ('customer', 'tasker', 'nobody')),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED', 'WITHDRAWN', 'AUTO_ACCEPTED', 'ESCALATED', 'RESOLVED')),
  fee_amount bigint NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),
  fee_waived boolean NOT NULL DEFAULT false,
  decided_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER cancellation_requests_updated BEFORE UPDATE ON cancellation_requests FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE disputes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  opened_by uuid NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'AWAITING_FORMS'
    CHECK (status IN ('AWAITING_FORMS', 'UNDER_REVIEW', 'DECIDED', 'CLOSED', 'LAPSED', 'ENDED_FOR_MISCONDUCT')),
  forms_due_at timestamptz NOT NULL,
  review_started_at timestamptz,
  decision_to_tasker bigint CHECK (decision_to_tasker >= 0),
  decision_refund bigint CHECK (decision_refund >= 0),
  decision_reason text,
  decided_by uuid REFERENCES users(id),
  decided_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER disputes_updated BEFORE UPDATE ON disputes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE dispute_submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dispute_id uuid NOT NULL REFERENCES disputes(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id),
  agreed text NOT NULL,
  statement text NOT NULL,
  proposed_to_tasker bigint NOT NULL CHECK (proposed_to_tasker >= 0),
  evidence_keys text[] NOT NULL DEFAULT '{}',   -- private storage keys
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (dispute_id, user_id)
);

-- ───────────────────────── reviews & trust ─────────────────────────
CREATE TABLE reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  task_id uuid NOT NULL REFERENCES tasks(id),
  reviewer_id uuid NOT NULL REFERENCES users(id),
  reviewee_id uuid NOT NULL REFERENCES users(id),
  reviewee_role text NOT NULL CHECK (reviewee_role IN ('tasker', 'customer')),
  stars smallint NOT NULL CHECK (stars BETWEEN 1 AND 5),
  body text,
  photos text[] NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'HIDDEN' CHECK (status IN ('HIDDEN', 'PUBLISHED')),
  published_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (task_id, reviewer_id)
);
CREATE TRIGGER reviews_updated BEFORE UPDATE ON reviews FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE verifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  type text NOT NULL CHECK (type IN ('id', 'police', 'skill', 'licence')),
  status text NOT NULL DEFAULT 'SUBMITTED'
    CHECK (status IN ('NOT_STARTED', 'SUBMITTED', 'APPROVED', 'REJECTED', 'EXPIRED')),
  private_doc_keys text[] NOT NULL DEFAULT '{}',
  cnic_last4 text CHECK (cnic_last4 ~ '^[0-9]{4}$'),
  details jsonb NOT NULL DEFAULT '{}',
  reviewer_id uuid REFERENCES users(id),
  reject_reason text,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER verifications_updated BEFORE UPDATE ON verifications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id uuid NOT NULL REFERENCES users(id),
  target_type text NOT NULL CHECK (target_type IN ('user', 'task', 'offer', 'question', 'message', 'review')),
  target_id uuid NOT NULL,
  reason text NOT NULL CHECK (reason IN ('spam', 'contact_details', 'offensive', 'scam', 'unsafe', 'other')),
  note text,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'APPROVED', 'REMOVED', 'ESCALATED')),
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE moderation_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target_type text NOT NULL CHECK (target_type IN ('task', 'offer', 'question', 'message', 'review', 'user')),
  target_id uuid NOT NULL,
  task_id uuid,
  author_id uuid REFERENCES users(id),
  rule text NOT NULL,                         -- pk_mobile | email | link | lowball_budget | keyword
  excerpt text NOT NULL,                      -- masked text
  original text,                              -- staff only
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'APPROVED', 'REMOVED', 'ESCALATED')),
  reviewed_by uuid REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX moderation_flags_open ON moderation_flags (status, created_at);

CREATE TABLE account_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('WARNED', 'LIMITED', 'SUSPENDED', 'DEACTIVATED', 'REACTIVATED', 'NOTE')),
  reason text NOT NULL,
  admin_id uuid REFERENCES users(id),
  until timestamptz,
  appeal_status text CHECK (appeal_status IN ('NONE', 'REQUESTED', 'UPHELD', 'OVERTURNED')),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
  id bigserial PRIMARY KEY,
  admin_id uuid REFERENCES users(id),
  action text NOT NULL,
  target text NOT NULL,
  before jsonb,
  after jsonb,
  reason text NOT NULL,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_at ON audit_log (at DESC);

CREATE TABLE support_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id),
  task_id uuid REFERENCES tasks(id),
  subject text NOT NULL,
  body text NOT NULL,
  source text NOT NULL DEFAULT 'contact_us',
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'ASSIGNED', 'CLOSED')),
  assigned_to uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ───────────────────────── alerts & notifications ─────────────────────────
CREATE TABLE task_alerts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  keywords text[] NOT NULL DEFAULT '{}',
  category_ids uuid[] NOT NULL DEFAULT '{}',
  center geography(Point, 4326),
  radius_km integer NOT NULL DEFAULT 10 CHECK (radius_km BETWEEN 1 AND 200),
  mode text NOT NULL DEFAULT 'both' CHECK (mode IN ('in_person', 'online', 'both')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  title text NOT NULL,
  body text NOT NULL DEFAULT '',
  link text,
  dedupe_key text UNIQUE,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notification_prefs (
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type text NOT NULL,
  channel text NOT NULL CHECK (channel IN ('in_app', 'push', 'email', 'sms')),
  enabled boolean NOT NULL DEFAULT true,
  PRIMARY KEY (user_id, type, channel)
);

-- Transactional outbox (CLAUDE.md rule 10).
CREATE TABLE outbox (
  id bigserial PRIMARY KEY,
  event text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  attempts integer NOT NULL DEFAULT 0,
  last_error text,
  available_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outbox_pending ON outbox (available_at, id) WHERE processed_at IS NULL;

-- ───────────────────────── indexes that matter (§17) ─────────────────────────
CREATE INDEX tasks_geo_open ON tasks USING GIST (geo) WHERE status = 'OPEN';
CREATE INDEX tasks_feed ON tasks (status, posted_at DESC, id DESC);
CREATE INDEX tasks_search ON tasks USING GIN (search_tsv);
CREATE INDEX tasks_title_trgm ON tasks USING GIN (title gin_trgm_ops);
CREATE INDEX offers_task ON offers (task_id, rank_score DESC);
CREATE INDEX earnings_window ON earnings_events (tasker_id, released_at DESC);
CREATE INDEX msgs_thread ON messages (conversation_id, created_at DESC);
CREATE INDEX notif_user ON notifications (user_id, read_at, created_at DESC);
CREATE INDEX alerts_geo ON task_alerts USING GIST (center) WHERE active;
-- supporting indexes
CREATE INDEX tasks_owner ON tasks (owner_id, created_at DESC);
CREATE INDEX tasks_tasker ON tasks (tasker_id, assigned_at DESC);
CREATE INDEX offers_tasker ON offers (tasker_id, created_at DESC);
