# TRIAD security audit

Status date: 2026-12-16. Reconciled record; detail lives in
docs/security.md, docs/threat-model.md and docs/owasp-asvs-mapping.md.
Where those files say no admin route exists, they are stale: two
token-protected admin routes are in src/server.js today (AUD-05).
Guest mode is live. Auth is a scaffold, not a control. Nothing below
claims a control that is not in code.

## Enforced today (verified in code)

- **Secret handling.** CENTAUR_API_KEY, CENTAUR_WEBHOOK_SECRET,
  DATABASE_URL, SUPABASE_SERVICE_ROLE_KEY and TRIAD_ADMIN_TOKEN are
  server environment only. The Centaur key is sent as x-api-key from
  src/centaur.js and never reaches the browser, API responses, logs
  or share cards; tests assert the client bundle carries no key
  reference and responses never echo one. Driver and snapshot errors
  are reduced to codes so connection strings cannot leak through
  warnings. .env is gitignored; .env.example carries placeholders.
- **Webhook authenticity.** POST /api/webhooks/centaur verifies
  Centaur-Signature HMAC SHA256 over timestamp and raw body before
  parsing, 300 second tolerance, timing-safe compare, dedupe on
  envelope id (in-memory, capped 2000). Unconfigured returns 503,
  never accepts unsigned traffic. Registration has not happened
  (AUD-09), so this protects a receiver that is not yet fed.
- **Admin gate.** /api/admin/status and POST
  /api/admin/snapshots/capture require TRIAD_ADMIN_TOKEN (minimum 16
  characters, fail-closed when unset) as x-triad-admin-token or
  Bearer, compared timing-safe over SHA-256 digests. Denials are
  audit-recorded. This is a single operator token, not user admin.
- **Rate limiting and upstream protection.** 120 API requests per
  minute per socket IP, 60 second upstream cache, transient-only
  retry with backoff and Retry-After, circuit breaker after 5
  consecutive transient failures. Proxy caveat: AUD-03.
- **Headers and CSP.** Every response carries CSP (default-src self,
  script-src self, style-src self, frame-ancestors none, object-src
  none), nosniff, X-Frame-Options DENY, Referrer-Policy no-referrer,
  HSTS, restrictive Permissions-Policy, COOP and CORP same-origin.
  Transitional script-src-attr and style-src-attr unsafe-inline
  cover inline print handlers and style attributes; Safari fallback
  risk is AUD-10.
- **CORS.** Same-origin by default. Exact origins from
  TRIAD_CORS_ORIGINS only; wildcards dropped at parse; no arbitrary
  reflection; no credentials grant.
- **Body caps.** Declared Content-Length over 1 MB rejected before
  reading; webhook and AI POST bodies capped cumulatively while
  streaming. Admin capture drain gap: AUD-13.
- **Untrusted source text.** Trader post HTML stripped server-side,
  escaped again in the UI, source links https-only. AI layer treats
  source text as untrusted evidence; injection cases pass in the
  20-case eval.
- **Static serving.** Normalised paths under public/, `..` rejected.
  Hardening and traversal tests owed: AUD-20.
- **Audit ring.** 500-entry in-memory, allowlisted fields, lost on
  restart, not a compliance record. Webhook outcome coercion: AUD-15.
- **Zero runtime dependencies.** package.json declares none, which
  removes most supply-chain surface today. The Neon driver exception
  is AUD-02: when it becomes a declared dependency it must be pinned
  and reviewed here.

## Designed, not live (do not claim)

- **Authentication and MFA.** Better Auth on Neon Postgres is chosen;
  src/auth.js holds config validation, guest default, role and
  permission maps, platform-admin MFA guard and session-to-principal
  mapping. It is not imported by the server, better-auth is not
  installed, TRIAD_AUTH_ENABLED is 0 in render.yaml, and there is no
  sign-in UI. Guest research is the live product.
- **RBAC and RLS.** Roles guest, free, pro, advanced, team_member,
  team_admin, platform_admin exist in the scaffold and schema.
  Migrations enable RLS on all 35 tables with owner policies and
  owner-read-only billing policies, but they are Supabase-shaped
  (auth.users, auth.uid()), unexecuted against real Postgres, and
  protect nothing until accounts exist and two-user checks pass
  (AUD-08).
- **Billing security.** Stripe-hosted checkout, signature-verified
  idempotent webhooks and server-side entitlements are designed in
  docs/billing.md. No keys, no charges, no entitlement enforcement
  in routes today.
- **Feature flags as gates.** Flags report state in admin status;
  routes do not consult them (AUD-11). Entitlement enforcement, when
  billing launches, must be server-side, never flag-based.
- **Input validators as enforcement.** validateTicker, validateHandle,
  validateId, validateLimit are tested helpers not yet wired into
  routes (AUD-06). Current route checks plus encodeURIComponent on
  search terms and integer filtering on id lists limit the exposure.

## Findings by severity

P1: AUD-02 driver reproducibility, AUD-03 proxy rate-limit collapse
(suspected), AUD-05 stale security claims in docs.
P2: AUD-06 validators unwired, AUD-07 auth scaffold scope,
AUD-08 unexecuted RLS, AUD-09 webhook unregistered, AUD-10 CSP
transitional allowances, AUD-11 flags not enforced, AUD-12 unbounded
maps, AUD-13 admin drain cap, AUD-17 no CI or E2E.
P3: AUD-14 public operational detail, AUD-15 audit outcome coercion,
AUD-16 permissive methods, AUD-20 static traversal tests owed.
Full entries with repro and tests: AUDIT_REPORT.md.

## Operational rules

- Rotate Centaur key, webhook secret, admin token or DATABASE_URL on
  any suspected exposure; each is a single env change plus verify.
- Never commit .env; never store a secret in any database table.
  Provider ids are identifiers, not secrets; card data never touches
  TRIAD when Stripe launches.
- Warm and verify the live service before judging; confirm health
  mode live, not sample (AUD-21).
- Vulnerability reports go to the operator; there is no bug bounty
  or safe-harbour programme to claim yet.
- OWASP ASVS Level 2 is a target with a gap mapping
  (docs/owasp-asvs-mapping.md), not an attained certification.


## Audit fix reconciliation (2026-12-16, coordinator synthesis)

Lanes 1 and 2 implemented fixes after the documentation inspection above.
Current verified state: **167/167 tests pass**, AI eval 20/20, evidence runs
(BTC FADE -64, NVDA FOLLOW 60 after removing smart-money gap double-count).
Fixed in this pass: per-client rate limiting behind proxy with webhook/admin
budgets, HTTPS-only upstream links, sanitizer decode-order, bounded
single-flight cache, input/method/body caps, webhook replay dedupe, Neon
driver declared with lockfile and `npm ci` build, exact-or-unambiguous
asset/trader resolution, latest-window snapshot load, thesis dedupe,
denominator naming, navigation race/loading/not-found, compare clipping,
corrupt saved-state recovery, search/palette keyboard and focus, plain
language error surface, form guidance, scroll preservation, accessibility
labels/contrast. Remaining open: demo video/X post/DM/registration (external),
free-tier sleep, auth/Better Auth scaffold not live, webhook unregistered,
CSP transitional inline allowances, RLS/E2E/k6 unrun, Centaur terms.
Live site serves pre-fix build until parent pushes and Render redeploys.
