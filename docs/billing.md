# TRIAD billing design

Status date: 2026-12-16. **Billing is designed, not live.** There
are no Stripe keys, no checkout, no charges, and no paywall in the
running app. The `billing` feature flag defaults off, paid plans
seed inactive in the database, and this document is the design a
launch would implement and validate.

## Pricing hypotheses, validation required

| Plan | Price hypothesis | Intended entitlements |
| --- | ---: | --- |
| Free | $0 | 10 verdicts/day, 1 watchlist, polling alerts |
| Pro | $19/month | Unlimited verdicts, 10 watchlists, polling alerts, reports |
| Advanced | $49/month | Unlimited watchlists, webhook alerts, reports, API access |
| Teams | $149/month | Advanced plus 5 seats, shared watchlists |

These numbers are **hypotheses requiring validation**, not claims:
no willingness-to-pay evidence exists yet, Centaur commercial-use
terms for a paid product are unconfirmed (docs/data-governance.md),
and the entitlement boundaries are guesses about where value sits.
Validation path before launch: user interviews with active
traders and alpha groups, a pricing page test with honest
"join the waitlist" capture (no fake checkout), and Centaur terms
confirmation. If validation moves the numbers, the seeded
`subscription_plans` rows change before activation; they are
inactive precisely so nobody can buy a hypothesis.

Who pays, per the product thesis: active traders and alpha groups
pay for a second opinion before copying; trading products embed
the verdict layer via API access. That is the hypothesis the
validation must test.

## Stripe design

- **Checkout**: Stripe-hosted Checkout and Customer Portal. Card
  data never touches TRIAD servers or database; PCI scope stays
  with Stripe.
- **State mirror**: `billing_customers`, `subscriptions`,
  `billing_events` in the platform migration. Stripe is the source
  of truth; TRIAD mirrors subscription status, plan and period
  dates for entitlement checks.
- **Webhooks**: signature-verified before parsing (same discipline
  as the Centaur receiver), raw events stored deduplicated on the
  provider event id, processing idempotent so replays are safe.
  Failed processing lands in `dead_letter_jobs` with an alert.
- **Lifecycle**: trialing, active, past_due (grace period with
  in-app notice, then downgrade to Free entitlements, never data
  deletion), canceled (entitlements until period end), incomplete.
  Dunning is Stripe's; TRIAD's job is honest in-app state.
- **Taxes and invoices**: Stripe Tax and hosted invoices; the
  operator's tax obligations are a legal-review item
  (docs/privacy-terms-draft.md), not an engineering guess.
- **Refunds and disputes**: handled in Stripe, mirrored via
  webhook events, recorded in `audit_logs`.

## Entitlements: server-side, always

Entitlement checks run on the server for every gated route
(verdict quota, watchlist count, report generation, API access,
seat count), reading `feature_entitlements` (per-plan and per-user
overrides) and `usage_records` metering. Client-side plan state
is display only; a modified client gains nothing. Billing tables
are owner-read-only under RLS, so a user cannot write themselves
a plan. Feature flags gate rollout, never entitlement.

Quota behaviour is honest: hitting the Free verdict limit returns
a clear limit response naming the limit and reset, not a degraded
or silently wrong verdict. Sample mode remains free and labelled;
nobody pays to see fixtures.

## Launch checklist

1. Centaur commercial terms confirmed in writing.
2. Pricing validation evidence reviewed; numbers confirmed or
   changed.
3. Legal review of terms, refunds, tax handling.
4. Stripe test-mode end-to-end: checkout, webhook mirror,
   past_due downgrade, cancel at period end, replayed webhook,
   entitlement denial paths, all covered by tests.
5. `billing` flag on for a small cohort first; dead-letter and
   billing-event monitoring watched (docs/monitoring.md).
