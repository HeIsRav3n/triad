import { emptyState, sanitizeState, createWatchlist, renameWatchlist, deleteWatchlist, addItem, removeItem, isWatched, deriveAlerts, markAlertsRead } from './store.js';
import { identityAttribution, traderDna, crowdShiftCategories, evidenceConflicts, buildIntelligenceGraph, thesisDevelopment } from './product.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => (v === null || v === undefined ? 'no data' : `${Number(v).toFixed(1)}%`);
const signed = (v) => (v === null || v === undefined ? 'no data' : v > 0 ? `+${v}` : `${v}`);
const numFmt = (v) => (v === null || v === undefined ? 'no data' : Number(v).toLocaleString('en-US'));
const confPct = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 'no data' : `${Math.round(Number(v) * 100)}%`);
const relTime = (iso) => {
  if (!iso) return '';
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return '';
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} hr ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
};
const humanTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
};
let mode = 'sample';
let overviewCache = null;
let currentVerdict = null;

let state;
try { state = sanitizeState(JSON.parse(localStorage.getItem('triadState') || '{}')); }
catch { state = emptyState(); }
function saveState() {
  try { localStorage.setItem('triadState', JSON.stringify(state)); } catch { /* storage full or blocked: keep working in memory */ }
  const unread = state.alerts.filter((a) => !a.read).length;
  const badge = $('#alertCount');
  badge.hidden = unread === 0;
  badge.textContent = unread;
}

const ICONS = {
  overview:'<circle cx="12" cy="12" r="8"/><path d="M12 4v8l5 3"/>',
  discover:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  signalproof:'<path d="M12 3l7 3v5c0 5-3 8-7 10-4-2-7-5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  crowdshift:'<path d="M4 18V9M10 18V5M16 18v-8M21 18H3"/>',
  thesisradar:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 12L18 6"/>',
  assets:'<path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/>',
  intelligence:'<path d="M6 3h9l4 4v14H6z"/><path d="M9 12h7M9 16h5"/>',
  ai:'<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  evidence:'<path d="M5 4h14v16H5z"/><path d="M8 9h8M8 13h8M8 17h5"/>',
  replay:'<path d="M4 5v6h6"/><path d="M4.5 11a8 8 0 1 1-1 5"/><path d="M12 8v5l4 2"/>',
  watchlists:'<path d="M6 4h12v16l-6-4-6 4z"/>',
  alerts:'<path d="M6 16v-5a6 6 0 0112 0v5l2 3H4z"/><path d="M10 21a2 2 0 004 0"/>',
  reports:'<path d="M5 20V10M11 20V4M17 20v-8M21 20H3"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
};
const icon = (route) => `<span class="ico" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[route] || ICONS.overview}</svg></span>`;
const NAV_GROUPS = [
  ['Overview', [['overview', 'Dashboard', '']]],
  ['Intelligence', [
    ['discover', 'Discover Traders', ''], ['signalproof', 'SignalProof', ''],
    ['crowdshift', 'CrowdShift', ''], ['thesisradar', 'ThesisRadar', ''],
    ['assets', 'Asset Explorer', ''],
  ]],
  ['Research', [
    ['intelligence', 'TRIAD Intelligence', ''], ['ai', 'TRIAD AI', ''],
    ['evidence', 'Evidence Explorer', ''], ['replay', 'History', ''],
    ['reports', 'Reports', ''],
  ]],
  ['Personal', [['watchlists', 'Watchlists', ''], ['alerts', 'Intelligence Radar', '']]],
  ['System', [['settings', 'Settings', '']]],
];
const NAV = NAV_GROUPS.flatMap(([, items]) => items);
$('#sideNav').innerHTML = NAV_GROUPS.map(([group, items]) =>
  `<div class="navgroup"><h3>${group}</h3>${items.map(([route, label, eng]) =>
    `<a href="#/${route}" data-route="${route}" data-label="${label}">${icon(route)}<span class="lbl">${label}</span>${eng ? `<span class="eng">${eng}</span>` : ''}</a>`).join('')}</div>`).join('');
$('#mobileNav').innerHTML = [['overview', 'Home'], ['signalproof', 'Traders'], ['crowdshift', 'Crowd'], ['thesisradar', 'Theses'], ['ai', 'AI']]
  .map(([route, label]) => `<a href="#/${route}" data-route="${route}">${icon(route)}${label}</a>`).join('');
$('#collapseBtn').setAttribute('aria-expanded', 'true');
$('#collapseBtn').addEventListener('click', () => {
  const collapsed = document.body.classList.toggle('collapsed');
  $('#collapseBtn').setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
  $('#collapseBtn').setAttribute('aria-expanded', String(!collapsed));
});
const setNav = (open) => {
  document.body.classList.toggle('navopen', open);
  $('#scrim').hidden = !open;
  $('#menuBtn').setAttribute('aria-expanded', String(open));
  $('#menuBtn').setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
};
$('#menuBtn').addEventListener('click', () => setNav(true));
$('#scrim').addEventListener('click', () => setNav(false));
document.addEventListener('click', (e) => {
  if (e.target.closest('.sidenav a')) setNav(false);
});
$('#workspaceSelect').addEventListener('change', (e) => {
  const target = { research: '#/overview', watchlist: '#/watchlists', evidence: '#/evidence' }[e.target.value];
  if (target) location.hash = target;
});
let toastTimer;
function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
}
// Brand intro: once per session, short, skippable, static under reduced motion.
(() => {
  const intro = $('#intro');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced || sessionStorage.getItem('triadIntroSeen')) return;
  sessionStorage.setItem('triadIntroSeen', '1');
  intro.hidden = false;
  const close = () => { intro.classList.add('leaving'); setTimeout(() => { intro.hidden = true; }, 450); };
  $('#introSkip').addEventListener('click', close);
  intro.addEventListener('click', close);
  setTimeout(close, 1650);
})();
// Avatar menu: data status and real destinations, no fake account.
$('#avatarBtn').addEventListener('click', () => {
  const menu = $('#avatarMenu');
  menu.hidden = !menu.hidden;
  $('#avatarBtn').setAttribute('aria-expanded', String(!menu.hidden));
  $('#avatarStatus').textContent = mode === 'live'
    ? 'Live data is on.'
    : 'Sample data is on show.';
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.avatarwrap')) { $('#avatarMenu').hidden = true; $('#avatarBtn').setAttribute('aria-expanded', 'false'); }
});

// Errors shown to people stay plain: no endpoints, query strings,
// internal codes or raw browser messages ever reach the screen.
const plainError = (message) => {
  const text = String(message || '');
  if (/failed to fetch|networkerror|load failed/i.test(text)) {
    return 'Could not reach the records. Check your connection and try again.';
  }
  if (/\/api\/|\?[a-z]+=|state\.|is not a function|undefined|\[object/i.test(text)) {
    return 'That read could not be completed. Try again, or pick a name from the lists.';
  }
  return text || 'That read could not be completed. Try again.';
};
async function api(path, options) {
  let res;
  try { res = await fetch(path, options); }
  catch { throw new Error('Could not reach the records. Check your connection and try again.'); }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new Error(plainError(body?.error?.message));
  if (body.data?.mode) setMode(body.data.mode);
  return body.data;
}
function setMode(m) {
  mode = m;
  const pill = $('#modePill');
  pill.textContent = m === 'live' ? 'Live data' : 'Sample data';
  pill.className = `modepill ${m}`;
  $('#sampleBanner').hidden = m === 'live';
  lastSyncAt = Date.now();
  $('#syncTime').textContent = 'Updated just now';
}
let lastSyncAt = null;
setInterval(() => {
  if (lastSyncAt) $('#syncTime').textContent = `Updated ${relTime(new Date(lastSyncAt).toISOString())}`;
}, 30000);
async function getOverview(force = false) {
  if (!overviewCache || force) {
    overviewCache = await api('/api/overview');
    state = deriveAlerts(state, overviewCache);
    saveState();
  }
  return overviewCache;
}
$('#refreshBtn').addEventListener('click', async () => {
  const btn = $('#refreshBtn');
  btn.disabled = true; btn.setAttribute('aria-label','Refreshing');
  overviewCache = null;
  const ok = await getOverview(true).then(() => true).catch(() => false);
  btn.disabled = false; btn.setAttribute('aria-label','Refresh');
  toast(ok ? 'Records refreshed.' : 'Refresh failed. Showing the last read.');
  render({ preserveScroll: true });
});

// Search results are cached briefly on this device so typing and
// reopening the palette never hammer the records service.
const searchCache = new Map();
async function cachedSearch(q) {
  const key = q.trim().toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.data;
  const data = await cachedSearch(q);
  searchCache.set(key, { at: Date.now(), data });
  if (searchCache.size > 40) searchCache.delete(searchCache.keys().next().value);
  return data;
}

// Global search: keyboard navigable, race safe, plain empty and
// error states. Arrow keys move, Enter opens, Escape closes.
let searchTimer;
let searchSeq = 0;
let searchSel = -1;
const searchBox = () => $('#searchResults');
function closeSearch() {
  searchBox().hidden = true;
  searchSel = -1;
  $('#globalSearch').setAttribute('aria-expanded', 'false');
}
function paintSearchSel() {
  const links = [...searchBox().querySelectorAll('a')];
  links.forEach((a, i) => {
    a.classList.toggle('sel', i === searchSel);
    a.setAttribute('aria-selected', String(i === searchSel));
  });
  if (links[searchSel]) {
    $('#globalSearch').setAttribute('aria-activedescendant', links[searchSel].id);
    links[searchSel].scrollIntoView({ block: 'nearest' });
  } else {
    $('#globalSearch').removeAttribute('aria-activedescendant');
  }
}
$('#globalSearch').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const box = searchBox();
  searchSel = -1;
  if (q.length < 2) {
    if (q.length === 1) {
      box.innerHTML = '<p class="muted" style="padding:10px">Type at least 2 characters to search.</p>';
      box.hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
    } else closeSearch();
    return;
  }
  const seq = ++searchSeq;
  searchTimer = setTimeout(async () => {
    try {
      const data = await cachedSearch(q);
      if (seq !== searchSeq) return; // a newer search owns the box
      const parts = [];
      let idx = 0;
      const link = (href, inner) => `<a id="search-opt-${idx++}" role="option" aria-selected="false" href="${href}">${inner}</a>`;
      if (data.assets.length) parts.push(`<h4>Assets</h4>` + data.assets.map((r) =>
        link(`#/asset/${esc(r.asset.ticker)}`, `<strong>${esc(r.asset.ticker)}</strong> ${esc(r.asset.name)} <span class="muted">${esc(r.verdict)}, score ${r.score}</span>`)).join(''));
      if (data.traders.length) parts.push(`<h4>Traders</h4>` + data.traders.map((r) =>
        link(`#/trader/${esc(r.trader.slug || r.trader.name)}`, `<strong>${esc(r.trader.name)}</strong> <span class="muted">${esc(r.label)}, skill ${r.skillScore}</span>`)).join(''));
      if (data.theses.length) parts.push(`<h4>Theses</h4>` + data.theses.map((t) =>
        link(`#/thesis/${esc(t.id)}`, `<strong>${esc(t.assetTicker || '')}</strong> ${esc(t.title)}`)).join(''));
      box.innerHTML = parts.join('') || '<p class="muted" style="padding:10px">No matches in tracked records. Try a ticker like BTC or NVDA.</p>';
      box.hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
    } catch {
      if (seq !== searchSeq) return;
      box.innerHTML = '<p class="muted" style="padding:10px">Search could not reach the records. Try again in a moment.</p>';
      box.hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
    }
  }, 250);
});
$('#globalSearch').addEventListener('keydown', (e) => {
  const box = searchBox();
  if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); closeSearch(); return; }
  if (box.hidden) return;
  const links = [...box.querySelectorAll('a')];
  if (!links.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    searchSel = (searchSel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
    paintSearchSel();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const target = links[searchSel >= 0 ? searchSel : 0];
    closeSearch();
    location.hash = target.getAttribute('href');
  }
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.globalsearch')) closeSearch();
  if (e.target.closest('#searchResults a')) closeSearch();
});

// Command palette: keyboard first, opens instantly with no animation.
// Focus stays inside while open and returns to the opener on close.
const palette = $('#palette');
let paletteSel = 0;
let paletteSeq = 0;
let paletteOpener = null;
function paletteItems(q) {
  const views = NAV.map(([route, label]) => ({ href: `#/${route}`, label, kind: 'View' }));
  const needle = q.trim().toLowerCase();
  return needle ? views.filter((v) => v.label.toLowerCase().includes(needle)) : views;
}
async function renderPalette(q) {
  const seq = ++paletteSeq;
  const box = $('#paletteResults');
  let items = paletteItems(q);
  const paint = () => {
    box.innerHTML = items.map((v, i) => `<a href="${esc(v.href)}" class="${i === paletteSel ? 'sel' : ''}"><span>${esc(v.label)}</span><span class="kind">${v.kind}</span></a>`).join('')
      || '<p class="muted" style="padding:12px">No matches in tracked records.</p>';
    box.dataset.count = items.length;
  };
  paint();
  if (q.trim().length >= 2) {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q.trim())}`);
      if (seq !== paletteSeq || palette.hidden) return; // newer input owns the list
      const extra = [
        ...data.assets.map((r) => ({ href: `#/asset/${r.asset.ticker}`, label: `${r.asset.ticker} ${r.asset.name}`, kind: 'Asset' })),
        ...data.traders.map((r) => ({ href: `#/trader/${r.trader.slug || r.trader.name}`, label: r.trader.name, kind: 'Trader' })),
        ...data.theses.map((t) => ({ href: `#/thesis/${t.id}`, label: t.title, kind: 'Thesis' })),
      ];
      items = [...items, ...extra];
      paint();
    } catch { /* view results stay */ }
  }
}
function openPalette() {
  paletteOpener = document.activeElement;
  palette.hidden = false;
  paletteSel = 0;
  $('#paletteInput').value = '';
  renderPalette('');
  $('#paletteInput').focus();
}
function closePalette() {
  if (palette.hidden) return;
  palette.hidden = true;
  paletteSeq += 1;
  if (paletteOpener && document.contains(paletteOpener)) paletteOpener.focus();
  paletteOpener = null;
}
$('#paletteBtn').addEventListener('click', openPalette);
palette.addEventListener('click', (e) => { if (e.target === palette || e.target.closest('a')) closePalette(); });
let paletteTimer;
$('#paletteInput').addEventListener('input', (e) => {
  paletteSel = 0;
  clearTimeout(paletteTimer);
  const value = e.target.value;
  // View matches paint instantly; record search waits for a pause.
  const box = $('#paletteResults');
  const views = paletteItems(value);
  box.innerHTML = views.map((v, i) => `<a href="${esc(v.href)}" class="${i === paletteSel ? 'sel' : ''}"><span>${esc(v.label)}</span><span class="kind">${v.kind}</span></a>`).join('');
  paletteTimer = setTimeout(() => renderPalette(value), 250);
});
// Keyboard shortcuts help: ? opens, Esc closes, focus returns.
const shortcutsPanel = $('#shortcuts');
let shortcutsOpener = null;
function openShortcuts() {
  shortcutsOpener = document.activeElement;
  shortcutsPanel.hidden = false;
  $('#shortcutsClose').focus();
}
function closeShortcuts() {
  if (shortcutsPanel.hidden) return;
  shortcutsPanel.hidden = true;
  if (shortcutsOpener && document.contains(shortcutsOpener)) shortcutsOpener.focus();
  shortcutsOpener = null;
}
$('#shortcutsBtn')?.addEventListener('click', () => {
  $('#avatarMenu').hidden = true;
  $('#avatarBtn').setAttribute('aria-expanded', 'false');
  openShortcuts();
});
$('#shortcutsClose').addEventListener('click', closeShortcuts);
shortcutsPanel.addEventListener('click', (e) => { if (e.target === shortcutsPanel) closeShortcuts(); });
const isTypingTarget = (el) => el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);

