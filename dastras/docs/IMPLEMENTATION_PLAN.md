# Dastras implementation plan

Source of truth: `docs/BLUEPRINT.md`. Rules: `CLAUDE.md`. Phase prompts: `docs/PROMPTS.md`.
Progress is tracked in `docs/PROGRESS.md` (created in Phase 0).

## 0. Starting state (audit, 27 Nov 2026)

| Item | Finding | Consequence |
|---|---|---|
| Repo | Empty: no commits, only CLAUDE.md + docs | Scaffold fresh (option b in Phase 0). Nothing to port. |
| Teammate code (`h/Sahulat_Contribution`) | Empty folder; `h.zip` no longer present | §15/§24 mapping can't be done against real code. Rules from §24 are applied directly. |
| Node | v22.20.0 | OK |
| pnpm | Not installed | Enable with `corepack enable` (ships with Node 22) |
| Docker | **Not installed** | Blocks `docker-compose.yml` (Postgres+PostGIS, Redis). Decision needed (see §5). |
| Postgres / Redis | Not installed natively | Same as above |
| Deadline | §25: "ship by 28 November" (tomorrow) | Demo-critical path first, with a hard cut line (see §4) |

## 1. Architecture

```
dastras/
├── package.json · pnpm-workspace.yaml · tsconfig.base.json · eslint/prettier config
├── docker-compose.yml            postgis/postgis:16 + redis:7 with healthchecks
├── .env.example
├── apps/
│   ├── api/
│   │   ├── migrations/           0001_init.sql … plain SQL, run in order
│   │   ├── seeds/                fee_rules v1, categories (en/ur), demo users, ~40 tasks
│   │   └── src/
│   │       ├── server.ts         Express + Socket.IO
│   │       ├── worker.ts         outbox poller + BullMQ workers
│   │       ├── config/           zod-validated env
│   │       ├── db/               Kysely client, generated table types, tx helper
│   │       ├── core/
│   │       │   ├── state/        §16 transition tables + transitionX() (only writer of status)
│   │       │   ├── errors/       DomainError → { error: { code, message } }
│   │       │   ├── idempotency/  Idempotency-Key middleware (idempotency_keys table)
│   │       │   ├── outbox/       enqueueOutbox(trx, event, payload)
│   │       │   └── audit/        withAudit() wrapper for admin mutations
│   │       ├── adapters/         PaymentAdapter (MockWallet) · StorageAdapter (local public/private) · SmsAdapter (console)
│   │       └── modules/          auth users categories tasks questions offers payments(ledger, fees, payouts)
│   │                             messaging reviews trust(scan, moderation, verification) notifications alerts disputes admin
│   └── web/                      Next.js App Router, Tailwind, shadcn/ui, next-intl (en/ur, RTL)
│       └── src/app/              (public) · (account) · (app) · admin/   — one route per screen code
├── packages/shared/              zod schemas, enums, formatRs(), money helpers, screen/route constants
└── e2e/                          Playwright: smoke + demo.spec.ts (§25 script)
```

Key packages: express, zod, kysely + pg, ioredis, bullmq, socket.io + @socket.io/redis-adapter,
pino, jsonwebtoken, cookie-parser, multer + sharp, vitest + supertest, next, tailwindcss,
shadcn/ui, next-intl, react-leaflet, @tanstack/react-query, socket.io-client, @playwright/test,
tsx, concurrently.

Cross-cutting rules enforced in code (from CLAUDE.md):
- Money = integer paisa end to end (pg `BIGINT` → safe-integer `number`, asserted; fees in basis points). One `formatRs()`.
- `status` columns written only in `core/state`; a test greps the codebase and fails otherwise.
- Ledger insert-only, sum-to-zero checked in `ledger.post()`, unique idempotency key per entry, no balance columns.
- Money endpoints wrapped by idempotency middleware.
- Fees locked on the task at accept; values only from `fee_rules`.
- Contact masking (§19.8) on every user-text write path before assignment.
- Side effects only via outbox rows in the same transaction.
- A test that fails if the word for the banned payment term appears anywhere in the repo.

## 2. Phases

Each phase: read PROGRESS.md + named blueprint sections → short plan → build vertically
(migration → repo → service → route → zod → UI → tests) → `pnpm typecheck && pnpm lint && pnpm test` green → update PROGRESS.md → commit.

