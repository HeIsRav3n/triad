import { emptyState, sanitizeState, createWatchlist, renameWatchlist, deleteWatchlist, addItem, removeItem, isWatched, deriveAlerts, markAlertsRead, saveResearch, removeSavedResearch, createAlertRule, deleteAlertRule, exportWorkspace, exportAlertRules, importWorkspace } from './store.js?v=20261216p';
import { identityAttribution, traderDna, crowdShiftCategories, evidenceConflicts, buildIntelligenceGraph, thesisDevelopment } from './product.js?v=20261216p';
import { verdictUpgrades, simulateStress, whatChanged } from './upgrades.js?v=20261216p';

const $ = (s) => document.querySelector(s);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const displayText = (v) => String(v ?? '')
  .replace(/\b(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?\b/g,
    (_, year, month, day, hour, minute) => `${Number(day)} ${MONTHS[Number(month) - 1] || ''} ${year}${hour ? `, ${hour}:${minute}` : ''}`.trim())
  .replace(/(^|[\s(:>])-(?=\d)/g, '$1\u2212')
  .replace(/\s*[\u2013\u2014]\s*/g, ', ');
const esc = (v) => displayText(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const minusText = (v) => String(v).replace(/^-/, '\u2212');
const pct = (v) => (v === null || v === undefined ? 'no data' : `${minusText(Number(v).toFixed(1))}%`);
const signed = (v) => (v === null || v === undefined ? 'no data' : v > 0 ? `+${v}` : minusText(v));
const numFmt = (v) => (v === null || v === undefined ? 'no data' : minusText(Number(v).toLocaleString('en-US')));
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
let mode = null; // unknown until a records read confirms live or sample
// Trader avatars load through the same-origin guarded proxy. Initials
// stay underneath and are revealed only if the real image truly fails.
// Capture phase because image load/error events do not bubble.
document.addEventListener('error', (event) => {
  const img = event.target;
  if (img?.classList?.contains('traderAvatarImg')) img.remove();
}, true);
document.addEventListener('load', (event) => {
  const img = event.target;
  if (img?.classList?.contains('traderAvatarImg')) img.classList.add('is-loaded');
}, true);
let overviewCache = null;
let currentVerdict = null;

let state;
try { state = sanitizeState(JSON.parse(localStorage.getItem('triadState') || '{}')); }
catch { state = emptyState(); }
function saveState() {
  try { localStorage.setItem('triadState', JSON.stringify(state)); } catch { /* storage full or blocked: keep working in memory */ }
  const unread = state.alerts.filter((a) => !a.read && (!mode || a.mode === mode)).length;
  const badge = $('#alertCount');
  badge.hidden = unread === 0;
  badge.textContent = unread;
  // The count badge is visual; the link label carries it for screen
  // readers, since aria-label replaces the link contents.
  $('#alertLink')?.setAttribute('aria-label', unread ? `Intelligence Radar, ${unread} unread` : 'Intelligence Radar');
}


// Theme: Direction C Bold Intelligence dark is default, Direction B
// Minimal Light is the toggle. Choice persists; first visit follows
// the system preference, set before paint by the inline head script.
function currentTheme() {
  return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
}
function applyTheme(theme, persist = true) {
  const next = theme === 'light' ? 'light' : 'dark';
  document.documentElement.dataset.theme = next;
  if (persist) {
    try { localStorage.setItem('triad-theme', next); } catch { /* private mode: theme still applies this session */ }
  }
  const toggle = $('#themeToggle');
  if (toggle) {
    toggle.setAttribute('aria-pressed', String(next === 'light'));
    toggle.setAttribute('aria-label', next === 'light' ? 'Switch to dark theme' : 'Switch to light theme');
    const label = toggle.querySelector('.themeLabel');
    if (label) label.textContent = next === 'light' ? 'Dark' : 'Light';
  }
  const meta = $('#themeColor');
  if (meta) meta.setAttribute('content', next === 'light' ? '#fafafa' : '#0a0a12');
}
function toggleTheme() { applyTheme(currentTheme() === 'light' ? 'dark' : 'light'); }
applyTheme(currentTheme(), false);
$('#themeToggle')?.addEventListener('click', toggleTheme);
$('#themeMenuBtn')?.addEventListener('click', () => {
  toggleTheme();
  const menu = $('#avatarMenu');
  if (menu) menu.hidden = true;
  $('#avatarBtn')?.setAttribute('aria-expanded', 'false');
});

// Icon system: one original set on a 24 grid. Every glyph is drawn
// inside a 3.5 to 20.5 safe area (optical centre 12,12), stroked at
// 1.75 with round caps and joins, and inherits currentColor. Route
// icons and utility icons share the map so nav, topbar, buttons,
// badges and empty states can never drift into separate styles.
// Filled dots are the only non-stroke marks, used for status and
// radar/compass centres where a stroked dot would vanish at 12px.
const ICONS = {
  overview:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3.5 2"/>',
  discover:'<circle cx="12" cy="12" r="8.5"/><path d="M15.8 8.2l-2.3 5.3-5.3 2.3 2.3-5.3z"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  signalproof:'<path d="M12 3.5l6.5 2.5v5c0 4.6-2.7 7.7-6.5 9.5C8.2 18.7 5.5 15.6 5.5 11V6z"/><path d="M9.2 11.8l2 2 3.8-3.8"/>',
  crowdshift:'<path d="M6.5 17V9.5M12 17V5.5M17.5 17v-5"/><path d="M4 20.5h16"/>',
  thesisradar:'<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><path d="M12 12l6-6"/><circle cx="15.6" cy="8.4" r="1.1" fill="currentColor" stroke="none"/>',
  assets:'<path d="M12 3.5l8.5 4.5L12 12.5 3.5 8z"/><path d="M4.5 12.5L12 16.5l7.5-4"/><path d="M4.5 16.5L12 20.5l7.5-4"/>',
  intelligence:'<circle cx="12" cy="5.5" r="2.5"/><circle cx="5.5" cy="18" r="2.5"/><circle cx="18.5" cy="18" r="2.5"/><path d="M10.2 7.3L7 15.7M13.8 7.3l3.2 8.4M8 18h8"/>',
  ai:'<path d="M12 3.5l1.9 5.6 5.6 1.9-5.6 1.9L12 18.5l-1.9-5.6L4.5 11l5.6-1.9z"/><path d="M18.5 16.5v4M16.5 18.5h4"/>',
  evidence:'<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/><path d="M9.4 14.4l1.9 1.9 3.5-3.5"/>',
  replay:'<path d="M3.5 12a8.5 8.5 0 1 0 2.5-6"/><path d="M3.5 3.5v5h5"/><path d="M12 8v4.2l2.8 1.7"/>',
  watchlists:'<path d="M6.5 3.5h11V20.5L12 16l-5.5 4.5z"/>',
  alerts:'<path d="M12 3.5v2.3"/><path d="M6.5 15.5v-4a5.5 5.5 0 0 1 11 0v4l1.7 2.8H4.8z"/><path d="M10.3 20.3a1.9 1.9 0 0 0 3.4 0"/>',
  reports:'<path d="M6.5 3.5h7l4 4v13h-11z"/><path d="M13.5 3.5v4h4"/><path d="M9.5 17v-3.5M12.5 17V10M15.5 17v-2"/>',
  settings:'<path d="M3.5 7h9.5M17 7h3.5M3.5 12h3.5M11 12h9.5M3.5 17h11.5M19 17h1.5"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="17" r="2"/>',
  menu:'<path d="M4 6.5h16M4 12h16M4 17.5h16"/>',
  close:'<path d="M6 6l12 12M18 6L6 18"/>',
  chevronLeft:'<path d="M14.5 5.5L8 12l6.5 6.5"/>',
  chevronRight:'<path d="M9.5 5.5L16 12l-6.5 6.5"/>',
  chevronDown:'<path d="M5.5 9.5L12 16l6.5-6.5"/>',
  refresh:'<path d="M20.5 12a8.5 8.5 0 1 1-2.5-6"/><path d="M20.5 3.5v5h-5"/>',
  command:'<path d="M17.2 4.1a2.7 2.7 0 0 0-2.7 2.7v10.4a2.7 2.7 0 0 0 2.7 2.7 2.7 2.7 0 0 0 2.7-2.7 2.7 2.7 0 0 0-2.7-2.7H6.8a2.7 2.7 0 0 0-2.7 2.7 2.7 2.7 0 0 0 2.7 2.7 2.7 2.7 0 0 0 2.7-2.7V6.8a2.7 2.7 0 0 0-2.7-2.7 2.7 2.7 0 0 0-2.7 2.7 2.7 2.7 0 0 0 2.7 2.7h10.4a2.7 2.7 0 0 0 2.7-2.7 2.7 2.7 0 0 0-2.7-2.7z"/>',
  search:'<circle cx="10.8" cy="10.8" r="6.3"/><path d="M15.4 15.4L20.5 20.5"/>',
  arrowRight:'<path d="M4.5 12h15"/><path d="M13.5 5.5L20 12l-6.5 6.5"/>',
  arrowLeft:'<path d="M19.5 12h-15"/><path d="M10.5 5.5L4 12l6.5 6.5"/>',
  arrowUpRight:'<path d="M7 17L17 7"/><path d="M9 7h8v8"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  minus:'<path d="M5 12h14"/>',
  download:'<path d="M12 4v11"/><path d="M6.5 10.5L12 16l5.5-5.5"/><path d="M4.5 20h15"/>',
  copy:'<path d="M9 9h10.5v10.5H9z"/><path d="M15 4.5H4.5V15H9"/>',
  print:'<path d="M7 8V3.5h10V8"/><path d="M7 17H4.5v-6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2V17H17"/><path d="M7 14h10v6.5H7z"/>',
  eye:'<path d="M2.8 12S6 5.8 12 5.8 21.2 12 21.2 12 18 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="3"/>',
  filter:'<path d="M4 5h16l-6.2 7.2V19l-3.6 1.8v-8.6z"/>',
  trash:'<path d="M4.5 6.5h15"/><path d="M9.5 6.5v-2h5v2"/><path d="M6.5 6.5l1 13.5h9l1-13.5"/><path d="M10 10.5v6M14 10.5v6"/>',
  info:'<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="1.1" fill="currentColor" stroke="none"/>',
  alert:'<path d="M12 4l9 16H3z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r="1" fill="currentColor" stroke="none"/>',
  users:'<circle cx="9.5" cy="8.5" r="3.3"/><path d="M3.8 19.5c.7-3.1 2.8-4.7 5.7-4.7s5 1.6 5.7 4.7"/><path d="M15.8 5.6a3.3 3.3 0 0 1 0 5.9"/><path d="M17.2 15c1.9.5 3 2 3.4 4.5"/>',
  trendingUp:'<path d="M4 16.5l5-5.5 3.5 3L19 7.5"/><path d="M14.5 7.5H19V12"/>',
  trendingDown:'<path d="M4 7.5l5 5.5 3.5-3L19 16.5"/><path d="M14.5 16.5H19V12"/>',
  dot:'<circle cx="12" cy="12" r="9" fill="currentColor" stroke="none"/>',
};
// Decorative by default: the visible label or the control aria-label
// carries the meaning, so every icon is aria-hidden and unfocusable.
// Width and height are always set so an icon is correctly sized even
// where no stylesheet rule targets its context yet.
const icon = (name, cls = '', size = 20) => `<span class="ico ${cls}" aria-hidden="true"><svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" focusable="false">${ICONS[name] || ICONS.overview}</svg></span>`;
const btnIcon = (name) => icon(name, 'btnicon', 16);
// 3D glass section icons: one consistent set, each drawn to represent
// its name (shield fingerprint for SignalProof, crowd arrows for
// CrowdShift, radar document for ThesisRadar, and so on). Lazy loaded
// versioned SVGs, decorative because the section title carries meaning.
const SECTION_ICONS = new Set(['signalproof', 'crowdshift', 'thesisradar', 'guardian', 'intelligence', 'evidence', 'discover', 'watchlist', 'reports', 'cli']);
const sectionIcon = (name, size = 44) => SECTION_ICONS.has(name)
  ? `<img class="sectionIcon" src="/brand/sections/${name}.svg?v=20261216p" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" aria-hidden="true">`
  : icon(name, 'sectionIconFallback', size);
const ROUTE_SECTION_ICON = { discover: 'discover', opportunities: 'discover', signalproof: 'signalproof', crowdshift: 'crowdshift', thesisradar: 'thesisradar', intelligence: 'intelligence', ai: 'guardian', evidence: 'evidence', reports: 'reports', watchlists: 'watchlist', saved: 'reports' };
const navIcon = (route) => ROUTE_SECTION_ICON[route] ? sectionIcon(ROUTE_SECTION_ICON[route], 24) : icon(route);
// One empty state shape everywhere: icon, then plain text. The boxed
// variant keeps the existing .empty dashed panel; the plain variant
// is for inside cards and rows where a second box would nest badly.
const emptyBlock = (name, text, cls = 'empty') => `<p class="${cls} emptystate">${icon(name, 'emptyicon', 22)}<span class="emptytext">${esc(text)}</span></p>`;
const emptyPlain = (name, text) => emptyBlock(name, text, 'muted emptystate--plain');
// Information architecture: start at Overview, discover who and
// what, open an intelligence engine, do research, keep it in the
// workspace. Every existing route stays reachable by its old link.
const NAV_GROUPS = [
  ['Overview', [['overview', 'Overview', '']]],
  ['Discover', [
    ['discover', 'Traders', ''], ['assets', 'Assets', ''],
    ['opportunities', 'Opportunities', ''],
  ]],
  ['Intelligence engines', [
    ['signalproof', 'SignalProof', ''], ['crowdshift', 'CrowdShift', ''],
    ['thesisradar', 'ThesisRadar', ''],
  ]],
  ['Research', [
    ['intelligence', 'TRIAD Intelligence', ''], ['ai', 'Guardian Agent', ''],
    ['evidence', 'Evidence Explorer', ''], ['replay', 'History', ''],
    ['reports', 'Reports', ''],
  ]],
  ['Workspace', [
    ['saved', 'Saved Research', ''], ['watchlists', 'Watchlists', ''],
    ['alerts', 'Alerts', ''], ['settings', 'Settings', ''],
  ]],
];
const NAV = NAV_GROUPS.flatMap(([, items]) => items);
$('#sideNav').innerHTML = NAV_GROUPS.map(([group, items]) =>
  `<div class="navgroup"><h3>${group}</h3>${items.map(([route, label, eng]) =>
    `<a href="#/${route}" data-route="${route}" data-label="${label}" aria-label="${label}">${navIcon(route)}<span class="lbl">${label}</span>${eng ? `<span class="eng">${eng}</span>` : ''}</a>`).join('')}</div>`).join('');
$('#mobileNav').innerHTML = [['overview', 'Home'], ['signalproof', 'Traders'], ['crowdshift', 'Crowd'], ['thesisradar', 'Theses'], ['ai', 'Guardian']]
  .map(([route, label]) => `<a href="#/${route}" data-route="${route}" aria-label="${label}">${navIcon(route)}<span class="lbl">${label}</span></a>`).join('');
// Breadcrumbs mirror the nav groups so a deep link always shows
// where it sits and offers the way back up.
const BREADCRUMBS = {
  overview: [['Overview', '#/overview']],
  discover: [['Overview', '#/overview'], ['Discover', '#/discover'], ['Traders', null]],
  assets: [['Overview', '#/overview'], ['Discover', '#/assets'], ['Assets', null]],
  asset: [['Overview', '#/overview'], ['Discover', '#/assets'], ['Assets', '#/assets']],
  opportunities: [['Overview', '#/overview'], ['Discover', '#/opportunities'], ['Opportunities', null]],
  signalproof: [['Overview', '#/overview'], ['Intelligence engines', '#/signalproof'], ['SignalProof', null]],
  trader: [['Overview', '#/overview'], ['Intelligence engines', '#/signalproof'], ['SignalProof', '#/signalproof']],
  compare: [['Overview', '#/overview'], ['Intelligence engines', '#/signalproof'], ['Compare traders', null]],
  crowdshift: [['Overview', '#/overview'], ['Intelligence engines', '#/crowdshift'], ['CrowdShift', null]],
  thesisradar: [['Overview', '#/overview'], ['Intelligence engines', '#/thesisradar'], ['ThesisRadar', null]],
  thesis: [['Overview', '#/overview'], ['Intelligence engines', '#/thesisradar'], ['ThesisRadar', '#/thesisradar']],
  intelligence: [['Overview', '#/overview'], ['Research', '#/intelligence'], ['TRIAD Intelligence', null]],
  ai: [['Overview', '#/overview'], ['Research', '#/ai'], ['Guardian Agent', null]],
  evidence: [['Overview', '#/overview'], ['Research', '#/evidence'], ['Evidence Explorer', null]],
  replay: [['Overview', '#/overview'], ['Research', '#/replay'], ['History', null]],
  reports: [['Overview', '#/overview'], ['Research', '#/reports'], ['Reports', null]],
  saved: [['Overview', '#/overview'], ['Workspace', '#/saved'], ['Saved Research', null]],
  watchlists: [['Overview', '#/overview'], ['Workspace', '#/watchlists'], ['Watchlists', null]],
  alerts: [['Overview', '#/overview'], ['Workspace', '#/alerts'], ['Alerts', null]],
  settings: [['Overview', '#/overview'], ['Workspace', '#/settings'], ['Settings', null]],
};
function breadcrumbHtml(route, segments) {
  const trail = [...(BREADCRUMBS[route] || [['Overview', '#/overview']])];
  if (['asset', 'trader', 'thesis'].includes(route) && segments[1]) {
    trail.push([decodeURIComponent(segments[1]), null]);
  }
  return `<nav class="breadcrumbs" aria-label="Breadcrumb"><ol>${trail.map(([label, href], i) =>
    `<li>${href ? `<a href="${href}">${esc(label)}</a>` : `<span aria-current="page">${esc(label)}</span>`}${i < trail.length - 1 ? '<span class="crumbsep" aria-hidden="true">/</span>' : ''}</li>`).join('')}</ol></nav>`;
}
$('#collapseBtn').setAttribute('aria-expanded', 'true');
$('#collapseBtn').addEventListener('click', () => {
  const collapsed = document.body.classList.toggle('collapsed');
  $('#collapseBtn').setAttribute('aria-label', collapsed ? 'Expand navigation' : 'Collapse navigation');
  $('#collapseBtn').setAttribute('aria-expanded', String(!collapsed));
});
const setNav = (open) => {
  const mobile = matchMedia('(max-width: 860px)').matches;
  const focusInside = $('#sidebar')?.contains(document.activeElement);
  document.body.classList.toggle('navopen', open);
  $('#scrim').hidden = !open;
  $('#menuBtn').setAttribute('aria-expanded', String(open));
  $('#menuBtn').setAttribute('aria-label', open ? 'Close navigation' : 'Open navigation');
  document.querySelectorAll('.mainwrap,.mobilenav,.skiplink').forEach((el) => { el.inert = open && mobile; });
  if (open && mobile) $('#sidebar a')?.focus();
  if (!open && focusInside && mobile) $('#menuBtn').focus();
};
addEventListener('resize', () => {
  if (innerWidth > 860 && document.body.classList.contains('navopen')) setNav(false);
  if (innerWidth <= 860 && !$('#avatarMenu').hidden) {
    $('#avatarMenu').hidden = true;
    $('#avatarBtn').setAttribute('aria-expanded', 'false');
  }
}, { passive: true });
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

// Modal background state: aria-modal alone does not stop keyboard or
// assistive browsing reaching the page behind an overlay.
let modalDepth = 0;
function setBackgroundInert(on) {
  modalDepth = Math.max(0, modalDepth + (on ? 1 : -1));
  const inert = modalDepth > 0;
  document.querySelectorAll('.shell,.mobilenav,.skiplink').forEach((el) => { el.inert = inert; });
}
function focusVisibleOpener(opener) {
  const candidates = [opener, $('#avatarBtn'), $('#menuBtn'), $('#view')];
  const target = candidates.find((el) => el && document.contains(el) && !el.closest('[hidden]') && el.offsetParent !== null);
  target?.focus({ preventScroll: true });
}

// Copyable CLI prompts: one shared terminal block on Overview, in the
// Guardian rail and in Settings. Commands are plain text in data
// attributes, copied exactly as shown, with a textarea fallback for
// browsers that block the async clipboard outside secure contexts.
function cliCommands(examples = null) {
  // [command, note, in-app link]: every command copies, and every one
  // that has a web equivalent also opens it.
  const commands = [];
  const asset = examples?.asset;
  const assetRef = assetRefOf(asset);
  const strong = examples?.strongTrader;
  const ref = strong?.ref || strong?.handle || strong?.slug;
  const check = assetRef ? `#/overview?q=${encodeURIComponent(assetRef)}` : null;
  if (assetRef) commands.push([`triad check ${assetRef}`, `Full verdict on ${assetLabel(asset)}`, check]);
  if (assetRef && ref) commands.push([`triad check ${assetRef} --trader ${ref}`, 'Second opinion on a named source', `${check}&trader=${encodeURIComponent(ref)}`]);
  if (assetRef) commands.push([`triad clock ${assetRef}`, 'Copy Cost Clock for this asset', check], [`triad stress ${assetRef}`, 'Thesis Stress Test flip points', check]);
  commands.push(['triad crowded', 'Where the crowd is piled in', '#/crowdshift'], ['triad theses', 'Strongest ranked arguments', '#/thesisradar']);
  return commands;
}
// Words of a command never split at a hyphen; only tokens longer than
// a line (URLs) may wrap.
const commandTokens = (command) => String(command).split(" ").map((t) => `<span class="${t.length > 26 ? "cliTok cliTok--long" : "cliTok"}">${esc(t)}</span>`).join(" ");
// One row: the text, Copy, and an Open link when the app can show it.
function commandRow({ text: command, note, href = null, prompt = '$', copyLabel = 'Copy' }) {
  return `
        <li class="cliRow">
          <span class="cliCommandText">
            <code>${prompt ? `<span class="cliPrompt" aria-hidden="true">${esc(prompt)}</span> ` : ''}${commandTokens(command)}</code>
            <span class="cliCommandNote">${esc(note)}</span>
          </span>
          <span class="cliRowActions">
            ${href ? `<a class="cliCopy cliOpen" href="${esc(href)}" aria-label="Open in TRIAD: ${esc(note)}">${btnIcon('arrowRight')}<span>Open</span></a>` : ''}
            <button class="cliCopy" type="button" data-copy-command="${esc(command)}" aria-label="Copy command: ${esc(command)}">${btnIcon('copy')}<span>${esc(copyLabel)}</span></button>
          </span>
        </li>`;
}
function terminalBlock({ title, label, rows, all = null }) {
  return `
    <div class="cliTerminal" aria-label="${esc(label)}">
      <div class="cliTerminalHead">
        <span class="cliDots" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="cliTerminalTitle">${esc(title)}</span>
        ${all ? `<button class="cliCopy cliCopyAll" type="button" data-copy-all-cli="${all}" aria-label="Copy all TRIAD commands">${btnIcon('copy')}<span>Copy all</span></button>` : ''}
      </div>
      <ol class="cliRows">${rows}
      </ol>
      <p class="cliStatus sr" role="status" aria-live="polite"></p>
    </div>`;
}
function cliSection(variant, examples = null) {
  const commands = cliCommands(examples);
  const heading = variant === 'guardian' ? 'Use TRIAD in your terminal' : 'Copy a command. Get a second opinion.';
  const rows = commands.map(([text, note, href]) => commandRow({ text, note, href })).join('');
  const all = commands.map(([command]) => esc(command)).join('&#10;');
  return `
  <section class="cliSection cliSection--${variant}" aria-labelledby="cliTitle-${variant}">
    <div class="cliIntro">
      <p class="cliEyebrow">${sectionIcon('cli', 40)}<span>Terminal</span></p>
      <h2 id="cliTitle-${variant}">${heading}</h2>
      <p>Each command copies with one tap, and Open shows the same check here. Paste it in your terminal to read the verdict there.</p>
      <p class="cliNote">From the project folder, run <code>npm link</code> once to put <code>triad</code> on your path. No key needed.</p>
    </div>
    ${terminalBlock({ title: 'triad terminal', label: 'TRIAD command line examples', rows, all })}
  </section>`;
}
// Agents block: TRIAD is also an MCP server at /mcp. One setup line, then
// one ready prompt per tool, each copied with a tap.
function mcpSection(variant, examples = null) {
  const url = `${location.origin}/mcp`;
  const ticker = examples?.asset?.ticker || 'this ticker';
  const strong = examples?.strongTrader;
  const traderName = strong ? traderNameOf(strong) : 'this trader';
  const setup = commandRow({ text: `claude mcp add --transport http triad ${url}`, note: 'Claude Code: add TRIAD once', copyLabel: 'Copy' });
  const prompts = [
    [`Use TRIAD to check ${ticker} before I copy this call.`, 'second_opinion · FOLLOW, FADE or NO EDGE'],
    [`Use TRIAD to show the receipts for ${traderName}.`, 'trader_receipts · label and scored public calls'],
    ['Ask TRIAD which assets are most crowded right now.', 'market_overview · crowded and trending assets'],
    ['Ask TRIAD which assets have positioning disagreements.', 'ask_guardian · cited answer or honest refusal'],
  ].map(([text, note]) => commandRow({ text, note, prompt: '>', copyLabel: 'Copy prompt' })).join('');
  return `
  <section class="cliSection mcpSection cliSection--${variant}" id="mcp-${variant}" aria-labelledby="mcpTitle-${variant}">
    <div class="cliIntro">
      <p class="cliEyebrow">${sectionIcon('intelligence', 40)}<span>Agents · MCP</span></p>
      <h2 id="mcpTitle-${variant}">Give your agent a second opinion.</h2>
      <p>Add TRIAD to Claude, Cursor or a trading agent, then paste any prompt below. Read only, no key, live Centaur data.</p>
      <p class="cliNote">Endpoint <code>${esc(url)}</code> · streamable HTTP · <button class="textLink" type="button" data-copy-command="${esc(url)}">copy URL</button></p>
    </div>
    ${terminalBlock({ title: 'triad mcp', label: 'TRIAD MCP setup and prompts', rows: setup + prompts })}
  </section>`;
}
async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = document.createElement('textarea');
    const previousFocus = document.activeElement;
    area.value = text;
    area.setAttribute('readonly', '');
    area.setAttribute('aria-hidden', 'true');
    area.tabIndex = -1;
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { ok = false; }
    area.remove();
    if (previousFocus && document.contains(previousFocus)) previousFocus.focus();
    return ok;
  }
}
document.addEventListener('click', async (e) => {
  const button = e.target.closest('[data-copy-command],[data-copy-all-cli]');
  if (!button) return;
  const text = button.dataset.copyCommand || button.dataset.copyAllCli || '';
  const label = button.querySelector('span:last-child');
  const original = label?.textContent || 'Copy';
  const ok = await copyText(text);
  if (label) label.textContent = ok ? 'Copied' : 'Copy failed';
  button.classList.toggle('is-copied', ok);
  const status = button.closest('.cliSection')?.querySelector('.cliStatus');
  if (status) status.textContent = ok ? 'Copied.' : 'Copy failed. Select the command text instead.';
  toast(ok ? 'Copied.' : 'Copy failed. Select the command text instead.');
  setTimeout(() => {
    if (label) label.textContent = original;
    button.classList.remove('is-copied');
  }, 1800);
});
// Brand intro: once per session, short, plays through on its own and
// stays static under reduced motion. Escape is the quiet keyboard exit;
// there is no visible skip control. The guide waits for this gate so the
// two overlays never fight for the screen or for focus.
let settleIntro = () => {};
const introGate = new Promise((resolve) => { settleIntro = resolve; });
(() => {
  const intro = $('#intro');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let seen = false;
  try { seen = Boolean(sessionStorage.getItem('triadIntroSeen')); } catch { seen = false; }
  if (reduced || seen) { settleIntro(); return; }
  try { sessionStorage.setItem('triadIntroSeen', '1'); } catch { /* private mode */ }
  intro.hidden = false;
  setBackgroundInert(true);
  intro.focus({ preventScroll: true });
  let closed = false;
  let timer;
  const onKeydown = (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKeydown);
    intro.inert = true;
    intro.classList.add('leaving');
    setBackgroundInert(false);
    $('#view').focus({ preventScroll: true });
    setTimeout(() => { intro.hidden = true; intro.inert = false; settleIntro(); }, 450);
  };
  document.addEventListener('keydown', onKeydown);
  timer = setTimeout(close, 1650);
})();
// Avatar menu: data status and real destinations, no fake account.
$('#avatarBtn').addEventListener('click', () => {
  const menu = $('#avatarMenu');
  menu.hidden = !menu.hidden;
  $('#avatarBtn').setAttribute('aria-expanded', String(!menu.hidden));
  $('#avatarStatus').textContent = mode === 'live' ? 'Live data is on.' : mode === 'sample' ? 'Sample data is on show.' : 'Checking data status.';
});
document.addEventListener('click', (e) => {
  if (!e.target.closest('.avatarwrap')) {
    const focusInside = $('#avatarMenu').contains(document.activeElement);
    $('#avatarMenu').hidden = true;
    $('#avatarBtn').setAttribute('aria-expanded', 'false');
    if (focusInside) $('#avatarBtn').focus();
  }
});

