# Dastras: Claude Code build prompts, phase by phase

## How to use this file

1. Create the repo folder and copy in these files:
   ```
   dastras/
   ├── CLAUDE.md              ← project rules; Claude Code reads it automatically
   ├── docs/BLUEPRINT.md      ← the full blueprint as markdown
   └── docs/PROMPTS.md        ← this file (for you, not for Claude)
   ```
   If your teammate's backend or UI code already exists, put it in the same repo first.
2. Run `claude` in the repo root. Switch to **Plan mode** (Shift+Tab twice) for the first message of each phase.
3. Paste one phase prompt. Read Claude's plan, correct it if needed, then approve it.
4. When the phase ends with everything green and committed, run `/clear` and paste the next phase. A fresh context for each phase works much better than one long session; `CLAUDE.md` and `docs/PROGRESS.md` carry the memory between phases.
5. If a phase gets too big for one session, say: *"Stop here, update docs/PROGRESS.md with exactly what's done and what's left, and commit."* Then `/clear` and use the **Resume prompt** at the bottom.

**Deadline order.** Phases 0–7 make up the live demo core loop in §25. Phase 8 adds the "simpler logic" flows, and Phase 9 is polish. If time runs out, stop after Phase 7 and go straight to Phase 10 (demo hardening).

| Phase | What it delivers | Screens / sections |
|---|---|---|
| 0 | Repo, infra, scaffolding, existing-code audit | §22, §24 |
| 1 | Database, state machines, ledger, fee engine | §16, §17, §18, §19.1–19.2, §23 |
| 2 | Auth (OTP), onboarding, profiles, app shell | S01, S05, S07, S08, S09 (basic), S18 |
| 3 | Post task, browse, task page, Q&A, masking | S03, S04, S10, S11, S12 (details), S19, S20, §19.7–19.9 |
| 4 | Offers, ranking, Top Offer | S12 (offers), S13, S21, S22, §19.3 |
| 5 | Accept & pay, request payment, release, reviews | S14, S15, S16, S17, S23, S24 (money), S33, §19.5 |
| 6 | Real-time messages + notifications | S27, S28, §19.10, §21 |
| 7 | Admin core + disputes | A01, A04, A05, A07, A08, A11, S32 |
| 8 | Price increase, reschedule, cancellation, jobs | S29, S30, S31, A06, §20 |
| 9 | Polish: Urdu/RTL, alerts, tiers, invites, rebooking | S24 tier card, S27 private offers, §19.6 |
| 10 | Demo hardening + independent review | §25 demo script |

---

## PHASE 0: Foundation and repo audit

```
You are the lead engineer building Dastras, a Pakistani Airtasker-style marketplace, for a hackathon demo.
Read CLAUDE.md fully, then skim docs/BLUEPRINT.md: the contents, §8 site map, §22 architecture, §24 and §25.

GOAL: a running monorepo skeleton that every later phase builds on.

STEP 1: Audit (do this first, before any code)
- List everything already in this repo (a teammate's backend or UI may exist).
- If code exists: map it to blueprint concepts and to the §24 "Changes to the current backend handoff" table. Say what we keep, adapt or replace, and recommend either (a) refactoring it into the CLAUDE.md stack or (b) scaffolding fresh and porting the good parts. For their 5 UI screens, follow §15.
- If the repo is empty, say so and move on.

STEP 2: Plan. Show me the folder tree, the package list with one-line reasons, and the order of work. Wait for my approval.

STEP 3: Build
- pnpm workspace: apps/web (Next.js App Router, Tailwind, shadcn/ui), apps/api (Express + TypeScript), packages/shared (zod schemas, types, formatRs, constants).
- docker-compose.yml with postgis/postgis:16 (enable postgis + pg_trgm) and redis:7, with healthchecks.
- apps/api: config loader validated with zod (.env.example included), pino logging, a central error handler that returns { error: { code, message } }, request ids, CORS for the web app, /api/v1 router, GET /api/v1/health that checks DB + Redis.
- Kysely DB client, a SQL migration runner (pnpm db:migrate), a seed runner (pnpm db:seed), and one empty first migration.
- Module folder skeletons for every module listed in CLAUDE.md (index.ts with a router and a TODO only).
- Interfaces only (no logic yet): PaymentAdapter, StorageAdapter, SmsAdapter (console implementation in dev).
- apps/web: base layout with the header from Part B ("Post a task · Browse tasks · My tasks · Messages · Notifications · profile menu"), a placeholder home page, an API client wrapper, and Tailwind theme tokens.
- Root scripts: dev (runs both apps), typecheck, lint (eslint + prettier), test (vitest), e2e (playwright with a single smoke test).
- docs/PROGRESS.md with these sections: Phase status table (0–10), Decisions, Known gaps, How to run.

ACCEPTANCE (prove each one by running it)
- docker compose up -d → both containers are healthy
- pnpm db:migrate, pnpm dev → web loads at :3000, and /api/v1/health returns {db:"ok",redis:"ok"}
- pnpm typecheck && pnpm lint && pnpm test all pass; the Playwright smoke test opens the home page
- Commit: "chore(phase-0): monorepo foundation"

Don't build features yet. Stop when Phase 0 is done and give me a short report.
```

