// TRIAD security helpers: pure functions, zero dependencies.
// Coordinator wiring (src/server.js is owned elsewhere):
//   import { securityHeaders, corsHeaders, isOriginAllowed,
//     parseAllowedOrigins, bodyTooLarge, MAX_BODY_BYTES,
//     validateTicker, validateHandle, validateId, validateLimit,
//     isAdminRequest, featureFlags, isFeatureEnabled,
//     auditLog, recordAudit } from './security.js';
//   - Merge securityHeaders() into every response (HTML, JSON, static).
//   - For /api/*, if req.headers.origin is present and not
//     isOriginAllowed(origin, parseAllowedOrigins(process.env)), the
//     request may still be served same-origin style, but no CORS grant
//     headers are emitted; merge corsHeaders(...) only when allowed.
//   - Replace the webhook 1_000_000 literal with MAX_BODY_BYTES /
//     bodyTooLarge(size) so the limit has one owner.
//   - Gate any future admin route with isAdminRequest(req.headers).
//   - recordAudit({action, actor, outcome}) on admin/billing/webhook
//     events; auditLog() returns a copy for a status endpoint.
//
// CSP notes, checked against public/index.html + public/app.js
// 2026-12-16: one module script (/app.js, plus /store.js, /product.js
// imports), one stylesheet (/styles.css), same-origin fetch only,
// same-origin SVG brand images, no external fonts, no eval, no
// workers, no inline <script> or <style> blocks. Two transitional
// exceptions live in app.js and are NOT fixed here (file ownership):
//   1. 18 inline style="..." attributes (dynamic bar widths, colours,
//      margins) -> style-src-attr 'unsafe-inline'.
//   2. 2 inline onclick="window.print()" handlers ->
//      script-src-attr 'unsafe-inline'.
// script-src / style-src themselves stay 'self', so injected inline
// script/style blocks still do not run in browsers that honour the
// *-attr directives (Chrome, Firefox). Safari falls back to
// script-src/style-src, where the print buttons and inline styles
// would be blocked: replace the two onclick handlers with
// addEventListener and move dynamic widths to CSS custom properties
// set via element.style (not an attribute, not blocked), then call
// contentSecurityPolicy({ transitionalInline: false }) and drop both
// *-attr allowances. Until that refactor lands, ship this CSP as-is
// or first in report-only mode; do not widen script-src itself.

import { createHash, timingSafeEqual } from 'node:crypto';

export const MAX_BODY_BYTES = 1_000_000; // matches existing webhook cap
export const DEFAULT_LIMIT = 25;
export const MAX_LIMIT = 100;

export function contentSecurityPolicy({ transitionalInline = true } = {}) {
  const directives = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "media-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "frame-src 'none'",
    "manifest-src 'self'",
  ];
  if (transitionalInline) {
    directives.push("script-src-attr 'unsafe-inline'");
    directives.push("style-src-attr 'unsafe-inline'");
  }
  return directives.join('; ');
}

// Header map for every response. HSTS is safe to send always:
// browsers ignore it over plain http://localhost, and Render serves
// the deployed app over HTTPS. No preload: that is a one-way door
// taken only once a custom domain is final.
export function securityHeaders(options = {}) {
  return {
    'content-security-policy': contentSecurityPolicy(options),
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'permissions-policy':
      'accelerometer=(), camera=(), geolocation=(), gyroscope=(), ' +
      'magnetometer=(), microphone=(), payment=(), usb=()',
    'cross-origin-opener-policy': 'same-origin',
    'cross-origin-resource-policy': 'same-origin',
    'x-permitted-cross-domain-policies': 'none',
  };
}

// ---- CORS: same-origin by default, explicit env allowlist only ----
// TRIAD_CORS_ORIGINS="https://app.example.com,https://admin.example.com"
// Exact origin match only. No wildcard, no reflection of arbitrary
// origins, no credentials grant: the API is read-only research data
// plus a signed webhook, and browsers never need cross-origin cookies.
export function parseAllowedOrigins(env = process.env) {
  const raw = env?.TRIAD_CORS_ORIGINS || '';
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter((s) => /^https?:\/\/[^\s/]+$/.test(s) && !s.includes('*'));
}