document.addEventListener('focusout', (e) => {
  if (!e.target.closest?.('.avatarwrap') || e.relatedTarget?.closest?.('.avatarwrap')) return;
  $('#avatarMenu').hidden = true;
  $('#avatarBtn').setAttribute('aria-expanded', 'false');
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
// A ticker is not an identity (BB is BlackBerry stocks and BounceBit
// crypto). Links and defaults carry the exact slug; labels always
// show name, ticker and class so the person sees which record it is.
const assetRefOf = (asset) => asset?.slug || asset?.ticker || '';
const assetHref = (asset) => `#/asset/${encodeURIComponent(assetRefOf(asset))}`;
const assetLabel = (asset) => `${asset?.name || asset?.ticker || 'Asset'} (${asset?.ticker || ''}${asset?.assetClass ? `, ${asset.assetClass}` : ''})`;
async function api(path, options) {
  let res;
  try { res = await fetch(path, options); }
  catch { throw new Error('Could not reach the records. Check your connection and try again.'); }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    const err = new Error(plainError(body?.error?.message));
    err.code = body?.error?.code || null;
    err.choices = body?.error?.choices || null;
    throw err;
  }
  if (body.data?.mode) setMode(body.data.mode, body.data.generatedAt, body.data.freshness || null);
  return body.data;
}
let lastSyncAt = null;
let lastFreshness = null;
// Persistent freshness pill. Sample always reads sample. Live
// reads by the age of the oldest component calculation when the
// payload carries it, else the payload time: live to 5 minutes,
// delayed to 60, stale beyond. Partial reads say partial. The
// pill repaints on a timer so age never freezes on screen.
// Single source of truth for mode display: the pill and the banner
// are painted together from the same confirmed mode, freshness and
// age, so they can never disagree. Loading and fresh live show no
// banner. Sample shows only on confirmed sample mode. Delayed,
// stale and partial live reads say exactly that.
function paintModePill() {
  const banner = $('#sampleBanner');
  const bannerText = $('#modeBannerText');
  if (!mode) { banner.hidden = true; return; }
  const pill = $('#modePill');
  let label = 'Sample data';
  let cls = 'sample';
  let bannerMessage = null;
  if (mode === 'sample') {
    bannerMessage = 'Sample data is on show. Numbers are examples, clearly labelled.';
  } else if (mode === 'live') {
    const ageMs = lastSyncAt ? Date.now() - lastSyncAt : 0;
    if (ageMs > 60 * 60000) { label = 'Stale data'; cls = 'stale'; bannerMessage = 'Live records are stale. Showing the last successful read, with its update time above.'; }
    else if (ageMs > 5 * 60000) { label = 'Delayed data'; cls = 'delayed'; bannerMessage = 'Live records are delayed. Showing the last successful read, with its update time above.'; }
    else { label = 'Live data'; cls = 'live'; }
    if (lastFreshness?.partial) {
      label += ', partial';
      bannerMessage = 'Part of the live read is unavailable. Missing sections say so plainly and nothing sample is mixed in.';
    }
  } else {
    banner.hidden = true;
    return;
  }
  banner.hidden = !bannerMessage;
  if (bannerMessage && bannerText) bannerText.textContent = bannerMessage;
  pill.innerHTML = `${icon('dot', 'modepilldot', 8)}<span class="modepilllabel">${label}</span>`;
  pill.className = `modepill ${cls}`;
  pill.title = lastFreshness?.basis
    ? `Freshness from the ${lastFreshness.basis}. ${lastFreshness.availableViews} of ${lastFreshness.totalViews} views in this read.`
    : 'Data freshness for the current read.';
  if (lastSyncAt) $('#syncTime').textContent = `Updated ${relTime(new Date(lastSyncAt).toISOString())}`;
}
function setMode(m, generatedAt = null, freshness = null) {
  if (m !== 'live' && m !== 'sample') return;
  mode = m;
  lastFreshness = freshness || null;
  const basis = freshness?.oldestCalculationAt || generatedAt;
  const generated = basis ? new Date(basis).getTime() : NaN;
  lastSyncAt = Number.isFinite(generated) ? generated : Date.now();
  paintModePill();
}
setInterval(paintModePill, 30000);
let lastAlertCheckAt = null;
function downloadJson(filename, payload) {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
// Browser notifications only while TRIAD is open, only after the
// person turns them on and the browser grants permission. No push
// service, no background delivery is claimed.
function notifyNewAlerts(previousIds) {
  if (!state.settings?.browserNotifications) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const fresh = state.alerts.filter((a) => !previousIds.has(a.id) && !a.read);
  for (const alert of fresh.slice(0, 3)) {
    try {
      const note = new Notification(alert.title, { body: alert.detail, tag: alert.id });
      note.onclick = () => { window.focus(); location.hash = alert.href || '#/alerts'; note.close(); };
    } catch { /* notification blocked by the browser: history still stands */ }
  }
}
async function getOverview(force = false) {
  const stale = overviewCache?.generatedAt && Date.now() - new Date(overviewCache.generatedAt).getTime() > 60000;
  if (!overviewCache || force || stale) {
    const previousIds = new Set(state.alerts.map((a) => a.id));
    overviewCache = await api('/api/overview');
    state = deriveAlerts(state, overviewCache);
    lastAlertCheckAt = new Date().toISOString();
    saveState();
    notifyNewAlerts(previousIds);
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

// Alert refresh timer: the Settings interval, wired for real. It
// only runs while the tab is visible, pauses hidden, and checks
// straight away on return if a check fell due while away. It never
// repaints the current view; the radar badge carries the news.
let pollTimer = null;
let pollDueAt = 0;
let pollRunning = false;
async function runAlertPoll() {
  if (pollRunning || document.hidden) return;
  pollRunning = true;
  try {
    const before = state.alerts.length;
    await getOverview(true);
    if (state.alerts.length > before) {
      const fresh = state.alerts.length - before;
      toast(`${fresh} new radar alert${fresh === 1 ? '' : 's'} from watched assets.`);
    }
  } catch { /* next scheduled check retries; history stands */ }
  pollRunning = false;
  scheduleAlertPoll();
}
function scheduleAlertPoll() {
  clearTimeout(pollTimer);
  const seconds = Math.min(3600, Math.max(30, Number(state.settings?.pollSeconds) || 120));
  pollDueAt = Date.now() + seconds * 1000;
  pollTimer = setTimeout(runAlertPoll, seconds * 1000);
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { clearTimeout(pollTimer); return; }
  if (Date.now() >= pollDueAt) runAlertPoll();
  else scheduleAlertPoll();
});
scheduleAlertPoll();

// Search results are cached briefly on this device so typing and
// reopening the palette never hammer the records service.
const searchCache = new Map();
async function cachedSearch(q) {
  const key = q.trim().toLowerCase();
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.at < 60000) return hit.data;
  const data = await api(`/api/search?q=${encodeURIComponent(q.trim())}`);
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
  clearTimeout(searchTimer);
  searchSeq += 1;
  const focusInside = searchBox().contains(document.activeElement);
  searchBox().hidden = true;
  searchSel = -1;
  $('#globalSearch').setAttribute('aria-expanded', 'false');
  $('#globalSearch').removeAttribute('aria-activedescendant');
  if (focusInside) $('#globalSearch').focus();
}
function paintSearchSel() {
  const links = [...searchBox().querySelectorAll('[data-search-main]')];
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
// Recent searches live on this device only, newest first, capped.
// Highlighting wraps the matched text in a mark element after
// escaping, so a query can never inject markup into results.
const RECENT_SEARCH_KEY = 'triadRecentSearches';
const loadRecentSearches = () => {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_SEARCH_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((q) => typeof q === 'string' && q.trim()).slice(0, 8) : [];
  } catch { return []; }
};
function recordRecentSearch(q) {
  const clean = String(q || '').trim().slice(0, 80);
  if (clean.length < 2) return;
  const next = [clean, ...loadRecentSearches().filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
  try { localStorage.setItem(RECENT_SEARCH_KEY, JSON.stringify(next)); } catch { /* device storage blocked */ }
}
const highlightMatch = (text, q) => {
  const safe = esc(text);
  const needle = String(q || '').trim();
  if (needle.length < 2) return safe;
  const at = safe.toLowerCase().indexOf(esc(needle).toLowerCase());
  if (at < 0) return safe;
  const len = esc(needle).length;
  return `${safe.slice(0, at)}<mark class="searchmark">${safe.slice(at, at + len)}</mark>${safe.slice(at + len)}`;
};
function showRecentSearches() {
  const box = searchBox();
  const recents = loadRecentSearches();
  if (!recents.length) { closeSearch(); return; }
  let idx = 0;
  box.innerHTML = `<h4>Recent searches</h4>` + recents.map((q) =>
    `<div class="searchResultRow"><button type="button" class="searchRecent" id="search-opt-${idx++}" data-search-main data-recent="${esc(q)}" role="option" aria-selected="false">${icon('search', 'searchresulticon', 16)}<span>${esc(q)}</span></button></div>`).join('')
    + '<div class="searchResultRow"><button type="button" class="searchRecent searchClear" data-clear-recents>Clear recent searches</button></div>';
  box.hidden = false;
  $('#globalSearch').setAttribute('aria-expanded', 'true');
}
$('#globalSearch').addEventListener('focus', (e) => {
  if (!e.target.value.trim()) showRecentSearches();
});
$('#globalSearch').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const q = e.target.value.trim();
  const box = searchBox();
  searchSel = -1;
  if (q.length < 2) {
    if (q.length === 1) {
      box.innerHTML = emptyBlock('search', 'Type at least 2 characters to search.', 'muted searchEmpty');
      box.hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
    } else showRecentSearches();
    return;
  }
  const seq = ++searchSeq;
  searchTimer = setTimeout(async () => {
    try {
      const data = await cachedSearch(q);
      if (seq !== searchSeq) return; // a newer search owns the box
      const parts = [];
      let idx = 0;
      const viewMatches = NAV.filter(([, label]) => label.toLowerCase().includes(q.toLowerCase()));
      if (viewMatches.length) parts.push(`<h4>Views</h4>` + viewMatches.map(([route, label]) =>
        `<div class="searchResultRow"><a id="search-opt-${idx++}" data-search-main role="option" aria-selected="false" href="#/${route}">${icon(route, 'searchresulticon', 16)}<strong>${highlightMatch(label, q)}</strong> <span class="muted">View</span></a></div>`).join(''));
      const link = (href, inner, social = '') => `<div class="searchResultRow"><a id="search-opt-${idx++}" data-search-main role="option" aria-selected="false" href="${href}">${inner}</a>${social}</div>`;
      if (data.assets.length) parts.push(`<h4>Assets</h4>` + data.assets.map((r) =>
        link(assetHref(r.asset), `${icon('assets', 'searchresulticon', 16)}<strong>${highlightMatch(r.asset.ticker, q)}</strong> ${highlightMatch(r.asset.name, q)} <span class="muted">${layerBadge('calculated')} ${esc(r.verdict)}, score ${minusText(r.score)}</span>`)).join(''));
      if (data.traders.length) parts.push(`<h4>Traders</h4>` + data.traders.map((r) => {
        const m = richMetrics(r);
        return link(esc(traderHref(r) || '#/discover'), `<span class="searchTrader">${traderAvatar(r, 34)}<span class="searchTraderText"><strong>${highlightMatch(traderNameOf(r), q)}</strong><small>${esc([traderMetaText(r, { compactAudience: true }), m.label ? `Calculated: ${m.label}` : null, m.skillScore !== null ? `skill ${scoreText(m.skillScore)}` : null].filter(Boolean).join(' · '))}</small></span></span>`, socialLogoButtons(r, { className: 'socialLogoButtons--search' }));
      }).join(''));
      if (data.theses.length) parts.push(`<h4>Theses</h4>` + data.theses.map((t) =>
        link(`#/thesis/${esc(t.id)}`, `${icon('thesisradar', 'searchresulticon', 16)}<strong>${highlightMatch(t.assetTicker || '', q)}</strong> ${highlightMatch(t.title, q)}`)).join(''));
      box.innerHTML = parts.join('') || emptyBlock('search', 'No matches in tracked records. Try another ticker, trader or thesis.', 'muted searchEmpty');
      box.hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
    } catch {
      if (seq !== searchSeq) return;
      box.innerHTML = emptyBlock('alert', 'Search could not reach the records. Try again in a moment.', 'muted searchEmpty');
      box.hidden = false;
      e.target.setAttribute('aria-expanded', 'true');
    }
  }, 250);
});
$('#globalSearch').addEventListener('keydown', (e) => {
  const box = searchBox();
  if (e.key === 'Escape' && !box.hidden) { e.preventDefault(); closeSearch(); return; }
  if (box.hidden) return;
  const links = [...box.querySelectorAll('[data-search-main]')];
  if (!links.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    searchSel = (searchSel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
    paintSearchSel();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const target = links[searchSel >= 0 ? searchSel : 0];
    if (target.dataset.recent) {
      e.target.value = target.dataset.recent;
      e.target.dispatchEvent(new Event('input', { bubbles: true }));
      return;
    }
    recordRecentSearch(e.target.value);
    closeSearch();
    location.hash = target.getAttribute('href');
  }
});
document.addEventListener('click', (e) => {
  if (e.target.closest('[data-clear-recents]')) {
    try { localStorage.removeItem(RECENT_SEARCH_KEY); } catch { /* blocked */ }
    closeSearch();
    $('#globalSearch').focus();
    return;
  }
  const recent = e.target.closest('[data-recent]');
  if (recent) {
    const input = $('#globalSearch');
    input.value = recent.dataset.recent;
    input.focus();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (!e.target.closest('.globalsearch')) closeSearch();
  if (e.target.closest('#searchResults a')) {
    recordRecentSearch($('#globalSearch').value);
    closeSearch();
  }
});

document.addEventListener('focusout', (e) => {
  if (e.target.closest?.('.globalsearch') && !e.relatedTarget?.closest?.('.globalsearch')) closeSearch();
});
// Command palette: keyboard first, opens instantly with no animation.
// Focus stays inside while open and returns to the opener on close.
const palette = $('#palette');
let paletteSel = 0;
let paletteSeq = 0;
let paletteOpener = null;
function paletteItems(q) {
  const views = NAV.map(([route, label]) => ({ href: `#/${route}`, label, kind: 'View', iconName: route }));
  const needle = q.trim().toLowerCase();
  return needle ? views.filter((v) => v.label.toLowerCase().includes(needle)) : views;
}
async function renderPalette(q) {
  const seq = ++paletteSeq;
  const box = $('#paletteResults');
  let items = paletteItems(q);
  const paint = () => {
    box.innerHTML = items.map((v, i) => `<div class="paletteRow ${i === paletteSel ? 'sel' : ''}"><a data-palette-main href="${esc(v.href)}">${v.trader ? traderAvatar(v.trader, 34) : icon(v.iconName || 'overview', 'paletteicon', 18)}<span class="palettelabel">${esc(v.label)}${v.meta ? `<small class="paletteMeta">${esc(v.meta)}</small>` : ''}</span><span class="kind">${v.kind}</span></a>${v.trader ? socialLogoButtons(v.trader, { className: 'socialLogoButtons--search' }) : ''}</div>`).join('')
      || emptyBlock('search', 'No matches in tracked records.', 'muted paletteEmpty');
    box.dataset.count = items.length;
  };
  paint();
  if (q.trim().length >= 2) {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q.trim())}`);
      if (seq !== paletteSeq || palette.hidden) return; // newer input owns the list
      const extra = [
        ...data.assets.map((r) => ({ href: assetHref(r.asset), label: `${r.asset.ticker} ${r.asset.name}`, meta: `Calculated: ${r.verdict}, score ${minusText(r.score)}`, kind: 'Asset', iconName: 'assets' })),
        ...data.traders.map((r) => ({ href: traderHref(r) || '#/discover', label: traderNameOf(r), meta: [traderMetaText(r, { compactAudience: true }), richMetrics(r).label ? `Calculated: ${richMetrics(r).label}` : null].filter(Boolean).join(' · '), kind: 'Trader', trader: r })),
        ...data.theses.map((t) => ({ href: `#/thesis/${t.id}`, label: t.title, kind: 'Thesis', iconName: 'thesisradar' })),
      ];
      items = [...items, ...extra];
      paint();
    } catch { /* view results stay */ }
  }
}
function openPalette() {
  paletteOpener = document.activeElement;
  palette.hidden = false;
  setBackgroundInert(true);
  paletteSel = 0;
  $('#paletteInput').value = '';
  renderPalette('');
  $('#paletteInput').focus();
}
function closePalette() {
  if (palette.hidden) return;
  palette.hidden = true;
  setBackgroundInert(false);
  paletteSeq += 1;
  focusVisibleOpener(paletteOpener);
  paletteOpener = null;
}
$('#paletteBtn').addEventListener('click', openPalette);
$('#paletteClose')?.addEventListener('click', closePalette);
palette.addEventListener('click', (e) => { if (e.target === palette || e.target.closest('a')) closePalette(); });
let paletteTimer;
$('#paletteInput').addEventListener('input', (e) => {
  paletteSel = 0;
  clearTimeout(paletteTimer);
  const value = e.target.value;
  // View matches paint instantly; record search waits for a pause.
  const box = $('#paletteResults');
  const views = paletteItems(value);
  box.innerHTML = views.map((v, i) => `<div class="paletteRow ${i === paletteSel ? 'sel' : ''}"><a data-palette-main href="${esc(v.href)}">${icon(v.iconName || 'overview', 'paletteicon', 18)}<span class="palettelabel">${esc(v.label)}</span><span class="kind">${v.kind}</span></a></div>`).join('')
    || emptyBlock('search', 'No matches in tracked records.', 'muted paletteEmpty');
  paletteTimer = setTimeout(() => renderPalette(value), 250);
});
// Keyboard shortcuts help: ? opens, Esc closes, focus returns.
const shortcutsPanel = $('#shortcuts');
let shortcutsOpener = null;
function openShortcuts() {
  shortcutsOpener = document.activeElement;
  shortcutsPanel.hidden = false;
  setBackgroundInert(true);
  $('#shortcutsClose').focus();
}
function closeShortcuts() {
  if (shortcutsPanel.hidden) return;
  shortcutsPanel.hidden = true;
  setBackgroundInert(false);
  focusVisibleOpener(shortcutsOpener);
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
  const howOpen = !$('#howModal').hidden;
  const introOpen = !$('#intro').hidden && !$('#intro').classList.contains('leaving');
  const modalOpen = introOpen || howOpen || !palette.hidden || !shortcutsPanel.hidden;
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (!palette.hidden) closePalette();
    else if (!modalOpen) openPalette();
  }
  if (!modalOpen && !isTypingTarget(document.activeElement) && !e.metaKey && !e.ctrlKey && !e.altKey) {
    if (e.key === '?') { e.preventDefault(); openShortcuts(); }
    else if (e.key === '/') { e.preventDefault(); $('#globalSearch').focus(); }
    else if (e.key === 'r' || e.key === 'R') { $('#refreshBtn').click(); }
  }
  if (e.key === 'Escape') {
    if (howOpen) return; // How handler owns its Escape and focus return.
    if (!palette.hidden) closePalette();
    else if (!shortcutsPanel.hidden) closeShortcuts();
    else if (!$('#searchResults').hidden) { closeSearch(); $('#globalSearch').focus(); }
    else if (!$('#avatarMenu').hidden) {
      $('#avatarMenu').hidden = true;
      $('#avatarBtn').setAttribute('aria-expanded', 'false');
      $('#avatarBtn').focus();
    } else if (document.body.classList.contains('navopen')) setNav(false);
  }
  if (!shortcutsPanel.hidden && e.key === 'Tab') { e.preventDefault(); $('#shortcutsClose').focus(); }
  if (!palette.hidden && e.key === 'Tab') {
    // Keep focus inside the dialog: input, close, results, then back.
    const focusables = [$('#paletteInput'), $('#paletteClose'),
      ...$('#paletteResults').querySelectorAll('a,button')]
      .filter((el) => el && !el.hidden && el.offsetParent !== null);
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    else if (!palette.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
  }
  if (!palette.hidden && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter')) {
    // A focused button keeps its own Enter and arrow behaviour.
    if (document.activeElement?.closest?.('button')) return;
    const links = [...$('#paletteResults').querySelectorAll('a[data-palette-main]')];
    if (!links.length) return;
    e.preventDefault();
    if (e.key === 'Enter') {
      const focused = document.activeElement?.closest?.('#paletteResults a[data-palette-main]');
      location.hash = (focused || links[Math.min(paletteSel, links.length - 1)]).getAttribute('href');
      closePalette();
      return;
    }
    paletteSel = (paletteSel + (e.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length;
    links.forEach((a, i) => a.closest('.paletteRow')?.classList.toggle('sel', i === paletteSel));
    links[paletteSel].scrollIntoView({ block: 'nearest' });
  }
});

// Engine convergence visual: three engines, one intelligence node.
const convergence = () => `<section class="converge" aria-label="How the three engines connect">
  <svg viewBox="0 0 920 240" role="img" aria-label="SignalProof, CrowdShift and ThesisRadar converge into TRIAD Intelligence">
    <defs><linearGradient id="convLine" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#20C997"/><stop offset=".55" stop-color="#568CFF"/><stop offset="1" stop-color="#A78BFA"/>
    </linearGradient></defs>
    <path class="flow" d="M250 48 C 430 48, 520 104, 648 116" fill="none" stroke="url(#convLine)" stroke-width="1.6"/>
    <path class="flow" d="M250 120 L648 120" fill="none" stroke="url(#convLine)" stroke-width="1.6"/>
    <path class="flow" d="M250 192 C 430 192, 520 136, 648 124" fill="none" stroke="url(#convLine)" stroke-width="1.6"/>
    <g font-family="Inter, Geist, system-ui, sans-serif">
      <circle cx="238" cy="48" r="7" fill="#20C997" class="nodepulse"/>
      <circle cx="238" cy="120" r="7" fill="#568CFF" class="nodepulse"/>
      <circle cx="238" cy="192" r="7" fill="#A78BFA" class="nodepulse"/>
      <text x="222" y="44" text-anchor="end" fill="var(--text)" font-size="17" font-weight="700">SignalProof</text>
      <text x="222" y="64" text-anchor="end" fill="var(--muted)" font-size="13">Who is trading</text>
      <text x="222" y="116" text-anchor="end" fill="var(--text)" font-size="17" font-weight="700">CrowdShift</text>
      <text x="222" y="136" text-anchor="end" fill="var(--muted)" font-size="13">Where positioning sits</text>
      <text x="222" y="188" text-anchor="end" fill="var(--text)" font-size="17" font-weight="700">ThesisRadar</text>
      <text x="222" y="208" text-anchor="end" fill="var(--muted)" font-size="13">Why they hold it</text>
      <g fill="none" stroke-width="6" stroke-linecap="round" stroke-linejoin="round">
        <path d="M700 82 L668 138" stroke="#20C997"/>
        <path d="M700 82 L732 138" stroke="#568CFF"/>
        <path d="M672 148 H728" stroke="#A78BFA"/>
      </g>
      <path d="M700 112 L712 132 L688 132 Z" fill="var(--text)"/>
      <text x="700" y="178" text-anchor="middle" fill="var(--text)" font-size="18" font-weight="700" letter-spacing="3">TRIAD</text>
      <text x="700" y="200" text-anchor="middle" fill="var(--muted)" font-size="13">One second opinion</text>
    </g>
  </svg>
  <div class="convergeMobile">
    <div>${sectionIcon('signalproof', 52)}<strong class="pos">SignalProof</strong><span>Who is trading</span></div>
    <div>${sectionIcon('crowdshift', 52)}<strong style="color:var(--accent)">CrowdShift</strong><span>Where positioning sits</span></div>
    <div>${sectionIcon('thesisradar', 52)}<strong style="color:var(--ai)">ThesisRadar</strong><span>Why they hold it</span></div>
    <p>One second opinion</p>
  </div></section>`;

// Shared components
const verdictClass = (v) => (v === 'FOLLOW' ? 'follow' : v === 'FADE' ? 'fade' : 'noedge');
const labelClass = (l) => (l === 'Proven' ? 'proven' : l === 'Antiskilled pattern' ? 'anti' : 'noedge');
const watchBtn = (kind, key, label, trader = null, identity = null) => {
  const slug = identity?.slug || null;
  const ticker = identity?.ticker || null;
  const watching = isWatched(state, kind, key, { slug, ticker });
  const social = trader ? socialProfiles(trader) : [];
  const avatarUrl = trader ? safeHttps(unwrapTrader(trader).avatarUrl || trader.avatarUrl) : null;
  return `<button class="chip" type="button" data-watch="${kind}" data-key="${esc(key)}" data-label="${esc(label)}"${slug ? ` data-slug="${esc(slug)}"` : ''}${ticker ? ` data-ticker="${esc(ticker)}"` : ''}${social.length ? ` data-social="${esc(JSON.stringify(social))}"` : ''}${avatarUrl ? ` data-avatar="${esc(avatarUrl)}"` : ''} aria-pressed="${watching}" aria-label="${watching ? 'Stop watching' : 'Watch'} ${esc(label)}">${icon(watching ? 'check' : 'eye', 'btnicon', 15)}<span>${watching ? 'Watching' : 'Watch'}</span></button>`;
};
// Verdict and label pills carry a directional mark so FOLLOW, FADE
// and NO EDGE differ by shape as well as colour.
const VERDICT_MEANINGS = {
  FOLLOW: 'Evidence leans with the crowd, source checked.',
  FADE: 'Crowd looks crowded or late, evidence leans against copying.',
  'NO EDGE': 'No clear advantage. Evidence is balanced or too weak, so TRIAD refuses to push you either way.',
};
const verdictMeaning = (v) => VERDICT_MEANINGS[v] || VERDICT_MEANINGS['NO EDGE'];
const verdictPill = (v) => `<span class="pill ${verdictClass(v)}" title="${esc(verdictMeaning(v))}" aria-label="${esc(v)}. ${esc(verdictMeaning(v))}">${icon(v === 'FOLLOW' ? 'trendingUp' : v === 'FADE' ? 'trendingDown' : 'minus', 'pillicon', 13)}<span>${esc(v)}</span></span>`;
const verdictLegend = () => `<div class="verdictLegend" aria-label="What the three verdicts mean">
  ${['FOLLOW', 'NO EDGE', 'FADE'].map((v) => `<article class="verdictLegendItem ${verdictClass(v)}"><strong>${v}</strong><span>${VERDICT_MEANINGS[v]}</span></article>`).join('')}
</div>`;
const verdictScale = (score, coverage, coverageTotal = 6) => {
  const safeScore = Math.max(-100, Math.min(100, Number(score) || 0));
  const needle = ((safeScore + 100) / 200) * 100;
  const withData = Number(coverage) || 0;
  const total = Number(coverageTotal) || 6;
  return `<div class="verdictScale" role="img" aria-label="Score scale from minus 100 to plus 100. FADE is minus 25 or lower. NO EDGE is above minus 25 and below plus 25. FOLLOW is plus 25 or higher. This score is ${minusText(safeScore)}.">
    <div class="verdictScaleTrack"><span class="verdictScaleZone isFade"></span><span class="verdictScaleZone isNoEdge"></span><span class="verdictScaleZone isFollow"></span><span class="verdictScaleNeedle" style="left:${needle}%"></span></div>
    <div class="verdictScaleLabels"><span>−100<br><strong>FADE</strong></span><span>−25<br><strong>NO EDGE</strong></span><span>+25<br><strong>FOLLOW</strong></span><span>+100</span></div>
    <p class="coveragePlain"><strong>Coverage ${withData} of ${total} signals had data.</strong> Coverage means how many of the six checks TRIAD could actually read. A missing check scores zero and is named. Fewer than two checks with data always reads NO EDGE.</p>
  </div>`;
};
const labelPill = (l) => `<span class="pill ${labelClass(l)}">${icon(l === 'Proven' ? 'check' : l === 'Antiskilled pattern' ? 'alert' : 'minus', 'pillicon', 13)}<span>${esc(l)}</span></span>`;

function assetRow(r, note = '') {
  const a = r.asset;
  return `<a class="row" href="${assetHref(a)}">
    <span class="main"><span class="ticker">${esc(a.ticker)}</span> <span class="muted">${esc(a.name)} · ${esc(a.assetClass || '')}</span>
    <div class="meta">${esc(note || `${r.direction || ''} positioning, net ${r.net === null || r.net === undefined ? 'no data' : minusText(r.net)}, quick coverage ${r.coverage} of ${r.coverageTotal || 5} positioning signals had data. ${verdictMeaning(r.verdict)}`)}</div></span>
    <span class="right">${verdictPill(r.verdict)}<span class="score">${minusText(r.score)}</span></span></a>`;
}
// ---- Live trader identity and rich trader rows ----------------------
// Backend rows arrive in a few closely related shapes: a rich row
// ({ trader, label, skillScore, ... }), a specialist or backer row
// wrapping the same trader, or a plain trader object on evidence and
// activity records. Normalise once here so every surface shows the
// same real person: avatar, name, display name, handle, platform and
// audience, with receipts and watch actions. Internal ids are never
// shown as labels.
const safeHttps = (url) => (typeof url === 'string' && /^https:\/\//i.test(url.trim()) ? url.trim() : null);

// Social redirects: use the recorded profile when present, otherwise
// build the canonical profile from platform plus handle. Handles are
// direct links everywhere, never plain text that looks tappable.
function normalizeExternalUrl(url) {
  const raw = safeHttps(url);
  if (!raw) return null;
  try {
    const u = new URL(raw);
    if (u.hostname === 'twitter.com' || u.hostname === 'www.twitter.com' || u.hostname === 'mobile.twitter.com') u.hostname = 'x.com';
    if (u.hostname === 'telegram.me' || u.hostname === 'www.telegram.me') u.hostname = 't.me';
    return u.toString();
  } catch { return null; }
}
function canonicalSocialUrl(platform, handle) {
  if (!handle || !/^[A-Za-z0-9_.-]+$/.test(handle)) return null;
  const key = String(platform || '').toLowerCase();
  if (key === 'x' || key === 'twitter') return `https://x.com/${handle}`;
  if (key === 'telegram') return `https://t.me/${handle}`;
  if (key === 'youtube') return `https://www.youtube.com/@${handle}`;
  if (key === 'instagram') return `https://www.instagram.com/${handle}`;
  if (key === 'tiktok') return `https://www.tiktok.com/@${handle}`;
  if (key === 'reddit') return `https://www.reddit.com/user/${handle}`;
  if (key === 'linkedin') return `https://www.linkedin.com/in/${handle}`;
  if (key === 'substack') return `https://${handle}.substack.com`;
  return null;
}
function socialPlatformKey(platform, url) {
  const raw = String(platform || '').trim().toLowerCase();
  if (raw === 'twitter') return 'x';
  if (raw) return raw;
  try {
    const host = new URL(url).hostname.replace(/^www\./, '').toLowerCase();
    if (host === 'x.com' || host === 'twitter.com') return 'x';
    if (host === 't.me' || host === 'telegram.me') return 'telegram';
    if (host.endsWith('youtube.com')) return 'youtube';
    if (host.endsWith('instagram.com')) return 'instagram';
    if (host.endsWith('tiktok.com')) return 'tiktok';
    if (host.endsWith('reddit.com')) return 'reddit';
    if (host.endsWith('linkedin.com')) return 'linkedin';
    if (host.endsWith('substack.com')) return 'substack';
  } catch { /* no platform can be inferred */ }
  return '';
}
// Every social identity the record actually carries. The primary
// source comes first in collection, linked accounts and identity
// arrays are added only when present, and duplicates collapse. X and
// Telegram therefore appear together only when both are in the data.
function socialProfiles(input) {
  const t = unwrapTrader(input || {});
  const candidates = [
    { ...t, ...(input?.identity || {}) },
    ...(Array.isArray(input?.linkedAccounts) ? input.linkedAccounts : []),
    ...(Array.isArray(t.linkedAccounts) ? t.linkedAccounts : []),
    ...(Array.isArray(input?.identity?.linkedAccounts) ? input.identity.linkedAccounts : []),
    ...(Array.isArray(t.source?.linkedAccounts) ? t.source.linkedAccounts : []),
    ...(Array.isArray(input?.identities) ? input.identities : []),
    ...(Array.isArray(t.identities) ? t.identities : []),
    ...(Array.isArray(input?.sourceIdentities) ? input.sourceIdentities : []),
    ...(Array.isArray(t.sourceIdentities) ? t.sourceIdentities : []),
    ...(Array.isArray(input?.sources) ? input.sources : []),
    ...(Array.isArray(t.sources) ? t.sources : []),
  ];
  const seen = new Set();
  const profiles = [];
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const handle = candidate.handle ? String(candidate.handle).replace(/^@+/, '') : null;
    const recorded = normalizeExternalUrl(candidate.profileUrl || candidate.url);
    const platform = socialPlatformKey(candidate.platform || candidate.sourcePlatform, recorded);
    const url = recorded || canonicalSocialUrl(platform, handle);
    if (!url || !platform) continue;
    const key = `${platform}:${(handle || url).toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    profiles.push({ platform, handle, url, displayName: candidate.displayName || candidate.name || null });
  }
  const order = { x: 0, telegram: 1 };
  return profiles.sort((a, b) => (order[a.platform] ?? 9) - (order[b.platform] ?? 9));
}
function socialProfileUrl(input) {
  return socialProfiles(input)[0]?.url || null;
}
const SOCIAL_LOGOS = {
  x: '<path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231 5.451-6.231Zm-1.161 17.52h1.833L7.084 4.126H5.117l11.966 15.644Z"/>',
  telegram: '<path d="M21.94 4.48 18.72 19.65c-.24 1.07-.88 1.33-1.78.83l-4.92-3.63-2.37 2.28c-.27.27-.49.49-.99.49l.36-5.08 9.25-8.36c.4-.36-.09-.56-.62-.2L6.72 13.16 1.8 11.62c-1.07-.33-1.09-1.07.22-1.58l19.24-7.42c.89-.33 1.67.22 1.68 1.86Z"/>',
};
function socialLogo(platform) {
  const key = String(platform || '').toLowerCase();
  if (SOCIAL_LOGOS[key]) {
    return `<svg width="18" height="18"  class="socialLogoSvg socialLogoSvg--${key}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${SOCIAL_LOGOS[key]}</svg>`;
  }
  const initial = esc((platformLabel(platform) || '?').slice(0, 1).toUpperCase());
  return `<span class="socialLogoInitial" aria-hidden="true">${initial}</span>`;
}
function socialLogoButtons(input, { className = '' } = {}) {
  const profiles = socialProfiles(input);
  if (!profiles.length) return '';
  const name = traderNameOf(input);
  return `<span class="socialLogoButtons ${className}" aria-label="Social profiles for ${esc(name)}">${profiles.map((profile) => {
    const platform = platformLabel(profile.platform) || 'social';
    const label = `Open ${platform} profile for ${name}${profile.handle ? `, @${profile.handle}` : ''}`;
    return `<a class="socialLogoBtn socialLogoBtn--${esc(profile.platform)}" href="${esc(profile.url)}" ${externalAttrs} title="${esc(label)}" aria-label="${esc(label)}">${socialLogo(profile.platform)}</a>`;
  }).join('')}</span>`;
}
const externalAttrs = 'target="_blank" rel="noopener noreferrer"';
const firstVal = (...vals) => vals.find((v) => v !== null && v !== undefined && v !== '');
const numOrNull = (v) => (v === null || v === undefined || v === '' || Number.isNaN(Number(v)) ? null : Number(v));
const compactNum = (v) => {
  const n = numOrNull(v);
  return n === null ? null : minusText(new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(n));
};
const signedPct = (v) => {
  const n = numOrNull(v);
  return n === null ? 'no data' : `${n > 0 ? '+' : ''}${minusText(n.toFixed(1))}%`;
};
const scoreText = (v) => {
  const n = numOrNull(v);
  if (n === null) return 'no data';
  return minusText(Number.isInteger(n) ? String(n) : n.toFixed(1));
};
const confidenceText = (v) => {
  const n = numOrNull(v);
  if (n === null) return 'no data';
  return `${minusText(Math.round(n <= 1 ? n * 100 : n))}%`;
};
const evidenceScoreText = (v) => {
  const n = numOrNull(v);
  if (n === null) return null;
  return n > 0 && n <= 1 ? `${Math.round(n * 100)}` : scoreText(n);
};

function unwrapTrader(input) {
  if (!input || typeof input !== 'object') return {};
  const nested = (input.trader && typeof input.trader === 'object') ? input.trader : null;
  const identity = (input.identity && typeof input.identity === 'object') ? input.identity : {};
  if (!nested) return { ...identity, ...input };
  const merged = { ...identity, ...nested };
  for (const key of ['name', 'slug', 'displayName', 'handle', 'platform', 'audienceCount', 'profileUrl', 'avatarUrl']) {
    if (merged[key] === null || merged[key] === undefined || merged[key] === '') merged[key] = input[key] ?? identity[key];
  }
  if (!merged.platform && identity.sourcePlatform) merged.platform = identity.sourcePlatform;
  return merged;
}
const traderNameOf = (input) => {
  const t = unwrapTrader(input);
  return t.name || t.displayName || (t.handle ? `@${String(t.handle).replace(/^@/, '')}` : null) || input?.traderName || 'Tracked trader';
};
const traderRefOf = (input) => {
  const t = unwrapTrader(input);
  return t.slug || t.handle || t.name || t.displayName || input?.traderName || null;
};
const traderHref = (input) => {
  const ref = traderRefOf(input);
  return ref ? `#/trader/${encodeURIComponent(ref)}` : null;
};
const handleOf = (input) => {
  const h = unwrapTrader(input).handle || input?.handle;
  return h ? String(h).replace(/^@+/, '') : null;
};
function platformLabel(platform) {
  if (!platform) return null;
  const raw = String(platform).trim();
  const known = { x: 'X', twitter: 'Twitter', youtube: 'YouTube', substack: 'Substack', telegram: 'Telegram', discord: 'Discord', instagram: 'Instagram', tiktok: 'TikTok', reddit: 'Reddit', linkedin: 'LinkedIn' };
  return known[raw.toLowerCase()] || raw.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
const audienceOf = (input) => numOrNull(firstVal(unwrapTrader(input).audienceCount, input?.audienceCount, input?.audience));
function traderMetaParts(input, { compactAudience = false } = {}) {
  const t = unwrapTrader(input);
  const handle = handleOf(input);
  const audience = audienceOf(input);
  return [
    handle ? `@${handle}` : null,
    platformLabel(t.platform || input?.platform),
    audience === null ? null : `${compactAudience ? compactNum(audience) : numFmt(audience)} audience`,
  ].filter(Boolean);
}
const traderMetaText = (input, opts) => traderMetaParts(input, opts).join(' · ');

function rankOf(input) {
  const raw = firstVal(input?.rank, input?.ranking?.rank, input?.rankPosition, input?.positionRank);
  const n = numOrNull(raw && typeof raw === 'object' ? firstVal(raw.rank, raw.position, raw.value) : raw);
  return n === null ? null : Math.round(n);
}
function richMetrics(input) {
  const sources = [input, input?.assessment, input?.metrics, input?.rich, input?.richTrader, input?.traderRow, input?.trader, input?.score, input?.ranking]
    .filter((s) => s && typeof s === 'object');
  const pick = (...keys) => {
    for (const source of sources) {
      for (const key of keys) if (source[key] !== null && source[key] !== undefined && source[key] !== '') return source[key];
    }
    return null;
  };
  const windows = pick('windows') || [];
  const w30 = Array.isArray(windows)
    ? (windows.find((w) => String(w.window || w.label || '').toUpperCase().includes('30')) || windows[2] || {})
    : {};
  return {
    label: pick('label', 'skillLabel'),
    skillScore: numOrNull(pick('skillScore', 'skill')),
    sampleSize: numOrNull(pick('sampleSize', 'sample', 'scoredCalls', 'scoredPositionsCount')),
    confidence: numOrNull(pick('confidence')),
    winRate30d: numOrNull(firstVal(pick('winRate30d', 'winRatePercent', 'winRate'), w30.winRatePercentage, w30.winRatePercent)),
    median30d: numOrNull(firstVal(pick('median30d', 'medianReturnPercent', 'medianReturnPercentage'), w30.medianReturnPercentage, w30.medianReturnPercent)),
    average30d: numOrNull(firstVal(pick('average30d', 'averageReturnPercent', 'averageReturnPercentage'), w30.averageReturnPercentage, w30.averageReturnPercent)),
    sharpe30d: numOrNull(firstVal(pick('sharpe30d', 'sharpeRatio', 'sharpe'), w30.sharpeRatio, w30.sharpe)),
    windows,
    directionBias: pick('directionBias', 'bias'),
    rank: rankOf(input),
    evidenceScore: numOrNull(pick('evidenceScore', 'evidence')),
    recentCall: pick('recentCall', 'latestCall', 'lastCall'),
    evaluatedCount: numOrNull(pick('evaluatedCount')),
    winRatePercent: numOrNull(pick('winRatePercent')),
  };
}
function biasText(bias) {
  if (!bias) return null;
  if (typeof bias === 'string') return bias;
  const parts = [];
  if (bias.label) parts.push(bias.label);
  const longCount = numOrNull(bias.longCount);
  const shortCount = numOrNull(bias.shortCount);
  if (longCount !== null || shortCount !== null) parts.push(`${longCount ?? 'no data'} long, ${shortCount ?? 'no data'} short`);
  else if (bias.longPercentage !== undefined && bias.shortPercentage !== undefined) {
    parts.push(`${Math.round(bias.longPercentage)}% long, ${Math.round(bias.shortPercentage)}% short`);
  }
  return parts.length ? parts.join(' · ') : null;
}
function recordTypeOf(item, fallback = null) {
  const type = item?.recordType || item?.type || item?.kind;
  if (type === 'view') return 'trade_view';
  if (['trade_view', 'trading_event', 'position'].includes(type)) return type;
  return fallback;
}
function recordBadges(item) {
  if (Array.isArray(item?.badges) && item.badges.length) return item.badges;
  return [
    item?.assumed ? { label: 'Assumed', detail: 'Centaur inferred this action. It was not stated plainly.' } : null,
    item?.retrospective ? { label: 'Added later', detail: 'This event was recorded after the fact, so timing is weaker evidence.' } : null,
    item?.autoGenerated ? { label: 'Made automatically', detail: 'A system created this event record. No person confirmed it directly.' } : null,
  ].filter(Boolean);
}
function recordBadgesHtml(item) {
  return recordBadges(item).map((badge) => (
    `<span class="pill noedge" title="${esc(badge.detail || badge.label)}">${esc(badge.label)}</span>`
  )).join(' ');
}
function recentCallHtml(call) {
  if (!call) return '';
  if (typeof call === 'string') {
    return `<p class="traderRecentCall"><span>Recent call</span><strong>${esc(call)}</strong></p>`;
  }
  const ticker = call.assetTicker || call.ticker || call.symbol || call.asset?.ticker || call.asset?.symbol || call.asset?.name;
  const direction = call.direction || call.side;
  const recordType = recordTypeOf(call, 'position');
  const label = recordType === 'trade_view'
    ? 'Recent trade view'
    : recordType === 'trading_event' ? 'Recent trading event' : 'Recent position';
  const ret = recordType === 'position'
    ? firstVal(call.return30d, call.openReturnPercent, call.returnPercent, call.returnPercentage)
    : null;
  const when = recordType === 'position'
    ? call.openedAt || call.openAt
    : call.timeOfEvent || call.writtenAt || call.time || call.createdAt;
  const caution = recordBadges(call).map((badge) => badge.label).join(', ');
  const headline = [
    direction ? `${String(direction).replace(/\b\w/g, (c) => c.toUpperCase())}${ticker ? ` ${ticker}` : ''}` : ticker,
    recordType === 'position' && call.state ? call.state : null,
    recordType === 'trade_view' ? 'No position opened. No performance.' : null,
    caution || null,
    ret !== null && ret !== undefined ? signedPct(ret) : null,
    when ? relTime(when) : null,
  ].filter(Boolean).join(' · ');
  const text = call.text || call.title || call.statement;
  if (!headline && !text) return '';
  return `<p class="traderRecentCall"><span>${esc(label)}</span>${headline ? `<strong>${esc(headline)}</strong>` : ''}${text && text !== headline ? `<span class="traderRecentText">${esc(text)}</span>` : ''}</p>`;
}

const AVATAR_COLORS = ['#2456d6', '#0a7a5c', '#6d4fc2', '#b4234d', '#8a5a00', '#0e7490', '#4338ca', '#be185d'];
function traderAvatar(input, size = 48) {
  const t = unwrapTrader(input);
  const px = Math.max(24, Math.min(96, Math.round(size) || 48));
  const seed = String(t.slug || t.handle || t.name || t.displayName || input?.traderName || 'trader');
  let hash = 0;
  for (const ch of seed) hash = ((hash * 31) + ch.charCodeAt(0)) >>> 0;
  const words = String(t.displayName || t.name || t.handle || 'T').replace(/^@/, '').split(/[^A-Za-z0-9]+/).filter(Boolean);
  const initials = (words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] || 'T').slice(0, 2)).toUpperCase();
  const avatarUrl = safeHttps(t.avatarUrl || t.avatar || input?.avatarUrl);
  const avatarSrc = avatarUrl ? `/api/avatar?url=${encodeURIComponent(avatarUrl)}` : null;
  return `<span class="traderAvatar" style="width:${px}px;height:${px}px;flex-basis:${px}px;background:${AVATAR_COLORS[hash % AVATAR_COLORS.length]};font-size:${Math.max(11, Math.round(px * 0.36))}px" aria-hidden="true"><span class="traderInitials">${esc(initials)}</span>${avatarSrc ? `<img class="traderAvatarImg" src="${esc(avatarSrc)}" alt="" width="${px}" height="${px}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}</span>`;
}

