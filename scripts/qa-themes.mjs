// TRIAD theme + responsive QA sweep.
//
// Screenshots every main hash route (discovered from the NAV_GROUPS nav in
// public/app.js) at several viewport widths in dark and light, sets
// localStorage "triad-theme" and reloads per theme, measures horizontal
// overflow, and reports JSON on stdout (progress goes to stderr).
//
// Zero dependencies: drives an already-installed Chromium/Chrome over the
// DevTools protocol using Node's built-in WebSocket. It never installs
// anything. Browser lookup order: $CHROME_BIN, $CHROMIUM_BIN, chrome /
// chromium on PATH, then the Playwright and Puppeteer browser caches.
//
// Server handling:
//   - With --base <url> (or $QA_BASE_URL): uses that server as-is and
//     fails if /api/health does not answer. Nothing is spawned or killed.
//   - Without --base: reuses a TRIAD server already answering on
//     --port (default 3000); otherwise spawns `node src/server.js` in
//     sample mode (CENTAUR_API_KEY and DATABASE_URL removed from the
//     child env, so QA never reads live records or writes snapshots to
//     the real database) and kills it on exit.
//
// Usage:
//   node scripts/qa-themes.mjs                 full sweep, sample server
//   node scripts/qa-themes.mjs --base http://127.0.0.1:3000
//   node scripts/qa-themes.mjs --routes overview,settings --widths 320,1440
//   node scripts/qa-themes.mjs --themes light --full-page
//   node scripts/qa-themes.mjs --list-routes   print discovered routes only
//
// Options:
//   --base <url>          existing server base URL (no spawn)
//   --port <n>            port to check/spawn on (default 3000)
//   --out <dir>           screenshot + report.json dir
//                         (default qa-screenshots/themes)
//   --routes <a,b,c>      subset of routes (default: all nav routes)
//   --widths <a,b,c>      viewport widths (default 320,390,768,1024,1440)
//   --themes <a,b>        themes (default dark,light)
//   --height <n>          viewport height (default 844 under 768px wide,
//                         else 900)
//   --full-page           capture full page height, not just viewport
//   --no-screenshots      measure overflow only, write no PNGs
//   --allow-theme-missing do not fail when the theme does not visibly
//                         apply (e.g. before the theme code lands); the
//                         JSON still reports themeApplied honestly
//   --timeout <ms>        per-route render settle timeout (default 10000)
//   --json <path>         also write the JSON report to this path
//   --list-routes         print discovered nav routes as JSON and exit
//   --help                this text
//
// Exit codes: 0 clean, 1 overflow / page error / theme not applied,
// 2 usage or infrastructure failure (no browser, server unreachable).
//
// Full sweep size: 14 routes x 5 widths x 2 themes = 140 screenshots.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const log = (...args) => process.stderr.write(`${args.join(' ')}\n`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------- args
function parseArgs(argv) {
  const opts = {
    base: process.env.QA_BASE_URL || null,
    port: 3000,
    out: join(ROOT, 'qa-screenshots', 'themes'),
    routes: null,
    widths: [320, 390, 768, 1024, 1440],
    themes: ['dark', 'light'],
    height: null,
    fullPage: false,
    screenshots: true,
    allowThemeMissing: false,
    timeout: 10000,
    json: null,
    listRoutes: false,
  };
  const list = (v) => v.split(',').map((s) => s.trim()).filter(Boolean);
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => {
      i += 1;
      if (i >= argv.length) throw new Error(`${arg} needs a value`);
      return argv[i];
    };
    if (arg === '--help' || arg === '-h') opts.help = true;
    else if (arg === '--base') opts.base = next().replace(/\/$/, '');
    else if (arg === '--port') opts.port = Number(next());
    else if (arg === '--out') opts.out = resolve(next());
    else if (arg === '--routes') opts.routes = list(next());
    else if (arg === '--widths') opts.widths = list(next()).map(Number);
    else if (arg === '--themes') opts.themes = list(next());
    else if (arg === '--height') opts.height = Number(next());
    else if (arg === '--full-page') opts.fullPage = true;
    else if (arg === '--no-screenshots') opts.screenshots = false;
    else if (arg === '--allow-theme-missing') opts.allowThemeMissing = true;
    else if (arg === '--timeout') opts.timeout = Number(next());
    else if (arg === '--json') opts.json = resolve(next());
    else if (arg === '--list-routes') opts.listRoutes = true;
    else throw new Error(`unknown option: ${arg} (see --help)`);
  }
  if (!Number.isInteger(opts.port) || opts.port < 1 || opts.port > 65535) throw new Error('--port must be 1-65535');
  if (opts.widths.some((w) => !Number.isInteger(w) || w < 200 || w > 4000)) throw new Error('--widths must be integers 200-4000');
  if (!opts.themes.length || opts.themes.some((t) => !/^[a-z-]+$/.test(t))) throw new Error('--themes must be simple names like dark,light');
  return opts;
}

