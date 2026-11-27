**Dastras**

Product & Business Blueprint

*The full business model and the full product, end to end, for the Dastras web app*

Business model · every screen and click · state machines · database · algorithms · notifications · admin · API

CYE '26 TechNexus Hackathon · Open Innovation Track

Team Silent Armageddon · Version 1.0 · 26 November 2026

**Contents**

**Part A: The business model**

> 1\. Airtasker in one page
>
> 2\. Who is involved (the actors)
>
> 3\. Entry to exit: the whole lifecycle
>
> 4\. How Airtasker makes money (exact fee mechanics)
>
> 5\. How money moves (the payment hold)
>
> 6\. The rules: cancellations, disputes, reviews, trust
>
> 7\. Numbers to track (KPIs)

**Part B: The product, screen by screen**

> 8\. Site map
>
> 9\. User journeys from entry to exit
>
> 10\. Public and account screens
>
> 11\. Customer screens
>
> 12\. Tasker screens
>
> 13\. Shared flows: messages, price change, reschedule, cancel, dispute, review
>
> 14\. Admin console
>
> 15\. How your teammate's 5 UI screens fit in

**Part C: The engineering**

> 16\. State machines
>
> 17\. Database design (tables, keys, indexes)
>
> 18\. The money ledger (double-entry)
>
> 19\. Algorithms and data structures (with pseudocode)
>
> 20\. Timers and background jobs
>
> 21\. Notifications matrix
>
> 22\. Architecture and API endpoints

**Part D: Pakistan and the build plan**

> 23\. Pakistan changes (only what must change)
>
> 24\. Changes to the current backend handoff
>
> 25\. Build order: what to ship by 28 November
>
> Sources
>
> **How to read this document**
>
> Every rule in this blueprint carries one of three labels, so the team knows what is copied from Airtasker and what we designed ourselves.
>
> **CONFIRMED:** taken from Airtasker's own help centre, blog, fee pages or ASX financial reports. Fee figures are the Australian ones unless stated, as published in 2024–2026.
>
> **DESIGNED:** Airtasker doesn't publish its internals (its database, its ranking model, its admin tools). These parts are our engineered equivalent that behaves the same way from the outside.
>
> **PK:** a change needed for Pakistan. Kept to the minimum, because the goal is a faithful clone first.
>
> **Who reads what**
>
> **Team lead / business side:** Part A, then section 9 (journeys) and section 25 (build order).
>
> **Frontend developers:** Part B. Every screen has a table of its buttons and what each click does.
>
> **Backend developers:** Part C. State machines, tables, the ledger, algorithms, jobs and API list.

# Part A: The business model

## 1. Airtasker in one page

Airtasker is a two-sided marketplace for local jobs. One side is the **Customer** (Airtasker used to call them the "Poster"), who needs something done: fix a tap, move a sofa, clean a flat. The other side is the **Tasker**, who does the work. One account can be both. Airtasker gives every member two separate completion rates, one as a Tasker and one as a Customer. **CONFIRMED**

The core loop is simple. A Customer posts a task for free and sets a budget. Taskers send offers with their own price. The Customer picks one and pays, and Airtasker holds that money. The Tasker does the job and taps **Request payment**. The Customer taps **Release payment**, and both sides review each other. **CONFIRMED**

The big design choice: **the price is discovered, not fixed.** The Customer suggests a budget, but each Tasker names their own price in an offer. That is the opposite of "browse a list and book at a set rate" (Urban Company style). Airtasker supports direct booking only for people you have worked with before: "Request a quote" from a profile, and rebooking through Contacts. **CONFIRMED**

| **Airtasker marketplaces, FY26 (year to 30 June 2026)** | **Figure** | **Meaning**                                  |
|---------------------------------------------------------|------------|----------------------------------------------|
| Gross marketplace volume (GMV)                          | A\$239.8m  | Total value of tasks booked                  |
| Booked tasks                                            | 897,568    | Tasks where an offer was accepted            |
| Average task price                                      | A\$267     | Up 7% on FY25 (A\$250)                       |
| Monetisation rate                                       | 21.7%      | Airtasker revenue ÷ GMV (both fees together) |
| Marketplaces revenue                                    | A\$52.0m   | Up 15.5% on FY25 (A\$45.0m)                  |

Source: Airtasker FY26 results to the ASX, 26 August 2026. The key number for us is the **monetisation rate of about 22%**: Airtasker keeps roughly a fifth of every task's value, split between a fee on the Customer and a fee on the Tasker. **CONFIRMED**

> **In simple words**
>
> Posting and offering are free. Airtasker only earns when a deal actually happens: at assignment, at completion, or when someone cancels a confirmed job. Its own investor deck calls this charging "when Customers and Taskers experience marketplace value".

## 2. Who is involved (the actors)

| **Actor**                                               | **What they do**                                                                                  | **What they get**                                                                         | **Label**                                 |
|---------------------------------------------------------|---------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|-------------------------------------------|
| Customer                                                | Posts tasks, compares offers, pays, releases payment, reviews                                     | Job done; money protected until satisfied; support if it goes wrong                       | CONFIRMED                                 |
| Tasker                                                  | Browses tasks, asks questions, makes offers, does the work, requests payment, reviews             | Work with no upfront fee; guaranteed payment once assigned; reviews that build a business | CONFIRMED                                 |
| Business customer                                       | Same as Customer, with a yearly Business Membership                                               | Connection fee waived on all tasks                                                        | CONFIRMED                                 |
| Support agent                                           | Answers tickets, chases unreleased payments, adjusts prices on request                            | n/a (staff)                                                                               | CONFIRMED (role), DESIGNED (tools)        |
| Trust & safety / "Community Standards Enforcement Team" | Moderates posts and messages, decides cancellation responsibility, limits or deactivates accounts | n/a (staff)                                                                               | CONFIRMED (team exists), DESIGNED (tools) |
| Dispute specialist                                      | Runs the 3-stage dispute process and decides how held money is split                              | n/a (staff)                                                                               | CONFIRMED                                 |
| Payment provider                                        | Charges cards, holds funds, pays out (Stripe for Airtasker)                                       | Processing fees                                                                           | CONFIRMED                                 |
| Verification providers                                  | ID check with face scan, police/background check                                                  | Per-check fee (police check badge costs the Tasker A\$39 in Australia)                    | CONFIRMED                                 |
| Insurer                                                 | Covers accidental injury or property damage on eligible tasks (Chubb in Australia)                | Premium paid by Airtasker                                                                 | CONFIRMED                                 |

## 3. Entry to exit: the whole lifecycle

This is the full life of one task, written as the money and status change at each step. Part B shows the screens for each step. Part C shows the state machine and the database writes.

| **\#** | **Step**                                                                     | **Who acts** | **Task status after** | **Money**                            |
|--------|------------------------------------------------------------------------------|--------------|-----------------------|--------------------------------------|
| 1      | Visitor lands on home page or a category/SEO page                            | Visitor      | n/a                   | n/a                                  |
| 2      | Fills in the "Post a task" form (title, date, location, details, budget)     | Customer     | DRAFT                 | n/a                                  |
| 3      | Signs up or logs in (asked only at the end of the form)                      | Customer     | DRAFT                 | n/a                                  |
| 4      | Posts the task, free                                                         | Customer     | OPEN                  | n/a                                  |
| 5      | Matching Taskers get task alerts; others find it by browsing the feed or map | System       | OPEN                  | n/a                                  |
| 6      | Taskers ask public questions and send offers (price + message)               | Tasker       | OPEN                  | n/a                                  |
| 7      | Customer compares offers (Top Offer marked), views profiles, replies         | Customer     | OPEN                  | n/a                                  |
| 8      | Customer accepts one offer and pays task price + connection fee              | Customer     | ASSIGNED              | Charged and **held**                 |
| 9      | Private messaging opens between the two; other offers are closed             | Both         | ASSIGNED              | Held                                 |
| 10     | Optional: price increase, reschedule, or cancellation request                | Either       | ASSIGNED              | Held (+ extra on increase)           |
| 11     | Tasker does the work and taps Request payment                                | Tasker       | COMPLETED             | Held                                 |
| 12     | Customer checks the work and taps Release payment                            | Customer     | CLOSED                | Paid out to Tasker minus service fee |
| 13     | Both leave reviews within 14 days; reviews show when both are in             | Both         | CLOSED                | n/a                                  |
| 14     | Later: Customer rebooks the same Tasker through Messages                     | Customer     | new task              | Lower fees on both sides             |
| Exit A | Nobody assigned: task expires 7 days after its due date                      | System       | EXPIRED               | Nothing was charged                  |
| Exit B | Cancelled after assignment: refund minus fee if the Customer caused it       | Either       | CANCELLED             | Refund / credit                      |
| Exit C | Disagreement: dispute process; money stays held until decided                | Both + staff | DISPUTED              | Split by decision                    |


## 4. How Airtasker makes money (exact fee mechanics)

Airtasker earns from **both sides** of every task, plus a few smaller sources. Here is each fee exactly as published, then a worked example.

### 4.1 Tasker service fee (taken from the Tasker's payout)

The Tasker pays a percentage of the task price. The percentage depends on the Tasker's **tier**. Higher tier, lower fee. **CONFIRMED** (Australian tiered-pricing page):

| **Tier** | **Service fee (excl. GST)** | **Earnings needed in last 30 days** |
|----------|-----------------------------|-------------------------------------|
| Bronze   | 20%                         | Less than A\$880                    |
| Silver   | 18.5%                       | A\$880+                             |
| Gold     | 14.9%                       | A\$2,650+                           |
| Platinum | 12.5%                       | A\$5,300+                           |

- **How the tier is worked out.** Every time a Customer releases payment, that amount counts toward the Tasker's total for the next 30 days. When the Tasker makes an offer, the offer price is added too: if winning this task would push them into a higher tier, they get that tier's fee on this task. **CONFIRMED**

- **The tier locks at assignment.** The fee rate is fixed when the Tasker is assigned and applies to the rest of that task, including any price increase. **CONFIRMED**

- **Reliability counts too.** Newer Airtasker rules also need a minimum "Completion Rating" based on the last 20 assigned tasks. Cancellations the Tasker causes can block moving up, or drop them down a tier. Australia's help centre says the lowest rate can go down to 11.90%. **CONFIRMED**

- **Repeat customers: 1.9%.** When a Tasker does a task for a Customer they have worked with before (a rebooking), the service fee drops to 1.9%. **CONFIRMED** (introduced August 2025)

### 4.2 Customer connection fee (added on top of the task price)

The Customer pays a one-time **Connection Fee** when they assign a Tasker. It is a flat amount picked from a price band. It is fixed at assignment and does **not** change if the price is later increased. **CONFIRMED** (Australia, GST included):

| **Task price** | **Connection fee** |
|----------------|--------------------|
| Under A\$50    | A\$9.95            |
| A\$50–99.99    | A\$14.95           |
| A\$100–149.99  | A\$19.95           |
| A\$150–199.99  | A\$29.95           |
| A\$200–249.99  | A\$39.95           |
| A\$250–299.99  | A\$49.95           |
| A\$300+        | A\$59.95           |

Other countries use their own bands: US\$4.90–49.50, £4.95–39.95 in the UK, €4.95–39.95 in Ireland. **CONFIRMED**

### 4.3 The other money sources

| **Source**          | **How it works**                                                                                  | **Label**            |
|---------------------|---------------------------------------------------------------------------------------------------|----------------------|
| Customer Membership | A\$89/year: no connection fees on any task, plus a A\$10 voucher every month                      | CONFIRMED            |
| Business Membership | Yearly plan for businesses; connection fee waived on all tasks                                    | CONFIRMED            |
| Rebooking fee       | Customer pays a flat A\$5 connection fee to rebook a past Tasker; Tasker pays 1.9%                | CONFIRMED (Aug 2025) |
| Cancellation fee    | Whoever caused the cancellation pays an amount equal to the connection fee (details in section 6) | CONFIRMED            |
| Verification badges | Police check badge: A\$39 per application, shown for up to 12 months                              | CONFIRMED            |
| Media and partners  | Airtasker also earns from Oneflare (a sister marketplace) and media partnerships                  | CONFIRMED            |

### 4.4 Worked example (one A\$150 task, Bronze Tasker)

| **Line**                            | **Amount**       | **Who gets it**                 |
|-------------------------------------|------------------|---------------------------------|
| Task price (the accepted offer)     | A\$150.00        | Held until release              |
| Connection fee (A\$150–199.99 band) | A\$29.95         | Airtasker                       |
| **Customer is charged**             | **A\$179.95**    | At assignment                   |
| Service fee 20% of A\$150           | A\$30.00 + GST   | Airtasker, taken at payout      |
| **Tasker receives**                 | **about A\$117** | 3–5 business days after release |

