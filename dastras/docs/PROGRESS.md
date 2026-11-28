# Dastras build progress

Read this at the start of every session. Plan: `docs/IMPLEMENTATION_PLAN.md`. Rules: `CLAUDE.md`.

## Phase status

| Phase | Scope | Status |
|---|---|---|
| 0 | Monorepo, infra, scaffolding, audit | **Done**: live `/health` → db ok, redis ok (in-memory KV) |
| 1 | Schema, state machines, ledger, fees | **Done**: verified against Neon (migrate, seed ×2, every §16 transition, ledger property test, canonical Rs 2,500 → 2,649 → 2,250 → 399) |
| 2 | Auth (OTP), onboarding, profiles, shell | **Done**: HTTP tests + Playwright sign-up (mobile + desktop) green against Neon |
| 3 | Post, browse, task page, Q&A, masking | **Done**: 40 masking tests, 16 HTTP tests (feed sorts/keyset over 60 tasks, radius, filters, redaction, lowball, questions) and Playwright post flow with login in the middle, all green against Neon |
| 4 | Offers, ranking, Top Offer | **Done**: 16 tests (ranking, lowball edges, preview tiers, revisions, extend, masking, Top Offer rule) + Playwright two-user offer flow, green against Neon |
| 5 | Accept & pay, release, reviews | **Done**: 10 HTTP tests (canonical 2,500 → 2,649 → 2,250 / 399, replayed key = 1 charge, 402 changes nothing, 10 parallel accepts → 1 winner, payout held for ID, double-blind reviews, credits) + Playwright two-browser happy path, green against Neon |
| 6 | Realtime messages + notifications | **Done**: 6 tests (dispatcher once-only, prefs, poison-row backoff, participant-only rooms/messages, masking until assigned, read receipts) + Playwright live notification and two-browser chat, green against Neon |
| 7 | Admin core + disputes | **Done**: 8 tests (403 on every admin route, audit on every mutation, §18 split 2,000/1,000 + full refund + misconduct balance, release blocked while disputed, two-person credits, verification releases HELD_ID payout, moderation remove+warn, LIMITED blocks offers) + Playwright admin flow (S26 apply → S32 dispute → A05 approve → A07 decide → A08 Balanced: Rs 0.00), green against Neon |
| 8 | Price increase, reschedule, cancel, jobs | **Done**: 11 HTTP tests (customer increase charged + held + locked rate at release, key replay, tasker request/decline/approve, limit 3 → 422, tasker after request-payment → 403, after release → 409; reschedule accept/decline/past date; every cancellation responsibility → right ledger entry, trial balance 0; reject → A06 escalation → audited admin resolve with fee waived; withdraw rules; auto-accept at 48 h is a no-op once answered; task/offer expiry; reconcile) |
| 9 | Polish: Urdu/RTL, alerts, tiers, invites, rebooking | **Done (Urdu partial)**: S24 tier card; task alerts (§19.6) with S09 tab + S19 “Alert me”; S12 Invite Taskers (recommended + invites); rebooking (past customers, Book again, private offers in chat, 24 h auto-decline; Rs 49 + 3% at accept/release); geohash map clustering with price pins; error boundary, not-found, SSR metadata/OG for task + profile pages; اردو/EN toggle with RTL (header + home). Tests: alert matching (keyword, category, mode, radius, owner), invites, rebooking fees + ledger 0, auto-decline, geohash |
| 10 | Demo hardening + review | **Done** (see below): demo:reset (seed + clean + real history), /demo one-click logins, e2e/demo.spec.ts (§25 with 4 browsers, every number asserted), independent review → fixes + regression tests, live S09 tabs (payment, payout, verification, close account) |

## Phase 0 audit (teammate UI, §15)

The teammate supplied 5 static screens (PDF) and the logo; no backend code. Their visual style
(navy `#1b365d` + orange `#c0531a` on cream `#fff6ec`, Plus Jakarta Sans, Nastaliq Urdu accents,
rounded cards) is now the app's Tailwind theme (`apps/web/src/app/globals.css`).

