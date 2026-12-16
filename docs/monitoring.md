# TRIAD monitoring and observability

Status date: 2026-12-16. What can be observed today, and the plan
for account launch. No dashboard is claimed that does not exist.

## Current state

- **`GET /api/health`** returns `{ ok, mode, cache }`: process up,
  live or sample mode, upstream cache entries and TTL. This is the
  Render health check path (`render.yaml`) and the first thing to
  curl in any incident.
- **`GET /api/webhook-status`** reports whether the Centaur webhook
  receiver is configured and recent delivery state. Settings shows
  the same truth in the UI.
- **`GET /api/evidence`** exposes scoring weights and integration
  status for rechecking.
- **Platform logs**: Render service logs carry startup mode and
  unhandled errors (`console.error` in the server catch-all).
  Structured request logging does not exist yet.
- **In-memory audit ring** (`src/security.js`): last 500
  allowlisted audit entries, process-local, for triage.
- **Rate limiting** is observable only as 429 responses today;
  there is no counter export.

Honest gaps: no uptime monitor is configured in this repo, no
error tracking service, no metrics endpoint, no alerting. The
Render free tier sleeps after 15 minutes idle, so a cold start of
roughly a minute is expected behaviour, not an outage; warm the
service before demos and judging.

## Plan for account launch

1. **Uptime**: external check on `/api/health` every minute from
   two regions, alerting the operator. Distinguish sleep cold
   starts from real downtime once on a paid tier (no sleep).
2. **Structured logs**: one JSON line per request (route, status,
   latency, mode, hashed IP, request id), no bodies, no query
   secrets, no API keys ever. Feed `api_usage_logs` for metering
   and rate-limit tuning.
3. **Error tracking**: capture unhandled exceptions and upstream
   Centaur failures with the same redaction rules; alert on new
   error classes, not every occurrence.
4. **Data health**: sync run outcomes (`data_sync_runs`), open
   data-quality events by severity, stale `calculationAt` age per
   signal view, webhook delivery lag. A verdict built on stale
   positioning is a monitoring failure before it is a product one.
5. **Business signals**: verdicts per day, report generations,
   entitlement denials, billing webhook failures and dead-letter
   depth (`dead_letter_jobs`), each with a sane alert threshold
   set from observed baselines, not guesses.
6. **Security signals**: rate-limit trips, bad webhook signatures,
   denied admin checks into `security_events`; alert on spikes,
   review weekly.

## SLOs (proposed, unproven)

Once on a paid tier with accounts live: 99.5% monthly availability
of `/api/health` and the verdict path, p95 verdict latency under
500 ms on cached reads (the load-test threshold in
docs/testing.md). These are proposals to validate against observed
data for one month before publishing; today TRIAD publishes no
SLO.