On this single task Airtasker keeps about A\$63, which is high. The reported average is about 22% because many tasks are done by higher-tier Taskers, by members who pay no connection fee, or as 1.9% rebookings. That last sentence is our reading of the numbers, not something Airtasker states. **DESIGNED**

> **What to copy for Dastras**
>
> Copy the **structure**, not the numbers: (1) a band-based fee on the customer, fixed at assignment; (2) a tier-based percentage on the worker, locked at assignment; (3) a much lower fee on repeat bookings so nobody has a reason to go off-platform; (4) a membership that waives the customer fee. Store every number in a fee_rules table so the business can change it without code. Section 23 gives the PKR defaults.

## 5. How money moves (the payment hold)

Airtasker calls its payment system **Airtasker Pay**. No cash is allowed: every task is paid online through it. **CONFIRMED**

1.  When the Customer accepts an offer, their card is charged the full amount right away (task price + connection fee). Stripe holds the money while the task is in progress. **CONFIRMED**

2.  When the job is done, the Tasker taps **Request payment**. The task is now marked **Complete** and the Customer gets a notification. The Customer **cannot** release before this. **CONFIRMED**

3.  The Customer taps **Release payment**. The money goes to the Tasker's bank and arrives in 3–5 business days. Once released it cannot be pulled back, so Airtasker warns the Customer to check the work first. **CONFIRMED**

4.  If the Customer doesn't release, the Tasker messages them with proof of completion. If there is no answer 48 hours later, Support steps in and follows up with the Customer by email over about four days. **CONFIRMED**

5.  Before a Tasker can be paid in Australia they must complete ID verification, because of tax reporting rules. They can make offers without it. **CONFIRMED**

### Refunds, credits, price changes

- **Refunds** go back as **Airtasker Credits** by default, or to the original card if the Customer asks Support (5–7 business days). **CONFIRMED**

- **Price increase:** either side can ask for one after assignment. If the Customer increases it, they pay the extra immediately and the price updates. If the Tasker asks, the Customer must **Approve** or **Decline**. Amounts must be whole numbers. The service fee applies to the increase; the connection fee does not change. A 2021 Airtasker post limited this to 3 increases and A\$500 total. **CONFIRMED**

- **After Request payment,** only the Customer can increase the price. The Tasker has to ask Support to undo the payment request first. After release, nobody can change the price. **CONFIRMED**

- **Price decrease** has no button. Both sides must agree in private messages with the new amount written out, then Support changes it. **CONFIRMED**

- **Partial release and bonuses** exist on the Customer side (help centre: "Can I release a portion of the payment?", "What are bonuses?"). **CONFIRMED** (the feature exists; its exact rules are not published)


> **Pakistan wording rule**
>
> Airtasker calls its hold "escrow". **We must not.** In Pakistan, SBP's 2023 EMI rules allow escrow only for domestic e-commerce with separate approval. In the UI and the pitch, always say **"Protected Payment, held by a licensed payment partner"**. In the demo, the hold is a ledger entry in our own database (section 18). **PK**

## 6. The rules: cancellations, disputes, reviews, trust

### 6.1 Cancellations

1.  **Before assignment:** the Customer can cancel or edit the task any time. Nobody has paid, so there are no fees. **CONFIRMED**

2.  **After assignment:** either side submits a **cancellation request** with a reason. It goes to the other side to accept or reject. **CONFIRMED**

3.  **The reason decides who is "responsible".** That person pays the cancellation fee and loses completion rate. Example: a Tasker who stops replying after being assigned is responsible. **CONFIRMED**

4.  **If the Customer caused it,** they get the task price back as credits, minus the connection fee (that is the cancellation fee). Members, who paid no connection fee, are charged what it would have been. **CONFIRMED**

5.  **If the Tasker caused it,** the Customer gets everything back. The Tasker is charged an amount equal to the connection fee, deducted from their next payout. **CONFIRMED**

6.  **Extenuating circumstances** (unsafe or illegal to complete) can remove the fee. Repeated cancelling can get an account limited or deactivated. **CONFIRMED**

### 6.2 Disputes

Airtasker runs a free, three-stage dispute service. **CONFIRMED**

| **Stage**                      | **What happens**                                                                                                                                                                             |
|--------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Before it starts               | Eligible only if work has started, no community guideline was broken, and both sides already tried to agree (Airtasker suggests 48 hours of trying).                                         |
| Stage 1: Tell us what happened | Each side fills in a form: what was agreed, messages, photos or videos of the work, and a proposed partial payment if the work is unfinished. If nobody submits the form, the dispute stops. |
| Stage 2: Airtasker reviews     | Staff act as a neutral evaluator over email. **The money stays held** the whole time. The standard maximum is 14 days, counted from when both forms are in (or the form deadline passes).    |
| Stage 3: Decision              | Both get a written decision with reasons. Airtasker adjusts the payment, pays it out, and closes the case. Anyone who disagrees can go to a local court or tribunal at their own cost.       |
| Bad behaviour                  | Abusive or uncooperative behaviour ends the process, and the held money goes to the other person.                                                                                            |

### 6.3 Reviews and reputation

- Both sides can rate each other (1–5 stars + written review) once a task is **completed or cancelled after assignment**. **CONFIRMED**

- The window is **14 days** after payment is released. Reviews become public **only when both sides have reviewed** (double-blind), so nobody can retaliate. Customers can add photos to reviews (2025). **CONFIRMED**

- **Overall rating** = average of all stars received. **Completion rate** = completed ÷ assigned over the **last 20 tasks**, counting only cancellations the person caused. It is shown only after 5 tasks. **CONFIRMED** (last-20 rule updated 2025)

### 6.4 Trust and community rules

| **Rule**                             | **Detail**                                                                                                                                                                          | **Label**        |
|--------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------|
| No contact details before assignment | No phone numbers, emails, addresses or external links in questions, comments or offers. Moderation flags them. Private messages open after assignment.                              | CONFIRMED        |
| No off-platform payment              | Offers must be the full price. Exceptions: tip (waste disposal) fees, materials, and purchases on the Customer's behalf, reimbursed with receipts.                                  | CONFIRMED        |
| Offer is a total, not a rate         | No "per hour" offers. The Tasker estimates the time and gives one price.                                                                                                            | CONFIRMED        |
| No lowballing                        | A task with a very low budget can be moderated. An offer unusually low against the budget is blocked until a fair amount is entered.                                                | CONFIRMED        |
| No quote-only tasks                  | "Just send me a quote" posts aren't allowed; a task must describe real work.                                                                                                        | CONFIRMED        |
| Badges                               | ID Verified (government photo ID + live face scan since Oct 2024), Police Check, Working with Children, Payment method, licence badges (e.g. Gas Safe in the UK), Partner badges.   | CONFIRMED        |
| Insurance                            | Airtasker Insurance (Chubb) covers accidental injury or property damage on eligible tasks, only if done through the platform.                                                       | CONFIRMED        |
| Offer expiry (in testing)            | On some tasks the Tasker sets an offer expiry from 4 hours to 7 days. The Customer is reminded about 1 hour before. Expired offers can't be accepted until the Tasker extends them. | CONFIRMED (test) |
| Task expiry                          | An unassigned task expires 7 days after its due date and leaves the feed. The Customer can "Post a similar task".                                                                   | CONFIRMED        |

## 7. Numbers to track (KPIs)

Airtasker reports booked tasks, average task price, GMV and monetisation rate to investors. It also says it actively works on cancellation rate and "task leakage" (people meeting on the platform and then paying outside it). Build an admin dashboard with these from day one. **CONFIRMED** (metrics reported), **DESIGNED** (formulas)

| **KPI**                   | **Formula**                                                                           | **Why it matters**                                                        |
|---------------------------|---------------------------------------------------------------------------------------|---------------------------------------------------------------------------|
| Posted tasks              | count(tasks posted in period)                                                         | Demand coming in                                                          |
| Fill rate                 | tasks assigned ÷ tasks posted                                                         | Is supply meeting demand?                                                 |
| Offers per task           | avg(offers per OPEN task)                                                             | Under 1 = Customers leave; over 8 = Taskers give up                       |
| Time to first offer       | median(first_offer_at − posted_at)                                                    | Speed feels like quality                                                  |
| Booked tasks / GMV        | count / sum(price) of assigned tasks                                                  | Size of the business                                                      |
| Monetisation rate         | (connection fees + service fees) ÷ GMV                                                | Airtasker is around 22%                                                   |
| Cancellation rate         | cancelled after assignment ÷ assigned                                                 | Reliability                                                               |
| Completion → release time | median(released_at − payment_requested_at)                                            | Tasker cash flow                                                          |
| Dispute rate              | disputes ÷ assigned                                                                   | Quality and trust                                                         |
| Repeat rate               | tasks that are rebookings ÷ all tasks                                                 | Loyalty; Airtasker reported rebookings up 96.1% after the 2025 fee change |
| Leakage signals           | contact-detail flags per 100 messages; assigned-then-cancelled pairs who never return | Off-platform risk                                                         |

# Part B: The product, screen by screen

Airtasker's screens are the same on web and app; only the layout changes. Everything below is for **our web app** (responsive, mobile-first). The flows and button rules are **CONFIRMED** from Airtasker's help centre unless a row is marked **DESIGNED**. Exact layout and wording are ours.

> **One account, two hats**
>
> Don't build separate "customer app" and "provider app" accounts. Like Airtasker, every user can post tasks **and** make offers. The top bar always shows **Post a task**, **Browse tasks**, **My tasks**, **Messages**, **Notifications** and the profile menu. A user becomes a "Tasker" the first time they make an offer (after finishing a short Tasker setup).

## 8. Site map

| **Area**          | **Screens (code)**                                                                                                                                                                                                                                                            |
|-------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Public (no login) | S01 Home · S02 Category / city landing · S03 Browse tasks (read-only) · S04 Task detail (read-only) · S05 Public profile · S06 How it works / fees / help                                                                                                                     |
| Account           | S07 Sign up / log in (phone OTP) · S08 Onboarding · S09 Settings (account, payments, payouts, notifications, task alerts, verification, delete)                                                                                                                               |
| Customer          | S10 Post a task wizard · S11 My tasks · S12 Task page: open (offers, questions) · S13 Offer detail + Tasker profile drawer · S14 Accept & pay · S15 Task page: assigned · S16 Release payment · S17 Payment history & credits                                                 |
| Tasker            | S18 Tasker setup · S19 Browse tasks (list + map) · S20 Task page (Tasker view) · S21 Make / update offer · S22 My tasks (Tasker) · S23 Task page: assigned (Tasker) · S24 Tasker dashboard (tier, earnings) · S25 Edit profile, skills, portfolio · S26 Badges & verification |
| Shared            | S27 Messages (inbox + thread + private offer card) · S28 Notifications · S29 Price increase · S30 Reschedule · S31 Cancellation request · S32 Dispute · S33 Leave a review · S34 Report user / content                                                                        |
| Admin             | A01 Overview · A02 Users · A03 Tasks · A04 Moderation queue · A05 Verification queue · A06 Cancellations · A07 Disputes · A08 Payments, ledger, payouts · A09 Fees & categories config · A10 Support tickets · A11 Audit log                                                  |

## 9. User journeys from entry to exit

### 9.1 Customer journey

1.  Lands on **S01 Home**, types "Fix leaking kitchen tap" in the hero box, clicks **Get offers**.

2.  Goes through **S10 Post a task** (4 steps). On the last step clicks **Post task**; only now asked to log in with phone OTP (**S07**).

3.  Task goes live (status OPEN). Sees **S12 Task page** with "Waiting for offers" and tips.

4.  Gets notifications as Taskers ask questions and send offers. Replies to questions publicly.

5.  Opens offers, sees **Top Offer** badge, opens a Tasker's profile (**S13**), compares rating, completion rate, badges and reviews.

6.  Clicks **Accept** on one offer → **S14** shows price + connection fee + total → **Confirm & pay**. Status ASSIGNED.

7.  Chats privately (**S27**) to fix the time and address. May reschedule (**S30**) or approve a price increase (**S29**).

8.  Tasker does the job and requests payment. Customer gets "Release payment" prompt → **S16** → confirms. Status CLOSED.

9.  Leaves a review (**S33**). Later rebooks the same Tasker from Messages, or posts a similar task.

10. **Exits:** cancels before assignment (free); asks to cancel after assignment (**S31**); raises a dispute (**S32**); task expires; deletes account (**S09**).

### 9.2 Tasker journey

1.  Lands on "Earn money" page or **S01**, signs up (**S07**), picks "I want to earn" in **S08 Onboarding**.

2.  Finishes **S18 Tasker setup**: profile photo, skills, a short bio, payout method, phone verified. (ID verification can wait until first payout.)

3.  Sets **task alerts** (keywords + area) and opens **S19 Browse tasks**: list and map, filters for category, distance, price, in-person/online.