function traderIdentity(input, { size = 52, link = true, compactAudience = false } = {}) {
  const t = unwrapTrader(input);
  const name = traderNameOf(input);
  const displayName = t.displayName && String(t.displayName).trim().toLowerCase() !== String(name).trim().toLowerCase()
    ? t.displayName : null;
  const href = link ? traderHref(input) : null;
  const handle = handleOf(input);
  const socialUrl = socialProfileUrl(input);
  // Handle on its own line, platform and audience on the next, so long
  // handles never push the audience into a ragged third line.
  const handleHtml = handle ? (socialUrl ? `<a class="socialHandle" href="${esc(socialUrl)}" ${externalAttrs} aria-label="Open ${esc(name)} on ${esc(platformLabel(t.platform) || 'social')}">@${esc(handle)}</a>` : `@${esc(handle)}`) : null;
  const reach = [
    platformLabel(t.platform) ? esc(platformLabel(t.platform)) : null,
    audienceOf(input) === null ? null : `${compactAudience ? compactNum(audienceOf(input)) : numFmt(audienceOf(input))} audience`,
  ].filter(Boolean).join(' · ');
  const metaParts = [
    handleHtml ? `<span class="traderMetaLine">${handleHtml}</span>` : null,
    reach ? `<span class="traderMetaLine">${reach}</span>` : null,
  ].filter(Boolean);
  return `<div class="traderIdentity">
    ${traderAvatar(input, size)}
    <div class="traderIdentityText">
      <div class="traderNameRow">${href ? `<a class="traderName" href="${esc(href)}">${esc(name)}</a>` : `<strong class="traderName">${esc(name)}</strong>`}</div>
      ${displayName ? `<div class="traderDisplayName">${esc(displayName)}</div>` : ''}
      ${metaParts.length ? `<div class="traderMeta">${metaParts.join('')}</div>` : ''}
    </div>
  </div>`;
}
function traderActions(input, { receiptsLabel = 'Receipts' } = {}) {
  const t = unwrapTrader(input);
  const href = traderHref(input);
  const ref = traderRefOf(input);
  return `<div class="actions traderActions">
    ${href ? `<a class="btn ghost small" href="${esc(href)}"><span>${esc(receiptsLabel)}</span>${btnIcon('arrowRight')}</a>` : ''}
    ${ref ? watchBtn('trader', ref, traderNameOf(input), input) : ''}
    ${socialLogoButtons(input)}
  </div>`;
}
function traderChipContent(input, { showLabel = true } = {}) {
  const m = richMetrics(input);
  const meta = traderMetaText(input, { compactAudience: true });
  // The label sits beside the name as a small tag, never as a separate
  // pill that can collide with the social buttons in a narrow chip.
  return `${traderAvatar(input, 28)}<span class="traderChipText"><span class="traderChipName"><strong>${esc(traderNameOf(input))}</strong>${showLabel && m.label ? labelPill(m.label).replace('<span>Antiskilled pattern</span>', '<span>Antiskilled</span>') : ''}</span>${meta ? `<small>${esc(meta)}</small>` : ''}</span>`;
}
function traderChip(input, opts = {}) {
  const href = traderHref(input);
  const inner = traderChipContent(input, opts);
  const main = href
    ? `<a class="traderChipMain" href="${esc(href)}" aria-label="Open receipts for ${esc(traderNameOf(input))}">${inner}</a>`
    : `<span class="traderChipMain">${inner}</span>`;
  return `<span class="chip traderChip">${main}${socialLogoButtons(input, { className: 'socialLogoButtons--chip' })}</span>`;
}

function traderCard(input, opts = {}) {
  const m = richMetrics(input);
  const rank = opts.rank ?? m.rank;
  const bias = biasText(m.directionBias);
  const hasMetrics = [m.skillScore, m.sampleSize, m.winRate30d, m.median30d, m.evidenceScore].some((v) => v !== null);
  const sub = [
    m.confidence !== null ? `Confidence ${confidenceText(m.confidence)}` : null,
    m.evidenceScore !== null ? `Evidence score ${evidenceScoreText(m.evidenceScore)}` : null,
    m.average30d !== null ? `30 day average ${signedPct(m.average30d)}` : null,
    m.sharpe30d !== null ? `Sharpe ${scoreText(m.sharpe30d)}` : null,
    m.evaluatedCount !== null ? `Evaluated here ${numFmt(m.evaluatedCount)} calls${m.winRatePercent !== null ? ` · asset win rate ${pct(m.winRatePercent)}` : ''}` : null,
    opts.weight !== null && opts.weight !== undefined ? `Backing weight ${Number(opts.weight).toFixed(2)}` : null,
  ].filter(Boolean);
  const metric = (label, value, cls = '') => `<div class="traderMetric"><span>${label}</span><strong class="${cls}">${esc(value)}</strong></div>`;
  return `<article class="card traderCard${opts.variant === 'row' ? ' traderCard--row' : ''}${opts.side ? ` traderCard--${esc(opts.side)}` : ''}">
    <div class="traderCardHead">
      ${traderIdentity(input, { size: opts.avatarSize || 52, compactAudience: true })}
      <div class="traderBadges">
        ${rank ? `<span class="traderRank" aria-label="Ranked number ${rank}">#${rank}</span>` : ''}
        ${opts.side ? `<span class="pill ${opts.side === 'long' ? 'follow' : 'fade'}">${esc(opts.side === 'long' ? 'Long' : 'Short')}</span>` : ''}
        ${m.label ? labelPill(m.label) : ''}
      </div>
    </div>
    ${opts.note ? `<p class="small traderNote">${esc(opts.note)}</p>` : ''}
    ${hasMetrics ? `<div class="traderMetrics">
      ${metric('Skill', scoreText(m.skillScore))}
      ${metric('Calls', m.sampleSize === null ? 'no data' : numFmt(m.sampleSize))}
      ${metric('30d win', pct(m.winRate30d))}
      ${metric('30d median', signedPct(m.median30d), m.median30d === null ? '' : m.median30d >= 0 ? 'pos' : 'neg')}
    </div>` : ''}
    ${sub.length ? `<p class="small muted traderSubmetrics">${esc(sub.join(' · '))}</p>` : ''}
    ${bias ? `<p class="small traderBias"><span>Direction bias</span><strong>${esc(bias)}</strong></p>` : ''}
    ${recentCallHtml(m.recentCall)}
    ${opts.extraHtml || ''}
    ${opts.hideActions ? '' : traderActions(input)}
  </article>`;
}
function traderRow(r, opts = {}) {
  return traderCard(r, { ...opts, variant: 'row' });
}

const humanEventType = (type) => String(type || 'Trade event').replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
function eventChipText(item, kind = 'event') {
  if (!item) return '';
  if (typeof item === 'string') return item;
  const ticker = item.assetTicker || item.ticker || item.symbol || item.asset?.ticker || item.asset?.symbol || item.asset?.name;
  const direction = item.direction || item.side;
  const recordType = recordTypeOf(item, kind === 'view' ? 'trade_view' : 'trading_event');
  const label = recordType === 'trade_view'
    ? 'Trade view'
    : recordType === 'position'
      ? `Position${item.state ? ` ${item.state}` : ''}`
      : `Trading event${item.eventType ? ` ${humanEventType(item.eventType)}` : ''}`;
  const caution = recordBadges(item).map((badge) => badge.label).join(', ');
  return [
    label, direction, ticker, caution || null,
    recordType === 'trade_view' ? 'No performance' : null,
    recordType === 'position' && item.return30d !== null && item.return30d !== undefined
      ? `30 day ${signedPct(item.return30d)}` : null,
  ].filter(Boolean).join(' · ');
}
function activityCard(item, opts = {}) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const trader = item.trader || item;
  const base = unwrapTrader(trader);
  const merged = {
    ...base,
    displayName: base.displayName || item.displayName || item.identity?.displayName,
    handle: base.handle || item.handle || item.identity?.handle,
    platform: base.platform || item.platform || item.identity?.platform,
    audienceCount: base.audienceCount ?? item.audienceCount ?? item.identity?.audienceCount,
    avatarUrl: base.avatarUrl || item.avatarUrl || item.identity?.avatarUrl,
    profileUrl: base.profileUrl || item.profileUrl || item.identity?.profileUrl,
  };
  const url = normalizeExternalUrl(item.url || item.sourceUrl || item.postUrl || item.sourceMessage?.url);
  const events = Array.isArray(item.events)
    ? item.events
    : (recordTypeOf(item) === 'trading_event' ? [item] : []);
  const views = Array.isArray(item.views)
    ? item.views
    : (recordTypeOf(item) === 'trade_view' ? [item] : []);
  const text = item.text || item.title || item.statement || item.message
    || item.sourceMessage?.text;
  return `<article class="card activityCard">
    <div class="activityHead">${traderIdentity(merged, { size: 46 })}
      <span class="activityTime">${esc([options.kindLabel, platformLabel(item.platform || merged.platform), relTime(item.writtenAt || item.createdAt || item.time || item.timeOfEvent)].filter(Boolean).join(' · '))}</span></div>
    ${text ? `<p class="activityText">${esc(text)}</p>` : ''}
    ${events.length || views.length ? `<div class="chips eventChips">${events.map((e) => `<span class="chip eventChip">${esc(eventChipText(e))}</span>`).join('')}${views.map((v) => `<span class="chip eventChip">${esc(eventChipText(v, 'view'))}</span>`).join('')}</div>` : ''}
    <div class="actions traderActions">
      ${traderHref(merged) ? `<a class="btn ghost small" href="${esc(traderHref(merged))}"><span>Receipts</span>${btnIcon('arrowRight')}</a>` : ''}
      ${socialLogoButtons(merged)}
      ${url ? `<a class="btn ghost small" href="${esc(url)}" target="_blank" rel="noopener noreferrer"><span>Source post</span>${btnIcon('arrowUpRight')}</a>` : ''}
    </div>
  </article>`;
}
function portfolioCard(item) {
  const trader = item.trader || item;
  const m = richMetrics(item);
  const rank = rankOf(item);
  const positions = Array.isArray(item.positions) ? item.positions : [];
  const positionRow = (p) => {
    const ticker = p.assetTicker || p.ticker || p.symbol || p.asset?.ticker || p.asset?.symbol || (typeof p.asset === 'string' ? p.asset : null) || p.asset?.name || 'Asset';
    const direction = p.direction || p.side || '';
    const ret = firstVal(p.return30d, p.openReturnPercent, p.returnPercent, p.returnPercentage);
    const opened = p.openedAt || p.openAt || p.openTime;
    return `<li><span><strong>${esc(ticker)}</strong>${direction ? ` <span class="pill ${direction === 'long' ? 'follow' : direction === 'short' ? 'fade' : 'noedge'}">${esc(direction)}</span>` : ''}${p.state ? ` <span class="pill noedge">${esc(p.state)}</span>` : ''}${opened ? `<small>Opened ${esc(humanTime(opened) || 'date unavailable')}</small>` : ''}</span>${ret !== null && ret !== undefined ? `<strong class="${Number(ret) >= 0 ? 'pos' : 'neg'}">${esc(signedPct(ret))}</strong>` : ''}</li>`;
  };
  return `<article class="card portfolioCard">
    <div class="traderCardHead">${traderIdentity(trader, { size: 52 })}
      <div class="traderBadges">${rank ? `<span class="traderRank">#${rank}</span>` : ''}${m.label ? labelPill(m.label) : ''}</div></div>
    <div class="traderMetrics traderMetrics--portfolio">
      <div class="traderMetric"><span>Median return</span><strong class="${item.medianReturnPercent >= 0 ? 'pos' : 'neg'}">${esc(signedPct(item.medianReturnPercent))}</strong></div>
      <div class="traderMetric"><span>Evaluated</span><strong>${item.evaluatedCount === null || item.evaluatedCount === undefined ? 'no data' : `${numFmt(item.evaluatedCount)} calls`}</strong></div>
      ${m.skillScore !== null ? `<div class="traderMetric"><span>Skill</span><strong>${esc(scoreText(m.skillScore))}</strong></div>` : ''}
    </div>
    ${positions.length ? `<ul class="positionList">${positions.slice(0, 6).map(positionRow).join('')}</ul>` : emptyPlain('signalproof', 'No open leader positions returned.')}
    ${traderActions(trader)}
  </article>`;
}

function thesisCard(t, opts = {}) {
  const options = opts && typeof opts === 'object' ? opts : {};
  const backers = Array.isArray(t.backers) ? t.backers : [];
  return `<article class="card thesisCard">
    <p class="tag">${layerBadge('verified')} ${esc(t.assetTicker || '')} · ${t.side === 'long' ? 'Bullish' : t.side === 'short' ? 'Bearish' : 'Mixed'} · ${esc(t.category || '')}</p>
    <h3>${esc(t.title)}</h3>
    <p class="muted">${esc(t.statement || '')}</p>
    <p class="small">Importance ${t.importance === null || t.importance === undefined ? 'no data' : scoreText(t.importance)} · ${t.backerCount ?? backers.length} backers${options.weight !== null && options.weight !== undefined ? ` · backing weight ${minusText(Number(options.weight).toFixed(2))}` : ''}${t.lastSupportAt ? ` · last support ${esc(relTime(t.lastSupportAt))}` : ''}</p>
    ${backers.length ? `<div class="backerBlock"><p class="small muted">Backed by</p><div class="chips backerChips">${backers.map((b) => traderChip(b)).join('')}</div></div>` : ''}
    <p class="small"><strong>Must be true:</strong> ${esc(t.mustBeTrue || 'not stated')}<br><strong>Wrong if:</strong> ${esc(t.wrongIf || 'not stated')}</p>
    <div class="actions"><a class="btn ghost small" href="#/thesis/${esc(t.id)}"><span>Open thesis</span>${btnIcon('arrowRight')}</a>${t.asset ? `<a class="btn ghost small" href="${assetHref(t.asset)}"><span>Open ${esc(assetLabel(t.asset))}</span>${btnIcon('arrowRight')}</a>` : ''}${watchBtn('thesis', String(t.id), t.title)}</div>
  </article>`;
}
function positioningBar(p) {
  const longPct = numOrNull(p?.longPercentage);
  const shortPct = numOrNull(p?.shortPercentage);
  if (!p || longPct === null || shortPct === null) return emptyPlain('crowdshift', 'No positioning summary right now.');
  return `<div class="bar" role="img" aria-label="${minusText(longPct)} percent long"><span class="long" style="width:${longPct}%"></span><span class="short" style="width:${shortPct}%"></span></div>
  <p class="small"><span class="pos">${p.longCount === null || p.longCount === undefined ? 'no data' : minusText(p.longCount)} long (${pct(longPct)})</span> · <span class="neg">${p.shortCount === null || p.shortCount === undefined ? 'no data' : minusText(p.shortCount)} short (${pct(shortPct)})</span></p>`;
}
// Three distinct layers, labelled everywhere they appear. Verified
// source data is Centaur records. Calculated metrics are TRIAD formula
// outputs. AI interpretation is grounded reading, never fact.
const LAYER_LABELS = { verified: 'Verified', calculated: 'Calculated', interpretation: 'AI view', method: 'How it works' };
const LAYER_ICONS = { verified: 'signalproof', calculated: 'crowdshift', interpretation: 'ai', method: 'info' };
const layerBadge = (kind) => `<span class="layerbadge ${kind}">${icon(LAYER_ICONS[kind] || 'info', 'layerbadgeicon', 12)}<span>${LAYER_LABELS[kind] || kind}</span></span>`;
const layerLegend = () => `<p class="layerlegend">${layerBadge('verified')} records ${layerBadge('calculated')} scores ${layerBadge('interpretation')} reading, not fact. <button type="button" class="textLink" data-open-how>How it works</button></p>`;
const sourceLine = (generatedAt) => `<p class="small muted sourceline">${icon('dot', 'sourcedot', 8)}<span>${mode === 'live' ? 'Live data' : mode === 'sample' ? 'Sample data' : 'Data status loading'}${generatedAt ? ` · updated ${esc(relTime(generatedAt))}` : ''}</span></p>`;
const COMP_LABELS = { smartMoney: 'Smart money', crowding: 'Crowding cost', specialists: 'Specialists', leaders: 'Leaders confluence', momentum: 'Momentum and timing', theses: 'Thesis balance' };

// ---- Product features (src/product.js, served at /product.js) ----
// Every block below is a calculated metric over verified records,
// badged as such, with insufficient states named instead of filled.
const insufficientList = (items) => (items?.length
  ? `<div class="insufficient"><p class="small">${icon('info', 'btnicon', 14)} <strong>Insufficient data, named not hidden:</strong></p><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`
  : '');
const methodDetails = (text) => `<details class="method"><summary><span>How this is worked out</span>${icon('chevronDown', 'methodchevron', 16)}</summary><p class="small muted">${esc(text)}</p></details>`;

function identityBlock(layer) {
  const trader = unwrapTrader(layer);
  const idn = identityAttribution({ ...trader, ...(layer.identity || {}) });
  const row = (label, value) => `<div class="idrow"><span>${label}</span><strong>${esc(value ?? 'not in record')}</strong></div>`;
  const socialInput = { ...trader, ...idn, linkedAccounts: idn.linkedAccounts || trader.linkedAccounts };
  return `<article class="card productcard">
    <h3>${layerBadge('verified')} Who this is</h3>
    ${traderIdentity({ ...trader, displayName: trader.displayName || idn.displayName, handle: trader.handle || idn.handle, platform: trader.platform || idn.sourcePlatform, audienceCount: trader.audienceCount ?? idn.audienceCount }, { size: 56, link: false })}
    <p class="small muted">Only what the record shows. A handle never proves ownership, and other accounts are never assumed to be this trader.</p>
    ${row('Name', idn.name || trader.name)}
    ${idn.displayName || trader.displayName ? row('Display name', idn.displayName || trader.displayName) : ''}
    ${row('Platform', platformLabel(idn.sourcePlatform || trader.platform))}
    ${row('Handle', (idn.handle || trader.handle) ? `@${String(idn.handle || trader.handle).replace(/^@/, '')}` : null)}
    ${row('Audience', (idn.audienceCount ?? trader.audienceCount) === null || (idn.audienceCount ?? trader.audienceCount) === undefined ? null : numFmt(idn.audienceCount ?? trader.audienceCount))}
    <p class="small"><strong>Ownership:</strong> ${esc(idn.verifiedOwnershipLabel)}</p>
    <p class="small"><strong>Linked accounts:</strong> ${esc(idn.linkedAccountsLabel)}${idn.linkedAccounts?.length ? ` ${idn.linkedAccounts.map((a) => esc([platformLabel(a.platform), a.handle ? `@${String(a.handle).replace(/^@/, '')}` : a.name].filter(Boolean).join(' '))).join(', ')}` : ''}</p>
    ${socialProfiles(socialInput).length ? `<div class="identitySocials"><span>Profiles</span>${socialLogoButtons(socialInput)}</div>` : '<p class="small muted">No social profile link available.</p>'}
  </article>`;
}

function dnaBlock(layer, compact = false) {
  const a = layer.assessment || {};
  const m = richMetrics(layer);
  const dna = traderDna({
    positions: layer.dnaInputs?.positions || layer.recentPositions || layer.positions || [],
    assetFocus: layer.dnaInputs?.assetFocus || [],
    directionBias: a.directionBias || m.directionBias,
    windows: a.windows || m.windows,
    sampleSize: a.sampleSize ?? m.sampleSize,
  });
  if (compact) {
    const chips = [
      dna.preferredAssets[0] ? `Top asset ${dna.preferredAssets[0].ticker}` : null,
      dna.direction ? dna.direction.label : null,
      dna.concentration ? `${dna.concentration.label} concentration` : null,
      dna.consistency ? dna.consistency.label : null,
    ].filter(Boolean);
    return `<p class="small">${layerBadge('calculated')} <strong>Trader DNA:</strong> ${chips.length ? esc(chips.join(' · ')) : 'not enough data yet'} <a href="${esc(traderHref(layer) || '#/signalproof')}">Full DNA</a></p>`;
  }
  const metric = (title, body, basis) => `<article class="card dnacard"><h4>${title}</h4>${body}${basis ? `<p class="small muted">${esc(basis)}</p>` : ''}</article>`;
  const noData = '<p class="muted">Not enough data yet.</p>';
  return `<section class="section productsec">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} Trader DNA</h2>
    <p>How this trader actually trades, calculated from tracked public calls. Based on ${dna.basis.retrievedPositions} tracked positions and ${dna.basis.scoredSampleSize ?? 'no'} scored calls.</p></div></div>
    <div class="grid grid3">
      ${metric('Preferred assets', dna.preferredAssets.length
        ? `<ul class="dnalist">${dna.preferredAssets.map((f) => `<li><a href="#/asset/${esc(f.slug || f.ticker)}"><strong>${esc(f.ticker)}</strong></a>${f.name ? ` <span class="muted">${esc(f.name)}</span>` : ''} ${f.sharePercentage === null || f.sharePercentage === undefined ? '' : `${f.sharePercentage}%`}${f.positionsCount ? ` · ${f.positionsCount} positions` : ''}</li>`).join('')}</ul>`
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
      ${entries.length ? `<div class="rows">${entries.map((e) => `<a class="row" href="#/asset/${esc(e.slug || e.ticker)}">
        <span class="main"><span class="ticker">${esc(e.ticker)}</span> <span class="muted">${esc(e.name)}${e.assetClass ? ` · ${esc(e.assetClass)}` : ''}</span>
        <div class="meta">${e.reasons.map(esc).join(' · ')}</div>
        <div class="meta">Views: ${esc(e.views.join(', '))}</div></span>
        ${e.verdict ? `<span class="right">${verdictPill(e.verdict)}<span class="score">${minusText(e.score)}</span></span>` : ''}</a>`).join('')}</div>`
        : emptyBlock('assets', 'No assets meet this category right now.')}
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
      <p class="tag"><span class="pill ${severityClass(c.severity)}">${icon('alert', 'pillicon', 13)}<span>${esc(c.severity)} disagreement</span></span></p>
      <h3>${esc(c.title)}</h3>
      <p class="small">${layerBadge('verified')} Why:</p>
      <ul class="recordlist">${c.records.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </article>`).join('')}</div>`
      : emptyBlock('check', 'No disagreement found in the current records.')}
    ${result.checksRun.length ? `<p class="small muted">Checked: ${esc(result.checksRun.join(' · '))}.</p>` : ''}
    ${insufficientList(result.insufficient)}
    ${methodDetails(result.methodology)}
  </section>`;
}

const GRAPH_COLORS = { asset: '#568CFF', trader: '#20C997', thesis: '#A78BFA', evidence: '#FFC24B' };
function graphBlock(data, theses, evidence) {
  const graph = buildIntelligenceGraph({
    asset: data.asset,
    // Rich rows wrap the trader; the graph builder reads plain traders.
    topTraders: {
      long: (data.topTraders?.long || []).map((r) => unwrapTrader(r)),
      short: (data.topTraders?.short || []).map((r) => unwrapTrader(r)),
    },
    specialists: (data.specialists || []).map((s) => ({ ...s, trader: unwrapTrader(s) })),
    theses: (theses || []).map((t) => ({ ...t, backers: (t.backers || []).map((b) => unwrapTrader(b)) })),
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
    return `<text x="${tx}" y="${ty}" text-anchor="${anchor}" fill="var(--text)" font-size="${n.kind === 'asset' ? 19 : 14}" font-weight="${n.kind === 'asset' ? 800 : 600}">${esc(truncate(n.label, n.kind === 'asset' ? 12 : n.kind === 'trader' ? 24 : 21))}</text>`;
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
    <text x="150" y="24" text-anchor="middle" fill="var(--muted)" font-size="12" letter-spacing="2">TRADERS</text>
    <text x="735" y="24" text-anchor="middle" fill="var(--muted)" font-size="12" letter-spacing="2">THESES AND EVIDENCE</text>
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
      : emptyBlock('intelligence', 'No connections for this asset yet.')}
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
      <div class="actions"><a class="btn ghost small" href="${esc(node.href)}"><span>Open ${esc(node.kind)}</span>${btnIcon('arrowRight')}</a></div>`;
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
        dev.supportMix ? `${dev.supportMix.tradeEvents ?? 'no data'} trading events · ${dev.supportMix.tradeViews ?? 'no data'} trade views` : 'No support counts available.')}
      ${metric('Support links', `${dev.links.total} linked`, dev.links.latestAt ? `Latest ${humanTime(dev.links.latestAt)}` : `Showing ${dev.links.shown}`)}
      ${metric('Trend', 'insufficient data', 'History is still building, so growth is not shown yet.')}
    </div>
    ${insufficientList(dev.insufficient)}
    ${methodDetails(dev.methodology)}
  </section>`;
}
// ---- Original upgrades: Copy Cost Clock, Disagreement Map,
// Thesis Stress Test, What Changed Since You Saved. Calculations
// come from /upgrades.js, identical to server and tests.
function upgradesOf(data) {
  return data?.upgrades || verdictUpgrades(data || {});
}
function clockPanel(data) {
  const clock = upgradesOf(data).copyCostClock;
  const pctWidth = clock.available ? clock.decayScore : 0;
  return `<article class="card upgradeCard clockCard">
    <p class="tag">${layerBadge('calculated')} Copy Cost Clock</p>
    <div class="upgradeHead"><strong class="upgradeValue">${esc(clock.label)}</strong>
    <span class="pill ${clock.state === 'fresh' ? 'follow' : clock.state === 'expired' || clock.state === 'stale' ? 'fade' : 'noedge'}">${clock.available ? `decay ${clock.decayScore} of 100` : 'unavailable'}</span></div>
    <div class="decayTrack" role="img" aria-label="Evidence decay score ${clock.available ? clock.decayScore : 'unavailable'} of 100"><span style="width:${pctWidth}%"></span></div>
    <p>${esc(clock.headline)}</p>
    ${clock.available ? `<p class="small muted">Newest timed record ${esc(clock.newest.ageLabel)}. Median record age ${esc(clock.medianAgeLabel)}. ${clock.counts.timed} timed records${clock.counts.flagged ? `, ${clock.counts.flagged} with caution flags cooling faster` : ''}.</p>
    <div class="rows compactRows">${clock.records.slice(0, 4).map((r) => `<div class="row"><span class="main"><strong>${esc(r.label)}</strong><div class="meta">${esc(r.ageLabel)} · freshness ${r.freshness}</div></span></div>`).join('')}</div>` : ''}
    ${methodDetails(clock.methodology)}
  </article>`;
}
function disagreementPanel(data) {
  const map = upgradesOf(data).disagreementMap;
  const voice = (v) => `<div class="voiceRow">
    <span class="main"><strong>${esc(v.name)}</strong><div class="meta">${esc(v.detail)}</div></span>
    <span class="pill ${v.direction === 'long' ? 'follow' : v.direction === 'short' ? 'fade' : 'noedge'}">${esc(v.direction)}${v.strength === null ? '' : ` · ${v.strength}`}</span></div>`;
  return `<article class="card upgradeCard mapCard">
    <p class="tag">${layerBadge('calculated')} Disagreement Map</p>
    <div class="upgradeHead"><strong class="upgradeValue">${map.available ? `Tension ${map.tension}` : 'Tension unavailable'}</strong>
    <span class="pill ${map.tension >= 65 ? 'fade' : map.tension >= 40 ? 'noedge' : 'follow'}">${esc(map.zone)}</span></div>
    <div class="decayTrack tensionTrack" role="img" aria-label="Disagreement tension ${map.available ? map.tension : 'unavailable'} of 100"><span style="width:${map.available ? map.tension : 0}%"></span></div>
    <p>${esc(map.headline)}</p>
    <div class="voiceRows">${map.voices.map(voice).join('')}</div>
    ${methodDetails(map.methodology)}
  </article>`;
}
function stressPanel(data) {
  const stress = upgradesOf(data).stressTest;
  const b = stress.baseline;
  const slider = (key, label, min, max, step, value, note) => `<label class="stressField">
    <span><strong>${label}</strong><output data-stress-out="${key}">${minusText(value)}</output></span>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${value}" data-stress="${key}" aria-label="${label}">
    <small>${note}</small></label>`;
  return `<article class="card upgradeCard stressCard" id="stressCard">
    <p class="tag">${layerBadge('calculated')} Thesis Stress Test · simulation</p>
    <div class="upgradeHead"><strong class="upgradeValue" data-stress-verdict>${esc(stress.baselineResult.verdict)}</strong>
    <span class="pill noedge">simulated score <span data-stress-score>${minusText(stress.baselineResult.score)}</span></span></div>
    <p>${esc(stress.headline)}</p>
    <p class="small muted">Simulation only. Sliders move copies of the retrieved components. Live records do not change, and this is never a forecast.</p>
    <div class="stressGrid">
      ${slider('crowding', 'Crowding cost', 0, 25, 0.5, b.crowding, b.present.crowding ? 'Real crowding penalty magnitude.' : 'No crowding row came back, starts at zero.')}
      ${slider('smartGap', 'Smart money gap', -30, 30, 0.5, b.smartGap, b.present.smartGap ? 'Real smart money component.' : 'No smart money row came back, starts at zero.')}
      ${slider('thesisBalance', 'Thesis balance', -5, 5, 0.25, b.thesisBalance, b.present.thesisBalance ? 'Real thesis balance component.' : 'No thesis balance came back, starts at zero.')}
      ${slider('sourceQuality', 'Source quality', -20, 10, 1, b.sourceQuality, b.present.sourceQuality ? 'Real trader adjustment. Weak source cap still applies.' : 'No trader named, starts at zero.')}
    </div>
    <p class="small" data-stress-note>${stress.baselineResult.capped ? 'Weak source cap applied in simulation, so a weak source cannot carry a follow.' : 'Move a slider to find the flip point.'}</p>
    ${stress.flips.length ? `<div class="rows compactRows">${stress.flips.map((f) => `<div class="row"><span class="main">${esc(f.text)}</span></div>`).join('')}</div>` : ''}
    <div class="actions"><button class="btn ghost small" type="button" data-stress-reset>${btnIcon('refresh')}<span>Reset to real values</span></button></div>
    ${methodDetails(stress.methodology)}
  </article>`;
}
function upgradesSection(data) {
  return `<section class="section upgradesSection">
    <div class="sectionhead"><div><h2>${layerBadge('calculated')} Original checks</h2>
    <p>How late a copy arrives, where voices disagree, and what would flip the verdict.</p></div></div>
    <div class="grid grid3 upgradeGrid">${clockPanel(data)}${disagreementPanel(data)}${stressPanel(data)}</div>
  </section>`;
}
function bindStressTest(data) {
  const card = $('#stressCard');
  if (!card || !data) return;
  const baseline = upgradesOf(data).stressTest.baseline;
  const inputs = [...card.querySelectorAll('[data-stress]')];
  const paint = () => {
    const values = Object.fromEntries(inputs.map((i) => [i.dataset.stress, Number(i.value)]));
    const sim = simulateStress(baseline, values);
    card.querySelector('[data-stress-verdict]').textContent = sim.verdict;
    card.querySelector('[data-stress-score]').textContent = minusText(sim.score);
    card.querySelector('[data-stress-note]').textContent = sim.capped
      ? 'Weak source cap applied in simulation, so a weak source cannot carry a follow.'
      : `Simulated ${sim.verdict} at score ${minusText(sim.score)}. Real verdict stays ${baseline.realVerdict || 'unchanged'} at score ${minusText(baseline.realScore ?? 'no data')}.`;
    for (const input of inputs) {
      const out = card.querySelector(`[data-stress-out="${input.dataset.stress}"]`);
      if (out) out.textContent = minusText(input.value);
    }
  };
  inputs.forEach((i) => i.addEventListener('input', paint));
  card.querySelector('[data-stress-reset]')?.addEventListener('click', () => {
    for (const input of inputs) input.value = baseline[input.dataset.stress];
    paint();
    toast('Stress test reset to real values.');
  });
  paint();
}
const SAVED_CHECK_KEY = 'triadSavedCheckV1';
const SAVED_CHECK_SESSION = 'triadSavedCheckDiffV1';
function savedCheckSnapshot(ov) {
  const items = [];
  const assetRows = [...(ov?.crowded || []), ...(ov?.trending || []), ...(ov?.disagreement || []), ...(ov?.early || [])];
  for (const item of state.watchlists.flatMap((w) => w.items)) {
    if (item.kind === 'asset') {
      const row = assetRows.find((r) => (item.slug && r.asset?.slug === item.slug) || (item.ticker && r.asset?.ticker === item.ticker));
      const thesis = (ov?.thesisDevelopments || []).find((t) => t.asset?.slug === item.slug || t.assetTicker === item.ticker);
      items.push({
        key: item.slug || item.key, kind: 'asset', label: item.label,
        verdict: row?.verdict || null, score: row?.score ?? null,
        crowding: row?.net ?? null, backers: thesis?.backerCount ?? null,
        traderLabel: null, href: `#/asset/${encodeURIComponent(item.slug || item.key)}`,
      });
    } else if (item.kind === 'trader') {
      const row = (ov?.topTraders || []).find((r) => r.slug === item.key || r.trader?.slug === item.key || r.name === item.label);
      items.push({
        key: item.key, kind: 'trader', label: item.label, verdict: null, score: row?.skillScore ?? null,
        crowding: null, backers: null, traderLabel: row?.label || null,
        href: `#/trader/${encodeURIComponent(item.key)}`,
      });
    } else {
      const thesis = (ov?.thesisDevelopments || []).find((t) => String(t.id) === String(item.key));
      items.push({
        key: item.key, kind: 'thesis', label: item.label, verdict: null, score: thesis?.importance ?? null,
        crowding: null, backers: thesis?.backerCount ?? null, traderLabel: null,
        href: `#/thesis/${encodeURIComponent(item.key)}`,
      });
    }
  }
  for (const saved of (state.savedResearch || []).slice(0, 20)) {
    items.push({ key: saved.id || saved.title, kind: 'saved', label: saved.title || 'Saved research', verdict: null, score: null, crowding: null, backers: null, traderLabel: null, href: saved.href || '#/saved' });
  }
  return { at: new Date().toISOString(), mode: mode || ov?.mode || null, items };
}
function savedCheckDiff(ov, { updateBaseline = true } = {}) {
  try {
    const session = sessionStorage.getItem(SAVED_CHECK_SESSION);
    if (session) return JSON.parse(session);
  } catch { /* session storage blocked: compute fresh */ }
  let previous = null;
  try { previous = JSON.parse(localStorage.getItem(SAVED_CHECK_KEY) || 'null'); } catch { previous = null; }
  const current = savedCheckSnapshot(ov);
  const diff = whatChanged(previous, current);
  if (updateBaseline) {
    try { localStorage.setItem(SAVED_CHECK_KEY, JSON.stringify(current)); } catch { /* keep working in memory */ }
    try { sessionStorage.setItem(SAVED_CHECK_SESSION, JSON.stringify(diff)); } catch { /* ignore */ }
  }
  return diff;
}
function whatChangedPanel(diff, { compact = false } = {}) {
  if (!diff) return '';
  return `<section class="section whatChangedSection">
    <div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('watchlist', 42)}<span>What Changed Since You Saved</span></h2>
    <p>${layerBadge('calculated')} ${esc(diff.headline)}${diff.since ? ` Saved check ${esc(humanTime(diff.since) || 'date unavailable')}.` : ''}</p></div>
    <a href="#/watchlists"><span>Open watchlists</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${diff.changes?.length ? `<div class="rows">${diff.changes.slice(0, compact ? 4 : 20).map((c) => `<a class="row" href="${esc(c.href || '#/watchlists')}"><span class="main"><strong>${esc(c.label)}</strong><div class="meta">${esc(c.text)}</div></span><span class="right"><span class="pill noedge">${esc(c.type)}</span></span></a>`).join('')}</div>`
      : emptyPlain('watchlists', diff.firstVisit ? 'Baseline saved on this device. Watch assets, traders or theses, then return to see verdict flips, crowding moves, backer moves and label changes.' : 'Nothing material changed in your saved items since the saved check.')}
    ${methodDetails(diff.methodology)}
  </section>`;
}
function overviewDisagreementPanel(ov) {
  const rows = ov?.disagreementMapRows || [];
  return `<section class="section disagreementOverviewSection">
    <div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('crowdshift', 42)}<span>Disagreement Map</span></h2>
    <p>${layerBadge('calculated')} Where smart money and the crowd point opposite ways. Tension is the gap size, capped at 100.</p></div>
    <a href="#/crowdshift"><span>Open CrowdShift</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${rows.length ? `<div class="grid grid3">${rows.slice(0, 6).map((r) => `<article class="card upgradeCard">
      <p class="tag">${esc(r.asset?.name || 'Asset')} (${esc(r.asset?.ticker || '')})</p>
      <div class="upgradeHead"><strong class="upgradeValue">Tension ${r.tension ?? 'no data'}</strong>${r.verdict ? verdictPill(r.verdict) : ''}</div>
      <div class="decayTrack tensionTrack"><span style="width:${r.tension || 0}%"></span></div>
      <p class="small">Smart money ${esc(r.smartDirection || 'unclear')}, crowd ${esc(r.crowdDirection || 'unclear')}, gap ${r.gap === null ? 'no data' : minusText(r.gap)} points.</p>
      <div class="actions"><a class="btn ghost small" href="${esc(assetHref(r.asset))}"><span>Open asset</span>${btnIcon('arrowRight')}</a></div>
    </article>`).join('')}</div>` : emptyBlock('crowdshift', 'No smart against crowd disagreement rows returned right now.')}
  </section>`;
}