// ------------------------------------------------------- route discovery
// Main routes come from the sidebar nav definition in public/app.js:
//   const NAV_GROUPS = [['Overview', [['overview', 'Dashboard', '']]], ...]
// Group names are capitalised, route ids are lowercase, so a lowercase
// first string in each pair is a route. Falls back to the known list if
// the nav shape ever changes, and says so in the report.
const FALLBACK_ROUTES = [
  'overview', 'discover', 'signalproof', 'crowdshift', 'thesisradar',
  'assets', 'intelligence', 'ai', 'evidence', 'replay', 'reports',
  'watchlists', 'alerts', 'settings',
];
function discoverRoutes() {
  try {
    const src = readFileSync(join(ROOT, 'public', 'app.js'), 'utf8');
    const start = src.indexOf('const NAV_GROUPS');
    const end = src.indexOf('const NAV =', start);
    if (start === -1 || end === -1) throw new Error('NAV_GROUPS not found');
    const block = src.slice(start, end);
    const routes = [];
    for (const m of block.matchAll(/\['([a-z][a-z0-9-]*)',\s*'([^']+)'/g)) {
      if (!routes.some((r) => r.route === m[1])) routes.push({ route: m[1], label: m[2] });
    }
    if (routes.length < 3) throw new Error(`only ${routes.length} routes parsed`);
    return { routes, source: 'public/app.js NAV_GROUPS' };
  } catch (err) {
    log(`route discovery fell back to built-in list: ${err.message}`);
    return {
      routes: FALLBACK_ROUTES.map((route) => ({ route, label: route })),
      source: 'built-in fallback (NAV_GROUPS parse failed)',
    };
  }
}

// ------------------------------------------------------------- browser
function findChrome() {
  for (const envName of ['CHROME_BIN', 'CHROMIUM_BIN']) {
    if (process.env[envName] && existsSync(process.env[envName])) return process.env[envName];
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim().split('\n')[0];
  }
  const cacheRoots = [
    join(homedir(), '.cache', 'ms-playwright'),
    join(homedir(), '.cache', 'puppeteer'),
  ];
  const candidates = [];
  for (const root of cacheRoots) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root).sort().reverse()) {
      candidates.push(
        join(root, entry, 'chrome-linux', 'chrome'),
        join(root, entry, 'chrome-linux', 'headless_shell'),
        join(root, entry, 'chrome-linux64', 'chrome'),
      );
      // Puppeteer layout: <root>/chrome/<version>/chrome-linux64/chrome
      const nested = join(root, entry);
      try {
        for (const sub of readdirSync(nested).sort().reverse()) {
          candidates.push(join(nested, sub, 'chrome-linux64', 'chrome'));
        }
      } catch { /* not a directory */ }
    }
  }
  return candidates.find((p) => existsSync(p)) || null;
}

function freePort() {
  return new Promise((resolvePort, reject) => {
    const srv = createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolvePort(port));
    });
  });
}