4.  Opens a task (**S20**), asks a public question if needed, then clicks **Make an offer** (**S21**): price, message, optional expiry. Sees "You'll receive Rs X" after the fee.

5.  Can update or withdraw the offer until it is accepted. Watches **S22 My tasks → Offers pending**.

6.  Gets "Your offer was accepted". Private messages open. Confirms time and place.

7.  Does the job, may ask for a price increase (**S29**), then clicks **Request payment** (**S23**).

8.  Customer releases → payout arrives → tier and earnings update on **S24**. Leaves a review for the Customer.

9.  **Exits:** withdraws an offer; asks to cancel (pays fee if responsible); goes through a dispute; account limited for breaking rules.

### 9.3 Admin journey (one working day)

1.  Opens **A01 Overview**: today's posted/assigned tasks, money held, open disputes, flagged items.

2.  Clears **A04 Moderation** (flagged contact details, lowball budgets, reported users) and **A05 Verification** (CNIC + selfie checks).

3.  Handles **A06 Cancellations** where the two sides disagree about who is responsible.

4.  Works **A07 Disputes**: reads both forms and the chat, decides the split, and the ledger pays it out.

5.  Checks **A08 Payments**: releases due, payouts sent, failed payouts, ledger balanced.

## 10. Public and account screens

### S01 · Home

**Who:** Anyone. **Purpose:** turn a visitor into a posted task or a new Tasker in one click.

| **Element**                                              | **Click / input**           | **What happens next**                      |
|----------------------------------------------------------|-----------------------------|--------------------------------------------|
| Hero input "What do you need done?"                      | Type + click **Get offers** | Opens S10 step 1 with the title pre-filled |
| Popular category tiles (Electrician, Plumber, Cleaning…) | Click                       | Opens S10 with category + a title template |
| "Earn money as a Tasker" button                          | Click                       | Opens S07 sign up with intent = tasker     |
| Recent tasks strip (real, anonymised)                    | Click a card                | Opens S04 read-only task page              |
| How it works (Post → Choose → Pay protected → Release)   | none                        | Static; links to S06                       |
| Header: Post a task / Browse tasks / Log in              | Click                       | S10 / S03 / S07                            |

### S03 + S04 · Browse tasks and task detail (logged out)

**Who:** Anyone. **Purpose:** show there is real work here; SEO.

| **Element**                    | **Click / input** | **What happens next**                                                                                                              |
|--------------------------------|-------------------|------------------------------------------------------------------------------------------------------------------------------------|
| Task list + map                | Scroll, filter    | Same as S19 but read-only                                                                                                          |
| Make an offer / Ask a question | Click             | Sends to S07 log in, then returns to the same task                                                                                 |
| Address                        | none              | Only the area (suburb/sector) is shown, never the full address. **DESIGNED** (matches Airtasker behaviour of approximate location) |

### S05 · Public profile

**Who:** Anyone. **Purpose:** help a Customer decide if this person is trustworthy.

| **Element**                                                      | **Click / input** | **What happens next**                                                                                                                   |
|------------------------------------------------------------------|-------------------|-----------------------------------------------------------------------------------------------------------------------------------------|
| Header: photo, name, area, member since, last online             | none              | Static                                                                                                                                  |
| Rating (stars, count) + completion rate                          | Click rating      | Scrolls to reviews; completion rate hidden until 5 tasks                                                                                |
| Badges row (ID Verified, Police check, Payment method, licences) | Hover/tap         | Tooltip explains what was checked                                                                                                       |
| About, skills, languages, transport, education, portfolio photos | Click photo       | Lightbox                                                                                                                                |
| Reviews tabs: "As a Tasker" / "As a Customer"                    | Click tab         | Switches list; paginated                                                                                                                |
| **Request a quote**                                              | Click             | Opens S10 with "invite this Tasker" attached. On post, the Tasker is notified to make an offer; the task is still public. **CONFIRMED** |
| Report profile (⋯ menu)                                          | Click             | S34                                                                                                                                     |

### S07 · Sign up / log in

**Who:** Anyone. **Purpose:** one screen for both; phone first.

| **Element**                  | **Click / input**     | **What happens next**                                                  |
|------------------------------|-----------------------|------------------------------------------------------------------------|
| Phone number field (+92)     | Enter + **Send code** | Validates format; rate-limited (3 per 10 min per number); SMS OTP sent |
| 6-digit code                 | Enter                 | Correct → logged in (new user → S08). Wrong 5 times → locked 15 min    |
| Continue with Google / email | Click                 | Optional second method **DESIGNED**                                    |
| Terms + privacy checkbox     | Must tick             | Required on first sign-up                                              |

Airtasker uses email/Google/Apple sign-up plus mobile verification. We put the phone first because Pakistani users expect OTP. **PK**

### S08 · Onboarding

**Who:** New user. **Purpose:** collect the minimum and route them.

| **Element**                                                 | **Click / input**     | **What happens next**                               |
|-------------------------------------------------------------|-----------------------|-----------------------------------------------------|
| "What brings you here?" Get things done / Earn money / Both | Pick                  | Sets first landing: S10 or S18                      |
| First and last name                                         | Enter                 | Required                                            |
| Area / city                                                 | Pick from list or map | Saves home location (lat/lng) for feed and alerts   |
| Profile photo                                               | Upload                | Optional for Customers, required before first offer |

### S09 · Settings

**Who:** Logged-in user. **Purpose:** everything about the account.

| **Element**                                                        | **Click / input**                   | **What happens next**                                                                                                               |
|--------------------------------------------------------------------|-------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------|
| Account: name, phone, email, password/OTP, language (English/Urdu) | Edit + Save                         | Phone change needs OTP on the new number                                                                                            |
| Payment methods (Customer)                                         | Add / remove card or wallet         | Payment method badge appears once one is added **CONFIRMED**                                                                        |
| Payout method (Tasker): bank IBAN or wallet                        | Add / edit                          | Name must match verified ID before first payout                                                                                     |
| Notifications: per type × channel (in-app, push, email, SMS)       | Toggle                              | Saved to notification_prefs                                                                                                         |
| Task alerts                                                        | Add keyword, area, in-person/online | See S19 / algorithm 19.6                                                                                                            |
| Verification                                                       | Start ID check                      | S26                                                                                                                                 |
| Close account                                                      | Click → confirm with OTP            | Blocked while any task is ASSIGNED/COMPLETED/DISPUTED or money is owed. Otherwise data is anonymised and reviews stay. **DESIGNED** |

## 11. Customer screens

### S10 · Post a task (4-step wizard)

**Who:** Customer. **Purpose:** capture scope, time, place and budget clearly.

| **Element**                                                  | **Click / input**                                                                                                  | **What happens next**                                                                                                         |
|--------------------------------------------------------------|--------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------|
| **Step 1:** Title ("In a few words, what do you need done?") | Type (10–80 chars)                                                                                                 | Category suggested from the words; user can change it                                                                         |
| Step 1: When?                                                | Pick **On date** / **Before date** / **I'm flexible** + optional time of day (morning, midday, afternoon, evening) | Sets due_date and date_type. "Flexible" gets a default due date 30 days ahead **DESIGNED**                                    |
| **Step 2:** In-person or Online                              | Toggle                                                                                                             | In-person asks for address (search + pin on map). Online skips location                                                       |
| **Step 3:** Details ("What are the details?")                | Type (25–5,000 chars)                                                                                              | Live warning if a phone number/email is typed (it will be hidden)                                                             |
| Step 3: Photos                                               | Upload up to 10                                                                                                    | Compressed client-side; stored in object storage                                                                              |
| **Step 4:** Budget                                           | Enter a total amount                                                                                               | Shows a suggested range for the category and area (algorithm 19.9). Very low budgets are flagged for moderation **CONFIRMED** |
| Review screen                                                | Click **Post task**                                                                                                | Not logged in → S07 then back. Creates task (OPEN), fires alert matching, shows S12                                           |
| Back / Save draft                                            | Click                                                                                                              | Draft kept on the device and on the server for 7 days **DESIGNED**                                                            |

Validation rule from Airtasker's guidelines: the task must describe real work (no "just quote me"), the date must be clear, and the budget fair. **CONFIRMED**

### S11 · My tasks (Customer view)

**Who:** Customer. **Purpose:** one list of everything they posted.

| **Element**                                                                  | **Click / input**     | **What happens next**              |
|------------------------------------------------------------------------------|-----------------------|------------------------------------|
| Filter chips: All · Open · Assigned · Completed · Cancelled/Expired · Drafts | Click                 | Filters list                       |
| Task card: title, status pill, date, price, offer count, unread dot          | Click                 | Opens S12 (open) or S15 (assigned) |
| Empty state                                                                  | Click **Post a task** | S10                                |

### S12 · Task page: OPEN (Customer view)

**Who:** Task owner. **Purpose:** collect and compare offers, answer questions.

| **Element**                                                                       | **Click / input**                                                               | **What happens next**                                                                                             |
|-----------------------------------------------------------------------------------|---------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------|
| Status timeline: Open → Assigned → Completed                                      | none                                                                            | Shows current step                                                                                                |
| Details panel: title, date, location (area), budget, photos                       | none                                                                            | Exactly what Taskers see                                                                                          |
| **More options** menu                                                             | Edit task · Add photos · Post a similar task · Cancel task                      | Edit allowed while OPEN; Taskers who offered are notified of edits **DESIGNED**. Cancel while OPEN is free        |
| Offers list (Top Offer first, then ranked)                                        | Sort: Recommended / Price / Rating                                              | Ranking: algorithm 19.3. Sorting by price/rating is something Airtasker said it was building **CONFIRMED**        |
| Offer card: avatar, name, rating, completion rate, badges, price, message, expiry | Click name → S13 drawer; **Accept** → S14; **Reply** → public reply under offer | Expired offers are greyed and can't be accepted                                                                   |
| Questions section (public)                                                        | Reply to a question                                                             | Visible to all; contact details auto-hidden                                                                       |
| "Invite Taskers" panel (recommended Taskers by category + area)                   | Click **Invite**                                                                | Sends them a "you've been invited to offer" notification. Airtasker was testing this in 2025 **CONFIRMED (test)** |
| Empty state (no offers yet)                                                       | Tips + **Increase budget** shortcut                                             | Opens edit budget                                                                                                 |

### S13 · Offer detail + Tasker profile drawer

**Who:** Task owner. **Purpose:** decide without leaving the task page.

| **Element**                                                                               | **Click / input** | **What happens next**       |
|-------------------------------------------------------------------------------------------|-------------------|-----------------------------|
| Mini profile: rating, completion rate, tasks done in this category, badges, response time | none              | Same data as S05, condensed |
| Last 3 reviews                                                                            | Click **See all** | Opens S05 in new tab        |
| **Accept offer**                                                                          | Click             | S14                         |

### S14 · Accept & pay

**Who:** Task owner. **Purpose:** make the agreement binding and secure the money.

| **Element**                                                       | **Click / input** | **What happens next**                                                                                         |
|-------------------------------------------------------------------|-------------------|---------------------------------------------------------------------------------------------------------------|
| Summary: Tasker, task, date                                       | none              | n/a                                                                                                           |
| Price breakdown: offer price + connection fee (from band) = total | none              | Fee shown before paying, never after **CONFIRMED**                                                            |
| Credits toggle                                                    | Use credits       | Credits applied first                                                                                         |
| Payment method                                                    | Pick / add        | Card or wallet; demo uses mock payment                                                                        |
| **Confirm & pay**                                                 | Click             | Runs the accept transaction (algorithm 19.5). Success → S15 + "You assigned X". Fail → error, nothing changed |

### S15 · Task page: ASSIGNED / COMPLETED (Customer view)

**Who:** Task owner. **Purpose:** manage the job until payment is released.

| **Element**                                                      | **Click / input**              | **What happens next**                                                                               |
|------------------------------------------------------------------|--------------------------------|-----------------------------------------------------------------------------------------------------|
| Assigned Tasker card + **Message** button                        | Click                          | Opens S27 thread (private)                                                                          |
| Exact address and Tasker phone (masked call) now visible to both | none                           | Contact allowed after assignment **CONFIRMED** (private messages). Masked number is **PK/DESIGNED** |
| **Increase price**                                               | Click                          | S29 (Customer side: pay extra now)                                                                  |
| **Reschedule**                                                   | Click                          | S30                                                                                                 |
| More options → **Cancel task**                                   | Click                          | S31 cancellation request                                                                            |
| **Release payment** (only after Tasker requests payment)         | Click                          | S16                                                                                                 |
| **Report a problem / Raise dispute**                             | Click                          | Shows tips first; after 48 h of trying → S32                                                        |
| Price-change / reschedule / cancel requests from Tasker          | Banner with **Review request** | Approve / Decline                                                                                   |

### S16 · Release payment