function verdictPanel(data) {
  currentVerdict = data;
  const v = data.verdict;
  const a = data.asset;
  const comps = v.components.map((c) => {
    const width = Math.min(100, Math.abs(c.value) / c.weight * 100);
    const color = !c.present ? '#3A4358' : c.value >= 0 ? 'var(--pos)' : 'var(--neg)';
    const left = c.value >= 0 ? 50 : 50 - width / 2;
    return `<div class="comp"><span>${COMP_LABELS[c.key] || c.key}<div class="small muted">${c.present ? '' : 'no data'}</div></span>
      <span class="track"><span class="fill" style="left:${left}%;width:${width / 2}%;background:${color}"></span></span>
      <strong>${c.present ? signed(c.value) : '0'}</strong></div>`;
  }).join('');
  const trader = data.traderLayer && !data.traderLayer.notFound ? data.traderLayer : null;
  const longTraders = data.topTraders?.long || [];
  const shortTraders = data.topTraders?.short || [];
  const specialists = data.specialists || [];
  const positionedSide = (title, rows, side) => `<section class="positionedSide">
      <h3><span class="pill ${side === 'long' ? 'follow' : 'fade'}">${esc(title)}</span> <span class="muted small">${rows.length} shown</span></h3>
      <div class="rows traderRows">${rows.map((r) => traderCard(r, { side })).join('') || emptyBlock('users', `No top ${side} traders returned for this asset.`)}</div>
    </section>`;
  return `<section class="card" id="verdictCard">
    <p class="tag">Second opinion · ${esc(a.name)} (${esc(a.ticker)}) · ${data.mode === 'live' ? 'live data' : 'sample data'}</p>
    ${layerLegend()}
    <div class="verdictbig ${verdictClass(v.verdict)}">${esc(v.verdict)} <span style="font-size:.45em;color:var(--muted)">score ${minusText(v.score)}</span></div>
    <p class="verdictMeaning">${esc(verdictMeaning(v.verdict))}</p>
    ${verdictLegend()}
    ${verdictScale(v.score, v.coverage, v.coverageTotal)}
    <p>${esc(v.reason)}. Crowd direction ${esc(v.crowdDirection || 'unclear')}.${v.traderAdjustment ? ` ${v.capped ? 'Capped, so a weak source cannot carry a follow.' : ''}` : ''}</p>
    <div class="grid grid3">
      <article class="card engineCard">${sectionIcon('signalproof', 56)}<p class="tag">${layerBadge('calculated')} SignalProof · Trader</p>${trader ? traderIdentity(trader, { size: 46 }) : ''}<p>${esc(data.layers.trader)}</p>${trader ? `<div class="actions traderActions"><a class="btn ghost small" href="${esc(traderHref(trader) || '#/signalproof')}"><span>Receipts</span>${btnIcon('arrowRight')}</a>${socialLogoButtons(trader)}</div>` : ''}</article>
      <article class="card engineCard">${sectionIcon('crowdshift', 56)}<p class="tag">${layerBadge('calculated')} CrowdShift · Trade</p><p>${esc(data.layers.trade)}</p><p>${layerBadge('verified')}</p>${positioningBar(data.positioning)}</article>
      <article class="card engineCard">${sectionIcon('thesisradar', 56)}<p class="tag">${layerBadge('verified')} ThesisRadar · Thesis</p><p>${esc(data.layers.thesis)}</p><a href="#/thesisradar">Explore theses</a></article>
    </div>
    <h3 style="margin-top:18px">${layerBadge('calculated')} What drives the score</h3>${comps}
    ${sourceLine(data.provenance?.retrievedAt || data.generatedAt)}
    <div class="actions">
      <button class="btn small" type="button" id="shareCardBtn">${btnIcon('download')}<span>Download verdict card</span></button>
      <button class="btn ghost small" type="button" id="copyShareBtn">${btnIcon('copy')}<span>Copy share text and link</span></button>
      <button class="btn ghost small" type="button" id="copyBadgeBtn">${btnIcon('copy')}<span>Copy live badge</span></button>
      ${watchBtn('asset', assetRefOf(a), assetLabel(a), null, a)}
      <a class="btn ghost small" href="#/intelligence?q=${esc(assetRefOf(a))}"><span>Full intelligence report</span>${btnIcon('arrowRight')}</a>
    </div>
    <p class="small muted" id="shareStatus"></p>
  </section>
  ${upgradesSection(data)}
  <section class="section positionedSection">
    <div class="sectionhead"><div><h2>${layerBadge('verified')} Traders positioned on ${esc(a.ticker)}</h2>
    <p>Top tracked traders on each side, with the record behind the name.</p></div><a href="#/discover"><span>Discover traders</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    <div class="grid grid2 positionedGrid">
      ${positionedSide('Long', longTraders, 'long')}
      ${positionedSide('Short', shortTraders, 'short')}
    </div>
  </section>
  <section class="section specialistSection">
    <div class="sectionhead"><div><h2>${layerBadge('verified')} Specialists on ${esc(a.ticker)}</h2>
    <p>Traders with an evaluated record on this exact asset.</p></div></div>
    ${specialists.length ? `<div class="grid grid2 specialistGrid">${specialists.map((s) => traderCard(s)).join('')}</div>` : emptyBlock('signalproof', 'No asset specialists returned right now.')}
  </section>
  ${data.thesesFor?.length || data.thesesAgainst?.length ? `<section class="section"><div class="sectionhead"><div><h2>Arguments for and against</h2><p>Ranked theses with backers and wrong if lines.</p></div></div>
    <div class="grid grid2">${[...(data.thesesFor || []), ...(data.thesesAgainst || [])].map((t) => thesisCard({ ...t, assetTicker: a.ticker })).join('')}</div></section>` : ''}`;
}
function bindVerdictActions() {
  bindStressTest(currentVerdict);
  const share = $('#shareCardBtn');
  if (share) share.addEventListener('click', downloadCard);
  const badge = $('#copyBadgeBtn');
  if (badge) badge.addEventListener('click', async () => {
    const t = encodeURIComponent(currentVerdict.asset.ticker);
    const md = `[![TRIAD ${currentVerdict.asset.ticker}](${location.origin}/badge/${t}.svg)](${location.origin}/v/${t})`;
    try { await navigator.clipboard.writeText(md); $('#shareStatus').textContent = 'Live badge markdown copied. It updates from Centaur every five minutes.'; }
    catch { $('#shareStatus').textContent = md; }
  });
  const copy = $('#copyShareBtn');
  if (copy) copy.addEventListener('click', async () => {
    const d = currentVerdict;
    const traderName = d.traderLayer && !d.traderLayer.notFound ? d.traderLayer.trader?.name || '' : '';
    const link = `${location.origin}/v/${encodeURIComponent(d.asset.ticker)}${traderName ? `?trader=${encodeURIComponent(traderName)}` : ''}`;
    const text = `${d.asset.ticker} second opinion: ${d.verdict.verdict} at score ${minusText(d.verdict.score)}. ${verdictMeaning(d.verdict.verdict)} Trader, crowd and thesis checked on @centaur_io data with TRIAD. ${link}`;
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
  // Brand mark drawn from the same segmented geometry as
  // public/brand/logo-icon.svg (64 grid), scaled, round caps.
  const seg = (color, x1, y1, x2, y2) => {
    ctx.strokeStyle = color; ctx.lineWidth = 13; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(30 + x1 * 1.875, 55 + y1 * 1.875);
    ctx.lineTo(30 + x2 * 1.875, 55 + y2 * 1.875); ctx.stroke();
  };
  seg('#20C997', 32, 9, 15.5, 41);
  seg('#568CFF', 32, 9, 48.5, 41);
  seg('#A78BFA', 17.5, 50, 46.5, 50);
  ctx.fillStyle = '#F4F7FC';
  ctx.beginPath();
  ctx.moveTo(30 + 32 * 1.875, 55 + 30 * 1.875);
  ctx.lineTo(30 + 38.5 * 1.875, 55 + 41 * 1.875);
  ctx.lineTo(30 + 25.5 * 1.875, 55 + 41 * 1.875);
  ctx.closePath(); ctx.fill();
  ctx.font = '700 44px sans-serif';
  try { ctx.letterSpacing = '6px'; } catch { /* older canvas: plain wordmark */ }
  ctx.fillText('TRIAD', 185, 132);
  try { ctx.letterSpacing = '0px'; } catch { /* reset best effort */ }
  ctx.font = '400 28px sans-serif'; ctx.fillStyle = '#A7B2C6';
  ctx.fillText('See the trader. Understand the market. Verify the thesis.', 90, 230);
  ctx.font = '800 92px sans-serif';
  ctx.fillStyle = d.verdict.verdict === 'FOLLOW' ? '#20C997' : d.verdict.verdict === 'FADE' ? '#FF5C70' : '#A7B2C6';
  ctx.fillText(`${d.asset.ticker} ${d.verdict.verdict}`, 90, 370);
  ctx.font = '400 34px sans-serif'; ctx.fillStyle = '#F4F7FC';
  ctx.fillText(`Score ${minusText(d.verdict.score)} · coverage ${d.verdict.coverage} of ${d.verdict.coverageTotal} signals had data`, 90, 440);
  ctx.font = '400 25px sans-serif'; ctx.fillStyle = '#F4F7FC';
  ctx.fillText(verdictMeaning(d.verdict.verdict), 90, 478);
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
  if (!mode) {
    const pill = $('#modePill');
    if (pill) {
      pill.innerHTML = `${icon('alert', 'modepillalert', 16)}<span class="modepilllabel">Records unavailable</span>`;
      pill.className = 'modepill';
    }
  }
  const choices = err.choices?.length
    ? `<div class="actions">${err.choices.map((a) => `<a class="btn small" href="${assetHref(a)}"><span>${esc(assetLabel(a))}</span>${btnIcon('arrowRight')}</a>`).join('')}</div>`
    : '';
  view().innerHTML = `<section class="card emptystate emptystate--card">${icon('alert', 'emptyicon', 28)}<h1 style="font-size:32px">${err.choices?.length ? 'Which asset do you mean?' : 'That read failed'}</h1>
    <p class="error">${esc(plainError(err.message))}</p>
    ${choices}
    <p class="muted">Nothing was dressed up as data.</p>
    <div class="actions"><button class="btn small" type="button" id="retryBtn">${btnIcon('refresh')}<span>Try again</span></button>
    <a class="btn ghost small" href="#/overview">${btnIcon('arrowLeft')}<span>Back to dashboard</span></a></div></section>`;
  $('#retryBtn')?.addEventListener('click', () => render({ preserveScroll: true }));
};

function exampleTrader(example) {
  if (!example) return null;
  if (example.trader) return example;
  return {
    ...example,
    trader: {
      name: example.name, slug: example.slug || example.ref, displayName: example.displayName,
      handle: example.handle, platform: example.platform, audienceCount: example.audienceCount,
      profileUrl: example.profileUrl, avatarUrl: example.avatarUrl,
    },
  };
}
const exampleRef = (example) => example?.ref || traderRefOf(exampleTrader(example)) || '';

function checkForm(ticker = '', trader = '', examples = null) {
  const chips = [];
  if (examples?.asset?.ticker) {
    chips.push(`<button class="chip" type="button" data-check="${esc(assetRefOf(examples.asset))}" data-trader="">${esc(assetLabel(examples.asset))} crowd check</button>`);
    for (const example of [examples.weakTrader, examples.strongTrader]) {
      if (!example) continue;
      const rich = exampleTrader(example);
      const meta = [traderMetaText(rich, { compactAudience: true }), richMetrics(rich).label].filter(Boolean).join(' · ');
      chips.push(`<span class="chip traderChip checkTraderChip"><button class="traderChipMain traderChipButton" type="button" data-check="${esc(assetRefOf(examples.asset))}" data-trader="${esc(exampleRef(example))}">${traderAvatar(rich, 30)}<span class="traderChipText"><strong>${esc(examples.asset.ticker)} via ${esc(traderNameOf(rich))}</strong>${meta ? `<small>${esc(meta)}</small>` : ''}</span></button>${socialLogoButtons(rich, { className: 'socialLogoButtons--chip' })}</span>`);
    }
  } // No retrieved examples: no chips. Examples are never hardcoded.
  return `<form class="checkform" id="checkForm">
    <label class="sr" for="tickerInput">Ticker or asset name</label>
    <input id="tickerInput" placeholder="Ticker or asset name" value="${esc(ticker)}" maxlength="40" autocapitalize="characters" spellcheck="false">
    <label class="sr" for="traderInput">Trader name or handle, optional</label>
    <input id="traderInput" placeholder="Trader, optional" value="${esc(trader)}" maxlength="60" spellcheck="false">
    <button class="btn" type="submit"><span>Get second opinion</span>${btnIcon('arrowRight')}</button></form>
    <div class="chips">${chips.join('')}</div>
    <p class="error" id="checkError" role="alert" aria-live="assertive" hidden></p><div id="verdictSlot"></div>`;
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
      err.textContent = e.message;
      err.hidden = false;
      slot.innerHTML = e.choices?.length
        ? `<div class="chips">${e.choices.map((a) => `<button class="chip" type="button" data-check="${esc(assetRefOf(a))}" data-trader="${esc(trader)}">${esc(assetLabel(a))}</button>`).join('')}</div>`
        : '';
      slot.querySelectorAll('[data-check]').forEach((b) => b.addEventListener('click', () => run(b.dataset.check, b.dataset.trader)));
    }
  };
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const ticker = $('#tickerInput').value.trim();
    if (!ticker) {
      const err = $('#checkError');
      err.textContent = 'Enter a ticker or asset name first.';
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
  const src = mode === 'live' ? 'Live data' : mode === 'sample' ? 'Sample data' : 'Data status loading';
  const metric = (num, lbl, definition) => `<article class="metric"><div class="num">${num ?? 'no data'}</div><div class="lbl">${lbl}</div><p class="metricdef">${definition}</p><div class="src">${layerBadge('verified')} ${src}</div></article>`;
  const topTraders = ov.topTraders || [];
  const recentActivity = ov.recentTraderActivity || ov.recentActivity || ov.traderActivity || [];
  const leadersPortfolios = ov.leadersPortfolios || ov.leaderPortfolios || ov.leadersBookPortfolios || [];
  const rankedTraders = firstVal(ov.summary?.rankedTraders, ov.summary?.rankedCandidates, ov.summary?.rankedTraderCount, ov.summary?.rankedTradersRead, ov.summary?.rankedTradersShown, ov.summary?.trackedTradersShown, topTraders.length);
  // A failed component read is no data, never zero. The banner names
  // what is missing in plain words; the metrics below follow suit.
  const signalErrors = ov.signalErrors || {};
  const missingParts = [
    signalErrors.crowdFade ? 'crowded positioning' : null,
    signalErrors.smartMoney ? 'smart against crowd' : null,
    signalErrors.trending ? 'trending assets' : null,
    signalErrors.early ? 'early opportunities' : null,
    signalErrors.specialists ? 'specialist ideas' : null,
    signalErrors.leadersBook ? 'leaders book' : null,
    ov.thesesAvailable === false ? 'ranked theses' : null,
    ov.recentTraderActivityError ? 'recent trader activity' : null,
  ].filter(Boolean);
  const degradedBanner = missingParts.length
    ? `<p class="error degradedBanner" role="status">${icon('alert', 'btnicon', 16)}<span>Part of this read is unavailable: ${esc(missingParts.join(', '))}. Those counts read no data, not zero, and nothing is invented to fill the gap.</span></p>`
    : '';
  const crowdedMetric = signalErrors.crowdFade ? null : ov.summary.crowdedCount;
  const disagreementMetric = signalErrors.smartMoney ? null : ov.summary.disagreementCount;
  const thesesMetric = ov.thesesAvailable === false ? null : ov.summary.thesesShown;
  view().innerHTML = `
  <section class="dashhead hero heroPanel">
    <p class="kicker">TRIAD Intelligence · Powered by Centaur</p>
    <h1>Three intelligence engines. One clearer view of the market.</h1>
    <p class="lede">Evaluate the trader, the positioning and the thesis before you copy a trade. Loud calls are easy to copy and expensive to trust, so TRIAD checks the receipts, the crowd and the argument first.</p>
    ${checkForm(params.get('q') || '', params.get('trader') || '', ov.examples)}
  </section>
  ${degradedBanner}
  <section class="metricstrip" aria-label="Intelligence summary">
    ${metric(rankedTraders, 'Ranked traders', 'Traders with a rank in the records returned for this read. Not the full tracked universe.')}
    ${metric(crowdedMetric, 'Crowded trades', 'Assets in the Crowd Fade view among rows returned. One sided positioning, counted in traders, not capital.')}
    ${metric(disagreementMetric, 'Smart against crowd', 'Returned assets where stronger records stand opposite the crowd side.')}
    ${metric(thesesMetric, 'Ranked theses', 'Theses returned in this read, ranked by importance. Popularity is not correctness.')}
  </section>
  ${layerLegend()}
  <section class="section realTradersSection">
    <div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('discover', 42)}<span>Real traders</span></h2><p>${layerBadge('verified')} Ranked by evidence, skill and sample. Audience is shown for identity, never counted as skill.</p></div><a href="#/discover"><span>Discover traders</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${topTraders.length ? `<div class="grid grid3 traderGrid">${topTraders.slice(0, 6).map((r, i) => traderCard(r, { rank: rankOf(r) ?? i + 1 })).join('')}</div>` : emptyBlock('users', 'No ranked traders returned right now.')}
  </section>
  ${convergence()}
  ${overviewDisagreementPanel(ov)}
  ${whatChangedPanel(savedCheckDiff(ov), { compact: true })}
  <div class="editorial">
    <section class="panel"><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('crowdshift', 42)}<span>Market positioning</span></h2><p>Where positioning is one sided right now.</p></div><a href="#/crowdshift"><span>Open CrowdShift</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
      <p class="small muted">Open an asset for the full second opinion.</p>
      <div class="rows">${ov.crowded.map((r) => assetRow(r)).join('') || emptyBlock('crowdshift', signalErrors.crowdFade ? 'Crowded positioning is unavailable in this read.' : 'Nothing crowded right now.')}</div></section>
    <section class="panel"><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('crowdshift', 42)}<span>Smart Money vs Crowd</span></h2><p>${layerBadge('verified')} The disagreement that makes copying dangerous.</p></div></div>
      <div class="rows">${ov.disagreement.slice(0, 5).map((r) => assetRow(r, `Smart ${r.smartDirection}, crowd ${r.crowdDirection}, gap ${r.gap}`)).join('') || emptyBlock('check', signalErrors.smartMoney ? 'Smart against crowd is unavailable in this read.' : 'No disagreement rows right now.')}</div></section>
    <section><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('crowdshift', 42)}<span>Trending assets</span></h2><p>${layerBadge('verified')} Net change over seven days.</p></div></div>
      <div class="rows">${ov.trending.slice(0, 5).map((r) => assetRow(r, `${r.direction}, net change ${signed(r.delta)}`)).join('') || emptyBlock('trendingUp', 'None right now.')}</div></section>
    <section><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('discover', 42)}<span>Early Opportunities</span></h2><p>${layerBadge('verified')} Lightly held, already moving.</p></div></div>
      <div class="rows">${ov.early.map((r) => assetRow(r, `${r.direction}, movement ${pct(r.movementPercent)}, ${r.traderCount} traders`)).join('') || emptyBlock('discover', 'None right now.')}</div></section>
    <section><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('signalproof', 42)}<span>Specialist Ideas</span></h2><p>${layerBadge('verified')} Proven specialists on that exact asset agree.</p></div></div>
      <div class="rows">${(ov.specialists || []).slice(0, 5).map((r) => assetRow(r, `${r.direction}, ${r.specialistCount} specialists`)).join('') || emptyBlock('signalproof', 'None right now.')}</div></section>
    <section><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('signalproof', 42)}<span>Leaders' Book</span></h2><p>${layerBadge('verified')} Where top ranked traders cluster together.</p></div></div>
      <div class="rows">${(ov.leaders || []).slice(0, 5).map((r) => assetRow(r, `${r.direction}, leader net ${signed(r.leaderNet)}, ${r.traderCount ?? 'no data'} leaders`)).join('') || emptyBlock('reports', 'None right now.')}</div></section>
  </div>
  ${sourceLine(ov.generatedAt)}
  <section class="section recentActivitySection">
    <div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('evidence', 42)}<span>Recent trader activity</span></h2><p>${layerBadge('verified')} Original posts from tracked traders, with the trading events and trade views attached.</p></div><a href="#/evidence"><span>Evidence Explorer</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${recentActivity.length ? `<div class="grid grid2 activityGrid">${recentActivity.slice(0, 6).map(activityCard).join('')}</div>` : emptyBlock('evidence', ov.recentTraderActivityError ? 'Recent trader activity is unavailable in this read.' : 'No recent trader posts returned right now.')}
  </section>
  <section class="section leadersPortfolioSection">
    <div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('signalproof', 42)}<span>Leaders portfolios</span></h2><p>${layerBadge('verified')} What top ranked traders currently hold, with evaluated record and open returns.</p></div><a href="#/signalproof"><span>SignalProof</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${leadersPortfolios.length ? `<div class="grid grid3 portfolioGrid">${leadersPortfolios.slice(0, 6).map(portfolioCard).join('')}</div>` : emptyBlock('reports', 'No leaders portfolios returned right now.')}
  </section>
  <section class="section"><div class="sectionhead"><div><h2 class="sectionTitle">${sectionIcon('thesisradar', 42)}<span>Emerging theses</span></h2><p>Strongest ranked arguments across assets.</p></div><a href="#/thesisradar">Open ThesisRadar</a></div>
    <div class="grid grid3">${ov.thesisDevelopments.slice(0, 3).map(thesisCard).join('') || emptyBlock('thesisradar', ov.thesesAvailable === false ? 'Ranked theses are unavailable in this read.' : 'No emerging theses right now.')}</div></section>
  <div class="grid grid2 section">
    <section class="panel"><h2 class="sectionTitle">${sectionIcon('evidence', 42)}<span>Recent evidence</span></h2>
      <p class="muted">${layerBadge('verified')} Original posts and trading events, as published.</p>
      <div class="actions"><a class="btn ghost small" href="#/evidence">Open Evidence Explorer</a></div></section>
    <section class="panel"><h2 class="sectionTitle">${sectionIcon('watchlist', 42)}<span>Watchlist activity</span></h2>
      ${watched.length ? `<div class="chips">${watched.map((i) => `<span class="chip watchedChip"><span>${esc(i.kind)} · ${esc(i.label)}</span>${i.kind === 'trader' ? socialLogoButtons({ name: i.label, linkedAccounts: i.socialProfiles || [] }, { className: 'socialLogoButtons--chip' }) : ''}</span>`).join('')}</div>` : emptyPlain('watchlists', 'Nothing watched yet. Watch an asset and Intelligence Radar alerts derive from fresh reads on refresh. Trader and thesis watches are saved for research and do not raise alerts.')}
      <div class="actions"><a class="btn ghost small" href="#/watchlists">Manage watchlists</a><a class="btn ghost small" href="#/alerts">Intelligence Radar</a></div></section>
  </div>
  ${cliSection('overview', ov.examples)}
  ${mcpSection('overview', ov.examples)}`;
  bindCheckForm();
  if (params.get('q')) $('#checkForm').requestSubmit();
}

async function viewDiscover(params) {
  loading('Reading trader directory');
  const q = params.get('q') || '';
  const platform = params.get('platform') || '';
  const label = params.get('label') || '';
  const minSample = params.get('minSample') || params.get('min_sample') || '';
  const sort = params.get('sort') || 'evidence';
  const page = Math.max(1, Number.parseInt(params.get('page') || '1', 10) || 1);
  const pageSizeParam = params.get('pageSize') || '12';
  const query = new URLSearchParams();
  if (q) query.set('q', q);
  if (platform) query.set('platform', platform);
  if (label) query.set('label', label);
  if (minSample) query.set('minSample', minSample);
  query.set('sort', sort);
  query.set('page', String(page));
  query.set('pageSize', pageSizeParam);
  const data = await api(`/api/discover?${query.toString()}`);
  const traders = data.traders || [];
  const total = numOrNull(data.total) ?? traders.length;
  const currentPage = Math.max(1, numOrNull(data.page) ?? page);
  const pageSize = Math.max(1, numOrNull(data.pageSize) ?? (numOrNull(pageSizeParam) || traders.length || 1));
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const hasMore = typeof data.hasMore === 'boolean' ? data.hasMore : currentPage < totalPages;
  const optionValues = (raw) => (Array.isArray(raw) ? raw : [])
    .map((item) => (item && typeof item === 'object' ? firstVal(item.value, item.name, item.platform, item.label) : item))
    .filter(Boolean).map(String);
  const platformOptions = [...new Map([
    ...optionValues(data.filters?.platforms || data.filters?.platformOptions || data.platforms),
    ...traders.map((r) => unwrapTrader(r).platform).filter(Boolean),
    'X', 'YouTube', 'Substack', 'Telegram', 'Discord', 'Instagram', 'TikTok', 'Reddit',
    ...(platform ? [platform] : []),
  ].map((v) => [String(v).toLowerCase(), v])).values()];
  const labelOptions = [...new Set([
    ...optionValues(data.filters?.labels || data.filters?.labelOptions || data.labels),
    'Proven', 'Mixed', 'Unproven', 'Antiskilled pattern',
    ...(label ? [label] : []),
  ])];
  const sortOptions = [['evidence', 'Evidence score'], ['skill', 'Skill score'], ['winrate', '30 day win rate'], ['sample', 'Sample size'], ['audience', 'Audience'], ['name', 'Name']];
  if (!sortOptions.some(([v]) => v === sort)) sortOptions.unshift([sort, humanEventType(sort)]);
  const discoverHref = (overrides = {}) => {
    const next = new URLSearchParams();
    const values = { q, platform, label, minSample, sort, page: String(currentPage), pageSize: pageSizeParam || String(pageSize), ...overrides };
    for (const [key, value] of Object.entries(values)) if (value) next.set(key, value);
    return `#/discover?${next.toString()}`;
  };
  const firstShown = total === 0 ? 0 : ((currentPage - 1) * pageSize) + 1;
  const lastShown = Math.min(total, ((currentPage - 1) * pageSize) + traders.length);
  view().innerHTML = `
  <p class="kicker">SignalProof</p><h1>Discover traders</h1>
  <p class="lede">Real tracked traders, ordered by evidence first. Card numbers show skill rank. Tracked public calls are scored with a small sample penalty, so the loudest account is rarely the best record.</p>
  <form class="checkform discoverFilters" id="discoverForm">
    <label class="filterField filterField--search"><span>Search</span><input id="discoverQ" aria-label="Search traders by name or handle" placeholder="Name or handle" value="${esc(q)}"></label>
    <label class="filterField"><span>Platform</span><select id="discoverPlatform" aria-label="Filter by platform">
      <option value="" ${platform === '' ? 'selected' : ''}>All platforms</option>
      ${platformOptions.map((v) => `<option value="${esc(v)}" ${platform.toLowerCase() === String(v).toLowerCase() ? 'selected' : ''}>${esc(platformLabel(v))}</option>`).join('')}
    </select></label>
    <label class="filterField"><span>Label</span><select id="discoverLabel" aria-label="Filter by label">
      <option value="" ${label === '' ? 'selected' : ''}>All labels</option>
      ${labelOptions.map((v) => `<option value="${esc(v)}" ${label.toLowerCase() === String(v).toLowerCase() ? 'selected' : ''}>${esc(v)}</option>`).join('')}
    </select></label>
    <label class="filterField"><span>Minimum sample</span><select id="discoverMinSample" aria-label="Minimum scored calls">
      ${[['', 'Any sample'], ['10', '10 calls'], ['20', '20 calls'], ['50', '50 calls'], ['100', '100 calls']].map(([v, l]) => `<option value="${v}" ${minSample === v ? 'selected' : ''}>${l}</option>`).join('')}
      ${minSample && !['10', '20', '50', '100'].includes(minSample) ? `<option value="${esc(minSample)}" selected>${esc(minSample)} calls</option>` : ''}
    </select></label>
    <label class="filterField"><span>Sort</span><select id="discoverSort" aria-label="Sort traders">
      ${sortOptions.map(([v, l]) => `<option value="${esc(v)}" ${sort === v ? 'selected' : ''}>${esc(l)}</option>`).join('')}
    </select></label>
    <button class="btn" type="submit">${btnIcon('search')}<span>Search</span></button>
    ${(q || platform || label || minSample || sort !== 'evidence') ? '<a class="btn ghost" href="#/discover"><span>Clear filters</span></a>' : ''}
  </form>
  <p class="small muted discoverCount">${total === 0 ? 'No traders matched these filters.' : `Showing ${firstShown} to ${lastShown} of ${numFmt(total)} ranked traders · page ${currentPage} of ${totalPages}`}</p>
  ${traders.length ? `<div class="grid grid2 traderGrid discoverGrid">${traders.map((r, i) => traderCard(r, {
    rank: rankOf(r) ?? (['evidence', 'skill'].includes(sort) ? ((currentPage - 1) * pageSize) + i + 1 : null),
  })).join('')}</div>` : emptyBlock('users', 'No tracked traders matched. Try a wider sample or clear the filters.')}
  <nav class="pagination" aria-label="Trader pages">
    ${currentPage > 1 ? `<a class="btn ghost small" href="${esc(discoverHref({ page: String(currentPage - 1) }))}">${btnIcon('arrowLeft')}<span>Previous</span></a>` : '<span class="btn ghost small paginationDisabled" aria-disabled="true">Previous</span>'}
    <span class="paginationInfo">Page ${currentPage} of ${totalPages}</span>
    ${hasMore ? `<a class="btn ghost small" href="${esc(discoverHref({ page: String(currentPage + 1) }))}"><span>Next</span>${btnIcon('arrowRight')}</a>` : '<span class="btn ghost small paginationDisabled" aria-disabled="true">Next</span>'}
  </nav>
  <p class="small muted" style="margin-top:16px">Labels: Proven needs at least 20 scored calls, win rate 58 or above, positive median and skill score 35 or above. Antiskilled pattern is the mirror image. Thin samples read Unproven however hot the streak.</p>`;
  $('#discoverForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const next = new URLSearchParams();
    const values = {
      q: $('#discoverQ').value.trim(),
      platform: $('#discoverPlatform').value,
      label: $('#discoverLabel').value,
      minSample: $('#discoverMinSample').value,
      sort: $('#discoverSort').value,
      page: '1',
      pageSize: pageSizeParam,
    };
    for (const [key, value] of Object.entries(values)) if (value) next.set(key, value);
    location.hash = `#/discover?${next.toString()}`;
  });
}

