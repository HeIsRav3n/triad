import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createStorage, SNAPSHOT_SCHEMA_STATEMENTS, ACCOUNT_SCHEMA_STATEMENTS,
} from '../src/storage.js';

// Live failure this guards: Neon project created empty, migrations never
// applied, first snapshot insert died 42P01 and history fell back to
// ephemeral local storage. Adapter must bootstrap its own tables.

const isDdl = (text) => /^\s*create (unique index|index|table)/i.test(text);

test('automatic schema DDL is idempotent and non-destructive', () => {
  for (const statement of [...SNAPSHOT_SCHEMA_STATEMENTS, ...ACCOUNT_SCHEMA_STATEMENTS]) {
    assert.match(statement, /create (table|unique index|index) if not exists/i, statement);
    assert.doesNotMatch(statement, /\b(drop|alter|truncate|delete)\b/i, statement);
  }
  const joined = SNAPSHOT_SCHEMA_STATEMENTS.join('\n');
  assert.match(joined, /create table if not exists public\.data_snapshots/);
  assert.match(joined, /unique \(snapshot_key, as_of\)/);
  assert.match(joined, /create unique index if not exists \w+ on public\.data_snapshots \(snapshot_key, as_of\)/);
  for (const col of ['snapshot_key', 'kind', 'asset_key', 'payload jsonb', 'mode', 'as_of timestamptz', 'created_at']) {
    assert.ok(joined.includes(col), `data_snapshots DDL missing ${col}`);
  }
});

test('snapshot DDL runs before first insert/load, once per process', async () => {
  const calls = [];
  const query = async (text, params) => { calls.push({ text, params }); return [{ id: 'row1', payload: { id: 'b1', capturedAt: 't', mode: 'live' } }]; };
  const storage = createStorage({ query, env: {} });

  await storage.saveSnapshot({ snapshotKey: 'six-views', payload: { a: 1 }, mode: 'live', asOf: '2026-12-16T07:06:53Z' });
  const insertAt = calls.findIndex((c) => /insert into public\.data_snapshots/.test(c.text));
  assert.equal(insertAt, SNAPSHOT_SCHEMA_STATEMENTS.length, 'all snapshot DDL precedes insert');
  assert.ok(calls.slice(0, insertAt).every((c) => isDdl(c.text)));

  await storage.listSnapshots({});
  await storage.listSnapshotBundles({});
  await storage.getSnapshot('row1');
  const ddlCount = calls.filter((c) => isDdl(c.text)).length;
  assert.equal(ddlCount, SNAPSHOT_SCHEMA_STATEMENTS.length, 'DDL not repeated on later snapshot calls');
  assert.ok(!calls.some((c) => /intelligence_reports|watchlists/.test(c.text) && isDdl(c.text)),
    'account DDL stays lazy until account data is used');
});

test('concurrent first snapshot calls share one schema bootstrap', async () => {
  const calls = [];
  const query = async (text) => {
    calls.push(text);
    await new Promise((r) => setTimeout(r, 5));
    return [{ id: 'row1', payload: { id: 'b1', capturedAt: 't', mode: 'live' } }];
  };
  const storage = createStorage({ query, env: {} });
  await Promise.all([
    storage.saveSnapshot({ snapshotKey: 'k', payload: {}, mode: 'live', asOf: '2026-12-16T07:00:00Z' }),
    storage.listSnapshotBundles({}),
    storage.listSnapshots({}),
  ]);
  assert.equal(calls.filter(isDdl).length, SNAPSHOT_SCHEMA_STATEMENTS.length);
});

test('account tables bootstrap before reports/watchlists, once', async () => {
  const calls = [];
  const query = async (text, params) => { calls.push({ text, params }); return [{ id: 'r1', name: 'Core' }]; };
  const storage = createStorage({ query, env: {} });
  await storage.saveReport('user-1', { reportType: 'asset', title: 'BTC', mode: 'live', payload: {} });
  const insertAt = calls.findIndex((c) => /insert into public\.intelligence_reports/.test(c.text));
  assert.equal(insertAt, ACCOUNT_SCHEMA_STATEMENTS.length);
  await storage.listReports('user-1');
  await storage.saveWatchlist('user-1', 'Core');
  await storage.listWatchlists('user-1');
  assert.equal(calls.filter((c) => isDdl(c.text)).length, ACCOUNT_SCHEMA_STATEMENTS.length);
});

test('ensureSchema bootstraps both groups explicitly', async () => {
  const calls = [];
  const query = async (text) => { calls.push(text); return []; };
  const storage = createStorage({ query, env: {} });
  const result = await storage.ensureSchema();
  assert.equal(result.ok, true);
  assert.deepEqual(result.tables, ['data_snapshots', 'intelligence_reports', 'watchlists']);
  assert.equal(calls.length, SNAPSHOT_SCHEMA_STATEMENTS.length + ACCOUNT_SCHEMA_STATEMENTS.length);
  await storage.ensureSchema();
  assert.equal(calls.length, SNAPSHOT_SCHEMA_STATEMENTS.length + ACCOUNT_SCHEMA_STATEMENTS.length, 'second ensure is a no-op');
});

test('schema failure is honest, secret safe, blocks insert, and retries next call', async () => {
  const calls = [];
  let failDdl = true;
  const query = async (text) => {
    calls.push(text);
    if (failDdl && isDdl(text)) {
      const err = new Error('permission denied postgresql://user:secretpass@ep-x.aws.neon.tech/triad');
      err.code = '42501';
      throw err;
    }
    return [{ id: 'row1' }];
  };
  const storage = createStorage({ query, env: {} });
  await assert.rejects(
    () => storage.saveSnapshot({ snapshotKey: 'k', payload: {}, mode: 'live', asOf: '2026-12-16T07:00:00Z' }),
    (err) => {
      assert.match(err.message, /automatic schema \(snapshots\) failed \(42501\)/);
      assert.ok(!err.message.includes('secretpass'));
      assert.equal(err.code, '42501');
      return true;
    });
  assert.ok(!calls.some((t) => /insert into/.test(t)), 'insert never attempted when schema failed');

  failDdl = false;
  const row = await storage.saveSnapshot({ snapshotKey: 'k', payload: {}, mode: 'live', asOf: '2026-12-16T07:00:00Z' });
  assert.equal(row.id, 'row1', 'failure not cached for process life; retry bootstraps and inserts');
});