export function isOriginAllowed(origin, allowedOrigins = []) {
  if (!origin || typeof origin !== 'string') return false;
  return allowedOrigins.includes(origin.replace(/\/$/, ''));
}

// Returns {} when the origin is absent or not allowlisted, so the
// caller can always spread the result. Vary: Origin is emitted
// whenever an Origin header was present, allowed or not, so caches
// never serve a CORS grant to the wrong origin.
export function corsHeaders(origin, allowedOrigins = [], { methods = 'GET, POST, OPTIONS' } = {}) {
  if (!origin) return {};
  if (!isOriginAllowed(origin, allowedOrigins)) return { vary: 'Origin' };
  return {
    'access-control-allow-origin': origin.replace(/\/$/, ''),
    'access-control-allow-methods': methods,
    'access-control-allow-headers': 'content-type, x-triad-admin-token',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

// ---- Request size ----
export function bodyTooLarge(byteLength, maxBytes = MAX_BODY_BYTES) {
  return !Number.isFinite(byteLength) || byteLength < 0 || byteLength > maxBytes;
}

// Content-Length pre-check before reading a body. Returns true when
// the declared length already exceeds the cap (reject with 413
// without buffering). Missing/garbled length returns false: the
// streaming byte count via bodyTooLarge stays authoritative.
export function declaredBodyTooLarge(headers = {}, maxBytes = MAX_BODY_BYTES) {
  const declared = Number(headers['content-length']);
  return Number.isFinite(declared) && declared > maxBytes;
}

// ---- Input validation ----
// Each validator returns { ok, value } or { ok: false, error }.
// Values are normalised (trimmed, ticker uppercased) so callers use
// result.value, never the raw query string.
const fail = (error) => ({ ok: false, value: null, error });
const pass = (value) => ({ ok: true, value, error: null });

// Tickers across crypto/equities/commodities/indices: BTC, NVDA,
// BRK.B, ^GSPC style index marks, GC=F style futures marks, pairs
// like BTC-USD / BTC/USD. Letters, digits and . - / ^ = only.
export function validateTicker(input) {
  if (typeof input !== 'string') return fail('Ticker must be text.');
  const value = input.trim().toUpperCase();
  if (!value) return fail('Pass a ticker or asset name.');
  if (value.length > 20) return fail('Ticker is too long.');
  if (!/^[A-Z0-9][A-Z0-9.\-/^=]*$/.test(value)) {
    return fail('Ticker may only contain letters, digits, dot, hyphen, slash, caret and equals characters.');
  }
  return pass(value);
}

// Trader handles: sample handles are lowercase words; live handles
// may carry @, dots, underscores, hyphens. One leading @ is stripped.
export function validateHandle(input) {
  if (typeof input !== 'string') return fail('Handle must be text.');
  const value = input.trim().replace(/^@/, '');
  if (!value) return fail('Pass a tracked trader name or handle.');
  if (value.length > 64) return fail('Handle is too long.');
  if (!/^[A-Za-z0-9][A-Za-z0-9._\- ]*$/.test(value)) {
    return fail('Handle may only contain letters, digits, spaces, dot, underscore and hyphen characters.');
  }
  return pass(value);
}

// Generic opaque id (thesis id, report id, watchlist item key):
// URL-safe, bounded, no path separators or traversal sequences.
export function validateId(input, { maxLength = 128 } = {}) {
  if (typeof input !== 'string') return fail('Id must be text.');
  const value = input.trim();
  if (!value) return fail('Id is required.');
  if (value.length > maxLength) return fail('Id is too long.');
  if (value.includes('..') || !/^[A-Za-z0-9][A-Za-z0-9._:\-]*$/.test(value)) {
    return fail('Id may only contain letters, digits, dot, underscore, colon and hyphen characters.');
  }
  return pass(value);
}

// limit query param: absent -> default, numeric strings clamped to
// [1, max], anything else is an error rather than a silent guess.
// Note the documented Centaur trap: the Leaders' Book upstream read
// rejects a limit parameter entirely; that is handled in the
// Centaur client, this validator is for TRIAD's own routes.
export function validateLimit(input, { defaultLimit = DEFAULT_LIMIT, max = MAX_LIMIT } = {}) {
  if (input === undefined || input === null || input === '') return pass(defaultLimit);
  const n = typeof input === 'number' ? input : Number(String(input).trim());
  if (!Number.isFinite(n) || !Number.isInteger(n)) return fail('Limit must be a whole number.');
  return pass(Math.min(max, Math.max(1, n)));
}

// ---- Admin token ----
// Future admin routes only; no admin route exists today. Token comes
// from TRIAD_ADMIN_TOKEN (server env, never shipped to the browser),
// presented as `x-triad-admin-token` or `Authorization: Bearer ...`.
// Comparison hashes both sides first so timingSafeEqual always sees
// equal-length buffers and length does not leak. Unset/empty env
// token fails closed: every check returns false.
const sha256 = (s) => createHash('sha256').update(String(s), 'utf8').digest();

export function timingSafeStringEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  return timingSafeEqual(sha256(a), sha256(b));
}

export function isAdminRequest(headers = {}, env = process.env) {
  const expected = env?.TRIAD_ADMIN_TOKEN;
  if (!expected || typeof expected !== 'string' || expected.length < 16) return false;
  const presented =
    headers['x-triad-admin-token'] ||
    (typeof headers.authorization === 'string' && headers.authorization.startsWith('Bearer ')
      ? headers.authorization.slice('Bearer '.length)
      : null);
  if (!presented || typeof presented !== 'string') return false;
  return timingSafeStringEqual(presented, expected);
}

// ---- Feature flags: local defaults, env override, no remote fetch ----
// Defaults describe today's honest state: sample/live data and
// polling alerts on, account sync/billing/admin off because they
// are designed, not live. Override per flag with
// TRIAD_FLAG_<NAME>=true|false, or a JSON object in TRIAD_FLAGS.
export const FEATURE_FLAG_DEFAULTS = Object.freeze({
  liveData: true, // only takes effect when CENTAUR_API_KEY is set
  sampleMode: true,
  pollingAlerts: true,
  webhookAlerts: false, // receiver built; registration is an operator step
  accountSync: false, // Neon Postgres schema shipped; auth not wired
  billing: false, // design only, see docs/billing.md
  adminRoutes: false, // no admin route exists yet
  groundedAi: true,
  llmPhrasing: false, // optional future layer behind retrieval contract
});

export function featureFlags(env = process.env) {
  const flags = { ...FEATURE_FLAG_DEFAULTS };
  if (env?.TRIAD_FLAGS) {
    try {
      const parsed = JSON.parse(env.TRIAD_FLAGS);
      for (const key of Object.keys(flags)) {
        if (typeof parsed?.[key] === 'boolean') flags[key] = parsed[key];
      }
    } catch {
      // Malformed JSON keeps defaults: fail to the known state.
    }
  }
  for (const key of Object.keys(flags)) {
    const envKey = `TRIAD_FLAG_${key.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}`;
    if (env?.[envKey] === 'true') flags[key] = true;
    else if (env?.[envKey] === 'false') flags[key] = false;
  }
  return Object.freeze(flags);
}

export function isFeatureEnabled(name, env = process.env) {
  return featureFlags(env)[name] === true;
}

// ---- Audit log: in-memory ring buffer ----
// Process-local by design for this build: enough for a status read
// and incident triage, lost on restart, never a compliance record.
// The durable home is public.audit_logs in the platform migration.
// Entries are capped and fields are allowlisted so a caller cannot
// accidentally log a token, key or raw body through this helper.
export const AUDIT_LOG_CAPACITY = 500;
const auditRing = [];

export function recordAudit(entry = {}, { now = () => new Date().toISOString() } = {}) {
  const safe = {
    at: now(),
    action: String(entry.action || 'unknown').slice(0, 80),
    actor: String(entry.actor || 'system').slice(0, 80),
    outcome: ['ok', 'denied', 'error', 'duplicate', 'accepted'].includes(entry.outcome) ? entry.outcome : 'ok',
    detail: entry.detail ? String(entry.detail).slice(0, 200) : null,
  };
  auditRing.push(safe);
  if (auditRing.length > AUDIT_LOG_CAPACITY) {
    auditRing.splice(0, auditRing.length - AUDIT_LOG_CAPACITY);
  }
  return safe;
}

export function auditLog() {
  return auditRing.map((e) => ({ ...e }));
}

export function clearAuditLog() {
  auditRing.length = 0;
}
