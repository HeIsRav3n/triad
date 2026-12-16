import { emptyState, createWatchlist, renameWatchlist, deleteWatchlist, addItem, removeItem, isWatched, deriveAlerts, markAlertsRead } from './store.js';
import { identityAttribution, traderDna, crowdShiftCategories, evidenceConflicts, buildIntelligenceGraph, thesisDevelopment } from './product.js';

const $ = (s) => document.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (v) => (v === null || v === undefined ? 'no data' : `${Number(v).toFixed(1)}%`);
const signed = (v) => (v === null || v === undefined ? 'no data' : v > 0 ? `+${v}` : `${v}`);
const numFmt = (v) => (v === null || v === undefined ? 'no data' : Number(v).toLocaleString('en-US'));
const confPct = (v) => (v === null || v === undefined || Number.isNaN(Number(v)) ? 'no data' : `${Math.round(Number(v) * 100)}%`);
let mode = 'sample';
let overviewCache = null;
let currentVerdict = null;

let state;
try { state = { ...emptyState(), ...JSON.parse(localStorage.getItem('triadState') || '{}') }; }
catch { state = emptyState(); }
function saveState() {
  localStorage.setItem('triadState', JSON.stringify(state));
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
    ['discover', 'Discover Traders', ''], ['signalproof', 'SignalProof', 'Engine 1'],
    ['crowdshift', 'CrowdShift', 'Engine 2'], ['thesisradar', 'ThesisRadar', 'Engine 3'],
    ['assets', 'Asset Explorer', ''],
  ]],
  ['Research', [
    ['intelligence', 'TRIAD Intelligence', ''], ['ai', 'TRIAD AI', ''],
    ['evidence', 'Evidence Explorer', ''], ['replay', 'Market Replay', ''],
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
$('#collapseBtn').addEventListener('click', () => {
  const collapsed = document.body.classList.toggle('collapsed');
  $('#collapseBtn').setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
});
const setNav = (open) => { document.body.classList.toggle('navopen', open); $('#scrim').hidden = !open; };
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
    ? 'Live Centaur data. Records retrieved server side.'
    : 'Sample data on show. Live records need a server side Centaur key.';
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.avatarwrap')) { $('#avatarMenu').hidden = true; $('#avatarBtn').setAttribute('aria-expanded', 'false'); }
});

async function api(path, options) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new Error(body?.error?.message || 'Request failed. Try again.');
  if (body.data?.mode) setMode(body.data.mode);
  return body.data;
}
function setMode(m) {
  mode = m;
  const pill = $('#modePill');
  pill.textContent = m === 'live' ? 'Live Centaur data' : 'Sample data';
  pill.className = `modepill ${m}`;
  $('#sampleBanner').hidden = m === 'live';
  $('#syncTime').textContent = `Synced ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}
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
  btn.disabled = true; btn.textContent = 'Refreshing';
  overviewCache = null;
  const ok = await getOverview(true).then(() => true).catch(() => false);
  btn.disabled = false; btn.textContent = 'Refresh';
  toast(ok ? 'Records refreshed.' : 'Refresh failed. Showing the last read.');
  render();
});

// Global search
let searchTimer;
$('#globalSearch').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const box = $('#searchResults');
  if (q.length < 2) { box.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
      const parts = [];
      if (data.assets.length) parts.push(`<h4>Assets</h4>` + data.assets.map((r) =>
        `<a href="#/asset/${esc(r.asset.ticker)}"><strong>${esc(r.asset.ticker)}</strong> ${esc(r.asset.name)} <span class="muted">${esc(r.verdict)} quick ${r.score}</span></a>`).join(''));
      if (data.traders.length) parts.push(`<h4>Traders</h4>` + data.traders.map((r) =>
        `<a href="#/trader/${esc(r.trader.slug || r.trader.name)}"><strong>${esc(r.trader.name)}</strong> <span class="muted">${esc(r.label)}, skill ${r.skillScore}</span></a>`).join(''));
      if (data.theses.length) parts.push(`<h4>Theses</h4>` + data.theses.map((t) =>
        `<a href="#/thesis/${esc(t.id)}"><strong>${esc(t.assetTicker || '')}</strong> ${esc(t.title)}</a>`).join(''));
      box.innerHTML = parts.join('') || '<p class="muted" style="padding:10px">No matches in tracked records.</p>';
      box.hidden = false;
    } catch { box.hidden = true; }
  }, 250);
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.globalsearch')) $('#searchResults').hidden = true;
  if (e.target.closest('#searchResults a')) $('#searchResults').hidden = true;
});

// Command palette: keyboard first, opens instantly with no animation.
const palette = $('#palette');
let paletteSel = 0;
function paletteItems(q) {
  const views = NAV.map(([route, label]) => ({ href: `#/${route}`, label, kind: 'View' }));
  const needle = q.trim().toLowerCase();
  return needle ? views.filter((v) => v.label.toLowerCase().includes(needle)) : views;
}
async function renderPalette(q) {
  const box = $('#paletteResults');
  let items = paletteItems(q);
  box.innerHTML = items.map((v, i) => `<a href="${v.href}" class="${i === paletteSel ? 'sel' : ''}"><span>${esc(v.label)}</span><span class="kind">${v.kind}</span></a>`).join('');
  if (q.trim().length >= 2) {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q.trim())}`);
      const extra = [
        ...data.assets.map((r) => ({ href: `#/asset/${r.asset.ticker}`, label: `${r.asset.ticker} ${r.asset.name}`, kind: 'Asset' })),
        ...data.traders.map((r) => ({ href: `#/trader/${r.trader.slug || r.trader.name}`, label: r.trader.name, kind: 'Trader' })),
        ...data.theses.map((t) => ({ href: `#/thesis/${t.id}`, label: t.title, kind: 'Thesis' })),
      ];
      items = [...items, ...extra];
      box.innerHTML = items.map((v, i) => `<a href="${esc(v.href)}" class="${i === paletteSel ? 'sel' : ''}"><span>${esc(v.label)}</span><span class="kind">${v.kind}</span></a>`).join('')
        || '<p class="muted" style="padding:12px">No matches in tracked records.</p>';
    } catch { /* view results stay */ }
  }
  box.dataset.count = items.length;
}
function openPalette() {
  palette.hidden = false;
  paletteSel = 0;
  $('#paletteInput').value = '';
  renderPalette('');
  $('#paletteInput').focus();
}
function closePalette() { palette.hidden = true; }
$('#paletteBtn').addEventListener('click', openPalette);
palette.addEventListener('click', (e) => { if (e.target === palette || e.target.closest('a')) closePalette(); });
$('#paletteInput').addEventListener('input', (e) => { paletteSel = 0; renderPalette(e.target.value); });
document.addEventListener('keydown', (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); palette.hidden ? openPalette() : closePalette(); }
  if (e.key === 'Escape') { closePalette(); setNav(false); }
  if (!palette.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
    const links = [...$('#paletteResults').querySelectorAll('a')];
    if (!links.length) return;
    e.preventDefault();
    if (e.key === 'Enter') { location.hash = links[Math.min(paletteSel, links.length - 1)].getAttribute('href'); closePalette(); return; }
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
  </svg></section>`;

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
    <span class="right"><span class="pill ${verdictClass(r.verdict)}">${esc(r.verdict)}</span><span class="score">quick ${r.score}</span></span></a>`;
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
  if (!p) return '<p class="muted">No positioning summary in the retrieved records.</p>';
  return `<div class="bar" role="img" aria-label="${p.longPercentage} percent long"><span class="long" style="width:${p.longPercentage}%"></span><span class="short" style="width:${p.shortPercentage}%"></span></div>
  <p class="small"><span class="pos">${p.longCount} long (${pct(p.longPercentage)})</span> · <span class="neg">${p.shortCount} short (${pct(p.shortPercentage)})</span></p>`;
}
// Three distinct layers, labelled everywhere they appear. Verified
// source data is Centaur records. Calculated metrics are TRIAD formula
// outputs. AI interpretation is grounded reading, never fact.
const LAYER_LABELS = { verified: 'Verified source data', calculated: 'Calculated metric', interpretation: 'AI interpretation', method: 'Method' };
const layerBadge = (kind) => `<span class="layerbadge ${kind}">${LAYER_LABELS[kind] || kind}</span>`;
const layerLegend = () => `<p class="layerlegend">${layerBadge('verified')} Centaur records as retrieved. ${layerBadge('calculated')} TRIAD formula output, method in <a href="#/settings">Settings</a>. ${layerBadge('interpretation')} grounded reading, cited, not fact.</p>`;
const sourceLine = (generatedAt) => `<p class="small muted">${mode === 'live' ? 'Source: Centaur v2 records retrieved server side' : 'Source: sample fixtures in documented Centaur shapes, not live records'}${generatedAt ? ` · retrieved ${esc(String(generatedAt).slice(0, 16).replace('T', ' '))} UTC` : ''}.</p>`;
const COMP_LABELS = { smartMoney: 'Smart money', crowding: 'Crowding cost', specialists: 'Specialists', leaders: 'Leaders confluence', momentum: 'Momentum and timing', theses: 'Thesis balance' };