**Who:** Task owner. **Purpose:** final confirmation before money leaves the hold.

| **Element**                                                     | **Click / input** | **What happens next**                                                      |
|-----------------------------------------------------------------|-------------------|----------------------------------------------------------------------------|
| Checklist: "Is the work done as described? Did you inspect it?" | none              | From Airtasker's own release checklist **CONFIRMED**                       |
| Amount being released + optional bonus field                    | Enter bonus       | Bonus charged now and added to payout **DESIGNED** rules                   |
| **Release Rs X**                                                | Click → confirm   | Ledger: hold → Tasker payable + platform revenue. Status CLOSED. Opens S33 |
| "Not happy?" link                                               | Click             | Back to S15 with dispute tips                                              |

### S17 · Payment history & credits

**Who:** Customer. **Purpose:** receipts.

| **Element**                                                   | **Click / input**                 | **What happens next**                                                         |
|---------------------------------------------------------------|-----------------------------------|-------------------------------------------------------------------------------|
| List: date, task, amount, status (held / released / refunded) | Click row                         | Receipt with fee breakdown + tax invoice for the connection fee **CONFIRMED** |
| Credits balance                                               | Click **Withdraw to card/wallet** | Creates refund request (5–7 business days)                                    |

## 12. Tasker screens

### S18 · Tasker setup

**Who:** New Tasker. **Purpose:** get a new Tasker ready to make a first offer.

| **Element**                           | **Click / input**   | **What happens next**                                                              |
|---------------------------------------|---------------------|------------------------------------------------------------------------------------|
| Profile photo of face                 | Upload              | Required to offer **DESIGNED**                                                     |
| Skills (pick categories) + "About me" | Pick / type         | Used for task alerts and ranking                                                   |
| Phone verified                        | Already done in S07 | Required                                                                           |
| Payout method                         | Add                 | Can skip until first payout                                                        |
| ID verification (CNIC + selfie)       | Start               | Optional to offer, **required before first payout** (Airtasker rule) **CONFIRMED** |

### S19 · Browse tasks (list + map)

**Who:** Tasker. **Purpose:** find work worth offering on.

| **Element**                                                                                                               | **Click / input** | **What happens next**                                |
|---------------------------------------------------------------------------------------------------------------------------|-------------------|------------------------------------------------------|
| Search box (keywords)                                                                                                     | Type              | Full-text search on title + details (algorithm 19.7) |
| Filters: category, distance (5/10/25/50 km, any), in-person/online, price min–max, "Available tasks only" (hide assigned) | Change            | Re-query; saved in URL                               |
| Sort: Newest · Closest · Due soonest · Price high→low                                                                     | Pick              | Re-query                                             |
| List card: title, area, date, price, offer count, status (Open/Assigned)                                                  | Click             | S20                                                  |
| Map pins (clustered)                                                                                                      | Click pin         | Mini card → S20                                      |
| "Set up task alert for this search"                                                                                       | Click             | Saves keywords + area as an alert                    |

### S20 · Task page (Tasker view)

**Who:** Tasker. **Purpose:** understand the job, then offer.

| **Element**                                                 | **Click / input**               | **What happens next**                                  |
|-------------------------------------------------------------|---------------------------------|--------------------------------------------------------|
| Details, photos, area, date, budget, posted-by mini profile | none                            | Customer rating and Customer completion rate shown     |
| **Make an offer**                                           | Click                           | S21. Hidden if task is not OPEN or Tasker is the owner |
| **Ask a question** (public)                                 | Type + send                     | Customer notified. Contact details blocked             |
| Your offer (if any)                                         | **Update offer** / **Withdraw** | Only while not accepted **CONFIRMED**                  |

### S21 · Make / update offer

**Who:** Tasker. **Purpose:** send a full, fair price.

| **Element**                                                      | **Click / input** | **What happens next**                                                              |
|------------------------------------------------------------------|-------------------|------------------------------------------------------------------------------------|
| Offer amount (whole rupees)                                      | Enter             | Must be ≥ minimum and not "unusually low" vs budget (algorithm 19.8) **CONFIRMED** |
| "You'll receive Rs X" (after service fee at your projected tier) | Live calc         | Uses algorithm 19.2 with this offer added to 30-day earnings **CONFIRMED**         |
| Message to the Customer (up to 1,500 chars)                      | Type              | Required; contact details blocked **CONFIRMED**                                    |
| Offer expiry (4 hours to 7 days)                                 | Pick              | Optional in our build (Airtasker tests it on some tasks) **CONFIRMED (test)**      |
| **Submit offer**                                                 | Click             | Creates/updates offer; Customer notified; ranking recomputed                       |

### S22 · My tasks (Tasker view)

**Who:** Tasker. **Purpose:** track everything they offered on or are doing.

| **Element**                                                                | **Click / input** | **What happens next**                                                                                    |
|----------------------------------------------------------------------------|-------------------|----------------------------------------------------------------------------------------------------------|
| Tabs: Offers pending · Assigned · Awaiting release · Completed · Cancelled | Click             | Offers leave "pending" once the task expires, is assigned to someone else, or is cancelled **CONFIRMED** |
| Card                                                                       | Click             | S20 or S23                                                                                               |

### S23 · Task page: ASSIGNED (Tasker view)

**Who:** Assigned Tasker. **Purpose:** do the job and get paid.

| **Element**                                       | **Click / input**                            | **What happens next**                                                      |
|---------------------------------------------------|----------------------------------------------|----------------------------------------------------------------------------|
| Exact address, map, directions link               | Click                                        | Opens maps                                                                 |
| **Message** Customer                              | Click                                        | S27                                                                        |
| **Increase price**                                | Click                                        | S29 (request; Customer must approve)                                       |
| **Reschedule** / **Cancel**                       | Click                                        | S30 / S31                                                                  |
| **Request payment**                               | Click → confirm (optional completion photos) | Status COMPLETED; Customer notified to release; 48-hour chase timer starts |
| After request: "Waiting for release" + **Remind** | Click                                        | Sends reminder (max once per 24 h)                                         |

### S24 · Tasker dashboard

**Who:** Tasker. **Purpose:** show progress and money.

| **Element**                                                                                      | **Click / input** | **What happens next**                            |
|--------------------------------------------------------------------------------------------------|-------------------|--------------------------------------------------|
| Tier card: current tier, fee %, earnings in last 30 days, amount to next tier, completion rating | none              | Airtasker shows tier progress here **CONFIRMED** |
| Earnings: held (assigned), awaiting release, paid out, next payout date                          | Click             | Payout list with each task's fee breakdown       |
| Stats: offers sent, win rate, response rate, completion rate                                     | none              | Response rate affects ranking **CONFIRMED**      |
| Past customers (Contacts)                                                                        | Click **Message** | S27 to offer a rebooking                         |

### S25 + S26 · Edit profile and badges

**Who:** Tasker. **Purpose:** build trust.

| **Element**                                                                                      | **Click / input** | **What happens next**                                            |
|--------------------------------------------------------------------------------------------------|-------------------|------------------------------------------------------------------|
| Bio, skills, languages, transport, education, specialities, portfolio (up to 30 photos)          | Edit              | Shown on S05                                                     |
| Badges: ID Verified, Police check (Pakistan: character certificate), skill certificates (NAVTTC) | Apply → upload    | Goes to A05 queue; badge shows when approved; expiry date stored |

## 13. Shared flows

### S27 · Messages

**Who:** Customer + assigned Tasker (and past contacts). **Purpose:** all private talk stays on-platform.

| **Element**                                                               | **Click / input**                                                                       | **What happens next**                                                                     |
|---------------------------------------------------------------------------|-----------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| Inbox: one thread per pair of users, last message, task tag, unread count | Click                                                                                   | Opens thread                                                                              |
| Thread: text, photos, files                                               | Send                                                                                    | Delivered in real time (Socket.IO); stored; read receipts                                 |
| Private offer card (Tasker → past Customer)                               | Tasker: **Send an offer** (title, description, price, date). Customer: **Accept offer** | Creates a private task already assigned on acceptance; rebooking fees apply **CONFIRMED** |
| Rebooking request (Customer → past Tasker)                                | Customer: **Request a rebook**. Tasker: **Make offer** / **Decline**                    | Auto-declines after 24 h; feeds response rate **CONFIRMED** (Jan 2026)                    |
| Report message                                                            | Click                                                                                   | S34                                                                                       |

### S29 · Price increase

**Who:** Either side, after assignment. **Purpose:** pay for extra work without leaving the platform.

| **Element**                                         | **Click / input**      | **What happens next**                                        |
|-----------------------------------------------------|------------------------|--------------------------------------------------------------|
| Amount to **add** (not the new total), whole rupees | Enter                  | Must be \> 0                                                 |
| Reason                                              | Type                   | Required                                                     |
| Customer submits                                    | Click **Pay Rs X**     | Charged now, added to the hold, price updated                |
| Tasker submits                                      | Click **Send request** | Customer sees **Approve** (pays) / **Decline** (with reason) |

Limits we copy: maximum 3 increases per task; after Request payment only the Customer can increase; after release nothing can change; connection fee unchanged; service fee applies at the locked tier. **CONFIRMED**

### S30 · Reschedule

**Who:** Either side, after assignment. **Purpose:** move the date without cancelling.

| **Element**                   | **Click / input**        | **What happens next**                     |
|-------------------------------|--------------------------|-------------------------------------------|
| New date + time of day + note | Pick                     | Sends request                             |
| Other side                    | **Accept** / **Decline** | Accepted → due date updated **CONFIRMED** |

### S31 · Cancellation request

**Who:** Either side, after assignment. **Purpose:** end a confirmed job fairly.

| **Element**                                                                                                                          | **Click / input**       | **What happens next**                                                                                       |
|--------------------------------------------------------------------------------------------------------------------------------------|-------------------------|-------------------------------------------------------------------------------------------------------------|
| "Before you cancel" panel: reschedule or change price instead; fee and rating impact explained                                       | none                    | From Airtasker's cancel flow **CONFIRMED**                                                                  |
| Reason list (Customer no longer needs it; Tasker unavailable; Tasker not responding; Customer not responding; unsafe/illegal; other) | Pick                    | Each reason maps to a responsible party (table in section 16.4)                                             |
| Details + **Send request**                                                                                                           | Click                   | Other side notified                                                                                         |
| Other side                                                                                                                           | **Accept** / **Reject** | Accept → CANCELLED + refund/fees. Reject → escalates to A06. No answer in 48 h → auto-accepted **DESIGNED** |
| Requester                                                                                                                            | **Withdraw request**    | Allowed until answered **CONFIRMED**                                                                        |

### S32 · Dispute

**Who:** Either side, ASSIGNED or COMPLETED. **Purpose:** let staff decide when the two can't agree.

| **Element**                                                                                    | **Click / input** | **What happens next**                                                                                      |
|------------------------------------------------------------------------------------------------|-------------------|------------------------------------------------------------------------------------------------------------|
| Eligibility check (work started, both tried 48 h)                                              | Tick              | If not met, shows tips instead                                                                             |
| Form: what was agreed, what went wrong, photos/videos, proposed split (Rs to Tasker / Rs back) | Submit            | Task DISPUTED; release blocked; other side gets the same form with a 72 h deadline **DESIGNED** (deadline) |
| Case page: status (Waiting for forms → Under review → Decided), messages with staff            | none              | Decision within 14 days **CONFIRMED**                                                                      |
| Decision banner                                                                                | none              | Shows split + reasons; ledger pays out; task CLOSED or CANCELLED                                           |

### S33 · Leave a review

**Who:** Both, after release or cancellation-after-assignment. **Purpose:** build reputation honestly.

| **Element**                                   | **Click / input** | **What happens next**                                                                  |
|-----------------------------------------------|-------------------|----------------------------------------------------------------------------------------|
| Stars 1–5 (required)                          | Pick              | n/a                                                                                    |
| Written review (optional) + photos (Customer) | Type / upload     | Skipping the text keeps your star private **CONFIRMED**                                |
| **Submit**                                    | Click             | Hidden until the other side reviews or 14 days pass, then both published **CONFIRMED** |

### S28 + S34 · Notifications centre and Report

**Who:** Everyone. **Purpose:** stay informed; flag abuse.

| **Element**                                                            | **Click / input** | **What happens next**          |
|------------------------------------------------------------------------|-------------------|--------------------------------|
| Bell list grouped by day; click marks read                             | Click item        | Deep-links to the right screen |
| Report: reason (spam, contact details, offensive, scam, unsafe) + note | Submit            | Goes to A04 queue              |

## 14. Admin console

Airtasker doesn't show its internal tools, so this whole section is **DESIGNED** to support the confirmed policies above. Same web app, routes under /admin, only for staff accounts. Every admin action writes to the audit log with who, what, when and why.

