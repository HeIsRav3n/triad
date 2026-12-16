import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const css = read('public/styles.css');
const motionCss = read('public/motion.css');
const html = read('public/index.html');
const app = read('public/app.js');
const motion = read('public/motion.js');
const motionCssText = motionCss;

const hiddenInventory = [
  ['intro', 'intro'], ['scrim', 'scrim'], ['searchResults', 'searchresults'],
  ['alertCount', 'badge'], ['avatarMenu', 'avatarmenu'],
  ['sampleBanner', 'samplebanner'], ['palette', 'palette'],
  ['shortcuts', 'palette'], ['howModal', 'howModal'], ['toast', 'toast'],
];

test('global hidden guard beats every component display rule', () => {
  const guard = css.indexOf('[hidden]{display:none!important}');
  assert.ok(guard >= 0, 'global [hidden] guard present');
  assert.ok(guard < css.indexOf('.samplebanner{display:flex'), 'guard is declared before component display rules');
  for (const [id, cls] of hiddenInventory) {
    assert.match(html, new RegExp(`id="${id}"[^>]*\\bhidden\\b|\\bhidden\\b[^>]*id="${id}"`), `${id} starts hidden`);
    assert.ok(cls, `${id} class inventoried`);
  }
  assert.match(app, /id="checkError"[^>]* hidden>/);
  assert.match(app, /id="guardianClear"[^>]*\$\{history\.length \? '' : 'hidden'\}/);
  assert.match(app, /id="importWorkspaceFile"[^>]* hidden>/);
  // No stylesheet may give a [hidden] selector a visible display.
  for (const sheet of [css, motionCss]) {
    for (const match of sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const [, selector, body] = match;
      if (!selector.includes('[hidden]') || selector.includes(':not([hidden])')) continue;
      const display = body.match(/display\s*:\s*([^;!]+)/);
      if (display) assert.equal(display[1].trim(), 'none', `${selector.trim()} must not display hidden elements`);
    }
  }
  assert.doesNotMatch(`${app}\n${motion}`, /style\.display\s*=/, 'JS never fights the hidden attribute with inline display');
});

test('offscreen and leaving states are not focusable or clickable traps', () => {
  assert.match(css, /@media\(max-width:860px\)\{[\s\S]*\.sidebar\{\s*visibility:hidden;/);
  assert.match(css, /body\.navopen \.sidebar\{\s*visibility:visible;/);
  assert.match(css, /\.toast\{pointer-events:none\}/);
  assert.match(css, /\.intro\.leaving\{visibility:hidden;/);
  assert.match(css, /\.skiplink:focus\{transform:none/);
  assert.match(app, /<span class="btn ghost small paginationDisabled" aria-disabled="true">Previous<\/span>/);
  assert.doesNotMatch(app, /<a[^>]*paginationDisabled/);
});

test('selected palette row is visibly painted where the class is toggled', () => {
  assert.match(app, /class="paletteRow \$\{i === paletteSel \? 'sel' : ''\}"/);
  assert.match(app, /closest\('\.paletteRow'\)\?\.classList\.toggle\('sel'/);
  assert.match(css, /\.paletteResults \.paletteRow\.sel>a\[data-palette-main\]\{/);
  assert.match(css, /\.searchresults a\.sel\{/);
  assert.match(css, /\.searchRecent\.sel\{/);
});

test('aria-hidden content carries no focusable controls', () => {
  const sources = `${html}\n${app}`;
  const focusableHidden = [...sources.matchAll(/<(a|button|input|select|textarea)\b[^>]*aria-hidden="true"[^>]*>/g)];
  assert.deepEqual(focusableHidden.map((m) => m[0]), []);
  assert.doesNotMatch(sources, /aria-hidden="true"[^>]*tabindex="(?!-1)/);
  assert.doesNotMatch(app, /class="convergeMobile" aria-hidden="true"/, 'visible mobile convergence text stays in AT order');
  for (const cls of ['skeleton']) {
    const at = sources.indexOf(`class="${cls}" aria-hidden="true"`);
    assert.ok(at >= 0, `${cls} decorative block present`);
    const end = sources.indexOf('</div>', at);
    const block = sources.slice(at, end > at ? end : at + 900);
    assert.doesNotMatch(block, /<(a|button|input|select|textarea)\b/, `${cls} has no focusable descendant`);
  }
  assert.match(motion, /canvas\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(motionCss, /\.motion-glitter\{[\s\S]*?pointer-events:none;/);
});

test('toggle states keep aria-expanded in step with hidden', () => {
  for (const pattern of [
    /menu\.hidden = !menu\.hidden;[\s\S]*?aria-expanded', String\(!menu\.hidden\)/,
    /searchBox\(\)\.hidden = true;[\s\S]*?aria-expanded', 'false'/,
    /box\.hidden = false;[\s\S]{0,80}?setAttribute\('aria-expanded', 'true'\)/,
    /hidden = !open;[\s\S]*?aria-expanded', String\(open\)/,
  ]) assert.match(app, pattern);
});


test('state lifecycle traps found in audit stay fixed', () => {
  assert.match(motion, /localStorage\?\.getItem\('triadMotion'\) === 'off'/);
  assert.match(app, /imported\.preferences\.motion[\s\S]*?TriadMotion\?\.setPaused/);
  assert.match(motionCssText, /motion-paused \.mobilebrand::before/);
  assert.match(motionCssText, /motion-paused \.gauge \.needle::after/);
  assert.match(app, /addEventListener\('resize'[\s\S]*?innerWidth > 860[\s\S]*?setNav\(false\)/);
  assert.match(css, /@media\(max-width:860px\)\{[\s\S]*body\.collapsed \.workspace\{display:block\}/);
  assert.match(app, /id="guardianClear"[^>]*aria-label="Clear conversation"/);
  assert.match(app, /id="importWorkspaceBtn"[\s\S]*?importWorkspaceFile'\).*\.click\(\)/);
  assert.match(app, /function setBackgroundInert/);
  assert.match(app, /el\.inert = inert/);
  assert.match(app, /function focusVisibleOpener/);
  assert.match(app, /removeAttribute\('aria-activedescendant'\)/);
  assert.match(app, /area\.setAttribute\('aria-hidden', 'true'\)/);
  assert.match(app, /previousFocus\.focus\(\)/);
});

test('browser audit stacking and stale search states stay fixed', () => {
  assert.match(app, /function closeSearch\(\) \{\s*clearTimeout\(searchTimer\);\s*searchSeq \+= 1;/);
  assert.match(app, /if \(!palette\.hidden\) closePalette\(\);[\s\S]*else if \(!shortcutsPanel\.hidden\) closeShortcuts\(\);/);
  assert.match(app, /const introOpen = !\$\('#intro'\)\.hidden && !\$\('#intro'\)\.classList\.contains\('leaving'\);/);
  assert.match(app, /const modalOpen = introOpen \|\| howOpen \|\| !palette\.hidden \|\| !shortcutsPanel\.hidden;/);
  assert.match(app, /querySelectorAll\('\.mainwrap,\.mobilenav,\.skiplink'\)[\s\S]*el\.inert = open && mobile/);
  assert.match(app, /focusout[\s\S]*closeSearch\(\)/);
});

test('collapsed open label fits and check errors announce', () => {
  assert.match(css, /body\.collapsed \.collapseBtn\{padding-inline:6px;gap:4px\}/);
  assert.match(app, /id="checkError" role="alert" aria-live="assertive" hidden/);
});