// ---- Product features (src/product.js, served at /product.js) ----
// Every block below is a calculated metric over verified records,
// badged as such, with insufficient states named instead of filled.
const insufficientList = (items) => (items?.length
  ? `<div class="insufficient"><p class="small"><strong>Insufficient data, named not hidden:</strong></p><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`
  : '');
const methodDetails = (text) => `<details class="method"><summary>Methodology</summary><p class="small muted">${esc(text)}</p></details>`;

function identityBlock(layer) {
  const idn = identityAttribution(layer.identity || layer.trader || {});
  const row = (label, value) => `<div class="idrow"><span>${label}</span><strong>${esc(value ?? 'not in record')}</strong></div>`;
  return `<article class="card productcard">
    <h3>${layerBadge('verified')} Trader identity attribution</h3>
    <p class="small muted">Attribution is only what the Centaur record carries. A handle or audience never proves ownership, and accounts on other platforms are never assumed to be this trader.</p>
    ${row('Centaur ID', idn.centaurId)}
    ${row('Name', idn.name)}
    ${row('Source platform', idn.sourcePlatform)}
    ${row('Handle', idn.handle ? `@${idn.handle}` : null)}
    ${row('Source identity ID', idn.sourceIdentityId)}
    ${row('Audience', idn.audienceCount === null ? null : numFmt(idn.audienceCount))}
    <p class="small"><strong>Verified ownership:</strong> ${esc(idn.verifiedOwnershipLabel)}</p>
    <p class="small"><strong>Linked accounts:</strong> ${esc(idn.linkedAccountsLabel)}${idn.linkedAccounts?.length ? ` ${idn.linkedAccounts.map((a) => esc([a.platform, a.handle ? `@${a.handle}` : a.name].filter(Boolean).join(' '))).join(', ')}` : ''}</p>
    ${idn.profileUrl ? `<p class="small"><a href="${esc(idn.profileUrl)}" target="_blank" rel="noreferrer">Source profile as recorded</a></p>` : '<p class="small muted">No source profile link in the retrieved record.</p>'}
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
    return `<p class="small">${layerBadge('calculated')} <strong>Trader DNA:</strong> ${chips.length ? esc(chips.join(' · ')) : 'insufficient retrieved records'} <a href="#/trader/${esc(layer.trader.slug || layer.trader.name)}">Full DNA</a></p>`;
  }
  const metric = (title, body, basis) => `<article class="card dnacard"><h4>${title}</h4>${body}${basis ? `<p class="small muted">${esc(basis)}</p>` : ''}</article>`;
  const noData = '<p class="muted">Insufficient data in retrieved records.</p>';
  return `<section class="section productsec">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} Trader DNA</h2>
    <p>How this trader actually trades, calculated from tracked public calls. Basis: ${dna.basis.retrievedPositions} retrieved positions, ${dna.basis.scoredSampleSize ?? 'no data'} scored calls behind the skill label. ${esc(dna.basis.note)}</p></div></div>
    <div class="grid grid3">
      ${metric('Preferred assets', dna.preferredAssets.length
        ? `<ul class="dnalist">${dna.preferredAssets.map((f) => `<li><a href="#/asset/${esc(f.ticker)}"><strong>${esc(f.ticker)}</strong></a> ${f.sharePercentage === null || f.sharePercentage === undefined ? '' : `${f.sharePercentage}%`}${f.positionsCount ? ` · ${f.positionsCount} positions` : ''}</li>`).join('')}</ul>`
        : noData, dna.preferredBasis)}
      ${metric('Trading frequency', dna.frequency
        ? `<p class="dnavalue">${dna.frequency.per30Days} <span class="small muted">retrieved positions per 30 days</span></p><p class="small">${dna.frequency.retrievedPositions} positions over a ${dna.frequency.spanDays} day observed span, ${esc(dna.frequency.firstOpenAt.slice(0, 10))} to ${esc(dna.frequency.lastOpenAt.slice(0, 10))}.</p>`
        : noData, 'Open timestamps on retrieved positions only. The read is capped upstream, so this is a floor, not a full activity count.')}
      ${metric('Direction tendency', dna.direction
        ? `<p class="dnavalue">${esc(dna.direction.label)}</p><p class="small">${dna.direction.longPercentage}% long, ${dna.direction.shortPercentage}% short${dna.direction.longCount !== null ? ` (${dna.direction.longCount} long, ${dna.direction.shortCount} short)` : ''}.</p>`
        : noData, dna.direction?.basis)}
      ${metric('Exposure concentration', dna.concentration
        ? `<p class="dnavalue">${esc(dna.concentration.label)}</p><p class="small">Top asset ${dna.concentration.topSharePercentage}% of position count across ${dna.concentration.assetCount} asset buckets. Herfindahl index ${dna.concentration.hhi}.</p><p class="small muted">${esc(dna.concentration.note)}</p>`
        : noData, dna.concentration?.basis)}
      ${metric('Consistency', dna.consistency
        ? `<p class="dnavalue">${esc(dna.consistency.label)}</p><p class="small">Win rate spread ${dna.consistency.winRateRangePoints} points across ${dna.consistency.windowsUsed} scored windows. Median signs ${dna.consistency.medianSignsAgree === null ? 'not comparable' : dna.consistency.medianSignsAgree ? 'agree' : 'disagree'}.</p>`
        : noData, 'Win rates and median returns across the 1D, 7D and 30D windows.')}
      ${metric('Holding duration', dna.duration
        ? `<p class="dnavalue">${dna.duration.medianDays} days</p><p class="small">Median across ${dna.duration.closedPositions} closed retrieved positions.</p>`
        : noData, dna.duration?.basis || 'Needs close timestamps, which retrieved positions may not carry.')}
    </div>
    ${insufficientList(dna.insufficient)}
    ${methodDetails(dna.methodology)}
  </section>`;
}

const CROWD_CATEGORY_LABELS = {
  strongBullish: ['Strong bullish positioning', 'Long net at or above the stated threshold in Crowd Fade, Trending or Leaders Book.'],
  strongBearish: ['Strong bearish positioning', 'Short net at or above the stated threshold in Crowd Fade, Trending or Leaders Book.'],
  disagreements: ['Disagreements', 'Smart money stands opposite the crowd, or the gap is wide.'],
  crowded: ['Crowded', 'Membership of the Crowd Fade view: one sided positioning.'],
  potentialFades: ['Potential fades', 'Crowded rows flagged by the stated calculation. A research flag, not a recommendation to fade.'],
  significantChanges: ['Significant changes', 'Seven day net change or early movement at or above the stated threshold.'],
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
        ${e.verdict ? `<span class="right"><span class="pill ${verdictClass(e.verdict)}">${esc(e.verdict)}</span><span class="score">quick ${e.score}</span></span>` : ''}</a>`).join('')}</div>`
        : '<p class="empty">No assets meet this category in the retrieved records.</p>'}
    </article>`;
  };
  return `<section class="section productsec">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} CrowdShift categories</h2>
    <p>Calculated groupings over the six verified Position Intelligence views below. Every entry names the records and thresholds behind it. Categories describe positioning for research. They are not recommendations.</p></div></div>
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
    <h2><span class="secno">05</span> Evidence Conflict Detector</h2>
    <p class="muted">${layerBadge('calculated')} Where the records argue with each other on ${esc(data.asset.ticker)}: positioning against narrative, smart money against crowd, specialists against crowd, theses against theses. Conflicts are research flags with the records shown, not trade calls.</p>
    ${result.narrativeShare ? `<p class="small">${layerBadge('calculated')} Thesis narrative by importance: ${result.narrativeShare.long}% bullish, ${result.narrativeShare.short}% bearish. Crowd direction ${esc(result.crowdDirection || 'unclear')}${result.oneSided ? ', one sided by the stated threshold' : ''}.</p>` : ''}
    ${result.conflicts.length ? `<div class="grid grid2">${result.conflicts.map((c) => `<article class="card conflictcard">
      <p class="tag"><span class="pill ${severityClass(c.severity)}">${esc(c.severity)} conflict</span></p>
      <h3>${esc(c.title)}</h3>
      <p class="small">${layerBadge('verified')} Records behind this flag:</p>
      <ul class="recordlist">${c.records.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </article>`).join('')}</div>`
      : '<p class="empty">No conflict detected in the retrieved records. Checks that could not run are named below, so silence is never dressed up as agreement.</p>'}
    ${result.checksRun.length ? `<p class="small muted">Checks run: ${esc(result.checksRun.join(' · '))}.</p>` : ''}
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
    .map(([k, v]) => `${v} ${k} left out by the readability cap`).join(' · ');
  return `<section class="assetsec productsec">
    <h2><span class="secno">06</span> Intelligence Graph</h2>
    <p class="muted">${layerBadge('verified')} Traders, theses and evidence around ${esc(data.asset.ticker)}, connected only where a record evidences the relationship. Select a node for detail. The full relationship list follows for keyboard and screen reader use.</p>
    <p class="small graphlegend">${Object.entries(GRAPH_COLORS).map(([kind, color]) => `<span><span class="dot" style="background:${color}"></span>${kind}</span>`).join('')}</p>
    ${graph.nodes.length > 1 ? `<div class="graphwrap">${svg}</div>
    <div class="card graphdetail" id="graphDetail" aria-live="polite"><p class="muted">Select a node in the graph, or use the relationship list below. ${graph.counts.edges} evidenced relationships across ${graph.counts.traders} traders, ${graph.counts.theses} theses and ${graph.counts.evidence} evidence items.${omitted ? ` ${esc(omitted)}.` : ''}</p></div>
    <h3 style="margin-top:18px">Relationships, evidenced only</h3>
    <ul class="recordlist graphlist">${edgeList}</ul>`
      : '<p class="empty">No trader, thesis or evidence relationships for this asset in the retrieved records.</p>'}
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
      }).join('')}</ul>` : '<p class="small muted">No evidenced relationships recorded for this node.</p>'}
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
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} Thesis development monitor</h2>
    <p>How this argument is developing, from the current record only. Status ${esc(dev.status || 'not stated')} · horizon ${esc(dev.horizon || 'not stated')}${dev.mergedFromId ? ` · merged from thesis ${esc(dev.mergedFromId)}` : ''}${dev.generation?.state ? ` · generation ${esc(dev.generation.state)}` : ''}.</p></div></div>
    <div class="grid grid3">
      ${metric('Support recency', dev.recency, dev.recencyLabel)}
      ${metric('Thesis age', dev.ageDays === null ? 'unknown' : `${dev.ageDays} days`, dev.supportAgeDays === null ? 'Last support time not in record' : `Last support ${dev.supportAgeDays} days ago`)}
      ${metric('Backer concentration', dev.backerConcentration ? `${dev.backerConcentration.topBackerSharePercent}% top backer` : 'insufficient data',
        dev.backerConcentration ? `${dev.backerConcentration.label}. ${dev.backerConcentration.returnedBackers} returned of ${dev.backerConcentration.totalBackers ?? 'no data'} backers. ${dev.backerConcentration.basis}.` : 'Fewer than two weighted backers returned.')}
      ${metric('Support mix', dev.supportMix ? `${dev.supportMix.voices ?? 'no data'} voices` : 'insufficient data',
        dev.supportMix ? `${dev.supportMix.tradeEvents ?? 'no data'} trade events · ${dev.supportMix.tradeViews ?? 'no data'} trade views` : 'No support counts in record.')}
      ${metric('Support links', `${dev.links.total} linked`, dev.links.latestAt ? `Latest link ${dev.links.latestAt.slice(0, 10)} · showing ${dev.links.shown}` : `Showing ${dev.links.shown}`)}
      ${metric('Trend', 'insufficient data', 'Importance and backer history are not in the retrieved payload, so growth or decay is not calculated.')}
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
    return `<div class="comp"><span>${COMP_LABELS[c.key] || c.key}<div class="small muted">weight ${c.weight}${c.present ? '' : ', no data'}</div></span>
      <span class="track"><span class="fill" style="left:${left}%;width:${width / 2}%;background:${color}"></span></span>
      <strong>${c.present ? signed(c.value) : '0'}</strong></div>`;
  }).join('');
  const trader = data.traderLayer && !data.traderLayer.notFound ? data.traderLayer : null;
  return `<section class="card" id="verdictCard">
    <p class="tag">Second opinion · ${esc(a.name)} (${esc(a.ticker)}) · ${data.mode === 'live' ? 'live data' : 'sample data'}</p>
    ${layerLegend()}
    <p>${layerBadge('calculated')} <span class="small muted">Verdict and score are TRIAD calculations from the records below. Formula in <a href="#/settings">Settings</a>.</span></p>
    <div class="verdictbig ${verdictClass(v.verdict)}">${esc(v.verdict)} <span style="font-size:.45em;color:var(--muted)">score ${v.score}</span></div>
    <div class="gauge"><span class="needle" style="left:${needle}%"></span></div>
    <div class="gaugelabels"><span>Fade the crowd</span><span>No edge</span><span>Follow the crowd</span></div>
    <p>${esc(v.reason)}. Crowd direction ${esc(v.crowdDirection || 'unclear')}. Coverage ${v.coverage} of ${v.coverageTotal} signals.${v.traderAdjustment ? ` Trader adjustment ${signed(v.traderAdjustment)} on base score ${v.baseScore}${v.capped ? ', capped so a weak source cannot carry a follow' : ''}.` : ''}</p>
    <div class="grid grid3">
      <article class="card"><p class="tag">${layerBadge('calculated')} SignalProof · Trader</p><p>${esc(data.layers.trader)}</p>${trader ? `<a href="#/trader/${esc(trader.trader.slug || trader.trader.name)}">Open trader receipts</a>` : ''}</article>
      <article class="card"><p class="tag">${layerBadge('calculated')} CrowdShift · Trade</p><p>${esc(data.layers.trade)}</p><p>${layerBadge('verified')}</p>${positioningBar(data.positioning)}</article>
      <article class="card"><p class="tag">${layerBadge('verified')} ThesisRadar · Thesis</p><p>${esc(data.layers.thesis)}</p><a href="#/thesisradar">Explore theses</a></article>
    </div>
    <h3 style="margin-top:18px">${layerBadge('calculated')} Score components</h3>${comps}
    ${sourceLine(data.provenance?.retrievedAt || data.generatedAt)}
    ${data.specialists?.length ? `<p class="small" style="margin-top:12px">${layerBadge('verified')} Specialists on this asset: ${data.specialists.map((s) => `${esc(s.trader.name)} (${pct(s.winRatePercent)} over ${s.evaluatedCount})`).join(', ')}.</p>` : ''}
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
const fail = (err) => { view().innerHTML = `<section class="card"><h2>That read failed</h2><p class="error">${esc(err.message)}</p><p class="muted">Nothing was dressed up as data. Refresh and try again.</p></section>`; };