| **Screen**             | **What it shows**                                                                                 | **Actions (buttons)**                                                                                         | **Role**           |
|------------------------|---------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------|--------------------|
| A01 Overview           | KPIs from section 7, money held now, queues with counts                                           | Click a tile → that queue                                                                                     | All staff          |
| A02 Users              | Search by name/phone/CNIC-last-4; profile, tasks, offers, reviews, flags, strikes, ledger balance | Warn · Limit (can't post/offer) · Suspend · Reactivate · Reset OTP · Add note                                 | Support, T&S       |
| A03 Tasks              | Any task with full event timeline (task_events), messages (read-only), money                      | Hide task · Edit category · Force-cancel with responsibility · Adjust price (needs written agreement in chat) | Support            |
| A04 Moderation queue   | Auto-flagged posts/offers/messages (contact details, lowball, keywords) + user reports            | Approve · Remove · Remove + warn · Escalate                                                                   | T&S                |
| A05 Verification queue | CNIC front/back (masked), selfie, name match score                                                | Approve badge · Reject with reason · Request re-upload                                                        | T&S                |
| A06 Cancellations      | Requests rejected or disputed about responsibility                                                | Set responsible party · Waive fee (extenuating circumstances)                                                 | Support            |
| A07 Disputes           | Both forms, evidence, chat, proposed splits, deadline timer                                       | Request more info · Decide split (Rs to Tasker / Rs refunded) · Close                                         | Dispute specialist |
| A08 Payments           | Ledger by task and by user, held balance, payouts due/sent/failed, refunds, trial balance check   | Retry payout · Hold payout (fraud) · Issue refund/credit (two-person approval above Rs 20,000)                | Finance            |
| A09 Config             | Categories (2 levels, Urdu names, price bands), fee_rules, tier thresholds, limits                | Edit (versioned; old tasks keep the rule they were created with)                                              | Super admin        |
| A10 Support tickets    | Tickets from "Contact us", linked to user and task                                                | Reply · Assign · Close                                                                                        | Support            |
| A11 Audit log          | Every admin action + every money movement                                                         | Filter, export CSV                                                                                            | Super admin        |

## 15. How your teammate's 5 UI screens fit in

The demo UI (Home, Services listing, My Booking, Provider dashboard, Admin panel) is a good visual base. It follows a "browse providers and book" model, while Airtasker's core is "post a task and get offers". Keep both, with post-task as the main path:

| **Teammate's screen**                                                | **Becomes**                    | **Changes needed**                                                                                                                                                                                                  |
|----------------------------------------------------------------------|--------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Home                                                                 | S01                            | Hero search should start **Post a task** (S10), not only search providers. Change "Pay into escrow" to "Pay protected". Keep bilingual hero.                                                                        |
| Services listing (provider cards, Book now)                          | S05 + "Find Taskers" directory | "Book now" becomes **Request a quote**: it opens S10 with that Tasker invited (Airtasker's exact behaviour). Remove fixed "Rs/visit" or label it "usually charges".                                                 |
| My Booking (tracker, Confirm work done, Raise a dispute)             | S15 + S16                      | Tracker steps → Assigned · Payment held · Payment requested · Released. "Confirm work done" → **Release payment**, enabled only after the Tasker requests payment. Add Message, Increase price, Reschedule, Cancel. |
| Provider dashboard (Accept/Decline requests, earnings, verification) | S24 + S22 + S19                | In Airtasker, Taskers don't accept bookings; they **make offers** on tasks. "New job requests" → "Tasks near you" (S19) + "Rebooking requests" (Make offer / Decline). Add tier card.                               |
| Admin panel (verifications, disputes, money held)                    | A01 + A05 + A07                | Matches well. Add Moderation (A04), Cancellations (A06), Payments/ledger (A08).                                                                                                                                     |

**Screens still missing from the demo:** S07 login/OTP, S10 post-a-task wizard, S12 offers list, S21 make offer, S27 messages, S29–S33 shared flows, S28 notifications, S17/S24 money pages.

# Part C: The engineering

Everything in Part C is **DESIGNED**: Airtasker doesn't publish its database or code. What we do know about its stack: a Ruby on Rails monolith with Kotlin microservices, a React/TypeScript web front end with some Node.js, Kotlin Multiplatform mobile apps, Stripe for payments, AWS and Kubernetes. Its offer ranking is a machine-learning model trained on which offers Customers picked. **CONFIRMED** (job ads and Airtasker blog). We keep your teammate's stack (Node.js/Express, PostgreSQL, Redis, Socket.IO, BullMQ). It is a sensible small-team version of the same shape.

## 16. State machines

Rule for developers: **status only changes through one function per entity**, for example transitionTask(taskId, event, actor). It checks the table below, writes the new status and inserts a row in task_events in the **same database transaction**. No other code is allowed to set status.

### 16.1 Task

| **From**             | **Event**                            | **To**          | **Who**                   | **Side effects**                                                               |
|----------------------|--------------------------------------|-----------------|---------------------------|--------------------------------------------------------------------------------|
| DRAFT                | post                                 | OPEN            | Owner                     | Set expires_at = due_date + 7 days; run alert matching; notify invited Taskers |
| OPEN                 | edit                                 | OPEN            | Owner                     | Notify Taskers with live offers                                                |
| OPEN                 | accept_offer (paid)                  | ASSIGNED        | Owner                     | Charge + hold; lock fees; other offers → NOT_SELECTED; open conversation       |
| OPEN                 | cancel                               | CANCELLED       | Owner                     | No money involved; offers → CLOSED                                             |
| OPEN                 | expire                               | EXPIRED         | System                    | Offers → CLOSED; email "Post a similar task"                                   |
| ASSIGNED             | request_payment                      | COMPLETED       | Tasker                    | Notify owner; start release reminders                                          |
| ASSIGNED             | cancellation_accepted / admin_cancel | CANCELLED       | Other side / admin        | Refund + fees by responsibility; completion stats                              |
| ASSIGNED / COMPLETED | open_dispute                         | DISPUTED        | Either                    | Freeze hold; block release                                                     |
| COMPLETED            | retract_payment_request              | ASSIGNED        | Admin (on Tasker request) | Re-enables Tasker price increase                                               |
| COMPLETED            | release                              | CLOSED          | Owner                     | Ledger release; payout queued; review window 14 days                           |
| DISPUTED             | decide (any payout to Tasker)        | CLOSED          | Admin                     | Split per decision                                                             |
| DISPUTED             | decide (full refund)                 | CANCELLED       | Admin                     | Refund                                                                         |
| DISPUTED             | lapse (no forms)                     | previous status | System                    | Hold unfrozen                                                                  |

Terminal states: **CLOSED, CANCELLED, EXPIRED**. Note there is **no automatic release** on Airtasker. A Customer who never releases is chased by Support. Dastras can add auto-release later (for example 72 hours after a payment request with no dispute) as a fee-rule setting.

### 16.2 Offer

| **From**          | **Event**                        | **To**       | **Notes**                                                                      |
|-------------------|----------------------------------|--------------|--------------------------------------------------------------------------------|
| n/a               | submit                           | PENDING      | One offer per Tasker per task (UNIQUE task_id + tasker_id)                     |
| PENDING           | update                           | PENDING      | New row in offer_revisions; ranking recomputed                                 |
| PENDING           | withdraw                         | WITHDRAWN    | Tasker only, task still OPEN                                                   |
| PENDING           | expiry time passes               | EXPIRED      | Can't be accepted; still shown, greyed                                         |
| EXPIRED           | tasker extends                   | PENDING      | Allowed any time, even after expiry **CONFIRMED**                              |
| PENDING           | owner accepts + payment succeeds | ACCEPTED     | Inside the accept transaction                                                  |
| PENDING / EXPIRED | another offer accepted           | NOT_SELECTED | Taskers aren't individually notified on Airtasker; we send a quiet in-app note |
| PENDING / EXPIRED | task cancelled or expired        | CLOSED       | n/a                                                                            |

### 16.3 Payment hold (one per task)

| **From**      | **Event**           | **To**                                       |
|---------------|---------------------|----------------------------------------------|
| n/a           | charge initiated    | PENDING                                      |
| PENDING       | provider confirms   | HELD                                         |
| PENDING       | provider fails      | FAILED (task stays OPEN, nothing assigned)   |
| HELD          | price increase paid | HELD (amount grows)                          |
| HELD          | dispute opened      | FROZEN                                       |
| HELD / FROZEN | release / decision  | RELEASED (then payout lines become PAID_OUT) |
| HELD / FROZEN | cancel / decision   | REFUNDED or SPLIT                            |

### 16.4 Cancellation request and who is responsible

States: PENDING → ACCEPTED \| REJECTED \| WITHDRAWN \| AUTO_ACCEPTED (48 h, **DESIGNED**). REJECTED → ESCALATED → RESOLVED by admin.

| **Reason code**                                | **Responsible**             | **Money result**                                                                                |
|------------------------------------------------|-----------------------------|-------------------------------------------------------------------------------------------------|
| customer_no_longer_needs                       | Customer                    | Refund price as credit; connection fee kept as cancellation fee                                 |
| customer_unavailable / customer_not_responding | Customer                    | Same as above                                                                                   |
| tasker_unavailable                             | Tasker                      | Full refund incl. fee; Tasker charged a fee equal to the connection fee, taken from next payout |
| tasker_not_responding                          | Tasker                      | Same as above **CONFIRMED** example                                                             |
| unsafe_or_illegal (extenuating)                | Nobody                      | Full refund; no fees; needs admin check                                                         |
| mutual_agreement                               | Chosen by admin if disputed | Default: treated as Customer-caused                                                             |

### 16.5 Other small state machines

| **Entity**           | **States**                                                                                                                    |
|----------------------|-------------------------------------------------------------------------------------------------------------------------------|
| Price change request | PENDING → APPROVED (paid) \| DECLINED \| WITHDRAWN. Customer-initiated increases skip PENDING (paid immediately).             |
| Reschedule request   | PENDING → ACCEPTED \| DECLINED \| WITHDRAWN                                                                                   |
| Dispute              | AWAITING_FORMS → UNDER_REVIEW → DECIDED → CLOSED; AWAITING_FORMS → LAPSED; any → ENDED_FOR_MISCONDUCT                         |
| Review               | HIDDEN (submitted) → PUBLISHED (other side reviewed, or 14 days passed)                                                       |
| Verification / badge | NOT_STARTED → SUBMITTED → APPROVED \| REJECTED; APPROVED → EXPIRED (police check after 12 months)                             |
| Account              | ACTIVE → WARNED → LIMITED → SUSPENDED → DEACTIVATED; user-initiated CLOSED. Every step has a reason and an appeal path (A02). |
| Rebooking request    | PENDING → OFFERED \| DECLINED \| AUTO_DECLINED (24 h)                                                                         |

## 17. Database design

PostgreSQL with the **PostGIS** extension for location. Money is stored as **BIGINT paisa** (Rs 1 = 100), never as floats. All ids are UUIDs. Every table has created_at, and mutable tables have updated_at.

| **Table**                                       | **Key columns**                                                                                                                                                                                                                                                                                                                                                                                                                 | **Notes**                                                |
|-------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|----------------------------------------------------------|
| users                                           | id, phone (unique), email, first_name, last_name, avatar_url, home_geo geography(Point), area_text, locale (en/ur), status, last_seen_at                                                                                                                                                                                                                                                                                        | One account = Customer and Tasker                        |
| tasker_profiles                                 | user_id (PK/FK), bio, skills text\[\], languages, transport, response_rate, payout_method_id, id_verified bool                                                                                                                                                                                                                                                                                                                  | Created at Tasker setup                                  |
| user_stats                                      | user_id, role (tasker/customer), rating_sum, rating_count, completion_rate, last20 jsonb, tasks_completed, category_counts jsonb                                                                                                                                                                                                                                                                                                | Updated by events; read by profile and ranking           |
| categories                                      | id, parent_id, slug, name_en, name_ur, budget_min, budget_max, active                                                                                                                                                                                                                                                                                                                                                           | Two levels                                               |
| tasks                                           | id, owner_id, category_id, title, details, date_type (on/before/flexible), due_date, time_of_day, is_online, address_text, area_text, geo geography(Point), budget, status, price_current, assigned_offer_id, tasker_id, connection_fee, tasker_fee_rate, fee_rule_version, is_private, is_rebooking, invited_tasker_id, offers_count, search_tsv tsvector, posted_at, assigned_at, payment_requested_at, closed_at, expires_at | Exact address only returned to owner and assigned Tasker |
| task_attachments                                | id, task_id, url, kind (photo/file/completion_proof), uploaded_by                                                                                                                                                                                                                                                                                                                                                               | n/a                                                      |
| task_questions                                  | id, task_id, author_id, parent_id, body, is_hidden                                                                                                                                                                                                                                                                                                                                                                              | Public Q&A; replies use parent_id                        |
| task_invites                                    | task_id, tasker_id, invited_at, responded_at                                                                                                                                                                                                                                                                                                                                                                                    | "Request a quote" + invite feature                       |
| offers                                          | id, task_id, tasker_id, amount, message, status, expires_at, rank_score, is_top, version                                                                                                                                                                                                                                                                                                                                        | UNIQUE(task_id, tasker_id)                               |
| offer_revisions                                 | id, offer_id, amount, message, created_at                                                                                                                                                                                                                                                                                                                                                                                       | History of updates                                       |
| conversations                                   | id, user_low, user_high (unique pair), last_message_at                                                                                                                                                                                                                                                                                                                                                                          | One thread per pair, across tasks                        |
| messages                                        | id, conversation_id, sender_id, task_id, kind (text/private_offer/rebook_request/system), body, payload jsonb, attachments, flagged, read_at                                                                                                                                                                                                                                                                                    | Private offer data lives in payload                      |
| contacts                                        | customer_id, tasker_id, completed_tasks, last_task_id                                                                                                                                                                                                                                                                                                                                                                           | Detects rebookings (repeat fee)                          |
| payment_methods                                 | id, user_id, provider, token, label, is_default                                                                                                                                                                                                                                                                                                                                                                                 | Never store raw card numbers                             |
| payments                                        | id, task_id, payer_id, purpose (task/price_increase/bonus/membership), amount, fee_amount, provider_ref, idempotency_key (unique), status                                                                                                                                                                                                                                                                                       | One row per charge                                       |
| payouts                                         | id, tasker_id, amount, method_id, status, provider_ref, scheduled_for, sent_at, failure_reason                                                                                                                                                                                                                                                                                                                                  | Batched daily                                            |
| refunds                                         | id, payment_id, amount, destination (credit/original), status                                                                                                                                                                                                                                                                                                                                                                   | n/a                                                      |
| ledger_accounts / ledger_entries / ledger_lines | see section 18                                                                                                                                                                                                                                                                                                                                                                                                                  | Append-only                                              |
| price_change_requests                           | id, task_id, requested_by, amount_add, reason, status, payment_id                                                                                                                                                                                                                                                                                                                                                               | Max 3 per task                                           |
| reschedule_requests                             | id, task_id, requested_by, new_date, time_of_day, note, status                                                                                                                                                                                                                                                                                                                                                                  | n/a                                                      |
| cancellation_requests                           | id, task_id, requested_by, reason_code, details, responsible, status, fee_amount, decided_by                                                                                                                                                                                                                                                                                                                                    | n/a                                                      |
| disputes / dispute_submissions                  | id, task_id, opened_by, status, forms_due_at, decision_to_tasker, decision_refund, decision_reason, decided_by / dispute_id, user_id, statement, proposed_to_tasker, evidence_urls                                                                                                                                                                                                                                              | n/a                                                      |
| reviews                                         | id, task_id, reviewer_id, reviewee_id, reviewee_role, stars, body, photos, published_at                                                                                                                                                                                                                                                                                                                                         | UNIQUE(task_id, reviewer_id)                             |
| verifications                                   | id, user_id, type (id/police/skill/licence), status, private_doc_urls, reviewer_id, expires_at                                                                                                                                                                                                                                                                                                                                  | Docs in a private bucket; CNIC shown masked              |
| fee_rules                                       | id, version, kind (connection_band/tier/repeat/cancellation/limits), params jsonb, effective_from                                                                                                                                                                                                                                                                                                                               | Tasks store the version they used                        |
| earnings_events                                 | tasker_id, task_id, amount, released_at                                                                                                                                                                                                                                                                                                                                                                                         | Feeds 30-day tier window                                 |
| task_alerts                                     | id, user_id, keywords text\[\], center geography, radius_km, mode (in_person/online/both), active                                                                                                                                                                                                                                                                                                                               | n/a                                                      |
| notifications / notification_prefs              | id, user_id, type, title, body, link, read_at / user_id, type, channel, enabled                                                                                                                                                                                                                                                                                                                                                 | n/a                                                      |
| reports / moderation_flags                      | id, reporter_id, target_type, target_id, reason, status / id, target_type, target_id, rule, excerpt, status, reviewed_by                                                                                                                                                                                                                                                                                                        | A04 queue                                                |
| account_actions                                 | id, user_id, action, reason, admin_id, until, appeal_status                                                                                                                                                                                                                                                                                                                                                                     | Warn/limit/suspend history                               |
| task_events                                     | id, task_id, actor_id, event, from_status, to_status, data jsonb, at                                                                                                                                                                                                                                                                                                                                                            | Audit of every transition                                |
| audit_log                                       | id, admin_id, action, target, before jsonb, after jsonb, reason, at                                                                                                                                                                                                                                                                                                                                                             | Every admin action                                       |
| idempotency_keys                                | key, user_id, request_hash, response jsonb, created_at                                                                                                                                                                                                                                                                                                                                                                          | For accept, pay, release, payout                         |
| memberships, support_tickets, refresh_tokens    | standard                                                                                                                                                                                                                                                                                                                                                                                                                        | refresh_tokens as in your teammate's design              |

### Indexes that matter

> CREATE INDEX tasks_geo_open ON tasks USING GIST (geo) WHERE status = 'OPEN';
>
> CREATE INDEX tasks_feed ON tasks (status, posted_at DESC, id DESC);
>
> CREATE INDEX tasks_search ON tasks USING GIN (search_tsv);
>
> CREATE INDEX tasks_title_trgm ON tasks USING GIN (title gin_trgm_ops); -- typo-tolerant search
>
> CREATE INDEX offers_task ON offers (task_id, rank_score DESC);
>
> CREATE INDEX earnings_window ON earnings_events (tasker_id, released_at DESC);
>
> CREATE INDEX msgs_thread ON messages (conversation_id, created_at DESC);
>
> CREATE INDEX notif_user ON notifications (user_id, read_at, created_at DESC);
>
> CREATE INDEX alerts_geo ON task_alerts USING GIST (center) WHERE active;

## 18. The money ledger (double-entry)

Never keep a single "balance" column that you add to and subtract from. Instead, every movement of money is an **entry** with two or more **lines** that add up to zero. A balance is the sum of an account's lines. This is how payment companies avoid losing money to bugs, and it makes disputes and audits easy.

| **Account**                                                 | **Type**  | **Meaning**                                                       |
|-------------------------------------------------------------|-----------|-------------------------------------------------------------------|
| cash_at_partner                                             | Asset     | Money sitting with the payment partner                            |
| task:{id}:held                                              | Liability | The Protected Payment for one task                                |
| task:{id}:fee_deferred                                      | Liability | Connection fee, not yet earned (refundable if the Tasker cancels) |
| customer:{id}:credit                                        | Liability | Credits owed to a Customer                                        |
| tasker:{id}:payable                                         | Liability | Money owed to a Tasker (can go negative for cancellation fees)    |
| revenue:connection / revenue:service / revenue:cancellation | Income    | What Dastras earns                                                |
| tax:payable                                                 | Liability | Sales tax on our fees (ICT 15%), when we go live                  |

Example: Rs 3,000 job, Rs 149 connection fee, Tasker on a 10% service fee. Debits (+) and credits (−) in each entry sum to zero:

> 1\) Accept & pay (Rs 3,149) cash_at_partner +3,149 \| task:held −3,000 \| task:fee_deferred −149
>
> 2\) Release task:held +3,000 \| tasker:payable −2,700 \| revenue:service −300
>
> task:fee_deferred +149 \| revenue:connection −149
>
> 3\) Payout tasker:payable +2,700 \| cash_at_partner −2,700
>
> Cancel, Customer responsible: task:held +3,000 \| customer:credit −3,000
>
> task:fee_deferred +149 \| revenue:cancellation −149
>
> Cancel, Tasker responsible: task:held +3,000 \| task:fee_deferred +149 \| customer:credit −3,149
>
> tasker:payable +149 \| revenue:cancellation −149 (from next payout)
>
> Dispute split (Rs 2,000 / Rs 1,000 back):
>
> task:held +3,000 \| tasker:payable −1,800 \| revenue:service −200
>
> customer:credit −1,000 (+ fee → revenue:connection)
>
> **Ledger rules**
>
> 1\. Lines are **insert-only**. Mistakes are fixed with a reversing entry, never an UPDATE.
>
> 2\. Each entry has an idempotency_key (e.g. release:{taskId}), so a double click or retry can't pay twice.
>
> 3\. A nightly check confirms all lines sum to zero and that cash_at_partner matches the partner's statement (reconciliation).
>
> 4\. For the demo, "cash_at_partner" is a mock wallet. Plugging in a real licensed partner later changes only the payment adapter, not the ledger.

