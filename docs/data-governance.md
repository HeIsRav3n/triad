# TRIAD data governance

Status date: 2026-12-16. What data TRIAD touches, where it comes
from, what it may be used for, and how long it is kept.

## Data inventory

| Data | Source | Layer | Stored today | Designed store |
| --- | --- | --- | --- | --- |
| Positioning views, trader stats, positions, theses, assets, feed, events, messages | Centaur v2 REST | Verified | 60s in-memory cache only | `source_records`, `data_snapshots`, `position_history`, `source_evidence` |
| Verdicts, skill labels, Trader DNA, categories, conflicts | TRIAD formulas over verified records | Calculated | Computed per request | `metric_definitions`, `metric_versions`, report payloads |
| AI answers, report Reading sections | Grounded retrieval over cited records | Interpretation | Per request | `ai_conversations`, `ai_messages`, `intelligence_reports` |
| Watchlists, alert preferences, saved items | The user | User data | Device localStorage | Owner tables under RLS |
| Usage, audit, security events | TRIAD server | Operational | In-memory ring (audit), platform logs | `api_usage_logs`, `audit_logs`, `security_events` |
| Billing state | Stripe (future) | Commercial | Nothing; billing not live | `subscriptions`, `billing_events`, `usage_records` |

## Licensing and permitted use

- **Centaur data** is used under the operator's Centaur API access
  for the Builder Challenge and, beyond it, whatever commercial
  terms Centaur offers. TRIAD displays derived verdicts and
  attributed records; it does not resell raw Centaur data, does
  not redistribute bulk records, and links back to source profiles
  where the documented shape carries them. **Before any paid plan
  launches, Centaur's terms for commercial use and redistribution
  of derived data must be confirmed in writing.** Pricing in
  docs/billing.md is a hypothesis until that confirmation exists.
- **Source posts** (trader messages) are shown as short, attributed
  evidence excerpts with links, HTML stripped. TRIAD does not
  republish full post archives.
- **Sample data** is labelled fixtures in documented Centaur
  shapes, invented identities, labelled sample on every surface.
  Sample records must never be presented as real traders or mixed
  into live reads.
- **User data** belongs to the user: export and deletion are
  designed rights (docs/privacy-terms-draft.md), and user research
  state is never sold or used to train models.

## Quality rules

- Every verified record carries calculation or retrieval time;
  stale data is labelled, not silently served as fresh.
- Missing components score zero and say so; thin evidence gets an
  honest refusal from TRIAD AI, never an invented statistic.
- Shape drift from upstream is a data-quality event
  (`data_quality_events`), not a silent coercion. Known example:
  the Leaders' Book read rejects a `limit` parameter (422),
  verified live and handled in the client.
- Identity attribution states only what the record states.
  Verified ownership is shown solely when the record says so;
  accounts on other platforms are never assumed to be the same
  person.

## Retention

Per-table retention lives in the platform migration comments and
docs/database.md. Principles: operational logs short (90 days for
API usage), audit and billing records 24 months, metric history
permanent, user data for the account lifetime plus export/deletion
on request, invited emails deleted on revoke or expiry. Retention
enforcement is a scheduled job once the database is live; today
the only stored user data is on the user's own device.

## Roles

The operator is data controller for account and billing data once
accounts exist, and a processor of Centaur-sourced records under
Centaur's terms. There is no data team, no DPO, and no compliance
certification to claim at this stage; this document is the record
of intent that legal review (docs/privacy-terms-draft.md) must
check before launch.
