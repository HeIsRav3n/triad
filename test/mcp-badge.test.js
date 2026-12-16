import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMcpBody, handleMcpMessage, MCP_TOOLS, summariseVerdict } from '../src/mcp.js';
import { verdictBadgeSvg } from '../src/badge.js';
import { createAppServer } from '../src/server.js';

const payload = {
  mode: 'live',
  asset: { name: 'Bitcoin', ticker: 'BTC' },
  verdict: { verdict: 'FADE', score: -34, reason: 'Crowd long into smart money short', crowdDirection: 'long', coverage: 5, coverageTotal: 6, capped: true },
  layers: { trader: 'Weak source.', trade: 'Trade score.', thesis: 'Two theses.' },
};
const tools = {
  checkAsset: async (t) => (t === 'BTC' ? payload : null),
  traderReceipts: async (r) => (r === 'alice' ? { trader: { name: 'Alice' }, assessment: { label: 'Proven', sampleSize: 40 } } : { notFound: true }),
  overview: async () => ({ crowded: ['BTC'] }),
  ask: async () => ({ answer: 'Grounded answer.', citations: [{ id: 1 }] }),
};

test('mcp initialize negotiates version and advertises tools', async () => {
  const r = await handleMcpMessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } }, tools);
  assert.equal(r.result.protocolVersion, '2025-03-26');
  assert.ok(r.result.capabilities.tools);
  const l = await handleMcpMessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools);
  assert.deepEqual(l.result.tools.map((t) => t.name), MCP_TOOLS.map((t) => t.name));
  assert.ok(l.result.tools.every((t) => t.annotations.readOnlyHint));
});

test('mcp second_opinion returns verdict text and structured content', async () => {
  const r = await handleMcpMessage({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'second_opinion', arguments: { ticker: 'BTC' } } }, tools);
  assert.match(r.result.content[0].text, /Bitcoin \(BTC\): FADE, score −34 on live Centaur data/);
  assert.match(r.result.content[0].text, /Capped/);
  assert.equal(r.result.structuredContent.verdict.verdict, 'FADE');
  assert.equal(r.result.isError, false);
});

test('mcp errors are honest: unknown tool, missing args, no match, notifications', async () => {
  assert.equal((await handleMcpMessage({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'nope' } }, tools)).error.code, -32602);
  assert.equal((await handleMcpMessage({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'second_opinion', arguments: {} } }, tools)).error.code, -32602);
  const miss = await handleMcpMessage({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'second_opinion', arguments: { ticker: 'ZZZ' } } }, tools);
  assert.equal(miss.result.isError, true);
  assert.equal(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools), null);
  assert.equal((await handleMcpMessage({ jsonrpc: '2.0', id: 7, method: 'resources/list' }, tools)).error.code, -32601);
  assert.equal((await handleMcpMessage({ id: 8 }, tools)).error.code, -32600);
  const t = await handleMcpMessage({ jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'trader_receipts', arguments: { trader: 'alice' } } }, tools);
  assert.match(t.result.content[0].text, /Alice: Proven on 40/);
});

test('mcp batches drop notifications', async () => {
  const out = await handleMcpBody([{ jsonrpc: '2.0', method: 'notifications/initialized' }, { jsonrpc: '2.0', id: 1, method: 'ping' }], tools);
  assert.equal(out.length, 1);
  assert.equal(summariseVerdict(null), 'No tracked asset matched that ticker.');
});

test('badge shows verdict colour and escapes input', () => {
  const svg = verdictBadgeSvg({ query: 'BTC', payload });
  assert.match(svg, /TRIAD BTC/);
  assert.match(svg, /FADE −34/);
  assert.match(svg, /#d9483b/);
  const bad = verdictBadgeSvg({ query: '<script>', payload: null });
  assert.ok(!bad.includes('<script>'));
  assert.match(bad, /no data/);
});

test('server exposes /mcp and /badge end to end in sample mode', async () => {
  delete process.env.CENTAUR_API_KEY;
  const server = createAppServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const call = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'second_opinion', arguments: { ticker: 'BTC' } } }) });
    assert.equal(call.status, 200);
    const j = await call.json();
    assert.match(j.result.content[0].text, /\(BTC\): (FOLLOW|FADE|NO EDGE)/);
    assert.equal((await fetch(`${base}/mcp`)).status, 405);
    const note = await fetch(`${base}/mcp`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
    assert.equal(note.status, 202);
    const badge = await fetch(`${base}/badge/BTC.svg`);
    assert.equal(badge.status, 200);
    assert.match(badge.headers.get('content-type'), /image\/svg\+xml/);
    assert.match(await badge.text(), /TRIAD BTC/);
    const share = await fetch(`${base}/v/BTC`);
    assert.match(await share.text(), /og:title" content="BTC: /);
  } finally {
    await new Promise((r) => server.close(r));
  }
});