document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette.hidden ? openPalette() : closePalette(); }
  if (!isTypingTarget(document.activeElement) && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key === '?') { e.preventDefault(); shortcutsPanel.hidden ? openShortcuts() : closeShortcuts(); }
    else if (e.key === '/') { e.preventDefault(); $('#globalSearch').focus(); }
    else if ((e.key === 'r' || e.key === 'R') && palette.hidden && shortcutsPanel.hidden) { $('#refreshBtn').click(); }
  }
  if (e.key === 'Escape') {
    closeShortcuts();
    closePalette();
    setNav(false);
    if (!$('#avatarMenu').hidden) {
      $('#avatarMenu').hidden = true;
      $('#avatarBtn').setAttribute('aria-expanded', 'false');
      $('#avatarBtn').focus();
    }
  }
  if (!shortcutsPanel.hidden && e.key === 'Tab') { e.preventDefault(); $('#shortcutsClose').focus(); }
  if (!palette.hidden && e.key === 'Tab') {
    // Keep focus inside the dialog: input, then results, then back.
    const focusables = [$('#paletteInput'), ...$('#paletteResults').querySelectorAll('a')];
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!palette.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  }
  if (!palette.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
    const links = [...$('#paletteResults').querySelectorAll('a')];
    if (!links.length) return;
    e.preventDefault();
    if (e.key === 'Enter') {
      const focused = document.activeElement?.closest?.('#paletteResults a');
      location.hash = (focused || links[Math.min(paletteSel, links.length - 1)]).getAttribute('href');
      closePalette();
      return;
    }
    paletteSel = (paletteSel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
    links.forEach((a, i) => a.classList.toggle('sel', i === paletteSel));
    links[paletteSel].scrollIntoView({ block: 'nearest' });
  }
});

// Engine convergence visual: three engines, one intelligence node.
const convergence = () => `<section class="converge" aria-label="How the three engines connect">
  <svg viewBox="0 0 920 240" role="img" aria-label="SignalProof, CrowdShift and ThesisRadar converge into TRIAD Intelligence">
    <defs><linearGradient id="convLine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#20C997"/><stop offset=".55" stop-color="#448AFF"/><stop offset="1" stop-color="#A78BFA"/>
    </linearGradient></defs>
    <path class="flow" d="M250 48 C 430 48, 520 104, 648 116" fill="none" stroke="url(#convLine)" stroke-width="1.6"/>
    <path class="flow" d="M250 120 L648 120" fill="none" stroke="url(#convLine)" stroke-width="1.6"/>
    <path class="flow" d="M250 192 C 430 192, 520 136, 648 124" fill="none" stroke="url(#convLine)" stroke-width="1.6"/>
    <g font-family="Inter, Geist, system-ui, sans-serif">
      <circle cx="238" cy="48" r="7" fill="#20C997" class="nodepulse"/>
      <circle cx="238" cy="120" r="7" fill="#448AFF" class="nodepulse"/>
      <circle cx="238" cy="192" r="7" fill="#A78BFA" class="nodepulse"/>
      <text x="222" y="44" text-anchor="end" fill="#F4F7FC" font-size="17" font-weight="700">SignalProof</text>
      <text x="222" y="64" text-anchor="end" fill="#929DB0" font-size="13">Who is trading</text>
      <text x="222" y="116" text-anchor="end" fill="#F4F7FC" font-size="17" font-weight="700">CrowdShift</text>
      <text x="222" y="136" text-anchor="end" fill="#929DB0" font-size="13">Where positioning sits</text>
      <text x="222" y="188" text-anchor="end" fill="#F4F7FC" font-size="17" font-weight="700">ThesisRadar</text>
      <text x="222" y="208" text-anchor="end" fill="#929DB0" font-size="13">Why they hold it</text>
      <path d="M700 82 L736 144 L664 144 Z" fill="none" stroke="#F4F7FC" stroke-width="4" stroke-linejoin="round"/>
      <path d="M700 112 L712 132 L688 132 Z" fill="#448AFF"/>
      <text x="700" y="178" text-anchor="middle" fill="#F4F7FC" font-size="18" font-weight="700" letter-spacing="3">TRIAD</text>
      <text x="700" y="200" text-anchor="middle" fill="#929DB0" font-size="13">One second opinion</text>
    </g>
  </svg>
  <div class="convergeMobile" aria-hidden="true">
    <div><strong class="pos">SignalProof</strong><span>Who is trading</span></div>
    <div><strong style="color:var(--accent)">CrowdShift</strong><span>Where positioning sits</span></div>
    <div><strong style="color:var(--ai)">ThesisRadar</strong><span>Why they hold it</span></div>
    <p>One second opinion</p>
  </div></section>`;

// Shared components
const verdictClass = (v) => (v === 'FOLLOW' ? 'follow' : v === 'FADE' ? 'fade' : 'noedge');
const labelClass = (l) => (l === 'Proven' ? 'proven' : l === 'Antiskilled pattern' ? 'anti' : 'noedge');
const watchBtn = (kind, key, label) =>
  `<button class="chip" type="button" data-watch="${kind}" data-key="${esc(key)}" data-label="${esc(label)}">${isWatched(state, kind, key) ? 'Watching' : 'Watch'}</button>`;

function assetRow(r, note = '') {
  const a = r.asset;
  return `<a class="row" href="#/asset/${esc(a.ticker)}">
    <span class="main"><span class="ticker">${esc(a.ticker)}</span> <span class="muted">${esc(a.name)} · ${esc(a.assetClass || '')}</span>
    <div class="meta">${esc(note || `${r.direction || ''} positioning, net ${r.net ?? 'no data'}, coverage ${r.coverage} of 6`)}</div></span>
    <span class="right"><span class="pill ${verdictClass(r.verdict)}">${esc(r.verdict)}</span><span class="score">${r.score}</span></span></a>`;
}
function traderRow(r) {
  const t = r.trader;
  return `<div class="row">
    <span class="main"><a href="#/trader/${esc(t.slug || t.name)}"><span class="ticker">${esc(t.name)}</span></a>
    <div class="meta">${t.handle ? `@${esc(t.handle)} · ` : ''}${esc(t.platform || '')} · audience ${numFmt(t.audienceCount)} · sample ${r.sampleSize} scored calls · 30 day win rate ${pct(r.winRate30d)}</div></span>
    <span class="right"><span class="pill ${labelClass(r.label)}">${esc(r.label)}</span><span class="score">${r.skillScore}</span>
    ${watchBtn('trader', t.slug || t.name, t.name)}</span></div>`;
}
function thesisCard(t) {
  return `<article class="card">
    <p class="tag">${layerBadge('verified')} ${esc(t.assetTicker || '')} · ${t.side === 'long' ? 'Bullish' : t.side === 'short' ? 'Bearish' : 'Mixed'} · ${esc(t.category || '')}</p>
    <h3>${esc(t.title)}</h3>
    <p class="muted">${esc(t.statement || '')}</p>
    <p class="small">Importance ${t.importance} · ${t.backerCount} backers${t.backers?.length ? ` · backed by ${t.backers.map((b) => esc(b.name)).join(', ')}` : ''}</p>
    <p class="small"><strong>Must be true:</strong> ${esc(t.mustBeTrue || 'not stated')}<br><strong>Wrong if:</strong> ${esc(t.wrongIf || 'not stated')}</p>
    <div class="actions"><a class="btn ghost small" href="#/thesis/${esc(t.id)}">Open thesis</a>${t.assetTicker ? `<a class="btn ghost small" href="#/asset/${esc(t.assetTicker)}">Open asset</a>` : ''}${watchBtn('thesis', String(t.id), t.title)}</div>
  </article>`;
}
function positioningBar(p) {
  if (!p) return '<p class="muted">No positioning summary right now.</p>';
  return `<div class="bar" role="img" aria-label="${p.longPercentage} percent long"><span class="long" style="width:${p.longPercentage}%"></span><span class="short" style="width:${p.shortPercentage}%"></span></div>
  <p class="small"><span class="pos">${p.longCount} long (${pct(p.longPercentage)})</span> · <span class="neg">${p.shortCount} short (${pct(p.shortPercentage)})</span></p>`;
}
// Three distinct layers, labelled everywhere they appear. Verified
// source data is Centaur records. Calculated metrics are TRIAD formula
// outputs. AI interpretation is grounded reading, never fact.
const LAYER_LABELS = { verified: 'Verified', calculated: 'Calculated', interpretation: 'AI view', method: 'How it works' };
const layerBadge = (kind) => `<span class="layerbadge ${kind}">${LAYER_LABELS[kind] || kind}</span>`;
const layerLegend = () => `<p class="layerlegend">${layerBadge('verified')} records ${layerBadge('calculated')} scores ${layerBadge('interpretation')} reading, not fact. <a href="#/settings">How it works</a></p>`;
const sourceLine = (generatedAt) => `<p class="small muted">${mode === 'live' ? 'Live data' : 'Sample data'}${generatedAt ? ` · updated ${esc(relTime(generatedAt))}` : ''}</p>`;
const COMP_LABELS = { smartMoney: 'Smart money', crowding: 'Crowding cost', specialists: 'Specialists', leaders: 'Leaders confluence', momentum: 'Momentum and timing', theses: 'Thesis balance' };

// ---- Product features (src/product.js, served at /product.js) ----
// Every block below is a calculated metric over verified records,
// badged as such, with insufficient states named instead of filled.
const insufficientList = (items) => (items?.length
  ? `<div class="insufficient"><p class="small"><strong>Insufficient data, named not hidden:</strong></p><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`
  : '');
const methodDetails = (text) => `<details class="method"><summary>How this is worked out</summary><p class="small muted">${esc(text)}</p></details>`;

function identityBlock(layer) {
  const idn = identityAttribution(layer.identity || layer.trader || {});
  const row = (label, value) => `<div class="idrow"><span>${label}</span><strong>${esc(value ?? 'not in record')}</strong></div>`;
  return `<article class="card productcard">
    <h3>${layerBadge('verified')} Who this is</h3>
    <p class="small muted">Only what the record shows. A handle never proves ownership, and other accounts are never assumed to be this trader.</p>
    ${row('Name', idn.name)}
    ${row('Platform', idn.sourcePlatform)}
    ${row('Handle', idn.handle ? `@${idn.handle}` : null)}
    ${row('Audience', idn.audienceCount === null ? null : numFmt(idn.audienceCount))}
    <p class="small"><strong>Ownership:</strong> ${esc(idn.verifiedOwnershipLabel)}</p>
    <p class="small"><strong>Linked accounts:</strong> ${esc(idn.linkedAccountsLabel)}${idn.linkedAccounts?.length ? ` ${idn.linkedAccounts.map((a) => esc([a.platform, a.handle ? `@${a.handle}` : a.name].filter(Boolean).join(' '))).join(', ')}` : ''}</p>
    ${idn.profileUrl ? `<p class="small"><a href="${esc(idn.profileUrl)}" target="_blank" rel="noreferrer">Source profile as recorded</a></p>` : '<p class="small muted">No source profile link available.</p>'}
  </article>`;
}

function dnaBlock(layer, compact = false) {
  const a = layer.assessment;
  const dna = traderDna({
    positions: layer.dnaInputs?.positions || [],
    assetFocus: layer.dnaInputs?.assetFocus || [],
    directionBias: a.directionBias,
    windows: a.windows,
    sampleSize: a.sampleSize,
  });
  if (compact) {
    const chips = [
      dna.preferredAssets[0] ? `Top asset ${dna.preferredAssets[0].ticker}` : null,
      dna.direction ? dna.direction.label : null,
      dna.concentration ? `${dna.concentration.label} concentration` : null,
      dna.consistency ? dna.consistency.label : null,
    ].filter(Boolean);
    return `<p class="small">${layerBadge('calculated')} <strong>Trader DNA:</strong> ${chips.length ? esc(chips.join(' · ')) : 'not enough data yet'} <a href="#/trader/${esc(layer.trader.slug || layer.trader.name)}">Full DNA</a></p>`;
  }
  const metric = (title, body, basis) => `<article class="card dnacard"><h4>${title}</h4>${body}${basis ? `<p class="small muted">${esc(basis)}</p>` : ''}</article>`;
  const noData = '<p class="muted">Not enough data yet.</p>';
  return `<section class="section productsec">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} Trader DNA</h2>
    <p>How this trader actually trades, calculated from tracked public calls. Based on ${dna.basis.retrievedPositions} tracked positions and ${dna.basis.scoredSampleSize ?? 'no'} scored calls.</p></div></div>
    <div class="grid grid3">
      ${metric('Preferred assets', dna.preferredAssets.length
        ? `<ul class="dnalist">${dna.preferredAssets.map((f) => `<li><a href="#/asset/${esc(f.ticker)}"><strong>${esc(f.ticker)}</strong></a> ${f.sharePercentage === null || f.sharePercentage === undefined ? '' : `${f.sharePercentage}%`}${f.positionsCount ? ` · ${f.positionsCount} positions` : ''}</li>`).join('')}</ul>`
        : noData, dna.preferredBasis)}
      ${metric('Trading frequency', dna.frequency
        ? `<p class="dnavalue">${dna.frequency.per30Days} <span class="small muted">tracked positions per 30 days</span></p><p class="small">${dna.frequency.retrievedPositions} positions over a ${dna.frequency.spanDays} day observed span, ${esc(humanTime(dna.frequency.firstOpenAt))} to ${esc(humanTime(dna.frequency.lastOpenAt))}.</p>`
        : noData, 'Open times on tracked positions only. The record read has a limit, so this is a floor, not a full activity count.')}
      ${metric('Direction tendency', dna.direction
        ? `<p class="dnavalue">${esc(dna.direction.label)}</p><p class="small">${dna.direction.longPercentage}% long, ${dna.direction.shortPercentage}% short${dna.direction.longCount !== null ? ` (${dna.direction.longCount} long, ${dna.direction.shortCount} short)` : ''}.</p>`
        : noData, dna.direction?.basis)}
      ${metric('Exposure concentration', dna.concentration
        ? `<p class="dnavalue">${esc(dna.concentration.label)}</p><p class="small">Top asset ${dna.concentration.topSharePercentage}% of position count across ${dna.concentration.assetCount} asset buckets.</p><p class="small muted">${esc(dna.concentration.note)}</p>`
        : noData, dna.concentration?.basis)}
      ${metric('Consistency', dna.consistency
        ? `<p class="dnavalue">${esc(dna.consistency.label)}</p><p class="small">Win rate spread ${dna.consistency.winRateRangePoints} points across ${dna.consistency.windowsUsed} scored windows. Median signs ${dna.consistency.medianSignsAgree === null ? 'not comparable' : dna.consistency.medianSignsAgree ? 'agree' : 'disagree'}.</p>`
        : noData, 'Win rates and median returns across the 1D, 7D and 30D windows.')}
      ${metric('Holding duration', dna.duration
        ? `<p class="dnavalue">${dna.duration.medianDays} days</p><p class="small">Median across ${dna.duration.closedPositions} closed tracked positions.</p>`
        : noData, dna.duration?.basis || 'Needs close timestamps, which tracked positions may not carry.')}
    </div>
    ${insufficientList(dna.insufficient)}
    ${methodDetails(dna.methodology)}
  </section>`;
}

