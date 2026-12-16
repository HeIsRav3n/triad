import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_BODY_BYTES,
  contentSecurityPolicy,
  securityHeaders,
  parseAllowedOrigins,
  isOriginAllowed,
  corsHeaders,
  bodyTooLarge,
  declaredBodyTooLarge,
  validateTicker,
  validateHandle,
  validateId,
  validateLimit,
  timingSafeStringEqual,
  isAdminRequest,
  FEATURE_FLAG_DEFAULTS,
  featureFlags,
  isFeatureEnabled,
  AUDIT_LOG_CAPACITY,
  recordAudit,
  auditLog,
  clearAuditLog,
} from '../src/security.js';

test('CSP keeps scripts and styles self-only with transitional attr allowances', () => {
  const csp = contentSecurityPolicy();
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /script-src 'self';/);
  assert.match(csp, /style-src 'self';/);
  assert.match(csp, /object-src 'none'/);
  assert.match(csp, /frame-ancestors 'none'/);
  assert.match(csp, /base-uri 'self'/);
  // Transitional: inline style attributes + 2 print onclick handlers.
  assert.match(csp, /style-src-attr 'unsafe-inline'/);
  assert.match(csp, /script-src-attr 'unsafe-inline'/);
  assert.ok(!/script-src 'self' 'unsafe-inline'/.test(csp));
  const strict = contentSecurityPolicy({ transitionalInline: false });
  assert.ok(!strict.includes('unsafe-inline'));
});

test('securityHeaders covers the baseline set', () => {
  const h = securityHeaders();
  assert.equal(h['x-content-type-options'], 'nosniff');
  assert.equal(h['x-frame-options'], 'DENY');
  assert.equal(h['referrer-policy'], 'no-referrer');
  assert.match(h['strict-transport-security'], /max-age=31536000/);
  assert.match(h['permissions-policy'], /camera=\(\)/);
  assert.ok(h['content-security-policy'].includes("default-src 'self'"));
});

test('CORS defaults to same-origin: no allowlist, no grant', () => {
  assert.deepEqual(parseAllowedOrigins({}), []);
  assert.equal(isOriginAllowed('https://evil.example', []), false);
  assert.deepEqual(corsHeaders('https://evil.example', []), { vary: 'Origin' });
  assert.deepEqual(corsHeaders(undefined, []), {});
});

test('CORS allowlist is exact-match, wildcard entries are dropped', () => {
  const allowed = parseAllowedOrigins({
    TRIAD_CORS_ORIGINS: 'https://app.example.com/, *, https://*.example.com, notaurl',
  });
  assert.deepEqual(allowed, ['https://app.example.com']);
  assert.equal(isOriginAllowed('https://app.example.com', allowed), true);
  assert.equal(isOriginAllowed('https://sub.app.example.com', allowed), false);
  const grant = corsHeaders('https://app.example.com', allowed);
  assert.equal(grant['access-control-allow-origin'], 'https://app.example.com');
  assert.equal(grant.vary, 'Origin');
  assert.ok(!('access-control-allow-credentials' in grant));
});

test('body size helpers enforce the 1MB cap', () => {
  assert.equal(MAX_BODY_BYTES, 1_000_000);
  assert.equal(bodyTooLarge(999_999), false);
  assert.equal(bodyTooLarge(1_000_001), true);
  assert.equal(bodyTooLarge(Number.NaN), true);
  assert.equal(declaredBodyTooLarge({ 'content-length': '2000000' }), true);
  assert.equal(declaredBodyTooLarge({ 'content-length': '12' }), false);
  assert.equal(declaredBodyTooLarge({}), false);
});

test('validateTicker normalises and rejects junk', () => {
  assert.deepEqual(validateTicker(' btc '), { ok: true, value: 'BTC', error: null });
  assert.equal(validateTicker('BRK.B').ok, true);
  assert.equal(validateTicker('BTC-USD').ok, true);
  assert.equal(validateTicker('').ok, false);
  assert.equal(validateTicker('<script>').ok, false);
  assert.equal(validateTicker('BTC;DROP').ok, false);
  assert.equal(validateTicker(null).ok, false);
  assert.equal(validateTicker('A'.repeat(21)).ok, false);
});

