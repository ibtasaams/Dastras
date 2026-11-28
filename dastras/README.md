# Dastras · دسترس

A Pakistani marketplace for local jobs (an Airtasker-style clone): Customers post a task with a
budget, Taskers send priced offers, the Customer accepts one and pays into a **Protected Payment**
(held by a licensed payment partner), the Tasker requests payment, the Customer releases it, and
both review each other.

Built for CYE '26 TechNexus Hackathon (Open Innovation). The full spec is `docs/BLUEPRINT.md`;
build progress and every design decision are in `docs/PROGRESS.md`.

## Run it

Requirements: Node 22, pnpm 9 (`npm i -g pnpm@9`), a Postgres 16+ database with PostGIS
(Neon works; so does `docker compose up -d`).

```bash
pnpm install
cp apps/api/.env.example apps/api/.env      # set DATABASE_URL, DATABASE_URL_TEST (REDIS_URL optional in dev)
pnpm db:migrate                             # and: pnpm --filter @dastras/api db:migrate -- --test
pnpm db:seed                                # fee rules, categories, demo users, ~40 open tasks
pnpm demo:reset                             # seed + cancel e2e leftovers + real finished-job history
pnpm dev                                    # web http://localhost:3000 · api http://localhost:4000
```

Checks: `pnpm typecheck && pnpm lint && pnpm test` (API tests run against `DATABASE_URL_TEST`),
`pnpm e2e` (Playwright, needs the API running). `npx playwright test e2e/demo.spec.ts --project=desktop`
plays the whole §25 script with four browsers and asserts every number.

## Demo logins (OTP test mode: the code is always `123456`)

Fastest: open **http://localhost:3000/demo** and click a person (one browser or private window each).

| Who                    | Phone        | Notes                                                     |
| ---------------------- | ------------ | --------------------------------------------------------- |
| Ayesha Khan (Customer) | 0300 1110001 | Rs 100,000 in the demo wallet                             |
| Bilal Ahmed (Tasker)   | 0300 1110002 | ID verified, 4.8★ from 24 reviews                         |
| Imran Khan (Tasker)    | 0300 1110003 | Mid-tier, 9 reviews                                       |
| Usman Tariq (Tasker)   | 0300 1110004 | New Tasker (gets the cold-start ranking boost)            |
| Dastras Admin          | 0300 1110000 | Super admin: open **Admin console** from the profile menu |

Any new phone number also works (new accounts get Rs 100,000 of demo wallet money).

## Sign-up (innovation)

New numbers go through **smart onboarding**: name, date of birth (18+ only), language, sector by
"Use my current location", and for Taskers photo, skills, experience, availability, transport and
**Smart alerts**. It ends with the **Dastras Trust Score** (0–100, only verified signals, each next
step one tap away), which also shows on public profiles and the Tasker dashboard.

## Standout features to show judges

1. **Voice-to-Task**: on _Post a task_, tap the mic and say “kal subah G-11 mein nalka theek karna
   hai, 2000 tak” (or type it). Category, area, date, time and budget fill in.
2. **Fair Price Meter**: every offer shows _Fair / Below usual / Above usual_ against real prices.
3. **Live job tracker + safety**: Tasker taps _On my way → Arrived → Start_; the Customer sees it
   live and can _Share with family_ or get _Safety help_ (call 15 / urgent report).
4. **Trust Score** after sign-up and on every profile; **Smart alerts** for Taskers.
5. **Admin analytics**: money in, revenue, take rate, demand and top categories.

## 90-second demo script (§25)

1. **Ayesha** → _Post a task_: “Fix leaking kitchen tap”, in person, G-11, budget **Rs 2,500**.
   Type a phone number in the details: the wizard warns it will be hidden. Post.
2. **Bilal** (second browser) → _Browse tasks_ → the task → _Make an offer_ Rs 2,500. The sheet
   shows **You’ll receive Rs 2,250** (10% service fee).
3. **Usman** (third browser) offers with “call me 0300 1234567” in the message → it appears as
   **[hidden]**.
4. **Ayesha** sees both offers live, with the **Top Offer** badge on Bilal’s (rating, completion,
   verified ID, fair price: not just the cheapest). _Accept_ → connection fee Rs 149 →
   **Confirm & pay Rs 2,649**. Status: Assigned, money shown as a Protected Payment.
5. _Message_ → chat both ways in real time (contact details are allowed now that they’re assigned).
6. **Bilal** → _Request payment_. **Ayesha** → _Release payment_ → checklist → _Yes, release_.
   Both leave a review (double-blind: hidden until both review).
7. **Admin** → _Admin console_ → _Payments & ledger_: the entries show **Rs 2,250 to the Tasker,
   Rs 399 to Dastras** (Rs 250 service + Rs 149 connection) and **Balanced: Rs 0.00**.

## Architecture

```mermaid
flowchart LR
  subgraph Web[apps/web · Next.js]
    UI[Pages S01–S33, A01–A11] --> RQ[React Query]
    UI --> SC[Socket.IO client]
  end
  subgraph API[apps/api · Express modular monolith]
    R[Routes + zod] --> SV[Services]
    SV --> ST[core/state: one transition fn per entity]
    SV --> LG[payments/ledger: double-entry, insert-only]
    SV --> OB[(outbox rows)]
    D[Outbox dispatcher] --> N[(notifications)]
    D --> IO[Socket.IO rooms user/task/conversation]
    MW[MockWallet: PaymentAdapter]
  end
  RQ -->|/api/v1| R
  SC <--> IO
  ST --> PG[(PostgreSQL + PostGIS + pg_trgm)]
  LG --> PG
  OB --> PG
  D --> PG
  MW --> PG
```

Rules the code enforces (see `CLAUDE.md`): money is integer paisa; status columns change only
through `core/state` (a test fails otherwise); the ledger is double-entry, insert-only and checked
to sum to zero both in code and by a deferred DB trigger; money endpoints need an
`Idempotency-Key`; fees are locked on the task at assignment; contact details are masked before
assignment; every admin action is audited; side effects go through the outbox.

## What’s real and what’s mocked

| Real                                                                                    | Mocked for the demo                                                           |
| --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Phone OTP flow (rate limits, lockout, refresh-token rotation with theft detection)      | SMS and email go to the API console; `OTP_TEST_MODE` accepts 123456           |
| Accept & pay transaction (§19.5): row locks, idempotency, locked fees, ledger           | **MockWallet** stands in for a licensed payment partner (no real money moves) |
| Double-entry ledger, payouts, credits, dispute splits                                   | Payouts go to the mock wallet                                                 |
| Offer ranking, lowball blocking, contact masking, Q&A, real-time chat and notifications | —                                                                             |
| CNIC / police / skill verification queue with private, signed document links            | Manual review by staff (no automated CNIC/NADRA check)                        |
| Disputes with forms, review, split decisions                                            | —                                                                             |

Also working: price increase, reschedule and cancellation requests (S29–S31) with the A06 escalation
queue, §20 timers (a once-a-minute sweeper; admins can fire one with time travel), the S24 tier card,
and an اردو / EN switch (header and home page so far).

Also: task alerts, Invite Taskers, rebooking with private offers, map clustering. Not built yet:
Urdu for every screen (the header and home page switch so far).