function checkForm(ticker = '', trader = '', examples = null) {
  const chips = [];
  if (examples?.asset?.ticker) {
    chips.push(`<button class="chip" data-check="${esc(examples.asset.ticker)}" data-trader="">${esc(examples.asset.ticker)} crowd check</button>`);
    if (examples.weakTrader) chips.push(`<button class="chip" data-check="${esc(examples.asset.ticker)}" data-trader="${esc(examples.weakTrader.ref)}">${esc(examples.asset.ticker)} via ${esc(examples.weakTrader.name)} (${esc(examples.weakTrader.label)})</button>`);
    if (examples.strongTrader) chips.push(`<button class="chip" data-check="${esc(examples.asset.ticker)}" data-trader="${esc(examples.strongTrader.ref)}">${esc(examples.asset.ticker)} via ${esc(examples.strongTrader.name)} (${esc(examples.strongTrader.label)})</button>`);
  } else {
    // No retrieved examples yet. Asset only chips, never invented traders.
    chips.push('<button class="chip" data-check="BTC" data-trader="">BTC crowd check</button>');
    chips.push('<button class="chip" data-check="NVDA" data-trader="">NVDA positioning</button>');
    chips.push('<button class="chip" data-check="XAU" data-trader="">Gold positioning</button>');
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
    if (ticker) run(ticker, $('#traderInput').value.trim());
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
  const src = mode === 'live' ? 'Centaur v2, retrieved server side' : 'Sample fixtures, labelled';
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
    <section class="panel"><div class="sectionhead"><div><h2>Market positioning</h2><p>${layerBadge('verified')} Crowd Fade, where positioning is one sided right now. Row verdicts are ${layerBadge('calculated')} quick scores.</p></div><a href="#/crowdshift">Open CrowdShift</a></div>
      <p class="small muted">${esc(ov.scoreNote || 'Row scores are quick scores. Open an asset for the full verdict.')}</p>
      <div class="rows">${ov.crowded.map((r) => assetRow(r)).join('') || '<p class="empty">No crowded rows in the retrieved records.</p>'}</div></section>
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
      <p class="muted">${layerBadge('verified')} Original source messages, classified trade events and partner feed groups, exactly as retrieved.</p>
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
    <input id="discoverQ" placeholder="Search name or handle" value="${esc(q)}">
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

function traderProfile(layer, compareRef = '', compact = false) {
  const t = layer.trader;
  const a = layer.assessment;
  const bias = a.directionBias;
  const callRows = (calls) => calls.length ? `<div class="tablewrap"><table><thead><tr><th>Asset</th><th>Side</th><th>1 day</th><th>7 day</th><th>30 day</th><th>Opened</th></tr></thead><tbody>
    ${calls.map((c) => `<tr><td><a href="#/asset/${esc(c.asset.ticker)}">${esc(c.asset.ticker)}</a></td><td>${esc(c.direction)}</td><td>${pct(c.return1d)}</td><td>${pct(c.return7d)}</td><td class="${c.return30d >= 0 ? 'pos' : 'neg'}">${pct(c.return30d)}</td><td>${esc(String(c.openAt || '').slice(0, 10))}</td></tr>`).join('')}
    </tbody></table></div>` : '<p class="muted">No scored calls in the retrieved positions.</p>';
  return `<section class="card">
    <p class="tag">SignalProof · Trader receipts · ${mode === 'live' ? 'live data' : 'sample data'}</p>
    <h2 style="font-size:32px">${esc(t.name)} <span class="pill ${labelClass(a.label)}">${esc(a.label)}</span></h2>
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
      <p class="small muted">Centaur ID ${esc(layer.identity?.centaurId ?? t.id ?? 'not in record')} · source platform ${esc(layer.identity?.sourcePlatform || t.platform || 'not in record')}. DNA below describes tracked public calls in the retrieved records. It is not a full brokerage record, and position-count concentration is never presented as capital exposure.</p>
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
    view().innerHTML = `<p class="kicker">Engine 1 · SignalProof</p><h1>See the trader.</h1>
    <p class="muted">No tracked traders in the retrieved records right now. Nothing is invented to fill the gap.</p>`;
    return;
  }
  const data = await api(`/api/trader?q=${encodeURIComponent(q)}`);
  view().innerHTML = `
  <p class="kicker">Engine 1 · SignalProof</p><h1>See the trader.</h1>
  <p class="lede">Credibility from tracked public calls, with sample size shown and small samples penalised.</p>
  <form class="checkform" id="traderForm"><input id="traderQ" placeholder="Trader name or handle" value="${esc(q)}"><button class="btn" type="submit">Check trader</button></form>
  <div class="chips">${discover.traders.slice(0, 6).map((r) => `<a class="chip" href="#/trader/${esc(r.trader.slug || r.trader.name)}">${esc(r.trader.name)}</a>`).join('')}</div>
  ${traderProfile(data.traderLayer, comparePartner(discover.traders, data.traderLayer.trader.slug || data.traderLayer.trader.name))}
  <section class="section"><div class="sectionhead"><div><h2>Directory by skill</h2></div><a href="#/discover">Full discovery</a></div>
  <div class="rows">${discover.traders.map(traderRow).join('')}</div></section>`;
  $('#traderForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/trader/${encodeURIComponent($('#traderQ').value.trim())}`;
  });
}

