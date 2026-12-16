# TRIAD product roadmap: replay, backtest, workspaces

Status: Market Replay and the snapshot collector are built
2026-12-16. Backtest and workspaces remain roadmap. No history is
reconstructed or backdated: replay reads stored bundles only, and
history accumulates from the first live capture. No backtest result
is shown until the data below exists and a run can be rechecked end
to end.

## Shipped in the product-features lane

Pure calculations in `src/product.js`, served to the browser at
`/product.js` so the UI and `test/product.test.js` run identical code:

- Trader DNA on the trader profile: preferred assets, frequency,
  direction tendency, position-count concentration, consistency and
  holding duration where close timestamps exist. Basis and
  insufficient states are named on the page.
- Trader identity attribution: Centaur ID, source platform, handle,
  source identity ID. Verified ownership and linked accounts appear
  only when the record states them; otherwise they read unknown and
  are never assumed from a handle or audience.
- CrowdShift categories: strong bullish, strong bearish,
  disagreements, crowded, potential fades and significant changes,
  each entry naming the views, records and thresholds behind it.
  Categories are research flags, not recommendations.
- Evidence Conflict Detector on the asset page: positioning against
  importance-weighted thesis narrative, smart money against crowd,
  specialists against crowd, conflicting theses, stale narrative, and
  backer reduction only where a record carries backer history.
- Intelligence Graph on the asset page: interactive SVG of traders,
  the asset, theses and evidence, edges only where a record evidences
  the relationship, plus a full keyboard accessible relationship
  list.
- Intelligence Radar: the alerts surface renamed and upgraded with
  preference descriptions, alert history, coverage, and honest
  polling and webhook receiver status. Delivery is polling on
  refresh. There is no email, push or realtime claim.
- Thesis development monitor on thesis detail: support recency, age,
  backer concentration, support mix and support links from the
  current record. Trend reads insufficient without history.

Three-layer badges are preserved throughout: verified source data,
calculated metric, AI interpretation.

## Market Replay: shipped, history accumulating

Collector in `src/snapshots.js`, tested in `test/snapshots.test.js`:

- Timestamped bundles of all six Position Intelligence views plus
  ranked theses and asset stats where the read succeeds, with
  capturedAt, mode, trigger, per view calculation times, record
  counts, quality notes and a content hash. Identical content
  dedupes against the latest bundle of the same mode.
- Modes never mix. Scheduled capture is live only, first capture
  shortly after boot, then every `SNAPSHOT_INTERVAL_MS` (default
  15 minutes) with jitter, no overlap, circuit breaker respected,
  `SNAPSHOT_COLLECTOR=off` disables scheduling. Sample bundles come
  only from explicit token protected manual capture
  (`POST /api/admin/snapshots/capture`) and stay labelled demo.
- Storage: Supabase `data_snapshots` via REST when `SUPABASE_URL`
  and `SUPABASE_SERVICE_ROLE_KEY` are set server side, reloaded into
  the in-memory index on boot. Otherwise local JSONL append at
  `data/snapshots.jsonl` with an honest warning: Render free
  filesystem is ephemeral, so durable history needs Supabase.
  Supabase insert failure falls back to local and says so.
- Read APIs: `GET /api/snapshots` metadata with mode filter,
  `GET /api/snapshots/:idOrTimestamp` one bundle,
  `GET /api/snapshots/compare?asset=BTC` earliest against latest
  positioning with insufficient states under two bundles.
- Market Replay UI picks a bundle timestamp, shows the historical
  banner with mode and coverage, renders the six views as captured,
  and compares earliest against latest per asset. Asset page
  historical developments shows bundle count, earliest and latest,
  and the same compare.

Still true: history cannot be backdated. Until two live bundles
contain an asset, compare reads insufficient. Point-in-time
correctness holds by construction for stored bundles: replay at
time T uses only the bundle captured at T, never later records.
Retention is 24 months per the migration comment, then aggregate
or delete.

## Backtest

Goal: measure how past FOLLOW, FADE and NO EDGE verdicts would have
performed, with the formula version pinned per run.

Data requirements before building:

1. Snapshot history from the collector, plus outcome prices per asset at
   fixed horizons after each snapshot, from a named price source with
   corporate-action and instrument mapping handled (ticker changes,
   ETF versus index, spot versus perp).
2. Formula versioning: weights, thresholds and trader rule recorded
   with every run, so a result can be reproduced after the formula
   changes.
3. Survivorship discipline: assets and traders that later disappear
   stay in the sample. Sample-mode fixtures are excluded by
   construction and labelled if ever used for a dry run.
4. Cost and slippage assumptions stated per run, and results reported
   as distributions with sample sizes, never a single headline return.
5. A run record a judge can recheck: inputs hash, snapshot range,
   formula version, code version, output table.

No backtest number may appear in the UI before a stored run exists.

## Shared Workspaces

Goal: watchlists, radar preferences, alert history and saved reports
shared across devices and, later, teammates.

Data requirements before building:

1. Auth: a real sign-in flow. The repo carries a Supabase schema for
   account sync; wiring it needs auth, row-level security policies,
   and a migration review. No fake sign-in ships before that.
2. Ownership model: personal workspace by default, invite-only shared
   workspaces with roles (owner, editor, viewer) and an audit trail
   for shared edits.
3. Conflict handling for concurrent watchlist and preference edits,
   plus export and delete for user data.
4. Alert delivery beyond the device: webhook registration with
   Centaur, a durable delivery queue, and only then email or push,
   each with opt-in per preference category. Intelligence Radar stays
   honest polling until that chain exists end to end.
5. Privacy boundary: workspace data never mixes into verified
   Centaur records or calculated metrics shown to other users.

The workspace selector in the shell currently switches research
focus views only. It does not claim shared workspaces.