## 19. Algorithms and data structures

### 19.1 Connection fee lookup

**Data structure:** a sorted array of band lower limits, loaded from fee_rules and cached in memory. **Algorithm:** binary search, O(log n).

> bands = \[(0, 99), (1500, 149), (5000, 199)\] // (min task price in Rs, fee in Rs), sorted
>
> function connectionFee(price, user):
>
> if user.hasActiveMembership: return 0
>
> if isRebooking(customer, tasker): return REBOOK_FLAT_FEE
>
> i = upperBound(bands.min, price) - 1 // last band whose min \<= price
>
> return bands\[i\].fee // fixed at assignment; never recalculated

### 19.2 Tier and service fee

**Data structure:** a sliding 30-day window of released earnings per Tasker. Use either an SQL SUM on the earnings_window index, or a Redis sorted set per Tasker (score = release time, member = payout id). Old members are trimmed with ZREMRANGEBYSCORE.

> function serviceRate(tasker, offerAmount, customer):
>
> if isRebooking(customer, tasker): return REPEAT_RATE // Airtasker: 1.9%
>
> earned = sum(earnings_events where tasker = t and released_at \> now - 30 days)
>
> projected = earned + offerAmount // offer counts toward tier
>
> tier = highest tier where projected \>= tier.minEarnings
>
> and completionRatingLast20(tasker) \>= tier.minCompletion
>
> return tier.rate
>
> on accept_offer: task.tasker_fee_rate = serviceRate(...) // LOCKED for this task
>
> on price_increase: fee = increase \* task.tasker_fee_rate // same locked rate

### 19.3 Offer ranking ("Top Offer")

Airtasker ranks offers with an ML model trained on the offers Customers actually chose. It has published the factors: price within a reasonable range of the budget, ratings, completed tasks without Tasker-caused cancellations, experience in the same category, trust (verified badges, no guideline breaches), response time and rebookings. It says cheap offers are **not** automatically ranked higher, and new Taskers still get a chance. **CONFIRMED**. With no training data yet, we use a weighted score with the same factors. **DESIGNED**

> function offerScore(offer, task):
>
> p = priceFit(offer.amount, task.budget, categoryMedian) // 1.0 near budget/median,
>
> // falls off when far above OR far below
>
> r = bayesRating(t) / 5 // (C\*m + sum) / (C + n), C=5, m=4.0 (your teammate's formula)
>
> c = completionRateLast20(t) // 0..1, prior 0.9 when fewer than 5 tasks
>
> exp = min(1, log(1 + tasksInCategory(t)) / log(21))
>
> tr = 0.5\*idVerified + 0.3\*policeBadge + 0.2\*(noBreaches90d)
>
> rs = responseScore(t) // share of messages answered within 30 min
>
> rb = min(1, rebookings(t) / 10)
>
> s = 0.25\*p + 0.20\*r + 0.15\*c + 0.12\*exp + 0.12\*tr + 0.10\*rs + 0.06\*rb
>
> if t.isNew (\< 3 tasks): s += 0.05 // cold-start boost so newcomers can win
>
> return s
>
> Top Offer = highest score among PENDING, unexpired offers (only shown when there are 2+ offers)
>
> Store: offers.rank_score in Postgres + Redis ZADD task:{id}:offers score offerId for live re-sorting

**Change from the current backend:** your teammate's Best Match gives price 40% and rewards the cheapest bid. That pushes prices down and punishes good workers, which is exactly what Airtasker says it avoids. Use price **fit** instead. Later, log every (offers shown, offer chosen) pair; that becomes the training data for a real model.

### 19.4 Completion rate and rating

> completionRate(user, role):
>
> last20 = last 20 tasks where user was assigned (role)
>
> bad = count(last20 where status = CANCELLED and responsible = user)
>
> return (len(last20) - bad) / len(last20) // show publicly only if assigned \>= 5
>
> displayRating = rating_sum / rating_count // shown to users (plain average, like Airtasker)
>
> rankingRating = (5\*4.0 + rating_sum) / (5 + rating_count) // Bayesian, used only for ranking

### 19.5 Accepting an offer (the most important transaction)

Two things must never happen: two Taskers assigned to the same task, or a Customer charged twice. Use a row lock and an idempotency key.