async function viewTrader(name) {
  loading('Reading trader receipts');
  const [data, discover] = await Promise.all([
    api(`/api/trader?q=${encodeURIComponent(name)}`),
    api('/api/discover?sort=skill').catch(() => ({ traders: [] })),
  ]);
  view().innerHTML = `<p class="kicker">SignalProof</p>${traderProfile(data.traderLayer, comparePartner(discover.traders, data.traderLayer.trader.slug || data.traderLayer.trader.name))}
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
    <p class="muted">Fewer than two tracked traders in the retrieved records right now.</p>`;
    return;
  }
  const data = await api(`/api/compare?traders=${encodeURIComponent(names)}`);
  const rows = data.traders;
  view().innerHTML = `
  <p class="kicker">SignalProof · Compare</p><h1>Compare traders</h1>
  <p class="lede">Same windows, same rule, sample size in plain sight.</p>
  <form class="checkform" id="compareForm"><input id="compareQ" value="${esc(names)}" placeholder="Comma separated names or handles"><button class="btn" type="submit">Compare</button></form>
  <div class="chips">${discover.traders.slice(0, 8).map((r) => `<button class="chip" data-addtrader="${esc(r.trader.slug || r.trader.name)}">Add ${esc(r.trader.name)}</button>`).join('')}</div>
  <section class="card tablewrap"><table><thead><tr><th>Trader</th><th>Label</th><th>Skill</th><th>Sample</th><th>30 day win rate</th><th>30 day median</th><th>Audience</th></tr></thead><tbody>
  ${rows.map((l) => `<tr><td><a href="#/trader/${esc(l.trader.slug || l.trader.name)}">${esc(l.trader.name)}</a></td>
    <td><span class="pill ${labelClass(l.assessment.label)}">${esc(l.assessment.label)}</span></td>
    <td>${l.assessment.skillScore}</td><td>${l.assessment.sampleSize}</td>
    <td>${pct(l.assessment.windows[2].winRatePercentage)}</td><td>${pct(l.assessment.windows[2].medianReturnPercentage)}</td>
    <td>${numFmt(l.trader.audienceCount)}</td></tr>`).join('')}
  </tbody></table></section>
  <div class="grid grid2 section">${rows.map((l) => traderProfile(l, comparePartner(discover.traders, l.trader.slug || l.trader.name), true)).join('')}</div>`;
  $('#compareForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/compare?traders=${encodeURIComponent($('#compareQ').value)}`;
  });
  document.querySelectorAll('[data-addtrader]').forEach((b) => b.addEventListener('click', () => {
    const current = $('#compareQ').value.split(',').map((x) => x.trim()).filter(Boolean);
    if (!current.includes(b.dataset.addtrader)) current.push(b.dataset.addtrader);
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
    return `<p class="small muted">${layerBadge('verified')} ${esc(v.endpoint)}${v.calculationAt ? ` · calculated ${esc(v.calculationAt.slice(0, 16).replace('T', ' '))} UTC` : ''}${v.available ? '' : ' · unavailable in this read, named not hidden'}.</p>`;
  };
  const block = (title, sub, rows, noteFn, key) => `<section class="section"><div class="sectionhead"><div><h2>${title}</h2><p>${sub}</p></div></div>
    ${calcLine(key)}
    <div class="rows">${rows.map((r) => assetRow(r, noteFn(r))).join('') || '<p class="muted">No rows in the retrieved records.</p>'}</div></section>`;
  view().innerHTML = `
  <p class="kicker">Engine 2 · CrowdShift</p><h1>Understand the market.</h1>
  <p class="lede">All six Centaur Position Intelligence views, named as documented, across crypto, equities, commodities and indices.</p>
  ${layerLegend()}
  <p class="small muted">Rows are verified Centaur records. The verdict pill and quick score on each row are ${layerBadge('calculated')} TRIAD metrics from positioning signals only. Open an asset for the full verdict.</p>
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
  <p class="kicker">Engine 3 · ThesisRadar</p><h1>Verify the thesis.</h1>
  <p class="lede">Ranked arguments with backers, what must be true, and what would prove each one wrong.</p>
  <form class="checkform" id="thesisForm">
    <input id="thesisQ" placeholder="Search thesis text" value="${esc(q)}">
    <select id="thesisSide" aria-label="Thesis side">
      <option value="" ${side === '' ? 'selected' : ''}>Both sides</option>
      <option value="long" ${side === 'long' ? 'selected' : ''}>Bullish</option>
      <option value="short" ${side === 'short' ? 'selected' : ''}>Bearish</option>
    </select><button class="btn" type="submit">Filter</button></form>
  ${data.thesesAvailable ? '' : '<p class="error">Theses are unavailable for this key scope right now. Nothing is invented to fill the gap.</p>'}
  <div class="grid grid2 section">
    <section><h2>Bullish theses</h2><div class="grid" style="margin-top:14px">${bull.map(thesisCard).join('') || '<p class="muted">None match.</p>'}</div></section>
    <section><h2>Bearish theses</h2><div class="grid" style="margin-top:14px">${bear.map(thesisCard).join('') || '<p class="muted">None match.</p>'}</div></section>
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
      <p class="small">${layerBadge('calculated')} Importance ${t.importance} is a Centaur calculated ranking metric, not a source record.</p>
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
      <div class="meta">trader ${esc(l.traderId)}${l.supportAt ? ` · ${esc(l.supportAt.slice(0, 16).replace('T', ' '))} UTC` : ''}</div></span></div>`).join('') || '<p class="muted">No support links returned.</p>'}</div></section>`;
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
    <input id="evidenceTrader" value="${esc(trader)}" placeholder="Trader, optional">
    <input id="evidenceAsset" value="${esc(asset)}" placeholder="Ticker, optional">
    <button class="btn" type="submit">Filter evidence</button></form>
  <p class="small muted">${esc(data.note)}</p>
  ${layerLegend()}
  ${sourceLine(data.generatedAt)}
  <p class="small muted">Everything on this page is ${layerBadge('verified')} source material. Event classification and assumed flags are Centaur calculations shown honestly on each row. No TRIAD score and no AI reading is mixed in here.</p>
  <section class="section"><h2>${layerBadge('verified')} Partner feed</h2>${errNote('feed')}
    <div class="grid grid2">${data.feed.map((g) => `<article class="card">
      <p class="tag">${esc(g.platform || '')} · ${esc((g.writtenAt || '').slice(0, 16).replace('T', ' '))} UTC</p>
      <h3>${esc(g.trader?.name || 'Tracked trader')}</h3>
      <p class="muted">${esc(g.text)}</p>
      <p class="small">${g.events.map((e) => `${esc(e.type)} ${esc(e.direction || '')} ${esc(e.asset?.symbol || '')}${e.assumed ? ' (assumed)' : ''}`).join(' · ')}${g.views.length ? ` · views ${g.views.map((v) => `${esc(v.direction || '')} ${esc(v.asset?.symbol || '')}`).join(', ')}` : ''}</p>
      ${g.url ? `<div class="actions"><a class="btn ghost small" href="${esc(g.url)}" target="_blank" rel="noopener noreferrer">Source post</a></div>` : ''}
    </article>`).join('') || '<p class="muted">No feed groups in the retrieved window.</p>'}</div></section>
  <section class="section"><h2>${layerBadge('verified')} Trade events</h2>${errNote('events')}
    <div class="rows">${data.events.map((e) => `<div class="row"><span class="main">
      <strong>${esc(e.type)} ${esc(e.direction || '')} ${esc(e.asset?.ticker || e.asset?.symbol || '')}</strong>
      <div class="meta">${esc(e.trader?.name || '')} · ${esc((e.timeOfEvent || '').slice(0, 16).replace('T', ' '))} UTC${e.assumed ? ' · assumed' : ''}${e.autoGenerated ? ' · auto generated' : ''}${e.priceStatus ? ` · price ${esc(e.priceStatus)}` : ''}</div></span></div>`).join('') || '<p class="muted">No events in the retrieved window.</p>'}</div></section>
  <section class="section"><h2>${layerBadge('verified')} Source messages</h2>${errNote('messages')}
    <div class="grid grid2">${data.messages.map((m) => `<article class="card">
      <p class="tag">${esc(m.platform || '')}${m.handle ? ` · @${esc(m.handle)}` : ''} · ${esc((m.writtenAt || '').slice(0, 16).replace('T', ' '))} UTC</p>
      <h3>${esc(m.trader?.name || 'Tracked trader')}</h3>
      <p class="muted">${esc(m.text)}</p>
      ${m.url ? `<div class="actions"><a class="btn ghost small" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Original message</a></div>` : ''}
    </article>`).join('') || '<p class="muted">No messages in the retrieved window.</p>'}</div></section>`;
  $('#evidenceForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/evidence?trader=${encodeURIComponent($('#evidenceTrader').value)}&asset=${encodeURIComponent($('#evidenceAsset').value)}`;
  });
}