const CROWD_CATEGORY_LABELS = {
  strongBullish: ['Strong bullish positioning', 'Long side is heavy in the crowded, trending or leaders views.'],
  strongBearish: ['Strong bearish positioning', 'Short side is heavy in the crowded, trending or leaders views.'],
  disagreements: ['Disagreements', 'Smart money stands opposite the crowd, or the gap is wide.'],
  crowded: ['Crowded', 'Membership of the Crowd Fade view: one sided positioning.'],
  potentialFades: ['Potential fades', 'Crowded rows worth a second look. Not a recommendation.'],
  significantChanges: ['Significant changes', 'Big seven day change, or early movement already under way.'],
};
function crowdCategoriesBlock(ov) {
  const result = crowdShiftCategories(ov);
  const card = (key) => {
    const [title, sub] = CROWD_CATEGORY_LABELS[key];
    const entries = result.categories[key];
    return `<article class="card productcard"><h3>${title} <span class="pill noedge">${entries.length}</span></h3>
      <p class="small muted">${sub}</p>
      ${entries.length ? `<div class="rows">${entries.map((e) => `<a class="row" href="#/asset/${esc(e.ticker)}">
        <span class="main"><span class="ticker">${esc(e.ticker)}</span> <span class="muted">${esc(e.name)}</span>
        <div class="meta">${e.reasons.map(esc).join(' · ')}</div>
        <div class="meta">Views: ${esc(e.views.join(', '))}</div></span>
        ${e.verdict ? `<span class="right"><span class="pill ${verdictClass(e.verdict)}">${esc(e.verdict)}</span><span class="score">${e.score}</span></span>` : ''}</a>`).join('')}</div>`
        : '<p class="empty">No assets meet this category right now.</p>'}
    </article>`;
  };
  return `<section class="section productsec">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} Positioning groups</h2>
    <p>Grouped from live positioning. These describe the market, they are not recommendations.</p></div></div>
    <div class="grid grid2">${Object.keys(CROWD_CATEGORY_LABELS).map(card).join('')}</div>
    ${insufficientList(result.insufficient)}
    ${methodDetails(result.methodology)}
  </section>`;
}

function conflictBlock(data, theses) {
  const result = evidenceConflicts({
    positioning: data.positioning,
    theses: theses || [],
    smartMoney: data.raw?.smartMoney || null,
    specialists: data.raw?.specialists || null,
    crowdDirection: data.verdict?.crowdDirection || null,
  });
  const severityClass = (s) => (s === 'high' ? 'fade' : s === 'medium' ? 'noedge' : 'noedge');
  return `<section class="assetsec productsec">
    <h2><span class="secno">05</span> Where records disagree</h2>
    <p class="muted">${layerBadge('calculated')} Where the records argue with each other on ${esc(data.asset.ticker)}: positioning against narrative, smart money against crowd, specialists against crowd, theses against theses. Conflicts are research flags with the records shown, not trade calls.</p>
    ${result.narrativeShare ? `<p class="small">${layerBadge('calculated')} Thesis narrative by importance: ${result.narrativeShare.long}% bullish, ${result.narrativeShare.short}% bearish. Crowd direction ${esc(result.crowdDirection || 'unclear')}${result.oneSided ? ', one sided' : ''}.</p>` : ''}
    ${result.conflicts.length ? `<div class="grid grid2">${result.conflicts.map((c) => `<article class="card conflictcard">
      <p class="tag"><span class="pill ${severityClass(c.severity)}">${esc(c.severity)} disagreement</span></p>
      <h3>${esc(c.title)}</h3>
      <p class="small">${layerBadge('verified')} Why:</p>
      <ul class="recordlist">${c.records.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </article>`).join('')}</div>`
      : '<p class="empty">No disagreement found in the current records.</p>'}
    ${result.checksRun.length ? `<p class="small muted">Checked: ${esc(result.checksRun.join(' · '))}.</p>` : ''}
    ${insufficientList(result.insufficient)}
    ${methodDetails(result.methodology)}
  </section>`;
}

