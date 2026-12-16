// Guardian Agent QA sweep.
//
// Drives an installed Chromium over the DevTools protocol against a
// sample mode server it spawns itself (live keys removed, so QA never
// reads live records). For dark and light at 390 and 1440 it opens the
// Guardian view, asks the first suggestion, waits for the tool steps
// and cited answer, screenshots the conversation, then checks watch
// add, session history and horizontal overflow. Report JSON lands next
// to the screenshots. Zero dependencies, installs nothing.
//
// Usage: node scripts/qa-agent.mjs [--out docs/screenshots/agent]
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.indexOf('--out');
const OUT = outArg !== -1
  ? resolve(process.argv[outArg + 1])
  : join(ROOT, 'docs', 'screenshots', 'agent');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...args) => process.stderr.write(`${args.join(' ')}\n`);

function findChrome() {
  for (const envName of ['CHROME_BIN', 'CHROMIUM_BIN']) {
    if (process.env[envName] && existsSync(process.env[envName])) return process.env[envName];
  }
  for (const name of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'chrome']) {
    const found = spawnSync('which', [name], { encoding: 'utf8' });
    if (found.status === 0 && found.stdout.trim()) return found.stdout.trim().split('\n')[0];
  }
  const candidates = [];
  for (const root of [join(homedir(), '.cache', 'ms-playwright'), join(homedir(), '.cache', 'puppeteer')]) {
    if (!existsSync(root)) continue;
    for (const entry of readdirSync(root).sort().reverse()) {
      candidates.push(
        join(root, entry, 'chrome-linux', 'chrome'),
        join(root, entry, 'chrome-linux', 'headless_shell'),
        join(root, entry, 'chrome-linux64', 'chrome'),
      );
      try {
        for (const sub of readdirSync(join(root, entry)).sort().reverse()) {
          candidates.push(join(root, entry, sub, 'chrome-linux64', 'chrome'));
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

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve: ok, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else ok(msg.result || {});
      }
    });
  }

  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((ok, reject) => {
      ws.addEventListener('open', ok, { once: true });
      ws.addEventListener('error', reject, { once: true });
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
}

async function evaluate(cdp, sessionId, expression) {
  const { result, exceptionDetails } = await cdp.send('Runtime.evaluate', {
    expression, returnByValue: true, awaitPromise: true,
  }, sessionId);
  if (exceptionDetails) {
    throw new Error(exceptionDetails.exception?.description || exceptionDetails.text);
  }
  return result.value;
}

async function waitFor(cdp, sessionId, expression, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await evaluate(cdp, sessionId, expression)) return true;
    await sleep(150);
  }
  return false;
}

