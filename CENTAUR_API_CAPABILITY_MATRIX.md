# Centaur API capability matrix

Status date: 2026-12-16. Every row maps to code in src/centaur.js
unless marked unused or operator step. Nothing here is invented:
endpoints not called by TRIAD are not listed as capabilities.
Base https://api.centaur.io/v2, auth x-api-key header server-side
only, envelope {success, data, requestId}. Live reads were verified
2026-12-16 through a secure connector: signals, theses, thesis
detail, assets, asset stats, traders, trader stats, positions,
rankings, feed, events and messages returned 200. Signals carry
calculationAt, coverage, parameters, results; theses carry
data.theses; assets, traders, rankings and feed carry data.results
plus meta. Centaur MCP uses OAuth; TRIAD uses REST and claims no
OAuth flow.

## Position Intelligence (CrowdShift, verdict, snapshots)

| Endpoint | TRIAD use | Status |
| --- | --- | --- |
| GET /v2/signals/trending?windowDays=7&limit=50 | Trending view; momentum component | Wired, live verified |
| GET /v2/signals/specialist-ideas?limit=50 | Specialist Ideas view; specialist cluster component | Wired, live verified |
| GET /v2/signals/early-opportunities?windowDays=7&limit=50 | Early Opportunities view; momentum component | Wired, live verified |
| GET /v2/signals/crowd-fade?minAbsNet=3&limit=50 | Crowd Fade view; crowding cost component, never positive | Wired, live verified |
| GET /v2/signals/smart-money?limit=50 | Smart Money vs Crowd view; smart money alignment component | Wired, live verified |
| GET /v2/signals/leaders-book | Leaders' Book view; leaders confluence component. No limit parameter: live verified it returns 422 VALIDATION_ERROR with one, handled in code | Wired, live verified |

One failing view degrades honestly: getSignals reports the missing
view in the response instead of blanking the product.

## Traders (SignalProof)

| Endpoint | TRIAD use | Status |
| --- | --- | --- |
| GET /v2/traders?search=&limit=10 and ?traderIds=&limit=50 | Trader search and batch resolve; identity attribution inputs | Wired, live verified |
| GET /v2/traders/stats?traderIds= | Win rate and returns at 1, 7, 30 days; skill rule inputs | Wired, live verified |
| GET /v2/positions?traderIds=&limit=100 | Tracked public calls, best and worst; never a brokerage record | Wired, live verified |
| GET /v2/traders/rankings?metric=win_rate&timeBasedPerformanceWindow=30D&minPositions=20&limit=50 | Trader rankings and discovery ordering | Wired, live verified |

## Assets and theses (Asset Explorer, ThesisRadar)

| Endpoint | TRIAD use | Status |
| --- | --- | --- |
| GET /v2/assets?search=&limit= and ?assetIds=&limit=100 | Asset resolve, explorer, batch names | Wired, live verified |
| GET /v2/assets/stats?assetIds= | Market positioning summary, snapshot bundles | Wired, live verified |
| GET /v2/assets/{assetId}/theses?limit=20 | Per-asset theses, thesis balance component | Wired, live verified |
| GET /v2/theses?limit=50 | ThesisRadar ranked bull and bear theses | Wired, live verified |
| GET /v2/theses/{thesisId}?backerLimit=20&limit=20 | Thesis detail: backers, context check, support links. THESIS_NOT_FOUND maps to honest null | Wired, live verified |

## Evidence (Evidence Explorer)

| Endpoint | TRIAD use | Status |
| --- | --- | --- |
| GET /v2/feed?limit=&kinds=trade,view plus trader/asset scope | Grouped trade and view evidence with source text stripped server-side | Wired, live verified |
| GET /v2/events?limit= plus scope | Trade events joined to messages by messageId | Wired, live verified |
| GET /v2/messages?limit= plus traderIds only | Original source messages. No assetIds: upstream rejects it with 422; asset scoping joins through events | Wired, live verified |

## Webhooks and alerts

| Capability | TRIAD use | Status |
| --- | --- | --- |
| Centaur webhooks, Centaur-Signature HMAC SHA256 over timestamp and raw body, 300s tolerance, at-least-once delivery | Receiver at POST /api/webhooks/centaur, dedupe on envelope id, status at /api/webhook-status. Event types handled as metadata: trade_event, trade_view, thesis, feed_item and six positioning update types | Receiver built and tested; endpoint registration and CENTAUR_WEBHOOK_SECRET are operator steps, not done. Alerts today are polling-derived on refresh and labelled as such |

## Deliberately unused

| Endpoint | Reason |
| --- | --- |
| GET /v2/assets/positioning | Documented pending release upstream. TRIAD builds nothing on it and does not call it until access is confirmed. Positioning comes from the six views plus asset stats. A guard test asserts the client never calls it |

No other Centaur endpoints are called. In particular TRIAD does not
write to Centaur, does not register webhooks by itself, and does not
fetch fresh prices on demand; prices shown are Centaur stored prices
with quote times.

## Client behaviour around the API

- 60 second in-memory cache per path; cache stats in /api/health.
- Transient failures only (network, timeout 12s, 429, 5xx) retry up
  to 3 attempts with exponential backoff, jitter and Retry-After
  honoured to a 10 second cap. 4xx validation and auth failures
  never retry.
- Circuit breaker opens after 5 consecutive transient failures,
  fails fast for 30 seconds, then one half-open probe.
- Live mode never falls back to sample silently. Without
  CENTAUR_API_KEY the same screens read labelled sample fixtures in
  documented shapes.
- Search terms are encodeURIComponent'd; id lists are
  integer-filtered and capped (50 to 100) before interpolation.
- Snapshot collector bundles the six views plus theses and asset
  stats every 15 minutes in live mode, hash deduped, modes never
  mixed, durable in Neon when provisioned (AUD-02).

## TRIAD routes consuming this matrix

26 API paths in src/server.js: /api/health, /api/overview,
/api/crowdshift, /api/board, /api/assets, /api/asset, /api/verdict,
/api/discover, /api/traders, /api/trader, /api/compare, /api/theses,
/api/thesis, /api/evidence-explorer, /api/search, /api/intelligence,
/api/report, /api/ai, /api/evidence, /api/snapshots,
/api/snapshots/compare, /api/snapshots/:idOrTimestamp,
/api/webhook-status, /api/admin/status,
POST /api/admin/snapshots/capture, POST /api/webhooks/centaur.
Docs saying 21 endpoints are stale (AUD-05).