const GRAPH_COLORS = { asset: '#448AFF', trader: '#20C997', thesis: '#A78BFA', evidence: '#FFC24B' };
function graphBlock(data, theses, evidence) {
  const graph = buildIntelligenceGraph({
    asset: data.asset,
    topTraders: data.topTraders,
    specialists: data.specialists,
    theses: theses || [],
    evidence: evidence || {},
  });
  const byKind = (kind) => graph.nodes.filter((n) => n.kind === kind);
  const traders = byKind('trader');
  const thesisNodes = byKind('thesis');
  const evidenceNodes = byKind('evidence');
  const rightCount = thesisNodes.length + evidenceNodes.length;
  const rows = Math.max(traders.length, rightCount, 1);
  const height = Math.max(300, rows * 64 + 40);
  const pos = new Map();
  const place = (nodes, x, startY, step) => nodes.forEach((n, i) => pos.set(n.id, { x, y: startY + i * step }));
  place(traders, 150, 52, rows > 1 ? (height - 104) / Math.max(1, traders.length - 1 || 1) : 0);
  if (traders.length === 1) pos.set(traders[0].id, { x: 150, y: height / 2 });
  pos.set(`asset:${data.asset.ticker}`, { x: 460, y: height / 2 });
  const right = [...thesisNodes, ...evidenceNodes];
  place(right, 735, 52, right.length > 1 ? (height - 104) / (right.length - 1) : 0);
  if (right.length === 1) pos.set(right[0].id, { x: 735, y: height / 2 });
  const truncate = (text, max) => (String(text).length > max ? `${String(text).slice(0, max - 1)}…` : String(text));
  const nodeLabel = (n) => {
    const p = pos.get(n.id);
    const anchor = n.kind === 'trader' ? 'end' : n.kind === 'asset' ? 'middle' : 'start';
    const tx = n.kind === 'trader' ? p.x - 16 : n.kind === 'asset' ? p.x : p.x + 16;
    const ty = n.kind === 'asset' ? p.y + 34 : p.y + 4;
    return `<text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="#F4F7FC" font-size="${n.kind === 'asset' ? 19 : 14}" font-weight="${n.kind === 'asset' ? 800 : 600}">${esc(truncate(n.label, n.kind === 'asset' ? 12 : n.kind === 'trader' ? 24 : 21))}</text>`;
  };
  const svg = `<svg class="graphsvg" viewBox="0 0 920 ${height}" role="group" aria-label="Intelligence graph for ${esc(data.asset.ticker)}: ${graph.counts.traders} traders, ${graph.counts.theses} theses, ${graph.counts.evidence} evidence items, ${graph.counts.edges} evidenced relationships">
    ${graph.edges.map((e) => {
      const a = pos.get(e.from); const b = pos.get(e.to);
      if (!a || !b) return '';
      return `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#273145" stroke-width="1.4"><title>${esc(e.relation)}: ${esc(e.detail)}</title></line>`;
    }).join('')}
    ${graph.nodes.map((n) => {
      const p = pos.get(n.id);
      return `<g class="graphnode" tabindex="0" role="button" data-graph-node="${esc(n.id)}" aria-label="${esc(n.kind)}: ${esc(n.label)}. ${esc(n.sublabel)}">
        <circle cx="${p.x}" cy="${p.y}" r="${n.kind === 'asset' ? 17 : 10}" fill="${GRAPH_COLORS[n.kind]}" fill-opacity="0.18" stroke="${GRAPH_COLORS[n.kind]}" stroke-width="2"/>
        ${nodeLabel(n)}</g>`;
    }).join('')}
    <text x="150" y="24" text-anchor="middle" fill="#929DB0" font-size="12" letter-spacing="2">TRADERS</text>
    <text x="735" y="24" text-anchor="middle" fill="#929DB0" font-size="12" letter-spacing="2">THESES AND EVIDENCE</text>
  </svg>`;
  const nodeById = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const edgeList = graph.edges.map((e) => {
    const from = nodeById[e.from];
    const to = nodeById[e.to];
    return `<li><a href="${esc(from.href)}">${esc(truncate(from.label, 42))}</a> <span class="muted">${esc(e.relation)}</span> <a href="${esc(to.href)}">${esc(truncate(to.label, 42))}</a><div class="small muted">${esc(e.detail)}</div></li>`;
  }).join('');
  const omitted = Object.entries(graph.omitted).filter(([, v]) => v > 0)
    .map(([k, v]) => `${v} ${k} more not shown`).join(' · ');
  return `<section class="assetsec productsec">
    <h2><span class="secno">06</span> Connections</h2>
    <p class="muted">${layerBadge('verified')} Traders, theses and evidence around ${esc(data.asset.ticker)}, connected only where a record proves the link.</p>
    <p class="small graphlegend">${Object.entries(GRAPH_COLORS).map(([kind, color]) => `<span><span class="dot" style="background:${color}"></span>${kind}</span>`).join('')}</p>
    ${graph.nodes.length > 1 ? `<div class="graphwrap">${svg}</div>
    <div class="card graphdetail" id="graphDetail" aria-live="polite"><p class="muted">Tap a connection below for detail. ${graph.counts.edges} connections across ${graph.counts.traders} traders, ${graph.counts.theses} theses and ${graph.counts.evidence} evidence items.${omitted ? ` ${esc(omitted)}.` : ''}</p></div>
    <h3 style="margin-top:18px">Connections</h3>
    <ul class="recordlist graphlist">${edgeList}</ul>`
      : '<p class="empty">No connections for this asset yet.</p>'}
    ${insufficientList(graph.insufficient)}
    ${methodDetails(graph.methodology)}
    <script type="application/json" id="graphData">${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>
  </section>`;
}
function bindGraph() {
  const dataEl = $('#graphData');
  const detail = $('#graphDetail');
  if (!dataEl || !detail) return;
  let graph;
  try { graph = JSON.parse(dataEl.textContent); } catch { return; }
  const nodeById = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const select = (id) => {
    const node = nodeById[id];
    if (!node) return;
    document.querySelectorAll('.graphnode').forEach((el) =>
      el.classList.toggle('selected', el.dataset.graphNode === id));
    const rels = graph.edges.filter((e) => e.from === id || e.to === id);
    detail.innerHTML = `<p class="tag">${esc(node.kind)}</p><h3>${esc(node.label)}</h3>
      <p class="small muted">${esc(node.sublabel)}</p>
      ${rels.length ? `<ul class="recordlist">${rels.map((e) => {
        const other = nodeById[e.from === id ? e.to : e.from];
        return `<li>${esc(e.relation)} <a href="${esc(other.href)}">${esc(other.label)}</a><div class="small muted">${esc(e.detail)}</div></li>`;
      }).join('')}</ul>` : '<p class="small muted">No connections recorded here.</p>'}
      <div class="actions"><a class="btn ghost small" href="${esc(node.href)}">Open ${esc(node.kind)}</a></div>`;
  };
  document.querySelectorAll('.graphnode').forEach((el) => {
    el.addEventListener('click', () => select(el.dataset.graphNode));
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); select(el.dataset.graphNode); }
    });
  });
}

function thesisMonitorBlock(data) {
  const dev = thesisDevelopment(data);
  const metric = (title, value, sub) => `<article class="card dnacard"><h4>${title}</h4><p class="dnavalue">${esc(value)}</p>${sub ? `<p class="small muted">${esc(sub)}</p>` : ''}</article>`;
  return `<section class="section productsec">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} How this thesis is developing</h2>
    <p>How this argument is developing, from the current record only. Status ${esc(dev.status || 'not stated')} · horizon ${esc(dev.horizon || 'not stated')}${dev.mergedFromId ? ` · merged from an earlier thesis` : ''}.</p></div></div>
    <div class="grid grid3">
      ${metric('Support recency', dev.recency, dev.recencyLabel)}
      ${metric('Thesis age', dev.ageDays === null ? 'unknown' : `${dev.ageDays} days`, dev.supportAgeDays === null ? 'Last support time unknown' : `Last support ${dev.supportAgeDays} days ago`)}
      ${metric('Backer concentration', dev.backerConcentration ? `${dev.backerConcentration.topBackerSharePercent}% top backer` : 'insufficient data',
        dev.backerConcentration ? `${dev.backerConcentration.label}. ${dev.backerConcentration.returnedBackers} returned of ${dev.backerConcentration.totalBackers ?? 'no data'} backers. ${dev.backerConcentration.basis}.` : 'Not enough backers to measure.')}
      ${metric('Support mix', dev.supportMix ? `${dev.supportMix.voices ?? 'no data'} voices` : 'insufficient data',
        dev.supportMix ? `${dev.supportMix.tradeEvents ?? 'no data'} trade events · ${dev.supportMix.tradeViews ?? 'no data'} trade views` : 'No support counts available.')}
      ${metric('Support links', `${dev.links.total} linked`, dev.links.latestAt ? `Latest ${humanTime(dev.links.latestAt)}` : `Showing ${dev.links.shown}`)}
      ${metric('Trend', 'insufficient data', 'History is still building, so growth is not shown yet.')}
    </div>
    ${insufficientList(dev.insufficient)}
    ${methodDetails(dev.methodology)}
  </section>`;
}
function verdictPanel(data) {
  currentVerdict = data;
  const v = data.verdict;
  const a = data.asset;
  const needle = ((v.score + 100) / 200) * 100;
  const comps = v.components.map((c) => {
    const width = Math.min(100, Math.abs(c.value) / c.weight * 100);
    const color = !c.present ? '#3A4358' : c.value >= 0 ? 'var(--pos)' : 'var(--neg)';
    const left = c.value >= 0 ? 50 : 50 - width / 2;
    return `<div class="comp"><span>${COMP_LABELS[c.key] || c.key}<div class="small muted">${c.present ? '' : 'no data'}</div></span>
      <span class="track"><span class="fill" style="left:${left}%;width:${width / 2}%;background:${color}"></span></span>
      <strong>${c.present ? signed(c.value) : '0'}</strong></div>`;
  }).join('');
  const trader = data.traderLayer && !data.traderLayer.notFound ? data.traderLayer : null;
  return `<section class="card" id="verdictCard">
    <p class="tag">Second opinion · ${esc(a.name)} (${esc(a.ticker)}) · ${data.mode === 'live' ? 'live data' : 'sample data'}</p>
    ${layerLegend()}
    <div class="verdictbig ${verdictClass(v.verdict)}">${esc(v.verdict)} <span style="font-size:.45em;color:var(--muted)">score ${v.score}</span></div>
    <div class="gauge"><span class="needle" style="left:${needle}%"></span></div>
    <div class="gaugelabels"><span>Fade the crowd</span><span>No edge</span><span>Follow the crowd</span></div>
    <p>${esc(v.reason)}. Crowd direction ${esc(v.crowdDirection || 'unclear')}. Based on ${v.coverage} of ${v.coverageTotal} signals.${v.traderAdjustment ? ` ${v.capped ? 'Capped, so a weak source cannot carry a follow.' : ''}` : ''}</p>
    <div class="grid grid3">
      <article class="card"><p class="tag">${layerBadge('calculated')} SignalProof · Trader</p><p>${esc(data.layers.trader)}</p>${trader ? `<a href="#/trader/${esc(trader.trader.slug || trader.trader.name)}">Open trader receipts</a>` : ''}</article>
      <article class="card"><p class="tag">${layerBadge('calculated')} CrowdShift · Trade</p><p>${esc(data.layers.trade)}</p><p>${layerBadge('verified')}</p>${positioningBar(data.positioning)}</article>
      <article class="card"><p class="tag">${layerBadge('verified')} ThesisRadar · Thesis</p><p>${esc(data.layers.thesis)}</p><a href="#/thesisradar">Explore theses</a></article>
    </div>
    <h3 style="margin-top:18px">${layerBadge('calculated')} What drives the score</h3>${comps}
    ${sourceLine(data.provenance?.retrievedAt || data.generatedAt)}
    ${data.specialists?.length ? `<p class="small" style="margin-top:12px">${layerBadge('verified')} Specialists here: ${data.specialists.map((s) => `${esc(s.trader.name)} (${pct(s.winRatePercent)} over ${s.evaluatedCount})`).join(', ')}.</p>` : ''}
    <div class="actions">
      <button class="btn small" type="button" id="shareCardBtn">Download verdict card</button>
      <button class="btn ghost small" type="button" id="copyShareBtn">Copy share text</button>
      ${watchBtn('asset', a.ticker, `${a.ticker} ${a.name}`)}
      <a class="btn ghost small" href="#/intelligence?q=${esc(a.ticker)}">Full intelligence report</a>
    </div>
    <p class="small muted" id="shareStatus"></p>
  </section>
  ${data.thesesFor?.length || data.thesesAgainst?.length ? `<section class="section"><div class="sectionhead"><div><h2>Arguments for and against</h2><p>Ranked theses with backers and wrong if lines.</p></div></div>
    <div class="grid grid2">${[...(data.thesesFor || []), ...(data.thesesAgainst || [])].map((t) => thesisCard({ ...t, assetTicker: a.ticker })).join('')}</div></section>` : ''}`;
}
function bindVerdictActions() {
  const share = $('#shareCardBtn');
  if (share) share.addEventListener('click', downloadCard);
  const copy = $('#copyShareBtn');
  if (copy) copy.addEventListener('click', async () => {
    const d = currentVerdict;
    const text = `${d.asset.ticker} second opinion: ${d.verdict.verdict} at score ${d.verdict.score}. Trader, crowd and thesis checked on Centaur data with TRIAD.`;
    try { await navigator.clipboard.writeText(text); $('#shareStatus').textContent = 'Share text copied.'; }
    catch { $('#shareStatus').textContent = text; }
  });
}
function downloadCard() {
  const d = currentVerdict;
  if (!d) return;
  const canvas = document.createElement('canvas');
  canvas.width = 1200; canvas.height = 675;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#080B12'; ctx.fillRect(0, 0, 1200, 675);
  ctx.strokeStyle = '#448AFF'; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.moveTo(90, 70); ctx.lineTo(150, 170); ctx.lineTo(30, 170); ctx.closePath(); ctx.stroke();
  ctx.fillStyle = '#F4F7FC'; ctx.font = '700 44px sans-serif';
  ctx.fillText('TRIAD', 180, 130);
  ctx.font = '400 28px sans-serif'; ctx.fillStyle = '#A7B2C6';
  ctx.fillText('See the trader. Understand the market. Verify the thesis.', 90, 230);
  ctx.font = '800 92px sans-serif';
  ctx.fillStyle = d.verdict.verdict === 'FOLLOW' ? '#20C997' : d.verdict.verdict === 'FADE' ? '#FF5C70' : '#A7B2C6';
  ctx.fillText(`${d.asset.ticker} ${d.verdict.verdict}`, 90, 370);
  ctx.font = '400 34px sans-serif'; ctx.fillStyle = '#F4F7FC';
  ctx.fillText(`Score ${d.verdict.score} · coverage ${d.verdict.coverage} of ${d.verdict.coverageTotal} signals`, 90, 440);
  ctx.font = '400 28px sans-serif'; ctx.fillStyle = '#A7B2C6';
  const trader = d.traderLayer && !d.traderLayer.notFound ? `Source: ${d.traderLayer.trader.name}, ${d.traderLayer.assessment.label}. ` : '';
  ctx.fillText(`${trader}Powered by Centaur data.`, 90, 500);
  ctx.font = '400 24px sans-serif';
  ctx.fillText('Verified records. Calculated verdict. Interpretation labelled.', 90, 545);
  if (d.mode === 'sample') { ctx.fillStyle = '#FFC24B'; ctx.font = '700 30px sans-serif'; ctx.fillText('SAMPLE DATA', 90, 600); }
  const link = document.createElement('a');
  link.download = `triad-${d.asset.ticker.toLowerCase()}-verdict.png`;
  link.href = canvas.toDataURL('image/png');
  link.click();
}

// ---- Views ----
const view = () => $('#view');
const loading = (text = 'Reading Centaur records') => {
  view().innerHTML = `<p class="loading" role="status">${esc(text)}…</p><div class="skeleton" aria-hidden="true"><span></span><span></span><span></span></div>`;
};
const fail = (err) => {
  view().innerHTML = `<section class="card"><h1 style="font-size:32px">That read failed</h1>
    <p class="error">${esc(plainError(err.message))}</p>
    <p class="muted">Nothing was dressed up as data.</p>
    <div class="actions"><button class="btn small" type="button" id="retryBtn">Try again</button>
    <a class="btn ghost small" href="#/overview">Back to dashboard</a></div></section>`;
  $('#retryBtn')?.addEventListener('click', () => render({ preserveScroll: true }));
};

function checkForm(ticker = '', trader = '', examples = null) {
  const chips = [];
  if (examples?.asset?.ticker) {
    chips.push(`<button class="chip" type="button" data-check="${esc(examples.asset.ticker)}" data-trader="">${esc(examples.asset.ticker)} crowd check</button>`);
    if (examples.weakTrader) chips.push(`<button class="chip" type="button" data-check="${esc(examples.asset.ticker)}" data-trader="${esc(examples.weakTrader.ref)}">${esc(examples.asset.ticker)} via ${esc(examples.weakTrader.name)} (${esc(examples.weakTrader.label)})</button>`);
    if (examples.strongTrader) chips.push(`<button class="chip" type="button" data-check="${esc(examples.asset.ticker)}" data-trader="${esc(examples.strongTrader.ref)}">${esc(examples.asset.ticker)} via ${esc(examples.strongTrader.name)} (${esc(examples.strongTrader.label)})</button>`);
  } else {
    // No retrieved examples yet. Asset only chips, never invented traders.
    chips.push('<button class="chip" type="button" data-check="BTC" data-trader="">BTC crowd check</button>');
    chips.push('<button class="chip" type="button" data-check="NVDA" data-trader="">NVDA positioning</button>');
    chips.push('<button class="chip" type="button" data-check="XAU" data-trader="">Gold positioning</button>');
  }
  return `<form class="checkform" id="checkForm">
    <label class="sr" for="tickerInput">Ticker or asset name</label>
    <input id="tickerInput" placeholder="Ticker, try BTC, NVDA or XAU" value="${esc(ticker)}" maxlength="40" autocapitalize="characters" spellcheck="false">
    <label class="sr" for="traderInput">Trader name or handle, optional</label>
    <input id="traderInput" placeholder="Trader, optional" value="${esc(trader)}" maxlength="60" spellcheck="false">
    <button class="btn" type="submit">Get second opinion</button></form>
    <div class="chips">${chips.join('')}</div>
    <p class="error" id="checkError" hidden></p><div id="verdictSlot"></div>`;
}
function bindCheckForm() {
  const form = $('#checkForm');
  if (!form) return;
  const run = async (ticker, trader) => {
    const slot = $('#verdictSlot');
    const err = $('#checkError');
    err.hidden = true;
    slot.innerHTML = '<p class="loading">Checking trader, trade and thesis…</p>';
    try {
      const data = await api(`/api/verdict?q=${encodeURIComponent(ticker)}&trader=${encodeURIComponent(trader)}`);
      slot.innerHTML = verdictPanel(data);
      bindVerdictActions();
      slot.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (e) {
      slot.innerHTML = '';
      err.textContent = e.message;
      err.hidden = false;
    }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const ticker = $('#tickerInput').value.trim();
    if (!ticker) {
      const err = $('#checkError');
      err.textContent = 'Enter a ticker first, like BTC, NVDA or XAU.';
      err.hidden = false;
      $('#tickerInput').focus();
      return;
    }
    run(ticker, $('#traderInput').value.trim());
  });
  document.querySelectorAll('[data-check]').forEach((b) => b.addEventListener('click', () => {
    $('#tickerInput').value = b.dataset.check;
    $('#traderInput').value = b.dataset.trader;
    run(b.dataset.check, b.dataset.trader);
  }));
}

async function viewOverview(params) {
  loading();
  const ov = await getOverview();
  const watched = state.watchlists.flatMap((w) => w.items);
  const src = mode === 'live' ? 'Live data' : 'Sample data';
  const metric = (num, lbl) => `<article class="metric"><div class="num">${num}</div><div class="lbl">${lbl}</div><div class="src">${layerBadge('verified')} ${src}</div></article>`;
  view().innerHTML = `
  <section class="dashhead">
    <p class="kicker">TRIAD Intelligence · Powered by Centaur</p>
    <h1>Market intelligence, without the noise.</h1>
    <p class="lede">Three intelligence engines. One clearer market perspective. Loud calls are easy to copy and expensive to trust, so check the trader, the crowd and the thesis before you copy that trade.</p>
    ${checkForm(params.get('q') || '', params.get('trader') || '', ov.examples)}
  </section>
  <section class="metricstrip" aria-label="Intelligence summary">
    ${metric(ov.summary.trackedTradersShown, 'Tracked traders shown')}
    ${metric(ov.summary.crowdedCount, 'Crowded trades')}
    ${metric(ov.summary.disagreementCount, 'Smart against crowd')}
    ${metric(ov.summary.thesesShown, 'Ranked theses')}
  </section>
  ${layerLegend()}
  ${convergence()}
  <div class="editorial">
    <section class="panel"><div class="sectionhead"><div><h2>Market positioning</h2><p>Where positioning is one sided right now.</p></div><a href="#/crowdshift">Open CrowdShift</a></div>
      <p class="small muted">Open an asset for the full second opinion.</p>
      <div class="rows">${ov.crowded.map((r) => assetRow(r)).join('') || '<p class="empty">Nothing crowded right now.</p>'}</div></section>
    <section class="panel"><div class="sectionhead"><div><h2>Smart Money vs Crowd</h2><p>${layerBadge('verified')} The disagreement that makes copying dangerous.</p></div></div>
      <div class="rows">${ov.disagreement.slice(0, 5).map((r) => assetRow(r, `Smart ${r.smartDirection}, crowd ${r.crowdDirection}, gap ${r.gap}`)).join('') || '<p class="empty">No disagreement rows right now.</p>'}</div></section>
    <section><div class="sectionhead"><div><h2>Trending assets</h2><p>${layerBadge('verified')} Net change over seven days.</p></div></div>
      <div class="rows">${ov.trending.slice(0, 5).map((r) => assetRow(r, `${r.direction}, net change ${signed(r.delta)}`)).join('')}</div></section>
    <section><div class="sectionhead"><div><h2>Early Opportunities</h2><p>${layerBadge('verified')} Lightly held, already moving.</p></div></div>
      <div class="rows">${ov.early.map((r) => assetRow(r, `${r.direction}, movement ${pct(r.movementPercent)}, ${r.traderCount} traders`)).join('') || '<p class="empty">None right now.</p>'}</div></section>
    <section><div class="sectionhead"><div><h2>Specialist Ideas</h2><p>${layerBadge('verified')} Proven specialists on that exact asset agree.</p></div></div>
      <div class="rows">${(ov.specialists || []).slice(0, 5).map((r) => assetRow(r, `${r.direction}, ${r.specialistCount} specialists`)).join('') || '<p class="empty">None right now.</p>'}</div></section>
    <section><div class="sectionhead"><div><h2>Leaders' Book</h2><p>${layerBadge('verified')} Where top ranked traders cluster together.</p></div></div>
      <div class="rows">${(ov.leaders || []).slice(0, 5).map((r) => assetRow(r, `${r.direction}, leader net ${signed(r.leaderNet)}, ${r.traderCount ?? 'no data'} leaders`)).join('') || '<p class="empty">None right now.</p>'}</div></section>
  </div>
  ${sourceLine(ov.generatedAt)}
  <section class="section"><div class="sectionhead"><div><h2>Significant trader activity</h2><p>Skill after the small sample penalty. Audience never counts.</p></div><a href="#/discover">Discover traders</a></div>
    <div class="rows">${ov.topTraders.map(traderRow).join('')}</div></section>
  <section class="section"><div class="sectionhead"><div><h2>Emerging theses</h2><p>Strongest ranked arguments across assets.</p></div><a href="#/thesisradar">Open ThesisRadar</a></div>
    <div class="grid grid3">${ov.thesisDevelopments.slice(0, 3).map(thesisCard).join('')}</div></section>
  <div class="grid grid2 section">
    <section class="panel"><h2>Recent evidence</h2>
      <p class="muted">${layerBadge('verified')} Original posts and trade events, as published.</p>
      <div class="actions"><a class="btn ghost small" href="#/evidence">Open Evidence Explorer</a></div></section>
    <section class="panel"><h2>Watchlist activity</h2>
      ${watched.length ? `<div class="chips">${watched.map((i) => `<span class="chip">${esc(i.kind)} · ${esc(i.label)}</span>`).join('')}</div>` : '<p class="muted">Nothing watched yet. Watch an asset, trader or thesis and Intelligence Radar alerts derive from fresh reads on refresh.</p>'}
      <div class="actions"><a class="btn ghost small" href="#/watchlists">Manage watchlists</a><a class="btn ghost small" href="#/alerts">Intelligence Radar</a></div></section>
  </div>`;
  bindCheckForm();
  if (params.get('q')) $('#checkForm').requestSubmit();
}

async function viewDiscover(params) {
  loading('Reading trader directory');
  const q = params.get('q') || '';
  const sort = params.get('sort') || 'skill';
  const data = await api(`/api/discover?q=${encodeURIComponent(q)}&sort=${encodeURIComponent(sort)}`);
  view().innerHTML = `
  <p class="kicker">SignalProof</p><h1>Discover traders</h1>
  <p class="lede">Tracked public calls, scored with a small sample penalty. The loudest account is rarely the best record.</p>
  <form class="checkform" id="discoverForm">
    <input id="discoverQ" aria-label="Search traders by name or handle" placeholder="Search name or handle" value="${esc(q)}">
    <select id="discoverSort" aria-label="Sort traders">
      ${[['skill', 'Skill score'], ['sample', 'Sample size'], ['audience', 'Audience'], ['name', 'Name']].map(([v, l]) => `<option value="${v}" ${sort === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select><button class="btn" type="submit">Search</button></form>
  <div class="rows">${data.traders.map(traderRow).join('') || '<p class="muted">No tracked traders matched.</p>'}</div>
  <p class="small muted" style="margin-top:16px">Labels: Proven needs at least 20 scored calls, win rate 58 or above, positive median and skill score 35 or above. Antiskilled pattern is the mirror image. Thin samples read Unproven however hot the streak.</p>`;
  $('#discoverForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/discover?q=${encodeURIComponent($('#discoverQ').value)}&sort=${$('#discoverSort').value}`;
  });
}

