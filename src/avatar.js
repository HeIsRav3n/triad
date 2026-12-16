// Guarded trader-avatar proxy.
//
// Live Centaur records carry real X and Telegram avatar URLs. Loading
// those directly from the browser is fragile: hotlink rules, referrer
// policy, mixed content checks in embedded browsers, and screenshot or
// proxy environments can all leave only the initials fallback visible.
// Serving the image same-origin fixes that without weakening security:
// HTTPS only, an explicit host allowlist, no credentials or custom
// ports, redirects revalidated hop by hop, bounded size and time,
// image content-type plus magic-byte checks, and a small TTL cache.

const ALLOWED_HOSTS = new Set([
  'pbs.twimg.com',
  'abs.twimg.com',
  'centaur-telegram-assets-prod.s3.eu-west-1.amazonaws.com',
  'cdn1.telesco.pe',
  'cdn2.telesco.pe',
  'cdn3.telesco.pe',
  'cdn4.telesco.pe',
  'cdn5.telesco.pe',
  'telegram.org',
  't.me',
]);

const IMAGE_TYPES = new Map([
  ['image/jpeg', 'jpeg'],
  ['image/jpg', 'jpeg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['image/avif', 'avif'],
]);

export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
export const AVATAR_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const AVATAR_CACHE_MAX = 500;
// Entry count alone does not bound memory: 500 images near the
// 2MB per image cap would hold about 1GB. The cache also carries
// a total byte budget and evicts least recently used entries.
export const AVATAR_CACHE_MAX_BYTES = 32 * 1024 * 1024;

// X serves the same avatar at several sizes by suffix. Records carry
// the 400px original (about 26KB) for a 30 to 52px slot; the 73px
// bigger variant is sharp at those sizes for a fraction of the bytes.
export function rightSizeAvatarUrl(url) {
  if (url.hostname.toLowerCase() === 'pbs.twimg.com') {
    url.pathname = url.pathname.replace(/_400x400(\.[a-z]+)$/i, '_bigger$1');
  }
  return url;
}

export function validateAvatarUrl(raw) {
  if (typeof raw !== 'string' || raw.length < 12 || raw.length > 2048) return null;
  let url;
  try { url = new URL(raw); } catch { return null; }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password || url.port) return null;
  if (!ALLOWED_HOSTS.has(url.hostname.toLowerCase())) return null;
  // Avatar paths never need credentials, fragments, or traversal-ish
  // encodings. Query strings stay allowed because CDNs sign some URLs.
  if (url.hash) return null;
  return url;
}

function sniffImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'webp';
  if (bytes.length >= 6 && ['GIF87a', 'GIF89a'].includes(String.fromCharCode(...bytes.slice(0, 6)))) return 'gif';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(4, 8)) === 'ftyp'
    && ['avif', 'avis'].includes(String.fromCharCode(...bytes.slice(8, 12)))) return 'avif';
  return null;
}

async function readBounded(response, maxBytes) {
  const declared = Number(response.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw Object.assign(new Error('Avatar image is too large.'), { status: 502, code: 'AVATAR_TOO_LARGE' });
  }
  if (!response.body?.getReader) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > maxBytes) {
      throw Object.assign(new Error('Avatar image is too large.'), { status: 502, code: 'AVATAR_TOO_LARGE' });
    }
    return bytes;
  }
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > maxBytes) {
      try { await reader.cancel(); } catch { /* already closed */ }
      throw Object.assign(new Error('Avatar image is too large.'), { status: 502, code: 'AVATAR_TOO_LARGE' });
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  return bytes;
}

export function createAvatarProxy({
  fetchImpl = globalThis.fetch,
  ttlMs = AVATAR_CACHE_TTL_MS,
  maxEntries = AVATAR_CACHE_MAX,
  maxCacheBytes = AVATAR_CACHE_MAX_BYTES,
  maxBytes = AVATAR_MAX_BYTES,
  timeoutMs = 8000,
  now = () => Date.now(),
} = {}) {
  const cache = new Map();
  const inflight = new Map();
  let cacheBytes = 0;
  const evict = () => {
    while (cache.size > maxEntries || cacheBytes > maxCacheBytes) {
      const oldest = cache.keys().next().value;
      if (oldest === undefined) break;
      cacheBytes -= cache.get(oldest).value.bytes.length;
      cache.delete(oldest);
    }
  };

  async function fetchAvatar(initialUrl) {
    let url = initialUrl;
    for (let hop = 0; hop <= 3; hop += 1) {
      const response = await fetchImpl(url.href, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif',
          'user-agent': 'TRIAD avatar proxy',
        },
      });
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers?.get?.('location');
        const next = location ? validateAvatarUrl(new URL(location, url).href) : null;
        if (!next || hop === 3) {
          throw Object.assign(new Error('Avatar redirect was not allowed.'), { status: 502, code: 'AVATAR_REDIRECT' });
        }
        url = next;
        continue;
      }
      if (!response.ok) {
        throw Object.assign(new Error('Avatar source did not return an image.'), { status: 502, code: 'AVATAR_UPSTREAM' });
      }
      const declaredType = String(response.headers?.get?.('content-type') || '')
        .split(';')[0].trim().toLowerCase();
      const expected = IMAGE_TYPES.get(declaredType);
      if (!expected) {
        throw Object.assign(new Error('Avatar source returned a non image response.'), { status: 502, code: 'AVATAR_TYPE' });
      }
      const bytes = await readBounded(response, maxBytes);
      const sniffed = sniffImageType(bytes);
      if (!sniffed || sniffed !== expected) {
        throw Object.assign(new Error('Avatar image bytes did not match the declared type.'), { status: 502, code: 'AVATAR_TYPE' });
      }
      return {
        bytes: Buffer.from(bytes),
        contentType: declaredType === 'image/jpg' ? 'image/jpeg' : declaredType,
        sourceUrl: url.href,
      };
    }
    throw Object.assign(new Error('Avatar redirect was not allowed.'), { status: 502, code: 'AVATAR_REDIRECT' });
  }

  return {
    async get(rawUrl) {
      const url = validateAvatarUrl(rawUrl);
      if (!url) {
        throw Object.assign(new Error('Avatar URL host is not allowed.'), { status: 400, code: 'AVATAR_URL' });
      }
      rightSizeAvatarUrl(url);
      const key = url.href;
      const hit = cache.get(key);
      if (hit && hit.expiresAt > now()) {
        cache.delete(key);
        cache.set(key, hit);
        return { ...hit.value, cache: 'hit' };
      }
      if (hit) { cacheBytes -= hit.value.bytes.length; cache.delete(key); }
      if (!inflight.has(key)) {
        inflight.set(key, fetchAvatar(url)
          .then((value) => {
            // An image larger than the whole byte budget is served
            // but never cached.
            if (value.bytes.length <= maxCacheBytes) {
              cache.set(key, { value, expiresAt: now() + ttlMs });
              cacheBytes += value.bytes.length;
              evict();
            }
            return value;
          })
          .finally(() => inflight.delete(key)));
      }
      return { ...(await inflight.get(key)), cache: 'miss' };
    },
    cacheSize() { return cache.size; },
    cacheBytes() { return cacheBytes; },
  };
}
