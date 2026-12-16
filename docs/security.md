# TRIAD security

Status date: 2026-12-16. This document separates what is enforced
in code today from what is designed for the account/billing launch.
The gap list is deliberate: TRIAD does not claim controls it does
not run. Requirement-level mapping: docs/owasp-asvs-mapping.md.
Adversary view: docs/threat-model.md.

## Enforced today

**Secret handling.** The Centaur API key lives only in the
`CENTAUR_API_KEY` server environment variable, is sent as the
`x-api-key` header from the server to `https://api.centaur.io/v2`,
and never reaches the browser, API responses, logs or share cards.
Automated tests assert the client bundle carries no key reference
and responses never echo one. The webhook secret
(`CENTAUR_WEBHOOK_SECRET`) follows the same rule. No secret is
stored in any database table (docs/database.md).

**Webhook authenticity.** `POST /api/webhooks/centaur` verifies the
documented HMAC signature before parsing, caps the body at 1 MB,
deduplicates deliveries, and returns 503 with an honest message
when unconfigured rather than accepting unsigned traffic.

**Rate limiting.** API routes limit to 120 requests per minute per
IP. Upstream Centaur responses cache for 60 seconds, which also
bounds upstream abuse from a single client.

**Input handling.** Query inputs are validated and normalised by
the helpers in `src/security.js` (ticker, handle, id, limit) once
the coordinator wires them into the routes; route handlers already
reject missing queries with structured errors. Source post text is
untrusted: HTML is stripped on the server, escaped in the UI, and
source links are https-only. Static file serving rejects path
traversal (`..` check plus normalised paths under `public/`).

**Security headers** (`src/security.js`, `securityHeaders()`):
a Content-Security-Policy fitted to this app, `nosniff`,
`X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`, HSTS,
a restrictive `Permissions-Policy`, and same-origin COOP/CORP.
Coordinator wiring merges these into every response.

CSP detail, checked against `public/index.html` and
`public/app.js` on 2026-12-16: one module script, one stylesheet,
same-origin fetch, same-origin SVG images, no external fonts, no
eval, no workers, no inline script or style blocks. So
`script-src 'self'` and `style-src 'self'` hold. Two transitional
exceptions exist in `app.js`: 18 inline `style="..."` attributes
(dynamic bar widths and colours) and 2 inline
`onclick="window.print()"` handlers. They are covered by
`style-src-attr 'unsafe-inline'` and
`script-src-attr 'unsafe-inline'` respectively, which keep inline
script/style **blocks** blocked in Chrome and Firefox. Safari
falls back to `script-src`/`style-src`, where the print buttons
and inline styles would be blocked. The fix is small and known:
replace the two `onclick` handlers with `addEventListener`, move
dynamic widths to CSS custom properties set via `element.style`,
then serve `contentSecurityPolicy({ transitionalInline: false })`
and drop both allowances. Until then, do not widen `script-src`
itself to make the print buttons work.

**CORS.** Same-origin by default. `src/security.js` grants CORS
only to exact origins listed in `TRIAD_CORS_ORIGINS`; wildcards
are dropped at parse time, arbitrary origins are never reflected,
and no credentials grant is emitted. The browser app is
same-origin, so CORS exists only for a future separate frontend or
API consumers.

**Admin token helper.** `isAdminRequest()` in `src/security.js`
checks `TRIAD_ADMIN_TOKEN` (server env) against an
`x-triad-admin-token` or Bearer header with a timing-safe
comparison over SHA-256 digests, and fails closed when the env
token is unset or shorter than 16 characters. **No admin route
exists yet**; this is the gate future admin routes must use, not a
claim that an admin surface is live.

**Audit trail (process-local).** `recordAudit()` keeps a capped
500-entry in-memory ring with allowlisted fields (action, actor,
outcome, short detail), so tokens and bodies cannot be logged
through it. It is lost on restart and is not a compliance record.
The durable home is `public.audit_logs` in the platform migration.

**Feature flags.** Local defaults in `src/security.js` describe
the honest state (billing, account sync, admin routes and webhook
alerts off; sample mode, polling alerts, grounded AI on), with env
overrides. Flags gate presentation and future routes; entitlement
enforcement, when billing launches, is server-side
(docs/billing.md), never flag-based.

## Designed, not live

These are specified in schema and docs but **not running**. Do not
describe TRIAD as having them until each ships and is verified:

- **Authentication.** No sign-in today, and none is faked.
  Chosen stack, docs/database-auth-decision.md: Better Auth inside
  the TRIAD server on Neon Postgres, users and sessions in our own
  database, no per-user vendor bill. Scaffold in src/auth.js:
  config validation, guest default, session to principal mapping.
  Managed Better Auth on Neon was runner-up; its MFA is not shipped
  yet and organizations are partial beta.
- **MFA.** Better Auth twoFactor TOTP plus passkeys, required for
  platform admin actions by requirePlatformAdmin() in src/auth.js.
  Not available until auth mounts.
- **RBAC.** Roles guest, free, pro, advanced, team member, team
  admin, platform admin with a permission map in src/auth.js.
  Route-level checks server-side, owner-scoped SQL in
  src/storage.js, RLS with a session GUC as defence in depth.
- **Account data protection.** RLS owner policies ship in both
  migrations; they protect data only once accounts exist and the
  two-user RLS verification in docs/database.md has passed.
- **Billing security.** Stripe-hosted checkout, signature-verified
  webhooks, idempotent event handling: designed in
  docs/billing.md, no live keys, no charges possible today.

## Operational rules

- Rotate the Centaur key and webhook secret if either is ever
  exposed; both are single env vars, rotation is a config change.
- Never commit `.env`; `.env.example` carries placeholders only.
- Dependency surface is currently zero runtime dependencies, which
  removes the supply-chain class almost entirely. Any future
  dependency gets pinned, reviewed, and added to this document.
- Report vulnerabilities to the operator through the repository
  issue tracker or direct contact; there is no bug bounty and no
  safe-harbour programme to claim yet.