function traderProfile(layer, compareRef = '', compact = false, heading = 'h2') {
  const t = layer.trader;
  const a = layer.assessment;
  const bias = a.directionBias;
  const callRows = (calls) => calls.length ? `<div class="tablewrap"><table><thead><tr><th>Asset</th><th>Side</th><th>1 day</th><th>7 day</th><th>30 day</th><th>Opened</th></tr></thead><tbody>
    ${calls.map((c) => `<tr><td><a href="#/asset/${esc(c.asset.ticker)}">${esc(c.asset.ticker)}</a></td><td>${esc(c.direction)}</td><td>${pct(c.return1d)}</td><td>${pct(c.return7d)}</td><td class="${c.return30d >= 0 ? 'pos' : 'neg'}">${pct(c.return30d)}</td><td>${esc(String(c.openAt || '').slice(0, 10))}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">No scored calls in the tracked positions.</p>';
  return `<section class="card">
    <p class="tag">SignalProof · Trader receipts · ${mode === 'live' ? 'live data' : 'sample data'}</p>
    <${heading} style="font-size:32px">${esc(t.name)} <span class="pill ${labelClass(a.label)}">${esc(a.label)}</span></${heading}>
    <p class="muted">${t.handle ? `@${esc(t.handle)} · ` : ''}${esc(t.platform || '')} · audience ${numFmt(t.audienceCount)} · sample ${a.sampleSize} scored public calls</p>
    <p>${layerBadge('calculated')} Skill score ${a.skillScore} · confidence ${confPct(a.confidence)} · label ${esc(a.label)}. Formula in <a href="#/settings">Settings</a>.</p>
    <p>${a.reasons.map(esc).join('. ')}.</p>
    <p>${layerBadge('verified')} <span class="small muted">Windows and calls below are Centaur records as retrieved.</span></p>
    ${bias ? `<p class="small">Direction bias ${esc(bias.label)}: ${bias.longCount} long, ${bias.shortCount} short.</p>${positioningBar({ longCount: bias.longCount, shortCount: bias.shortCount, longPercentage: bias.longPercentage, shortPercentage: bias.shortPercentage })}` : ''}
    <div class="tablewrap"><table><thead><tr><th>Window</th><th>Win rate</th><th>Median return</th><th>Average return</th><th>Sharpe</th><th>Scored calls</th></tr></thead><tbody>
    ${a.windows.map((w) => `<tr><td>${w.window}</td><td>${pct(w.winRatePercentage)}</td><td>${pct(w.medianReturnPercentage)}</td><td>${pct(w.averageReturnPercentage)}</td><td>${w.sharpeRatio ?? 'no data'}</td><td>${w.scoredPositionsCount ?? 'no data'}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="grid grid2" style="margin-top:16px">
      <div><h3>Best tracked calls</h3>${callRows(layer.bestCalls)}</div>
      <div><h3>Worst tracked calls</h3>${callRows(layer.worstCalls)}</div>
    </div>
    <p class="small muted">${esc(layer.note)} Evidence: positions carry no per call source link in the documented shape, so none is invented.${t.profileUrl ? ` <a href="${esc(t.profileUrl)}" target="_blank" rel="noreferrer">Source profile</a>` : ''}</p>
    <div class="actions">${watchBtn('trader', t.slug || t.name, t.name)}
      ${compareRef ? `<a class="btn ghost small" href="#/compare?traders=${esc(t.slug || t.name)},${esc(compareRef)}">Compare</a>` : '<a class="btn ghost small" href="#/compare">Compare</a>'}
      <a class="btn ghost small" href="#/reports?type=trader&trader=${esc(t.slug || t.name)}">Trader report</a></div>
  </section>
  ${compact ? dnaBlock(layer, true) : `<div class="grid grid2 section">${identityBlock(layer)}
    <article class="card productcard"><h3>${layerBadge('verified')} Record scope</h3>
      <p class="small muted">Based on tracked public calls, not a full brokerage record.</p>
      <p class="small">Retrieved positions for DNA: ${layer.dnaInputs?.positionsRetrieved ?? 0}. Scored sample behind the skill label: ${a.sampleSize}.</p>
    </article></div>
  ${dnaBlock(layer)}`}`;
}

const refOf = (r) => r.trader.slug || r.trader.handle || r.trader.name;
const comparePartner = (rows, selfRef) => {
  const others = rows.filter((r) => refOf(r) !== selfRef);
  if (!others.length) return '';
  const weak = [...others].sort((a, b) => a.skillScore - b.skillScore)[0];
  return refOf(weak);
};
async function viewSignalProof(params) {
  loading('Reading trader receipts');
  const discover = await api('/api/discover?sort=skill');
  const q = params.get('q') || (discover.traders[0] ? refOf(discover.traders[0]) : '');
  if (!q) {
    view().innerHTML = `<p class="kicker">SignalProof</p><h1>See the trader.</h1>
    <p class="muted">No tracked traders right now. Nothing is invented to fill the gap.</p>`;
    return;
  }
  const data = await api(`/api/trader?q=${encodeURIComponent(q)}`);
  view().innerHTML = `
  <p class="kicker">SignalProof</p><h1>See the trader.</h1>
  <p class="lede">Credibility from tracked public calls, with sample size shown and small samples penalised.</p>
  <form class="checkform" id="traderForm"><input id="traderQ" aria-label="Trader name or handle" placeholder="Trader name or handle" value="${esc(q)}"><button class="btn" type="submit">Check trader</button></form>
  <div class="chips">${discover.traders.slice(0, 6).map((r) => `<a class="chip" href="#/trader/${esc(r.trader.slug || r.trader.name)}">${esc(r.trader.name)}</a>`).join('')}</div>
  ${traderProfile(data.traderLayer, comparePartner(discover.traders, data.traderLayer.trader.slug || data.traderLayer.trader.name))}
  <section class="section"><div class="sectionhead"><div><h2>Directory by skill</h2></div><a href="#/discover">Full discovery</a></div>
  <div class="rows">${discover.traders.map(traderRow).join('')}</div></section>`;
  $('#traderForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#traderQ').value.trim();
    if (!q) { toast('Enter a trader name or handle first.'); $('#traderQ').focus(); return; }
    location.hash = `#/trader/${encodeURIComponent(q)}`;
  });
}

async function viewTrader(name) {
  loading('Reading trader receipts');
  const [data, discover] = await Promise.all([
    api(`/api/trader?q=${encodeURIComponent(name)}`),
    api('/api/discover?sort=skill').catch(() => ({ traders: [] })),
  ]);
  view().innerHTML = `<p class="kicker">SignalProof</p>${traderProfile(data.traderLayer, comparePartner(discover.traders, data.traderLayer.trader.slug || data.traderLayer.trader.name), false, 'h1')}
  <div class="actions"><a class="btn ghost" href="#/signalproof">Back to SignalProof</a></div>`;
}

async function viewCompare(params) {
  loading('Comparing trader records');
  const discover = await api('/api/discover?sort=skill');
  let names = params.get('traders') || '';
  if (!names) {
    const strong = discover.traders[0];
    const weakRef = strong ? comparePartner(discover.traders, refOf(strong)) : '';
    names = strong && weakRef ? `${refOf(strong)},${weakRef}` : '';
  }
  if (!names) {
    view().innerHTML = `<p class="kicker">SignalProof · Compare</p><h1>Compare traders</h1>
    <p class="muted">Fewer than two tracked traders right now.</p>`;
    return;
  }
  const data = await api(`/api/compare?traders=${encodeURIComponent(names)}`);
  const rows = data.traders;
  view().innerHTML = `
  <p class="kicker">SignalProof · Compare</p><h1>Compare traders</h1>
  <p class="lede">Same windows, same rule, sample size in plain sight.</p>
  <form class="checkform" id="compareForm"><input id="compareQ" aria-label="Traders to compare, comma separated" value="${esc(names)}" placeholder="Comma separated names or handles"><button class="btn" type="submit">Compare</button></form>
  <div class="chips">${discover.traders.slice(0, 8).map((r) => `<button class="chip" type="button" data-addtrader="${esc(r.trader.slug || r.trader.name)}">Add ${esc(r.trader.name)}</button>`).join('')}</div>
  <section class="card tablewrap"><table><thead><tr><th>Trader</th><th>Label</th><th>Skill</th><th>Sample</th><th>30 day win rate</th><th>30 day median</th><th>Audience</th></tr></thead><tbody>
  ${rows.map((l) => `<tr><td><a href="#/trader/${esc(l.trader.slug || l.trader.name)}">${esc(l.trader.name)}</a></td>
    <td><span class="pill ${labelClass(l.assessment.label)}">${esc(l.assessment.label)}</span></td>
    <td>${l.assessment.skillScore}</td><td>${l.assessment.sampleSize}</td>
    <td>${pct(l.assessment.windows[2].winRatePercentage)}</td><td>${pct(l.assessment.windows[2].medianReturnPercentage)}</td>
    <td>${numFmt(l.trader.audienceCount)}</td></tr>`).join('')}
  </tbody></table></section>
  <div class="grid grid2 section">${rows.map((l) => `<div class="comparecol">${traderProfile(l, comparePartner(discover.traders, l.trader.slug || l.trader.name), true)}</div>`).join('')}</div>`;
  $('#compareForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const names = $('#compareQ').value.split(',').map((x) => x.trim()).filter(Boolean);
    if (names.length < 2) { toast('Enter at least two traders, separated by commas.'); $('#compareQ').focus(); return; }
    location.hash = `#/compare?traders=${encodeURIComponent(names.slice(0, 4).join(','))}`;
  });
  document.querySelectorAll('[data-addtrader]').forEach((b) => b.addEventListener('click', () => {
    const current = $('#compareQ').value.split(',').map((x) => x.trim()).filter(Boolean);
    if (current.includes(b.dataset.addtrader)) { toast('That trader is already in this comparison.'); return; }
    current.push(b.dataset.addtrader);
    if (current.length > 4) toast('Comparing the four most recent. The earliest dropped off.');
    location.hash = `#/compare?traders=${encodeURIComponent(current.slice(-4).join(','))}`;
  }));
}

async function viewCrowdShift() {
  loading('Reading positioning intelligence');
  const ov = await getOverview();
  const views = Object.fromEntries((ov.positionViews || []).map((v) => [v.key, v]));
  const calcLine = (key) => {
    const v = views[key];
    if (!v) return '';
    return `<p class="small muted">${v.available ? `Updated ${esc(relTime(v.calculationAt))}` : 'Not available right now'}.</p>`;
  };
  const block = (title, sub, rows, noteFn, key) => `<section class="section"><div class="sectionhead"><div><h2>${title}</h2><p>${sub}</p></div></div>
    ${calcLine(key)}
    <div class="rows">${rows.map((r) => assetRow(r, noteFn(r))).join('') || '<p class="muted">No rows right now.</p>'}</div></section>`;
  view().innerHTML = `
  <p class="kicker">CrowdShift</p><h1>Understand the market.</h1>
  <p class="lede">Positioning across crypto, equities, commodities and indices.</p>
  ${layerLegend()}
  <p class="small muted">Open an asset for the full second opinion.</p>
  ${crowdCategoriesBlock(ov)}
  ${block('Trending', 'Net trader change over seven days.', ov.trending, (r) => `${r.direction}, net change ${signed(r.delta)}, net now ${r.net ?? 'no data'}`, 'trending')}
  ${block('Specialist Ideas', 'Assets where proven specialists on that exact asset agree.', ov.specialists, (r) => `${r.direction}, ${r.specialistCount} specialists`, 'specialists')}
  ${block('Early Opportunities', 'Lightly held and already moving.', ov.early, (r) => `${r.direction}, movement ${pct(r.movementPercent)}, ${r.traderCount} traders`, 'early')}
  ${block('Crowd Fade', 'One sided positioning with the fade direction weighed in the verdict.', ov.crowded, (r) => `Crowded ${r.direction}, net ${r.net}, open return ${pct(r.openReturnPercent)}`, 'crowdFade')}
  ${block('Smart Money vs Crowd', 'Where stronger records stand opposite the loud side.', ov.disagreement, (r) => `Smart ${r.smartDirection}, crowd ${r.crowdDirection}, gap ${r.gap}`, 'smartMoney')}
  ${block("Leaders' Book", 'Where top ranked traders cluster together, confluence weighed in the verdict.', ov.leaders || [], (r) => `${r.direction}, leader net ${signed(r.leaderNet)}, ${r.traderCount ?? 'no data'} leaders`, 'leadersBook')}
  ${sourceLine(ov.generatedAt)}`;
}

async function viewThesisRadar(params) {
  loading('Reading ranked theses');
  const side = params.get('side') || '';
  const q = params.get('q') || '';
  const data = await api(`/api/theses?side=${encodeURIComponent(side)}&q=${encodeURIComponent(q)}`);
  const bull = data.theses.filter((t) => t.side === 'long');
  const bear = data.theses.filter((t) => t.side === 'short');
  view().innerHTML = `
  <p class="kicker">ThesisRadar</p><h1>Verify the thesis.</h1>
  <p class="lede">Ranked arguments with backers, what must be true, and what would prove each one wrong.</p>
  <form class="checkform" id="thesisForm">
    <input id="thesisQ" aria-label="Search thesis text" placeholder="Search thesis text" value="${esc(q)}">
    <select id="thesisSide" aria-label="Thesis side">
      <option value="" ${side === '' ? 'selected' : ''}>Both sides</option>
      <option value="long" ${side === 'long' ? 'selected' : ''}>Bullish</option>
      <option value="short" ${side === 'short' ? 'selected' : ''}>Bearish</option>
    </select><button class="btn" type="submit">Filter</button></form>
  ${data.thesesAvailable ? '' : '<p class="error">Theses are unavailable right now. Nothing is invented to fill the gap.</p>'}
  <div class="grid grid2 section">
    <section><h2>Bullish theses</h2><p class="small muted">${bull.length} ranked${bull.length > 24 ? ', showing the top 24. Search to narrow the list.' : ''}</p><div class="grid" style="margin-top:14px">${bull.slice(0, 24).map(thesisCard).join('') || '<p class="muted">None match.</p>'}</div></section>
    <section><h2>Bearish theses</h2><p class="small muted">${bear.length} ranked${bear.length > 24 ? ', showing the top 24. Search to narrow the list.' : ''}</p><div class="grid" style="margin-top:14px">${bear.slice(0, 24).map(thesisCard).join('') || '<p class="muted">None match.</p>'}</div></section>
  </div>`;
  $('#thesisForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/thesisradar?q=${encodeURIComponent($('#thesisQ').value)}&side=${$('#thesisSide').value}`;
  });
}