| # | Delivers | Screens / sections | Demo-critical |
|---|---|---|---|
| 0 | Monorepo, infra, health endpoint, adapters (interfaces), header shell, CI scripts, PROGRESS.md | §22, §24 | yes |
| 1 | All §17 tables + outbox, state machines (11 entities), double-entry ledger + all §18 patterns, fee engine, MockWallet, seed | §16–§19.4, §23 | yes |
| 2 | Phone OTP + JWT/refresh rotation, roles, onboarding, tasker setup, public profile, uploads, home, settings (basic) | S01 S05 S07 S08 S09 S18 | yes |
| 3 | Masking service (25+ tests), task draft/post/edit/cancel/similar, feed (geo + FTS + trigram + keyset), price suggestion, Q&A, post wizard, browse, task pages | S03 S04 S10 S11 S12 S19 S20, §19.7–19.9 | yes |
| 4 | Offers CRUD + revisions + expiry/extend, lowball block, fee preview, ranking + Top Offer, offer impressions log, offer UI, tasker My tasks | S12 S13 S21 S22, §19.3 | yes |
| 5 | Accept & pay (§19.5 line by line), request payment, release + bonus, payouts, receipts/earnings, double-blind reviews | S14 S15 S16 S17 S23 S24 S33 | yes |
| 6 | Outbox worker + §21 map, Socket.IO rooms, messaging, notifications bell/page, live updates | S27 S28, §19.10, §21 | yes |
| 7 | Admin shell + audit, A01 KPIs, A04 moderation, verification (S26 + A05), disputes (S32 + A07, split ledger), A08 ledger/trial balance/payouts/2-person refunds, A11 audit, A02 basic | A01 A02 A04 A05 A07 A08 A11 S26 S32 | yes (§25 list complete here) |
| 8 | Price increase, reschedule, cancellation (+A06), credits withdraw, all §20 BullMQ jobs + sweeper + dev time-travel | S29 S30 S31 A06 A10, §20 | "simpler logic" tier |
| 9 | Urdu/RTL, tier card, task alerts, invites/Request a quote, rebooking + private offers, map clustering, UI pass | §19.6, S24, S27 | polish |
| 10 | Demo seed + /demo quick logins, Playwright §25 demo script (3× green), independent rule review + fixes, resilience, README | §25 | yes |

### Canonical acceptance numbers (tested in Phases 1, 5, 10)
Rs 2,500 offer → connection fee Rs 149 → customer charged **Rs 2,649** → release at 10% → tasker:payable **Rs 2,250**,
revenue **Rs 399** (250 service + 149 connection) → trial balance **Rs 0.00** → payout → tasker:payable 0.

## 3. Decisions taken now (to be copied into PROGRESS.md → Decisions)

1. Scaffold fresh: there is no teammate code in the workspace to port.
2. Money in TypeScript is integer paisa asserted with `Number.isSafeInteger`; fees use integer basis points (see PROGRESS.md Decisions).
3. Generic `entity_events` table for non-task state transitions; `task_events` for tasks (as the Phase 1 prompt says).
4. Reviews for cancelled-after-assignment tasks: window = 14 days from cancellation (blueprint only defines it from release).
5. Bonus on release: no service fee is taken from the bonus (blueprint silent; Airtasker passes tips through). Flag if you disagree.
6. Offer `message` is required (S21 says "Required").
7. Price-increase total cap: count limit only (3), no rupee cap (blueprint mentions A$500 only as Airtasker history).

## 4. Deadline strategy and cut line

The full blueprint is several days of work for one agent. With the demo on 28 Nov:
- **Must finish:** Phases 0 → 7, then Phase 10 steps 1–2 (demo seed + Playwright demo script). This covers every §25 "must work live" item.
- **If time remains:** Phase 8 (S29–S31 with real fees), then Phase 9 items 2 and 3 (tier card, in-app alerts), which are the §25 "simpler logic" list.
- **Not before the demo:** Urdu translation of every string, map clustering, rebooking/private offers, invites. Those buttons stay hidden (CLAUDE.md: "keep the UI honest").
- Inside each phase, tests are focused on the money and state rules first (these can't be wrong in front of judges); broad UI tests come after.

## 5. Owner decisions (27 Nov 2026)

1. **Infrastructure: hosted free tiers.** Neon Postgres (`CREATE EXTENSION postgis, pg_trgm`) + Upstash Redis (TLS `rediss://` URL).
   - `docker-compose.yml` is still written so teammates with Docker can run locally; config only needs `DATABASE_URL` + `REDIS_URL`.
   - Tests use a separate Neon branch/database (`DATABASE_URL_TEST`), reset per test file.
   - Risks: the demo needs internet; BullMQ's polling uses Upstash commands, so workers use long `drainDelay`
     and Phase 8 jobs stay few. Fallback for the demo: a phone hotspot.
   - **Needed from the owner before Phase 0 acceptance:** the Neon connection string(s) and the Upstash Redis URL, put in `apps/api/.env` (never committed).
2. **Scope: demo-first cut line** (§4).
3. **Teammate code: the owner will add it** to the repo. Phase 0 starts with the §15/§24 audit once it's in place.
