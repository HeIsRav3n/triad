import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDatabaseConfig, storageStatus, createStorage, createExecutor } from '../src/storage.js';
import { parseAuthConfig, authStatus, can, requirePermission, requirePlatformAdmin, principalFromSession, resolvePrincipal, GUEST } from '../src/auth.js';

test('database config detects Neon and never leaks credentials in status', () => {
  const env = { DATABASE_URL: 'postgresql://user:secretpass@ep-example-123.us-east-2.aws.neon.tech/triad?sslmode=require' };
  assert.equal(parseDatabaseConfig(env).provider, 'neon');
  const status = JSON.stringify(storageStatus(env, 'driver-missing'));
  assert.ok(!status.includes('secretpass'));
  assert.match(status, /@neondatabase\/serverless/);
  assert.equal(storageStatus({}).mode, 'device-local');
  assert.equal(parseDatabaseConfig({ DATABASE_URL: 'mysql://x' }).configured, false);
});

test('executor reports unconfigured and driver-missing honestly', async () => {
  assert.equal((await createExecutor({})).state, 'unconfigured');
  const missing = await createExecutor(
    { DATABASE_URL: 'postgresql://u:p@ep-x.aws.neon.tech/db' },
    { importModule: async () => { throw new Error('not installed'); } });
  assert.equal(missing.state, 'driver-missing');
  assert.match(missing.install, /neondatabase/);
});

test('storage SQL is parameterized, mode separated and owner scoped', async () => {
  const calls = [];
  const query = async (text, params) => { calls.push({ text, params }); return [{ id: 'row1', ok: 1 }]; };
  const storage = createStorage({ query, env: {} });
  await storage.saveSnapshot({ snapshotKey: 'six-views', payload: { a: 1 }, mode: 'live', asOf: '2026-12-16T06:00:00Z' });
  const insert = calls.find((c) => /insert into public\.data_snapshots/.test(c.text));
  assert.match(insert.text, /on conflict \(snapshot_key, as_of\)/);
  assert.ok(!insert.text.includes('six-views'));
  assert.ok(calls.indexOf(insert) > 0, 'auto-schema DDL runs before first insert');
  await assert.rejects(() => storage.saveSnapshot({ snapshotKey: 'x', payload: {}, mode: 'mixed', asOf: 'now' }), /never mixed/);
  await storage.listReports('user-1');
  assert.match(calls.at(-1).text, /where user_id = \$1/);
  await assert.rejects(() => storage.listWatchlists(null), /guest data stays device local/);
  assert.equal((await storage.health()).ok, true);
});

test('unconfigured storage refuses writes instead of pretending durability', async () => {
  const storage = createStorage({ env: {} });
  await assert.rejects(() => storage.saveSnapshot({ snapshotKey: 'x', payload: {}, mode: 'live', asOf: 'now' }), /not configured/);
});

test('auth stays guest by default and refuses half configuration', () => {
  assert.equal(authStatus({}).guestDefault, true);
  assert.match(authStatus({}).note, /not faked/);
  const half = parseAuthConfig({ TRIAD_AUTH_ENABLED: '1', BETTER_AUTH_SECRET: 'short' });
  assert.equal(half.configured, false);
  assert.ok(half.problems.length >= 2);
  const full = parseAuthConfig({ TRIAD_AUTH_ENABLED: '1', BETTER_AUTH_SECRET: 'x'.repeat(40),
    BETTER_AUTH_URL: 'https://triad.example.com', DATABASE_URL: 'postgresql://u:p@ep-x.aws.neon.tech/db' });
  assert.equal(full.configured, true);
});

test('roles gate features, guests keep research, admin needs MFA', () => {
  assert.equal(can(GUEST, 'research:read'), true);
  assert.equal(can(GUEST, 'watchlist:sync'), false);
  assert.equal(requirePermission(GUEST, 'report:save').status, 401);
  assert.equal(requirePermission({ id: 'u', role: 'free' }, 'intelligence:advanced').status, 403);
  assert.equal(requirePlatformAdmin({ id: 'a', role: 'platform_admin', mfa: false }).ok, false);
  assert.equal(requirePlatformAdmin({ id: 'a', role: 'platform_admin', mfa: true }).ok, true);
});

test('session mapping never upgrades unknown roles', async () => {
  assert.equal(principalFromSession(null).role, 'guest');
  assert.equal(principalFromSession({ user: { id: 'u', role: 'superuser' } }).role, 'free');
  assert.equal(principalFromSession({ user: { id: 'u', role: 'free' }, organization: { id: 'o', role: 'owner' } }).role, 'team_admin');
  assert.equal((await resolvePrincipal({}, { env: {} })).role, 'guest');
});