// Minimal CDP client over the browser-level WebSocket, flatten sessions.
class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.listeners = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else ok(msg.result || {});
      } else if (msg.method) {
        for (const fn of this.listeners.get(msg.method) || []) fn(msg.params || {}, msg.sessionId);
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((ok, reject) => {
      ws.addEventListener('open', ok, { once: true });
      ws.addEventListener('error', () => reject(new Error(`cannot connect to browser at ${url}`)), { once: true });
    });
    return new Cdp(ws);
  }

  send(method, params = {}, sessionId = undefined) {
    this.seq += 1;
    const id = this.seq;
    return new Promise((ok, reject) => {
      this.pending.set(id, { resolve: ok, reject });
      this.ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }

  close() {
    try { this.ws.close(); } catch { /* already closed */ }
  }
}

async function launchChrome(chromeBin) {
  const port = await freePort();
  const userDataDir = join('/tmp', `triad-qa-chrome-${process.pid}`);
  const child = spawn(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--hide-scrollbars',
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr += d; });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`browser exited early (${child.exitCode}): ${stderr.slice(-400)}`);
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (res.ok) {
        const info = await res.json();
        const cdp = await Cdp.connect(info.webSocketDebuggerUrl);
        return { child, cdp, browser: info.Browser || 'Chromium' };
      }
    } catch { /* not up yet */ }
    await sleep(150);
  }
  child.kill('SIGKILL');
  throw new Error('browser did not open its debugging port within 20s');
}

// -------------------------------------------------------------- server
async function health(base) {
  try {
    const res = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return null;
    const body = await res.json();
    return body?.data?.ok ? body.data : null;
  } catch {
    return null;
  }
}

async function ensureServer(opts) {
  if (opts.base) {
    const data = await health(opts.base);
    if (!data) throw new Error(`no TRIAD server answering at ${opts.base}/api/health (start one with: npm start)`);
    return { base: opts.base, mode: data.mode, spawned: null, reused: true };
  }
  const base = `http://127.0.0.1:${opts.port}`;
  const existing = await health(base);
  if (existing) {
    log(`reusing server already on ${base} (mode=${existing.mode}); it will not be stopped`);
    return { base, mode: existing.mode, spawned: null, reused: true };
  }
  const env = { ...process.env, PORT: String(opts.port) };
  delete env.CENTAUR_API_KEY; // sample mode: deterministic, no live records
  delete env.DATABASE_URL; // QA must not touch the real snapshot store
  const child = spawn(process.execPath, [join(ROOT, 'src', 'server.js')], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`sample server exited early (${child.exitCode}): ${out.slice(-400)}`);
    }
    const data = await health(base);
    if (data) {
      log(`spawned sample server on ${base} (mode=${data.mode})`);
      return { base, mode: data.mode, spawned: child, reused: false };
    }
    await sleep(200);
  }
  child.kill('SIGKILL');
  throw new Error(`sample server did not answer ${base}/api/health within 20s: ${out.slice(-400)}`);
}

