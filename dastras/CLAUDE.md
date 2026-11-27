# Dastras: project memory for Claude Code

Dastras is a Pakistani two-sided marketplace for local jobs, built as a faithful
Airtasker clone. Customers post tasks with a budget, Taskers send priced offers, the
Customer accepts one and pays into a **Protected Payment**, the Tasker requests payment,
the Customer releases it, and both review each other. One account is both Customer and Tasker.

**The single source of truth is `docs/BLUEPRINT.md`.** Before building any screen, flow,
table or algorithm, open the section it belongs to and follow it exactly. Screen codes
(S01–S34, A01–A11) and section numbers (§16 state machines, §17 DB, §18 ledger, §19
algorithms, §20 jobs, §21 notifications, §22 API) are used everywhere: in commit
messages, file comments and test names.

Progress is tracked in `docs/PROGRESS.md`. Read it at the start of every session and
update it at the end of every phase.

## Stack (fixed: do not swap without asking)

- Monorepo with pnpm workspaces: `apps/web`, `apps/api`, `packages/shared`
- **TypeScript strict** everywhere
- Web: Next.js (App Router) + Tailwind CSS + shadcn/ui, mobile-first, English + Urdu (RTL) via next-intl
- API: Node.js + Express, modular monolith. One folder per module under `apps/api/src/modules/`:
  auth, users, categories, tasks, questions, offers, payments (incl. ledger), messaging,
  reviews, trust (moderation + verification), notifications, alerts, disputes, admin
- Validation: zod schemas in `packages/shared`, used by both API and web
- DB: PostgreSQL 16 + PostGIS + pg_trgm. Query builder: Kysely. Migrations: plain SQL files in `apps/api/migrations`
- Redis: OTP TTL, rate limits, Socket.IO adapter, BullMQ
- Jobs: BullMQ + an `outbox` table
- Realtime: Socket.IO rooms `user:{id}`, `task:{id}`, `conversation:{id}`
- Files: local disk adapter in dev (`/uploads`), behind a `StorageAdapter` interface (Cloudinary later). Private docs (CNIC, dispute evidence) live in a separate private store and are never served publicly
- Payments: `PaymentAdapter` interface with a `MockWallet` implementation
- Tests: Vitest + Supertest (API), Playwright (end-to-end demo flow)
- Local infra: `docker-compose.yml` (postgis/postgis:16, redis:7)

## Commands (keep this list accurate as you add scripts)

```
npm i -g pnpm@9               # once; corepack needs admin on the owner's machine
pnpm install
cp apps/api/.env.example apps/api/.env   # Neon DATABASE_URL(+_TEST) + Upstash REDIS_URL
docker compose up -d          # only if using local Postgres + Redis instead of Neon/Upstash
pnpm db:migrate               # run SQL migrations
pnpm db:seed                  # demo data (idempotent)
pnpm dev                      # web on :3000, api on :4000
pnpm typecheck && pnpm lint && pnpm test
pnpm e2e                      # Playwright demo script
```

## Non-negotiable rules (these come from the blueprint; breaking them is a bug)

1. **Money is BIGINT paisa** (Rs 1 = 100). Never floats. Offers and price increases are whole rupees. Format with one shared `formatRs()` helper.
2. **Status changes only through one function per entity**, e.g. `transitionTask(trx, taskId, event, actor)`. It checks the §16 table, updates status and inserts a `task_events` row **in the same DB transaction**. No other code may write a `status` column. The same pattern applies to offers, holds, cancellations, disputes, reviews, verifications and accounts.
3. **The ledger is double-entry and insert-only** (§18). Every entry's lines sum to zero. Fix mistakes with reversing entries, never UPDATE or DELETE. Every entry has a unique idempotency key (`accept:{taskId}`, `release:{taskId}` …). Balances are always computed from lines; there are no balance columns.
4. **Money endpoints are idempotent**: accept, pay, price increase, release, payout and refund all require an `Idempotency-Key` header and use the `idempotency_keys` table. Accept follows §19.5 exactly (row locks with `SELECT … FOR UPDATE`).
5. **Fees are locked at assignment.** `connection_fee`, `tasker_fee_rate` and `fee_rule_version` are written to the task when it is accepted and never recalculated. All fee numbers come from the `fee_rules` table, never hard-coded.
6. **Never write the word "escrow"** in UI, code identifiers, seed data or docs we generate. Say "Protected Payment, held by a licensed payment partner" (§5, PK rule).
7. **Contact details are masked** before assignment (§19.8): in task details, questions, offers and messages on OPEN tasks. Store the original, show `[hidden]`, create a `moderation_flags` row. Handle Pakistani mobiles (+92/03xx), Urdu digits, spelled-out digits, emails, WhatsApp/Instagram/links.
8. **Exact address** is only returned to the task owner and the assigned Tasker. Everyone else sees `area_text`.
9. **Every admin action** writes to `audit_log` (who, what, before, after, reason).
10. **Side effects go through the outbox**: notifications, socket emits and job scheduling are written as outbox rows inside the business transaction, then a worker delivers them.
11. Background job handlers re-read current state first and do nothing if it no longer applies. Job ids are deterministic (e.g. `task-expire:{taskId}`).

## Pakistan defaults (seed into fee_rules; editable in A09)

- Connection fee bands: Rs 99 (< Rs 1,500), Rs 149 (Rs 1,500–4,999), Rs 199 (Rs 5,000+)
- Tasker tiers by released earnings in the last 30 days: 10% (Rs 0), 9% (Rs 30k), 8% (Rs 75k), 7% (Rs 150k)
- Repeat (rebooking) service rate 3%. **Assumption:** rebooking connection fee Rs 49
- **Assumption:** tier minimum completion rating 0 / 0.80 / 0.85 / 0.90
- Price increases: max 3 per task. Cancellation fee = the connection fee. Two-person approval for refunds above Rs 20,000
- Phone OTP first (+92). `OTP_TEST_MODE=true` accepts `123456` for any number (judges' demo)

## How to work in this repo

- Start each phase by reading `docs/PROGRESS.md` and the blueprint sections named in the phase prompt. Then **write a short plan and wait for approval** before writing code.
- Build vertically: migration → repository → service → route → zod schema → UI → tests, one feature at a time.
- After each feature, run `pnpm typecheck && pnpm lint && pnpm test`, and fix everything before moving on. Never leave the build red, and never skip or delete a failing test to make it pass.
- Write tests for every state transition, every fee calculation and every ledger entry. The demo numbers are the canonical test: a Rs 2,500 task → customer pays Rs 2,649 → Tasker gets Rs 2,250 → Dastras earns Rs 399 → ledger sums to zero.
- Keep the UI honest: if a feature isn't built yet, hide the button. Never show fake data in a live flow.
- Commit after each working feature with a message like `feat(S21): make/update offer with fee preview`.
- If the blueprint is silent or contradicts itself, pick the option closest to Airtasker's behaviour, write it under "Decisions" in `docs/PROGRESS.md`, and keep going. Ask only when a choice is hard to undo.
- Don't build anything listed under "After the hackathon" (§25) unless a phase prompt asks for it.