const firstArray = (...vals) => vals.find((v) => Array.isArray(v)) || [];

function recentPositionsSection(layer) {
  const positions = firstArray(
    layer.recentPositions, layer.positions, layer.trackedPositions,
    layer.openPositions, layer.dnaInputs?.positions,
  ).filter((record) => !recordTypeOf(record) || recordTypeOf(record) === 'position');
  const row = (p) => {
    const ticker = p.assetTicker || p.ticker || p.symbol || p.asset?.ticker || p.asset?.symbol || (typeof p.asset === 'string' ? p.asset : null) || p.asset?.name || 'Asset';
    const direction = p.direction || p.side || '';
    const opened = p.openedAt || p.openAt || p.openTime || p.createdAt;
    const closed = p.closedAt || p.closeAt || p.endAt;
    const ret = firstVal(p.return30d, p.timeBasedPerformances?.['30D']?.returnPercentage);
    const sourceUrl = normalizeExternalUrl(p.sourceUrl || p.url || p.postUrl);
    return `<tr>
      <td>${ticker !== 'Asset' ? `<a href="${p.asset ? assetHref(p.asset) : `#/asset/${esc(ticker)}`}"><strong>${esc(ticker)}</strong></a>` : '<strong>Asset</strong>'}${p.asset?.name && p.asset.name !== ticker ? `<div class="small muted">${esc(p.asset.name)}</div>` : ''}</td>
      <td>${direction ? `<span class="pill ${direction === 'long' ? 'follow' : direction === 'short' ? 'fade' : 'noedge'}">${esc(direction)}</span>` : 'no data'}</td>
      <td>${p.state ? `<span class="pill noedge">${esc(p.state)}</span>` : 'no data'}</td>
      <td>${opened ? esc(humanTime(opened) || 'date unavailable') : 'no data'}</td>
      <td>${closed ? esc(humanTime(closed) || 'date unavailable') : 'Still open'}</td>
      <td class="${ret === null || ret === undefined ? '' : Number(ret) >= 0 ? 'pos' : 'neg'}">${esc(signedPct(ret))}</td>
      <td>${sourceUrl ? `<a href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer">Source</a>` : '<span class="muted">No link</span>'}</td>
    </tr>`;
  };
  return `<section class="section traderProfileSection">
    <div class="sectionhead"><div><h2>${layerBadge('verified')} Recent positions</h2>
    <p>Latest tracked positions for ${esc(traderNameOf(layer))}, newest record first as returned.</p></div></div>
    ${positions.length ? `<div class="card tablewrap profileTable"><table><thead><tr><th>Asset</th><th>Side</th><th>State</th><th>Opened</th><th>Closed</th><th>30 day return</th><th>Source</th></tr></thead>
      <tbody>${positions.slice(0, 20).map(row).join('')}</tbody></table></div>`
      : emptyBlock('signalproof', 'No recent positions returned for this trader.')}
  </section>`;
}

function thesesBackedSection(layer) {
  const items = firstArray(layer.thesesBacked, layer.backedTheses, layer.thesisBackings, layer.theses, layer.backed);
  const cards = items.map((item) => {
    const thesis = item.thesis && typeof item.thesis === 'object' ? item.thesis : item;
    if (!thesis.title) return '';
    return thesisCard({
      ...thesis,
      asset: thesis.asset || item.asset || null,
      assetTicker: thesis.assetTicker || thesis.asset?.ticker || item.assetTicker || item.asset?.ticker || null,
      backers: thesis.backers || item.backers || [],
    }, { weight: firstVal(item.weight, thesis.weight) });
  }).filter(Boolean);
  return `<section class="section traderProfileSection">
    <div class="sectionhead"><div><h2>${layerBadge('verified')} Theses backed</h2>
    <p>Arguments this trader has put weight behind.</p></div><a href="#/thesisradar"><span>ThesisRadar</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${cards.length ? `<div class="grid grid2">${cards.slice(0, 8).join('')}</div>` : emptyBlock('thesisradar', 'No backed theses returned for this trader.')}
  </section>`;
}

function traderEvidenceSection(layer) {
  const raw = firstVal(layer.evidenceItems, layer.evidence, layer.evidenceFeed, layer.feed, layer.messages, layer.sourceMessages, layer.evidenceMessages);
  let items = [];
  if (Array.isArray(raw)) items = raw.map((item) => ({ item, kindLabel: item.kindLabel || item.kind || null }));
  else if (raw && typeof raw === 'object') {
    items = [
      ...firstArray(raw.items, raw.evidenceItems).map((item) => ({ item, kindLabel: 'Evidence' })),
      ...firstArray(raw.feed).map((item) => ({ item, kindLabel: 'Feed post' })),
      ...firstArray(raw.messages, raw.sourceMessages).map((item) => ({ item, kindLabel: 'Source message' })),
      ...firstArray(raw.events).map((item) => ({ item, kindLabel: 'Trading event' })),
    ];
  }
  // Some payloads carry feed and messages beside the evidence field.
  if (!items.length) {
    items = [
      ...firstArray(layer.evidenceFeed, layer.feed).map((item) => ({ item, kindLabel: 'Feed post' })),
      ...firstArray(layer.evidenceMessages, layer.messages, layer.sourceMessages).map((item) => ({ item, kindLabel: 'Source message' })),
      ...firstArray(layer.evidenceEvents, layer.events).map((item) => ({ item, kindLabel: 'Trading event' })),
    ];
  }
  const profileTrader = unwrapTrader(layer);
  const cards = items.slice(0, 8).map(({ item, kindLabel }) => activityCard({
    ...item,
    trader: item.trader || profileTrader,
    platform: item.platform || unwrapTrader(item).platform || profileTrader.platform,
  }, { kindLabel: kindLabel ? humanEventType(kindLabel) : null }));
  return `<section class="section traderProfileSection">
    <div class="sectionhead"><div><h2>${layerBadge('verified')} Evidence and messages</h2>
    <p>Original posts and classified events tied to this trader.</p></div>
    <a href="#/evidence?trader=${esc(encodeURIComponent(traderRefOf(layer) || ''))}"><span>Evidence Explorer</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
    ${cards.length ? `<div class="grid grid2 activityGrid">${cards.join('')}</div>` : emptyBlock('evidence', 'No evidence messages returned for this trader.')}
  </section>`;
}

// Related Calculated alternatives: measures worked out from records
// already retrieved, each with basis, sample and period. They sit
// beside Unavailable metrics and never borrow their names.
function alternativesBlock(alt) {
  if (!alt?.metrics?.length) return '';
  const valueOf = (m) => {
    if (m.display) return m.display;
    if (m.value === null || m.value === undefined) return 'Not enough retrieved data';
    return `${minusText(m.value)} ${m.unit || ''}`.trim();
  };
  return `<div class="metricCoverage alternativesBlock" aria-label="${esc(alt.title || 'Related measures')}">
    <h3>${layerBadge('calculated')} ${esc(alt.title || 'Related measures')}</h3>
    <p class="small muted">${esc(alt.disclaimer || '')}</p>
    <div class="coverageGrid">${alt.metrics.map((m) => `
      <div class="coverageItem altItem"><span>${esc(m.label)}</span><strong>${esc(valueOf(m))}</strong>
      <p class="small muted">${esc(m.basis || '')}</p>
      <p class="small muted">Sample: ${esc(m.sample || 'retrieved records')}.</p></div>`).join('')}</div>
    <p class="small muted">Period: ${esc(alt.period || 'current read')}.</p>
  </div>`;
}

// SignalProof metric coverage: name what the record carries and
// what it does not. Profit factor, drawdown, holding period and
// total return are unavailable in the retrieved record shape, so
// they read Unavailable, never zero. A zero would claim a measured
// value where none exists.
function metricCoverageBlock(layer, m) {
  const a = layer.assessment || {};
  const pick = (...vals) => vals.find((v) => v !== null && v !== undefined && v !== '');
  const rows = [
    ['Sample size', m.sampleSize === null ? null : `${numFmt(m.sampleSize)} scored calls`],
    ['Win rate, 30 day', m.winRate30d === null ? null : pct(m.winRate30d)],
    ['Median return, 30 day', m.median30d === null ? null : signedPct(m.median30d)],
    ['Sharpe ratio, 30 day', m.sharpe30d === null || m.sharpe30d === undefined ? null : scoreText(m.sharpe30d)],
    ['Profit factor', pick(a.profitFactor, layer.profitFactor)],
    ['Maximum drawdown', pick(a.maxDrawdown, a.maximumDrawdown, layer.maxDrawdown)],
    ['Holding period', pick(a.holdingPeriod, a.medianHoldingDays, layer.holdingPeriod)],
    ['Total return', pick(a.totalReturn, a.totalReturnPercent, layer.totalReturn)],
  ];
  return `<div class="metricCoverage" aria-label="SignalProof metric coverage">
    <h3>${layerBadge('calculated')} Metric coverage</h3>
    <div class="coverageGrid">${rows.map(([label, value]) =>
      `<div class="coverageItem"><span>${label}</span><strong>${value === null || value === undefined ? 'Unavailable' : esc(value)}</strong></div>`).join('')}</div>
    <p class="small muted">Methodology: skill rests on scored public calls in the 1, 7 and 30 day windows, with a small sample penalty. Unavailable means the retrieved record carries no such measure. It is never shown as zero, and no label rests on it.</p>
  </div>`;
}
function traderProfile(layer, compareRef = '', compact = false, heading = 'h2') {
  const t = unwrapTrader(layer);
  const a = layer.assessment || {};
  const m = richMetrics(layer);
  const bias = a.directionBias || m.directionBias;
  const windows = firstArray(a.windows, m.windows);
  const reasons = firstArray(a.reasons, layer.reasons);
  const name = traderNameOf(layer);
  const displayName = t.displayName && String(t.displayName).trim().toLowerCase() !== String(name).trim().toLowerCase() ? t.displayName : null;
  const meta = traderMetaText(layer);
  const callRows = (calls) => (calls || []).length ? `<div class="tablewrap"><table><thead><tr><th>Asset</th><th>Side</th><th>State</th><th>1 day</th><th>7 day</th><th>30 day</th><th>Opened</th></tr></thead><tbody>
    ${calls.map((c) => {
      const ticker = c.asset?.ticker || c.assetTicker || c.ticker || 'Asset';
      return `<tr><td><a href="${c.asset ? assetHref(c.asset) : `#/asset/${esc(ticker)}`}">${esc(ticker)}</a>${c.asset?.name ? `<div class="small muted">${esc(c.asset.name)}</div>` : ''}</td><td>${esc(c.direction || c.side || '')}</td><td>${c.state ? `<span class="pill noedge">${esc(c.state)}</span>` : 'no data'}</td><td>${pct(c.return1d)}</td><td>${pct(c.return7d)}</td><td class="${c.return30d >= 0 ? 'pos' : 'neg'}">${pct(c.return30d)}</td><td>${esc(humanTime(c.openAt || c.openedAt) || 'date unavailable')}</td></tr>`;
    }).join('')}
    </tbody></table></div>` : emptyPlain('signalproof', 'No scored calls in the tracked positions.');
  const profileMetric = (label, value, cls = '') => `<div class="traderMetric"><span>${label}</span><strong class="${cls}">${esc(value)}</strong></div>`;
  return `<section class="card traderProfileCard">
    <p class="tag profileEyebrow"><span>SignalProof</span><span aria-hidden="true">·</span><span>Trader receipts</span><span aria-hidden="true">·</span><span>${mode === 'live' ? 'Live data' : mode === 'sample' ? 'Sample data' : 'Data status loading'}</span></p>
    <div class="profileHead">
      ${traderAvatar(layer, compact ? 64 : 80)}
      <div class="profileHeadText">
        <${heading} class="profileName">${esc(name)}</${heading}>
        ${displayName ? `<p class="traderDisplayName profileDisplayName">${esc(displayName)}</p>` : ''}
        ${meta ? `<p class="traderMeta profileMeta">${esc(meta)}</p>` : ''}
        <div class="profileBadges">${m.rank ? `<span class="traderRank">#${m.rank} ranked</span>` : ''}${m.label ? labelPill(m.label) : ''}${socialLogoButtons(layer, { className: 'socialLogoButtons--profile' })}</div>
      </div>
    </div>
    <div class="traderMetrics profileMetrics">
      ${profileMetric('Skill', scoreText(m.skillScore))}
      ${profileMetric('Sample', m.sampleSize === null ? 'no data' : `${numFmt(m.sampleSize)} calls`)}
      ${profileMetric('30 day win', pct(m.winRate30d))}
      ${profileMetric('30 day median', signedPct(m.median30d), m.median30d === null ? '' : m.median30d >= 0 ? 'pos' : 'neg')}
      ${profileMetric('Evidence score', m.evidenceScore === null ? 'no data' : evidenceScoreText(m.evidenceScore))}
      ${profileMetric('Confidence', confidenceText(m.confidence))}
    </div>
    ${layer.recordCounts ? `<div class="traderMetrics profileMetrics" aria-label="Record counts">
      ${profileMetric('Trade views', `${numFmt(layer.recordCounts.tradeViews)} opinions`)}
      ${profileMetric('Trading events', `${numFmt(layer.recordCounts.confirmedTradingEvents)} confirmed of ${numFmt(layer.recordCounts.tradingEvents)}`)}
      ${profileMetric('Positions', `${numFmt(layer.recordCounts.positions)} tracked`)}
    </div>
    <p class="small muted">${esc(layer.recordMethodology || 'Trade views carry no performance. Only positions enter scored calls.')}</p>` : ''}
    ${metricCoverageBlock(layer, m)}
    ${alternativesBlock(layer.alternatives)}
    <div class="profileLayerRow">${layerBadge('calculated')}<p>Skill score <strong>${scoreText(m.skillScore)}</strong><span aria-hidden="true">·</span>Confidence <strong>${confidenceText(m.confidence)}</strong>${m.label ? `<span aria-hidden="true">·</span>Label <strong>${esc(m.label)}</strong>` : ''}<span aria-hidden="true">·</span><a href="#/settings">Formula in Settings</a></p></div>
    ${layer.ranking?.basis ? `<p class="small muted">Ranking basis: ${esc(layer.ranking.basis)}.</p>` : ''}
    ${reasons.length ? `<p>${reasons.map(esc).join('. ')}.</p>` : ''}
    ${recentCallHtml(m.recentCall)}
    <div class="profileLayerRow">${layerBadge('verified')}<p class="small muted">Windows and calls below are Centaur records as retrieved.</p></div>
    ${bias ? `<p class="small">Direction bias ${esc(biasText(bias) || '')}.</p>${typeof bias === 'object' && bias.longCount !== undefined && bias.shortCount !== undefined ? positioningBar({ longCount: bias.longCount, shortCount: bias.shortCount, longPercentage: bias.longPercentage ?? (bias.longCount + bias.shortCount ? (bias.longCount / (bias.longCount + bias.shortCount)) * 100 : 0), shortPercentage: bias.shortPercentage ?? (bias.longCount + bias.shortCount ? (bias.shortCount / (bias.longCount + bias.shortCount)) * 100 : 0) }) : ''}` : ''}
    ${windows.length ? `<div class="tablewrap"><table><thead><tr><th>Window</th><th>Win rate</th><th>Median return</th><th>Average return</th><th>Sharpe</th><th>Scored calls</th></tr></thead><tbody>
    ${windows.map((w) => `<tr><td>${esc(w.window || w.label || '')}</td><td>${pct(firstVal(w.winRatePercentage, w.winRatePercent))}</td><td>${pct(firstVal(w.medianReturnPercentage, w.medianReturnPercent))}</td><td>${pct(firstVal(w.averageReturnPercentage, w.averageReturnPercent))}</td><td>${scoreText(firstVal(w.sharpeRatio, w.sharpe))}</td><td>${firstVal(w.scoredPositionsCount, w.sampleSize, w.evaluatedCount) ?? 'no data'}</td></tr>`).join('')}
    </tbody></table></div>` : ''}
    <div class="grid grid2" style="margin-top:16px">
      <div><h3>Best tracked positions</h3>${callRows(layer.bestCalls)}</div>
      <div><h3>Worst tracked positions</h3>${callRows(layer.worstCalls)}</div>
    </div>
    <p class="small muted profileRecordNote">${esc(layer.note || 'Public calls tracked by Centaur. Not a full brokerage record.')} Social buttons appear only where the record carries a profile.</p>
    <div class="actions">${watchBtn('trader', traderRefOf(layer), name, layer)}
      ${compareRef ? `<a class="btn ghost small" href="#/compare?traders=${esc(encodeURIComponent(traderRefOf(layer) || ''))},${esc(encodeURIComponent(compareRef))}">Compare</a>` : '<a class="btn ghost small" href="#/compare">Compare</a>'}
      <a class="btn ghost small" href="#/reports?type=trader&trader=${esc(encodeURIComponent(traderRefOf(layer) || ''))}">Trader report</a>
      ${socialLogoButtons(layer)}</div>
  </section>
  ${compact ? dnaBlock(layer, true) : `<div class="grid grid2 section">${identityBlock(layer)}
    <article class="card productcard"><h3>${layerBadge('verified')} Record scope</h3>
      <p class="small muted">Based on tracked public calls, not a full brokerage record.</p>
      <p class="small">Retrieved positions for DNA: ${layer.dnaInputs?.positionsRetrieved ?? firstArray(layer.recentPositions, layer.positions).length}. Scored sample behind the skill label: ${m.sampleSize ?? 'no data'}.</p>
      ${meta ? `<p class="small">${esc(meta)}</p>` : ''}
    </article></div>
  ${recentPositionsSection(layer)}
  ${thesesBackedSection(layer)}
  ${traderEvidenceSection(layer)}
  ${dnaBlock(layer)}`}`;
}

const refOf = (r) => traderRefOf(r);
const comparePartner = (rows, selfRef) => {
  const others = (rows || []).filter((r) => refOf(r) !== selfRef);
  if (!others.length) return '';
  const weak = [...others].sort((a, b) => (richMetrics(a).skillScore ?? 0) - (richMetrics(b).skillScore ?? 0))[0];
  return refOf(weak);
};
async function viewSignalProof(params) {
  loading('Reading trader receipts');
  const discover = await api('/api/discover?sort=evidence&page=1&pageSize=24');
  const q = params.get('q') || (discover.traders[0] ? refOf(discover.traders[0]) : '');
  if (!q) {
    view().innerHTML = `<p class="kicker">SignalProof</p><h1>See the trader.</h1>
    ${emptyBlock('users', 'No tracked traders right now. Nothing is invented to fill the gap.')}`;
    return;
  }
  const data = await api(`/api/trader?q=${encodeURIComponent(q)}`);
  view().innerHTML = `
  <p class="kicker">SignalProof</p><h1>See the trader.</h1>
  <p class="lede">Credibility from tracked public calls, with sample size shown and small samples penalised.</p>
  <form class="checkform" id="traderForm"><input id="traderQ" aria-label="Trader name or handle" placeholder="Trader name or handle" value="${esc(q)}"><button class="btn" type="submit">${btnIcon('search')}<span>Check trader</span></button></form>
  <div class="chips traderChips">${discover.traders.slice(0, 6).map((r) => traderChip(r)).join('')}</div>
  ${traderProfile(data.traderLayer, comparePartner(discover.traders, traderRefOf(data.traderLayer)))}
  <section class="section leaderboardSection"><div class="sectionhead"><div><h2>Ranked trader leaderboard</h2><p>Evidence first, with skill, sample and recent call on every row.</p></div><a href="#/discover"><span>Full discovery</span>${icon('chevronRight', 'btnicon', 14)}</a></div>
  <div class="rows traderRows leaderboardRows">${discover.traders.map((r, i) => traderRow(r, { rank: rankOf(r) ?? i + 1 })).join('')}</div></section>`;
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
  view().innerHTML = `<p class="kicker">SignalProof</p>${traderProfile(data.traderLayer, comparePartner(discover.traders, traderRefOf(data.traderLayer)), false, 'h1')}
  <div class="actions"><a class="btn ghost" href="#/signalproof">${btnIcon('arrowLeft')}<span>Back to SignalProof</span></a></div>`;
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
    ${emptyBlock('users', 'Fewer than two tracked traders right now.')}`;
    return;
  }
  const data = await api(`/api/compare?traders=${encodeURIComponent(names)}`);
  const rows = data.traders;
  view().innerHTML = `
  <p class="kicker">SignalProof · Compare</p><h1>Compare traders</h1>
  <p class="lede">Same windows, same rule, sample size in plain sight.</p>
  <form class="checkform" id="compareForm"><input id="compareQ" aria-label="Traders to compare, comma separated" value="${esc(names)}" placeholder="Comma separated names or handles"><button class="btn" type="submit">${btnIcon('users')}<span>Compare</span></button></form>
  <div class="chips traderChips">${discover.traders.slice(0, 8).map((r) => `<span class="chip traderChip"><button class="traderChipMain traderChipButton" type="button" data-addtrader="${esc(refOf(r))}" aria-label="Add ${esc(traderNameOf(r))} to comparison">${icon('plus', 'btnicon', 14)}${traderChipContent(r)}</button>${socialLogoButtons(r, { className: 'socialLogoButtons--chip' })}</span>`).join('')}</div>
  <section class="card tablewrap"><table><thead><tr><th>Trader</th><th>Label</th><th>Skill</th><th>Sample</th><th>30 day win rate</th><th>30 day median</th><th>Audience</th></tr></thead><tbody>
  ${rows.map((l) => {
    const m = richMetrics(l);
    return `<tr><td><div class="compareTraderCell">${traderIdentity(l, { size: 42 })}${socialLogoButtons(l)}</div></td>
    <td>${m.label ? labelPill(m.label) : 'no data'}</td>
    <td>${scoreText(m.skillScore)}</td><td>${m.sampleSize ?? 'no data'}</td>
    <td>${pct(m.winRate30d)}</td><td>${signedPct(m.median30d)}</td>
    <td>${audienceOf(l) === null ? 'no data' : numFmt(audienceOf(l))}</td></tr>`;
  }).join('')}
  </tbody></table></section>
  <div class="grid grid2 section">${rows.map((l) => `<div class="comparecol">${traderProfile(l, comparePartner(discover.traders, traderRefOf(l)), true)}</div>`).join('')}</div>`;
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

function crowdingChangeBlock(trends) {
  const change = trends?.crowdingChange;
  if (!change) return '';
  if (!change.sufficient) {
    return `<article class="card denominatorNote"><h2>${layerBadge('calculated')} Crowding change from captured history</h2>
      <p>${esc(change.note)}</p>
      <p class="small muted">Captures save every 15 minutes in live mode, so this fills in from real history only.</p></article>`;
  }
  return `<article class="card denominatorNote"><h2>${layerBadge('calculated')} Crowding change from captured history</h2>
    <p>${esc(change.note)}</p>
    <div class="coverageGrid">
      <div class="coverageItem"><span>Total crowded net</span><strong>${numFmt(change.earliest.totalAbsNet)} to ${numFmt(change.latest.totalAbsNet)} (${signed(change.changes.totalAbsNetChange)})</strong></div>
      <div class="coverageItem"><span>Crowded rows</span><strong>${numFmt(change.earliest.rows)} to ${numFmt(change.latest.rows)} (${signed(change.changes.rowsChange)})</strong></div>
      <div class="coverageItem"><span>Long crowded rows</span><strong>${numFmt(change.earliest.longRows)} to ${numFmt(change.latest.longRows)}</strong></div>
      <div class="coverageItem"><span>Short crowded rows</span><strong>${numFmt(change.earliest.shortRows)} to ${numFmt(change.latest.shortRows)}</strong></div>
    </div>
    ${change.movers?.length ? `<p class="small">Biggest net moves: ${change.movers.map((m) => `${esc(m.ticker || m.name || 'Asset')} ${signed(m.netEarliest)} to ${signed(m.netLatest)}`).join(' · ')}.</p>` : ''}
    <p class="small muted">Sample: ${change.bundlesWithCrowd} captured bundles since ${esc(humanTime(change.since) || 'first capture')}. Trader counts, not capital.</p>
  </article>`;
}

async function viewCrowdShift() {
  loading('Reading positioning intelligence');
  const [ov, trends] = await Promise.all([
    getOverview(),
    api('/api/history-trends').catch(() => null),
  ]);
  const views = Object.fromEntries((ov.positionViews || []).map((v) => [v.key, v]));
  const calcLine = (key) => {
    const v = views[key];
    if (!v) return '';
    return `<p class="small muted">${v.available ? `Updated ${esc(relTime(v.calculationAt))}` : 'Not available right now'}.</p>`;
  };
  const block = (title, sub, rows, noteFn, key) => `<section class="section"><div class="sectionhead"><div><h2>${title}</h2><p>${sub}</p></div></div>
    ${calcLine(key)}
    <div class="rows">${rows.map((r) => assetRow(r, noteFn(r))).join('') || emptyBlock('crowdshift', 'No rows right now.')}</div></section>`;
  view().innerHTML = `
  <p class="kicker">CrowdShift</p><h1>Understand the market.</h1>
  <p class="lede">Positioning across crypto, equities, commodities and indices.</p>
  ${layerLegend()}
  <article class="card denominatorNote"><h2>How to read these counts</h2>
    <p>Counts are tracked traders, not capital. Net is long count minus short count among traders returned in that view. The denominator is those returned traders, not all market participants and not dollars at risk, so a net of 20 among 22 traders is a different crowd from a net of 20 among 200. Position size and fees are not in the record.</p>
    <p class="small muted">Supported periods: Trending and Early Opportunities measure seven day change. Crowd Fade, Smart Money vs Crowd, Specialist Ideas and Leaders' Book are current positioning snapshots at their calculation time, shown on each view. No other period is calculated or implied.</p>
  </article>
  <p class="small muted">Open an asset for the full second opinion.</p>
  ${alternativesBlock(ov.positioningAlternatives)}
  ${crowdingChangeBlock(trends)}
  ${crowdCategoriesBlock(ov)}
  ${block('Trending', 'Net trader change over seven days.', ov.trending, (r) => `${r.direction}, net change ${signed(r.delta)}, net now ${r.net ?? 'no data'}`, 'trending')}
  ${block('Specialist Ideas', 'Assets where proven specialists on that exact asset agree.', ov.specialists, (r) => `${r.direction}, ${r.specialistCount} specialists`, 'specialists')}
  ${block('Early Opportunities', 'Lightly held and already moving.', ov.early, (r) => `${r.direction}, movement ${pct(r.movementPercent)}, ${r.traderCount} traders`, 'early')}
  ${block('Crowd Fade', 'One sided positioning with the fade direction weighed in the verdict.', ov.crowded, (r) => `Crowded ${r.direction}, net ${r.net}, open return ${pct(r.openReturnPercent)}`, 'crowdFade')}
  ${block('Smart Money vs Crowd', 'Where stronger records stand opposite the loud side.', ov.disagreement, (r) => `Smart ${r.smartDirection}, crowd ${r.crowdDirection}, gap ${r.gap}`, 'smartMoney')}
  ${block("Leaders' Book", 'Where top ranked traders cluster together, confluence weighed in the verdict.', ov.leaders || [], (r) => `${r.direction}, leader net ${signed(r.leaderNet)}, ${r.traderCount ?? 'no data'} leaders`, 'leadersBook')}
  ${sourceLine(ov.generatedAt)}`;
}

function thesisTrendBlock(trends, single = false) {
  const trend = trends?.thesisTrend;
  if (!trend) return '';
  if (!trend.sufficient) {
    return `<article class="card denominatorNote"><h2>${layerBadge('calculated')} Thesis trend from captured history</h2>
      <p>${esc(trend.note)}</p>
      <p class="small muted">No trend is guessed from one read. Captures save every 15 minutes in live mode.</p></article>`;
  }
  const agg = trend.aggregate;
  const own = trend.thesis;
  return `<article class="card denominatorNote"><h2>${layerBadge('calculated')} Thesis trend from captured history</h2>
    <p>${esc(trend.note)}</p>
    ${single && own ? `<div class="coverageGrid">
      <div class="coverageItem"><span>Appearances</span><strong>${numFmt(own.appearances)} of ${numFmt(trend.bundlesWithTheses)} bundles (${pct(own.appearanceSharePercent)})</strong></div>
      <div class="coverageItem"><span>Backers, first to latest seen</span><strong>${own.backersEarliest ?? 'no data'} to ${own.backersLatest ?? 'no data'} (${signed(own.backerChange)})</strong></div>
      <div class="coverageItem"><span>First seen in captures</span><strong>${esc(humanTime(own.firstSeenAt) || 'date unavailable')}</strong></div>
      <div class="coverageItem"><span>Last seen in captures</span><strong>${esc(humanTime(own.lastSeenAt) || 'date unavailable')}</strong></div>
    </div>` : single ? '<p class="small muted">This thesis has not appeared in captured bundles yet, so no trend is claimed for it.</p>' : `<div class="coverageGrid">
      <div class="coverageItem"><span>Captured theses</span><strong>${numFmt(agg.earliest.count)} to ${numFmt(agg.latest.count)} (${signed(agg.countChange)})</strong></div>
      <div class="coverageItem"><span>Total backers</span><strong>${numFmt(agg.earliest.backers)} to ${numFmt(agg.latest.backers)} (${signed(agg.backerChange)})</strong></div>
      <div class="coverageItem"><span>Direction balance</span><strong>${pct(agg.earliest.directionBalance)} to ${pct(agg.latest.directionBalance)} (${signed(agg.directionBalanceChange)} points)</strong></div>
      <div class="coverageItem"><span>Bundles with theses</span><strong>${numFmt(trend.bundlesWithTheses)} since ${esc(humanTime(trend.since) || 'first capture')}</strong></div>
    </div>
    ${trend.movers?.length ? `<p class="small">Biggest backer moves: ${trend.movers.map((m) => `${esc(m.title || 'Thesis')} ${signed(m.backerChange)} backers across ${m.appearances} appearances`).join(' · ')}.</p>` : ''}`}
    <p class="small muted">${esc(agg.basis)}</p>
  </article>`;
}

async function viewThesisRadar(params) {
  loading('Reading ranked theses');
  const side = params.get('side') || '';
  const q = params.get('q') || '';
  const [data, trends] = await Promise.all([
    api(`/api/theses?side=${encodeURIComponent(side)}&q=${encodeURIComponent(q)}`),
    api('/api/history-trends').catch(() => null),
  ]);
  const bull = data.theses.filter((t) => t.side === 'long');
  const bear = data.theses.filter((t) => t.side === 'short');
  view().innerHTML = `
  <p class="kicker">ThesisRadar</p><h1>Verify the thesis.</h1>
  <p class="lede">Ranked arguments with backers, what must be true, and what would prove each one wrong.</p>
  <article class="card denominatorNote"><h2>How thesis ranking works</h2>
    <p>Importance is a Centaur ranking score and backer count is popularity. Neither is correctness, and neither is a probability that the thesis pays. A crowded thesis can be wrong together. Judge each argument by its must be true line, its wrong if line, and the receipts of the traders backing it.</p>
    <p class="small muted">Lifecycle: a thesis is voiced, gathers backers and support, is challenged by opposing theses, and can merge into a surviving thesis or close. The detail page shows the current status, generation and support recency from the record.</p>
  </article>
  ${thesisTrendBlock(trends)}
  <form class="checkform" id="thesisForm">
    <input id="thesisQ" aria-label="Search thesis text" placeholder="Search thesis text" value="${esc(q)}">
    <select id="thesisSide" aria-label="Thesis side">
      <option value="" ${side === '' ? 'selected' : ''}>Both sides</option>
      <option value="long" ${side === 'long' ? 'selected' : ''}>Bullish</option>
      <option value="short" ${side === 'short' ? 'selected' : ''}>Bearish</option>
    </select><button class="btn" type="submit">${btnIcon('filter')}<span>Filter</span></button></form>
  ${data.thesesAvailable ? '' : '<p class="error">Theses are unavailable right now. Nothing is invented to fill the gap.</p>'}
  <div class="grid grid2 section">
    <section><h2>Bullish theses</h2><p class="small muted">${bull.length} ranked${bull.length > 24 ? ', showing the top 24. Search to narrow the list.' : ''}</p><div class="grid" style="margin-top:14px">${bull.slice(0, 24).map(thesisCard).join('') || emptyBlock('trendingUp', 'None match.')}</div></section>
    <section><h2>Bearish theses</h2><p class="small muted">${bear.length} ranked${bear.length > 24 ? ', showing the top 24. Search to narrow the list.' : ''}</p><div class="grid" style="margin-top:14px">${bear.slice(0, 24).map(thesisCard).join('') || emptyBlock('trendingDown', 'None match.')}</div></section>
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
  const trends = await api(`/api/history-trends?thesisId=${encodeURIComponent(t.id ?? id)}`).catch(() => null);
  const backerItems = Array.isArray(data.backers) ? data.backers : (data.backers?.items || t.backers || []);
  const backerTotal = Array.isArray(data.backers) ? data.backers.length : (data.backers?.total ?? t.backerCount ?? backerItems.length);
  const backerReturned = Array.isArray(data.backers) ? data.backers.length : (data.backers?.returned ?? backerItems.length);
  view().innerHTML = `
  <p class="kicker">ThesisRadar · ${esc(data.assetTicker || '')} · ${t.side === 'long' ? 'Bullish' : t.side === 'short' ? 'Bearish' : 'Mixed'}</p>
  <h1>${esc(t.title)}</h1>
  <p class="lede">${esc(t.statement || '')}</p>
  ${data.mergedFromId ? '<p class="small muted">This thesis merged into a surviving thesis. Showing the current version.</p>' : ''}
  ${layerLegend()}
  <div class="grid grid2">
    <article class="card"><h2>${layerBadge('verified')} The argument</h2>
      <p><strong>Must be true:</strong> ${esc(t.mustBeTrue || 'not stated')}</p>
      <p><strong>Wrong if:</strong> ${esc(t.wrongIf || 'not stated')}</p>
      <p class="small muted">Status ${esc(t.status || '')} · category ${esc(t.category || '')} · horizon ${esc(t.horizon || '')} · ${t.backerCount} backers</p>
      <p class="small">${layerBadge('calculated')} Importance is a ranking score, not a fact. Backer count is popularity, not correctness and not a probability.</p>
      <div class="lifecycle" aria-label="Thesis lifecycle">
        <span class="lifecycleStep is-done">Voiced</span><span class="crumbsep" aria-hidden="true">/</span>
        <span class="lifecycleStep ${t.backerCount ? 'is-done' : ''}">Backed</span><span class="crumbsep" aria-hidden="true">/</span>
        <span class="lifecycleStep">Challenged</span><span class="crumbsep" aria-hidden="true">/</span>
        <span class="lifecycleStep ${data.mergedFromId ? 'is-done' : ''}">${data.mergedFromId ? 'Merged' : 'Open or closed by status'}</span>
      </div>
      <p class="small muted">Current status ${esc(t.status || 'not stated')}${t.generation !== null && t.generation !== undefined ? `, generation ${esc(t.generation)}` : ''}${t.firstVoicedAt ? `, first voiced ${esc(humanTime(t.firstVoicedAt) || 'date unavailable')}` : ''}${t.lastSupportAt ? `, last support ${esc(humanTime(t.lastSupportAt) || 'date unavailable')}` : ''}. Support can cool or go stale; the monitor below names recency from the record, never a guessed trend.</p>
      ${t.supportCounts ? `<p class="small">Support: ${t.supportCounts.voices} voices, ${t.supportCounts.tradeEvents} trading events, ${t.supportCounts.tradeViews} trade views.</p>` : ''}
      ${t.debate?.crux ? `<p class="small"><strong>Crux:</strong> ${esc(t.debate.crux)}</p>` : ''}
      <div class="actions">${data.asset ? `<a class="btn ghost small" href="${assetHref(data.asset)}">Open ${esc(assetLabel(data.asset))}</a>` : ''}${watchBtn('thesis', String(t.id), t.title)}</div></article>
    <section class="thesisBackers"><h2>${layerBadge('verified')} Backers</h2>
      <p class="small muted">Showing ${backerReturned} of ${backerTotal} counting backers, strongest weight first.</p>
      <div class="rows traderRows">${backerItems.map((b) => {
        const rich = b.trader || b.name || b.handle ? b : { ...b, trader: { name: b.traderName || 'Tracked trader' } };
        const note = [
          b.reasonsTotal !== null && b.reasonsTotal !== undefined ? `${numFmt(b.reasonsTotal)} reasons` : null,
          b.holding ? `holding ${b.holding}` : null,
          b.firstVoicedAt ? `first voiced ${humanTime(b.firstVoicedAt) || 'date unavailable'}` : null,
          b.lastSupportAt ? `last support ${humanTime(b.lastSupportAt) || 'date unavailable'}` : null,
          b.counts && typeof b.counts === 'object' ? Object.entries(b.counts).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => `${humanEventType(k)} ${v}`).join(' · ') : null,
        ].filter(Boolean).join(' · ');
        return traderCard(rich, { weight: b.weight, note: note || null });
      }).join('') || emptyPlain('users', 'No backers returned.')}</div></section>
  </div>
  ${thesisTrendBlock(trends, true)}
  ${thesisMonitorBlock(data)}
  ${data.contextNote ? `<section class="section"><article class="card"><h2>${layerBadge('interpretation')} Context check</h2>
    <p>${esc(data.contextNote.text)}</p>
    <p class="small muted">Checked ${esc(humanTime(data.contextNote.checkedAt) || 'date unavailable')}. Interpretation sits beside the thesis, never inside it. Citations below are the verified sources it rests on.</p>
    ${(data.contextNote.citations || []).map((c) => {
      const url = normalizeExternalUrl(c.url);
      return `<p class="small">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(c.title)}</a>` : esc(c.title)}${c.publishedOn ? ` · ${esc(c.publishedOn)}` : ''}</p>`;
    }).join('')}</article></section>` : ''}
  <section class="section"><h2>${layerBadge('verified')} Support links</h2>
    <p class="small muted">${data.links?.total ?? (data.links?.items || []).length} linked trading events and trade views from backers. Showing ${(data.links?.items || []).length}.</p>
    <div class="rows">${(data.links?.items || []).map((l) => `<div class="row supportLinkRow"><span class="main">
      ${l.trader ? `<div class="supportTraderRow">${traderIdentity(l.trader, { size: 40 })}${socialLogoButtons(l.trader)}</div>` : ''}
      <strong>${esc(humanEventType(l.kind || 'Support'))}</strong> ${esc(l.direction || '')}${l.eventType ? ` · ${esc(humanEventType(l.eventType))}` : ''}
      <div class="meta">${l.supportAt ? esc(relTime(l.supportAt)) : ''}</div></span>
      ${normalizeExternalUrl(l.url || l.sourceUrl) ? `<a class="btn ghost small" href="${esc(normalizeExternalUrl(l.url || l.sourceUrl))}" target="_blank" rel="noopener noreferrer"><span>Source</span>${btnIcon('arrowUpRight')}</a>` : ''}</div>`).join('') || emptyPlain('intelligence', 'No support links returned.')}</div></section>`;
}