async function viewThesis(id) {
  loading('Reading thesis detail');
  const data = await api(`/api/thesis?id=${encodeURIComponent(id)}`);
  const t = data.thesis;
  view().innerHTML = `
  <p class="kicker">ThesisRadar · ${esc(data.assetTicker || '')} · ${t.side === 'long' ? 'Bullish' : t.side === 'short' ? 'Bearish' : 'Mixed'}</p>
  <h1>${esc(t.title)}</h1>
  <p class="lede">${esc(t.statement || '')}</p>
  ${data.mergedFromId ? `<p class="small muted">Thesis ${esc(data.requestedId)} merged into thesis ${esc(data.thesisId)}. Showing the surviving thesis.</p>` : ''}
  ${layerLegend()}
  <div class="grid grid2">
    <article class="card"><h2>${layerBadge('verified')} The argument</h2>
      <p><strong>Must be true:</strong> ${esc(t.mustBeTrue || 'not stated')}</p>
      <p><strong>Wrong if:</strong> ${esc(t.wrongIf || 'not stated')}</p>
      <p class="small muted">Status ${esc(t.status || '')} · category ${esc(t.category || '')} · horizon ${esc(t.horizon || '')} · ${t.backerCount} backers</p>
      <p class="small">${layerBadge('calculated')} Importance is a ranking score, not a fact.</p>
      ${t.supportCounts ? `<p class="small">Support: ${t.supportCounts.voices} voices, ${t.supportCounts.tradeEvents} trade events, ${t.supportCounts.tradeViews} trade views.</p>` : ''}
      ${t.debate?.crux ? `<p class="small"><strong>Crux:</strong> ${esc(t.debate.crux)}</p>` : ''}
      <div class="actions">${data.assetTicker ? `<a class="btn ghost small" href="#/asset/${esc(data.assetTicker)}">Open asset</a>` : ''}${watchBtn('thesis', String(t.id), t.title)}</div></article>
    <article class="card"><h2>${layerBadge('verified')} Backers</h2>
      <p class="small muted">Showing ${data.backers.returned} of ${data.backers.total} counting backers, strongest weight first.</p>
      <div class="rows">${data.backers.items.map((b) => `<div class="row"><span class="main"><strong>${esc(b.traderName)}</strong>
        <div class="meta">weight ${b.weight === null ? 'no data' : Number(b.weight).toFixed(2)} · reasons ${b.reasonsTotal ?? 'no data'}${b.lastSupportAt ? ` · last support ${esc(b.lastSupportAt.slice(0, 10))}` : ''}</div></span></div>`).join('') || '<p class="muted">No backers returned.</p>'}</div></article>
  </div>
  ${thesisMonitorBlock(data)}
  ${data.contextNote ? `<section class="section"><article class="card"><h2>${layerBadge('interpretation')} Context check</h2>
    <p>${esc(data.contextNote.text)}</p>
    <p class="small muted">Checked ${esc((data.contextNote.checkedAt || '').slice(0, 10))}. Interpretation sits beside the thesis, never inside it. Citations below are the verified sources it rests on.</p>
    ${data.contextNote.citations.map((c) => `<p class="small">${c.url ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.title)}</a>` : esc(c.title)}${c.publishedOn ? ` · ${esc(c.publishedOn)}` : ''}</p>`).join('')}</article></section>` : ''}
  <section class="section"><h2>${layerBadge('verified')} Support links</h2>
    <p class="small muted">${data.links.total} linked trade events and views from backers. Showing ${data.links.items.length}.</p>
    <div class="rows">${data.links.items.map((l) => `<div class="row"><span class="main"><strong>${esc(l.kind.replace('_', ' '))}</strong> ${esc(l.direction || '')}${l.eventType ? ` · ${esc(l.eventType)}` : ''}
      <div class="meta">${l.supportAt ? esc(relTime(l.supportAt)) : ''}</div></span></div>`).join('') || '<p class="muted">No support links returned.</p>'}</div></section>`;
}

async function viewEvidence(params) {
  const trader = params.get('trader') || '';
  const asset = params.get('asset') || '';
  loading('Reading source evidence');
  const data = await api(`/api/evidence-explorer?trader=${encodeURIComponent(trader)}&asset=${encodeURIComponent(asset)}`);
  const errNote = (key) => data.errors?.[key] ? `<p class="error">${key} unavailable: ${esc(data.errors[key].message)}</p>` : '';
  view().innerHTML = `
  <p class="kicker">Evidence Explorer</p><h1>Original sources.</h1>
  <p class="lede">Feed groups, classified trade events and original source messages from Centaur. Every verdict traces back to a post a tracked trader actually made.</p>
  <form class="checkform" id="evidenceForm">
    <input id="evidenceTrader" aria-label="Trader, optional" value="${esc(trader)}" placeholder="Trader, optional">
    <input id="evidenceAsset" aria-label="Ticker, optional" value="${esc(asset)}" placeholder="Ticker, optional">
    <button class="btn" type="submit">Filter evidence</button></form>
  <p class="small muted">${esc(data.note)}</p>
  ${layerLegend()}
  ${sourceLine(data.generatedAt)}
  <p class="small muted">Everything on this page is ${layerBadge('verified')} source material. Event classification and assumed flags are Centaur calculations shown honestly on each row. No TRIAD score and no AI reading is mixed in here.</p>
  <section class="section"><h2>${layerBadge('verified')} Partner feed</h2>${errNote('feed')}
    <div class="grid grid2">${data.feed.map((g) => `<article class="card">
      <p class="tag">${esc(g.platform || '')} · ${esc(relTime(g.writtenAt))}</p>
      <h3>${esc(g.trader?.name || 'Tracked trader')}</h3>
      <p class="muted">${esc(g.text)}</p>
      <p class="small">${g.events.map((e) => `${esc(e.type)} ${esc(e.direction || '')} ${esc(e.asset?.symbol || '')}${e.assumed ? ' (assumed)' : ''}`).join(' · ')}${g.views.length ? ` · views: ${g.views.map((v) => `${esc(v.direction || '')} ${esc(v.asset?.symbol || '')}`).join(', ')}` : ''}</p>
      ${g.url ? `<div class="actions"><a class="btn ghost small" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">Source post</a></div>` : ''}
    </article>`).join('') || '<p class="muted">No feed groups right now.</p>'}</div></section>
  <section class="section"><h2>${layerBadge('verified')} Trade events</h2>${errNote('events')}
    <div class="rows">${data.events.map((e) => `<div class="row"><span class="main">
      <strong>${esc(e.type)} ${esc(e.direction || '')} ${esc(e.asset?.ticker || e.asset?.symbol || '')}</strong>
      <div class="meta">${esc(e.trader?.name || '')} · ${esc(relTime(e.timeOfEvent))}</div></span></div>`).join('') || '<p class="muted">No events right now.</p>'}</div></section>
  <section class="section"><h2>${layerBadge('verified')} Source messages</h2>${errNote('messages')}
    <div class="grid grid2">${data.messages.map((m) => `<article class="card">
      <p class="tag">${esc(m.platform || '')}${m.handle ? ` · @${esc(m.handle)}` : ''} · ${esc(relTime(m.writtenAt))}</p>
      <h3>${esc(m.trader?.name || 'Tracked trader')}</h3>
      <p class="muted">${esc(m.text)}</p>
      ${m.url ? `<div class="actions"><a class="btn ghost small" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Original message</a></div>` : ''}
    </article>`).join('') || '<p class="muted">No messages right now.</p>'}</div></section>`;
  $('#evidenceForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/evidence?trader=${encodeURIComponent($('#evidenceTrader').value)}&asset=${encodeURIComponent($('#evidenceAsset').value)}`;
  });
}

// History: saved history only. History accumulates
// from the first live capture; nothing is reconstructed or backdated.
// Sample bundles are demo data and labelled on every surface.
const fmtTime = (iso) => humanTime(iso) || 'unknown time';
const SNAPSHOT_VIEW_LABELS = [
  ['trending', 'Trending'], ['specialists', 'Specialist Ideas'],
  ['early', 'Early Opportunities'], ['crowdFade', 'Crowd Fade'],
  ['smartMoney', 'Smart Money vs Crowd'], ['leadersBook', "Leaders' Book"],
];
function snapshotBanner(meta, status) {
  const demo = meta?.demo || meta?.mode === 'sample';
  return `<article class="card snapshotbanner ${demo ? 'demo' : 'live'}">
    <p class="tag">${demo ? 'Demo capture' : 'Live capture'}</p>
    <h2>Captured ${esc(fmtTime(meta?.capturedAt))}</h2>
    <p class="small">${layerBadge('verified')} ${demo
      ? 'Sample data, not live history.'
      : 'The market exactly as it stood at capture time.'}
    Captured history, saved automatically</p>
    <p class="small muted">${meta?.quality?.completeViews ?? 'No'} of ${meta?.quality?.totalViews ?? 6} views captured.</p>
    ${(meta?.quality?.notes || []).map((n) => `<p class="small muted">${esc(n)}</p>`).join('')}
  </article>`;
}
function replayRows(bundle, key) {
  const viewData = bundle.views?.[key];
  const rows = viewData?.results || viewData?.confluence || [];
  const tickerOf = (id) => {
    const a = (bundle.assets || []).find((x) => x.id === id);
    return a?.ticker || a?.symbol || 'Asset';
  };
  if (!viewData || (!viewData.results && !viewData.confluence)) {
    return '<p class="error">Not captured this time.</p>';
  }
  return `<div class="rows">${rows.slice(0, 12).map((r) => `<div class="row">
    <span class="main"><a href="#/asset/${esc(tickerOf(r.assetId))}"><span class="ticker">${esc(tickerOf(r.assetId))}</span></a>
    <div class="meta">${esc(r.direction || '')} positioning${r.smart && r.crowd ? ` · smart ${esc(r.smart.direction || '')} net ${r.smart.net ?? 'no data'} · crowd ${esc(r.crowd.direction || '')} net ${r.crowd.net ?? 'no data'} · gap ${r.gap ?? 'no data'}` : ''}${r.fadeDirection ? ` · fade ${esc(r.fadeDirection)}` : ''}${Array.isArray(r.specialists) ? ` · ${r.specialists.length} specialists` : ''}</div></span>
    <span class="right"><span class="score">net ${r.net ?? r.netCount ?? r.netNow ?? 'no data'}</span><span class="small muted">${r.traderCount ?? 'no data'} traders${r.delta !== undefined && r.delta !== null ? ` · change ${signed(r.delta)}` : ''}${r.movementPercent !== undefined && r.movementPercent !== null ? ` · movement ${pct(r.movementPercent)}` : ''}</span></span>
  </div>`).join('') || '<p class="muted">Nothing captured here.</p>'}</div>
  ${rows.length > 12 ? `<p class="small muted">Showing the top 12. </p>` : ''}`;
}
function compareHtml(compare) {
  if (!compare) return '';
  if (!compare.sufficient) {
    return `<article class="card"><h3>${layerBadge('calculated')} Earliest against latest, ${esc(compare.asset)}</h3>
      <p>${esc(compare.note)}</p>
      <p class="small muted">${compare.snapshotCount} captures saved${compare.earliestAt ? `, earliest ${esc(fmtTime(compare.earliestAt))}, latest ${esc(fmtTime(compare.latestAt))}` : ''}. </p></article>`;
  }
  const changeRows = SNAPSHOT_VIEW_LABELS.map(([key, label]) => {
    const c = compare.changes.views[key];
    return `<div class="row"><span class="main"><strong>${label}</strong>
      <div class="meta">${c.presentEarliest ? `${esc(c.directionEarliest || '')} net ${c.netEarliest ?? 'no data'}` : 'absent'} → ${c.presentLatest ? `${esc(c.directionLatest || '')} net ${c.netLatest ?? 'no data'}` : 'absent'}${c.directionChanged ? ' · direction changed' : ''}</div></span>
      <span class="right"><span class="score">net change ${c.netChange === null ? 'no data' : signed(c.netChange)}</span></span></div>`;
  }).join('');
  const mp = compare.changes.marketPositioning;
  return `<article class="card"><h3>${layerBadge('calculated')} Earliest against latest, ${esc(compare.asset)}</h3>
    <p class="small muted">${esc(fmtTime(compare.earliest.capturedAt))} → ${esc(fmtTime(compare.latest.capturedAt))} · ${compare.bundlesWithAsset} of ${compare.snapshotCount} captures include ${esc(compare.asset)}.</p>
    <div class="rows">${changeRows}</div>
    <p class="small">Market positioning ${esc(mp.labelEarliest || 'no data')} ${mp.longPercentageEarliest ?? 'no data'}% long → ${esc(mp.labelLatest || 'no data')} ${mp.longPercentageLatest ?? 'no data'}% long${mp.longPercentageChange === null ? '' : `, change ${signed(mp.longPercentageChange)} points`}. Theses ${compare.changes.theses.countEarliest ?? 'no data'} → ${compare.changes.theses.countLatest ?? 'no data'}.</p>
    <p class="small muted">Change describes positioning, not a recommendation.</p></article>`;
}

async function viewReplay(params) {
  loading('Loading history');
  const listData = await api('/api/snapshots?limit=100');
  const bundles = listData.snapshots || [];
  const requested = params.get('snapshot') || '';
  const compareAsset = (params.get('asset') || 'BTC').toUpperCase();
  const selectedMeta = bundles.find((b) => b.id === requested || b.capturedAt === requested) || bundles[0] || null;
  let bundle = null;
  if (selectedMeta) {
    const detail = await api(`/api/snapshots/${encodeURIComponent(selectedMeta.id)}`).catch(() => null);
    bundle = detail?.snapshot || null;
  }
  const compareData = await api(`/api/snapshots/compare?asset=${encodeURIComponent(compareAsset)}`).catch(() => null);
  const status = listData.status || {};
  view().innerHTML = `
  <p class="kicker">History</p><h1>History, as captured.</h1>
  <p class="lede">See positioning exactly as it was captured. History builds automatically from live data.</p>
  ${layerLegend()}
  <article class="card"><h2>History status</h2>
    <p>${status.count || 0} captures saved${status.earliestAt ? ` · earliest ${esc(fmtTime(status.earliestAt))} · latest ${esc(fmtTime(status.latestAt))}` : ''}.</p>
    <p class="small muted">${status.storage?.durable ? 'History is saved durably.' : 'History saving is warming up.'}</p>
    <p class="small muted">New captures save every 15 minutes while live data is on.</p>
  </article>
  ${bundles.length ? `
  <form class="checkform" id="replayForm">
    <select id="replaySnapshot" aria-label="Capture">
      ${bundles.map((b) => `<option value="${esc(b.id)}" ${selectedMeta && b.id === selectedMeta.id ? 'selected' : ''}>${esc(fmtTime(b.capturedAt))} · ${b.demo ? 'demo' : 'live'}</option>`).join('')}
    </select>
    <input id="replayAsset" value="${esc(compareAsset)}" placeholder="Asset to compare" aria-label="Asset to compare">
    <button class="btn" type="submit">View and compare</button>
  </form>
  ${bundle ? `
  ${snapshotBanner(bundle, status)}
  ${SNAPSHOT_VIEW_LABELS.map(([key, label]) => `<section class="section"><div class="sectionhead"><div><h2>${label}</h2>
    <p class="small muted">${bundle.recordCounts?.[key] ?? 0} records in this capture</p></div></div>
    ${replayRows(bundle, key)}</section>`).join('')}
  <section class="section"><h2>Theses then</h2>
    ${bundle.theses ? `<div class="rows">${bundle.theses.slice(0, 10).map((t) => `<div class="row"><span class="main"><strong>${esc(t.title || 'Untitled thesis')}</strong>
      <div class="meta">${esc(t.side || '')} · importance ${t.importance ?? 'no data'} · ${t.backerCount ?? 'no data'} backers</div></span></div>`).join('') || '<p class="muted">No theses captured.</p>'}</div>
      ${bundle.theses.length > 10 ? `<p class="small muted">Showing 10 of ${bundle.theses.length} captured theses.</p>` : ''}`
      : '<p class="error">Theses were not captured this time.</p>'}
  </section>
  <section class="section"><h2>Assets then</h2>
    ${bundle.assetStats ? `<div class="rows">${bundle.assetStats.slice(0, 12).map((s) => {
      const a = (bundle.assets || []).find((x) => x.id === s.assetId);
      const mp = s.summary?.marketPositioning;
      return `<div class="row"><span class="main"><strong>${esc(a?.ticker || a?.symbol || 'Asset')}</strong>
        <div class="meta">${mp ? `${esc(mp.label || '')} · ${mp.longCount ?? 'no data'} long (${mp.longPercentage ?? 'no data'}%) · ${mp.shortCount ?? 'no data'} short (${mp.shortPercentage ?? 'no data'}%)` : 'No positioning summary.'}</div></span></div>`;
    }).join('') || '<p class="muted">No assets captured.</p>'}</div>`
      : '<p class="error">Assets were not captured this time.</p>'}
  </section>` : '<p class="error">That capture could not be loaded. The history summary above still stands.</p>'}
  <section class="section">${compareHtml(compareData?.compare)}</section>`
  : `<article class="card"><h2>No captures yet</h2>
    <p>History builds automatically from live data, every 15 minutes.</p>
    <p class="small muted">Until two captures contain an asset, the earliest against latest comparison cannot be shown. That honest state is shown rather than filled.</p></article>
  <section class="section">${compareHtml(compareData?.compare)}</section>`}`;
  $('#replayForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/replay?snapshot=${encodeURIComponent($('#replaySnapshot').value)}&asset=${encodeURIComponent($('#replayAsset').value.trim() || 'BTC')}`;
  });
}