| Teammate screen | Becomes | Kept | Changed (per §15 / §23) |
|---|---|---|---|
| Home | S01 | Bilingual hero, category tiles with Urdu names, navy "how it works" band, logo panel | Hero starts **Post a task** (`/post?title=`), not "find a pro". "Pay into …" step → **Pay protected**. 4 steps: Post → Choose → Pay protected → Release. "Offline ready" / "Works offline" chips removed: offline sync isn't in the blueprint, and the UI must stay honest. |
| Services listing (provider cards, Book now) | S05 + Find Taskers | Card style for Tasker mini-profiles (S12/S13) | "Book now" → **Request a quote** (Phase 9). No fixed "Rs/visit" prices. |
| My Booking (tracker, Confirm work done, Raise a dispute) | S15 + S16 | Tracker bar + navy money panel layout | Tracker steps → Assigned · Payment held · Payment requested · Released. "Confirm work done" → **Release payment**, enabled only after the Tasker requests payment. Banned word → "Protected Payment". Add Message, Increase price, Reschedule, Cancel. |
| Provider dashboard (Accept/Decline requests, earnings) | S24 + S22 + S19 | KPI tiles, sidebar layout, verification banner | Taskers don't accept bookings: "New job requests" → "Tasks near you" + rebooking requests. Add tier card. "In … pending" tile → "Held (Protected Payment)". |
| Admin panel (verifications, disputes, money held) | A01 + A05 + A07 | Tiles + verification table with masked CNIC | Add A04 moderation, A08 ledger, A11 audit. "Money in …" → "Money held now". |

## Decisions

