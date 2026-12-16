import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';

delete process.env.CENTAUR_API_KEY;
const { createAppServer, staticCacheControl } = await import('../src/server.js');

let server;
let base;
before(async () => {
  server = createAppServer();
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

const pub = (path) => readFile(new URL(`../public/${path}`, import.meta.url), 'utf8');

test('manifest makes TRIAD installable with brand icons', async () => {
  const manifest = JSON.parse(await pub('manifest.webmanifest'));
  assert.equal(manifest.name, 'TRIAD');
  assert.equal(manifest.display, 'standalone');
  assert.equal(manifest.theme_color, '#080B12');
  const sizes = manifest.icons.map((icon) => icon.sizes);
  assert.ok(sizes.includes('192x192'));
  assert.ok(sizes.includes('512x512'));
  assert.ok(manifest.icons.some((icon) => icon.purpose === 'maskable'));
  for (const icon of manifest.icons.filter((i) => i.type === 'image/png')) {
    const info = await stat(new URL(`../public${icon.src}`, import.meta.url));
    assert.ok(info.size > 500, icon.src);
  }
});

test('social and SEO meta point at the live build and OG image', async () => {
  const html = await pub('index.html');
  assert.match(html, /rel="canonical" href="https:\/\/triad-0sho\.onrender\.com\/"/);
  assert.match(html, /property="og:image" content="https:\/\/triad-0sho\.onrender\.com\/brand\/og-image\.png"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /rel="manifest" href="\/manifest\.webmanifest\?v=/);
  assert.match(html, /rel="apple-touch-icon" href="\/brand\/apple-touch-icon\.png"/);
  const og = await stat(new URL('../public/brand/og-image.png', import.meta.url));
  assert.ok(og.size > 10_000);
});

test('service worker caches the shell and never the API', async () => {
  const sw = await pub('sw.js');
  assert.match(sw, /triad-shell-v10/);
  assert.match(sw, /Network first/);
  assert.match(sw, /skipWaiting/);
  assert.match(sw, /clients\.claim/);
  assert.match(sw, /startsWith\('\/api\/'\)/);
  const app = await pub('app.js');
  assert.match(app, /serviceWorker\.register\('\/sw\.js\?v=/);
  assert.match(app, /updateViaCache: 'none'/);
});

test('keyboard shortcuts help is present and guarded while typing', async () => {
  const html = await pub('index.html');
  assert.match(html, /id="shortcuts"[^>]*role="dialog"/);
  assert.match(html, /aria-labelledby="shortcutsTitle"/);
  const app = await pub('app.js');
  assert.match(app, /isTypingTarget/);
  assert.match(app, /e\.key === '\?'/);
  assert.match(app, /e\.key === '\/'/);
});

test('print stylesheet hides chrome and uses paper colours', async () => {
  const css = await pub('styles.css');
  const print = css.slice(css.lastIndexOf('@media print'));
  assert.match(print, /@page\{margin:14mm\}/);
  assert.match(print, /\.sidebar,\.topbar,\.mobilenav/);
  assert.match(print, /background:#fff!important/);
});

test('static cache tiers revalidate shell and cache brand longer', () => {
  assert.equal(staticCacheControl('index.html'), 'no-cache');
  assert.equal(staticCacheControl('sw.js'), 'no-cache');
  assert.match(staticCacheControl('brand/og-image.png'), /max-age=86400/);
  assert.equal(staticCacheControl('app.js'), 'no-cache');
  assert.equal(staticCacheControl('styles.css'), 'no-cache');
});

test('static text is gzipped with an ETag and 304 revalidation', async () => {
  const res = await fetch(`${base}/styles.css`, { headers: { 'accept-encoding': 'gzip' } });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-encoding'), 'gzip');
  const etag = res.headers.get('etag');
  assert.ok(etag);
  await res.arrayBuffer();
  const again = await fetch(`${base}/styles.css`, { headers: { 'if-none-match': etag } });
  assert.equal(again.status, 304);
});

test('manifest and robots are served with honest types', async () => {
  const manifest = await fetch(`${base}/manifest.webmanifest`);
  assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
  const robots = await fetch(`${base}/robots.txt`);
  assert.match(await robots.text(), /Disallow: \/api\//);
});

test('submission drafts carry the live link and no hyphen copy', async () => {
  const x = await readFile(new URL('../docs/x-post.md', import.meta.url), 'utf8');
  assert.match(x, /https:\/\/triad-0sho\.onrender\.com/);
  assert.match(x, /@centaur_io/);
  const dm = await readFile(new URL('../docs/submission-dm.md', import.meta.url), 'utf8');
  assert.match(dm, /Live build: https:\/\/triad-0sho\.onrender\.com/);
  assert.doesNotMatch(dm, /\[LIVE LINK\]|\[GITHUB LINK\]/);
});