> POST /tasks/:id/accept { offerId } header Idempotency-Key: K
>
> if idempotency_keys has K: return stored response
>
> BEGIN
>
> task = SELECT \* FROM tasks WHERE id = :id FOR UPDATE
>
> offer = SELECT \* FROM offers WHERE id = :offerId FOR UPDATE
>
> assert task.owner = me, task.status = OPEN, offer.task = task, offer.status = PENDING,
>
> offer.expires_at is null or \> now
>
> fee = connectionFee(offer.amount, me); rate = serviceRate(tasker, offer.amount, me)
>
> pay = paymentAdapter.charge(me, offer.amount + fee, key = "accept:" + task.id)
>
> if pay.failed: ROLLBACK; return 402
>
> ledger.post("accept:" + task.id, \[...entry 1 from section 18...\])
>
> UPDATE tasks SET status=ASSIGNED, tasker_id, price_current=offer.amount,
>
> connection_fee=fee, tasker_fee_rate=rate, assigned_at=now
>
> UPDATE offers SET status=ACCEPTED WHERE id=offer.id
>
> UPDATE offers SET status=NOT_SELECTED WHERE task_id=task.id AND id\<\>offer.id AND status IN (PENDING,EXPIRED)
>
> INSERT task_events(...); INSERT outbox(event="task.assigned")
>
> COMMIT
>
> store response under K; workers read outbox → notifications, open chat, cancel expiry jobs

### 19.6 Task alerts matching

When a task is posted, find every Tasker whose alert matches, fast. **Data structure:** an **inverted index** from keyword to alert ids (Redis sets alert:kw:{word}), plus each alert's centre and radius. Smart alerts also match on categories the Tasker offered on before (Airtasker does this from past behaviour). **CONFIRMED** (behaviour), **DESIGNED** (method)

> on task.posted(task):
>
> words = stem(tokenize(task.title + " " + task.category.name)) // lowercase, drop stop-words
>
> candidates = UNION(SMEMBERS alert:kw:w for w in words) ∪ SMEMBERS alert:cat:{task.category}
>
> for a in candidates:
>
> if a.mode mismatches task.is_online: skip
>
> if !task.is_online and haversine(a.center, task.geo) \> a.radius_km: skip
>
> if a.user = task.owner or rateLimited(a.user, "alert", 20 per day): skip
>
> enqueue notify(a.user, "New task: " + task.title) // dedupe key alert:{user}:{task}

### 19.7 Browse feed, map and search

> SELECT id, title, area_text, budget, due_date, offers_count, ST_Distance(geo, :me) AS dist
>
> FROM tasks
>
> WHERE status = 'OPEN' -- or include ASSIGNED if filter off
>
> AND (is_online OR ST_DWithin(geo, :me, :radius_m))
>
> AND (:q IS NULL OR search_tsv @@ websearch_to_tsquery('simple', :q))
>
> AND budget BETWEEN :min AND :max AND category_id = ANY(:cats)
>
> AND (posted_at, id) \< (:cursor_time, :cursor_id) -- keyset pagination, no OFFSET
>
> ORDER BY posted_at DESC, id DESC LIMIT 20;

Map view: group pins by **geohash** prefix (shorter prefix when zoomed out) so 5,000 tasks become a few dozen clusters. Use the simple text-search config plus trigram matching, because users will mix English and Roman Urdu ("nalka theek karna").

### 19.8 Contact-detail and lowball moderation

> function scan(text, taskStatus):
>
> t = normalize(text) // Urdu digits → 0-9, "zero/teen/char..." words → digits,
>
> // remove spaces, dots, dashes between digits, lowercase
>
> hits = \[\]
>
> if t matches /(\\?92\|0)3\d{9}/ hits += "pk_mobile"
>
> if t matches /\[\w.+-\]+@\[\w-\]+\\\[\w.\]+/ hits += "email"
>
> if t matches /(https?:\\\\\|www\\\|wa\\me\|whatsapp\|insta\|fb\\com)/ hits += "link"
>
> if hits and (context is question/offer/task OR taskStatus = OPEN):
>
> mask the match with "\[hidden\]", save original, create moderation_flag
>
> return hits
>
> lowball offer: block if amount \< 0.5 \* task.budget AND amount \< p10(category, city)
>
> → "This offer looks too low. Please enter a fair total price."
>
> lowball task: budget \< category.budget_min → task posted but queued in A04 for review

This replaces the current backend rule that rejects any bid outside 50–200% of the category band. Airtasker only blocks offers that are **too low**. A high offer is the Customer's choice to accept or not.

### 19.9 Budget suggestion

> suggest(category, city):
>
> prices = accepted offer amounts, same category + city, last 90 days
>
> if count(prices) \>= 20: return (p25, median, p75) // percentile_cont in SQL
>
> else: return (category.budget_min, mid, category.budget_max) // cold start

### 19.10 Notification fan-out and rate limits

Every event writes one row to an **outbox** table inside its transaction. A worker reads the outbox and, for each recipient, checks notification_prefs and a **token bucket** in Redis (e.g. max 1 SMS per user per 10 minutes, except OTP and payment). It then sends in-app (Socket.IO + DB row), web push, email or SMS. A dedupe key ({type}:{user}:{object}) stops double sends when a job retries.

## 20. Timers and background jobs

Use **BullMQ delayed jobs** with a deterministic job id (e.g. task-expire:{taskId}), so rescheduling replaces the old job. Every handler first re-reads the current state and does nothing if it no longer applies. A nightly "sweeper" cron catches anything a lost job missed.

| **Job**                  | **Fires at**                     | **Does**                                    | **Label**             |
|--------------------------|----------------------------------|---------------------------------------------|-----------------------|
| task.expire              | due_date + 7 days                | OPEN → EXPIRED; email "post a similar task" | CONFIRMED rule        |
| offer.expiry_reminder    | offer.expires_at − 1 h           | Remind Customer                             | CONFIRMED             |
| offer.expire             | offer.expires_at                 | PENDING → EXPIRED                           | CONFIRMED             |
| release.reminder         | payment requested + 24 h, + 48 h | Nudge Customer to release                   | DESIGNED              |
| release.escalate         | payment requested + 96 h         | Open support ticket (A10) to chase Customer | CONFIRMED process     |
| cancellation.auto_accept | request + 48 h                   | Unanswered request accepted                 | DESIGNED              |
| dispute.forms_due        | opened + 72 h                    | Lapse if no forms, else move to review      | DESIGNED              |
| dispute.sla              | review start + 14 days           | Alert admins if not decided                 | CONFIRMED timeframe   |
| review.publish           | release + 14 days                | Publish any hidden reviews; close window    | CONFIRMED             |
| rebook.auto_decline      | request + 24 h                   | Auto-decline; lowers response rate          | CONFIRMED             |
| payout.batch             | daily 10:00                      | Pay all positive tasker:payable balances    | DESIGNED              |
| badge.expire             | expires_at                       | Remove badge, ask to renew                  | CONFIRMED (12 months) |
| ledger.reconcile         | nightly                          | Sum-to-zero + partner statement check       | DESIGNED              |

## 21. Notifications matrix

| **Event**                                      | **Sent to**      | **Channels**                 | **Message (short)**                               |
|------------------------------------------------|------------------|------------------------------|---------------------------------------------------|
| OTP requested                                  | User             | SMS                          | Your Dastras code is 123456                       |
| Task posted                                    | Owner            | In-app, email                | Your task is live                                 |
| Alert match                                    | Matching Taskers | Push, email                  | New task near you: {title}                        |
| Invited to offer / Request a quote             | Invited Tasker   | Push, SMS                    | {name} wants your offer on {title}                |
| Question asked / answered                      | Owner / asker    | In-app, push                 | New question on {title}                           |
| New offer / offer updated                      | Owner            | In-app, push                 | {name} offered Rs {amount}                        |
| Offer expiring (1 h)                           | Owner            | Push, email                  | An offer on {title} expires soon                  |
| Offer accepted                                 | Tasker           | Push, SMS, email             | You're assigned! Message {customer}               |
| Task assigned to someone else                  | Other offerers   | In-app                       | {title} has been assigned                         |
| New private message                            | Recipient        | In-app, push (batched 2 min) | {name}: {preview}                                 |
| Price increase requested / approved / declined | Other side       | In-app, push                 | Rs {x} increase requested                         |
| Reschedule requested / answered                | Other side       | In-app, push                 | New date proposed                                 |
| Payment requested                              | Owner            | Push, SMS, email             | {name} finished {title}. Release payment?         |
| Release reminder                               | Owner            | Push, email                  | Please release payment for {title}                |
| Payment released                               | Tasker           | Push, SMS                    | Rs {net} is on its way                            |
| Payout sent / failed                           | Tasker           | SMS, email                   | Payout of Rs {x} sent / check your payout details |
| Cancellation requested / decided               | Other side       | In-app, push, email          | {name} asked to cancel {title}                    |
| Dispute opened / decided                       | Both             | Email, in-app                | Dispute update for {title}                        |
| Review received / published                    | Reviewee         | In-app                       | You got a new review                              |
| Badge approved / rejected                      | User             | In-app, email                | Your ID is verified                               |
| Account warned / limited                       | User             | Email, in-app                | Action on your account (with appeal link)         |

## 22. Architecture and API endpoints

| **Layer**              | **Choice**                                                           | **Why**                                                                                                                                                                      |
|------------------------|----------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Web front end          | Next.js (React) + Tailwind, English/Urdu with RTL support            | Server rendering for public task/profile pages (SEO); one codebase for mobile web and desktop                                                                                |
| API                    | Node.js + Express, modular monolith                                  | Your teammate's choice; modules: auth, users, tasks, offers, questions, messaging, payments+ledger, reviews, trust (verification + moderation), notifications, alerts, admin |
| Database               | PostgreSQL + PostGIS + pg_trgm                                       | Transactions for money; geo and text search built in                                                                                                                         |
| Cache / realtime state | Redis                                                                | OTP TTL, rate limits, alert inverted index, offer sorted sets, Socket.IO adapter                                                                                             |
| Jobs                   | BullMQ + outbox table                                                | Timers in section 20; reliable event delivery                                                                                                                                |
| Realtime               | Socket.IO rooms: user:{id}, task:{id}, conversation:{id}             | Chat, live offers, status updates                                                                                                                                            |
| Files                  | Cloudinary (public photos) + private bucket (CNIC, dispute evidence) | Sensitive docs never public                                                                                                                                                  |
| Payments               | PaymentAdapter interface: MockWallet now; licensed partner later     | Ledger stays the same                                                                                                                                                        |
| SMS / maps             | Local SMS gateway; Google Maps or OpenStreetMap                      | OTP and alerts; address + distance                                                                                                                                           |

### API endpoints (prefix /api/v1)

| **Group**                 | **Endpoints**                                                                                                                                                                                                                                                                             |
|---------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Auth                      | POST /auth/otp/send · POST /auth/otp/verify · POST /auth/refresh · POST /auth/logout                                                                                                                                                                                                      |
| Me / users                | GET/PATCH /me · GET /users/:id (public profile) · GET /users/:id/reviews?role= · POST /me/tasker-setup · GET/PUT /me/notification-prefs · DELETE /me                                                                                                                                      |
| Categories                | GET /categories · GET /categories/:id/price-suggestion?city=                                                                                                                                                                                                                              |
| Tasks                     | POST /tasks (draft) · POST /tasks/:id/post · GET /tasks (feed: q, lat, lng, radius, cats, min, max, online, sort, cursor) · GET /tasks/:id · PATCH /tasks/:id · POST /tasks/:id/cancel · POST /tasks/:id/similar · POST /tasks/:id/attachments · GET /me/tasks?role=&status=              |
| Questions                 | GET/POST /tasks/:id/questions · POST /questions/:id/replies · DELETE /questions/:id                                                                                                                                                                                                       |
| Invites                   | POST /tasks/:id/invites { taskerId } · GET /tasks/:id/recommended-taskers                                                                                                                                                                                                                 |
| Offers                    | POST /tasks/:id/offers · PATCH /offers/:id · POST /offers/:id/withdraw · GET /tasks/:id/offers (ranked) · GET /me/offers?status=                                                                                                                                                          |
| Assignment and money      | POST /tasks/:id/accept { offerId } · POST /tasks/:id/request-payment · POST /tasks/:id/release { bonus } · GET /tasks/:id/receipt · GET /me/payments · GET /me/earnings · GET /me/payouts · POST /me/credits/withdraw                                                                     |
| Changes                   | POST /tasks/:id/price-increases · POST /price-increases/:id/approve\|decline\|withdraw · POST /tasks/:id/reschedules · POST /reschedules/:id/accept\|decline                                                                                                                              |
| Cancellation and disputes | POST /tasks/:id/cancellations · POST /cancellations/:id/accept\|reject\|withdraw · POST /tasks/:id/disputes · POST /disputes/:id/submission · GET /disputes/:id                                                                                                                           |
| Messages                  | GET /conversations · GET /conversations/:id/messages?cursor= · POST /conversations/:id/messages · POST /conversations/:id/private-offer · POST /private-offers/:id/accept · POST /conversations/:id/rebook-request                                                                        |
| Reviews                   | POST /tasks/:id/reviews                                                                                                                                                                                                                                                                   |
| Trust                     | POST /verifications · GET /me/verifications · POST /reports                                                                                                                                                                                                                               |
| Alerts and notifications  | GET/POST/DELETE /me/task-alerts · GET /notifications · POST /notifications/read                                                                                                                                                                                                           |
| Admin                     | GET /admin/overview · /admin/users (+ /:id/actions) · /admin/tasks · /admin/moderation (+ approve/remove) · /admin/verifications (+ approve/reject) · /admin/cancellations · /admin/disputes (+ decide) · /admin/ledger · /admin/payouts (+ retry/hold) · /admin/fee-rules · /admin/audit |