async function viewEvidence(params) {
  const trader = params.get('trader') || '';
  const asset = params.get('asset') || '';
  const type = ['trade_view', 'trading_event', 'position'].includes(params.get('type'))
    ? params.get('type') : 'all';
  loading('Reading source evidence');
  const data = await api(`/api/evidence-explorer?trader=${encodeURIComponent(trader)}&asset=${encodeURIComponent(asset)}&type=${encodeURIComponent(type)}`);
  const errNote = (key) => data.errors?.[key] ? `<p class="error">${esc(humanEventType(key))} unavailable right now. Nothing is invented to fill the gap.</p>` : '';
  const feed = data.feed || [];
  const events = data.events || [];
  const views = data.views || [];
  const positions = data.positions || [];
  const messages = data.messages || [];
  const counts = data.recordCounts || {};
  const show = (recordType) => type === 'all' || type === recordType;
  const recordCard = (record) => {
    const traderRecord = {
      ...unwrapTrader(record.trader || {}),
      platform: unwrapTrader(record.trader || {}).platform || record.platform,
      handle: unwrapTrader(record.trader || {}).handle || record.handle,
    };
    const sourceUrl = normalizeExternalUrl(
      record.url || record.sourceUrl || record.sourceMessage?.url,
    );
    const when = record.timeOfEvent || record.writtenAt || record.openedAt;
    return `<article class="card evidenceEventCard">
      <div class="activityHead">${traderIdentity(traderRecord, { size: 46 })}
        <span class="activityTime">${esc([platformLabel(record.platform || traderRecord.platform), relTime(when)].filter(Boolean).join(' · '))}</span></div>
      <p class="evidenceEventLine"><strong>${esc(eventChipText(record))}</strong> ${recordBadgesHtml(record)}</p>
      ${record.recordType === 'trade_view' ? '<p class="small muted">No position opened. Performance is none, so this opinion never enters scored calls.</p>' : ''}
      ${record.recordType === 'trading_event' ? `<p class="small muted">${record.confirmed ? 'Confirmed trading event.' : `Caution flags cut the evidence weight to ${minusText(record.evidenceWeight)}. It stays visible but does not count as confirmed.`}</p>` : ''}
      ${record.recordType === 'position' ? `<p class="small muted">Position ${esc(record.state || 'state unavailable')}. Opened ${esc(humanTime(record.openedAt) || 'date unavailable')}${record.closedAt ? `, closed ${esc(humanTime(record.closedAt) || 'date unavailable')}` : ', still open'}. 30 day return ${record.return30d === null || record.return30d === undefined ? 'no data' : esc(signedPct(record.return30d))}.</p>` : ''}
      ${record.sourceMessage?.text ? `<p class="activityText">${esc(record.sourceMessage.text)}</p>` : ''}
      <div class="actions traderActions">
        ${traderHref(traderRecord) ? `<a class="btn ghost small" href="${esc(traderHref(traderRecord))}"><span>Receipts</span>${btnIcon('arrowRight')}</a>` : ''}
        ${socialLogoButtons(traderRecord)}
        ${sourceUrl ? `<a class="btn ghost small" href="${esc(sourceUrl)}" target="_blank" rel="noopener noreferrer"><span>Source post</span>${btnIcon('arrowUpRight')}</a>` : ''}
      </div>
    </article>`;
  };
  view().innerHTML = `
  <p class="kicker">Evidence Explorer</p><h1>Original sources.</h1>
  <p class="lede">Trade views, trading events, positions and original source messages from Centaur. Each record kind stays separate, so an opinion is never dressed as a scored position.</p>
  <form class="checkform" id="evidenceForm">
    <input id="evidenceTrader" aria-label="Trader, optional" value="${esc(trader)}" placeholder="Trader, optional">
    <input id="evidenceAsset" aria-label="Ticker, optional" value="${esc(asset)}" placeholder="Ticker, optional">
    <select id="evidenceType" aria-label="Record type">
      <option value="all" ${type === 'all' ? 'selected' : ''}>All record types</option>
      <option value="trade_view" ${type === 'trade_view' ? 'selected' : ''}>Trade views</option>
      <option value="trading_event" ${type === 'trading_event' ? 'selected' : ''}>Trading events</option>
      <option value="position" ${type === 'position' ? 'selected' : ''}>Positions</option>
    </select>
    <button class="btn" type="submit">${btnIcon('filter')}<span>Filter evidence</span></button></form>
  <p class="small muted">${esc(data.note || '')}</p>
  ${data.scope?.trader ? `<div class="chips traderChips">${traderChip(data.scope.trader)}</div>` : ''}
  ${layerLegend()}
  ${sourceLine(data.generatedAt)}
  <div class="traderMetrics" aria-label="Evidence record counts">
    <div class="traderMetric"><span>Trade views</span><strong>${numFmt(counts.tradeViews ?? 0)} opinions</strong></div>
    <div class="traderMetric"><span>Trading events</span><strong>${numFmt(counts.confirmedTradingEvents ?? 0)} confirmed of ${numFmt(counts.tradingEvents ?? 0)}</strong></div>
    <div class="traderMetric"><span>Positions</span><strong>${numFmt(counts.positions ?? 0)} tracked</strong></div>
  </div>
  <p class="small muted">${esc(data.recordMethodology || '')}</p>
  <p class="small muted">Everything on this page is ${layerBadge('verified')} source material. Caution flags are shown on each trading event. No TRIAD score and no Guardian reading is mixed in here.</p>
  ${show('trade_view') || show('trading_event') ? `<section class="section"><h2>${layerBadge('verified')} Partner feed</h2>${errNote('feed')}
    ${feed.length ? `<div class="grid grid2 activityGrid">${feed.map((g) => activityCard(g, { kindLabel: 'Feed post' })).join('')}</div>` : emptyBlock('evidence', 'No feed groups right now.')}</section>` : ''}
  ${show('trade_view') ? `<section class="section"><h2>${layerBadge('verified')} Trade views</h2>
    <p class="small muted">Opinions only. No position opened and performance is none.</p>
    <div class="rows">${views.map(recordCard).join('') || emptyBlock('evidence', 'No trade views in this read.')}</div></section>` : ''}
  ${show('trading_event') ? `<section class="section"><h2>${layerBadge('verified')} Trading events</h2>${errNote('events')}
    <div class="rows">${events.map(recordCard).join('') || emptyBlock('overview', 'No trading events right now.')}</div></section>` : ''}
  ${show('position') ? `<section class="section"><h2>${layerBadge('verified')} Positions</h2>
    <p class="small muted">${esc(data.positionsScope || '')}</p>
    <div class="rows">${positions.map(recordCard).join('') || emptyBlock('signalproof', 'No positions in this scope.')}</div></section>` : ''}
  <section class="section"><h2>${layerBadge('verified')} Source messages</h2>${errNote('messages')}
    ${messages.length ? `<div class="grid grid2 activityGrid">${messages.map((m) => activityCard({
      ...m,
      trader: { ...unwrapTrader(m.trader || {}), handle: unwrapTrader(m.trader || {}).handle || m.handle, platform: unwrapTrader(m.trader || {}).platform || m.platform },
    }, { kindLabel: 'Source message' })).join('')}</div>` : emptyBlock('evidence', 'No messages right now.')}</section>`;
  $('#evidenceForm').addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/evidence?trader=${encodeURIComponent($('#evidenceTrader').value)}&asset=${encodeURIComponent($('#evidenceAsset').value)}&type=${encodeURIComponent($('#evidenceType').value)}`;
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
  const assetOf = (id) => (bundle.assets || []).find((x) => x.id === id) || null;
  const tickerOf = (id) => assetOf(id)?.ticker || assetOf(id)?.symbol || 'Asset';
  if (!viewData || (!viewData.results && !viewData.confluence)) {
    return '<p class="error">Not captured this time.</p>';
  }
  return `<div class="rows">${rows.slice(0, 12).map((r) => `<div class="row">
    <span class="main"><a href="#/asset/${esc(assetOf(r.assetId)?.slug || tickerOf(r.assetId))}"><span class="ticker">${esc(tickerOf(r.assetId))}</span></a>${assetOf(r.assetId)?.name ? ` <span class="muted">${esc(assetOf(r.assetId).name)}</span>` : ''}
    <div class="meta">${esc(r.direction || '')} positioning${r.smart && r.crowd ? ` · smart ${esc(r.smart.direction || '')} net ${r.smart.net === null || r.smart.net === undefined ? 'no data' : minusText(r.smart.net)} · crowd ${esc(r.crowd.direction || '')} net ${r.crowd.net === null || r.crowd.net === undefined ? 'no data' : minusText(r.crowd.net)} · gap ${r.gap === null || r.gap === undefined ? 'no data' : minusText(r.gap)}` : ''}${r.fadeDirection ? ` · fade ${esc(r.fadeDirection)}` : ''}${Array.isArray(r.specialists) ? ` · ${r.specialists.length} specialists` : ''}</div></span>
    <span class="right"><span class="score">net ${minusText(r.net ?? r.netCount ?? r.netNow ?? 'no data')}</span><span class="small muted">${r.traderCount ?? 'no data'} traders${r.delta !== undefined && r.delta !== null ? ` · change ${signed(r.delta)}` : ''}${r.movementPercent !== undefined && r.movementPercent !== null ? ` · movement ${pct(r.movementPercent)}` : ''}</span></span>
  </div>`).join('') || emptyBlock('replay', 'Nothing captured here.')}</div>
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
      <div class="meta">${c.presentEarliest ? `${esc(c.directionEarliest || '')} net ${c.netEarliest === null || c.netEarliest === undefined ? 'no data' : minusText(c.netEarliest)}` : 'absent'} → ${c.presentLatest ? `${esc(c.directionLatest || '')} net ${c.netLatest === null || c.netLatest === undefined ? 'no data' : minusText(c.netLatest)}` : 'absent'}${c.directionChanged ? ' · direction changed' : ''}</div></span>
      <span class="right"><span class="score">net change ${c.netChange === null ? 'no data' : signed(c.netChange)}</span></span></div>`;
  }).join('');
  const mp = compare.changes.marketPositioning;
  return `<article class="card"><h3>${layerBadge('calculated')} Earliest against latest, ${esc(compare.asset)}</h3>
    <p class="small muted">${esc(fmtTime(compare.earliest.capturedAt))} → ${esc(fmtTime(compare.latest.capturedAt))} · ${compare.bundlesWithAsset} of ${compare.snapshotCount} captures include ${esc(compare.asset)}.</p>
    <div class="rows">${changeRows}</div>
    <p class="small">Market positioning ${esc(mp.labelEarliest || 'no data')} ${mp.longPercentageEarliest === null || mp.longPercentageEarliest === undefined ? 'no data' : minusText(mp.longPercentageEarliest)}% long → ${esc(mp.labelLatest || 'no data')} ${mp.longPercentageLatest === null || mp.longPercentageLatest === undefined ? 'no data' : minusText(mp.longPercentageLatest)}% long${mp.longPercentageChange === null ? '' : `, change ${signed(mp.longPercentageChange)} points`}. Theses ${compare.changes.theses.countEarliest ?? 'no data'} → ${compare.changes.theses.countLatest ?? 'no data'}.</p>
    <p class="small muted">Change describes positioning, not a recommendation.</p></article>`;
}

async function viewReplay(params) {
  loading('Loading history');
  const listData = await api('/api/snapshots?limit=100');
  const bundles = listData.snapshots || [];
  const requested = params.get('snapshot') || '';
  const requestedAsset = (params.get('asset') || '').toUpperCase();
  const selectedMeta = bundles.find((b) => b.id === requested || b.capturedAt === requested) || bundles[0] || null;
  let bundle = null;
  if (selectedMeta) {
    const detail = await api(`/api/snapshots/${encodeURIComponent(selectedMeta.id)}`).catch(() => null);
    bundle = detail?.snapshot || null;
  }
  const bundleAsset = bundle?.assets?.find((a) => a.ticker || a.symbol);
  const compareAsset = requestedAsset || (bundleAsset?.ticker || bundleAsset?.symbol || '').toUpperCase();
  const compareData = compareAsset
    ? await api(`/api/snapshots/compare?asset=${encodeURIComponent(compareAsset)}`).catch(() => null)
    : null;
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
    <button class="btn" type="submit">${btnIcon('replay')}<span>View and compare</span></button>
  </form>
  ${bundle ? `
  ${snapshotBanner(bundle, status)}
  ${SNAPSHOT_VIEW_LABELS.map(([key, label]) => `<section class="section"><div class="sectionhead"><div><h2>${label}</h2>
    <p class="small muted">${bundle.recordCounts?.[key] ?? 0} records in this capture</p></div></div>
    ${replayRows(bundle, key)}</section>`).join('')}
  <section class="section"><h2>Theses then</h2>
    ${bundle.theses ? `<div class="rows">${bundle.theses.slice(0, 10).map((t) => `<div class="row"><span class="main"><strong>${esc(t.title || 'Untitled thesis')}</strong>
      <div class="meta">${esc(t.side || '')} · importance ${t.importance ?? 'no data'} · ${t.backerCount ?? 'no data'} backers</div></span></div>`).join('') || emptyPlain('thesisradar', 'No theses captured.')}</div>
      ${bundle.theses.length > 10 ? `<p class="small muted">Showing 10 of ${bundle.theses.length} captured theses.</p>` : ''}`
      : '<p class="error">Theses were not captured this time.</p>'}
  </section>
  <section class="section"><h2>Assets then</h2>
    ${bundle.assetStats ? `<div class="rows">${bundle.assetStats.slice(0, 12).map((s) => {
      const a = (bundle.assets || []).find((x) => x.id === s.assetId);
      const mp = s.summary?.marketPositioning;
      return `<div class="row"><span class="main"><strong>${esc(a?.ticker || a?.symbol || 'Asset')}</strong>
        <div class="meta">${mp ? `${esc(mp.label || '')} · ${mp.longCount ?? 'no data'} long (${mp.longPercentage ?? 'no data'}%) · ${mp.shortCount ?? 'no data'} short (${mp.shortPercentage ?? 'no data'}%)` : 'No positioning summary.'}</div></span></div>`;
    }).join('') || emptyPlain('assets', 'No assets captured.')}</div>`
      : '<p class="error">Assets were not captured this time.</p>'}
  </section>` : '<p class="error">That capture could not be loaded. The history summary above still stands.</p>'}
  <section class="section">${compareHtml(compareData?.compare)}</section>`
  : `<article class="card"><h2>No captures yet</h2>
    <p>History builds automatically from live data, every 15 minutes.</p>
    <p class="small muted">Until two captures contain an asset, the earliest against latest comparison cannot be shown. That honest state is shown rather than filled.</p></article>
  <section class="section">${compareHtml(compareData?.compare)}</section>`}`;
  $('#replayForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    location.hash = `#/replay?snapshot=${encodeURIComponent($('#replaySnapshot').value)}&asset=${encodeURIComponent($('#replayAsset').value.trim())}`;
  });
}

async function viewAssets(params) {
  loading('Reading asset explorer');
  const q = params.get('q') || '';
  const data = await api(`/api/assets?q=${encodeURIComponent(q)}`);
  view().innerHTML = `
  <p class="kicker">Asset Explorer</p><h1>Every asset, three engines.</h1>
  <p class="lede">Positioning and verdict at a glance. Open any asset for traders, theses and the full second opinion.</p>
  <form class="checkform" id="assetForm"><input id="assetQ" aria-label="Search assets" placeholder="Search assets" value="${esc(q)}"><button class="btn" type="submit">${btnIcon('search')}<span>Search</span></button></form>
  <div class="grid grid2">${data.assets.map((r) => `<article class="card">
    <div class="row" style="border:0;padding:0;background:none">
      <span class="main"><a href="${assetHref(r.asset)}"><span class="ticker">${esc(r.asset.ticker)}</span></a>
      <div class="meta">${esc(r.asset.name)} · ${esc(r.asset.assetClass || '')}</div></span>
      <span class="right">${verdictPill(r.verdict)}<span class="score">${minusText(r.score)}</span></span></div>
    ${positioningBar(r.positioning)}
    <p class="small muted">${esc(verdictMeaning(r.verdict))} Coverage ${r.coverage} of ${r.coverageTotal || 6} signals had data. Crowd ${esc(r.crowdDirection || 'unclear')}.</p>
    <div class="actions"><a class="btn ghost small" href="${assetHref(r.asset)}"><span>Open asset</span>${btnIcon('arrowRight')}</a>${watchBtn('asset', assetRefOf(r.asset), assetLabel(r.asset), null, r.asset)}</div>
  </article>`).join('') || emptyBlock('assets', 'No assets matched.')}</div>`;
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
    api(`/api/theses?asset=${encodeURIComponent(assetRefOf(data.asset))}`).catch(() => null),
    api(`/api/evidence-explorer?asset=${encodeURIComponent(assetRefOf(data.asset))}`).catch(() => null),
    api('/api/snapshots?limit=100').catch(() => null),
    api(`/api/snapshots/compare?asset=${encodeURIComponent(assetRefOf(data.asset))}`).catch(() => null),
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
    ${checkForm(data.asset.name, trader)}</section>
  <div class="assetstrip">
    <article><h2><span class="secno">02</span> Trader intelligence</h2><p class="muted small">SignalProof layer inside the verdict. A weak or unproven source caps the score.</p></article>
    <article><h2><span class="secno">03</span> Market positioning</h2><p class="muted small">CrowdShift layer inside the verdict, from the six Position Intelligence views.</p></article>
    <article><h2><span class="secno">04</span> Trading theses</h2><p class="muted small">ThesisRadar arguments for and against follow the verdict.</p></article>
  </div>
  <div id="assetVerdict">${verdictPanel(data)}</div>
  ${conflictBlock(data, assetTheses)}
  ${graphBlock(data, assetTheses, evidenceData)}
  <section class="assetsec"><h2><span class="secno">07</span> Supporting evidence</h2>
    <p class="muted">${layerBadge('verified')} Source messages and trading events for this asset, with the trader behind each post.</p>
    ${evidenceData?.feed?.length || evidenceData?.messages?.length ? `<div class="grid grid2 activityGrid">${[...(evidenceData.feed || []), ...(evidenceData.messages || [])].slice(0, 4).map((item) => activityCard({
      ...item,
      trader: { ...unwrapTrader(item.trader || {}), handle: unwrapTrader(item.trader || {}).handle || item.handle, platform: unwrapTrader(item.trader || {}).platform || item.platform },
    })).join('')}</div>` : emptyPlain('evidence', 'No source posts returned for this asset in this read.')}
    <div class="actions"><a class="btn ghost small" href="#/evidence?asset=${esc(assetRefOf(data.asset))}"><span>Evidence for ${esc(data.asset.ticker)}</span>${btnIcon('arrowRight')}</a></div></section>
  <section class="assetsec"><h2><span class="secno">08</span> Historical developments</h2>
    <p class="muted">${layerBadge('verified')} History saves a timed copy of the six positioning views, theses and asset stats. It builds from the first live capture. No history is reconstructed or faked here.</p>
    ${snapStatus ? `<p>${snapStatus.count} captures saved${snapStatus.earliestAt ? ` · earliest ${esc(fmtTime(snapStatus.earliestAt))} · latest ${esc(fmtTime(snapStatus.latestAt))}` : ' · no captures yet'}.</p>
    <p class="small muted">${snapStatus.storage?.durable ? 'History is saved durably.' : 'History is still building.'}</p>`
      : '<p class="muted">Snapshot status unavailable in this read.</p>'}
    ${snapCompare ? compareHtml(snapCompare) : ''}
    <div class="actions"><a class="btn ghost small" href="#/replay?asset=${esc(assetRefOf(data.asset))}">${btnIcon('replay')}<span>History</span></a><a class="btn ghost small" href="#/intelligence?q=${esc(assetRefOf(data.asset))}"><span>Full intelligence report</span>${btnIcon('arrowRight')}</a></div></section>
  <section class="assetsec"><h2><span class="secno">09</span> Guardian Agent</h2>
    <p class="muted">${layerBadge('interpretation')} Grounded reading with citations, never presented as fact.</p>
    <div class="actions"><a class="btn ai small" href="#/ai?q=${encodeURIComponent(`Check ${data.asset.name}`)}">${btnIcon('ai')}<span>Ask the Guardian about ${esc(data.asset.ticker)}</span></a></div></section>`;
  bindCheckForm();
  bindVerdictActions();
  bindGraph();
  $('#verdictSlot').innerHTML = '';
}

function reportHtml(report) {
  const kindLayer = { record: 'verified', calculated: 'calculated', interpretation: 'interpretation', method: 'method' };
  return `<article class="card report">
    <p class="tag">${esc(report.type)} report · ${report.mode === 'live' ? 'live data' : 'sample data'} · generated ${esc(humanTime(report.generatedAt) || 'date unavailable')}</p>
    <h2 class="reportTitle">${esc(report.title)}</h2>
    ${report.trader ? `<div class="reportTraderHead">${traderIdentity(report.trader, { size: 52 })}${socialLogoButtons(report.trader)}</div>` : ''}
    ${layerLegend()}
    ${report.verdict ? `<div class="reportVerdict"><p>${layerBadge('calculated')} ${verdictPill(report.verdict.word)} score ${minusText(report.verdict.score)}</p><p class="verdictMeaning">${esc(verdictMeaning(report.verdict.word))}</p>${verdictLegend()}${verdictScale(report.verdict.score, report.verdict.coverage, report.verdict.coverageTotal)}</div>` : ''}
    ${report.sections.map((s) => `<section><p>${layerBadge(kindLayer[s.kind] || 'method')}</p><h3>${esc(s.heading)}</h3>${s.lines.map((l) => `<p>${esc(l)}</p>`).join('')}</section>`).join('')}
    <section><p>${layerBadge('method')}</p><h3>How this was calculated</h3><p>${esc(report.methodology)}</p><p class="small muted">Full formula and limits in <a href="#/settings">Settings</a>.</p></section>
  </article>`;
}

async function viewIntelligence(params) {
  let q = params.get('q') || '';
  if (!q) { const ex = (await getOverview().catch(() => null))?.examples?.asset; q = ex?.slug || ex?.ticker || ''; }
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
    <button class="btn" type="submit">${btnIcon('reports')}<span>Generate report</span></button></form>
  ${data.verdict ? verdictPanel(data.verdict) : ''}
  <section class="section">${reportHtml(data.report)}
    <div class="actions">
      <button class="btn small" type="button" onclick="window.print()">${btnIcon('print')}<span>Print report</span></button>
      <button class="btn ghost small" type="button" id="copyReportLink">${btnIcon('copy')}<span>Copy report link</span></button>
    </div><p class="small muted" id="reportStatus"></p></section>`;
  bindVerdictActions();
  $('#intelForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#intelQ').value.trim();
    if (!q) { toast('Enter a ticker first.'); $('#intelQ').focus(); return; }
    location.hash = `#/intelligence?q=${encodeURIComponent(q)}&trader=${encodeURIComponent($('#intelTrader').value.trim())}`;
  });
  $('#copyReportLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#reportStatus').textContent = 'Report link copied.'; }
    catch { $('#reportStatus').textContent = location.href; }
  });
}