// Market Replay: stored snapshot bundles only. History accumulates
// from the first live capture; nothing is reconstructed or backdated.
// Sample bundles are demo data and labelled on every surface.
const fmtTime = (iso) => (iso ? `${String(iso).slice(0, 16).replace('T', ' ')} UTC` : 'no timestamp');
const SNAPSHOT_VIEW_LABELS = [
  ['trending', 'Trending'], ['specialists', 'Specialist Ideas'],
  ['early', 'Early Opportunities'], ['crowdFade', 'Crowd Fade'],
  ['smartMoney', 'Smart Money vs Crowd'], ['leadersBook', "Leaders' Book"],
];
function snapshotBanner(meta, status) {
  const demo = meta?.demo || meta?.mode === 'sample';
  return `<article class="card snapshotbanner ${demo ? 'demo' : 'live'}">
    <p class="tag">${demo ? 'Demo bundle, sample data' : 'Historical bundle, live records'}</p>
    <h2>Captured ${esc(fmtTime(meta?.capturedAt))}</h2>
    <p class="small">${layerBadge('verified')} ${demo
      ? 'Sample fixtures in documented Centaur shapes. This is not live history and is never mixed with live bundles.'
      : 'Centaur records exactly as retrieved at capture time, with upstream calculation times kept apart.'}
    Trigger ${esc(meta?.trigger || 'unknown')} · content hash ${esc(String(meta?.contentHash || '').slice(0, 12))} · storage ${esc(meta?.storage || status?.storage?.kind || 'indexed')}</p>
    <p class="small muted">Coverage: ${meta?.quality?.completeViews ?? 'no data'} of ${meta?.quality?.totalViews ?? 6} views complete${meta?.quality?.missingViews?.length ? `, missing ${esc(meta.quality.missingViews.join(', '))}, named not hidden` : ''}. Theses ${meta?.quality?.thesesAvailable ? 'captured' : 'unavailable in this bundle'}. Asset stats ${meta?.quality?.assetStatsAvailable ? 'captured' : 'unavailable in this bundle'}.</p>
    ${(meta?.quality?.notes || []).map((n) => `<p class="small muted">${esc(n)}</p>`).join('')}
  </article>`;
}
function replayRows(bundle, key) {
  const viewData = bundle.views?.[key];
  const rows = viewData?.results || viewData?.confluence || [];
  const tickerOf = (id) => {
    const a = (bundle.assets || []).find((x) => x.id === id);
    return a?.ticker || a?.symbol || `Asset ${id}`;
  };
  if (!viewData || (!viewData.results && !viewData.confluence)) {
    return '<p class="error">Unavailable in this bundle. Incomplete coverage is stated, never filled.</p>';
  }
  return `<div class="rows">${rows.slice(0, 12).map((r) => `<div class="row">
    <span class="main"><a href="#/asset/${esc(tickerOf(r.assetId))}"><span class="ticker">${esc(tickerOf(r.assetId))}</span></a>
    <div class="meta">${esc(r.direction || '')} positioning${r.smart && r.crowd ? ` · smart ${esc(r.smart.direction || '')} net ${r.smart.net ?? 'no data'} · crowd ${esc(r.crowd.direction || '')} net ${r.crowd.net ?? 'no data'} · gap ${r.gap ?? 'no data'}` : ''}${r.fadeDirection ? ` · fade ${esc(r.fadeDirection)}` : ''}${Array.isArray(r.specialists) ? ` · ${r.specialists.length} specialists` : ''}</div></span>
    <span class="right"><span class="score">net ${r.net ?? r.netCount ?? r.netNow ?? 'no data'}</span><span class="small muted">${r.traderCount ?? 'no data'} traders${r.delta !== undefined && r.delta !== null ? ` · change ${signed(r.delta)}` : ''}${r.movementPercent !== undefined && r.movementPercent !== null ? ` · movement ${pct(r.movementPercent)}` : ''}</span></span>
  </div>`).join('') || '<p class="muted">No rows captured in this view.</p>'}</div>
  ${rows.length > 12 ? `<p class="small muted">Showing 12 of ${rows.length} captured rows. Full bundle at /api/snapshots/${esc(bundle.id)}.</p>` : ''}`;
}
function compareHtml(compare) {
  if (!compare) return '';
  if (!compare.sufficient) {
    return `<article class="card"><h3>${layerBadge('calculated')} Earliest against latest, ${esc(compare.asset)}</h3>
      <p>${esc(compare.note)}</p>
      <p class="small muted">${compare.snapshotCount} ${esc(compare.mode)} bundle(s) stored${compare.earliestAt ? `, earliest ${esc(fmtTime(compare.earliestAt))}, latest ${esc(fmtTime(compare.latestAt))}` : ''}. Backtesting still needs horizon outcomes and a named price source, so no performance claim is made from positioning change alone.</p></article>`;
  }
  const changeRows = SNAPSHOT_VIEW_LABELS.map(([key, label]) => {
    const c = compare.changes.views[key];
    return `<div class="row"><span class="main"><strong>${label}</strong>
      <div class="meta">${c.presentEarliest ? `${esc(c.directionEarliest || '')} net ${c.netEarliest ?? 'no data'}` : 'absent'} → ${c.presentLatest ? `${esc(c.directionLatest || '')} net ${c.netLatest ?? 'no data'}` : 'absent'}${c.directionChanged ? ' · direction changed' : ''}</div></span>
      <span class="right"><span class="score">net change ${c.netChange === null ? 'no data' : signed(c.netChange)}</span></span></div>`;
  }).join('');
  const mp = compare.changes.marketPositioning;
  return `<article class="card"><h3>${layerBadge('calculated')} Earliest against latest, ${esc(compare.asset)}</h3>
    <p class="small muted">${esc(fmtTime(compare.earliest.capturedAt))} → ${esc(fmtTime(compare.latest.capturedAt))} · ${compare.bundlesWithAsset} of ${compare.snapshotCount} ${esc(compare.mode)} bundles contain ${esc(compare.asset)}. Modes never mixed.</p>
    <div class="rows">${changeRows}</div>
    <p class="small">Market positioning ${esc(mp.labelEarliest || 'no data')} ${mp.longPercentageEarliest ?? 'no data'}% long → ${esc(mp.labelLatest || 'no data')} ${mp.longPercentageLatest ?? 'no data'}% long${mp.longPercentageChange === null ? '' : `, change ${signed(mp.longPercentageChange)} points`}. Theses ${compare.changes.theses.countEarliest ?? 'no data'} → ${compare.changes.theses.countLatest ?? 'no data'}.</p>
    <p class="small muted">Positioning change describes records, not a recommendation. Backtesting still needs horizon outcomes and a named price source.</p></article>`;
}

