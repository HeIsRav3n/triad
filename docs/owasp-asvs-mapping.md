# OWASP ASVS 5.0 Level 2 mapping

Status date: 2026-12-16. Chapter-level mapping of TRIAD against
OWASP Application Security Verification Standard 5.0, Level 2
(the level for applications handling sensitive data, which TRIAD
will once accounts and billing exist). This is a self-assessment
to expose gaps, **not** a compliance claim and not an audit.
Requirement-level verification is owed before account launch;
several chapters are honestly marked designed-not-live because
auth, MFA and RBAC do not run today.

Legend: **Met** (enforced in code today), **Partial** (some
controls live, gaps named), **Designed** (specified in schema or
docs, not running), **N/A today** (surface does not exist yet;
requirement lands when it does).

| ASVS 5.0 chapter | Status | Evidence and gaps |
| --- | --- | --- |
| V1 Encoding and sanitization | Partial | Source HTML stripped server-side, UI escaping, https-only source links, CSP `script-src 'self'`. Gap: transitional `script-src-attr`/`style-src-attr` allowances for two print handlers and inline styles (docs/security.md); removal path known. |
| V2 Validation and business logic | Partial | Ticker/handle/id/limit validators in `src/security.js` awaiting coordinator wiring into routes; missing components score zero; entitlement logic designed server-side. Gap: no account or billing business logic exists to verify yet. |
| V3 Web frontend security | Partial | Security headers map (CSP, nosniff, frame denial, referrer, permissions policy), same-origin CORS default with exact-match allowlist, no third-party scripts. Gap: headers land when coordinator wires `securityHeaders()` into responses; verify on the deployed URL after. |
| V4 API and web service | Partial | Per-IP rate limit, 1 MB body cap, structured errors, signed webhook receiver with dedupe, honest mode labelling. Gap: no API authentication for consumers until Advanced API access; versioning is informal (v1 contract freeze in the migration plan). |
| V5 File handling | N/A today | No uploads anywhere. Requirement lands if report or avatar uploads ever ship; design rule: type allowlist, size cap, serve from separate origin. |
| V6 Authentication | Designed | No sign-in today and none faked. Designed: Supabase Auth magic link first, MFA (TOTP) for admin and Teams owners, credential stuffing defences from the provider. This is the largest L2 gap and it is a launch gate, not a footnote. |
| V7 Session management | Designed | No sessions today. Designed: server-side sessions via `@supabase/ssr`, secure cookie attributes, idle and absolute timeouts to set at implementation. |
| V8 Authorization | Designed | No user roles today; admin token helper exists but no admin route. Designed RBAC: user, team viewer/member/admin/owner, platform admin, enforced server-side with RLS as second line. Owner-read-only billing policies already in schema. |
| V9 Self-contained tokens | N/A today | No JWTs issued by TRIAD. Supabase session tokens arrive with auth; validation rules to verify then. Admin token is an opaque env secret compared timing-safely, not a JWT. |
| V10 OAuth and OIDC | Designed | Optional OAuth providers via Supabase Auth after magic link; Centaur integration is REST with an API key, and no OAuth flow is claimed for it. |
| V11 Cryptography | Partial | HMAC webhook verification, timing-safe token comparison over SHA-256 digests, hashed IPs designed in schema, no home-grown crypto, no stored secrets. Gap: key rotation is manual; no KMS at this scale, stated plainly. |
| V12 Secure communication | Met | HTTPS on Render, HSTS header, upstream API over HTTPS with header auth, no mixed content, no external page resources. |
| V13 Configuration | Partial | Zero runtime dependencies, secrets in env only, `.env.example` placeholders, feature flags default to the honest off state for billing/auth/admin. Gap: no automated config or dependency scanning in CI yet. |
| V14 Data protection | Partial | No credential columns in schema, RLS deny-by-default, retention stated per table, localStorage-only user data today. Gap: retention enforcement job, export and deletion flows are designed, not built. |
| V15 Secure coding and architecture | Partial | Pure-function scoring with tests, threat model, three-layer integrity rules, zero-dependency surface. Gap: no SAST/DAST pipeline; manual review plus tests carry the load today. |
| V16 Security logging and error handling | Partial | Structured errors without stack leakage, in-memory audit ring with allowlisted fields, durable `audit_logs`/`security_events` designed. Gap: audit ring is process-local and lost on restart; no alerting yet (docs/monitoring.md). |
| V17 WebRTC | N/A | No WebRTC surface; not planned. |

## Level 2 verdict, honestly

TRIAD today is a public read-only research app with a signed
webhook receiver; for that surface, the live controls are close
to L2 intent, with header wiring and the CSP transitional
allowances as the named exceptions. **For the account and billing
product, TRIAD is not at ASVS L2**: authentication, MFA, session
management and RBAC are designed, not live, and L2 cannot be
claimed until they ship and pass requirement-level verification,
including the two-user RLS test and entitlement-denial tests.
Anyone quoting this document must quote that sentence with it.
