import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAppServer } from '../src/server.js';

async function withServer(fn) {
  const server = createAppServer();
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base); } finally { server.close(); }
}

test('security headers and CSP on API and page', async () => {
  await withServer(async (base) => {
    const api = await fetch(`${base}/api/health`);
    assert.match(api.headers.get('content-security-policy') || '', /default-src 'self'/);
    assert.equal(api.headers.get('x-content-type-options'), 'nosniff');
    const data = (await api.json()).data;
    assert.ok(data.circuitBreaker);
    assert.ok(data.freshnessThresholds);
    const page = await fetch(`${base}/`);
    assert.match(page.headers.get('content-security-policy') || '', /frame-ancestors 'none'/);
  });
});

test('admin status fails closed without token, works with operator token', async () => {
  await withServer(async (base) => {
    const denied = await fetch(`${base}/api/admin/status`);
    assert.equal(denied.status, 401);
    process.env.TRIAD_ADMIN_TOKEN = 'test-operator-token-123456';
    try {
      const ok = await fetch(`${base}/api/admin/status`, { headers: { 'x-triad-admin-token': 'test-operator-token-123456' } });
      assert.equal(ok.status, 200);
      const data = (await ok.json()).data;
      assert.ok(data.integration.circuitBreaker);
      assert.ok(data.pipeline.dataQuality.theses);
      assert.ok(data.featureFlags);
      assert.match(data.note, /Not multiuser admin/);
    } finally { delete process.env.TRIAD_ADMIN_TOKEN; }
  });
});

test('AI answer carries validated claims and provenance', async () => {
  await withServer(async (base) => {
    const res = await fetch(`${base}/api/ai?q=${encodeURIComponent('Which assets have positioning disagreements?')}`);
    const data = (await res.json()).data;
    assert.ok(Array.isArray(data.claims));
    for (const c of data.claims) {
      assert.ok(c.id && c.validationStatus && c.retrievedAt);
      assert.ok(Array.isArray(c.supportingRecordIds));
    }
    assert.ok(data.citationValidation);
  });
});
