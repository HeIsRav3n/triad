# TRIAD data governance

Status date: 2026-12-16. Reconciled record; detail in
docs/data-governance.md and docs/privacy-terms-draft.md (draft, legal
review owed). Three layers govern everything: verified source data,
calculated metrics, AI interpretation. Layers never blend, in
storage or on screen.

## Data inventory (actual implementation)

| Data | Source | Layer | Stored today | Designed store |
| --- | --- | --- | --- | --- |
| Six Position Intelligence views, traders, stats, positions, rankings, theses, thesis detail, assets, asset stats, feed, events, messages | Centaur v2 REST, server-side x-api-key | Verified | 60s in-memory cache; snapshot bundles (six views plus theses and asset stats) in Neon data_snapshots when DATABASE_URL and driver present, else Supabase REST legacy, else local JSONL ephemeral | source_records, position_history, source_evidence |
| Verdicts, quick scores, skill labels, Trader DNA, categories, conflicts, graph, thesis development | TRIAD formulas over verified records | Calculated | Per request; inside snapshot payloads and reports | metric_definitions, metric_versions |
| AI answers, report Reading sections | Grounded retrieval over cited records, no external LLM today | Interpretation | Per request only | ai_conversations, ai_messages, intelligence_reports |
| Watchlists, alert preferences, saved items | The user | User data | Device localStorage only; no account sync live | Owner tables under RLS |
| Audit entries, AI usage counters, webhook delivery metadata | TRIAD server | Operational | In-memory rings and counters, lost on restart | audit_logs, api_usage_logs, security_events |
| Billing state | Stripe, future | Commercial | Nothing; billing is design only | subscriptions, billing_events, usage_records, feature_entitlements |

Sample mode replaces verified reads with labelled fixtures in
documented Centaur shapes (src/sample.js). Sample bundles require
explicit token-protected manual capture, stay labelled demo, and are
never mixed into live history or compare. Live mode never falls back
to sample silently; upstream failure is an honest typed error.

## Licensing and permitted use

- Centaur data is used under the operator's API access for the
  Builder Challenge. TRIAD displays derived verdicts and attributed
  records, links to source profiles where the documented shape
  carries them, and does not resell or bulk-redistribute raw records.
  Snapshot storage persists Centaur records in Neon for replay; that
  storage and any paid derived-data use need Centaur's commercial
  terms confirmed in writing before a paid plan launches (AUD-18).
  Pricing in docs/billing.md is a hypothesis until then.
- Source posts are short attributed excerpts with links, HTML
  stripped server-side. TRIAD does not republish full post archives.
  Positions carry no per-call source link in the documented shape;
  TRIAD links the trader profile where one exists and never invents
  a post link.
- Sample identities are invented fixtures, labelled sample on banner,
  pill, verdict, report and share card. They must never be presented
  as real traders.
- User research state is never sold and never used to train models.
  Export and deletion are designed rights in the privacy draft; today
  the only user data store is the user's own device, which the user
  can clear.

## Quality rules

- Verified records carry calculation or retrieval time; freshness is
  classified Fresh, Delayed, Stale or Unavailable
  (src/provenance.js thresholds surfaced in health).
- Missing verdict components score zero and say so; fewer than two
  components forces NO EDGE. Thin AI evidence gets a refusal, never
  an invented statistic. Claims carry supporting record ids,
  contradictory evidence, retrieval time, period and validation
  status.
- Upstream shape traps are handled in code, not coerced silently:
  leaders-book rejects a limit parameter (422, live verified);
  messages rejects an asset filter, so asset scoping joins through
  events. Shape drift beyond these is a data-quality event by
  design; the data_quality_events table is not yet written to live.
- Identity attribution states only what the record states. Verified
  ownership shows solely when the record says so; cross-platform
  accounts are never assumed to be the same person.
- Trader labels describe tracked public calls, never a full
  brokerage record. Positioning is research, not financial advice,
  and says so in reports.
- Record kinds never blend. Trade views are opinions with no opened
  position and no performance, and never enter scored calls. Trading
  events carry layman caution badges for assumed, added later and
  made automatically flags; each flag halves evidence weight and
  flagged events are excluded from confirmed counts. Only validated
  positions carry state and 30 day return, and only positions enter
  best and worst call calculations. Guardian citation ids include
  the record type.

## Retention

Design commitments (per-table comments in the platform migration):
API usage logs 90 days; sync, job and quality records 12 months;
snapshots, billing events, usage, audit and security events
24 months; metric definitions and versions permanent; invited seat
emails deleted on revoke or 30 days after expiry. Enforcement is a
scheduled job once the database and accounts are live; today these
are commitments, not running deletions. Actual today: snapshot
bundles accumulate in Neon from first live capture 2026-12-16 with
no pruning job; in-memory cache 60 seconds; audit ring 500 entries;
localStorage until the user clears it. A pruning and export path for
snapshot payloads should land with the commercial-terms confirmation.

## Roles and accountability

The operator is data controller for account and billing data once
accounts exist, and a processor of Centaur-sourced records under
Centaur's terms. There is no data team, no DPO and no compliance
certification to claim. Legal review of the privacy and terms draft
is a launch gate, not a submission gate. Secrets are never data:
no table holds a Centaur key, webhook secret, password, token or
card number.