---

## PHASE 1: Database, state machines, ledger, fee engine

```
Read CLAUDE.md and docs/PROGRESS.md. Then read these blueprint sections carefully, in full: §16 (all state machines), §17 (database + indexes), §18 (ledger), §19.1, §19.2, §19.4, §23 (PK defaults).

GOAL: the full data foundation and the money-safe core, fully unit tested, with no HTTP routes yet. Everything later depends on this being right, so think carefully.

1. MIGRATIONS: build every table in §17 with the listed columns, plus an `outbox` table (id, event, payload jsonb, created_at, processed_at, attempts). Use UUID ids, created_at/updated_at, money as BIGINT paisa, geography(Point,4326) for locations, a tsvector column on tasks kept up to date by a trigger (title + details, 'simple' config), and every index in "Indexes that matter". Use CHECK constraints for status enums, UNIQUE(task_id, tasker_id) on offers, UNIQUE(task_id, reviewer_id) on reviews, a unique ordered pair on conversations, and a unique idempotency_key on payments and ledger entries.

2. STATE MACHINES (apps/api/src/core/state/): write a pure transition table plus a transition function for each of Task, Offer, PaymentHold, CancellationRequest, PriceChangeRequest, RescheduleRequest, Dispute, Review, Verification, Account and RebookingRequest, exactly as in §16. transitionX(trx, id, event, actor, data?) locks the row, checks that the (from, event, actor-role) is allowed, updates status and timestamps, inserts task_events (or a generic events row for non-task entities), and returns the row. Illegal transitions throw a typed DomainError('ILLEGAL_TRANSITION'). Add a lint rule or test that fails if any file outside core/state writes a status column.

3. LEDGER (modules/payments/ledger): accounts as in §18 (cash_at_partner, task:{id}:held, task:{id}:fee_deferred, customer:{id}:credit, tasker:{id}:payable, revenue:connection|service|cancellation, tax:payable). Provide ledger.post(trx, idempotencyKey, description, lines[]): it rejects any entry whose lines don't sum to 0, and a repeated key returns the existing entry. Add balance(account), trialBalance() and reverse(entryId). Add a named helper for every entry pattern in §18: accept, release (with service fee at the locked rate), payout, cancel-customer-responsible, cancel-tasker-responsible, cancel-nobody, dispute-split, price-increase, bonus.

4. FEE ENGINE (modules/payments/fees): load fee_rules (versioned, effective_from) into an in-memory cache. connectionFee(pricePaisa, ctx) uses binary search over the bands (§19.1) and returns 0 for members and the flat rebook fee for rebookings. serviceRate(taskerId, offerAmount, customerId) uses the sliding 30-day earnings_events window + offer amount + completion rating over the last 20 tasks, and the repeat rate for rebookings (§19.2). Add completionRate() and the two ratings (display average, Bayesian ranking) from §19.4.

5. MOCK WALLET: a PaymentAdapter implementation. charge(userId, amount, idemKey) succeeds unless the user's mock balance is too low (seed users start with Rs 100,000), and it is idempotent on its key.

6. SEED (idempotent): the fee_rules PK defaults from CLAUDE.md as version 1; 2-level categories with name_en and name_ur and budget_min/max in PKR (Cleaning, Plumbing, Electrician, Handyman, Moving, AC repair, Painting, Carpentry, Tutoring, Delivery, Online/IT, Beauty), each with 2–4 subcategories and realistic Islamabad/Rawalpindi/Lahore/Karachi price bands; and demo users: 1 customer "Ayesha", 3 taskers (one new, one mid-tier with reviews, one verified high-rated), and 1 admin. Use Islamabad sector coordinates (G-11, F-7, I-8, H-12 and so on).

TESTS (Vitest against a real test DB, reset per test file):
- every allowed transition in each §16 table succeeds, and a representative set of illegal ones throw
- ledger: every §18 pattern sums to zero; a repeated idempotency key doesn't double-post; trial balance = 0 after a random sequence of 50 operations (a property-style test)
- fees: band edges (Rs 1,499 → 99, Rs 1,500 → 149, Rs 4,999 → 149, Rs 5,000 → 199); member → 0; tier projection (Rs 29,000 earned + Rs 2,000 offer → 9%); repeat → 3%
- canonical demo: Rs 2,500 accept → customer charged Rs 2,649; release → tasker:payable Rs 2,250, revenue Rs 399; trial balance 0

Plan first and wait for approval. When done: all green, update PROGRESS.md, commit "feat(phase-1): schema, state machines, ledger, fees".
```

---

## PHASE 2: Auth, onboarding, profiles, app shell

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: §10 (S01, S05, S07, S08, S09), §12 S18, §22 Auth + Me/users endpoints, §17 users/tasker_profiles/user_stats/refresh_tokens.

GOAL: a real user can sign up with phone OTP, finish onboarding, become a Tasker, and see public profiles.

