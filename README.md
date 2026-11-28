<p align="center">
  <img src="dastras/apps/web/public/logo-full.png" alt="Dastras logo" width="260" />
</p>

<h1 align="center">Dastras · دسترس</h1>

<p align="center">
  <b>Pakistan's trusted marketplace for local jobs.</b><br/>
  Post a task. Compare offers. Pay safely. Get it done.<br/>
  <i>ہر ہنر، آپ کی دسترس میں</i>
</p>

<p align="center">
  CYE '26 TechNexus Hackathon · Open Innovation track · Team Silent Armageddon
</p>

---

## Table of contents

1. [What is Dastras?](#1-what-is-dastras)
2. [The problem we solve](#2-the-problem-we-solve)
3. [How it works](#3-how-it-works)
4. [Standout features](#4-standout-features)
5. [Complete feature list](#5-complete-feature-list)
6. [Business model](#6-business-model)
7. [Tech stack](#7-tech-stack)
8. [Architecture](#8-architecture)
9. [Engineering guarantees](#9-engineering-guarantees)
10. [Getting started](#10-getting-started)
11. [Demo logins](#11-demo-logins)
12. [Two-minute demo script](#12-two-minute-demo-script)
13. [Testing](#13-testing)
14. [Project structure](#14-project-structure)
15. [API overview](#15-api-overview)
16. [What's real and what's mocked](#16-whats-real-and-whats-mocked)
17. [Roadmap](#17-roadmap)
18. [Documentation](#18-documentation)

---

## 1. What is Dastras?

Dastras (دسترس, "within reach") is a two-sided marketplace for everyday jobs in Pakistan:

- plumbing, electrical work and AC service
- cleaning, painting and moving
- tutoring, repairs and more

**How a job goes:**

1. A **customer** posts a task with a budget.
2. Local **Taskers** send priced offers.
3. The customer accepts one and pays into a **Protected Payment, held by a licensed payment
   partner**.
4. The Tasker does the job and requests payment.
5. The customer releases the money, and both leave reviews.

One account works both ways: hire on Monday, earn on Tuesday.

---

## 2. The problem we solve

| Pain | Today | With Dastras |
|---|---|---|
| **Trust** | A random number from a WhatsApp group | Verified IDs, Trust Score, reviews |
| **Price** | Haggling at the door | Competing offers plus a Fair Price Meter |
| **Payment** | Pay first and risk it, or pay later and the worker risks it | Protected Payment, released when the job is done |
| **Visibility** | "On my way…" and then nothing | Live job tracker: On my way → Arrived → Started |
| **Safety** | No one to call | Share with family, one-tap call to 15, urgent safety report |
| **Accountability** | No record | Disputes, admin resolution and a full audit log |
| **Workers' reputation** | Word of mouth only | Public profile, ratings, badges and lower fees as they grow |

---

## 3. How it works

```mermaid
flowchart LR
  A[Customer posts a task<br/>form or Voice-to-Task] --> B[Taskers make offers<br/>Fair Price Meter]
  B --> C[Customer picks<br/>Top Offer]
  C --> D[Accept & pay<br/>Protected Payment]
  D --> E[Live job tracker<br/>+ real-time chat]
  E --> F[Tasker requests payment]
  F --> G[Customer releases]
  G --> H[Double-blind reviews]
```

---

## 4. Standout features

### 🎙️ Voice-to-Task
Tap the mic and say _"kal subah G-11 mein nalka theek karna hai, 2000 tak"_. Dastras fills in:

- **category**: tap repair
- **area**: G-11
- **date**: tomorrow
- **time**: morning
- **budget**: Rs 2,000

Green ✓ chips show what it understood.

- It understands Urdu, Roman Urdu and English.
- It runs on the device with rule-based parsing, so it's instant, free and private.
- There's a typed fallback for browsers without speech input.

### ⚖️ Fair Price Meter
Every offer is labelled **Fair price**, **Below usual** or **Above usual**, based on real
accepted prices in that category. Taskers see a live price bar while typing their offer.

### 🛡️ Smart onboarding and Trust Score
Sign-up is a 4-step wizard:

- phone OTP, with the mobile network detected (Jazz, Zong, Telenor, Ufone)
- date of birth (18+ only), area and languages
- for Taskers: skills, experience, availability and transport

It ends with a **Trust Score (0–100)** built only from verified signals. The score shows on
profiles and dashboards. **Smart alerts** are created automatically from a Tasker's skills and area.

### 📍 Live job tracker and safety
- The Tasker taps **On my way (with ETA) → Arrived → Started**, and the customer sees each step live.
- **Share with family** sends the job status over WhatsApp, without the address.
- **Safety help** gives a one-tap call to **15**, or files an **urgent safety report** straight
  into the admin queue.

### 🔒 Contact masking
Before assignment, phone numbers are replaced with `[hidden]` in task details, questions,
offers and chat. So are:

- emails, WhatsApp and Instagram handles, and links
- **Urdu digits** (۰۳۰۰…)
- **spelled-out digits** ("zero three hundred…")

The original is saved and flagged for moderators.

### 🏆 Top Offer
The Top Offer badge weighs rating, completion rate, verified ID and fair price, so the best
value wins rather than the cheapest bid.

### 💳 Protected Payment and a double-entry ledger
Every rupee is recorded in a double-entry, insert-only ledger. The admin screen shows
**"Balanced: Rs 0.00"** live.

### 📊 Admin analytics and operations
- **30-day analytics:** money paid in, revenue, take rate, fill rate, daily charts and top
  categories.
- **Queues:** moderation, ID verification, disputes, cancellations, support tickets and refunds.
- **Money:** a payout batch run and a ledger viewer.
- **Audit log:** a full record of every admin action.

### 🌐 Built for Pakistan
- **English / اردو** toggle with RTL support
- rupee pricing, +92 phone formats and Islamabad/Rawalpindi sectors
- a map with clustered task pins

---

## 5. Complete feature list

<details open>
<summary><b>Customers</b></summary>

- **Posting:** step-by-step task wizard (or Voice-to-Task), in-person or online, flexible or
  fixed date, photos, budget, and a live warning when contact details are typed.
- **Offers:** they arrive in real time, labelled with Fair Price and Top Offer.
- **Questions and invites:** public Q&A on every task (masked); invite recommended Taskers.
- **Payment:** accept → connection fee → **Confirm & pay**, into a Protected Payment.
- **During the job:**
  - real-time chat (contact sharing unlocks after assignment)
  - the exact address, shown only to the assigned Tasker
- **Need a change?**
  - price increase (up to 3 per task)
  - reschedule
  - cancellation, with the responsible party worked out automatically
- **Finishing:** release payment with a checklist, then a **double-blind review**.
- **Book again:** a private offer to a past Tasker at a 3% repeat rate.
- **Problems:** disputes with evidence and deadlines.
</details>

<details open>
<summary><b>Taskers</b></summary>

- **Finding work:**
  - Browse tasks as a list and map side by side, with filters and search
  - **Task alerts** by keyword and area
- **Offering:**
  - Make, update or withdraw an offer, with a **"You'll receive Rs X"** preview and the Fair Price bar
  - Lowball offers are blocked
- **During the job:**
  - Live job progress
  - Price increase requests
  - Request payment
- **Fees:** **Tasker tiers**, with the service fee falling 10% → 9% → 8% → 7% as monthly
  earnings grow; the dashboard shows progress to the next tier.
- **Getting paid:** payout methods (stored masked) and ID verification to unlock payouts.
- **Rebooking:** a past customers list with private offers.
</details>

<details open>
<summary><b>Everyone</b></summary>

- Phone OTP login; one account for both roles
- Real-time notifications centre
- Public profiles with reviews, Trust Score and badges
- Report users or content
- Settings: profile, notifications, payments, payout, verification, and close account
  (confirmed by OTP)
</details>

<details open>
<summary><b>Admin console</b></summary>

- Analytics dashboard
- Users, and CNIC, police and skill verification (documents in private storage behind signed links)
- Moderation queue (with the original masked text), disputes with split decisions, cancellations
  and support tickets
- Payments and ledger, credits and refunds (two-person approval above Rs 20,000), payout runs
- Audit log
- Dev "time travel" to fire background timers on demand
</details>

<details open>
<summary><b>Automated background jobs</b></summary>

- **Expiry:** offers, tasks and badges.
- **Cancellations:** auto-accept after 48 h.
- **Release:** reminders, then escalation.
- **Reviews:** published when their window closes.
- **Disputes:** form deadlines and SLA tracking.
- **Rebooking:** unanswered requests are auto-declined.
- **Money:** the daily payout batch and a nightly ledger reconciliation.
</details>

---

## 6. Business model

**Example: a Rs 2,500 task**

| | Amount |
|---|---|
| Task price | Rs 2,500 |
| + Connection fee (customer) | Rs 149 |
| **Customer pays** | **Rs 2,649** |
| − Service fee (Tasker, 10%) | Rs 250 |
| **Tasker receives** | **Rs 2,250** |
| **Dastras earns** | **Rs 399** |
| Ledger balance | **Rs 0.00** ✅ |

All fees live in the `fee_rules` table and can be edited by admins:

- **Connection fee:** Rs 99 (< Rs 1,500), Rs 149 (Rs 1,500–4,999), Rs 199 (Rs 5,000+).
- **Tasker tiers:** 10% / 9% / 8% / 7% at Rs 0 / 30k / 75k / 150k of earnings in the last 30 days.
- **Rebooking:** a 3% repeat rate.
- **Cancellation fee:** equal to the connection fee, charged to whoever caused the cancellation.

---

## 7. Tech stack

| Layer | Technology |
|---|---|
| Monorepo | pnpm workspaces, TypeScript (strict) everywhere |
| Web | Next.js 16 (App Router), React, Tailwind CSS v4, React Query, Socket.IO client, Leaflet maps |
| API | Node.js 22, Express (modular monolith), Socket.IO |
| Shared | zod schemas and DTOs used by both API and web (`packages/shared`) |
| Database | PostgreSQL 16 + PostGIS + pg_trgm (Neon), Kysely query builder, plain SQL migrations |
| Background work | Transactional outbox + a once-a-minute job sweeper |
| Payments | `PaymentAdapter` interface with a `MockWallet` implementation |
| Files | `StorageAdapter` (local disk in dev), separate private store for ID documents |
| Testing | Vitest + Supertest (API), Playwright (end-to-end, multi-browser) |

---

## 8. Architecture

```mermaid
flowchart LR
  subgraph Web[apps/web · Next.js]
    UI[Pages] --> RQ[React Query]
    UI --> SC[Socket.IO client]
  end
  subgraph API[apps/api · Express modular monolith]
    R[Routes + zod] --> SV[Services]
    SV --> ST[core/state: one transition fn per entity]
    SV --> LG[payments/ledger: double-entry, insert-only]
    SV --> OB[(outbox rows)]
    D[Outbox dispatcher] --> N[(notifications)]
    D --> IO[Socket.IO rooms user/task/conversation]
    J[Job sweeper §20] --> SV
    MW[MockWallet: PaymentAdapter]
  end
  RQ -->|/api/v1| R
  SC <--> IO
  ST --> PG[(PostgreSQL + PostGIS)]
  LG --> PG
  OB --> PG
  MW --> PG
```

API modules (`apps/api/src/modules/`):

| Area | Modules |
|---|---|
| Accounts | `auth`, `users`, `account` |
| Tasks and offers | `categories`, `tasks`, `questions`, `offers`, `invites` |
| Money and changes | `payments` (incl. ledger), `changes` (price, reschedule, cancel) |
| Job communication | `messaging`, `tracking` |
| Reputation and safety | `reviews`, `trust`, `disputes` |
| Engagement | `notifications`, `alerts`, `rebooking` |
| Operations | `jobs`, `admin` |

---

## 9. Engineering guarantees

These rules are enforced in code and covered by tests:

1. **Money is stored as integer paisa** (Rs 1 = 100). There are no floats anywhere.
2. **Status changes go through one transition function per entity.** It checks the state
   machine, updates the status and logs an event in the same transaction. A test fails if any
   other code writes a status column.
3. **The ledger is double-entry and insert-only.** Every entry sums to zero, checked in code
   and by a deferred database trigger. Mistakes are fixed with reversing entries.
4. **Money endpoints are idempotent** (an `Idempotency-Key` header is required), so a
   double tap never double-charges.
5. **Accept uses row locks** (`SELECT … FOR UPDATE`), so a task can never be assigned twice.
6. **Fees are locked at assignment** and never recalculated.
7. **Contact details are masked** before assignment. The exact address goes only to the owner
   and the assigned Tasker.
8. **Every admin action is audited**: who, what, before, after and why.
9. **Side effects go through the outbox**, written in the same transaction as the change,
   so no notification is lost.

---

## 10. Getting started

### Requirements
- Node.js **22+**
- pnpm **9** (`npm i -g pnpm@9`)
- PostgreSQL 16+ with PostGIS. Use a free [Neon](https://neon.tech) project, or
  `docker compose up -d` for a local database.

### Setup

```bash
git clone https://github.com/ibtasaams/Dastras.git
cd Dastras/dastras

pnpm install
cp apps/api/.env.example apps/api/.env
# Edit apps/api/.env: set DATABASE_URL and DATABASE_URL_TEST (REDIS_URL is optional in dev)

pnpm db:migrate                                   # app database
pnpm --filter @dastras/api db:migrate -- --test   # test database
pnpm demo:reset                                   # demo users, categories, ~40 open tasks, finished-job history
pnpm dev                                          # web → http://localhost:3000 · api → http://localhost:4000
```

### Environment variables (`apps/api/.env`)

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | App database (Neon: use the direct, non-pooled URL) |
| `DATABASE_URL_TEST` | Separate database wiped by the test suite |
| `REDIS_URL` | Optional in dev |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Long random strings |
| `OTP_TEST_MODE` | `true`: every phone number accepts code `123456` (demo) |
| `WEB_ORIGIN`, `PUBLIC_API_URL`, `PORT` | Local URLs and ports |
| `UPLOAD_DIR`, `PRIVATE_UPLOAD_DIR` | Public and private file storage |

### Scripts (run from `dastras/`)

| Command | What it does |
|---|---|
| `pnpm dev` | API, worker and web together |
| `pnpm db:migrate` | Run SQL migrations |
| `pnpm db:seed` | Fee rules, categories, demo users and tasks (idempotent) |
| `pnpm demo:reset` | Seed, clean up leftovers and create real finished-job history |
| `pnpm typecheck` / `pnpm lint` / `pnpm test` | Quality checks and unit/integration tests |
| `pnpm e2e` | Playwright end-to-end tests (needs `pnpm dev` running) |

---

## 11. Demo logins

OTP test mode is on: **the code is always `123456`.** There are no passwords. The quickest way
in is **http://localhost:3000/demo**, where one click logs in any demo person.

| Person | Role | Phone | Notes |
|---|---|---|---|
| Ayesha Khan | Customer | `0300 1110001` | Rs 100,000 in the demo wallet |
| Bilal Ahmed | Tasker | `0300 1110002` | ID verified, 4.8★, wins Top Offer |
| Imran Khan | Tasker | `0300 1110003` | Mid-tier, 9 reviews |
| Usman Tariq | Tasker | `0300 1110004` | New Tasker (cold-start boost) |
| Dastras Admin | Admin | `0300 1110000` | Admin console from the profile menu |

Any new phone number also works and goes through smart onboarding.

### Main screens

| Area | Routes |
|---|---|
| Public | `/` home, `/browse` tasks (list + map), `/tasks/[id]` task detail, `/u/[id]` public profile |
| Signed in | `/post` post a task, `/my-tasks`, `/messages`, `/notifications`, `/payments`, `/settings`, `/verification`, `/disputes` |
| Tasker | `/tasker/setup`, `/tasker/dashboard` |
| Sign-up | `/login`, `/onboarding` |
| Demo | `/demo` one-click logins |
| Admin | `/admin` analytics; `/admin/users`, `/admin/verifications`, `/admin/moderation`, `/admin/disputes`, `/admin/cancellations`, `/admin/tickets`, `/admin/payments`, `/admin/audit` |

---

## 12. Two-minute demo script

Open each person in a separate browser or private window.

1. **Ayesha**: _Post a task_ → Voice-to-Task: "kal subah G-11 mein nalka theek karna hai, 2500 tak"
   → the form fills in. Type a phone number in the details → warning that it will be hidden → Post.
2. **Bilal**: _Browse tasks_ → map → the task → offer Rs 2,500 → **"You'll receive Rs 2,250"** and
   the Fair Price bar.
3. **Usman**: offers with "call me 0300 1234567" → shown as **[hidden]**.
4. **Ayesha**: both offers arrive live; Bilal's has **Top Offer** and **Fair price** → Accept →
   connection fee Rs 149 → **Confirm & pay Rs 2,649** → Assigned, Protected Payment.
5. **Bilal**: **On my way → Arrived → Started**; Ayesha's tracker updates live (Share with family,
   Safety help).
6. Chat both ways → Bilal **requests payment** → Ayesha **releases** → double-blind reviews.
7. **Admin**: _Payments & ledger_: **Rs 2,250 to the Tasker, Rs 399 to Dastras, Balanced Rs 0.00**
   → analytics dashboard.

> Before a live demo, run `pnpm db:migrate` and `pnpm demo:reset`, and don't edit code while
> presenting (the dev server restarts on every change).

---

## 13. Testing

| Suite | Count | Covers |
|---|---|---|
| API (Vitest + Supertest, real Postgres) | **302 tests** | State machines, fees, ledger, accept/pay, release, payouts, disputes, changes, alerts, rebooking, tracking, analytics, security regressions |
| Shared (Vitest) | **23 tests** | Money formatting, geohash clustering, Voice-to-Task parser |
| End-to-end (Playwright) | 8 specs | Auth, posting, offers, real-time, admin, and the **full demo with 4 browsers** asserting every number |

```bash
pnpm test                                          # API + shared
npx playwright test e2e/demo.spec.ts --project=desktop   # the complete demo, end to end
```

---

## 14. Project structure

```
dastras/
├─ apps/
│  ├─ api/                 Express API
│  │  ├─ migrations/       Plain SQL migrations (0001–0005)
│  │  ├─ seeds/            Demo data, clean-up and finished-job history
│  │  ├─ src/
│  │  │  ├─ core/          state machines, audit, idempotency, outbox, auth, errors
│  │  │  ├─ modules/       one folder per feature module
│  │  │  ├─ adapters/      PaymentAdapter (MockWallet), StorageAdapter
│  │  │  ├─ realtime/      Socket.IO rooms
│  │  │  ├─ server.ts      HTTP + sockets + job sweeper
│  │  │  └─ worker.ts      outbox dispatcher
│  │  └─ test/             Vitest suites
│  └─ web/                 Next.js app
│     └─ src/
│        ├─ app/           routes (customer, tasker, admin, demo)
│        ├─ components/    UI by feature (tasks, offers, admin, onboarding…)
│        └─ lib/           API client, sockets, i18n
├─ packages/shared/        zod schemas, money, fees, trust score, voice parser, geohash
├─ e2e/                    Playwright specs
└─ docs/                   blueprint, implementation plan, progress, pitch
```

---

## 15. API overview

Base URL: `http://localhost:4000/api/v1`

| Area | Examples |
|---|---|
| Auth | `POST /auth/otp/send`, `POST /auth/otp/verify`, token refresh |
| Me | `GET/PATCH /me`, `POST /me/tasker-setup`, `GET /me/trust`, `GET /me/tier`, `GET /me/contacts` |
| Tasks | `POST /tasks`, `POST /tasks/:id/post`, browse/search, `GET /tasks/:id` |
| Offers | `POST /tasks/:id/offers`, `POST /tasks/:id/accept` (idempotent) |
| Job | `GET/POST /tasks/:id/progress`, `POST /tasks/:id/safety`, messaging |
| Changes | price increase, reschedule, cancellation |
| Payments | request payment, release (idempotent), payouts, payout methods |
| Reviews, disputes, alerts, invites, rebooking, notifications | CRUD and flows for each |
| Admin | `/admin/analytics`, verifications, moderation, disputes, cancellations, tickets, payments, credits, refunds, audit |

Requests and responses are validated with the shared zod schemas. Validation errors return `422`.

---

## 16. What's real and what's mocked

| Real | Mocked for the demo |
|---|---|
| **Accounts and messaging** | |
| Phone OTP (rate limits, lockout, refresh-token rotation with theft detection) | SMS and email are printed to the API console; `OTP_TEST_MODE` accepts `123456` |
| Ranking, lowball blocking, contact masking, Q&A, real-time chat and notifications | — |
| **Money** | |
| Accept & pay transaction: row locks, idempotency, locked fees, ledger | **MockWallet** stands in for a licensed payment partner (no real money moves) |
| Double-entry ledger, payouts, credits, refunds, dispute splits | Payouts go to the mock wallet |
| **Trust and safety** | |
| Verification queues with private, signed document links | Staff review manually (no automated NADRA/CNIC check yet) |
| Voice-to-Task parsing | Speech-to-text comes from the browser (Chrome/Edge); typed fallback elsewhere |

---

## 17. Roadmap

**Next 3 months: launch-ready**
- A licensed payment partner (mobile wallets and bank transfer) for paying in and paying out
- CNIC verification through a provider, plus police character certificates
- Database in the Singapore region for faster responses in Pakistan
- An installable PWA with push notifications and SMS fallback
- Urdu on every screen

**6–12 months: smarter marketplace**
- AI ranking and matching
- A full Urdu and regional-language voice assistant
- Itemised quotes and a digital Job Card
- **Kaam Score**, a portable work reputation for microfinance
- A WhatsApp bot for posting and accepting

**Long term**
- Business accounts for offices and landlords
- Memberships
- Job insurance through a partner
- Skills badges with vocational institutes
- City-by-city rollout: Islamabad/Rawalpindi → Lahore → Karachi

---

## 18. Documentation

| File | Contents |
|---|---|
| [`dastras/docs/BLUEPRINT.md`](dastras/docs/BLUEPRINT.md) | Full product and technical spec: screens, state machines, DB, ledger, algorithms, jobs, API |
| [`dastras/docs/IMPLEMENTATION_PLAN.md`](dastras/docs/IMPLEMENTATION_PLAN.md) | Phase-by-phase build plan |
| [`dastras/docs/PROGRESS.md`](dastras/docs/PROGRESS.md) | What was built in each phase, and every design decision |
| [`dastras/docs/PITCH.md`](dastras/docs/PITCH.md) | Hackathon pitch: features, business model, roadmap, judge Q&A |

---

<p align="center"><b>Dastras: skilled help, within reach.</b></p>