async function viewReplay(params) {
  loading('Reading stored snapshot bundles');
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
  <p class="kicker">Market Replay</p><h1>History, as captured.</h1>
  <p class="lede">Timestamped bundles of the six Position Intelligence views plus theses and asset stats. History accumulates from the first live capture. Nothing is reconstructed, backdated or mixed across modes.</p>
  ${layerLegend()}
  <article class="card"><h2>Collector status</h2>
    <p>${status.count || 0} bundle(s) stored · ${status.byMode?.live || 0} live · ${status.byMode?.sample || 0} sample demo${status.earliestAt ? ` · earliest ${esc(fmtTime(status.earliestAt))} · latest ${esc(fmtTime(status.latestAt))}` : ''}.</p>
    <p class="small muted">Storage ${esc(status.storage?.kind || 'unknown')}${status.storage?.durable ? ', durable' : ', not durable'}. ${esc(status.storage?.warning || '')}</p>
    <p class="small muted">Scheduled capture runs live only every ${Math.round((listData.scheduler?.intervalMs || 900000) / 60000)} minutes, first capture shortly after boot. Sample bundles need explicit token protected manual capture. ${listData.scheduler?.nextCaptureAt ? `Next scheduled capture ${esc(fmtTime(listData.scheduler.nextCaptureAt))}.` : ''}</p>
  </article>
  ${bundles.length ? `
  <form class="checkform" id="replayForm">
    <select id="replaySnapshot" aria-label="Snapshot bundle">
      ${bundles.map((b) => `<option value="${esc(b.id)}" ${selectedMeta && b.id === selectedMeta.id ? 'selected' : ''}>${esc(fmtTime(b.capturedAt))} · ${b.demo ? 'sample demo' : 'live'} · ${b.quality?.completeViews ?? '?'}/6 views</option>`).join('')}
    </select>
    <input id="replayAsset" value="${esc(compareAsset)}" placeholder="Asset to compare" aria-label="Asset to compare">
    <button class="btn" type="submit">Replay and compare</button>
  </form>
  ${bundle ? `
  ${snapshotBanner(bundle, status)}
  ${SNAPSHOT_VIEW_LABELS.map(([key, label]) => `<section class="section"><div class="sectionhead"><div><h2>${label}</h2>
    <p>${layerBadge('verified')} ${esc(bundle.views?.[key]?.endpoint || '')}${bundle.views?.[key]?.calculationAt ? ` · calculated ${esc(fmtTime(bundle.views[key].calculationAt))}` : ''} · ${bundle.recordCounts?.[key] ?? 0} rows captured</p></div></div>
    ${replayRows(bundle, key)}</section>`).join('')}
  <section class="section"><h2>Theses captured</h2>
    ${bundle.theses ? `<div class="rows">${bundle.theses.slice(0, 10).map((t) => `<div class="row"><span class="main"><strong>${esc(t.title || 'Untitled thesis')}</strong>
      <div class="meta">${esc(t.side || '')} · importance ${t.importance ?? 'no data'} · ${t.backerCount ?? 'no data'} backers</div></span></div>`).join('') || '<p class="muted">No theses in this bundle.</p>'}</div>
      ${bundle.theses.length > 10 ? `<p class="small muted">Showing 10 of ${bundle.theses.length} captured theses.</p>` : ''}`
      : '<p class="error">Theses unavailable in this bundle. Incomplete coverage is stated, never filled.</p>'}
  </section>
  <section class="section"><h2>Asset stats captured</h2>
    ${bundle.assetStats ? `<div class="rows">${bundle.assetStats.slice(0, 12).map((s) => {
      const a = (bundle.assets || []).find((x) => x.id === s.assetId);
      const mp = s.summary?.marketPositioning;
      return `<div class="row"><span class="main"><strong>${esc(a?.ticker || a?.symbol || `Asset ${s.assetId}`)}</strong>
        <div class="meta">${mp ? `${esc(mp.label || '')} · ${mp.longCount ?? 'no data'} long (${mp.longPercentage ?? 'no data'}%) · ${mp.shortCount ?? 'no data'} short (${mp.shortPercentage ?? 'no data'}%)` : 'No positioning summary in captured record.'}</div></span></div>`;
    }).join('') || '<p class="muted">No asset stats in this bundle.</p>'}</div>`
      : '<p class="error">Asset stats unavailable in this bundle. Incomplete coverage is stated, never filled.</p>'}
  </section>` : '<p class="error">Selected bundle could not be loaded. List metadata above stays honest.</p>'}
  <section class="section">${compareHtml(compareData?.compare)}</section>`
  : `<article class="card"><h2>No bundles stored yet</h2>
    <p>History starts at the first live capture, shortly after a live deploy boots. In sample mode nothing is captured automatically, so demo data never becomes fake history. An operator can trigger a labelled sample demo bundle with the token protected manual capture endpoint.</p>
    <p class="small muted">Until two bundles contain an asset, earliest against latest compare reads insufficient. That is the honest state, shown rather than filled.</p></article>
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
  <form class="checkform" id="assetForm"><input id="assetQ" placeholder="Search assets" value="${esc(q)}"><button class="btn" type="submit">Search</button></form>
  <div class="grid grid2">${data.assets.map((r) => `<article class="card">
    <div class="row" style="border:0;padding:0;background:none">
      <span class="main"><a href="#/asset/${esc(r.asset.ticker)}"><span class="ticker">${esc(r.asset.ticker)}</span></a>
      <div class="meta">${esc(r.asset.name)} · ${esc(r.asset.assetClass || '')}</div></span>
      <span class="right"><span class="pill ${verdictClass(r.verdict)}">${esc(r.verdict)}</span><span class="score">quick ${r.score}</span></span></div>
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
  // Conflict detector and graph read the same retrieved records:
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
    <p class="muted">${layerBadge('verified')} Snapshot collector stores timestamped bundles of the six views plus theses and asset stats. History accumulates from the first live capture. No history is reconstructed or faked here.</p>
    ${snapStatus ? `<p>${snapStatus.count} bundle(s) stored · ${snapStatus.byMode?.live || 0} live · ${snapStatus.byMode?.sample || 0} sample demo${snapStatus.earliestAt ? ` · earliest ${esc(fmtTime(snapStatus.earliestAt))} · latest ${esc(fmtTime(snapStatus.latestAt))}` : ' · no captures yet'}.</p>
    <p class="small muted">Storage ${esc(snapStatus.storage?.kind || 'unknown')}${snapStatus.storage?.durable ? ', durable' : ', not durable'}. ${esc(snapStatus.storage?.warning || '')}</p>`
      : '<p class="muted">Snapshot status unavailable in this read.</p>'}
    ${snapCompare ? compareHtml(snapCompare) : ''}
    <div class="actions"><a class="btn ghost small" href="#/replay?asset=${esc(data.asset.ticker)}">Market Replay</a><a class="btn ghost small" href="#/intelligence?q=${esc(data.asset.ticker)}">Full intelligence report</a></div></section>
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
    <p class="tag">${esc(report.type)} report · ${report.mode === 'live' ? 'live data' : 'sample data'} · generated ${esc(report.generatedAt.slice(0, 19).replace('T', ' '))} UTC</p>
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
    <input id="intelQ" value="${esc(q)}" placeholder="Ticker">
    <input id="intelTrader" value="${esc(trader)}" placeholder="Trader, optional">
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
    location.hash = `#/intelligence?q=${encodeURIComponent($('#intelQ').value)}&trader=${encodeURIComponent($('#intelTrader').value)}`;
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
  const ov = await getOverview().catch(() => null);
  const suggestions = aiSuggestions(ov?.examples);
  view().innerHTML = `
  <p class="kicker">TRIAD AI · Grounded research</p><h1>Ask the records.</h1>
  <p class="lede">Answers come only from retrieved Centaur records, with the records cited. Thin evidence gets an honest refusal, never an invented statistic. No external model key is needed for this grounded layer.</p>
  <div class="chips">${suggestions.map((s) => `<button class="chip" data-aiq="${esc(s)}">${esc(s)}</button>`).join('')}</div>
  ${layerLegend()}
  <div class="chat" id="chatLog"><div class="msg ai"><p class="tag">${layerBadge('interpretation')} TRIAD AI</p><p>Ask about an asset, positioning disagreement, theses, crowded trades or trader records. Answers are interpretation grounded in cited verified records, never fact on their own.</p></div></div>
  <form class="checkform" id="aiForm"><input id="aiQ" placeholder="Ask about BTC, NVDA, theses or traders" autocomplete="off"><button class="btn ai" type="submit">Ask</button></form>`;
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
        ${data.claims?.length ? `<p class="small" style="margin-top:10px">${layerBadge('interpretation')} Claim validation</p><ul class="small">${data.claims.map((c) => `<li><strong>${esc(c.validationStatus)}</strong> · ${esc(c.text)} <span class="muted">support: ${esc((c.supportingRecordIds || []).join(', ') || 'none')}${c.contradictoryEvidence?.length ? ` · contradicts: ${esc(c.contradictoryEvidence.join(', '))}` : ''} · retrieved ${esc((c.retrievedAt || '').slice(0, 16).replace('T', ' '))} UTC · ${esc(c.period || '')}</span></li>`).join('')}</ul>` : ''}
        ${data.records?.length ? `<p class="small" style="margin-top:10px">${layerBadge('verified')} Cited records</p><div class="records">${data.records.map((r) => `<a href="${esc(r.href)}"><strong>${esc(r.label)}</strong><div class="small muted">${esc(r.detail)}${r.provenance ? ` · ${esc(r.provenance.freshness)} · ${esc(r.provenance.provider)}` : ''}</div></a>`).join('')}</div>` : ''}`;
    } catch (e) {
      slot.innerHTML = `<p class="error">${esc(e.message)}</p>`;
    }
  };
  $('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#aiQ').value.trim();
    if (q) { $('#aiQ').value = ''; ask(q); }
  });
  document.querySelectorAll('[data-aiq]').forEach((b) => b.addEventListener('click', () => ask(b.dataset.aiq)));
}

function viewWatchlists() {
  view().innerHTML = `
  <p class="kicker">Watchlists</p><h1>Your research lists.</h1>
  <p class="lede">Saved on this device now, with a Neon Postgres schema in the repo for account sync later. No fake sign in, no locked demo.</p>
  <form class="checkform" id="newListForm"><input id="newListName" placeholder="New watchlist name"><button class="btn" type="submit">Create list</button></form>
  <div class="grid grid2">
  ${state.watchlists.map((w) => `<article class="card">
    <h2>${esc(w.name)}</h2>
    ${w.items.length ? `<div class="rows">${w.items.map((i) => `<div class="row"><span class="main"><strong>${esc(i.label)}</strong><div class="meta">${esc(i.kind)}</div></span>
      <span class="right">${i.kind === 'asset' ? `<a class="chip" href="#/asset/${esc(i.key)}">Open</a>` : i.kind === 'trader' ? `<a class="chip" href="#/trader/${esc(i.key)}">Open</a>` : '<a class="chip" href="#/thesisradar">Open</a>'}
      <button class="chip" data-remove="${esc(w.id)}" data-kind="${esc(i.kind)}" data-key="${esc(i.key)}">Remove</button></span></div>`).join('')}</div>`
      : '<p class="muted">Empty. Watch assets, traders or theses from any view.</p>'}
    <form class="checkform" data-rename="${esc(w.id)}"><input placeholder="Rename list" aria-label="Rename ${esc(w.name)}"><button class="btn ghost small" type="submit">Rename</button>
    ${state.watchlists.length > 1 ? `<button class="btn ghost small" type="button" data-delete="${esc(w.id)}">Delete list</button>` : ''}</form>
  </article>`).join('')}
  </div>`;
  $('#newListForm').addEventListener('submit', (e) => {
    e.preventDefault();
    state = createWatchlist(state, $('#newListName').value);
    saveState(); render();
  });
  document.querySelectorAll('[data-rename]').forEach((f) => f.addEventListener('submit', (e) => {
    e.preventDefault();
    state = renameWatchlist(state, f.dataset.rename, f.querySelector('input').value);
    saveState(); render();
  }));
  document.querySelectorAll('[data-delete]').forEach((b) => b.addEventListener('click', () => {
    state = deleteWatchlist(state, b.dataset.delete);
    saveState(); render();
  }));
  document.querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => {
    state = removeItem(state, b.dataset.remove, b.dataset.kind, b.dataset.key);
    saveState(); render();
  }));
}

const RADAR_PREFS = {
  crowded: ['Crowded positioning', 'A watched asset enters the Crowd Fade view.'],
  disagreement: ['Smart against crowd', 'Smart money stands opposite the crowd on a watched asset.'],
  verdict: ['Fade verdicts', 'A watched crowded asset quick verdict reads FADE.'],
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
      <span class="main"><strong>${esc(a.title)}</strong><div class="meta">${esc(a.detail)} · derived ${esc(a.at.slice(0, 16).replace('T', ' '))} UTC</div></span>
      <span class="right"><span class="pill noedge">${esc(a.kind)}</span><span class="pill ${a.read ? 'noedge' : 'fade'}">${a.read ? 'read' : 'new'}</span></span></a>`;
  view().innerHTML = `
  <p class="kicker">Intelligence Radar · Alerts</p><h1>Signals worth a look.</h1>
  <p class="lede">Alerts derived from your watchlists whenever records refresh. This is honest polling, not a realtime promise, and there is no email or push delivery. A signed Centaur webhook receiver is built in server side. Registration is an operator step, and even then deliveries land on the server, so this history updates when you check, never by magic.</p>
  ${layerLegend()}
  <div class="grid grid3">
    <article class="card productcard"><h3>${layerBadge('calculated')} Delivery model</h3>
      <p class="dnavalue">Polling on refresh</p>
      <p class="small muted">Alerts derive from a fresh overview snapshot against watched assets. Guidance interval ${state.settings.pollSeconds} seconds in <a href="#/settings">Settings</a>. Nothing polls in the background while this tab is closed.</p>
      <div class="actions"><button class="btn small" type="button" id="radarCheck">Check now</button></div>
      <p class="small muted" id="radarStatus">${ov ? `Last snapshot read ${esc(String(ov.generatedAt || '').slice(0, 16).replace('T', ' '))} UTC · ${mode} data.` : 'Snapshot read failed. History below is the last derived state on this device.'}</p></article>
    <article class="card productcard"><h3>${layerBadge('verified')} Webhook receiver</h3>
      <p class="dnavalue">${hooks?.configured ? 'Configured' : 'Not configured'}</p>
      <p class="small muted">Receiver at ${esc(hooks?.receiverPath || '/api/webhooks/centaur')}. ${esc(hooks?.registration || 'Status read failed, so configuration is unknown, not assumed.')}</p>
      <p class="small">Recent deliveries: ${hooks?.recentDeliveries?.length ? hooks.recentDeliveries.map((d) => `${esc(d.type)}${d.test ? ' (test)' : ''}`).join(', ') : 'none received on this instance yet.'}</p>
      <p class="small muted">Event types: ${esc((hooks?.eventTypes || []).join(', ') || 'unknown from this read')}</p></article>
    <article class="card productcard"><h3>Radar coverage</h3>
      <p class="dnavalue">${watchedAssets.length} watched assets</p>
      <p class="small muted">${unread} unread of ${state.alerts.length} alerts in history on this device. History and preferences save on this device only. Account sync needs the Neon Postgres schema wired with Better Auth, which is roadmap, not claimed here.</p>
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
    <p>Newest first, stored on this device. Each entry names the snapshot it derived from.</p></div></div>
  <div class="rows">
  ${state.alerts.length ? state.alerts.map(historyRow).join('')
    : '<p class="empty">No alerts yet. Watch an asset, then check now. Crowded, disagreement, fade and thesis alerts derive from the fresh snapshot. An empty radar means no watched asset tripped a preference in the last read, or nothing is watched yet.</p>'}
  </div></section>`;
  document.querySelectorAll('[data-pref]').forEach((b) => b.addEventListener('click', () => {
    state.alertPrefs[b.dataset.pref] = !state.alertPrefs[b.dataset.pref];
    saveState(); render();
  }));
  $('#markRead').addEventListener('click', () => { state = markAlertsRead(state); saveState(); render(); });
  $('#clearRead').addEventListener('click', () => {
    state = { ...state, alerts: state.alerts.filter((a) => !a.read) };
    saveState(); render();
  });
  $('#radarCheck').addEventListener('click', async () => {
    const btn = $('#radarCheck');
    btn.disabled = true; btn.textContent = 'Checking';
    overviewCache = null;
    const fresh = await getOverview(true).catch(() => null);
    if (fresh) { state = deriveAlerts(state, fresh); saveState(); }
    toast(fresh ? 'Radar checked against fresh records.' : 'Radar check failed. History unchanged.');
    render();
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
    <input id="reportQ" value="${esc(q)}" placeholder="Ticker">
    <input id="reportTrader" value="${esc(trader)}" placeholder="Trader, for trader reports">
    <button class="btn" type="submit">Generate</button></form>
  ${reportHtml(data.report)}
  <div class="actions">
    <button class="btn small" type="button" onclick="window.print()">Print or save PDF</button>
    <button class="btn ghost small" type="button" id="copyReportLink">Copy report link</button>
  </div><p class="small muted" id="reportStatus"></p>`;
  $('#reportForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/reports?type=${$('#reportType').value}&q=${encodeURIComponent($('#reportQ').value)}&trader=${encodeURIComponent($('#reportTrader').value)}`;
  });
  $('#copyReportLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#reportStatus').textContent = 'Report link copied.'; }
    catch { $('#reportStatus').textContent = location.href; }
  });
}