test('validateHandle strips one @ and rejects junk', () => {
  assert.equal(validateHandle('@basispoint').value, 'basispoint');
  assert.equal(validateHandle('north peak').ok, true);
  assert.equal(validateHandle('a/b').ok, false);
  assert.equal(validateHandle('').ok, false);
  assert.equal(validateHandle(42).ok, false);
});

test('validateId blocks traversal and separators', () => {
  assert.equal(validateId('thesis_123-abc').ok, true);
  assert.equal(validateId('../etc/passwd').ok, false);
  assert.equal(validateId('a/b').ok, false);
  assert.equal(validateId('').ok, false);
});

test('validateLimit defaults, clamps and rejects non-integers', () => {
  assert.equal(validateLimit(undefined).value, 25);
  assert.equal(validateLimit('').value, 25);
  assert.equal(validateLimit('10').value, 10);
  assert.equal(validateLimit('0').value, 1);
  assert.equal(validateLimit('9999').value, 100);
  assert.equal(validateLimit('abc').ok, false);
  assert.equal(validateLimit('2.5').ok, false);
});

test('admin token check fails closed and compares timing-safely', () => {
  const env = { TRIAD_ADMIN_TOKEN: 'a-long-enough-admin-token' };
  assert.equal(isAdminRequest({ 'x-triad-admin-token': 'a-long-enough-admin-token' }, env), true);
  assert.equal(isAdminRequest({ authorization: 'Bearer a-long-enough-admin-token' }, env), true);
  assert.equal(isAdminRequest({ 'x-triad-admin-token': 'wrong-token-value-here' }, env), false);
  assert.equal(isAdminRequest({}, env), false);
  assert.equal(isAdminRequest({ 'x-triad-admin-token': 'anything' }, {}), false);
  // Short env tokens are treated as unset: fail closed.
  assert.equal(isAdminRequest({ 'x-triad-admin-token': 'short' }, { TRIAD_ADMIN_TOKEN: 'short' }), false);
  assert.equal(timingSafeStringEqual('same', 'same'), true);
  assert.equal(timingSafeStringEqual('same', 'diff'), false);
  assert.equal(timingSafeStringEqual('', ''), false);
});

test('feature flags default to honest state and accept env overrides', () => {
  assert.equal(FEATURE_FLAG_DEFAULTS.billing, false);
  assert.equal(FEATURE_FLAG_DEFAULTS.accountSync, false);
  assert.equal(featureFlags({}).groundedAi, true);
  assert.equal(featureFlags({ TRIAD_FLAG_BILLING: 'true' }).billing, true);
  assert.equal(featureFlags({ TRIAD_FLAG_GROUNDED_AI: 'false' }).groundedAi, false);
  assert.equal(featureFlags({ TRIAD_FLAGS: '{"billing":true,"nope":true}' }).billing, true);
  assert.equal(featureFlags({ TRIAD_FLAGS: 'not json' }).billing, false);
  assert.equal(isFeatureEnabled('billing', {}), false);
  assert.equal(isFeatureEnabled('unknownFlag', {}), false);
});

test('audit ring buffer caps, allowlists fields and copies out', () => {
  clearAuditLog();
  recordAudit({ action: 'webhook.received', actor: 'centaur', outcome: 'ok', token: 'secret' });
  const first = auditLog();
  assert.equal(first.length, 1);
  assert.equal(first[0].action, 'webhook.received');
  assert.ok(!('token' in first[0]));
  first[0].action = 'mutated';
  assert.equal(auditLog()[0].action, 'webhook.received');
  for (let i = 0; i < AUDIT_LOG_CAPACITY + 5; i += 1) {
    recordAudit({ action: `evt.${i}` });
  }
  assert.equal(auditLog().length, AUDIT_LOG_CAPACITY);
  assert.equal(auditLog().at(-1).action, `evt.${AUDIT_LOG_CAPACITY + 4}`);
  clearAuditLog();
  assert.equal(auditLog().length, 0);
});