// ---- Guardian Agent -----------------------------------------------------
// The mascot face is the same geometric guardian mark as the sidebar
// card: an A frame, two eyes, one watchful core. One mark everywhere,
// recoloured by theme tokens only.
const guardianMark = (cls = 'guardianFace', size = 64) =>
  `<img class="${cls} sectionIcon" src="/brand/sections/guardian.svg?v=20261216p" alt="" width="${size}" height="${size}" loading="lazy" decoding="async" aria-hidden="true">`;

function guardianSuggestionGroups(examples) {
  const asset = examples?.asset?.name || examples?.asset?.ticker || null;
  const strong = exampleTrader(examples?.strongTrader);
  const weak = exampleTrader(examples?.weakTrader);
  const named = (rich) => {
    const handle = handleOf(rich);
    return handle ? `${traderNameOf(rich)} (@${handle})` : traderNameOf(rich);
  };
  const prompt = (text, traders = []) => ({ text, traders: traders.filter(Boolean) });
  return [
    { label: 'Check', items: [
      asset ? prompt(`Check ${asset}`) : prompt('What is crowded or trending right now?'),
      strong && asset ? prompt(`Check ${asset} with ${named(strong)}`, [strong]) : prompt('Which traders read proven?'),
    ] },
    { label: 'Compare', items: [
      strong && weak ? prompt(`Compare ${named(strong)} and ${named(weak)}`, [strong, weak]) : strong ? prompt(`Show receipts for ${named(strong)}`, [strong]) : prompt('Which traders read proven?'),
      strong ? prompt(`Show receipts for ${named(strong)}`, [strong]) : prompt('What is crowded or trending right now?'),
    ] },
    { label: 'Explore', items: [
      asset ? prompt(`How late is a copy on ${asset}?`) : prompt('What is crowded or trending right now?'),
      asset ? prompt(`Stress test ${asset}`) : prompt('Which traders read proven?'),
    ] },
  ].map((group) => ({
    ...group,
    items: [...new Map(group.items.map((item) => [item.text, item])).values()].slice(0, 2),
  }));
}

// Follow-up prompts arrive as a flat list. Group them by what the
// person is trying to do and keep the rail to six calm choices.
function groupGuardianPrompts(list) {
  const groups = [
    { label: 'Check', items: [] },
    { label: 'Compare', items: [] },
    { label: 'Explore', items: [] },
  ];
  for (const prompt of [...new Set((list || []).filter(Boolean))]) {
    const text = String(prompt).toLowerCase();
    const group = /compare|versus|\bvs\b|receipt|record|proven/.test(text)
      ? groups[1]
      : /crowded|trending|thesis|theses|report|summar|disagree|smart money/.test(text)
        ? groups[2]
        : groups[0];
    if (group.items.length < 2) group.items.push(prompt);
  }
  return groups.filter((group) => group.items.length);
}

function guardianSuggestionsHtml(groups) {
  return groups.map((group) => `
    <div class="guardianPromptGroup">
      <h3>${esc(group.label)}</h3>
      <div class="guardianPromptList">
        ${group.items.map((raw) => {
          const item = typeof raw === 'string' ? { text: raw, traders: [] } : raw;
          const traders = item.traders || [];
          const meta = traders.map((rich) => [traderNameOf(rich), traderMetaText(rich, { compactAudience: true }), richMetrics(rich).label].filter(Boolean).join(' · ')).join('  |  ');
          const socials = [...new Map(traders.flatMap((rich) => socialProfiles(rich).map((profile) => [`${traderNameOf(rich)}:${profile.platform}:${profile.handle || profile.url}`, { rich, profile }]))).values()];
          return `<div class="guardianPromptWrap"><button class="guardianPrompt${traders.length ? ' guardianPrompt--trader' : ''}" type="button" data-guardianq="${esc(item.text)}">
            ${traders.length ? `<span class="guardianPromptAvatars">${traders.map((rich) => traderAvatar(rich, 34)).join('')}</span>` : ''}
            <span class="guardianPromptText"><span>${esc(item.text)}</span>${meta ? `<small>${esc(meta)}</small>` : ''}</span>
            ${icon('arrowUpRight', 'btnicon', 15)}</button>${socials.length ? `<div class="guardianPromptSocials">${socials.map(({ rich }) => socialLogoButtons(rich)).join('')}</div>` : ''}</div>`;
        }).join('')}
      </div>
    </div>`).join('');
}

// Conversation history lives in this browser session only. Answers are
// stored trimmed to what the bubble renders, so a restored conversation
// looks identical without keeping raw payloads around.
const GUARDIAN_HISTORY_KEY = 'triadGuardianHistory';
function loadGuardianHistory() {
  try {
    const raw = JSON.parse(sessionStorage.getItem(GUARDIAN_HISTORY_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter((e) => e && (e.role === 'user' || e.role === 'guardian')) : [];
  } catch { return []; }
}
function saveGuardianHistory(history) {
  try { sessionStorage.setItem(GUARDIAN_HISTORY_KEY, JSON.stringify(history.slice(-30))); }
  catch { /* session storage blocked: conversation still works in memory */ }
}
const trimGuardianAnswer = (data, applied) => ({
  answer: data.answer, grounded: Boolean(data.grounded), mode: data.mode,
  generatedAt: data.generatedAt || data.retrievedAt || null,
  period: data.period || 'current retrieved records',
  steps: (data.steps || []).map((s) => ({ label: s.label, detail: s.detail, status: s.status })),
  claims: (data.claims || []).map((c) => ({ text: c.text, validationStatus: c.validationStatus })),
  records: (data.records || []).map((r) => ({ label: r.label, detail: r.detail, href: r.href })),
  actions: data.actions || [],
  clientAction: data.clientAction || null,
  applied: Boolean(applied),
  injectionDetected: Boolean(data.injectionDetected),
});

// Plain text form of an answer, shared by copy, save and export so
// all three carry the same structure and limits.
function guardianAnswerText(data, question = '') {
  const lines = [];
  if (question) lines.push(`Question: ${question}`, '');
  lines.push('Direct answer', data.answer || '', '');
  if (data.claims?.length) {
    lines.push('Checked claims');
    for (const claim of data.claims) lines.push(`- ${claim.text} (${/verif|support/i.test(claim.validationStatus || '') ? 'supported' : 'treat with care'})`);
    lines.push('');
  }
  if (data.records?.length) {
    lines.push('Sources');
    for (const record of data.records) lines.push(`- ${record.label}: ${record.detail}`);
    lines.push('');
  }
  lines.push(`Sample and period: ${data.mode === 'live' ? 'live records' : 'sample records'}, ${data.period || 'current retrieved records'}.`);
  lines.push('Limits: public calls tracked by Centaur, never a full brokerage record. Positioning research, not financial advice.');
  if (data.generatedAt) lines.push(`Updated: ${humanTime(data.generatedAt) || data.generatedAt}`);
  return lines.join('\n');
}

// Plain language only on screen: steps, claims and sources render by
// label and detail, never by internal names or record codes.
function guardianAnswerHtml(data, question = '', answerIndex = -1) {
  const stepIcon = (status) => icon(status === 'done' ? 'check' : status === 'refused' ? 'alert' : 'minus', 'btnicon', 14);
  const checkedCount = (data.steps || []).filter((step) => step.status === 'done').length;
  return `<div class="guardianMeta">
      <span class="guardianMetaName">Guardian</span>
      <span class="guardianMetaDot" aria-hidden="true"></span>
      <span>${data.mode === 'live' ? 'Live records' : 'Sample records'}</span>
      <span class="guardianMetaDot" aria-hidden="true"></span>
      <span>${data.grounded ? 'Grounded answer' : 'Not enough evidence'}</span>
      ${layerBadge('interpretation')}
    </div>
    <p class="guardianAnswer">${esc(data.answer)}</p>
    <p class="small muted guardianStructure">How to read this: direct answer first, then checked claims, then sources. Sample and period: ${data.mode === 'live' ? 'live records' : 'sample records'}, ${esc(data.period || 'current retrieved records')}. Limits: public calls tracked by Centaur, never a full brokerage record.${data.generatedAt ? ` Updated ${esc(relTime(data.generatedAt))}.` : ''}</p>
    <div class="actions guardianAnswerActions">
      <button class="btn ghost small" type="button" data-guardian-copy="${answerIndex}">${btnIcon('copy')}<span>Copy answer</span></button>
      <button class="btn ghost small" type="button" data-guardian-save="${answerIndex}">${btnIcon('check')}<span>Save to research</span></button>
      <button class="btn ghost small" type="button" data-guardian-export="${answerIndex}">${btnIcon('reports')}<span>Export</span></button>
    </div>
    ${data.clientAction?.type === 'watch_add' ? `<p class="guardianWatchNote">${icon('check', 'btnicon', 15)}<span><strong>${esc(data.clientAction.label)}</strong> is on your main watchlist. <a href="#/watchlists">Open watchlists</a></span></p>` : ''}
    ${data.injectionDetected ? '<p class="small error">Instruction like text in source material was isolated and ignored.</p>' : ''}
    ${data.steps?.length ? `<details class="guardianDetails">
      <summary><span>What the Guardian checked</span><span class="guardianDetailsCount">${checkedCount} of ${data.steps.length}</span>${icon('chevronDown', 'btnicon guardianDetailsChevron', 15)}</summary>
      <ol class="guardianSteps" aria-label="What the Guardian checked">${data.steps.map((step, i) => `<li class="guardianStep is-${esc(step.status)}" style="animation-delay:${i * 70}ms">${stepIcon(step.status)}<span><strong>${esc(step.label)}</strong><span class="muted"> · ${esc(step.detail)}</span></span></li>`).join('')}</ol>
    </details>` : ''}
    ${data.claims?.length ? `<section class="guardianEvidence" aria-label="Checked claims">
      <div class="guardianEvidenceHead"><h3>Checked claims</h3>${layerBadge('calculated')}</div>
      <ul class="guardianClaims">${data.claims.map((claim) => {
        const supported = /verif|support/i.test(claim.validationStatus || '');
        return `<li><span class="guardianClaimState ${supported ? 'is-supported' : 'is-care'}">${supported ? 'Supported' : 'Treat with care'}</span><span>${esc(claim.text)}</span></li>`;
      }).join('')}</ul>
    </section>` : ''}
    ${data.records?.length ? `<section class="guardianEvidence" aria-label="Sources">
      <div class="guardianEvidenceHead"><h3>Sources</h3>${layerBadge('verified')}</div>
      <div class="records guardianRecords">${data.records.map((record) => `<a href="${esc(record.href)}"><span><strong>${esc(record.label)}</strong><span class="small muted">${esc(record.detail)}</span></span>${icon('arrowUpRight', 'btnicon', 15)}</a>`).join('')}</div>
    </section>` : ''}
    ${data.actions?.length ? `<div class="actions guardianActions">${data.actions.map((action) => `<a class="btn ghost small" href="${esc(action.href)}"><span>${esc(action.label)}</span>${btnIcon('arrowRight')}</a>`).join('')}</div>` : ''}`;
}
const guardianBubble = (inner) =>
  `<article class="msg ai guardianMsg"><span class="guardianAvatarWrap">${guardianMark('guardianAvatar', 34)}</span><div class="guardianBubble">${inner}</div></article>`;
const guardianUserBubble = (text) =>
  `<div class="msg user guardianUserMsg"><span class="guardianUserLabel">You</span><p>${esc(text)}</p></div>`;
const guardianEmptyHtml = () => `<div class="guardianEmpty">
    <span class="guardianEmptyMark">${guardianMark('guardianFace guardianFace--empty', 72)}</span>
    <h2>What are you about to copy?</h2>
    <p>Tell the Guardian the asset or trader. It checks the crowd, the receipts and the thesis before you act.</p>
    <div class="guardianTrust" aria-label="How Guardian answers are labelled">
      <span><i class="guardianTrustDot is-verified"></i>Verified records</span>
      <span><i class="guardianTrustDot is-calculated"></i>Calculated checks</span>
      <span><i class="guardianTrustDot is-ai"></i>Guardian view</span>
    </div>
  </div>`;

// While a question runs, the bubble shows the checks in plain language,
// animated in sequence. The finished answer replaces them with the
// checks that actually ran.
function guardianPendingSteps(question) {
  const q = question.toLowerCase();
  if (/watch|add|track/.test(q)) return ['Checking the name against tracked records', 'Preparing your watchlist'];
  if (/compare|versus|\bvs\b/.test(q)) return ['Reading trader receipts', 'Comparing trader records'];
  if (/receipt|record|proven/.test(q)) return ['Reading trader receipts', 'Checking the sample size'];
  if (/thesis|theses|argument|why/.test(q)) return ['Verifying thesis', 'Reading what would prove it wrong'];
  if (/crowded|trending|disagree|smart money/.test(q)) return ['Scanning crowded and trending', 'Checking positioning'];
  if (/report|summar/.test(q)) return ['Checking positioning', 'Verifying thesis', 'Building report summary'];
  if (/with|follow/.test(q)) return ['Checking positioning', 'Reading trader receipts', 'Verifying thesis'];
  return ['Checking positioning', 'Verifying thesis'];
}

async function viewGuardian(params) {
  loading('Opening the Guardian');
  const ov = await getOverview().catch(() => null);
  const suggestionGroups = guardianSuggestionGroups(ov?.examples);
  let history = loadGuardianHistory();
  if (mode && history.some((e) => e.role === 'guardian' && e.data?.mode !== mode)) {
    history = [];
    saveGuardianHistory(history);
  }
  const statusLabel = mode === 'live' ? 'Live records' : mode === 'sample' ? 'Sample records' : 'Records loading';
  view().innerHTML = `
  <section class="guardianShell" aria-labelledby="guardianTitle">
    <header class="guardianHeader motion-sweep" data-motion-glitter>
      <span class="guardianHeaderMark">${guardianMark('guardianFace guardianFace--header', 56)}</span>
      <div class="guardianHeaderText">
        <div class="guardianTitleRow">
          <h1 id="guardianTitle">Guardian</h1>
          <span class="guardianStatus ${mode === 'live' ? 'is-live' : 'is-sample'}"><i aria-hidden="true"></i>${statusLabel}</span>
        </div>
        <p>Ask the Guardian. A second opinion before you copy a call.</p>
      </div>
      <span class="guardianHeaderBadge">${layerBadge('interpretation')}</span>
    </header>

    <div class="guardianLayout">
      <aside class="guardianRail" aria-label="Guardian prompts and engines">
        <section class="guardianPanel guardianPromptPanel" aria-labelledby="guardianSuggestLabel">
          <div class="guardianPanelHead">
            <div>
              <p class="guardianEyebrow">Start here</p>
              <h2 id="guardianSuggestLabel">Try asking</h2>
            </div>
            ${icon('ai', 'guardianPanelIcon', 20)}
          </div>
          <div id="guardianChips">${guardianSuggestionsHtml(suggestionGroups)}</div>
        </section>

        <section class="guardianPanel guardianEnginePanel" aria-labelledby="guardianEnginesLabel">
          <div class="guardianPanelHead">
            <div>
              <p class="guardianEyebrow">Three engines</p>
              <h2 id="guardianEnginesLabel">What it checks</h2>
            </div>
          </div>
          <div class="guardianEngines">
            <article class="guardianEngine is-signal">
              <span class="guardianEngineIcon">${icon('signalproof', '', 19)}</span>
              <span><strong>SignalProof</strong><small>Trader receipts and sample size</small></span>
            </article>
            <article class="guardianEngine is-crowd">
              <span class="guardianEngineIcon">${icon('crowdshift', '', 19)}</span>
              <span><strong>CrowdShift</strong><small>Positioning, crowding and disagreement</small></span>
            </article>
            <article class="guardianEngine is-thesis">
              <span class="guardianEngineIcon">${icon('thesisradar', '', 19)}</span>
              <span><strong>ThesisRadar</strong><small>Arguments and what proves them wrong</small></span>
            </article>
          </div>
          <p class="guardianRailNote">Answers use cited records only. Thin evidence gets an honest refusal.</p>
        </section>

        ${cliSection('guardian', ov?.examples)}
  ${mcpSection('guardian', ov?.examples)}
      </aside>

      <section class="guardianMain" aria-label="Guardian conversation and composer">
        <section class="guardianThreadPanel" aria-labelledby="guardianThreadLabel">
          <div class="guardianThreadHead">
            <div>
              <p class="guardianEyebrow">Conversation</p>
              <h2 id="guardianThreadLabel">Second opinion thread</h2>
            </div>
            <button class="guardianClear" id="guardianClear" type="button" aria-label="Clear conversation" ${history.length ? '' : 'hidden'}>${btnIcon('trash')}<span class="guardianClearLabel">Clear conversation</span></button>
          </div>
          <div class="chat guardianChat" id="chatLog" role="log" aria-label="Guardian conversation" aria-live="polite"></div>
        </section>

        <div class="guardianComposerWrap">
          <form class="guardianComposer" id="aiForm">
            <label class="sr" for="aiQ">Ask the Guardian a question</label>
            <span class="guardianComposerIcon">${icon('ai', '', 19)}</span>
            <input id="aiQ" aria-label="Ask the Guardian a question" placeholder="Ask about an asset or a trader" autocomplete="off">
            <button class="btn ai guardianSend" id="guardianAsk" type="submit" aria-label="Ask the Guardian"><span>Ask</span>${btnIcon('arrowUpRight')}</button>
          </form>
          <p class="guardianNote">Session only. Positioning research, not financial advice.</p>
        </div>
      </section>
    </div>
  </section>`;

  const log = $('#chatLog');
  const guardianAnswers = () => history.filter((e) => e.role === 'guardian').map((e) => e.data);
  const questionFor = (data) => {
    const at = history.findIndex((e) => e.role === 'guardian' && e.data === data);
    for (let i = at - 1; i >= 0; i -= 1) if (history[i].role === 'user') return history[i].text;
    return '';
  };
  const renderHistory = () => {
    let answerIndex = -1;
    log.innerHTML = history.length
      ? history.map((entry, i) => (entry.role === 'user'
        ? guardianUserBubble(entry.text)
        : guardianBubble(guardianAnswerHtml(entry.data, history[i - 1]?.role === 'user' ? history[i - 1].text : '', ++answerIndex)))).join('')
      : guardianEmptyHtml();
    $('#guardianClear').hidden = history.length === 0;
  };
  log.addEventListener('click', async (e) => {
    const copyBtn = e.target.closest('[data-guardian-copy]');
    const saveBtn = e.target.closest('[data-guardian-save]');
    const exportBtn = e.target.closest('[data-guardian-export]');
    const btn = copyBtn || saveBtn || exportBtn;
    if (!btn) return;
    const index = Number(btn.dataset.guardianCopy ?? btn.dataset.guardianSave ?? btn.dataset.guardianExport);
    const data = guardianAnswers()[index];
    if (!data) { toast('That answer is no longer in this conversation.'); return; }
    const question = questionFor(data);
    const text = guardianAnswerText(data, question);
    if (copyBtn) {
      toast(await copyText(text) ? 'Answer copied.' : 'Copy failed. Select the answer text instead.');
    } else if (saveBtn) {
      state = saveResearch(state, {
        kind: 'guardian',
        title: question ? `Guardian: ${question}` : 'Guardian answer',
        body: text, href: '#/ai',
      });
      saveState();
      toast('Saved to Saved Research.');
    } else {
      const blob = new Blob([text], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'triad-guardian-answer.md';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast('Answer exported.');
    }
  });
  renderHistory();

  const paintChips = (list) => {
    const groups = Array.isArray(list) && list[0]?.items ? list : groupGuardianPrompts(list);
    if (!groups.length) return;
    $('#guardianChips').innerHTML = guardianSuggestionsHtml(groups);
    bindChips();
  };
  const applyClientAction = (data) => {
    const action = data.clientAction;
    if (action?.type !== 'watch_add') return false;
    if (!['asset', 'trader', 'thesis'].includes(action.kind) || !action.key) return false;
    state = addItem(state, state.watchlists[0].id, {
      kind: action.kind, key: String(action.key), slug: action.slug || null, ticker: action.ticker || null,
      label: String(action.label || action.key),
      socialProfiles: Array.isArray(action.socialProfiles) ? action.socialProfiles : [],
      avatarUrl: action.avatarUrl || null,
    });
    saveState();
    toast(`Watching ${action.label}.`);
    return true;
  };

  let asking = false;
  const ask = async (question) => {
    if (asking) return;
    asking = true;
    const askBtn = $('#guardianAsk');
    askBtn.disabled = true;
    askBtn.setAttribute('aria-disabled', 'true');
    const firstAsk = history.length === 0;
    history.push({ role: 'user', text: question, mode });
    saveGuardianHistory(history);
    if (firstAsk) log.innerHTML = ''; // empty state makes way
    log.insertAdjacentHTML('beforeend', guardianUserBubble(question));
    const slot = document.createElement('div');
    slot.innerHTML = guardianBubble(`<div class="guardianMeta"><span class="guardianMetaName">Guardian</span><span class="guardianMetaDot" aria-hidden="true"></span><span>Checking records</span></div>
      <ol class="guardianSteps guardianSteps--pending" aria-label="Guardian is working">${guardianPendingSteps(question).map((label, i) => `<li class="guardianStep is-pending" style="animation-delay:${i * 260}ms"><span class="guardianPulse" aria-hidden="true"></span><span><strong>${esc(label)}</strong></span></li>`).join('')}</ol>`);
    const bubble = slot.firstElementChild;
    log.appendChild(bubble);
    bubble.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    try {
      const data = await api('/api/agent', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question }),
      });
      const applied = applyClientAction(data);
      const trimmed = trimGuardianAnswer(data, applied);
      bubble.querySelector('.guardianBubble').innerHTML = guardianAnswerHtml(trimmed, question, guardianAnswers().length);
      history.push({ role: 'guardian', data: trimmed });
      saveGuardianHistory(history);
      paintChips(data.suggestedPrompts);
    } catch (e) {
      bubble.querySelector('.guardianBubble').innerHTML =
        `<div class="guardianMeta"><span class="guardianMetaName">Guardian</span><span class="guardianMetaDot" aria-hidden="true"></span><span>Records unreachable</span></div><p class="error">${esc(e.message)}</p><p class="small muted">Your question is saved in this conversation. Ask again when records are reachable.</p>`;
    } finally {
      asking = false;
      askBtn.disabled = false;
      askBtn.removeAttribute('aria-disabled');
      $('#guardianClear').hidden = history.length === 0;
      bubble.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  };
  const bindChips = () => {
    document.querySelectorAll('[data-guardianq]').forEach((b) =>
      b.addEventListener('click', () => ask(b.dataset.guardianq)));
  };
  bindChips();
  $('#aiForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const q = $('#aiQ').value.trim();
    if (!q) { toast('Ask a question first, or tap a suggestion.'); $('#aiQ').focus(); return; }
    $('#aiQ').value = '';
    ask(q).then(() => $('#aiQ')?.focus());
  });
  $('#aiQ').addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('#aiQ').value = ''; }
  });
  $('#guardianClear').addEventListener('click', () => {
    history = [];
    saveGuardianHistory(history);
    renderHistory();
    paintChips(suggestionGroups);
    toast('Conversation cleared.');
    $('#aiQ').focus();
  });
  // A preset question from a link never runs on its own: it can add
  // to a watchlist, so it waits for an explicit tap. Retrieved
  // history above stays untouched either way.
  const preset = params?.get('q')?.trim();
  if (preset) {
    const clean = preset.slice(0, 200);
    $('#aiQ').value = clean;
    log.insertAdjacentHTML('beforeend',
      `<div class="guardianPreset"><p>Question from your link. Nothing has run yet.</p><p><strong>${esc(clean)}</strong></p><div class="actions"><button class="btn ai small" type="button" id="guardianPresetAsk"><span>Ask this</span>${btnIcon('arrowUpRight')}</button><button class="btn ghost small" type="button" id="guardianPresetDismiss"><span>Dismiss</span></button></div></div>`);
    $('#guardianPresetAsk').addEventListener('click', (e) => {
      e.currentTarget.closest('.guardianPreset')?.remove();
      $('#aiQ').value = '';
      ask(clean);
    });
    $('#guardianPresetDismiss').addEventListener('click', (e) => {
      e.currentTarget.closest('.guardianPreset')?.remove();
      $('#aiQ').value = '';
      $('#aiQ').focus();
    });
  }
}

async function viewOpportunities() {
  loading('Reading opportunities');
  const ov = await getOverview();
  const block = (title, sub, rows, noteFn) => `<section class="section"><div class="sectionhead"><div><h2>${title}</h2><p>${sub}</p></div></div>
    <div class="rows">${rows.map((r) => assetRow(r, noteFn(r))).join('') || emptyBlock('discover', 'No rows right now.')}</div></section>`;
  view().innerHTML = `
  <p class="kicker">Discover · Opportunities</p><h1>Where to look next.</h1>
  <p class="lede">Early, specialist backed and disagreed positioning among rows returned in this read. Research flags with denominators named, never recommendations. Counts are tracked traders, not capital.</p>
  ${layerLegend()}
  ${block('Early Opportunities', 'Lightly held and already moving over seven days.', ov.early || [], (r) => `${r.direction}, movement ${pct(r.movementPercent)}, ${r.traderCount} traders, quick coverage ${r.coverage} of ${r.coverageTotal || 5}`)}
  ${block('Specialist Ideas', 'Proven specialists on that exact asset agree.', ov.specialists || [], (r) => `${r.direction}, ${r.specialistCount} specialists`)}
  ${block('Smart Money vs Crowd', 'Stronger records opposite the loud side.', ov.disagreement || [], (r) => `Smart ${r.smartDirection}, crowd ${r.crowdDirection}, gap ${r.gap}`)}
  ${sourceLine(ov.freshness?.oldestCalculationAt || ov.generatedAt)}`;
}

function viewSavedResearch() {
  const items = state.savedResearch || [];
  view().innerHTML = `
  <p class="kicker">Workspace · Saved Research</p><h1>Research you kept.</h1>
  <p class="lede">Guardian answers and reports saved on this device. No account needed, and nothing leaves this browser.</p>
  ${items.length ? `<div class="grid grid2">${items.map((item) => `<article class="card savedCard">
    <p class="tag">${esc(item.kind)}${item.createdAt ? ` · saved ${esc(relTime(item.createdAt))}` : ''}</p>
    <h2>${esc(item.title)}</h2>
    <p class="savedBody">${esc(item.body).replace(/\n/g, '<br>')}</p>
    <div class="actions">
      <a class="btn ghost small" href="${esc(item.href)}"><span>Open source view</span>${btnIcon('arrowRight')}</a>
      <button class="btn ghost small" type="button" data-copy-saved="${esc(item.id)}">${btnIcon('copy')}<span>Copy</span></button>
      <button class="btn ghost small" type="button" data-remove-saved="${esc(item.id)}" aria-label="Remove ${esc(item.title)} from Saved Research">${btnIcon('trash')}<span>Remove</span></button>
    </div></article>`).join('')}</div>`
    : emptyBlock('reports', 'Nothing saved yet. Save a Guardian answer or a report and it will live here on this device.')}
  <div class="actions"><a class="btn ghost small" href="#/ai"><span>Ask the Guardian</span>${btnIcon('arrowRight')}</a><a class="btn ghost small" href="#/reports"><span>Open Reports</span>${btnIcon('arrowRight')}</a></div>`;
  document.querySelectorAll('[data-remove-saved]').forEach((b) => b.addEventListener('click', () => {
    state = removeSavedResearch(state, b.dataset.removeSaved);
    saveState(); render({ preserveScroll: true }); toast('Removed from Saved Research.');
  }));
  document.querySelectorAll('[data-copy-saved]').forEach((b) => b.addEventListener('click', async () => {
    const item = (state.savedResearch || []).find((r) => r.id === b.dataset.copySaved);
    toast(item && await copyText(`${item.title}\n\n${item.body}`) ? 'Saved research copied.' : 'Copy failed.');
  }));
}