async function viewSettings() {
  const health = await api('/api/health').catch(() => null);
  const hooks = await api('/api/webhook-status').catch(() => null);
  const snap = health?.snapshots || null;
  const snapScheduler = health?.snapshotScheduler || null;
  view().innerHTML = `
  <p class="kicker">Settings</p><h1>Methodology and limits.</h1>
  <div class="grid grid2">
    <article class="card"><h2>Data status</h2>
      <p>Mode: <strong>${esc(mode)}</strong>${health ? ` · cache entries ${health.cache.entries} · cache life ${health.cache.ttlSeconds} seconds` : ''}</p>
      <p class="muted">${mode === 'live' ? 'Live Centaur records. The API key is held on the server only and sent as a header, never to this browser.' : 'Sample fixtures in documented Centaur shapes. An operator sets the API key in server environment variables for live records. Sample is never presented as live.'}</p>
      <p class="small muted">Auth distinction: Centaur REST uses a server side API key. Centaur MCP uses OAuth rather than API keys. TRIAD uses REST, so no OAuth flow is claimed here.</p>
      <div class="field"><label for="pollSeconds">Alert refresh guidance, seconds</label>
      <input id="pollSeconds" type="number" min="30" step="30" value="${state.settings.pollSeconds}"></div>
      <button class="btn small" id="saveSettings">Save settings</button>
      <p class="small muted" id="settingsStatus"></p></article>
    <article class="card"><h2>Three layers, kept apart</h2>
      <p>${layerBadge('verified')} Centaur source records: positioning counts, trader stats, positions, theses, feed, events and original messages, shown with calculation or retrieval times and source links where the shape carries them.</p>
      <p>${layerBadge('calculated')} TRIAD metrics from published formulas: verdict score and components, quick scores, skill score, confidence and trader labels. Centaur ranking metrics like thesis importance are labelled calculated too.</p>
      <p>${layerBadge('interpretation')} TRIAD AI answers and report reading. Grounded in cited verified records, labelled interpretation, never presented as fact. Thin evidence gets a refusal.</p></article>
    <article class="card"><h2>Six Position Intelligence views</h2>
      <p>Trending, Specialist Ideas, Early Opportunities, Crowd Fade, Smart Money vs Crowd and Leaders' Book. All six are read server side and shown distinctly in CrowdShift with their calculation times.</p>
      <p class="muted">One documented asset positioning read is pending release upstream. TRIAD deliberately builds nothing critical on it until access is confirmed. Positioning here comes from the six views plus asset stats.</p></article>
    <article class="card"><h2>${layerBadge('calculated')} Verdict formula</h2>
      <p>Smart money 30, crowding cost 25, specialists 20, leaders confluence 10, momentum and timing 10, thesis balance 5. Score 25 or above reads FOLLOW. Score 25 or below on the fade side reads FADE. Between them, NO EDGE.</p>
      <p>Trader layer: proven adds 10. Unproven subtracts 8 and caps the score at 24. Antiskilled pattern subtracts 20 with the same cap. A weak source can never carry a follow.</p></article>
    <article class="card"><h2>Coverage discipline</h2>
      <p>Missing signals score zero and say so. Fewer than two signals forces NO EDGE. Trader skill shrinks toward coin flip on small samples, so hot streaks read Unproven.</p></article>
    <article class="card"><h2>Limits</h2>
      <p>Centaur measures public calls from tracked traders, not full brokerage records. Positioning describes where traders stand, it does not guarantee future returns. Alerts derive on refresh, not realtime. Watchlists save on this device; the repo carries a Neon Postgres schema for account sync. This is positioning research, not financial advice.</p>
      <p><a href="/api/evidence">Evidence endpoint</a> · <a href="https://docs.centaur.io">Centaur docs</a></p></article>
    <article class="card"><h2>${layerBadge('calculated')} Product calculations</h2>
      <p>Trader DNA, CrowdShift categories, the Evidence Conflict Detector, the Intelligence Graph and the thesis development monitor are pure calculations in src/product.js, served to this browser unchanged and unit tested in test/product.test.js. Thresholds are published in each section methodology.</p>
      <p class="muted">Categories and conflicts describe positioning and evidence for research. They are not recommendations. Trader identity shows verified ownership and linked accounts only when the record states them. Concentration is position-count based because records carry no position sizes. Backer reduction shows only where a record carries backer history.</p>
      <p class="small muted">Shared workspaces are roadmap only. Market Replay reads stored snapshot bundles only. Backtesting still needs horizon outcomes and a named price source. No history is reconstructed from current snapshots.</p></article>
    <article class="card"><h2>Snapshot collector and Market Replay</h2>
      <p>${snap ? `${snap.count} bundle(s) stored · ${snap.byMode?.live || 0} live · ${snap.byMode?.sample || 0} sample demo${snap.earliestAt ? ` · earliest ${esc(fmtTime(snap.earliestAt))} · latest ${esc(fmtTime(snap.latestAt))}` : ''}.` : 'Snapshot status unavailable in this read.'}</p>
      <p class="muted">Timestamped bundles of the six Position Intelligence views plus theses and asset stats, content hash deduped, modes never mixed. Scheduled capture is live only${snapScheduler ? ` every ${Math.round(snapScheduler.intervalMs / 60000)} minutes with jitter, first capture shortly after boot${snapScheduler.nextCaptureAt ? `, next ${esc(fmtTime(snapScheduler.nextCaptureAt))}` : ''}` : ''}. Sample bundles need explicit token protected manual capture and stay labelled demo.</p>
      <p class="small muted">Storage ${esc(snap?.storage?.kind || 'unknown')}${snap?.storage?.durable ? ', durable in Postgres data_snapshots' : ', not durable yet'}. ${esc(snap?.storage?.warning || '')} History accumulates from the first live capture.</p>
      <div class="actions"><a class="btn ghost small" href="#/replay">Open Market Replay</a></div></article>
    <article class="card"><h2>Freshness, resilience and operator status</h2>
      <p>Freshness labels: <strong>Fresh</strong> within 5 minutes of Centaur calculation time, <strong>Delayed</strong> within 60 minutes, <strong>Stale</strong> after that, <strong>Unavailable</strong> when no trustworthy timestamp exists. No timestamp is guessed.</p>
      <p class="muted">Upstream reads retry only transient failures with backoff and jitter, never validation or auth errors. A circuit breaker fails fast during upstream outages and health reports its state${health?.circuitBreaker ? `: currently <strong>${esc(health.circuitBreaker.state || 'closed')}</strong>` : ''}.</p>
      <p class="small muted">Operator status at <code>/api/admin/status</code> requires the server admin token and shows integration health, data quality counts, AI usage, feature flags and the local audit log. It is single instance operator status, not multiuser admin.</p>
      <p class="small muted">AI answers carry claim validation: supporting record ids, contradictory evidence, retrieval time, period and status. Source messages are untrusted and isolated. The permanent evaluation set runs with <code>node scripts/ai-eval.js</code>.</p></article>
    <article class="card"><h2>Webhooks and polling</h2>
      <p>Receiver: <strong>${hooks?.configured ? 'configured and verifying signatures' : 'built, not configured yet'}</strong> at ${esc(hooks?.receiverPath || '/api/webhooks/centaur')}.</p>
      <p class="muted">${esc(hooks?.registration || '')} ${esc(hooks?.signing || '')}</p>
      <p class="small muted">Event types: ${esc((hooks?.eventTypes || []).join(', '))}</p>
      <p class="small">Recent deliveries: ${hooks?.recentDeliveries?.length ? hooks.recentDeliveries.map((d) => `${esc(d.type)}${d.test ? ' (test)' : ''}`).join(', ') : 'none received on this instance yet.'}</p>
      <p class="muted">Until registration, alerts poll on refresh and the feed read supports change polling upstream. Nothing claims realtime before it is wired.</p></article>
  </div>`;
  $('#saveSettings').addEventListener('click', () => {
    state.settings.pollSeconds = Math.max(30, Number($('#pollSeconds').value) || 120);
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
  }
  saveState();
});

// Router
async function render() {
  const raw = location.hash.replace(/^#\/?/, '') || 'overview';
  const [pathPart, queryPart] = raw.split('?');
  const params = new URLSearchParams(queryPart || '');
  const segments = pathPart.split('/').filter(Boolean);
  const route = segments[0] || 'overview';
  document.querySelectorAll('[data-route]').forEach((a) =>
    a.classList.toggle('active', a.dataset.route === route || (route === 'trader' && a.dataset.route === 'signalproof') || (route === 'asset' && a.dataset.route === 'assets') || (route === 'compare' && a.dataset.route === 'signalproof') || (route === 'thesis' && a.dataset.route === 'thesisradar')));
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
    else await viewOverview(params);
  } catch (err) {
    fail(err);
  }
  window.scrollTo({ top: 0 });
}
window.addEventListener('hashchange', render);

// Legacy deep links like /?q=BTC&trader=<handle>
const legacy = new URLSearchParams(location.search);
if (legacy.get('q') && !location.hash) {
  location.hash = `#/overview?q=${encodeURIComponent(legacy.get('q'))}&trader=${encodeURIComponent(legacy.get('trader') || '')}`;
}
saveState();
api('/api/health').then((h) => setMode(h.mode)).catch(() => {});
render();