// --------------------------------------------------------- page probes
// Runs in the page. Returns settle state plus, once settled, the overflow
// and theme measurements for one route/width/theme combination.
const PROBE = `(() => {
  const view = document.querySelector('#view');
  const loading = !!(view && view.querySelector('.loading, .skeleton'));
  const textLength = view ? view.innerText.trim().length : 0;
  const settled = document.readyState === 'complete' && !!view && !loading && textLength > 20;
  if (!settled) return { settled, loading, textLength, hash: location.hash };
  const innerWidth = window.innerWidth;
  const doc = document.documentElement;
  const scrollWidth = Math.max(doc.scrollWidth, document.body ? document.body.scrollWidth : 0);
  // Advisory offenders: elements crossing the right edge that are not
  // clipped by an overflow container and not fully off-canvas (the
  // mobile sidebar parked off-screen is intentional, not overflow).
  const offenders = [];
  for (const el of document.querySelectorAll('body *')) {
    const rect = el.getBoundingClientRect();
    if (!rect.width || rect.right <= innerWidth + 1 || rect.left >= innerWidth) continue;
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    let clipped = false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const ps = getComputedStyle(p);
      if (['auto', 'scroll', 'hidden', 'clip'].includes(ps.overflowX)) { clipped = true; break; }
    }
    if (clipped) continue;
    offenders.push({
      element: el.tagName.toLowerCase() + (el.className && typeof el.className === 'string'
        ? '.' + el.className.trim().split(/\\s+/).slice(0, 3).join('.') : ''),
      left: Math.round(rect.left), right: Math.round(rect.right),
      width: Math.round(rect.width), overBy: Math.round(rect.right - innerWidth),
    });
    if (offenders.length >= 40) break;
  }
  offenders.sort((a, b) => b.overBy - a.overBy);
  const bodyBg = document.body ? getComputedStyle(document.body).backgroundColor : '';
  const rgb = (bodyBg.match(/[\\d.]+/g) || []).map(Number);
  const luminance = rgb.length >= 3
    ? Math.round((0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 * 1000) / 1000
    : null;
  return {
    settled, loading, textLength, hash: location.hash, title: document.title,
    innerWidth, scrollWidth, overflowPx: Math.max(0, scrollWidth - innerWidth),
    offenders: offenders.slice(0, 8),
    storedTheme: (() => { try { return localStorage.getItem('triad-theme'); } catch { return null; } })(),
    dataTheme: doc.dataset.theme || null,
    htmlClass: doc.className || '',
    colorScheme: getComputedStyle(doc).colorScheme || '',
    bodyBackground: bodyBg, bodyLuminance: luminance,
  };
})()`;

async function evaluate(cdp, sessionId, expression) {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  }, sessionId);
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description || exceptionDetails.text || 'page evaluate failed');
  }
  return result.value;
}

async function waitSettled(cdp, sessionId, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  let stablePolls = 0;
  while (Date.now() < deadline) {
    last = await evaluate(cdp, sessionId, PROBE);
    if (last.settled) {
      // Require the rendered text size to hold still for two polls so
      // late async sections land before the screenshot.
      stablePolls = last.textLength === waitSettled.prevLength ? stablePolls + 1 : 0;
      waitSettled.prevLength = last.textLength;
      if (stablePolls >= 1) return { ...last, timedOut: false };
    } else {
      stablePolls = 0;
      waitSettled.prevLength = -1;
    }
    await sleep(150);
  }
  return { ...(last || { settled: false }), timedOut: true };
}

