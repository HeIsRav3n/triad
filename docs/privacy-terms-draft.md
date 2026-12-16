# TRIAD privacy and terms: DRAFT

**Status: DRAFT, written 2026-12-16. Legal review is required
before any of this is published to users, before accounts launch,
and before any charge is taken. Nothing here is legal advice and
nothing here is in force.** It exists so the product decisions are
recorded in one place for a lawyer to correct, and so engineering
builds the retention and deletion behaviour the eventual policy
will promise.

## Privacy draft

**What TRIAD collects today.** Nothing server-side. There are no
accounts; watchlists, alerts and preferences live in the user's
browser localStorage. The server sees request IP addresses (for
rate limiting) and the tickers/handles queried, in platform logs.
No analytics trackers, no advertising cookies, no third-party
scripts in the page.

**What TRIAD will collect at account launch.** Email address and
auth identifiers (via Supabase Auth), user research state
(watchlists, saved items, alert preferences, reports, AI
conversations), usage records for plan metering, hashed IP
addresses in operational logs, and billing identifiers from the
payment provider. Card data is held by the payment provider,
never by TRIAD.

**Purposes.** Operating the service, enforcing plan entitlements,
security and abuse prevention, and support. No sale of personal
data. No use of user research state to train models. No
advertising profiles.

**Trader data.** TRIAD displays public-call records sourced from
Centaur, attributed, with identity claims limited to what records
state. A trader who believes a record misattributes them needs a
correction and removal route; the contact and process must be
defined in the final policy, coordinated with Centaur as source.

**Retention (design commitments).** API usage logs 90 days; audit
and security events 24 months; billing records for the tax-record
period; account data for the account lifetime; invited team
emails deleted on revoke or 30 days after expiry. Detail:
docs/database.md, docs/data-governance.md.

**User rights (to finalise).** Access/export of account data,
deletion of account and research state, correction of profile
data. Deletion must cascade through owner tables (foreign keys
already cascade on user deletion) with billing records retained
only where tax law requires, in minimised form.

**Sub-processors (to list at launch).** Render (hosting),
Supabase (database/auth), Stripe (payments), Centaur (market
data source). Final policy names each with its role and region.

## Terms draft

- TRIAD provides positioning research: trader credibility,
  market positioning and thesis verification built on Centaur
  records. **It is not financial advice**, not a recommendation
  to buy, sell, follow or fade any trade, and not a brokerage,
  custody or execution service. Verdicts describe evidence about
  positioning and track records; users make their own decisions.
- Track records cover public calls tracked by Centaur, not full
  brokerage records; past tracked performance does not guarantee
  future results. Positioning data can be stale, incomplete or
  wrong at the source; calculation and retrieval times are shown
  so users can judge freshness.
- Sample mode data is fictional and labelled; it must not be
  relied on for any decision.
- Accounts (when live): one person per account, team seats per
  plan, no credential sharing, no scraping beyond plan API
  entitlements, no presenting TRIAD output as personalised advice
  to third parties.
- Paid plans (when live): prices, renewal, cancellation and
  refund terms to be finalised with docs/billing.md; entitlements
  enforced server-side; plan changes take effect as stated at
  checkout.
- Liability, jurisdiction, governing law, dispute process and
  age eligibility: **blank until legal review**. Do not copy
  another product's clauses into these slots.

## Launch gates tied to this draft

1. Lawyer review of privacy policy and terms, including trader
   correction/removal process and financial-services marketing
   rules in the operator's jurisdiction.
2. Centaur commercial-use confirmation (docs/data-governance.md).
3. Export and deletion flows built and tested before the first
   real account, not promised ahead of the code.
