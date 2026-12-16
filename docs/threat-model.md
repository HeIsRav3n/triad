# TRIAD threat model

Status date: 2026-12-16. Scope: the running app (zero-dependency
Node server, single-page frontend, Centaur REST integration,
webhook receiver) plus the designed account/billing layer where a
threat must be designed out now. Method: STRIDE per trust boundary,
with honest residual risk. Controls: docs/security.md.

## Assets

1. Centaur API key and webhook secret (server env).
2. Integrity of verdicts, trader labels and reports. TRIAD's whole
   value is that a number can be rechecked; a silently wrong or
   manipulated verdict is the worst failure.
3. Availability of the public app during judging and launch.
4. Future: user account data (watchlists, alerts, reports),
   billing state, team membership.
5. Trader identity data: misattribution harms real people.

## Trust boundaries

```text
Browser (untrusted) --HTTPS--> TRIAD server --x-api-key--> Centaur API
                                    ^
Centaur webhooks (signed) ----------+
Future: Supabase (RLS) <--- server (service role) / browser (anon key + RLS)
Future: Stripe (hosted checkout + signed webhooks)
```

Source content (trader posts, theses, messages) crosses from
Centaur into TRIAD and is **untrusted data**, however trusted the
API channel is.

## Threats and mitigations

**Spoofing.**
Forged webhook deliveries: HMAC signature verified before parsing,
dedupe on delivery, unconfigured receiver refuses traffic (503).
Forged admin calls: no admin route exists; the designed gate is a
timing-safe token check that fails closed (`src/security.js`).
Future account takeover: Supabase Auth with magic link, MFA
designed for admin/Teams owners, session handling server-side.
Residual: no MFA today because there are no accounts today.

**Tampering.**
Verdict manipulation via crafted query input: inputs validated
and normalised (ticker/handle/id/limit helpers), scoring is pure
functions over retrieved records, missing components score zero
and say so. Sample/live confusion: mode is labelled on banner,
pill, verdict, report and share card; live never falls back to
sample silently. Metric drift: formulas versioned in
`metric_versions`, weights published; a weight change is a new
version, never a silent edit. Client-side entitlement tampering
(future billing): entitlements checked server-side, billing
tables are owner-read-only under RLS.

**Repudiation.**
Who changed what: process-local audit ring today
(`recordAudit`), durable `audit_logs` designed. Billing events
stored raw with provider event ids for dispute reconstruction.
Residual: today's audit ring is lost on restart; acceptable while
there are no accounts or charges, not acceptable after.

**Information disclosure.**
API key leakage: server-env only, never in client bundle,
responses, logs or share cards; tests assert the bundle carries
no key reference. Cross-user data leakage (future): RLS owner
policies on every table, service-role tables deny anon and
authenticated by default, two-user RLS verification required
before real data. Error leakage: structured errors, no stack
traces to clients. Referrer and framing: `no-referrer`, frame
ancestors none. IP addresses: designed as salted hashes in logs,
never raw.

**Denial of service.**
Per-IP rate limit 120/minute on API routes, 60s upstream cache,
1 MB webhook body cap, zero-dependency static serving. Render
free tier sleeps after 15 minutes idle and is a single small
instance: a traffic spike or a cold start during judging is a
real availability risk, mitigated by warming the service before
demo and by the paid tier when real users arrive. Upstream
Centaur outage degrades to honest errors, not fabricated data.
Residual: no CDN, no WAF, no multi-instance rate limiting today.

**Elevation of privilege.**
Path traversal on static files: normalised paths, `..` rejected,
served only from `public/`. XSS via source posts: HTML stripped
server-side, escaped in UI, https-only links, CSP `script-src
'self'` (transitional `script-src-attr` allowance for two print
handlers, documented in docs/security.md with its removal path).
Future privilege paths: team roles enforced server-side and by
RLS; a member must never reach owner billing actions. SQL
injection: no database queries in the running app; future access
through Supabase client/RLS, no string-built SQL.

## Abuse cases specific to TRIAD

- **Verdict laundering:** screenshotting a FOLLOW verdict without
  coverage or sample labels. Mitigation: labels are inside the
  verdict card and share image, not around them.
- **Trader misattribution:** claiming a handle belongs to a person
  the record does not verify. Mitigation: verified ownership is
  shown only when the record states it; linked accounts are never
  assumed across platforms.
- **Advice impersonation:** presenting TRIAD output as financial
  advice. Mitigation: positioning-research labelling everywhere,
  no buy/sell language in categories, wrong-if lines on theses.
- **Scraping the verdict API** to resell signals: rate limit today;
  API access becomes a metered, entitled feature under Advanced
  (docs/billing.md), with usage records per account.

## Out of scope

Centaur's own platform security, the user's device, and market
risk itself. TRIAD reads public-call records; it does not custody
funds, place trades, or hold brokerage credentials, and no threat
in this model assumes it ever will without a new model.