1. **Scaffold fresh.** No teammate backend code exists; their UI is used as the visual reference.
2. **Infra: hosted Neon Postgres + Upstash Redis** (owner's choice; Docker isn't installed). `docker-compose.yml` is still provided for teammates.
3. **Money in TypeScript = integer paisa as `number`**, asserted with `Number.isSafeInteger` everywhere (`packages/shared/src/money.ts`); the pg int8 parser refuses unsafe values. Percentages are integer **basis points** (1000 = 10%), and `percentOf()` uses BigInt internally and rounds half-up to the paisa. No float arithmetic on money.
4. **Next.js 16 Cache Components disabled** (`cacheComponents: false`). Pages mostly fetch client-side from the Express API; the older caching model is lower risk for the deadline.
5. pnpm installed globally in the user npm prefix (`npm i -g pnpm@9`), because `corepack enable` needs admin rights on this machine.
6. Generic `entity_events` table for non-task transitions; `task_events` for tasks.
7. Reviews after a cancellation-after-assignment: the 14-day window runs from the cancellation.
8. No service fee on a release bonus (blueprint silent).
9. Offer message is required (S21).
10. Price increases: limited by count (3), not by a rupee cap.
11. The banned payment word is caught by an ESLint rule (`eslint.config.mjs`) and an e2e assertion; the guards spell it with a character class so they don't contain it.
12. **§16.3 hold** lives in its own `payment_holds` table (one row per task); the ledger stays the money truth.
13. **Payments and payouts** also go through state machines (`PaymentMachine`, `PayoutMachine`), so the single-status-writer rule covers them too. `test/status-writes.test.ts` scans `src/` for writes to any machine table outside `core/state`.
14. Transition errors: unknown (from, event) → `ILLEGAL_TRANSITION` 409; right event but wrong person/role → `FORBIDDEN` 403.
15. **Repeat rate / rebook fee** apply when the task has `is_rebooking = true` (created by the rebooking flow), not to any repeat pairing through a public post.
16. A Tasker with no finished assignments gets completion rating 1.0 for tier purposes (newcomers aren't blocked); ranking (Phase 4) uses the 0.9 prior instead.
17. **Dispute split**: connection fee → `revenue:connection` when the Tasker gets anything; on a full refund it is refunded as credit too.
18. **MockWallet** runs inside the caller's DB transaction, so a failed accept rolls the charge back. Its balance is `SUM(mock_wallet_txns)`; no balance column. Seed users get Rs 100,000.
19. Price-increase service fee is taken at release (release charges the locked rate on the whole held amount), which equals "fee on the increase at the locked rate".
20. Ledger sum-to-zero is enforced twice: in `ledger.post()` and by a deferred DB constraint trigger at COMMIT. UPDATE/DELETE on ledger tables are blocked by triggers.
21. Tasks store masked public text in `title/details` and originals in `*_original` (same for offers, questions, messages).
22. **OTP state** goes through a small `KV` interface (`RedisKV` in prod, `MemoryKV` in tests), so the rate-limit/lockout/test-mode rules are unit-tested without Redis.
23. `/auth/otp/send` returns `isNewUser` so S07 shows the terms box only on first sign-up; `/auth/otp/verify` refuses a new number without `acceptTerms`.
24. Refresh cookie `dastras_rt`: httpOnly, SameSite=Lax, path `/api/v1/auth`, 30 days, rotated on every refresh; reuse of a rotated token revokes the whole family.
25. `requireAuth` re-reads status and roles from the DB on every request, so limit/suspend takes effect at once. SUSPENDED = read-only; LIMITED/SUSPENDED blocked from posting/offering via `requireCanTransact`.
26. Public display name is "First L."; completion rate is null until 5 finished assignments; reviews list only published reviews with text.
27. Settings tabs not built yet (payments, payouts, alerts, verification, close account) are shown disabled with "Coming soon".
28. **Database: Neon (PostgreSQL 18.7, PostGIS 3.6, pg_trgm 1.6)**, project `dastras`, AWS us-east-2. App DB `neondb`, test DB `dastras_test` (wiped by tests). Direct (non-pooler) host, `sslmode=verify-full`. Credentials live only in `apps/api/.env` (git-ignored). **Rotate the password after the hackathon** (it was shared in chat).
29. **Redis is optional in development**: empty `REDIS_URL` → in-memory KV (single process). Production refuses to start without it. Upstash can be added later with no code change.
30. Neon is ~280 ms per round-trip from Pakistan, so the seed uses batched upserts (~7 s instead of ~90 sequential queries).
31. **Refresh race vs theft**: a token rotated < 10 s ago returns 409 `REFRESH_RACE` and keeps the cookie (two tabs / React dev double effects). Older reuse still revokes the whole family. The web client shares one in-flight `/auth/refresh`.
32. Bugs found by running against the real DB, now fixed with regression tests: (a) refresh-token family revocation was rolled back with the transaction that detected the reuse; (b) `owed()` returned `-0` for empty accounts; (c) header account button had no accessible name on mobile.
33. **Masking (§19.8)** works on spans of the original text (only hits are replaced). Number words (English + Roman Urdu) only count inside a run of number tokens with ≥ 7 digits, so “do kamre”, “no problem”, prices and dates are never masked. Urdu/Eastern-Arabic digits are mapped 1:1 so positions stay aligned.
34. Feed text search = `search_tsv @@ websearch_to_tsquery('simple')` OR `word_similarity(q, title) > 0.45` (typo / Roman Urdu tolerant). Keyset cursors are base64 JSON {sort value, id} for each of the 4 sorts.
35. Cards and non-participant task views get coordinates rounded to 2 decimals (≈1 km); the exact pin and address only go to the owner and the assigned Tasker.
36. S10 address entry = city + sector picker (centres the map) + free-text address + tap/drag pin on OpenStreetMap. No geocoding service, so no address text leaves our servers. Logged-out drafts (incl. compressed photos as data URLs) live in sessionStorage until login; the wizard is client-only to avoid a hydration mismatch.
37. DRAFT tasks can be edited freely without a transition; edits while OPEN go through transitionTask(edit) and write `task.edited` to the outbox. Drafts and private tasks 404 for everyone except the owner (and the assigned Tasker for private ones).
38. Categories carry `keywords`; the S10 category suggestion runs in the browser (`suggestCategory` in shared).
39. pg DATE columns are returned as `YYYY-MM-DD` strings (parsing to JS Date shifted the day in PKT).
40. Demo seed adds 3 customers (Hamza, Sana, Fatima) and 42 OPEN tasks with fixed ids (idempotent). The bulk insert lives in `core/state/seed-tasks.ts` because it writes status. Tests seed without demo tasks.
41. **Ranking (§19.3)**: price fit is a log-normal curve around the budget (geometric mean with the category median once ≥ 20 accepted offers exist), σ = 0.35. All features come from one SQL query per task; rank_score + is_top are written in one UPDATE (rank columns only). Top Offer only with ≥ 2 live offers.
42. **Lazy offer expiry**: reading a task’s offers moves overdue PENDING offers to EXPIRED through the state machine and re-ranks, so Top Offer never points at an expired offer. Phase 8’s job does the same proactively.
43. Extending a still-pending offer is an `update` (new expiry); extending an EXPIRED one is the §16.2 `extend` transition.
44. offers_count counts non-withdrawn offers (+1 on submit, −1 on withdraw).
45. Lowball = amount < 50% of budget AND < p10 of accepted offers (same category + city, 90 days, ≥ 20 samples), else category.budget_min.
46. Offer impressions are logged when the owner views offers, at most once per task per viewer per 10 min (KV throttle).
47. **Viewer-dependent queries wait for auth**: task/offers/questions queries are disabled until the silent refresh resolves and are keyed by viewer id. Before this, an owner opening their task directly could get the visitor view (found by the offers e2e).
48. Public replies under an offer reuse `task_questions` with `offer_id` (owner ↔ that Tasker only), masked like questions.
49. **Idempotency layer** (`core/idempotency.ts`): reserves (user, key) before running, stores only 2xx responses, replays them with `Idempotent-Replay: true`; a different body with the same key → 422; still running → 409; on failure the reservation is deleted so the same key can be retried (e.g. after topping up the wallet).
50. **Accept**: a failed charge rolls back the whole transaction (payment row, PENDING hold, everything), so §16.3 PENDING→FAILED is never persisted; the client gets 402 and nothing changed. The MockWallet charge key is `accept:{taskId}`, so even a bypass of the HTTP key can’t double-charge.
51. Release takes the service fee at the LOCKED rate on everything held (price + increases); the bonus is charged separately and passed through with no fee. The released task price (gross) is the earnings_events amount used for tiers.
52. Payouts: `POST /admin/payouts/run` (finance/admin, audited) pays positive `tasker:*:payable` balances. A Tasker without `id_verified` gets a HELD_ID payout (no ledger entry until sent); Phase 7’s verification approval releases it.
53. Demo mode (`OTP_TEST_MODE`) funds every new account’s MockWallet with Rs 100,000 at sign-up, like the seed users, so judges can pay.
54. Reviews: allowed for 14 days after release (or after cancellation-after-assignment). Publishing both adds stars to rating_sum/count; a star without text counts toward the average but isn’t listed.
55. S14/S16 generate one Idempotency-Key per page/dialog open; buttons stay disabled while pending and after success.
56. **Outbox dispatcher runs inside the API process** (it needs the Socket.IO server, and there is no Redis yet). It claims rows with `FOR UPDATE SKIP LOCKED`, uses a SAVEPOINT per row (one bad row backs off alone), checks notification_prefs, applies the SMS token bucket (1 per user per 10 min, payments exempt), inserts notifications with the §19.10 dedupe key, and emits socket events only after COMMIT. Exponential backoff, max 8 attempts. With `REDIS_URL` set the Socket.IO Redis adapter turns on and the dispatcher could move to `worker.ts`.
57. §21 matrix lives as data in `notifications/templates.ts` (event → recipients, channels, text, deep link). Email/SMS are console adapters in dev. Message notifications are batched: one per conversation per 2-minute window via the dedupe key.
58. Socket rooms: `user:{id}` joined on connect; `conversation:{id}` only for the two participants; `task:{id}` for anyone who may view the task (it only carries “refetch” signals, never data). The web client turns events into React Query invalidations.
59. Messages are masked only while the pair has no ASSIGNED/COMPLETED/CLOSED/DISPUTED task together; after assignment contact details flow (S15 says they’re visible to both). Send limit 20/min per user.
60. **Private documents** (CNIC, selfie, certificates, dispute evidence) are stored outside the public uploads folder, keyed `{ownerId}/{key}` so nobody can attach someone else’s file, and served only through 10-minute HMAC-signed links (`/api/v1/private-files?key&exp&sig`). Only the last 4 CNIC digits are stored; staff see `•••••-••••567-1`.
61. **Disputes**: opening needs both eligibility ticks (work started, tried 48 h). Opening freezes the hold and blocks release. The other side’s form moves the case to UNDER_REVIEW (14-day SLA). At the forms deadline, a case with the opener’s form goes to review; lapse (task back to its previous status, hold unfrozen) is for cases with no forms or an admin decision. Decision = one §18 dispute-split entry; service fee only on the Tasker part at the locked rate; connection fee earned if the Tasker gets anything, refunded on a full refund. A full refund does NOT set cancel_responsible (the cause may not be the Tasker).
62. Misconduct (§6.2 “bad behaviour”) gives the whole hold to the other party and ends the dispute as ENDED_FOR_MISCONDUCT.
63. Verification approval: `id` → tasker_profiles.id_verified (badge on S05/S12) and HELD_ID payouts → SCHEDULED; the next payout run sends SCHEDULED payouts first. `police` → police_verified, expires in 12 months. “Request re-upload” = reject with a fixed reason.
64. Goodwill credits (A08): ledger `revenue:cancellation +X | customer:credit −X`. Above Rs 20,000 a second, different admin must approve (TWO_PERSON 403 otherwise).
65. Admin UI asks for a reason with a prompt on every mutation; the API rejects mutations without one (audit_log reason is NOT NULL).
66. Moderation “remove” hides questions; other content stays masked (it was never shown with contact details). “Remove + warn” also moves the author ACTIVE → WARNED and writes account_actions.

67. **§20 timers without Redis**: a once-a-minute sweeper (`apps/api/src/modules/jobs`) reads due rows straight from their timestamps (expires_at, payment_requested_at, created_at + 48 h …) instead of BullMQ delayed jobs. Rescheduling can’t leave a stale job, a restart loses nothing, and every handler re-checks state in its own transaction. Daily jobs (payout.batch 10:00 PKT, ledger.reconcile) run once per day via a KV key. `POST /admin/dev/time-travel {job, id}` fires one job now (not in production, audited).
68. Price increases: PENDING + APPROVED count toward the limit of 3; one pending Tasker request at a time; Customer increases are charged from the wallet only (no credits) and update price_current, price_increase_count and the hold amount.
69. Cancellation reason `other` makes the requester responsible; `mutual_agreement` defaults to the Customer (§16.4). Requests are only possible while ASSIGNED (after Request payment → release or dispute). Rejection escalates at once to A06, where staff cancel (choose responsible, optionally waive) or keep the task going; both are audited. A waived fee moves the money as “nobody responsible” but keeps the responsible party for completion stats.
70. Reschedule accepted → due_date + time_of_day updated and date_type = on. Only while ASSIGNED.
71. `pnpm db:demo-clean` cancels OPEN tasks that aren’t seeded demo tasks (e2e leftovers) through the normal owner-cancel transition, then re-runs the seed. Nothing is deleted.
72. Language: a light client-side en/ur dictionary (lib/i18n.tsx) instead of next-intl for now; it covers the header and home page. Prices keep Western digits.

73. **Task alerts without Redis (§19.6)**: the inverted index is two GIN indexes on task_alerts (keywords, category_ids); matching is one SQL query (keyword overlap OR category, mode, ST_DWithin radius, owner excluded, < 20 task.alert notifications in 24 h) run by the outbox dispatcher when it delivers task.posted. Keywords and task words go through the same tokenizer + light stemmer (shared `alertWords`). Dedupe key alert:{user}:{task}.
74. **Invites**: max 10 per task; only for public OPEN tasks; recommendation = skill (category or parent slug) within 50 km, ranked by distance, rating, jobs done and ID badge.
75. **Rebooking**: only between people with a finished task (contacts.completed_tasks ≥ 1). A Tasker's private offer creates a private OPEN task through a new system transition (create_private, event data records who offered) plus a PENDING offer (72 h); the Customer accepts through the normal §19.5 transaction, where is_rebooking gives the Rs 49 connection fee and the 3% repeat rate. A Customer's “Book again” creates a rebooking request (auto-declined after 24 h by the sweeper).
76. **Map clustering (§19.7)**: geohash prefix by zoom (3–6 chars, none at ≥ 15) computed in the browser over the loaded feed page; clusters zoom in on click.

77. **Demo history is real**: `db:demo-history` drives the HTTP routes in-process (post → offer → accept & pay → request payment → release → both reviews → payout run), so tiers, reviews, contacts, payouts and the ledger are genuine. Seeded users get generated initials avatars (`seed-avatars.ts`): without a photo the seeded Taskers could not make offers (found while building the history).
78. **Independent review (Phase 10.3) fixes**: admin credit / credit approval / payout run now need an Idempotency-Key (a retried credit was applied twice); refunds, moderation flags, user reports and support tickets got state machines (they had direct status writes) and are now covered by the status-writes guard; staff question removal needs a reason and is audited; the rebook repeat rate shown to Taskers comes from fee_rules; a rebooking request can only be fulfilled for its own customer; closing an account cancels its OPEN tasks and withdraws PENDING offers. Regression tests: `test/review-fixes.test.ts`. Left for after the hackathon: some audit rows are written just after (not inside) the action's transaction; the two-person threshold constant should come from fee_rules.
79. Payout destinations (Easypaisa / JazzCash / IBAN) are stored as label + last 4 + a one-way fingerprint, never the full number; demo payouts still go to the mock wallet.
80. Closing an account anonymises name/photo/bio, keeps reviews and history, revokes sessions; the phone stays (unique + format-checked) so the closed account can’t silently reopen.

81. **Smart onboarding (S07/S08 innovation)**: sign-up is a 4-step wizard: about you (name, date of birth with an 18+ gate enforced by the API, optional email, app language that switches the UI at once, languages spoken) → where (“Use my current location” snaps to the nearest sector; only the sector is stored) → what brings you here (customers pick interests; Taskers fill photo, skills, years of experience, days available, transport, bio, and opt into **Smart alerts**: one task alert per skill within 10 km of their area) → **Dastras Trust Score**. The login screen recognises the mobile network from the 03xx prefix and uses the S07 split layout. Onboarding can’t complete without a date of birth.
82. **Trust Score** (shared `trustScore`): 0–100 from signals we can check only (OTP phone, name, photo, email, CNIC badge, police badge, Tasker skills + bio, real reviews), each with its points and a link to the next step. Own view: `GET /me/trust` (onboarding end, Tasker dashboard); public number + level on profiles: `GET /users/:id/trust`.
83. Migrations 0003 and 0004 had only been applied to the test DB; `pnpm db:migrate` now applied both to the app DB (found when adding 0004). Run `pnpm db:migrate` after pulling.

84. **Voice-to-Task** (S10): the browser's speech recognition (Chrome/Edge, `ur-PK` or `en-PK`) or one typed sentence goes through `parseSpokenTask` (shared, pure rules, no AI service): category from our keywords, sector (“G 11” → G-11), day words (aaj/kal/parson, Urdu script too), time of day, budget (2000, 2k, “do hazar”, Urdu digits; sector numbers are never read as money). It only pre-fills; the user checks every field. Note: Chrome sends the audio to its own speech service; typing works everywhere.
85. **Fair Price Meter**: offer cards (Customer) and the offer sheet (Tasker) place the amount against the §19.9 band for that category + city: market p25–p75 when ≥ 20 accepted offers exist, else the category guide (labelled as such). < 0.9×low = below usual, > 1.1×high = above usual.
86. **Live job tracker + safety**: the assigned Tasker posts on the way (with ETA) → arrived → started; stored insert-only in `job_updates` (never the task status), shown live to the Customer (socket refetch + system message + notification). Customers get “Share with family” (WhatsApp text, no address) and “Safety help” (tel:15 + an URGENT support ticket, source `safety`, in A10).
87. **Admin analytics** (A01): 30 PKT days of money paid in (task + increases), Dastras revenue (ledger revenue:* lines), take rate, posted → assigned, and top categories. Single-series SVG bar charts with hover values and a screen-reader table.

## Known gaps

- `/api/v1/health` has only been tested with injected fakes. A live check needs `DATABASE_URL` + `REDIS_URL` in `apps/api/.env`.
- e2e runs post real tasks into the app DB (`neondb`); Phase 10 demo reset will clean them.
- The Playwright sign-up test (`e2e/auth.spec.ts`) skips itself until the API runs with a database.

## How to run

```
npm i -g pnpm@9                       # once (corepack needs admin on this machine)
pnpm install
cp apps/api/.env.example apps/api/.env   # fill DATABASE_URL, DATABASE_URL_TEST, REDIS_URL
pnpm db:migrate                        # and: pnpm --filter @dastras/api db:migrate -- --test
pnpm dev                               # web :3000, api :4000, worker
pnpm typecheck && pnpm lint && pnpm test
pnpm e2e                               # first time: pnpm exec playwright install chromium
```

With Docker instead: `docker compose up -d` and use the local URLs in `.env.example`.

## §25 “must work live” checklist (after Phase 7)

| Item | Status |
|---|---|
| Phone OTP login (S07) with test OTP 123456 | ✅ |
| Post a task wizard (S10) with photos and budget suggestion | ✅ |
| Browse list + filters (S19), task page with public questions (S20) | ✅ |
| Make / update / withdraw offer (S21) with “You’ll receive Rs X” | ✅ |
| Offers list with Top Offer (S12) + Tasker profile (S05/S13) | ✅ |
| Accept & pay into Protected Payment, MockWallet + ledger (S14, §19.5) | ✅ |
| Private messages in real time (S27) | ✅ |
| Request payment → Release → reviews (S23, S16, S33) | ✅ |
| Contact-detail masking (§19.8) | ✅ |
| Admin: overview, verification queue, disputes, ledger (A01, A05, A07, A08) | ✅ |

Not built yet (“simpler logic” tier, Phases 8–9): price increase / reschedule / cancellation requests (S29–S31), §20 timers, tier card (S24), task alerts.

**Demo risk: latency.** Neon is in AWS us-east-2 (~280 ms per round trip from Pakistan). The accept transaction makes ~35 sequential queries (~10 s); page loads take a few seconds. Fix before the demo: a Neon project in AWS ap-southeast-1 (Singapore, ~3× closer) or a local Postgres + PostGIS.
