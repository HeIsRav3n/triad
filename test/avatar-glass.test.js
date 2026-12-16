import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createAvatarProxy, validateAvatarUrl } from '../src/avatar.js';

delete process.env.CENTAUR_API_KEY;

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1, 0xff, 0xd9]);
const renAvatar = 'https://pbs.twimg.com/profile_images/2095340629534617600/gS66gUSA_400x400.jpg';
const champAvatar = 'https://centaur-telegram-assets-prod.s3.eu-west-1.amazonaws.com/channels/2200581721.jpg';

test('avatar allowlist accepts real X and Centaur Telegram hosts only', () => {
  assert.ok(validateAvatarUrl(renAvatar));
  assert.ok(validateAvatarUrl(champAvatar));
  for (const bad of [
    'http://pbs.twimg.com/a.jpg',
    'https://pbs.twimg.com.evil.example/a.jpg',
    'https://127.0.0.1/a.jpg',
    'https://user:pass@pbs.twimg.com/a.jpg',
    'https://pbs.twimg.com:8443/a.jpg',
    'https://images.example.com/a.jpg',
    'javascript:alert(1)',
  ]) assert.equal(validateAvatarUrl(bad), null, bad);
});

test('avatar proxy caches, revalidates redirects, and checks image bytes', async () => {
  let calls = 0;
  const proxy = createAvatarProxy({
    fetchImpl: async (url) => {
      calls += 1;
      if (url.includes('redirect')) {
        return new Response(null, { status: 302, headers: { location: renAvatar } });
      }
      return new Response(jpeg, { status: 200, headers: { 'content-type': 'image/jpeg' } });
    },
  });
  const first = await proxy.get('https://pbs.twimg.com/redirect/avatar.jpg');
  const second = await proxy.get('https://pbs.twimg.com/redirect/avatar.jpg');
  assert.equal(first.contentType, 'image/jpeg');
  assert.equal(second.cache, 'hit');
  assert.equal(calls, 2, 'one redirect plus one image fetch, then cache');

  const lying = createAvatarProxy({
    fetchImpl: async () => new Response('<script>no</script>', {
      status: 200, headers: { 'content-type': 'image/jpeg' },
    }),
  });
  await assert.rejects(() => lying.get(renAvatar), /did not match/);

  const escaping = createAvatarProxy({
    fetchImpl: async () => new Response(null, {
      status: 302, headers: { location: 'https://169.254.169.254/latest/meta-data' },
    }),
  });
  await assert.rejects(() => escaping.get(renAvatar), /not allowed/);
});

let server;
let base;
before(async () => {
  const { createAppServer } = await import('../src/server.js');
  server = createAppServer({
    avatarFetch: async () => new Response(jpeg, {
      status: 200, headers: { 'content-type': 'image/jpeg', 'content-length': String(jpeg.length) },
    }),
  });
  await new Promise((resolve) => server.listen(0, resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => server.close());

test('same-origin avatar endpoint serves image, ETag, cache and rejects SSRF', async () => {
  const res = await fetch(`${base}/api/avatar?url=${encodeURIComponent(renAvatar)}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/jpeg');
  assert.match(res.headers.get('cache-control'), /max-age=86400/);
  assert.ok(res.headers.get('etag'));
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), jpeg);

  const blocked = await fetch(`${base}/api/avatar?url=${encodeURIComponent('https://127.0.0.1/admin')}`);
  assert.equal(blocked.status, 400);

  const home = await fetch(`${base}/`);
  assert.match(home.headers.get('content-security-policy'), /img-src 'self' data:/);
  assert.doesNotMatch(home.headers.get('content-security-policy'), /img-src[^;]*https:/);
});

test('frontend routes avatars through proxy with initials only as fallback', async () => {
  const app = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /\/api\/avatar\?url=\$\{encodeURIComponent\(avatarUrl\)\}/);
  assert.match(app, /traderInitials/);
  assert.doesNotMatch(app, /onerror="this\.remove\(\)"/);
  assert.match(app, /document\.addEventListener\('error'/);
});

test('glassy colour design covers both themes and accessibility fallbacks', async () => {
  const css = await readFile(new URL('../public/styles.css', import.meta.url), 'utf8');
  for (const needle of [
    '--glass-bg:', '--orb-teal:', '--orb-blue:', '--orb-violet:',
    'backdrop-filter:blur(var(--glass-blur)) saturate(var(--glass-sat))',
    'html[data-theme="light"]',
    '.sidebar,.topbar,.mobilenav',
    '.guardianComposer',
    '@media(max-width:860px)',
    '@media(prefers-reduced-transparency:reduce)',
    '@media(prefers-reduced-motion:reduce)',
  ]) assert.ok(css.includes(needle), needle);
});