async function main() {
  const chromeBin = findChrome();
  if (!chromeBin) throw new Error('no Chromium/Chrome found (set CHROME_BIN)');
  mkdirSync(OUT, { recursive: true });

  const appPort = await freePort();
  const env = { ...process.env, PORT: String(appPort) };
  delete env.CENTAUR_API_KEY;
  delete env.DATABASE_URL;
  const server = spawn(process.execPath, [join(ROOT, 'src', 'server.js')], {
    cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'],
  });
  const base = `http://127.0.0.1:${appPort}`;
  const debugPort = await freePort();
  const chrome = spawn(chromeBin, [
    '--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage',
    '--hide-scrollbars', `--remote-debugging-port=${debugPort}`,
    `--user-data-dir=${join('/tmp', `triad-agent-qa-${process.pid}`)}`,
    'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const results = [];
  try {
    let health = null;
    for (let i = 0; i < 60 && !health; i += 1) {
      try {
        const res = await fetch(`${base}/api/health`);
        if (res.ok) health = (await res.json()).data;
      } catch { /* not up yet */ }
      if (!health) await sleep(200);
    }
    if (!health) throw new Error('sample server did not answer health check');

    let cdp = null;
    for (let i = 0; i < 60 && !cdp; i += 1) {
      try {
        const res = await fetch(`http://127.0.0.1:${debugPort}/json/version`);
        if (res.ok) cdp = await Cdp.connect((await res.json()).webSocketDebuggerUrl);
      } catch { /* not up yet */ }
      if (!cdp) await sleep(200);
    }
    if (!cdp) throw new Error('browser did not open its debugging port');

    const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
    await cdp.send('Page.enable', {}, sessionId);
    await cdp.send('Runtime.enable', {}, sessionId);
    await cdp.send('Network.enable', {}, sessionId);
    await cdp.send('Network.setBypassServiceWorker', { bypass: true }, sessionId).catch(() => null);
    await cdp.send('Network.setCacheDisabled', { cacheDisabled: true }, sessionId).catch(() => null);
    await cdp.send('Browser.grantPermissions', {
      origin: base, permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'],
    }).catch(() => null);

    for (const theme of ['dark', 'light']) {
      for (const width of [390, 1440]) {
        const height = width < 768 ? 844 : 900;
        await cdp.send('Emulation.setEmulatedMedia', {
          features: [{ name: 'prefers-color-scheme', value: theme }],
        }, sessionId);
        await cdp.send('Emulation.setDeviceMetricsOverride', {
          width, height, deviceScaleFactor: 1, mobile: width < 768,
        }, sessionId);
        await cdp.send('Page.navigate', { url: `${base}/#/ai` }, sessionId);
        await waitFor(cdp, sessionId, "!!document.querySelector('#guardianChips')");
        await evaluate(cdp, sessionId, `(() => {
          localStorage.setItem('triad-theme', ${JSON.stringify(theme)});
          sessionStorage.setItem('triadIntroSeen', '1');
          sessionStorage.removeItem('triadGuardianHistory');
          localStorage.removeItem('triadState');
        })()`);
        await cdp.send('Page.reload', { ignoreCache: true }, sessionId);
        const heroReady = await waitFor(cdp, sessionId,
          "!!document.querySelector('.guardianHeader .guardianFace--header') && document.querySelectorAll('[data-guardianq]').length === 6 && !!document.querySelector('.guardianComposer')");
        const emptyShot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        writeFileSync(join(OUT, `${theme}-agent-empty-${width}.png`), Buffer.from(emptyShot.data, 'base64'));
        // Ask the first suggestion, exactly as a tap would.
        const asked = await evaluate(cdp, sessionId, `(() => {
          const chip = document.querySelector('[data-guardianq]');
          const label = chip ? chip.textContent.trim() : null;
          if (chip) chip.click();
          return label;
        })()`);
        const answered = await waitFor(cdp, sessionId,
          "!!document.querySelector('.guardianAnswer') && document.querySelectorAll('.guardianStep.is-done').length >= 2 && !!document.querySelector('.records a')");
        await evaluate(cdp, sessionId, `(() => {
          window.scrollTo({ top: 0, behavior: 'instant' });
          return true;
        })()`);
        await sleep(450); // step stagger settles
        const shot = await cdp.send('Page.captureScreenshot', { format: 'png' }, sessionId);
        const screenshot = join(OUT, `${theme}-agent-${width}.png`);
        writeFileSync(screenshot, Buffer.from(shot.data, 'base64'));

        // Watch add through the form, then read the device state back.
        await evaluate(cdp, sessionId, `(() => {
          const input = document.querySelector('#aiQ');
          input.value = 'Watch NVDA';
          document.querySelector('#aiForm').requestSubmit();
        })()`);
        const watched = await waitFor(cdp, sessionId, `(() => {
          try {
            const state = JSON.parse(localStorage.getItem('triadState') || '{}');
            return (state.watchlists || []).some((w) =>
              w.items.some((i) => i.kind === 'asset' && i.key === 'NVDA'));
          } catch { return false; }
        })()`);
        // Copy a CLI command from the Guardian rail terminal and
        // confirm the copied feedback lands.
        await evaluate(cdp, sessionId, `(() => {
          document.querySelector('.cliSection--guardian [data-copy-command]')?.click();
          return true;
        })()`);
        const copyFeedback = await waitFor(cdp, sessionId,
          "document.querySelector('.cliSection--guardian .cliStatus')?.textContent === 'Command copied.'");
        const probe = await evaluate(cdp, sessionId, `(() => {
          const view = document.querySelector('#view');
          const text = view ? view.innerText : '';
          let history = [];
          try { history = JSON.parse(sessionStorage.getItem('triadGuardianHistory') || '[]'); } catch {}
          return {
            dataTheme: document.documentElement.dataset.theme,
            overflowPx: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
            mascot: !!document.querySelector('.guardianFace--header'),
            chips: document.querySelectorAll('[data-guardianq]').length,
            steps: document.querySelectorAll('.guardianStep').length,
            sources: document.querySelectorAll('.records a').length,
            historyEntries: history.length,
            cliCommands: document.querySelectorAll('.cliSection--guardian [data-copy-command]').length,
            technicalCodesOnScreen: /check_asset|check_with_trader|crowded_trending|thesis_explain|trader_receipts|compare_traders|report_summary|watch_add|\\/api\\/agent|supportingRecordIds/.test(text),
          };
        })()`);
        const entry = {
          theme, width, height, asked, heroReady, answered, watched, copyFeedback,
          ...probe, screenshot,
        };
        entry.pass = Boolean(heroReady && answered && watched && copyFeedback
          && probe.dataTheme === theme && probe.overflowPx <= 1
          && probe.mascot && probe.chips >= 3 && probe.steps >= 2 && probe.cliCommands === 4
          && probe.sources >= 1 && probe.historyEntries >= 4
          && !probe.technicalCodesOnScreen);
        results.push(entry);
        log(`${theme} agent @${width}: overflow=${probe.overflowPx}px steps=${probe.steps} `
          + `sources=${probe.sources} history=${probe.historyEntries} watched=${watched} pass=${entry.pass}`);
      }
    }
    cdp.ws.close();
  } finally {
    chrome.kill('SIGTERM');
    server.kill('SIGTERM');
  }

  const report = {
    tool: 'scripts/qa-agent.mjs',
    generatedAt: new Date().toISOString(),
    serverMode: 'sample',
    summary: {
      combinations: results.length,
      passed: results.filter((r) => r.pass).length,
      overflowFailures: results.filter((r) => r.overflowPx > 1)
        .map((r) => `${r.theme}@${r.width}:${r.overflowPx}px`),
    },
    results,
  };
  writeFileSync(join(OUT, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write(`${JSON.stringify(report.summary, null, 2)}\n`);
  return results.every((r) => r.pass) ? 0 : 1;
}

main()
  .then((code) => { process.exitCode = code; })
  .catch((err) => {
    process.stderr.write(`qa-agent: ${err.message}\n`);
    process.exitCode = 2;
  });
