# TRIAD speed report, 16 Dec 2026

## Before, measured live
- First load about 137KB gzipped before avatars, 293KB raw JavaScript to parse.
- Six assets in parallel: every TTFB 1.73 to 2.03s, wall 2.32s. Requests serialized on the free instance.
- Every static hit did readFile, SHA-256 and synchronous gzip on the event loop, even 304 revalidations.
- Overview payload 147KB raw, about 20KB gzipped at the edge. Server never compressed JSON.
- Overview cache expiry cost one visitor 7.13s. No overview memo, no stale while revalidate.
- Avatars: 31 unique, 816KB total, 400px originals shown at 30 to 52px.
- Boot fired a redundant health call. No modulepreload, so store and product were discovered late.
- Glass blur 18px on every card and panel, 12px on phones, plus fixed blur orbs and fixed background attachment.

## Fixes shipped
- Precompressed in memory static cache: body, ETag, gzip and brotli built once per file version.
- Versioned asset URLs immutable for a year. Service worker cache first for versioned assets, network first for HTML and unversioned code, API never cached.
- JSON compressed server side with brotli or gzip.
- Overview slimmed to rendered fields and memoized 30 seconds with stale while revalidate to five minutes. Shaped signal rows now run in parallel.
- Avatar proxy right sizes X avatars from 400px to the 73px variant.
- Boot health call removed, mode comes from the first records read. Modulepreload for store and product. Boot skeleton paints before scripts run.
- Mobile glass blur 8px and 5px, fixed background attachment removed, glitter capped at 30fps and 1.25 device pixel ratio.

## After, measured local sample mode
- Overview wire size 4,188 bytes brotli. First read 42.6ms TTFB, memoized read 2.4ms TTFB.
- App script 56,294 bytes brotli with immutable cache headers and ETag.
- Repeat loads serve versioned code from browser or service worker cache with no network wait.

## Remaining limit
Render free instance CPU and cold start still bound first hit latency from a new region. Keep awake ping runs through Friday. A paid instance or static CDN is the only fix for cold start TTFB.