API
- POST /auth/otp/send: validate +92 3XXXXXXXXX (accept 03XX and normalize it), rate-limit 3 per 10 min per number in Redis, store a hashed OTP with a 5-min TTL, send through SmsAdapter (console in dev). If OTP_TEST_MODE=true, 123456 always works.
- POST /auth/otp/verify: after 5 wrong attempts, lock for 15 min. On success, create or find the user and return a short-lived access JWT (15 min) plus a rotating refresh token in an httpOnly cookie (refresh_tokens table, with reuse detection). Also POST /auth/refresh and POST /auth/logout.
- Auth middleware: requireAuth, optionalAuth, requireRole('admin'|'support'|'tns'|'finance'|'dispute'|'super'). Account status LIMITED blocks posting and offering; SUSPENDED blocks everything except reading.
- GET/PATCH /me, POST /me/tasker-setup (S18: photo, skills from categories, bio; payout and ID verification can be skipped), GET /users/:id (public profile: no phone, no exact location; completion rate hidden under 5 tasks), GET /users/:id/reviews?role=tasker|customer (paginated), GET/PUT /me/notification-prefs.
- Uploads: POST /uploads (images only, max 5 MB, re-encoded with sharp, returns a URL) through StorageAdapter.

WEB (mobile-first, clean, trustworthy. If a teammate's UI exists, match its visual style)
- S07 /login: phone field with a +92 prefix, a 6-digit OTP input with auto-advance, resend timer, error states, terms checkbox on first sign-up, ?next= redirect back.
- S08 /onboarding: intent (Get things done / Earn money / Both), name, area picker (city + sector list from seed, saves home_geo), optional photo. Routes to S10 or S18.
- S18 /tasker/setup: photo (required to offer), skills multi-select, About me.
- S05 /u/[id]: header, rating stars + count, completion rate rule, badges row with tooltips, about/skills, portfolio lightbox, reviews tabs "As a Tasker" / "As a Customer", and a "Request a quote" button (it can link to /post?invite=id; Phase 9 finishes it).
- S01 home: hero "What do you need done?" → /post?title=…, popular category tiles → /post?category=…, an "Earn money as a Tasker" CTA, How it works (Post → Choose → Pay protected → Release), and a recent tasks strip (empty-safe for now).
- S09 /settings: account + notification prefs only. Show the other tabs disabled with "coming soon".
- Global header with auth state, a profile menu and logout. Route guards with redirect-to-login.

TESTS: OTP rate limit + lockout + test mode; refresh rotation + reuse detection; public profile hides private fields; LIMITED user gets 403 on a protected action. Playwright: login with 123456 → onboarding → land on home.

Plan first. When done: green, PROGRESS.md updated, commit "feat(phase-2): auth, onboarding, profiles".
```

---

## PHASE 3: Post a task, browse, task page, questions, masking

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: S10, S11, S12 (details panel, More options, Questions), S03/S04, S19, S20 (except offers), §16.1 (DRAFT→OPEN, edit, cancel), §19.7, §19.8, §19.9, §22 Tasks + Questions + Categories endpoints, §6.4 trust rules.

GOAL: Customers post real tasks; Taskers find them, read them and ask public questions; contact details never leak.

1. MODERATION SERVICE (modules/trust/scan.ts), built first and fully tested. normalize(): Urdu/Eastern-Arabic digits → 0-9; English and Roman-Urdu number words (zero, one … nine; ek, do, teen, char, paanch, chay/chhe, saat, aath, nau) → digits; strip spaces/dots/dashes between digits; lowercase. Detect pk_mobile /(\+?92|0)3\d{9}/, email, and links (http, www, wa.me, whatsapp, insta, fb.com). mask() returns the masked text, the hits and the original. Callers store the original in a private column, show the masked version, and create moderation_flags. Write 25+ test cases, including tricky ones: "zero three zero zero 1234567", "٠٣٠٠١٢٣٤٥٦٧", "0300-123 4567", "my whatsapp is…", and false-positive guards (prices like "Rs 3000", dates).

2. TASKS API: POST /tasks creates a draft (validated: title 10–80, details 25–5,000, date_type on/before/flexible (flexible → due 30 days ahead), time_of_day, is_online, address + lat/lng when in person, area_text, budget whole rupees, category, up to 10 photos). PATCH /tasks/:id is allowed while DRAFT or OPEN and notifies offerers through the outbox. POST /tasks/:id/post runs transitionTask(post): sets expires_at = due + 7 days, flags a budget below category.budget_min into the moderation queue (still posted), and writes outbox task.posted. POST /tasks/:id/cancel works while OPEN (free; offers → CLOSED). POST /tasks/:id/similar clones into a new draft. GET /tasks/:id redacts address for non-participants. GET /me/tasks?role=customer&status=. Category is suggested from title keywords (simple keyword map per category is fine).
   GET /tasks feed exactly as in §19.7: status filter, ST_DWithin radius (5/10/25/50 km/any), online, q via websearch_to_tsquery('simple') OR trigram similarity on title (Roman Urdu friendly), budget min/max, categories, sort (newest/closest/due soonest/price high→low), keyset cursor pagination (no OFFSET). Return distance in km.
   GET /categories/:id/price-suggestion?city= follows §19.9 (p25/median/p75 from accepted offers in the last 90 days if there are 20 or more, else the category band).

3. QUESTIONS: GET/POST /tasks/:id/questions, POST /questions/:id/replies (owner or asker), DELETE by author/admin. Everything passes through the masker. Outbox notifies the owner or asker.

4. WEB
- S10 /post: 4-step wizard (Title+When → In-person/Online + address search with a pin map using Leaflet/OpenStreetMap → Details with a live "contact details will be hidden" warning + photo upload with client-side compression → Budget with the suggestion range shown), a review step, and Post task. If not logged in, save the draft locally, go to S07, then come back and post. Pre-fill from ?title= / ?category=.
- S11 /my-tasks: filter chips, task cards with a status pill and offer count, empty state.
- S12 /tasks/[id] (owner view): status timeline (Open → Assigned → Completed), details panel, More options (Edit / Post similar / Cancel task), Questions section with replies, and an empty "Waiting for offers" panel with tips (offers come in Phase 4).
- S19 /browse: search box, filter bar (category, distance, online, price range, "available only"), sort, task cards, infinite scroll, filters stored in the URL. Map view is a toggle: simple Leaflet pins now; clustering is Phase 9.
- S20 /tasks/[id] (non-owner view): details, poster mini-profile (customer rating + completion), Ask a question, and a "Make an offer" button placeholder (wired in Phase 4).
- S03/S04: logged-out users can browse and read; action buttons go to login?next=.
- S01: the recent tasks strip now shows real OPEN tasks (area only).

TESTS: masking suite; feed filters + distance + keyset pagination with 60 seeded tasks; an address-redaction test as owner vs stranger; a lowball budget creates a moderation flag; Playwright: post a task end to end, including the login-in-the-middle path. Also extend the seed with ~40 realistic OPEN tasks across Islamabad sectors and categories (English + some Roman Urdu titles).

Plan first. When done: green, PROGRESS.md updated, commit "feat(phase-3): post, browse, task page, Q&A, masking".
```

---

## PHASE 4: Offers, ranking, Top Offer

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: S12 (offers list), S13, S20 (your offer), S21, S22, §16.2 (Offer), §19.2 (fee preview), §19.3 (ranking), §19.8 (lowball), §6.4 (offer rules), §22 Offers endpoints.

GOAL: Taskers make, update and withdraw offers with a correct "You'll receive Rs X", and Customers see offers ranked with a fair Top Offer.

API
- POST /tasks/:id/offers: requires tasker setup done (photo); task OPEN; not the owner; one offer per tasker per task; amount whole rupees > 0; lowball block if amount < 0.5 × budget AND amount < p10 for the category (cold start: category.budget_min) → 422 with "This offer looks too low. Please enter a fair total price."; message 1–1,500 chars, masked; optional expiry 4h–7d; anti-spam limit of 30 offers/day (NOT the old 5/day cap). Increments offers_count. Outbox offer.created.
- PATCH /offers/:id (PENDING only; writes offer_revisions; bumps version), POST /offers/:id/withdraw, POST /offers/:id/extend (EXPIRED → PENDING with a new expiry).
- GET /offers/preview?taskId=&amount= → { serviceRate, fee, youReceive, tier, projectedTier } using serviceRate() with the offer added to 30-day earnings.
- GET /tasks/:id/offers: owner sees all; ranked by rank_score with sort=recommended|price|rating; each offer has the tasker mini-profile (rating, completion rate if 5+ tasks, tasks in this category, badges, response rate). Non-owners see only the count plus their own offer. is_top is marked only when there are 2+ live offers.
- Ranking: implement offerScore() exactly as in §19.3 (price FIT not cheapness, Bayesian rating, completion last 20 with a 0.9 prior, category experience, trust, response score, rebookings, +0.05 cold-start boost). Recompute all offers for a task whenever any of them changes, inside the same transaction. Save rank_score + is_top. Also log every (offers shown, offer chosen) pair to an `offer_impressions` table for future ML.
- GET /me/offers?status= for S22 tabs.
- Public offer replies: owner can reply under an offer (reuse task_questions with an offer_id column, masked).

WEB
- S21 offer sheet/modal on S20: amount input (Rs, whole numbers) with a live "You'll receive Rs X (fee Y% · tier Z)" from the preview endpoint, debounced; message with a contact-detail warning; an expiry picker; inline lowball error; Submit. Update/Withdraw/Extend when you already have an offer.
- S12 offers list: sort control, offer cards (avatar, name, stars, completion rate, badges, price, message, expiry countdown, greyed if expired), a "Top Offer" badge, Reply, and Accept (opens S14 in Phase 5; disabled until then).
- S13 drawer: condensed profile + the last 3 reviews + "See all" → S05 + Accept.
- S22 /my-tasks?view=tasker: tabs Offers pending · Assigned · Awaiting release · Completed · Cancelled.

TESTS: ranking unit tests (a cheapest-but-low-rated offer doesn't automatically win; a new tasker gets the boost; Top Offer only with 2+); preview math at tier boundaries; lowball edge; duplicate offer → 409; update creates a revision; withdraw/extend transitions; masked message stored with original + flag.

Plan first. When done: green, PROGRESS.md updated, commit "feat(phase-4): offers and ranking".
```

---

## PHASE 5: Accept & pay, request payment, release, reviews (the money core)

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: §5, S14, S15, S16, S17, S23, S24 (earnings part), S33, §16.1 (accept/request_payment/release), §16.3, §16.5 Review, §18, §19.5 (follow it LINE BY LINE), §6.3 reviews, §22 Assignment and money + Reviews endpoints.

GOAL: the full happy path with real ledger entries: accept → Protected Payment held → request payment → release → payout queued → double-blind reviews. This is the most important phase. Correctness beats speed here.

API
- POST /tasks/:id/accept { offerId, useCredits? } with an Idempotency-Key header: implement §19.5 exactly (idempotency check → BEGIN → lock task + offer FOR UPDATE → assertions → connectionFee + serviceRate → apply credits first (ledger: customer:credit → task:held) → MockWallet charge for the remainder → ledger accept entry → transitionTask(accept_offer) writing tasker_id, price_current, connection_fee, tasker_fee_rate, fee_rule_version, assigned_at → offer ACCEPTED, others NOT_SELECTED → create/find the conversation → upsert contacts → outbox task.assigned → COMMIT → store the response). Payment failure → 402 and nothing changes. The hold row goes PENDING → HELD.
- POST /tasks/:id/request-payment (assigned tasker; optional completion photos as task_attachments kind=completion_proof) → COMPLETED; outbox; record payment_requested_at.
- POST /tasks/:id/release { bonus? } (owner, only from COMPLETED, idempotent): bonus charged through MockWallet and added; ledger release entry (held → tasker:payable minus service fee at the locked rate → revenue:service; fee_deferred → revenue:connection); insert earnings_events; hold → RELEASED; transitionTask(release) → CLOSED; enqueue the review window; update user_stats; outbox payment.released.
- Payout: a payout service that turns positive tasker:payable balances into payouts rows + a ledger payout entry. Expose POST /admin/payouts/run for the demo (the BullMQ daily job comes in Phase 8). A tasker without an approved ID verification gets their payout held (status HELD_ID).
- GET /tasks/:id/receipt (fee breakdown), GET /me/payments (S17), GET /me/earnings (held / awaiting release / available / paid out), GET /me/payouts, GET /me/credits.
- POST /tasks/:id/reviews: participants only, after CLOSED or cancelled-after-assignment, within 14 days of release; stars 1–5 required; body optional (no body → the star counts toward the average but there's no public text); customer photos. HIDDEN until the other side reviews, then both are PUBLISHED together (the 14-day auto-publish job comes in Phase 8). Update rating_sum/count on publish.

WEB
- S14 /tasks/[id]/accept/[offerId]: summary, a breakdown (offer + connection fee = total, with the credits toggle), payment method = "Dastras Wallet (demo)" with the balance shown, and Confirm & pay with an Idempotency-Key generated per page load. Buttons are disabled while submitting. On success → S15 with a "You assigned {name}" toast. Wording: "Your payment is protected and held by a licensed payment partner until you release it."
- S15 (owner, assigned/completed): assigned tasker card, Message button (Phase 6 opens chat), exact address, a tracker (Assigned → Payment held → Payment requested → Released), Release payment shown only when COMPLETED, and placeholders for Increase price / Reschedule / Cancel / Report a problem (wired in Phases 7–8).
- S23 (tasker, assigned): exact address + an "Open in Google Maps" link, Request payment with an optional photo upload + confirm dialog, then "Waiting for release" with a Remind button (rate limit 1 per 24 h).
- S16 release modal: the release checklist from S16, optional bonus, "Release Rs X" with an "This can't be undone" confirm, then → S33.
- S33 review modal: stars, text, photos (customer only), and the double-blind explanation.
- S17 /payments and the S24 /tasker/dashboard earnings card + payout list.

TESTS (critical):
- Concurrency: fire 10 parallel accepts on the same task (different offers) → exactly 1 succeeds, 1 charge, 1 ledger entry.
- Same Idempotency-Key twice → identical response, 1 charge.
- Insufficient wallet → 402, task still OPEN, no ledger lines.
- Release before request-payment → 409. Second release → idempotent.
- Canonical numbers end to end through HTTP: Rs 2,500 → 2,649 charged → 2,250 tasker:payable → 399 revenue → trial balance 0 → payout → tasker:payable 0.
- Double-blind: the first review stays hidden; the second publishes both.
- Playwright: two browser contexts (customer + tasker) run the whole happy path.

Plan first; list the exact ledger lines for each action in your plan. When done: green, PROGRESS.md updated, commit "feat(phase-5): protected payment, release, reviews".
```

---

## PHASE 6: Real-time messages and notifications

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: S27, S28, §19.10, §21 (notifications matrix), §22 Messages + notifications endpoints, Realtime row of §22.

GOAL: private real-time chat between assigned pairs, and every event in §21 delivered in-app (plus email/SMS adapters that log to the console in dev).

1. OUTBOX WORKER: a process (apps/api/src/worker.ts, started by pnpm dev) that polls outbox with SELECT … FOR UPDATE SKIP LOCKED, maps each event to recipients and templates using a single table that mirrors §21, checks notification_prefs, applies a Redis token bucket (max 1 SMS/user/10 min except OTP and payment), uses a dedupe key {type}:{user}:{object}, inserts notifications rows, and emits Socket.IO events. It retries with backoff and marks processed_at. Retrofit all outbox events from Phases 3–5 into the map (task.posted, question.*, offer.*, task.assigned, task.assigned_to_other, payment.requested, payment.released, review.*).

2. SOCKET.IO on the API server with the Redis adapter. Auth by access token on connect. Rooms: user:{id}, task:{id}, conversation:{id}. Server-side join checks (only participants). Events: message:new, message:read, notification:new, task:updated, offer:updated.

3. MESSAGING API: GET /conversations (one thread per user pair, task tag, last message, unread count), GET /conversations/:id/messages?cursor= (keyset), POST /conversations/:id/messages (text + attachments; masking applies only if the pair has no ASSIGNED/COMPLETED/CLOSED task together; rate limit), POST /conversations/:id/read. Messaging is allowed only between users who have/had an assigned task together (§S27). System messages are posted automatically on assign, payment request, release and so on.

4. NOTIFICATIONS API: GET /notifications (grouped by day on the client), POST /notifications/read ({ids} or all), and an unread count.

5. WEB
- S27 /messages: inbox list + thread view (split pane on desktop, stacked on mobile), real-time bubbles, optimistic send, read receipts, image attachments, a task tag chip linking to the task, a system message style, and a Report message menu (S34 can just create a reports row now).
- The Message buttons on S15/S23 open the right thread.
- S28: a header bell with an unread badge, a real-time dropdown, and a /notifications page; clicking deep-links and marks read.
- Live updates: the S12 offers list and S15/S23 status refresh on socket events without a reload.

TESTS: worker idempotency (processing the same outbox row twice → one notification); a non-participant can't join a conversation room or read messages; masking on/off depending on assignment; Playwright: two contexts chat in real time and the customer sees the "New offer" notification appear live.

Plan first. When done: green, PROGRESS.md updated, commit "feat(phase-6): realtime messaging and notifications".
```

---

## PHASE 7: Admin core + disputes

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: §14 (admin console), §9.3, S26 (verification apply), S32, §6.2 disputes, §16.1 (open_dispute/decide/lapse), §16.3 FROZEN, §16.5 Dispute + Verification, §18 dispute split, §7 KPIs, §22 Admin + Trust + disputes endpoints.

GOAL: staff can run the marketplace: see KPIs, clear moderation and verification queues, decide disputes (the ledger pays out the split), and inspect money. Users can apply for an ID badge and open a dispute.

1. ADMIN BASE: /admin routes in the web app (separate layout, sidebar), requireRole on the API, and an audit_log write wrapper used by every admin mutation (before/after/reason; reason is required).

2. A01 Overview: tiles for posted today, assigned today, GMV (7d/30d), monetisation rate, fill rate, offers per task, median time to first offer, cancellation rate, dispute rate, money held now (sum of task:*:held), open disputes, flagged items, pending verifications. Each tile links to its queue. Use the §7 formulas in SQL.

3. A04 Moderation queue: moderation_flags + reports with the excerpt (masked + original for staff), target link, and Approve / Remove / Remove + warn / Escalate. Warn writes account_actions (WARNED).

4. VERIFICATION: POST /verifications (type id: CNIC front, back + selfie → private storage; type police: character certificate; type skill: NAVTTC certificate), GET /me/verifications, and the S26 page on the web. A05 queue: images served only through a signed admin-only route, CNIC number masked except the last 4, Approve (sets id_verified, badge visible on profiles, unblocks held payouts) / Reject with reason / Request re-upload. Police badge expires_at = +12 months.

5. DISPUTES (S32): eligibility check (task ASSIGNED or COMPLETED; ticks for "work started" and "tried to resolve for 48 h"), the opener's form (what was agreed, what went wrong, evidence uploads → private storage, proposed split in Rs to tasker / Rs back), transitionTask(open_dispute) → DISPUTED and hold → FROZEN (release blocked), the other side gets the same form with forms_due_at = +72 h, a case page (Waiting for forms → Under review → Decided), and a decision banner. A07 admin: both forms, evidence, the chat transcript (read-only), the task timeline, proposed splits, an SLA countdown (14 days from review start), Request more info, Decide (Rs to tasker + Rs refunded must equal the held amount; service fee only on the tasker part; connection fee per §18 example) → ledger dispute-split entry → task CLOSED if any payout to the tasker, else CANCELLED → both notified. "End for misconduct" gives the full hold to the other party. A lapse function (no forms by the deadline → previous status, hold unfrozen) is callable now; the job comes in Phase 8.

6. A08 Payments: a ledger explorer (entries with lines, filter by task/user/account), a trial balance check with a big green "Balanced: Rs 0.00" or red alert, held balances, payouts due/sent/failed/held with Run payouts, Retry and Hold, and refunds/credits with two-person approval above Rs 20,000 (the first admin requests, a second admin approves).

7. A11 Audit log: filterable list + CSV export. A02 Users (basic): search by name/phone/CNIC-last-4, profile with tasks/offers/flags/ledger balance, Warn / Limit / Suspend / Reactivate with reason.

TESTS: non-admin → 403 on every /admin route; every admin mutation writes audit_log; dispute split ledger sums to zero for the §18 example (Rs 2,000 / Rs 1,000) and for full refund / full payout; release is blocked while DISPUTED; two-person approval enforced; verification approval releases a HELD_ID payout. Playwright: admin logs in, approves a CNIC, decides a dispute, sees a balanced trial balance.

Plan first. When done: green, PROGRESS.md updated, commit "feat(phase-7): admin console and disputes".
At this point the §25 "must work live" list should be complete. Check it item by item and report any gaps.
```

---

## PHASE 8: Price increase, reschedule, cancellation + background jobs

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: §5 (price changes), §6.1 cancellations, S29, S30, S31, A06, §16.4 (reason → responsible table), §16.5, §18 cancel + price-increase entries, §20 (all timers and jobs).

GOAL: the remaining post-assignment flows with correct money, plus every timer in §20 running on BullMQ.

1. PRICE INCREASE (S29): POST /tasks/:id/price-increases { amountAdd (whole Rs), reason } with an Idempotency-Key. Customer-initiated → charged now (MockWallet), added to the hold and price_current, status APPROVED immediately. Tasker-initiated → PENDING; the customer can Approve (pays) or Decline (with reason); the tasker can Withdraw. Rules: max 3 per task; after COMPLETED only the customer can increase; nothing after CLOSED; connection fee unchanged; service fee on the increase uses the LOCKED tasker_fee_rate. Ledger price-increase entry.

2. RESCHEDULE (S30): request a new date/time_of_day/note → the other side Accepts (due_date updated; expiry job re-keyed) or Declines; the requester can withdraw.

3. CANCELLATION (S31 + A06): a "Before you cancel" panel (suggest reschedule or price change; explain fee + completion impact), a reason list mapped to responsibility exactly as in the §16.4 table, details, Send request. The other side Accepts (→ transitionTask CANCELLED + the matching ledger entry: customer-responsible → refund price as credit, connection fee → revenue:cancellation; tasker-responsible → full refund incl. fee as credit + tasker:payable debited by the fee; unsafe_or_illegal → full refund, no fee, flagged for admin check) or Rejects (→ ESCALATED to the A06 queue, where an admin sets responsibility or waives the fee, with audit). The requester can withdraw until it's answered. Update completion stats (only cancellations the person caused count). OPEN tasks keep the free cancel from Phase 3. Credits: POST /me/credits/withdraw creates a refund request (destination original, status PENDING → processed by an admin in A08).

4. JOBS (BullMQ, deterministic job ids, handlers re-check state, plus a nightly sweeper that finds anything missed): task.expire, offer.expiry_reminder, offer.expire, release.reminder (+24 h, +48 h), release.escalate (+96 h → creates a support ticket for A10), cancellation.auto_accept (+48 h), dispute.forms_due (+72 h → lapse or move to review), dispute.sla (+14 days → alert admins), review.publish (+14 days after release), rebook.auto_decline (+24 h), payout.batch (daily 10:00 PKT), badge.expire, ledger.reconcile (nightly trial balance; alerts if it isn't 0). Schedule/replace/cancel jobs from the outbox worker when the relevant events happen. Add a dev-only POST /admin/dev/time-travel { jobId } (disabled in production) to fire a job immediately for the demo.

5. WEB: wire the Increase price / Reschedule / Cancel buttons on S15 and S23, request banners with Review request → Approve/Decline, the A06 queue page, and a minimal A10 support tickets list.

TESTS: price increase limits (4th → 422; tasker after COMPLETED → 403; after CLOSED → 409); locked rate applied to the increase; every cancellation reason produces the right ledger entry and sums to zero; auto-accept fires and is a no-op if already answered; a rescheduled task replaces its expiry job; job handlers are idempotent; the reconcile job reports 0.

Plan first. When done: green, PROGRESS.md updated, commit "feat(phase-8): changes, cancellations, timers".
```

---

## PHASE 9: Polish: Urdu/RTL, alerts, tiers, invites, rebooking

```
Read CLAUDE.md and docs/PROGRESS.md. Blueprint: §23 PK changes, S24 tier card, S09 task alerts, S19 alert button + map, §19.6, S05 Request a quote + S12 Invite Taskers, S27 private offers + rebooking requests, §4.1 repeat fee, §15.

GOAL: the features that make the demo feel complete and local. Do them in this order and commit after each one, so we can stop at any point:

1. URDU + RTL: next-intl with en and ur message files for every user-facing string (natural Urdu, not word-for-word), a language toggle in the header and S09, dir="rtl" with Tailwind logical properties (ms/me/ps/pe) so layouts mirror correctly, an Urdu-friendly font (Noto Nastaliq Urdu for headings, Noto Naskh Arabic for body), numbers kept Western for prices, and category names from name_ur.
2. TIER CARD on S24: current tier, fee %, earnings in the last 30 days, a progress bar to the next tier, completion rating over the last 20, and stats (offers sent, win rate, response rate).
3. TASK ALERTS (§19.6, in-app + console email): CRUD /me/task-alerts (keywords, centre + radius, mode), a Redis inverted index alert:kw:{word} + alert:cat:{id} rebuilt on change, matching on task.posted with haversine + mode + owner exclusion + 20/day rate limit + dedupe; a "Set up task alert for this search" button on S19; S09 alerts tab.
4. INVITES / REQUEST A QUOTE: /post?invite=userId attaches task_invites; on post the invited tasker gets a notification; the task is still public. The S12 "Invite Taskers" panel uses GET /tasks/:id/recommended-taskers (category skill + distance + rating).
5. REBOOKING: contacts list on S24 ("Past customers"); in S27 a tasker can "Send an offer" (private offer card: title, description, price, date) → the customer accepts → a private task is created and goes straight through the accept transaction with is_rebooking=true (rebook connection fee + 3% repeat service rate); the customer can "Request a rebook" → the tasker makes an offer or declines (24 h auto-decline job already exists).
6. MAP: geohash-prefix clustering for S19 map pins at different zoom levels.
7. UI QUALITY PASS: loading skeletons, empty states, error toasts, mobile spacing at 360 px wide, focus states, aria labels, and favicon/OG tags on public task and profile pages (SSR, for SEO).

TESTS for 3 and 5 (alert matching cases; rebooking fees = 3% + flat fee; the ledger sums to zero). Playwright: switch to Urdu and check that the layout mirrors and the home page has no untranslated keys.

Plan first. Commit after each numbered item. Update PROGRESS.md at the end.
```

---

## PHASE 10: Demo hardening and independent review

```
Read CLAUDE.md, docs/PROGRESS.md and §25 of docs/BLUEPRINT.md (especially the 90-second demo script).

GOAL: the demo can't fail in front of judges.

1. DEMO SEED: pnpm db:seed:demo resets to a clean, believable state: the Ayesha customer, 3 taskers with photos, ratings and reviews (one verified), ~40 open tasks around Islamabad, some history (closed tasks, reviews, earnings, so tiers and KPIs aren't empty), and wallet balances. Add a /demo page (dev and demo env only) with one-click "log in as Customer / Tasker A / Tasker B / Admin" buttons.

2. PLAYWRIGHT DEMO SCRIPT (e2e/demo.spec.ts) that runs §25 exactly with three browser contexts:
   customer posts "Fix leaking kitchen tap", budget Rs 2,500 → Tasker A offers Rs 2,500, Tasker B offers with "call me 0300 1234567" in the message and sees it turn into [hidden] → the customer sees Top Offer and accepts Tasker A, paying Rs 2,649 → status Assigned, the Protected Payment shown → chat both ways → Tasker A requests payment → the customer releases → both review → admin ledger shows Rs 2,250 to the tasker, Rs 399 to Dastras, and the trial balance is Rs 0.00.
   Assert every number. Run it 3 times in a row on a fresh seed. It must pass every time.

3. INDEPENDENT REVIEW: use a subagent that has NOT seen the implementation to review the code against CLAUDE.md's non-negotiable rules and the blueprint's §16, §18 and §19.5. Ask it for a list of concrete violations with file:line (status written outside a transition function, float money, a non-idempotent money endpoint, missing audit_log, the word "escrow", address leaks, unmasked contact paths). Then fix every confirmed finding and add a regression test for each one.

4. RESILIENCE: an error boundary on every page; the API never returns a stack trace; slow-network states; a double-click on every money button can't double-submit; restarting the API mid-demo loses nothing (the outbox recovers); the seed is idempotent.

5. DOCS: README.md with a one-command setup, demo logins, the demo script as numbered steps for the presenter, architecture diagram (mermaid), and what's real vs mocked (MockWallet, console SMS, manual CNIC review).

Finish with a report: what's fully working, what's simplified, and known risks for the live demo.
```

---

## Utility prompts

**Resume (after /clear mid-phase)**
```
Read CLAUDE.md and docs/PROGRESS.md. We're in the middle of Phase N. Run git log --oneline -15 and git status, then pnpm typecheck && pnpm test, to see where things really stand. Tell me what's done, what's left in this phase, and your plan for the rest. Wait for my OK.
```

**Fix a bug**
```
Bug: <what I did> → <what happened> → <what should happen per BLUEPRINT §X / screen SXX>.
First reproduce it with a failing test. Then find the root cause (don't patch symptoms), fix it, show the test passing, run the full suite, and commit "fix(SXX): …".
```

**Spec check on a screen**
```
Open BLUEPRINT.md section for screen SXX. Compare every row of its element table (element, click/input, what happens next) against what we built. Give me a table: row → built correctly / partly / missing. Then fix the gaps.
```

**When Claude drifts or over-builds**
```
Stop. Re-read CLAUDE.md "Non-negotiable rules" and the scope of the current phase. Undo anything outside scope, then continue only with what this phase asks for.
```