async function viewAssets(params) {
  loading('Reading asset explorer');
  const q = params.get('q') || '';
  const data = await api(`/api/assets?q=${encodeURIComponent(q)}`);
  view().innerHTML = `
  <p class="kicker">Asset Explorer</p><h1>Every asset, three engines.</h1>
  <p class="lede">Positioning and verdict at a glance. Open any asset for traders, theses and the full second opinion.</p>
  <form class="checkform" id="assetForm"><input id="assetQ" aria-label="Search assets" placeholder="Search assets" value="${esc(q)}"><button class="btn" type="submit">Search</button></form>
  <div class="grid grid2">${data.assets.map((r) => `<article class="card">
    <div class="row" style="border:0;padding:0;background:none">
      <span class="main"><a href="#/asset/${esc(r.asset.ticker)}"><span class="ticker">${esc(r.asset.ticker)}</span></a>
      <div class="meta">${esc(r.asset.name)} · ${esc(r.asset.assetClass || '')}</div></span>
      <span class="right"><span class="pill ${verdictClass(r.verdict)}">${esc(r.verdict)}</span><span class="score">${r.score}</span></span></div>
    ${positioningBar(r.positioning)}
    <p class="small muted">Coverage ${r.coverage} of 6 signals · crowd ${esc(r.crowdDirection || 'unclear')}</p>
    <div class="actions"><a class="btn ghost small" href="#/asset/${esc(r.asset.ticker)}">Open asset</a>${watchBtn('asset', r.asset.ticker, `${r.asset.ticker} ${r.asset.name}`)}</div>
  </article>`).join('') || '<p class="muted">No assets matched.</p>'}</div>`;
  $('#assetForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/assets?q=${encodeURIComponent($('#assetQ').value)}`;
  });
}

async function viewAsset(ticker, params) {
  loading(`Building the ${ticker} second opinion`);
  const trader = params.get('trader') || '';
  const data = await api(`/api/asset?q=${encodeURIComponent(ticker)}&trader=${encodeURIComponent(trader)}`);
  // Conflict detector and graph read the same current records:
  // ranked theses for the asset and scoped source evidence. Either
  // read failing degrades to named insufficient states, never filler.
  const [thesisData, evidenceData, snapshotData, compareData] = await Promise.all([
    api(`/api/theses?asset=${encodeURIComponent(data.asset.ticker)}`).catch(() => null),
    api(`/api/evidence-explorer?asset=${encodeURIComponent(data.asset.ticker)}`).catch(() => null),
    api('/api/snapshots?limit=100').catch(() => null),
    api(`/api/snapshots/compare?asset=${encodeURIComponent(data.asset.ticker)}`).catch(() => null),
  ]);
  const snapStatus = snapshotData?.status || null;
  const snapCompare = compareData?.compare || null;
  const assetTheses = thesisData?.theses?.length
    ? thesisData.theses
    : [...(data.thesesFor || []), ...(data.thesesAgainst || [])]
      .map((t) => ({ ...t, assetTicker: data.asset.ticker }));
  view().innerHTML = `
  <p class="kicker">Asset Explorer · ${esc(data.asset.assetClass || '')}</p>
  <h1>${esc(data.asset.name)} <span class="accent">${esc(data.asset.ticker)}</span></h1>
  <section class="assetsec"><h2><span class="secno">01</span> Asset overview</h2>
    <p class="muted">One page, three engines. Trader intelligence, positioning, theses, evidence and reading stay in their labelled layers below.</p>
    ${checkForm(data.asset.ticker, trader)}</section>
  <div class="assetstrip">
    <article><h2><span class="secno">02</span> Trader intelligence</h2><p class="muted small">SignalProof layer inside the verdict. A weak or unproven source caps the score.</p></article>
    <article><h2><span class="secno">03</span> Market positioning</h2><p class="muted small">CrowdShift layer inside the verdict, from the six Position Intelligence views.</p></article>
    <article><h2><span class="secno">04</span> Trading theses</h2><p class="muted small">ThesisRadar arguments for and against follow the verdict.</p></article>
  </div>
  <div id="assetVerdict">${verdictPanel(data)}</div>
  ${conflictBlock(data, assetTheses)}
  ${graphBlock(data, assetTheses, evidenceData)}
  <section class="assetsec"><h2><span class="secno">07</span> Supporting evidence</h2>
    <p class="muted">${layerBadge('verified')} Source messages and trade events for this asset.</p>
    <div class="actions"><a class="btn ghost small" href="#/evidence?asset=${esc(data.asset.ticker)}">Evidence for ${esc(data.asset.ticker)}</a></div></section>
  <section class="assetsec"><h2><span class="secno">08</span> Historical developments</h2>
    <p class="muted">${layerBadge('verified')} History saves a timed copy of the six positioning views, theses and asset stats. It builds from the first live capture. No history is reconstructed or faked here.</p>
    ${snapStatus ? `<p>${snapStatus.count} captures saved${snapStatus.earliestAt ? ` · earliest ${esc(fmtTime(snapStatus.earliestAt))} · latest ${esc(fmtTime(snapStatus.latestAt))}` : ' · no captures yet'}.</p>
    <p class="small muted">${snapStatus.storage?.durable ? 'History is saved durably.' : 'History is still building.'}</p>`
      : '<p class="muted">Snapshot status unavailable in this read.</p>'}
    ${snapCompare ? compareHtml(snapCompare) : ''}
    <div class="actions"><a class="btn ghost small" href="#/replay?asset=${esc(data.asset.ticker)}">History</a><a class="btn ghost small" href="#/intelligence?q=${esc(data.asset.ticker)}">Full intelligence report</a></div></section>
  <section class="assetsec"><h2><span class="secno">09</span> TRIAD AI analysis</h2>
    <p class="muted">${layerBadge('interpretation')} Grounded reading with citations, never presented as fact.</p>
    <div class="actions"><a class="btn ai small" href="#/ai">Ask TRIAD AI about ${esc(data.asset.ticker)}</a></div></section>`;
  bindCheckForm();
  bindVerdictActions();
  bindGraph();
  $('#verdictSlot').innerHTML = '';
}

function reportHtml(report) {
  const kindLayer = { record: 'verified', calculated: 'calculated', interpretation: 'interpretation', method: 'method' };
  return `<article class="card report">
    <p class="tag">${esc(report.type)} report · ${report.mode === 'live' ? 'live data' : 'sample data'} · generated ${esc(report.generatedAt.slice(0, 19).replace('T', ' '))}</p>
    <h2 style="font-size:30px">${esc(report.title)}</h2>
    ${layerLegend()}
    ${report.verdict ? `<p>${layerBadge('calculated')} <span class="pill ${verdictClass(report.verdict.word)}">${esc(report.verdict.word)}</span> score ${report.verdict.score} · coverage ${report.verdict.coverage} of ${report.verdict.coverageTotal}</p>` : ''}
    ${report.sections.map((s) => `<section><p>${layerBadge(kindLayer[s.kind] || 'method')}</p><h3>${esc(s.heading)}</h3>${s.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</section>`).join('')}
    <section><p>${layerBadge('method')}</p><h3>How this was calculated</h3><p>${esc(report.methodology)}</p><p class="small muted">Full formula and limits in <a href="#/settings">Settings</a>.</p></section>
  </article>`;
}

async function viewIntelligence(params) {
  const q = params.get('q') || 'BTC';
  const trader = params.get('trader') || '';
  loading('Generating intelligence report');
  const data = await api(`/api/intelligence?q=${encodeURIComponent(q)}&trader=${encodeURIComponent(trader)}`);
  view().innerHTML = `
  <p class="kicker">TRIAD Intelligence</p><h1>One report, three engines.</h1>
  <p class="lede">Records, calculations and reading kept apart, so every claim traces to evidence.</p>
  ${convergence()}
  <form class="checkform" id="intelForm">
    <input id="intelQ" aria-label="Ticker" value="${esc(q)}" placeholder="Ticker">
    <input id="intelTrader" aria-label="Trader, optional" value="${esc(trader)}" placeholder="Trader, optional">
    <button class="btn" type="submit">Generate report</button></form>
  ${data.verdict ? verdictPanel(data.verdict) : ''}
  <section class="section">${reportHtml(data.report)}
    <div class="actions">
      <button class="btn small" type="button" onclick="window.print()">Print report</button>
      <button class="btn ghost small" type="button" id="copyReportLink">Copy report link</button>
    </div><p class="small muted" id="reportStatus"></p></section>`;
  bindVerdictActions();
  $('#intelForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#intelQ').value.trim();
    if (!q) { toast('Enter a ticker first, like BTC.'); $('#intelQ').focus(); return; }
    location.hash = `#/intelligence?q=${encodeURIComponent(q)}&trader=${encodeURIComponent($('#intelTrader').value.trim())}`;
  });
  $('#copyReportLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#reportStatus').textContent = 'Report link copied.'; }
    catch { $('#reportStatus').textContent = location.href; }
  });
}

function aiSuggestions(examples) {
  const asset = examples?.asset?.ticker || 'BTC';
  const list = [
    `Which tracked traders are positioned on ${asset}?`,
    'Which assets have the largest positioning disagreements?',
    'What arguments support the current theses?',
    'Which traders read proven?',
    'What is crowded right now?',
    `Should I follow the crowd on ${asset}?`,
  ];
  if (examples?.strongTrader && examples?.weakTrader) {
    list.splice(3, 0, `Compare ${examples.strongTrader.name} and ${examples.weakTrader.name}`);
  }
  return list;
}
async function viewAI() {
  loading('Opening TRIAD AI');
  const ov = await getOverview().catch(() => null);
  const suggestions = aiSuggestions(ov?.examples);
  view().innerHTML = `
  <p class="kicker">TRIAD AI · Grounded research</p><h1>Ask the records.</h1>
  <p class="lede">Answers come only from retrieved Centaur records, with the records cited. Thin evidence gets an honest refusal, never an invented statistic. No external model key is needed for this grounded layer.</p>
  <div class="chips">${suggestions.map((s) => `<button class="chip" type="button" data-aiq="${esc(s)}">${esc(s)}</button>`).join('')}</div>
  ${layerLegend()}
  <div class="chat" id="chatLog"><div class="msg ai"><p class="tag">${layerBadge('interpretation')} TRIAD AI</p><p>Ask about an asset, positioning disagreement, theses, crowded trades or trader records. Answers are interpretation grounded in cited verified records, never fact on their own.</p></div></div>
  <form class="checkform" id="aiForm"><input id="aiQ" aria-label="Ask TRIAD AI a question" placeholder="Ask about BTC, NVDA, theses or traders" autocomplete="off"><button class="btn ai" type="submit">Ask</button></form>`;
  const ask = async (question) => {
    const log = $('#chatLog');
    log.insertAdjacentHTML('beforeend', `<div class="msg user">${esc(question)}</div>`);
    const slot = document.createElement('div');
    slot.className = 'msg ai';
    slot.innerHTML = '<p class="muted">Retrieving records…</p>';
    log.appendChild(slot);
    slot.scrollIntoView({ behavior: 'smooth' });
    try {
      const data = await api('/api/ai', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      slot.innerHTML = `<p class="tag">${layerBadge('interpretation')} TRIAD AI · ${data.grounded ? 'grounded in records' : 'insufficient evidence'} · ${data.mode} data</p>
        <p>${esc(data.answer)}</p>
        <p class="small muted">${esc(data.layerNote || 'AI interpretation grounded in the cited verified records. Interpretation is not fact.')}</p>
        ${data.injectionDetected ? '<p class="small error">Instruction-like text in source material was isolated and ignored.</p>' : ''}
        ${data.claims?.length ? `<p class="small" style="margin-top:10px">${layerBadge('calculated')} Checked against the records below</p><ul class="small">${data.claims.map((c) => `<li><strong>${/verif|support/i.test(c.validationStatus||'') ? 'Supported' : 'Treat with care'}</strong> · ${esc(c.text)}</li>`).join('')}</ul>` : ''}
        ${data.records?.length ? `<p class="small" style="margin-top:10px">${layerBadge('verified')} Sources</p><div class="records">${data.records.map((r) => `<a href="${esc(r.href)}"><strong>${esc(r.label)}</strong><div class="small muted">${esc(r.detail)}</div></a>`).join('')}</div>` : ''}`;
    } catch (e) {
      slot.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  };
  $('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#aiQ').value.trim();
    if (!q) { toast('Ask a question first, or tap a suggestion.'); $('#aiQ').focus(); return; }
    $('#aiQ').value = ''; ask(q);
  });
  document.querySelectorAll('[data-aiq]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.aiq)));
}

function viewWatchlists() {
  view().innerHTML = `
  <p class="kicker">Watchlists</p><h1>Your research lists.</h1>
  <p class="lede">Saved on this device. No account needed, and nothing is locked behind a sign in.</p>
  <form class="checkform" id="newListForm"><input id="newListName" aria-label="New watchlist name" placeholder="New watchlist name"><button class="btn" type="submit">Create list</button></form>
  <div class="grid grid2">
  ${state.watchlists.map((w) => `<article class="card">
    <h2>${esc(w.name)}</h2>
    ${w.items.length ? `<div class="rows">${w.items.map((i) => `<div class="row"><span class="main"><strong>${esc(i.label)}</strong><div class="meta">${esc(i.kind)}</div></span>
      <span class="right">${i.kind === 'asset' ? `<a class="chip" href="#/asset/${esc(i.key)}">Open</a>` : i.kind === 'trader' ? `<a class="chip" href="#/trader/${esc(i.key)}">Open</a>` : `<a class="chip" href="#/thesis/${esc(i.key)}">Open</a>`}
      <button class="chip" type="button" data-remove="${esc(w.id)}" data-kind="${esc(i.kind)}" data-key="${esc(i.key)}">Remove</button></span></div>`).join('')}</div>`
      : '<p class="muted">Empty. Watch assets, traders or theses from any view.</p>'}
    <form class="checkform" data-rename="${esc(w.id)}"><input placeholder="Rename list" aria-label="Rename ${esc(w.name)}"><button class="btn ghost small" type="submit">Rename</button>
    ${state.watchlists.length > 1 ? `<button class="btn ghost small" type="button" data-delete="${esc(w.id)}">Delete list</button>` : ''}</form>
  </article>`).join('')}
  </div>`;
  $('#newListForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = $('#newListName').value.trim();
    if (!name) { toast('Name the new list first.'); $('#newListName').focus(); return; }
    state = createWatchlist(state, name);
    saveState(); render({ preserveScroll: true }); toast('Watchlist created.');
  });
  document.querySelectorAll('[data-rename]').forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = f.querySelector('input').value.trim();
    if (!name) { toast('Enter a new name first.'); f.querySelector('input').focus(); return; }
    state = renameWatchlist(state, f.dataset.rename, name);
    saveState(); render({ preserveScroll: true }); toast('Watchlist renamed.');
  }));
  document.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => {
    state = deleteWatchlist(state, b.dataset.delete);
    saveState(); render({ preserveScroll: true }); toast('Watchlist deleted.');
  }));
  document.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    state = removeItem(state, b.dataset.remove, b.dataset.kind, b.dataset.key);
    saveState(); render({ preserveScroll: true }); toast('Removed from watchlist.');
  }));
}

