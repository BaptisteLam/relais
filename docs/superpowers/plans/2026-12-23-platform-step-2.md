# Platform Step 2 Implementation Plan: money and teams

**Goal:** A Stripe subscription (test mode only) really changes an account's limits, and a Team owner can invite people.

**Architecture:** Stripe hosts payment, plan changes, cards and invoices. A signed webhook tells Relais that something changed; Relais then reads the subscription back from Stripe and stores the result on the account. Team members work on the owner's projects under the owner's limits.

**Spec:** `docs/superpowers/specs/2026-12-23-platform-design.md`

## Decisions (Claude's calls)

- Only `sk_test_` / `rk_test_` keys are accepted by the server and the setup script. Live payments need a registered business first.
- The plan changes only after a webhook with a valid signature. The return page from Stripe changes nothing.
- Webhooks can arrive late or out of order, so their content is not trusted for state: the current subscription is fetched, and an older read never overwrites a newer one.
- `past_due` keeps the plan while Stripe retries the card. `unpaid`, `paused` and `canceled` fall back to Free.
- Upgrades are invoiced at once, prorated. Cancelling takes effect at the end of the paid period.
- After a downgrade, projects stay but no new one can be created; history shortens to the new plan; members lose access until Team is back.
- Deleting an account cancels its subscription first. If Stripe doesn't answer, nothing is deleted. Stripe keeps past invoices.
- Invites are single-use links valid for 7 days, stored as hashes. The token sits in the URL fragment, so it never reaches server logs.
- Members can work on projects. Only the owner creates or deletes projects, pays and invites. Ten people, owner included.
- AI diagnoses on real projects come with step 3. The pricing page says so.

## Tasks

- [x] Schema, plans, subscription reading, members and invites, with tests (`migrations/0002_billing.sql`, `src/core/subscription.ts`, `worker/db.ts`)
- [x] Stripe server side and setup script (`worker/billing.ts`, `worker/team.ts`, `scripts/stripe.ts`)
- [x] Screens: pricing, billing, team, join, account
- [x] End to end against a simulated Stripe (`evals/billing.ts`), then every existing check
- [ ] A real test-mode payment, once the owner has added a Stripe test key

## Review focus

- Forged, unsigned or replayed webhook: refused, plan unchanged.
- Two parallel webhooks: the newest read wins.
- One invite used by two people at once: one gets in.
- A removed member or a lapsed Team plan: 404 on every project route.
- Buying twice: an account with a subscription is sent to the portal, not to a second checkout.