async function viewWatchlists() {
  const ov = await getOverview().catch(() => null);
  const diff = ov ? savedCheckDiff(ov) : null;
  view().innerHTML = `
  <p class="kicker">Watchlists</p><h1>Your research lists.</h1>
  <p class="lede">Saved on this device. No account needed, and nothing is locked behind a sign in. Alerts derive from watched assets only.</p>
  ${diff ? whatChangedPanel(diff) : '<p class="muted">What Changed Since You Saved is unavailable in this read because the current records did not load. Your saved baseline is untouched.</p>'}
  <form class="checkform" id="newListForm"><input id="newListName" aria-label="New watchlist name" placeholder="New watchlist name"><button class="btn" type="submit">${btnIcon('plus')}<span>Create list</span></button></form>
  <div class="grid grid2">
  ${state.watchlists.map((w) => `<article class="card">
    <h2>${esc(w.name)}</h2>
    ${w.items.length ? `<div class="rows">${w.items.map((i) => `<div class="row watchRow">${i.kind === 'trader' ? traderAvatar({ name: i.label, slug: i.key, avatarUrl: i.avatarUrl }, 42) : ''}<span class="main"><strong>${esc(i.label)}</strong><div class="meta">${esc(i.kind)}${i.kind === 'asset' && i.ticker ? ` · ${esc(i.ticker)}` : ''}</div></span>
      <span class="right">${i.kind === 'trader' ? socialLogoButtons({ name: i.label, linkedAccounts: i.socialProfiles || [] }) : ''}${i.kind === 'asset' ? `<a class="chip" href="#/asset/${encodeURIComponent(i.slug || i.key)}"><span>Open</span>${icon('arrowRight', 'btnicon', 14)}</a>` : i.kind === 'trader' ? `<a class="chip" href="#/trader/${encodeURIComponent(i.key)}"><span>Open</span>${icon('arrowRight', 'btnicon', 14)}</a>` : `<a class="chip" href="#/thesis/${encodeURIComponent(i.key)}"><span>Open</span>${icon('arrowRight', 'btnicon', 14)}</a>`}
      <button class="chip" type="button" data-remove="${esc(w.id)}" data-kind="${esc(i.kind)}" data-key="${esc(i.key)}"${i.slug ? ` data-slug="${esc(i.slug)}"` : ''}${i.ticker ? ` data-ticker="${esc(i.ticker)}"` : ''} aria-label="Remove ${esc(i.label)} from ${esc(w.name)}">${icon('close', 'btnicon', 14)}<span>Remove</span></button></span></div>`).join('')}</div>`
      : emptyPlain('watchlists', 'Empty. Watch assets, traders or theses from any view.')}
    <form class="checkform" data-rename="${esc(w.id)}"><input placeholder="Rename list" aria-label="Rename ${esc(w.name)}"><button class="btn ghost small" type="submit">${btnIcon('check')}<span>Rename</span></button>
    ${state.watchlists.length > 1 ? `<button class="btn ghost small" type="button" data-delete="${esc(w.id)}" aria-label="Delete list ${esc(w.name)}">${btnIcon('trash')}<span>Delete list</span></button>` : ''}</form>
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
    state = removeItem(state, b.dataset.remove, b.dataset.kind, b.dataset.key, { slug: b.dataset.slug || null, ticker: b.dataset.ticker || null });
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
  const unread = state.alerts.filter((a) => !a.read && (!mode || a.mode === mode)).length;
  const watchedAssets = state.watchlists.flatMap((w) => w.items.filter((i) => i.kind === 'asset'));
  const historyRow = (a) => `<a class="row" href="${esc(a.href)}">
      <span class="main"><strong>${esc(a.title)}</strong><div class="meta">${esc(a.detail)} · derived ${esc(humanTime(a.at) || 'date unavailable')}</div></span>
      <span class="right"><span class="pill noedge">${icon('alerts', 'pillicon', 13)}<span>${esc(a.kind)}</span></span><span class="pill ${a.read ? 'noedge' : 'fade'}">${icon(a.read ? 'check' : 'dot', 'pillicon', 13)}<span>${a.read ? 'read' : 'new'}</span></span></span></a>`;
  view().innerHTML = `
  <p class="kicker">Intelligence Radar · Alerts</p><h1>Signals worth a look.</h1>
  <p class="lede">Alerts are worked out from your watched assets whenever records refresh. Trader and thesis watches do not raise alerts. They update when you check, not in real time, and there is no email or push delivery.</p>
  ${layerLegend()}
  <div class="grid grid3">
    <article class="card productcard"><h3>${layerBadge('calculated')} Delivery model</h3>
      <p class="dnavalue">Polling on refresh</p>
      <p class="small muted">Alerts check your watched assets when you open or refresh this page, and on the refresh timer in Settings while this tab is visible.</p>
      <div class="actions"><button class="btn small" type="button" id="radarCheck">${btnIcon('refresh')}<span>Check now</span></button></div>
      <p class="small muted" id="radarStatus">${ov ? `Updated ${relTime(ov.generatedAt)} · ${mode === 'live' ? 'live data' : mode === 'sample' ? 'sample data' : 'data status loading'}.` : 'Snapshot read failed. History below is the last derived state on this device.'}</p>
      <p class="small">Polling status: checks every ${state.settings.pollSeconds} seconds while this tab is visible${lastAlertCheckAt ? `, last check ${relTime(lastAlertCheckAt)}` : ''}${pollDueAt ? `, next check about ${relTime(new Date(pollDueAt).toISOString()).replace(' ago', '') === 'just now' ? 'now' : `in ${Math.max(1, Math.round((pollDueAt - Date.now()) / 1000))} seconds`}` : ''}. Hidden tabs pause.</p>
      <p class="small muted">Browser notifications: ${!('Notification' in window) ? 'not supported in this browser.' : Notification.permission === 'granted' ? (state.settings.browserNotifications ? 'on while TRIAD is open.' : 'permission granted, currently off.') : Notification.permission === 'denied' ? 'blocked in browser settings.' : 'not asked yet.'} They only fire while TRIAD is open. No push delivery is claimed.</p>
      <div class="actions"><button class="btn ghost small" type="button" id="notifyToggle" ${!('Notification' in window) || Notification.permission === 'denied' ? 'disabled' : ''}>${btnIcon('alerts')}<span>${state.settings.browserNotifications && Notification.permission === 'granted' ? 'Turn notifications off' : 'Turn notifications on'}</span></button>
      <button class="btn ghost small" type="button" id="exportRules">${btnIcon('copy')}<span>Export alert rules</span></button></div></article>
    <article class="card productcard"><h3>${layerBadge('verified')} Live updates</h3>
      <p class="dnavalue">${hooks?.configured ? 'Connected' : 'Checked on refresh'}</p>
      <p class="small muted">${hooks?.configured
        ? 'New Centaur updates can arrive between checks. This history still refreshes when you open or check this page.'
        : 'No live update feed is connected, so alerts are worked out fresh each time you check. Nothing is promised in real time.'}</p>
      <p class="small">Recent live updates: ${hooks?.recentDeliveries?.length ? `${hooks.recentDeliveries.length} received` : 'none received yet.'}</p></article>
    <article class="card productcard"><h3>Radar coverage</h3>
      <p class="dnavalue">${watchedAssets.length} watched assets</p>
      <p class="small muted">${unread} unread of ${state.alerts.length} alerts in history on this device. Saved on this device.</p>
      <div class="actions"><a class="btn ghost small" href="#/watchlists"><span>Manage watchlists</span>${btnIcon('arrowRight')}</a></div></article>
  </div>
  <section class="card section"><h2>Your crowded thresholds</h2>
    <p class="small muted">Set a net trader threshold for an asset. When a refresh finds it crowded at or above your number, an alert lands in history and the rule reads triggered with the time. Falling back below arms it again. Counts are tracked traders, not capital.</p>
    <form class="checkform" id="alertRuleForm">
      <label class="filterField"><span>Asset ticker</span><input id="alertRuleTicker" aria-label="Asset ticker for custom alert" placeholder="Ticker" maxlength="16" autocapitalize="characters" spellcheck="false"></label>
      <label class="filterField"><span>Net threshold</span><input id="alertRuleThreshold" aria-label="Crowded net threshold" type="number" min="1" max="1000" step="1" placeholder="Net traders"></label>
      <button class="btn" type="submit">${btnIcon('plus')}<span>Create alert rule</span></button>
    </form>
    ${(state.alertRules || []).length ? `<div class="rows">${state.alertRules.map((rule) => `<div class="row">
      <span class="main"><strong>${esc(rule.assetTicker)} crowded at net ${rule.threshold} or above</strong>
      <div class="meta">Status ${esc(rule.status)}${rule.lastTriggered ? ` · last triggered ${esc(humanTime(rule.lastTriggered) || 'date unavailable')}` : ' · never triggered yet'}</div></span>
      <span class="right"><span class="pill ${rule.status === 'triggered' ? 'fade' : 'noedge'}">${esc(rule.status)}</span>
      <button class="chip" type="button" data-delete-rule="${esc(rule.id)}" aria-label="Delete alert rule for ${esc(rule.assetTicker)}">${icon('trash', 'btnicon', 14)}<span>Delete rule</span></button></span></div>`).join('')}</div>`
      : emptyPlain('alerts', 'No custom rules yet. Add a ticker and a net threshold above.')}
  </section>
  <section class="card section"><h2>Preferences</h2>
    <p class="small muted">Preferences gate which derived alerts enter history. Turning one off never deletes existing history.</p>
    <div class="grid grid2">${Object.entries(RADAR_PREFS).map(([k, [label, sub]]) => `
      <div class="prefrow"><span><strong>${label}</strong><div class="meta small muted">${sub}</div></span>
      <button class="chip" type="button" data-pref="${k}" aria-pressed="${prefs[k] ? 'true' : 'false'}" aria-label="${label} alerts">${icon(prefs[k] ? 'check' : 'minus', 'btnicon', 14)}<span>${prefs[k] ? 'On' : 'Off'}</span></button></div>`).join('')}
    </div>
    <div class="actions"><button class="btn ghost small" id="markRead">${btnIcon('check')}<span>Mark all read</span></button>
    <button class="btn ghost small" id="clearRead">${btnIcon('trash')}<span>Clear read history</span></button></div></section>
  <section class="section"><div class="sectionhead"><div><h2>Alert history</h2>
    <p>Newest first, stored on this device. </p></div></div>
  <div class="rows">
  ${state.alerts.length ? state.alerts.map(historyRow).join('')
    : emptyBlock('thesisradar', 'No alerts yet. Watch an asset, then check now. Crowded, disagreement, fade and thesis alerts come from the latest check. An empty radar means no watched asset tripped a preference on the last check, or nothing is watched yet.')}
  </div></section>`;
  $('#alertRuleForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const ticker = $('#alertRuleTicker').value.trim();
    const threshold = Number($('#alertRuleThreshold').value);
    if (!ticker || !Number.isFinite(threshold) || threshold < 1) {
      toast('Enter a ticker and a net threshold of 1 or more.');
      return;
    }
    const before = (state.alertRules || []).length;
    state = createAlertRule(state, { assetTicker: ticker, threshold });
    if ((state.alertRules || []).length === before) { toast('That rule already exists.'); return; }
    if (ov) state = deriveAlerts(state, ov);
    saveState(); render({ preserveScroll: true }); toast('Alert rule created.');
  });
  document.querySelectorAll('[data-delete-rule]').forEach((b) => b.addEventListener('click', () => {
    state = deleteAlertRule(state, b.dataset.deleteRule);
    saveState(); render({ preserveScroll: true }); toast('Alert rule deleted.');
  }));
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
  $('#exportRules')?.addEventListener('click', () => {
    downloadJson('triad-alert-rules.json', exportAlertRules(state));
    toast('Alert rules exported as JSON.');
  });
  $('#notifyToggle')?.addEventListener('click', async () => {
    if (!('Notification' in window)) { toast('Browser notifications are not supported here.'); return; }
    if (state.settings.browserNotifications && Notification.permission === 'granted') {
      state.settings.browserNotifications = false;
      saveState(); render({ preserveScroll: true }); toast('Browser notifications off.');
      return;
    }
    const permission = Notification.permission === 'granted'
      ? 'granted' : await Notification.requestPermission().catch(() => 'denied');
    state.settings.browserNotifications = permission === 'granted';
    saveState(); render({ preserveScroll: true });
    toast(permission === 'granted'
      ? 'Browser notifications on while TRIAD is open.'
      : 'Notification permission was not granted. Alert history still works.');
  });
}

async function viewReports(params) {
  const type = params.get('type') || 'combined';
  let q = params.get('q') || '';
  if (!q && type !== 'trader') { const ex = (await getOverview().catch(() => null))?.examples?.asset; q = ex?.slug || ex?.ticker || ''; }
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
    <button class="btn" type="submit">${btnIcon('reports')}<span>Generate</span></button></form>
  ${reportHtml(data.report)}
  <div class="actions">
    <button class="btn small" type="button" onclick="window.print()">${btnIcon('print')}<span>Print or save PDF</span></button>
    <button class="btn ghost small" type="button" id="copyReportLink">${btnIcon('copy')}<span>Copy report link</span></button>
    <button class="btn ghost small" type="button" id="saveReport">${btnIcon('check')}<span>Save to research</span></button>
  </div><p class="small muted" id="reportStatus"></p>`;
  $('#saveReport').addEventListener('click', () => {
    state = saveResearch(state, {
      kind: 'report', title: data.report.title || 'TRIAD report',
      body: (data.report.sections || []).map((sec) => `${sec.heading}\n${(sec.lines || []).join('\n')}`).join('\n\n'),
      href: location.hash || '#/reports',
    });
    saveState(); toast('Saved to Saved Research.');
  });
  $('#reportForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const type = $('#reportType').value;
    const q = $('#reportQ').value.trim();
    const trader = $('#reportTrader').value.trim();
    if (type === 'trader' && !trader) { toast('Enter a trader for a trader report.'); $('#reportTrader').focus(); return; }
    if (type !== 'trader' && !q) { toast('Enter a ticker first.'); $('#reportQ').focus(); return; }
    location.hash = `#/reports?type=${type}&q=${encodeURIComponent(q)}&trader=${encodeURIComponent(trader)}`;
  });
  $('#copyReportLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('#reportStatus').textContent = 'Report link copied.'; }
    catch { $('#reportStatus').textContent = location.href; }
  });
}

// The guide renders instantly from static copy. Live examples only
// enhance one line later, without blocking or moving the popup.
function howGuideHtml() {
  const section = (n, title, body, open = false) => `
    <details class="howAcc" ${open ? 'open' : ''}>
      <summary><span class="howNumber">${n}</span><span class="howAccTitle">${title}</span><span class="howAccChevron" aria-hidden="true"></span></summary>
      <div class="howAccBody">${body}</div>
    </details>`;
  return `
  <div class="howPage">
    <p class="howSummary">TRIAD checks the trader, the crowd and the argument behind a trade, then gives one clear answer. It shows the records behind the answer and refuses when evidence is too weak.</p>
    ${verdictLegend()}
    <div class="howEngines">
      <article class="howEngineMini isSignal">${sectionIcon('signalproof', 54)}<p class="tag">SignalProof</p><h3>Who is trading?</h3><p>Trader receipts: scored public calls, win rate, sample size.</p></article>
      <article class="howEngineMini isCrowd">${sectionIcon('crowdshift', 54)}<p class="tag">CrowdShift</p><h3>Where is the crowd?</h3><p>Positioning: crowded trades, early moves, leaders, disagreement.</p></article>
      <article class="howEngineMini isThesis">${sectionIcon('thesisradar', 54)}<p class="tag">ThesisRadar</p><h3>Why hold it?</h3><p>Arguments for and against, backers, and the wrong if line.</p></article>
    </div>
    <p class="howCallout">Six checks combine into a score from −100 to +100. At +25 or higher: FOLLOW. At −25 or lower: FADE. Between: NO EDGE, no clear advantage.</p>
    ${section(1, 'The problem: copying blind', `
      <p>Most people meet a trade at the loudest moment, not the safest. Winning calls get shared again and again. Losing calls get deleted, buried or never posted, so the feed can make an average trader look brilliant.</p>
      <p>By the time a call reaches you, price may have moved and the crowd may already be packed in. Copying then can mean buying the excitement, not the opportunity. And a confident post is not a track record: without receipts you cannot tell skill from luck.</p>
      <p>TRIAD slows that moment down and asks three plain questions: Who said it? Where does the crowd stand? What argument supports it, and what would prove that argument wrong?</p>`)}
    ${section(2, 'How a verdict is made', `
      <ol class="howSteps">
        <li><span>1</span><div><h3>Smart money</h3><p>Are traders with stronger records leaning long or short? Their direction carries the most weight.</p></div></li>
        <li><span>2</span><div><h3>Crowding cost</h3><p>Is the trade already packed? Crowding only takes points away. Copying late carries extra risk.</p></div></li>
        <li><span>3</span><div><h3>Specialists</h3><p>What do traders with a record on this exact asset think?</p></div></li>
        <li><span>4</span><div><h3>Leaders confluence</h3><p>Do leading traders agree with each other, or is one famous name standing alone?</p></div></li>
        <li><span>5</span><div><h3>Momentum and timing</h3><p>Is attention rising early, or arriving after a big move?</p></div></li>
        <li><span>6</span><div><h3>Thesis balance</h3><p>How strong are the arguments for and against, and who backs them?</p></div></li>
      </ol>
      <p>No single check shouts over the rest. Missing checks score zero and are named, never hidden.</p>`)}
    ${section(3, 'Trader receipts and the weak source cap', `
      <p>Receipts are the scored public calls behind a trader name. Sample size comes first: more scored calls make the record harder to fake with luck. Labels stay plain: Proven, Mixed, Unproven or Antiskilled pattern, which means the record has done worse than chance often enough to warn you.</p>
      <p>When you check a trade through a named trader, that trader can raise or lower the score. A weak or unproven source also caps the score at 24, below the FOLLOW line at 25. A good idea from a weak source is still a weak reason to copy.</p>
      <p class="howExample" data-how-example>Plain example: the same asset through a proven trader can read FOLLOW when evidence is strong. Through a weak source it can read NO EDGE, because the source cannot carry the decision alone.</p>
      <p>Receipts cover public calls tracked by Centaur. They are not a full brokerage record.</p>
      <p><strong>Three record kinds stay separate.</strong> A trade view is an opinion only: no position was opened and performance is none. A trading event is a classified action, and caution flags such as assumed, added later or made automatically cut its evidence weight. Only a position carries open or closed state and a 30 day return, so only positions enter best and worst calls.</p>`)}
    ${section(4, 'Reading scores and coverage', `
      ${verdictScale(0, 6, 6)}
      <p><strong>Score</strong> tells direction and strength. Positive leans with copying, negative leans against, near zero is balanced or weak.</p>
      <p><strong>Coverage</strong> tells how much evidence stood behind it. Coverage 4 of 6 means four checks had data and two did not. Fewer than two checks with data always reads NO EDGE. TRIAD would rather refuse than dress a guess as a signal.</p>`)}
    ${section(5, 'Verified, Calculated and Guardian view', `
      <p>${layerBadge('verified')} <strong>Verified records</strong> are the source material: names, handles, positions, theses and original posts.</p>
      <p>${layerBadge('calculated')} <strong>Calculated scores</strong> are worked out from those records with the six checks. The parts are shown so the result can be inspected.</p>
      <p>${layerBadge('interpretation')} <strong>Guardian view</strong> explains records in plain words, cites them, shows conflict and refuses when evidence is thin. It is a reading, never a fact by itself.</p>`)}
    ${section(6, 'Live data and history', `
      <p data-how-live>Live means records came from Centaur in the current read. Sample means example records, clearly labelled and never presented as live.</p>
      <p>When a read fails, TRIAD shows an honest error. It does not fill the gap with invented numbers. While live data is on, a timed capture is saved every 15 minutes, so history grows from real captures only. Nothing is backdated. One extra positioning read is still pending release, so nothing critical is built on it.</p>
      <div class="actions"><a class="btn ghost small" href="#/replay">${btnIcon('replay')}<span>Open History</span></a></div>`)}
    ${section(7, 'Guardian Agent and terminal', `
      <p>Ask the Guardian in plain words: check an asset, check it through a trader, compare two traders or explain a thesis. It shows what it checked and names missing evidence.</p>
      <div class="actions"><a class="btn ai small" href="#/ai">${btnIcon('ai')}<span>Open Guardian</span></a></div>
      ${cliSection('how', null)}${mcpSection('how')}`)}
    ${section(8, 'What TRIAD cannot do', `
      <p>It cannot see private trades, full position size or fees. It cannot promise returns: a FOLLOW can lose and a FADE can be wrong. It cannot make thin evidence strong, so balanced or missing evidence reads NO EDGE. That refusal is part of the product.</p>
      <p>TRIAD is positioning research, not financial advice. Your money, risk and timing remain your decision.</p>`)}
    ${section(9, 'Glossary in plain words', `
      <dl class="howGlossary">
        <div><dt>FOLLOW</dt><dd>Evidence leans with the crowd, source checked.</dd></div>
        <div><dt>FADE</dt><dd>Crowd looks crowded or late, evidence leans against copying.</dd></div>
        <div><dt>NO EDGE</dt><dd>No clear advantage. TRIAD refuses to push you either way.</dd></div>
        <div><dt>Coverage</dt><dd>How many of the six checks had data.</dd></div>
        <div><dt>Crowded</dt><dd>Many tracked traders already hold the same side.</dd></div>
        <div><dt>Receipts</dt><dd>The scored public call record behind a name.</dd></div>
        <div><dt>Sample size</dt><dd>How many scored calls support a label.</dd></div>
        <div><dt>Thesis</dt><dd>The argument for a trade.</dd></div>
        <div><dt>Wrong if</dt><dd>The fact that would break a thesis.</dd></div>
        <div><dt>Cap</dt><dd>A score ceiling when the source is weak.</dd></div>
      </dl>`)}
    ${section(10, 'Questions people ask', `
      <div class="howFaq">
        <details><summary>Does NO EDGE mean sell?</summary><p>No. It means no clear advantage from the evidence TRIAD can read. A refusal, not a sell signal.</p></details>
        <details><summary>Does FOLLOW mean buy now?</summary><p>No. Evidence leans with the crowd after the source check. Price, risk and timing still matter.</p></details>
        <details><summary>Why can the same asset change verdict through different traders?</summary><p>The trade evidence stays the same, the source check changes. A proven source can support the score. A weak source caps it.</p></details>
        <details><summary>Why is coverage sometimes low?</summary><p>Some checks have no record for that asset in the current read. Missing checks score zero and are named.</p></details>
        <details><summary>Are trader records complete?</summary><p>No. Public calls tracked by Centaur only. Private trades stay outside the record.</p></details>
      </div>`)}
  </div>`;
}
function enhanceHowGuide() {
  // Nonblocking: swap in current retrieved names when they arrive.
  getOverview().then((ov) => {
    const modal = $('#howModal');
    if (!modal || modal.hidden) return;
    const strong = ov?.examples?.strongTrader?.name;
    const weak = ov?.examples?.weakTrader?.name;
    const el = modal.querySelector('[data-how-example]');
    if (el && strong && weak) {
      el.textContent = `Plain example from current records: the same asset through ${strong} can read FOLLOW when evidence is strong. Through ${weak} it can read NO EDGE, because the source cannot carry the decision alone.`;
    }
    const live = modal.querySelector('[data-how-live]');
    if (live && mode === 'live') live.textContent = 'Live data is on now. Trader names, handles, audiences, positions and theses come from current Centaur records.';
    if (live && mode === 'sample') live.textContent = 'Sample data is on show now. It is labelled on screen and never presented as live.';
  }).catch(() => {});
}
let howOpener = null;
function openHow(opener = null) {
  const modal = $('#howModal');
  if (!modal || !modal.hidden) return;
  const intro = $('#intro');
  if (intro && !intro.hidden) { intro.hidden = true; settleIntro(); }
  howOpener = opener || document.activeElement;
  // Instant: static guide renders in the same frame, no fetch, no
  // loading text, no resizing after open.
  $('#howModalBody').innerHTML = howGuideHtml();
  $('#howModalBody').scrollTop = 0;
  modal.hidden = false;
  setBackgroundInert(true);
  document.body.classList.add('howOpen');
  $('#howDontShow').checked = (() => { try { return localStorage.getItem('triadHowHidden') === '1'; } catch { return false; } })();
  $('#howClose').focus();
  enhanceHowGuide();
}
function closeHow() {
  const modal = $('#howModal');
  if (!modal || modal.hidden) return;
  try {
    if ($('#howDontShow').checked) localStorage.setItem('triadHowHidden', '1');
    else localStorage.removeItem('triadHowHidden');
  } catch { /* private mode */ }
  modal.hidden = true;
  setBackgroundInert(false);
  document.body.classList.remove('howOpen');
  focusVisibleOpener(howOpener);
  howOpener = null;
}
document.addEventListener('click', (e) => {
  const opener = e.target.closest('[data-open-how]');
  if (opener) {
    e.preventDefault();
    $('#avatarMenu').hidden = true;
    $('#avatarBtn')?.setAttribute('aria-expanded', 'false');
    setNav(false);
    openHow(opener);
    return;
  }
  if (e.target.closest('#howClose,#howCloseBottom')) closeHow();
  else if (e.target.closest('#howModal a[href^="#/"]')) closeHow();
  else if (e.target.id === 'howModal') closeHow();
});
document.addEventListener('keydown', (e) => {
  const modal = $('#howModal');
  if (!modal || modal.hidden) return;
  if (e.key === 'Escape') { e.preventDefault(); closeHow(); return; }
  if (e.key !== 'Tab') return;
  const focusables = [...modal.querySelectorAll('button,a,input,[tabindex="0"]')].filter((el) => !el.hidden && el.offsetParent !== null);
  if (!focusables.length) return;
  const first = focusables[0];
  const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  else if (!modal.contains(document.activeElement)) { e.preventDefault(); first.focus(); }
});

async function viewSettings() {
  loading('Opening Settings');
  const health = await api('/api/health').catch(() => null);
  const ov = await getOverview().catch(() => null);
  const snap = health?.snapshots || null;
  const motionOff = (() => { try { return localStorage.getItem('triadMotion') === 'off'; } catch { return false; } })();
  const watchCount = state.watchlists.reduce((n, w) => n + (w.items?.length || 0), 0);
  const unread = state.alerts.filter((a) => !a.read).length;
  view().innerHTML = `
  <header class="pagehead"><p class="kicker">Settings</p><h1>Your TRIAD, your way.</h1>
  <p class="lede">Device preferences, data status and account status. The guide lives in its own popup, not here.</p>
  <div class="actions"><button class="btn small" type="button" data-open-how>${btnIcon('info')}<span>How TRIAD works</span></button></div></header>
  <section class="section"><div class="grid grid2">
    <article class="card howCard"><h2>Appearance</h2>
      <p>Dark is Bold Intelligence. Light is Minimal Light. Same layout, calmer colours.</p>
      <div class="actions">
        <button class="btn small ${currentTheme() === 'dark' ? '' : 'ghost'}" type="button" data-theme-choice="dark"><span>Dark</span></button>
        <button class="btn small ${currentTheme() === 'light' ? '' : 'ghost'}" type="button" data-theme-choice="light"><span>Light</span></button>
      </div>
      <label class="settingsToggle"><input type="checkbox" id="motionToggle" ${motionOff ? '' : 'checked'}> <span>Moving light and glitter</span></label>
      <p class="small muted">Turn motion off for a calm screen. Reduced motion on your device is always respected.</p>
    </article>
    <article class="card howCard"><h2>Alerts and watchlists</h2>
      <p>${watchCount} watched items on this device. ${unread} unread radar alerts.</p>
      <div class="field"><label for="pollSeconds">Alert refresh timer, seconds</label>
      <input id="pollSeconds" type="number" min="30" max="3600" step="30" value="${state.settings.pollSeconds}"></div>
      <p class="small muted">While this tab is visible, watched assets are checked on this timer. Hidden tabs pause and check again when you return. Asset watches only.</p>
      <div class="actions"><button class="btn small" id="saveSettings" type="button">${btnIcon('check')}<span>Save settings</span></button>
      <a class="btn ghost small" href="#/watchlists"><span>Watchlists</span></a>
      <a class="btn ghost small" href="#/alerts"><span>Intelligence Radar</span></a></div>
      <p class="small muted" id="settingsStatus"></p>
    </article>
    <article class="card howCard"><h2>Data status</h2>
      <p>${mode === 'live' ? 'Live data is on. Names, handles, positions and theses come from current Centaur records.' : mode === 'sample' ? 'Sample data is on show and labelled. Nothing sample is presented as live.' : 'Data status is loading.'}</p>
      <p class="small muted">${snap ? `${snap.byMode?.live ?? 0} live history captures saved. History grows from real captures only.` : 'History status is still loading.'}</p>
      <div class="actions"><a class="btn ghost small" href="#/replay"><span>Open History</span></a>
      <a class="btn ghost small" href="https://docs.centaur.io" target="_blank" rel="noopener noreferrer"><span>Centaur docs</span>${btnIcon('arrowUpRight')}</a></div>
    </article>
    <article class="card howCard"><h2>Account</h2>
      <p>Guest research is on. No account is needed to read verdicts, receipts, theses or evidence.</p>
      <p class="small muted">Watchlists and preferences save on this device. Access keys stay on the server and never reach your browser.</p>
    </article>
    <article class="card howCard"><h2>Move your workspace</h2>
      <p>Account sync is not live yet, so export one JSON file and import it on another device. It carries watchlists, alerts and rules, saved research and preferences.</p>
      <p class="small muted">Import is checked before anything changes. A damaged file is refused and your current workspace stays put. Importing replaces the workspace on this device.</p>
      <div class="actions">
        <button class="btn small" type="button" id="exportWorkspace">${btnIcon('copy')}<span>Export workspace JSON</span></button>
        <button class="btn ghost small" type="button" id="importWorkspaceBtn"><span>Import workspace JSON</span></button>
        <input id="importWorkspaceFile" type="file" accept="application/json,.json" hidden>
      </div>
      <p class="small muted" id="workspaceStatus" role="status"></p>
    </article>
  </div></section>
  ${cliSection('settings', ov?.examples)}
  ${mcpSection('settings', ov?.examples)}`;
  document.querySelectorAll('[data-theme-choice]').forEach((button) => {
    button.addEventListener('click', () => { applyTheme(button.dataset.themeChoice); render({ preserveScroll: true }); });
  });
  $('#motionToggle').addEventListener('change', (e) => {
    const on = e.target.checked;
    try { localStorage.setItem('triadMotion', on ? 'on' : 'off'); } catch { /* private mode */ }
    document.documentElement.classList.toggle('motion-paused', !on);
    window.TriadMotion?.setPaused?.(!on);
    toast(on ? 'Motion on.' : 'Motion off.');
  });
  $('#saveSettings').addEventListener('click', () => {
    state.settings.pollSeconds = Math.min(3600, Math.max(30, Math.round(Number($('#pollSeconds').value) || 120)));
    $('#pollSeconds').value = state.settings.pollSeconds;
    saveState();
    scheduleAlertPoll();
    $('#settingsStatus').textContent = 'Settings saved on this device.';
  });
  $('#exportWorkspace')?.addEventListener('click', () => {
    let motion = null;
    let howHidden = null;
    try {
      motion = localStorage.getItem('triadMotion');
      howHidden = localStorage.getItem('triadHowHidden') === '1';
    } catch { /* private mode */ }
    downloadJson('triad-workspace.json', exportWorkspace(state, {
      theme: currentTheme(), motion, howHidden,
    }));
    $('#workspaceStatus').textContent = 'Workspace exported. Keep the file somewhere safe.';
  });
  $('#importWorkspaceBtn')?.addEventListener('click', () => $('#importWorkspaceFile')?.click());
  $('#importWorkspaceFile')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const status = $('#workspaceStatus');
    if (file.size > 2_000_000) {
      status.textContent = 'That file is too large to be a TRIAD workspace. Nothing changed.';
      return;
    }
    let parsed = null;
    try { parsed = JSON.parse(await file.text()); } catch { parsed = null; }
    const imported = importWorkspace(parsed);
    if (!imported) {
      status.textContent = 'That file is not a valid TRIAD workspace export. Nothing changed.';
      return;
    }
    state = imported.state;
    saveState();
    if (imported.preferences.theme) applyTheme(imported.preferences.theme);
    try {
      if (imported.preferences.motion) {
        localStorage.setItem('triadMotion', imported.preferences.motion);
        const motionOff = imported.preferences.motion === 'off';
        document.documentElement.classList.toggle('motion-paused', motionOff);
        window.TriadMotion?.setPaused?.(motionOff);
      }
      if (imported.preferences.howHidden === true) localStorage.setItem('triadHowHidden', '1');
      if (imported.preferences.howHidden === false) localStorage.removeItem('triadHowHidden');
    } catch { /* private mode */ }
    scheduleAlertPoll();
    toast('Workspace imported.');
    render({ preserveScroll: true });
  });
}

// Watch buttons anywhere
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-watch]');
  if (!b) return;
  const listId = state.watchlists[0].id;
  const identity = { slug: b.dataset.slug || null, ticker: b.dataset.ticker || null };
  let watching;
  if (isWatched(state, b.dataset.watch, b.dataset.key, identity)) {
    state.watchlists.forEach((w) => { state = removeItem(state, w.id, b.dataset.watch, b.dataset.key, identity); });
    watching = false;
  } else {
    let socialProfiles = [];
    try { socialProfiles = JSON.parse(b.dataset.social || '[]'); } catch { socialProfiles = []; }
    state = addItem(state, listId, { kind: b.dataset.watch, key: b.dataset.key, ...identity, label: b.dataset.label, socialProfiles, avatarUrl: b.dataset.avatar || null });
    watching = true;
    toast(`Watching ${b.dataset.label}.`);
  }
  b.setAttribute('aria-pressed', String(watching));
  b.setAttribute('aria-label', `${watching ? 'Stop watching' : 'Watch'} ${b.dataset.label}`);
  b.innerHTML = `${icon(watching ? 'check' : 'eye', 'btnicon', 15)}<span>${watching ? 'Watching' : 'Watch'}</span>`;
  saveState();
});

// Router. Renders are queued: a slow earlier view can never overwrite
// a newer one, and the final screen always matches the address bar.
// Navigating shows a loading state straight away while the queued
// render catches up.
const ROUTE_TITLES = {
  overview: 'Overview', discover: 'Traders', opportunities: 'Opportunities',
  signalproof: 'SignalProof', trader: 'Trader receipts', compare: 'Compare traders',
  crowdshift: 'CrowdShift', thesisradar: 'ThesisRadar', thesis: 'Thesis',
  evidence: 'Evidence Explorer', replay: 'History', assets: 'Assets', asset: 'Asset',
  intelligence: 'TRIAD Intelligence', ai: 'Guardian Agent', saved: 'Saved Research',
  watchlists: 'Watchlists', alerts: 'Alerts', reports: 'Reports', settings: 'Settings',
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
    else if (route === 'asset' && segments[1]) await viewAsset(decodeURIComponent(segments[1]), params);
    else if (route === 'asset') await viewAssets(params);
    else if (route === 'intelligence') await viewIntelligence(params);
    else if (route === 'ai') await viewGuardian(params);
    else if (route === 'opportunities') await viewOpportunities();
    else if (route === 'saved') viewSavedResearch();
    else if (route === 'watchlists') await viewWatchlists();
    else if (route === 'alerts') await viewAlerts();
    else if (route === 'reports') await viewReports(params);
    else if (route === 'settings') await viewSettings();
    else {
      view().innerHTML = `<section class="card emptystate emptystate--card">${icon('discover', 'emptyicon', 28)}<p class="kicker">Page not found</p>
        <h1 style="font-size:32px">That page does not exist.</h1>
        <p class="muted">The link may be old or mistyped. Everything else is still here.</p>
        <div class="actions"><a class="btn small" href="#/overview">${btnIcon('arrowLeft')}<span>Back to dashboard</span></a>
        <a class="btn ghost small" href="#/discover">${btnIcon('discover')}<span>Discover traders</span></a>
        <a class="btn ghost small" href="#/assets">${btnIcon('assets')}<span>Asset Explorer</span></a></div></section>`;
    }
  } catch (err) {
    fail(err);
  }
  view().insertAdjacentHTML('afterbegin', breadcrumbHtml(route, segments));
  document.querySelectorAll('table').forEach((table) => {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    table.querySelectorAll('tbody tr').forEach((tr) =>
      [...tr.children].forEach((td, i) => { if (heads[i]) td.dataset.label = heads[i]; }));
  });
  const hashNow = location.hash;
  const navigated = !options.preserveScroll && hashNow !== lastRenderedHash && lastRenderedHash !== null;
  if (options.preserveScroll && options.scrollY) window.scrollTo({ top: options.scrollY });
  else if (!options.preserveScroll && hashNow !== lastRenderedHash) window.scrollTo({ top: 0 });
  lastRenderedHash = hashNow;
  // Land keyboard and screen reader focus on the new heading after a
  // route change, unless an overlay owns focus right now.
  if (navigated && $('#howModal')?.hidden && $('#palette')?.hidden && $('#intro')?.hidden) {
    const heading = view().querySelector('h1');
    if (heading) { heading.setAttribute('tabindex', '-1'); heading.focus({ preventScroll: true }); }
    else view().focus({ preventScroll: true });
  }
}
window.addEventListener('hashchange', () => render());

// Legacy deep links like /?q=<ticker>&trader=<handle>
const legacy = new URLSearchParams(location.search);
if (legacy.get('q') && !location.hash) {
  location.hash = `#/overview?q=${encodeURIComponent(legacy.get('q'))}&trader=${encodeURIComponent(legacy.get('trader') || '')}`;
}
saveState();
// No boot health call: the first records read sets the mode pill,
// and a failed first read marks records unavailable in fail().
try {
  if (localStorage.getItem('triadMotion') === 'off') document.documentElement.classList.add('motion-paused');
} catch { /* private mode */ }
render();
// Guide popup on load and reload, with a clear close and a
// do not show again choice saved on this device.
introGate.then(() => setTimeout(() => {
  let hidden = false;
  try { hidden = localStorage.getItem('triadHowHidden') === '1'; } catch { hidden = false; }
  if (!hidden) openHow(null);
}, 650));

// Installable shell. Registration failure never blocks the app.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js?v=20261216p', { updateViaCache: 'none' }).catch(() => {});
  });
}