# Part D: Pakistan and the build plan

## 23. Pakistan changes (only what must change)

| **Airtasker**                                         | **Dastras**                                                                                                      | **Why**                                                                      |
|-------------------------------------------------------|------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------|
| Email/Google login                                    | Phone OTP first (+92)                                                                                            | How people sign up in Pakistan **PK**                                        |
| Card payments, Stripe                                 | Mock wallet in demo; later a licensed partner (wallets, Raast, cards)                                            | Stripe not available; licensing **PK**                                       |
| "Escrow"                                              | "Protected Payment, held by a licensed payment partner"                                                          | SBP 2023 EMI rules **PK**                                                    |
| Digital iD + police check                             | CNIC + selfie check (manual in A05 for now), police character certificate upload, NAVTTC skill certificate badge | Local documents **PK**                                                       |
| A\$ fee bands                                         | Connection fee Rs 99 (under Rs 1,500), Rs 149 (Rs 1,500–4,999), Rs 199 (Rs 5,000+)                               | Defaults; change in fee_rules                                                |
| Tiers 20 / 18.5 / 14.9 / 12.5%                        | Default 10 / 9 / 8 / 7% at Rs 0 / 30k / 75k / 150k in 30 days; repeat 3%                                         | Defaults; your teammate's 15/12/10/8 also works: it's just rows in fee_rules |
| English UI                                            | English + Urdu (RTL), Roman Urdu search                                                                          | Reach **PK**                                                                 |
| Exact address after assignment                        | Same, plus masked calling so personal numbers stay private                                                       | Safety, leakage **PK**                                                       |
| Materials outside the offer, reimbursed with receipts | Same for the clone. Later: itemised materials line in the price-increase flow with 0% fee                        | Dastras extra, plugs into S29                                                |

> **Where the Dastras extras plug in later**
>
> **Itemised quotes:** extra field on offers (labour / materials lines) → S21 and the offer card.
>
> **Fair Price Band:** the budget suggestion (19.9) shown to both sides on S10 and S21.
>
> **Job Card guarantee:** a document generated at CLOSED from task_events + reviews.
>
> **Kaam Score:** a new user_stats field computed from completion rate, ratings and on-platform history; used by ranking (19.3) and later by finance partners.

## 24. Changes to the current backend handoff

Your teammate's backend is a solid base. These are the changes needed to make it behave like Airtasker:

| **Current design**                                                  | **Change to**                                                                                             | **Reason**                                                              |
|---------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------|
| Bidding window 30 min (10 if urgent), then auto-assign/expire       | Task stays OPEN until assigned, cancelled, or 7 days after due date. Optional offer expiry 4 h–7 days     | Airtasker behaviour                                                     |
| Statuses OPEN, BIDDING, ASSIGNED, IN_PROGRESS, COMPLETED, REVIEWED… | DRAFT, OPEN, ASSIGNED, COMPLETED (= payment requested), CLOSED (= released), CANCELLED, EXPIRED, DISPUTED | Matches money states; reviews are separate                              |
| Best Match: 40% price (cheapest wins)                               | Ranking in 19.3 (price fit, not cheapest)                                                                 | Avoids a race to the bottom                                             |
| Levels set commission 15/12/10/8% by job count                      | Tiers by 30-day earnings + completion in last 20, locked at assignment                                    | Airtasker model; numbers are config                                     |
| Bids outside 50–200% band rejected                                  | Block only unusually low offers; flag low budgets                                                         | Airtasker behaviour                                                     |
| New providers limited to 5 bids/day                                 | No small cap; anti-spam limit only (e.g. 30/day) + cold-start ranking boost                               | Airtasker says new Taskers need about 15 offers to win their first task |
| 3 strikes in 30 days = auto 7-day suspension                        | Warn → limit → suspend, decided by staff with reasons and an appeal                                       | Fairness; matches "limited or deactivated" policy                       |
| Payment on completion / cash allowed                                | Pay at assignment into Protected Payment; no cash                                                         | Airtasker Pay; and fees can't be collected from cash                    |
| No dispute, cancellation-request, price-change tables               | Add tables in section 17                                                                                  | Core flows                                                              |
| payments table holds balances                                       | Double-entry ledger (section 18)                                                                          | Correct money                                                           |

## 25. Build order: what to ship by 28 November

Two days is not enough for everything above. Build the **core loop** properly and fake nothing in it. Everything else can be shown as designed screens.

### Must work live in the demo (core loop)

- Phone OTP login (S07) with a test OTP mode for judges

- Post a task wizard (S10) with photos and budget suggestion

- Browse tasks list + filters (S19) and task page with public questions (S20)

- Make / update / withdraw offer (S21) with "You'll receive Rs X"

- Offers list with Top Offer (S12) and Tasker profile (S05/S13)

- Accept & pay into Protected Payment with mock wallet + ledger (S14, algorithm 19.5)

- Private messages in real time (S27)

- Request payment → Release payment → reviews (S23, S16, S33)

- Contact-detail masking (19.8) — easy to show judges and very convincing

- Admin: overview, verification queue, disputes, ledger view (A01, A05, A07, A08)

### Show as working screens with simpler logic

- Price increase, reschedule and cancellation requests (S29–S31): buttons and states, fees calculated

- Dispute form and admin decision (S32/A07)

- Tier card on Tasker dashboard (S24)

- Task alerts (in-app only)

### After the hackathon

- Real licensed payment partner and payouts

- CNIC verification provider, police certificate check

- Map view with clustering, smart alerts, ML ranking

- Memberships, business accounts, insurance partner

- Dastras extras (itemised quotes, Fair Price Band, Job Card, Kaam Score)

> **Demo script that proves it's a real marketplace (about 90 seconds)**
>
> 1\. Customer posts "Fix leaking kitchen tap", budget Rs 2,500. 2. Two Tasker accounts (second browser) make offers; one types a phone number and it turns into \[hidden\]. 3. Customer sees Top Offer, accepts, pays Rs 2,649 → status Assigned, money shown as Protected. 4. Chat. 5. Tasker requests payment; Customer releases. 6. Admin ledger shows Rs 2,250 to Tasker, Rs 399 to Dastras, and every line sums to zero.

# Sources

Airtasker help centre, blog and fee pages (read November 2026), Airtasker ASX filings and job ads:

- [Tasker tiers / tiered pricing (AU fee %, thresholds)](https://www.airtasker.com/tiered-pricing/web-view)

- [Tasker tiers help article (completion rating, 11.90%)](https://support.airtasker.com/hc/en-au/articles/900003895046)

- [Connection fee (AU table)](https://support.airtasker.com/hc/en-au/articles/360031769372)

- [Connection fee (US)](https://support.airtasker.com/hc/en-us/articles/360031769372-What-is-the-connection-fee)

- [Customer membership (A\$89/year)](https://www.airtasker.com/au/lp/airtasker-membership/)

- [Business membership](https://www.airtasker.com/au/lp/business-membership/)

- [Cancellation policy / Accountability Framework (AU)](https://www.airtasker.com/au/cancellation-policy)

- [Cancellation policy for Taskers (1.9% repeat fee)](https://support.airtasker.com/hc/en-ie/articles/23418633460505-What-is-the-Cancellation-policy-for-Taskers)

- [Cancellation policy update (Aug 2023)](https://airtasker.com/blog/?p=43517)

- [How do I get paid](https://support.airtasker.com/hc/en-au/articles/360024521771-How-do-I-get-paid-)

- [When will I get paid](https://support.airtasker.com/hc/en-us/articles/205276334-When-will-I-get-paid)

- [Customer hasn't released payment](https://support.airtasker.com/hc/en-au/articles/360001417847)

- [Why can't I release payment](https://support.airtasker.com/hc/en-au/articles/24932125831321-My-task-is-done-Why-can-t-I-release-the-payment)

- [ID verification before payout](https://support.airtasker.com/hc/en-au/articles/115012247667)

- [Increasing the task price (limits)](https://www.airtasker.com/blog/new-feature-increasing-task-price/)

- [Making changes to tasks (decrease, reschedule)](https://support.airtasker.com/hc/en-gb/articles/360021208552-What-is-everything-I-need-to-know-about-making-changes-to-tasks)

- [Price increase after payment request](https://support.airtasker.com/hc/en-au/articles/4414559014553-I-requested-payment-can-I-still-increase-the-task-price)

- [Dispute process](https://support.airtasker.com/hc/en-gb/articles/360001291168-What-is-Airtasker-s-dispute-process)

- [Dispute stage 2 (14-day timeframe)](https://support.airtasker.com/hc/en-au/articles/21648333937177)

- [How reviews work](https://support.airtasker.com/hc/en-au/articles/227072627-How-do-reviews-work)

- [Completion rates](https://support.airtasker.com/hc/en-au/articles/225875007)

- [Feature Hub Q3 2025 (ranking factors, last-20 completion)](https://www.airtasker.com/blog/?p=47270)

- [How the offer ranking system works](https://www.airtasker.com/blog/offer-ranking-system/)

- [Rebooking requests (Jan 2026)](https://www.airtasker.com/blog/?p=47478)

- [Rebook a Tasker (Contacts, private offers)](https://support.airtasker.com/hc/en-au/articles/4418984339225-Can-I-rebook-a-Tasker)

- [Request a quote from a specific Tasker](https://support.airtasker.com/hc/en-au/articles/200956010-Can-I-ask-a-specific-tasker-to-work-on-my-task)

- [Everything about making an offer](https://support.airtasker.com/hc/en-au/articles/360020896011-Everything-Taskers-should-know-about-making-an-offer)

- [Deciding what price to offer (lowball block)](https://support.airtasker.com/hc/en-us/articles/360020895651-How-should-I-decide-what-price-to-offer)

- [Payment guidelines (full-amount offers, no cash)](https://support.airtasker.com/hc/en-au/articles/224861347)

- [Offer expiry (customer view)](https://support.airtasker.com/hc/en-au/articles/43591656290841-Why-is-there-an-expiry-time-on-my-offers)

- [Offer expiry (Tasker view)](https://support.airtasker.com/hc/en-au/articles/48874023218713-Why-am-I-being-asked-to-set-an-expiry-time-on-my-offer)

- [Expired tasks](https://support.airtasker.com/hc/en-us/articles/200956040-What-should-I-do-with-expired-tasks)

- [How to post a task](https://support.airtasker.com/hc/en-au/articles/202427844-How-do-I-post-a-task)

- [Task alerts](https://support.airtasker.com/hc/en-au/articles/360015124312-How-do-I-set-up-task-alerts)

- [Badges](https://support.airtasker.com/hc/en-gb/articles/360001621807)

- [Police check badge (A\$39, 12 months)](https://support.airtasker.com/hc/en-au/articles/234693667)

- [How it works (insurance by Chubb)](https://airtasker.com/au/how-it-works)

- [FY26 results (ASX, 26 Aug 2026)](https://bulletin.webull.com/qbd/announcement/20260826/499500381/09acc31376e150e92d7a425d9f6e2ba9.pdf)

- [FY25 results (ASX, 28 Aug 2025)](https://announcements.asx.com.au/asxpdf/20250828/pdf/06nhm909bp30th.pdf)

- [FY25 results presentation (business model slide)](https://announcements.asx.com.au/asxpdf/20250828/pdf/06nhmfx0213wjz.pdf)

- [Airtasker job ad: Android (Kotlin Multiplatform, BFF, Rails monolith)](https://arc.dev/remote-jobs/j/airtasker-senior-software-engineer-android-n8wm73i3q4)

- [Airtasker job ad: React/Node](https://arc.dev/remote-jobs/j/airtasker-senior-software-engineer-react-n8woc9wpnu)

- [Airtasker job ad: Rails (Sidekiq, gRPC, Kubernetes, AWS)](https://empllo.com/jobs/view/airtasker-senior-software-engineer-ruby-4039094)
