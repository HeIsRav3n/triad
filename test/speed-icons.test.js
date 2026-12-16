import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

delete process.env.CENTAUR_API_KEY;
const { createAppServer, staticCacheControl } = await import('../src/server.js');
const { rightSizeAvatarUrl } = await import('../src/avatar.js');

let server;
let base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const pub = (path) => readFile(new URL(`../public/${path}`, import.meta.url), 'utf8');

test('versioned assets are immutable, unversioned code revalidates', async () => {
  assert.match(staticCacheControl('app.js', true), /immutable/);
  assert.equal(staticCacheControl('app.js'), 'no-cache');
  const res = await fetch(`${base}/app.js?v=20261216h`, { headers: { 'accept-encoding': 'br' } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('cache-control'), /immutable/);
  assert.ok(res.headers.get('etag'));
  await res.arrayBuffer();
});

test('overview JSON is compressed and slimmed', async () => {
  const res = await fetch(`${base}/api/overview`, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  const body = await res.json();
  assert.ok(body.data.topTraders.length >= 1);
  assert.equal(body.data.topTraders[0].trader.name, body.data.topTraders[0].name, 'nested identity stays slim');
  assert.equal(body.data.topTraders[0].trader.source, undefined, 'no source duplication');
  assert.equal(body.data.topTraders[0].windows, undefined, 'no windows on overview rows');
  for (const thesis of body.data.thesisDevelopments) {
    for (const backer of thesis.backers) {
      assert.equal(backer.windows, undefined, 'backer chips stay slim');
      assert.ok(backer.name, 'backer identity present');
    }
  }
});

test('avatar URLs are right sized for small slots', () => {
  const url = rightSizeAvatarUrl(new URL('https://pbs.twimg.com/profile_images/1/a_400x400.jpg'));
  assert.match(url.pathname, /_bigger\.jpg$/);
  const other = rightSizeAvatarUrl(new URL('https://cdn1.telesco.pe/file/a.jpg'));
  assert.equal(other.pathname, '/file/a.jpg');
});

test('3D section icons exist, are small and wired into panels and nav', async () => {
  const names = ['signalproof', 'crowdshift', 'thesisradar', 'guardian', 'intelligence', 'evidence', 'discover', 'watchlist', 'reports', 'cli'];
  for (const name of names) {
    const info = await stat(new URL(`../public/brand/sections/${name}.svg`, import.meta.url));
    assert.ok(info.size > 1000 && info.size < 30000, `${name} ${info.size}`);
    const res = await fetch(`${base}/brand/sections/${name}.svg?v=20261216h`);
    assert.equal(res.status, 200, name);
    await res.arrayBuffer();
  }
  const app = await pub('app.js');
  assert.match(app, /sectionIcon\('signalproof'/);
  assert.match(app, /sectionIcon\('crowdshift'/);
  assert.match(app, /sectionIcon\('thesisradar'/);
  assert.match(app, /ROUTE_SECTION_ICON/);
  assert.doesNotMatch(app, /api\('\/api\/health'\)\.then\(\(h\) => \{ setMode/);
  const html = await pub('index.html');
  assert.match(html, /modulepreload/);
  assert.match(html, /bootSkeleton/);
  assert.match(html, /brand\/sections\/guardian\.svg/);
});