const RADAR_PREFS = {
  crowded: ['Crowded positioning', 'A watched asset enters the Crowd Fade view.'],
  disagreement: ['Smart against crowd', 'Smart money stands opposite the crowd on a watched asset.'],
  verdict: ['Fade verdicts', 'A watched crowded asset verdict reads FADE.'],
  thesis: ['Thesis developments', 'A ranked thesis appears on a watched asset.'],
};
async function viewAlerts() {
  loading('Reading Intelligence Radar');
  const [ov, hooks, health] = await Promise.all([
    getOverview().catch(() => null),
    api('/api/webhook-status').catch(() => null),
    api('/api/health').catch(() => null),
  ]);
  if (ov) { state = deriveAlerts(state, ov); saveState(); }
  const prefs = state.alertPrefs;
  const unread = state.alerts.filter((a) => !a.read).length;
  const watchedAssets = state.watchlists.flatMap((w) => w.items.filter((i) => i.kind === 'asset'));
  const historyRow = (a) => `<a class="row" href="${esc(a.href)}">
      <span class="main"><strong>${esc(a.title)}</strong><div class="meta">${esc(a.detail)} · derived ${esc(a.at.slice(0, 16).replace('T', ' '))}</div></span>
      <span class="right"><span class="pill noedge">${esc(a.kind)}</span><span class="pill ${a.read ? 'noedge' : 'fade'}">${a.read ? 'read' : 'new'}</span></span></a>`;
  view().innerHTML = `
  <p class="kicker">Intelligence Radar · Alerts</p><h1>Signals worth a look.</h1>
  <p class="lede">Alerts are worked out from your watchlists whenever records refresh. They update when you check, not in real time, and there is no email or push delivery.</p>
  ${layerLegend()}
  <div class="grid grid3">
    <article class="card productcard"><h3>${layerBadge('calculated')} Delivery model</h3>
      <p class="dnavalue">Polling on refresh</p>
      <p class="small muted">Alerts check your watchlist when you open or refresh this page.</p>
      <div class="actions"><button class="btn small" type="button" id="radarCheck">Check now</button></div>
      <p class="small muted" id="radarStatus">${ov ? `Updated ${relTime(ov.generatedAt)} · ${mode === 'live' ? 'live data' : 'sample data'}.` : 'Snapshot read failed. History below is the last derived state on this device.'}</p></article>
    <article class="card productcard"><h3>${layerBadge('verified')} Live updates</h3>
      <p class="dnavalue">${hooks?.configured ? 'Connected' : 'Checked on refresh'}</p>
      <p class="small muted">${hooks?.configured
        ? 'New Centaur updates can arrive between checks. This history still refreshes when you open or check this page.'
        : 'No live update feed is connected, so alerts are worked out fresh each time you check. Nothing is promised in real time.'}</p>
      <p class="small">Recent live updates: ${hooks?.recentDeliveries?.length ? `${hooks.recentDeliveries.length} received` : 'none received yet.'}</p></article>
    <article class="card productcard"><h3>Radar coverage</h3>
      <p class="dnavalue">${watchedAssets.length} watched assets</p>
      <p class="small muted">${unread} unread of ${state.alerts.length} alerts in history on this device. Saved on this device.</p>
      <div class="actions"><a class="btn ghost small" href="#/watchlists">Manage watchlists</a></div></article>
  </div>
  <section class="card section"><h2>Preferences</h2>
    <p class="small muted">Preferences gate which derived alerts enter history. Turning one off never deletes existing history.</p>
    <div class="grid grid2">${Object.entries(RADAR_PREFS).map(([k, [label, sub]]) => `
      <div class="prefrow"><span><strong>${label}</strong><div class="meta small muted">${sub}</div></span>
      <button class="chip" type="button" data-pref="${k}" aria-pressed="${prefs[k] ? 'true' : 'false'}">${prefs[k] ? 'On' : 'Off'}</button></div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost small" id="markRead">Mark all read</button>
    <button class="btn ghost small" id="clearRead">Clear read history</button></div></section>
  <section class="section"><div class="sectionhead"><div><h2>Alert history</h2>
    <p>Newest first, stored on this device. </p></div></div>
  <div class="rows">
  ${state.alerts.length ? state.alerts.map(historyRow).join('')
    : '<p class="empty">No alerts yet. Watch an asset, then check now. Crowded, disagreement, fade and thesis alerts come from the latest check. An empty radar means no watched asset tripped a preference on the last check, or nothing is watched yet.</p>'}
  </div></section>`;
  document.querySelectorAll('[data-pref]').forEach((b) => b.addEventListener('click', () => {
    state.alertPrefs[b.dataset.pref] = !state.alertPrefs[b.dataset.pref];
    saveState(); render({ preserveScroll: true });
  }));
  $('#markRead').addEventListener('click', () => { state = markAlertsRead(state); saveState(); render({ preserveScroll: true }); toast('All alerts marked read.'); });
  $('#clearRead').addEventListener('click', () => {
    state = { ...state, alerts: state.alerts.filter((a) => !a.read) };
    saveState(); render({ preserveScroll: true }); toast('Read alerts cleared.');
  });
  $('#radarCheck').addEventListener('click', async () => {
    const btn = $('#radarCheck');
    btn.disabled = true; btn.textContent = 'Checking';
    overviewCache = null;
    const fresh = await getOverview(true).catch(() => null);
    if (fresh) { state = deriveAlerts(state, fresh); saveState(); }
    toast(fresh ? 'Radar checked against fresh records.' : 'Radar check failed. History unchanged.');
    render({ preserveScroll: true });
  });
}

async function viewReports(params) {
  const type = params.get('type') || 'combined';
  const q = params.get('q') || 'BTC';
  const trader = params.get('trader') || '';
  loading('Generating report');
  const data = await api(`/api/report?type=${encodeURIComponent(type)}&q=${encodeURIComponent(q)}&trader=${encodeURIComponent(trader)}`);
  view().innerHTML = `
  <p class="kicker">Reports</p><h1>Evidence you can share.</h1>
  <p class="lede">Trader, asset, positioning, thesis and combined reports with methodology and limits on the page.</p>
  <form class="checkform" id="reportForm">
    <select id="reportType" aria-label="Report type">
      ${[['combined', 'Combined TRIAD'], ['asset', 'Asset intelligence'], ['positioning', 'Positioning'], ['thesis', 'Thesis research'], ['trader', 'Trader performance']].map(([v, l]) => `<option value="${v}" ${type === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select>
    <input id="reportQ" aria-label="Ticker" value="${esc(q)}" placeholder="Ticker">
    <input id="reportTrader" aria-label="Trader, for trader reports" value="${esc(trader)}" placeholder="Trader, for trader reports">
    <button class="btn" type="submit">Generate</button></form>
  ${reportHtml(data.report)}
  <div class="actions">
    <button class="btn small" type="button" onclick="window.print()">Print or save PDF</button>
    <button class="btn ghost small" type="button" id="copyReportLink">Copy report link</button>
  </div><p class="small muted" id="reportStatus"></p>`;
  $('#reportForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const type = $('#reportType').value;
    const q = $('#reportQ').value.trim();
    const trader = $('#reportTrader').value.trim();
    if (type === 'trader' && !trader) { toast('Enter a trader for a trader report.'); $('#reportTrader').focus(); return; }
    if (type !== 'trader' && !q) { toast('Enter a ticker first, like BTC.'); $('#reportQ').focus(); return; }
    location.hash = `#/reports?type=${type}&q=${encodeURIComponent(q || 'BTC')}&trader=${encodeURIComponent(trader)}`;
  });
  $('#copyReportLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#reportStatus').textContent = 'Report link copied.'; }
    catch { $('#reportStatus').textContent = location.href; }
  });
}

async function viewSettings() {
  loading('Opening settings');
  const health = await api('/api/health').catch(() => null);
  const hooks = await api('/api/webhook-status').catch(() => null);
  const snap = health?.snapshots || null;
  const snapScheduler = health?.snapshotScheduler || null;
  view().innerHTML = `
  <p class="kicker">Settings</p><h1>How TRIAD works.</h1>
  <p class="lede">Plain language first. The technical detail lives in the project docs.</p>
  <div class="grid grid2">
    <article class="card"><h2>Data</h2>
      <p>${mode === 'live' ? 'Live data is on. Records update automatically.' : 'Sample data is on show. It is clearly labelled and never presented as live.'}</p>
      <p class="muted">Access keys stay on the server and never reach your browser. One extra positioning read is still pending release, so nothing critical is built on it.</p>
      <div class="field"><label for="pollSeconds">Alert refresh guidance, seconds</label>
      <input id="pollSeconds" type="number" min="30" step="30" value="${state.settings.pollSeconds}"></div>
      <button class="btn small" id="saveSettings">Save settings</button>
      <p class="small muted" id="settingsStatus"></p></article>
    <article class="card"><h2>Three layers, kept apart</h2>
      <p>${layerBadge('verified')} Records as published: positions, trader history, theses and original posts.</p>
      <p>${layerBadge('calculated')} Scores TRIAD works out from those records, using the formula below.</p>
      <p>${layerBadge('interpretation')} AI reading grounded in the records, always labelled, never presented as fact. Thin evidence gets a refusal.</p></article>
    <article class="card"><h2>The verdict</h2>
      <p>Smart money, crowding, specialists, leaders, timing and thesis balance combine into one score. Strong positive reads FOLLOW, strong negative reads FADE, everything between is NO EDGE.</p>
      <p>A weak or unproven source is capped, so it can never carry a follow on its own. Missing signals score zero and say so. Fewer than two signals always reads NO EDGE.</p></article>
    <article class="card"><h2>History</h2>
      <p>${snap ? `${snap.count} captures saved${snap.earliestAt ? `, from ${esc(fmtTime(snap.earliestAt))} to ${esc(fmtTime(snap.latestAt))}` : ''}.` : 'History is still building.'}</p>
      <p class="muted">Captures save every 15 minutes while live data is on, so positioning change becomes real over time. Nothing is backdated or invented.</p>
      <div class="actions"><a class="btn ghost small" href="#/replay">Open History</a></div></article>
    <article class="card"><h2>Limits</h2>
      <p>TRIAD measures public calls from tracked traders, not full brokerage records. Positioning shows where traders stand; it does not guarantee returns. Alerts update when you open or refresh. Watchlists save on this device.</p>
      <p class="muted">Positioning research, not financial advice.</p>
      <p><a href="https://docs.centaur.io">Centaur docs</a></p></article>
    <article class="card"><h2>Freshness</h2>
      <p>Times read as plain language: just now, minutes ago, hours ago. If a record has no trustworthy time, TRIAD says so instead of guessing.</p>
      <p class="muted">When upstream data fails, TRIAD retries briefly, then shows an honest error rather than dressing up stale numbers as live.</p></article>
  </div>`;
  $('#saveSettings').addEventListener('click', () => {
    state.settings.pollSeconds = Math.max(30, Number($('#pollSeconds').value) || 120);
    $('#pollSeconds').value = state.settings.pollSeconds;
    saveState();
    $('#settingsStatus').textContent = 'Settings saved on this device.';
  });
}

// Watch buttons anywhere
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-watch]');
  if (!b) return;
  const listId = state.watchlists[0].id;
  if (isWatched(state, b.dataset.watch, b.dataset.key)) {
    state.watchlists.forEach((w) => { state = removeItem(state, w.id, b.dataset.watch, b.dataset.key); });
    b.textContent = 'Watch';
  } else {
    state = addItem(state, listId, { kind: b.dataset.watch, key: b.dataset.key, label: b.dataset.label });
    b.textContent = 'Watching';
    toast(`Watching ${b.dataset.label}.`);
  }
  saveState();
});

// Router. Renders are queued: a slow earlier view can never overwrite
// a newer one, and the final screen always matches the address bar.
// Navigating shows a loading state straight away while the queued
// render catches up.
const ROUTE_TITLES = {
  overview: 'Dashboard', discover: 'Discover Traders', signalproof: 'SignalProof',
  trader: 'Trader receipts', compare: 'Compare traders', crowdshift: 'CrowdShift',
  thesisradar: 'ThesisRadar', thesis: 'Thesis', evidence: 'Evidence Explorer',
  replay: 'History', assets: 'Asset Explorer', asset: 'Asset',
  intelligence: 'TRIAD Intelligence', ai: 'TRIAD AI', watchlists: 'Watchlists',
  alerts: 'Intelligence Radar', reports: 'Reports', settings: 'How TRIAD works',
};
let renderBusy = false;
let renderPending = null;
let lastRenderedHash = null;
async function render(options = {}) {
  if (options.preserveScroll && options.scrollY === undefined) options = { ...options, scrollY: window.scrollY };
  if (renderBusy) {
    renderPending = options;
    loading('Loading');
    return;
  }
  renderBusy = true;
  try {
    await doRender(options);
  } finally {
    renderBusy = false;
    if (renderPending) {
      const pending = renderPending;
      renderPending = null;
      render(pending);
    }
  }
}
async function doRender(options = {}) {
  const raw = location.hash.replace(/^#\/?/, '') || 'overview';
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart || '');
  const segments = pathPart.split('/').filter(Boolean);
  const route = segments[0] || 'overview';
  document.title = `${ROUTE_TITLES[route] || 'Page not found'} · TRIAD`;
  document.querySelectorAll('[data-route]').forEach((a) => {
    const active = a.dataset.route === route || (route === 'trader' && a.dataset.route === 'signalproof') || (route === 'asset' && a.dataset.route === 'assets') || (route === 'compare' && a.dataset.route === 'signalproof') || (route === 'thesis' && a.dataset.route === 'thesisradar');
    a.classList.toggle('active', active);
    // One current marker only: the sidebar copy. The mobile bar
    // mirrors it visually without duplicating it for screen readers.
    if (active && a.closest('#sideNav')) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  const workspace = $('#workspaceSelect');
  if (workspace && document.activeElement !== workspace) {
    workspace.value = route === 'watchlists' ? 'watchlist' : route === 'evidence' ? 'evidence' : 'research';
  }
  try {
    if (route === 'overview') await viewOverview(params);
    else if (route === 'discover') await viewDiscover(params);
    else if (route === 'signalproof') await viewSignalProof(params);
    else if (route === 'trader') await viewTrader(decodeURIComponent(segments[1] || ''));
    else if (route === 'compare') await viewCompare(params);
    else if (route === 'crowdshift') await viewCrowdShift();
    else if (route === 'thesisradar') await viewThesisRadar(params);
    else if (route === 'thesis') await viewThesis(decodeURIComponent(segments[1] || ''));
    else if (route === 'evidence') await viewEvidence(params);
    else if (route === 'replay') await viewReplay(params);
    else if (route === 'assets') await viewAssets(params);
    else if (route === 'asset') await viewAsset(decodeURIComponent(segments[1] || 'BTC'), params);
    else if (route === 'intelligence') await viewIntelligence(params);
    else if (route === 'ai') await viewAI();
    else if (route === 'watchlists') viewWatchlists();
    else if (route === 'alerts') await viewAlerts();
    else if (route === 'reports') await viewReports(params);
    else if (route === 'settings') await viewSettings();
    else {
      view().innerHTML = `<section class="card"><p class="kicker">Page not found</p>
        <h1 style="font-size:32px">That page does not exist.</h1>
        <p class="muted">The link may be old or mistyped. Everything else is still here.</p>
        <div class="actions"><a class="btn small" href="#/overview">Back to dashboard</a>
        <a class="btn ghost small" href="#/discover">Discover traders</a>
        <a class="btn ghost small" href="#/assets">Asset Explorer</a></div></section>`;
    }
  } catch (err) {
    fail(err);
  }
  document.querySelectorAll('table').forEach((table) => {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach((tr) =>
      [...tr.children].forEach((td, i) => { if (heads[i]) td.dataset.label = heads[i]; }));
  });
  const hashNow = location.hash;
  if (options.preserveScroll && options.scrollY) window.scrollTo({ top: options.scrollY });
  else if (!options.preserveScroll && hashNow !== lastRenderedHash) window.scrollTo({ top: 0 });
  lastRenderedHash = hashNow;
}
window.addEventListener('hashchange', () => render());

// Legacy deep links like /?q=BTC&trader=<handle>
const legacy = new URLSearchParams(location.search);
if (legacy.get('q') && !location.hash) {
  location.hash = `#/overview?q=${encodeURIComponent(legacy.get('q'))}&trader=${encodeURIComponent(legacy.get('trader') || '')}`;
}
saveState();
api('/api/health').then((h) => setMode(h.mode)).catch(() => {
  const pill = $('#modePill');
  pill.textContent = 'Records unavailable';
  pill.className = 'modepill';
});
render();

// Installable shell. Registration failure never blocks the app.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