// ---------------------------------------------------------------- main
async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    const header = readFileSync(fileURLToPath(import.meta.url), 'utf8')
      .split('\n').filter((l) => l.startsWith('//')).map((l) => l.replace(/^\/\/ ?/, '')).join('\n');
    process.stdout.write(`${header}\n`);
    return 0;
  }
  const discovered = discoverRoutes();
  if (opts.listRoutes) {
    process.stdout.write(`${JSON.stringify({ source: discovered.source, routes: discovered.routes }, null, 2)}\n`);
    return 0;
  }
  const wanted = opts.routes
    ? discovered.routes.filter((r) => opts.routes.includes(r.route))
    : discovered.routes;
  const unknown = (opts.routes || []).filter((r) => !discovered.routes.some((d) => d.route === r));
  if (unknown.length) log(`warning: unknown route(s) ignored: ${unknown.join(', ')}`);
  if (!wanted.length) throw new Error('no routes selected');

  const chromeBin = findChrome();
  if (!chromeBin) {
    throw new Error('no Chromium/Chrome found (set CHROME_BIN, or install a browser; this script installs nothing)');
  }

  const server = await ensureServer(opts);
  const { child: chrome, cdp, browser } = await launchChrome(chromeBin);
  log(`browser: ${browser} (${chromeBin})`);
  log(`sweep: ${wanted.length} routes x ${opts.widths.length} widths x ${opts.themes.length} themes`
    + ` = ${wanted.length * opts.widths.length * opts.themes.length} combinations, server mode=${server.mode}`);

  const results = [];
  const pageErrors = [];
  const bootErrors = {}; // per theme: errors during navigate/set/reload
  try {
    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    // The app registers a service worker that caches the shell; without
    // bypassing it, the theme reload can boot the previous build and
    // report a false "theme not applied".
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Network.setBypassServiceWorker', { bypass: true }, sessionId)
      .catch(() => log('warning: service worker bypass unsupported by this browser'));
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId)
      .catch(() => null);
    cdp.on('Runtime.exceptionThrown', (params, sid) => {
      if (sid === sessionId) pageErrors.push(params.exceptionDetails?.exception?.description || params.exceptionDetails?.text || 'page exception');
    });
    cdp.on('Runtime.consoleAPICalled', (params, sid) => {
      if (sid === sessionId && params.type === 'error') {
        pageErrors.push((params.args || []).map((a) => a.value ?? a.description ?? '').join(' '));
      }
    });
    // CSP violations and network failures arrive via the Log domain,
    // not the console. A blocked inline theme boot script shows up here.
    await cdp.send('Log.enable', {}, sessionId).catch(() => null);
    cdp.on('Log.entryAdded', (params, sid) => {
      if (sid === sessionId && params.entry?.level === 'error') {
        pageErrors.push(`[${params.entry.source}] ${params.entry.text}`);
      }
    });

    if (opts.screenshots) mkdirSync(opts.out, { recursive: true });

    for (const theme of opts.themes) {
      pageErrors.length = 0;
      // Reduced motion skips the brand intro and freezes animation, so
      // screenshots are deterministic. Colour scheme matches the theme
      // for any prefers-color-scheme CSS that exists alongside the toggle.
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [
          { name: 'prefers-reduced-motion', value: 'reduce' },
          { name: 'prefers-color-scheme', value: theme === 'light' ? 'light' : 'dark' },
        ],
      }, sessionId);
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: opts.widths[0], height: opts.height || 900, deviceScaleFactor: 1, mobile: opts.widths[0] < 768,
      }, sessionId);
      await cdp.send('Page.navigate', { url: `${server.base}/#/overview` }, sessionId);
      await waitSettled(cdp, sessionId, opts.timeout);
      // The contract under test: persist the choice, then reload so the
      // app boots into it exactly as a returning visitor would.
      await evaluate(cdp, sessionId, `(() => {
        try { localStorage.setItem('triad-theme', ${JSON.stringify(theme)}); localStorage.setItem('triadHowHidden', '1'); } catch {}
        try { sessionStorage.setItem('triadIntroSeen', '1'); } catch {}
        return localStorage.getItem('triad-theme');
      })()`);
      await cdp.send('Page.reload', { ignoreCache: true }, sessionId);
      await waitSettled(cdp, sessionId, opts.timeout);
      // Boot errors (e.g. a CSP-blocked inline theme script) happen
      // before the first route; keep them instead of clearing them away.
      bootErrors[theme] = [...new Set(pageErrors)];

      for (const width of opts.widths) {
        const height = opts.height || (width < 768 ? 844 : 900);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width, height, deviceScaleFactor: 1, mobile: width < 768,
        }, sessionId);
        for (const { route, label } of wanted) {
          pageErrors.length = 0;
          await evaluate(cdp, sessionId, `location.hash = ${JSON.stringify(`#/${route}`)}`);
          const probe = await waitSettled(cdp, sessionId, opts.timeout);
          await evaluate(cdp, sessionId, 'document.fonts ? document.fonts.ready.then(() => true) : true')
            .catch(() => null);
          let screenshot = null;
          if (opts.screenshots) {
            const shot = await cdp.send('Page.captureScreenshot', {
              format: 'png', captureBeyondViewport: opts.fullPage,
            }, sessionId);
            screenshot = join(opts.out, `${theme}-${route}-${width}.png`);
            writeFileSync(screenshot, Buffer.from(shot.data, 'base64'));
          }
          const entry = {
            theme, route, label, width, height,
            hash: probe.hash || `#/${route}`,
            title: probe.title || null,
            settled: !!probe.settled && !probe.timedOut,
            timedOut: !!probe.timedOut,
            overflowPx: probe.overflowPx ?? null,
            innerWidth: probe.innerWidth ?? null,
            scrollWidth: probe.scrollWidth ?? null,
            offenders: probe.offenders || [],
            storedTheme: probe.storedTheme ?? null,
            dataTheme: probe.dataTheme ?? null,
            colorScheme: probe.colorScheme || null,
            bodyBackground: probe.bodyBackground || null,
            bodyLuminance: probe.bodyLuminance ?? null,
            pageErrors: [...pageErrors],
            screenshot,
          };
          results.push(entry);
          log(`${theme} ${route} @${width}: overflow=${entry.overflowPx}px`
            + `${entry.timedOut ? ' TIMEOUT' : ''}${entry.pageErrors.length ? ` errors=${entry.pageErrors.length}` : ''}`);
        }
      }
    }
  } finally {
    cdp.close();
    chrome.kill('SIGTERM');
    if (server.spawned) server.spawned.kill('SIGTERM');
  }

  // Theme verdict: an explicit data-theme / colour-scheme signal wins;
  // otherwise compare body luminance between themes (CSS-only theming).
  const luminanceOf = (theme) => {
    const values = results.filter((r) => r.theme === theme && r.bodyLuminance !== null)
      .map((r) => r.bodyLuminance).sort((a, b) => a - b);
    return values.length ? values[Math.floor(values.length / 2)] : null;
  };
  const explicitSignal = results.length > 0 && results.every(
    (r) => r.storedTheme === r.theme && (r.dataTheme === r.theme || (r.colorScheme || '').includes(r.theme)),
  );
  const darkLum = luminanceOf('dark');
  const lightLum = luminanceOf('light');
  const luminanceSignal = darkLum !== null && lightLum !== null && lightLum > darkLum + 0.15;
  const themeApplied = explicitSignal || luminanceSignal;

  const overflowFailures = results.filter((r) => (r.overflowPx ?? 0) > 1);
  const errorFailures = results.filter((r) => r.pageErrors.length || r.timedOut || !r.settled);
  const report = {
    tool: 'scripts/qa-themes.mjs',
    generatedAt: new Date().toISOString(),
    base: server.base,
    serverMode: server.mode,
    serverReused: server.reused,
    browser,
    routeSource: discovered.source,
    routes: wanted.map((r) => r.route),
    widths: opts.widths,
    themes: opts.themes,
    outDir: opts.screenshots ? opts.out : null,
    summary: {
      combinations: results.length,
      screenshots: results.filter((r) => r.screenshot).length,
      overflowFailures: overflowFailures.map((r) => `${r.theme}/${r.route}@${r.width}:${r.overflowPx}px`),
      errorFailures: errorFailures.map((r) => `${r.theme}/${r.route}@${r.width}`),
      themeApplied,
      bootErrors,
      themeSignal: explicitSignal ? 'data-theme/color-scheme' : luminanceSignal ? 'body luminance' : 'none',
      medianBodyLuminance: { dark: darkLum, light: lightLum },
    },
    results,
  };
  if (opts.screenshots) writeFileSync(join(opts.out, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (opts.json) writeFileSync(opts.json, `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  log(`done: ${results.length} combinations, ${overflowFailures.length} overflow, `
    + `${errorFailures.length} errors/timeouts, themeApplied=${themeApplied} (${report.summary.themeSignal})`);
  if (overflowFailures.length || errorFailures.length) return 1;
  if (Object.values(bootErrors).some((list) => list.length)) return 1;
  if (!themeApplied && !opts.allowThemeMissing) return 1;
  return 0;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => {
    process.stderr.write(`qa-themes: ${err.message}\n`);
    process.exitCode = 2;
  });
