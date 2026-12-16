import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sanitizeState, emptyState } from '../public/store.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (rel) => readFileSync(join(ROOT, rel), 'utf8');
const app = read('public/app.js');
const html = read('public/index.html');
const css = read('public/styles.css');

test('damaged saved state never breaks the app', () => {
  assert.deepEqual(sanitizeState({ watchlists: 'oops' }), emptyState());
  assert.deepEqual(sanitizeState(null), emptyState());
  assert.deepEqual(sanitizeState('junk'), emptyState());
  const kept = sanitizeState({
    watchlists: [{ id: 'a', name: 'Mine', items: [{ kind: 'thesis', key: 811, label: 'T' }, { bad: true }] }],
    alerts: [{ id: 'x', title: 'Hi', read: 1 }, { nope: true }],
    alertPrefs: { crowded: false },
    settings: { pollSeconds: 5 },
  });
  assert.equal(kept.watchlists[0].items.length, 1);
  assert.equal(kept.watchlists[0].items[0].key, '811');
  assert.equal(kept.alerts.length, 1);
  assert.equal(kept.alerts[0].read, true);
  assert.equal(kept.alertPrefs.crowded, false);
  assert.equal(kept.alertPrefs.thesis, true);
  assert.equal(kept.settings.pollSeconds, 30);
});

test('router queues renders, names unknown pages, offers retry', () => {
  assert.match(app, /renderPending/);
  assert.match(app, /Page not found/);
  assert.match(app, /id="retryBtn"/);
  assert.match(app, /aria-current/);
  assert.match(app, /preserveScroll/);
});

test('search and palette are keyboard navigable and race safe', () => {
  assert.match(app, /searchSeq/);
  assert.match(app, /paletteSeq/);
  assert.match(app, /aria-activedescendant/);
  assert.match(html, /role="combobox"/);
  assert.match(html, /role="listbox"/);
  assert.match(app, /focusVisibleOpener\(paletteOpener\)/);
  assert.match(app, /Keep focus inside the dialog/);
});

test('plain product surface: no technical codes on display', () => {
  for (const clutter of [
    '/api/webhooks/centaur', 'receiverPath', 'Neon Postgres schema',
    'key scope', 'Snapshot collector stores', 'timestamped bundles',
    'right now right now', 'Failed to fetch', '?q=basispoint',
  ]) {
    assert.ok(!app.includes(clutter), `technical clutter on display: ${clutter}`);
  }
  assert.match(app, /plainError/);
});

test('every form input carries a label and empty submits explain themselves', () => {
  for (const id of ['discoverQ', 'traderQ', 'compareQ', 'thesisQ', 'evidenceTrader',
    'evidenceAsset', 'assetQ', 'intelQ', 'intelTrader', 'aiQ', 'newListName',
    'reportQ', 'reportTrader']) {
    assert.match(app, new RegExp(`id="${id}"[^>]*aria-label|aria-label="[^"]*"[^>]*id="${id}"|id="${id}" aria-label`), `${id} needs a label`);
  }
  assert.match(app, /Enter a ticker first/);
  assert.match(app, /Enter a trader name or handle first/);
  assert.match(app, /Name the new list first/);
  assert.match(app, /Enter a trader for a trader report/);
});

test('compare cards cannot clip and thesis watch opens the thesis', () => {
  assert.match(app, /comparecol/);
  assert.match(css, /\.comparecol\{min-width:0/);
  assert.match(css, /\.tablewrap\{overflow-x:auto/);
  assert.match(app, /#\/thesis\/\$\{encodeURIComponent\(i\.key\)\}/);
});

test('shell accessibility basics: skip link, expanded states, contrast', () => {
  assert.match(html, /skiplink/);
  assert.match(html, /aria-controls="sidebar"/);
  assert.match(css, /\.btn\{background:#2F6FDE\}/);
  assert.match(app, /menuBtn.*aria-expanded|aria-expanded.*menuBtn/s);
});
