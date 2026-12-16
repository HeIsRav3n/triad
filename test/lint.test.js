import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  checkCss, checkGlyphs, checkHtml, checkJsText, checkJson,
  checkMarkers, checkWhitespace, lintRoot,
} from '../scripts/lint.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const rules = (findings) => findings.map((item) => item.rule);

test('css: transition all and layout transitions are flagged', () => {
  const css = '.a{transition:all .2s}\n.b{transition:width .2s, opacity .2s}\n';
  assert.deepEqual(rules(checkCss('public/styles.css', css)),
    ['css-transition-all', 'css-layout-transition']);
  const prop = '.a{transition-property:height, transform}\n';
  assert.deepEqual(rules(checkCss('public/styles.css', prop)),
    ['css-layout-transition']);
  // A shorthand naming no property defaults to "all".
  assert.deepEqual(rules(checkCss('public/styles.css',
    '.a{transition:.2s ease}\n')), ['css-transition-all']);
  assert.deepEqual(checkCss('public/styles.css',
    '.a{transition:transform .2s cubic-bezier(.2,.8,.2,1), opacity .2s}\n'
    + '.b{transition:none}\n'), []);
});

test('css: documented layout-transition exception is honoured', () => {
  const above = '/* lint-allow: layout-transition -- sidebar rail */\n'
    + '.a{transition:width .2s}\n';
  assert.deepEqual(checkCss('public/styles.css', above), []);
  const sameLine = '.a{transition:width .2s} /* lint-allow: layout-transition -- rail */\n';
  assert.deepEqual(checkCss('public/styles.css', sameLine), []);
  const noReason = '/* lint-allow: layout-transition */\n.a{transition:width .2s}\n';
  assert.deepEqual(rules(checkCss('public/styles.css', noReason)),
    ['css-layout-transition']);
});

test('css: duplicate properties, fallbacks and unbalanced braces', () => {
  assert.deepEqual(rules(checkCss('x.css', '.a{color:red;color:blue}\n')),
    ['css-duplicate']);
  // Vendor-prefix and var() fallbacks are legitimate duplicates.
  assert.deepEqual(checkCss('x.css',
    '.a{display:-webkit-box;display:flex;color:#fff;color:var(--ink)}\n'), []);
  assert.deepEqual(checkCss('x.css',
    '.a{background:#000;background:linear-gradient(#000,#111)}\n'
    + '@font-face{src:url(a.woff2);src:url(a.woff)}\n'), []);
  // Same property in different blocks, and inside @media, is fine.
  assert.deepEqual(checkCss('x.css',
    '.a{color:red}\n@media (min-width:1px){.a{color:blue}}\n'), []);
  assert.deepEqual(rules(checkCss('x.css', '.a{color:red\n')), ['css-braces']);
  assert.deepEqual(rules(checkCss('x.css', '.a{color:red}}\n')), ['css-braces']);
  // Braces and semicolons inside strings, comments and url() are noise.
  assert.deepEqual(checkCss('x.css',
    '.a{content:"};{";background:url(data:image/svg+xml;utf8,<svg></svg>)}\n/* } */\n'), []);
});

test('html: lang, viewport, alt, icon buttons, duplicate ids', () => {
  const bad = '<html><head></head><body>'
    + '<img src="/x.png">'
    + '<button type="button"><svg viewBox="0 0 1 1"></svg></button>'
    + '<div id="a"></div><span id="a"></span>'
    + '</body></html>\n';
  assert.deepEqual(rules(checkHtml('public/index.html', bad)).sort(), [
    'html-alt', 'html-duplicate-id', 'html-icon-button',
    'html-lang', 'html-viewport',
  ]);
  const good = '<!doctype html>\n<html lang="en">\n<head>'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '</head><body><img src="/x.png" alt="">'
    + '<button type="button" aria-label="Refresh"><svg viewBox="0 0 1 1"></svg></button>'
    + '<button type="button">Refresh</button>'
    + '<div id="a"></div></body></html>\n';
  assert.deepEqual(checkHtml('public/index.html', good), []);
  // Fragment mode (app.js templates): alt and icon buttons only.
  assert.deepEqual(rules(checkHtml('public/app.js',
    '<img src="/x.png"><button><svg></svg></button>', { document: false })),
  ['html-alt', 'html-icon-button']);
  assert.deepEqual(checkHtml('public/app.js',
    '<button>${label}</button>', { document: false }), []);
});

test('glyphs: emoji and glyph icons flagged, prose arrow allowed', () => {
  const menu = '\u2630';
  const reload = '\u21bb';
  const command = '\u2318';
  const fire = '\u{1f525}';
  const arrow = '\u2192';
  const findings = checkGlyphs('public/index.html',
    `<button>${menu}</button> ${reload} ${command}K ${fire} see ${arrow} docs\n`);
  assert.equal(findings.length, 4);
  assert.ok(findings.every((item) => item.rule === 'glyph-icon'));
  assert.deepEqual(checkGlyphs('public/app.js', `a ${arrow} b\n`), []);
});

test('js text: markers, debug statements and credential patterns', () => {
  const marker = 'TO' + 'DO';
  const fix = 'FIX' + 'ME';
  const debug = 'debug' + 'ger;';
  const secretLog = 'console.' + 'log(process.' + 'env.CENTAUR_API_KEY);';
  const providerKey = 'sk-' + 'a'.repeat(24);
  const findings = checkJsText('src/x.js',
    `// ${marker}: later\n// ${fix}\n${debug}\n${secretLog}\nconst k = "${providerKey}";\n`);
  assert.deepEqual(rules(findings).sort(), [
    'debug-statement', 'leftover-marker', 'leftover-marker',
    'secret-literal', 'secret-log',
  ]);
  assert.deepEqual(checkJsText('src/x.js',
    'console.log("listening on port", port);\n'), []);
  // Naming an env var in prose is fine; interpolating its value is not.
  const prose = 'console.' + 'log("mode: sample (set CENTAUR_API_KEY for live)");\n';
  assert.deepEqual(checkJsText('scripts/x.mjs', prose), []);
  const interpolated = 'console.' + 'log(`key=${process.' + 'env.X}`);\n';
  assert.deepEqual(rules(checkJsText('src/x.js', interpolated)), ['secret-log']);
  const assignment = 'const api' + 'Key = "' + 'b'.repeat(24) + '";\n';
  assert.deepEqual(rules(checkJsText('src/x.js', assignment)), ['secret-literal']);
  // Test fixtures may carry fake assignments.
  assert.deepEqual(checkJsText('test/x.test.js', assignment,
    { hardcodedAssignment: false }), []);
});

test('markers are caught in css and html text too', () => {
  const marker = 'TO' + 'DO';
  assert.deepEqual(rules(checkMarkers('public/styles.css',
    `/* ${marker}: restyle */\n.a{color:red}\n`)), ['leftover-marker']);
  assert.deepEqual(checkMarkers('public/styles.css', '.a{color:red}\n'), []);
});

test('json and whitespace hygiene', () => {
  assert.deepEqual(checkJson('package.json', '{"a":1}\n'), []);
  assert.deepEqual(rules(checkJson('package.json', '{"a":}\n')), ['json']);
  assert.deepEqual(rules(checkJson('public/manifest.webmanifest', 'nope')),
    ['json']);
  assert.deepEqual(checkWhitespace('src/x.js', 'const a = 1;\n'), []);
  assert.deepEqual(rules(checkWhitespace('src/x.js', 'const a = 1;  \n')),
    ['trailing-whitespace']);
  assert.deepEqual(rules(checkWhitespace('src/x.js', 'const a = 1;')),
    ['final-newline']);
});

function fixtureRoot(files) {
  const root = mkdtempSync(join(tmpdir(), 'triad-lint-'));
  for (const [rel, content] of Object.entries(files)) {
    const abs = join(root, rel);
    mkdirSync(join(abs, '..'), { recursive: true });
    writeFileSync(abs, content);
  }
  return root;
}

test('lintRoot: clean fixture passes, syntax error is reported', () => {
  const clean = fixtureRoot({
    'package.json': '{"name":"fixture","private":true,"type":"module"}\n',
    'src/ok.js': 'export const ok = 1;\n',
    'public/index.html': '<!doctype html>\n<html lang="en">\n<head>'
      + '<meta name="viewport" content="width=device-width">\n</head>\n'
      + '<body><img src="/x.png" alt=""></body>\n</html>\n',
    'public/styles.css': '.a{transition:transform .2s, opacity .2s}\n',
    'public/manifest.webmanifest': '{"name":"fixture"}\n',
  });
  try {
    const result = lintRoot(clean);
    assert.deepEqual(result.findings, []);
    assert.ok(result.jsChecked >= 1);
  } finally {
    rmSync(clean, { recursive: true, force: true });
  }

  const broken = fixtureRoot({
    'package.json': '{"name":"fixture","type":"module"}\n',
    'src/bad.js': 'export const = 1;\n',
  });
  try {
    const result = lintRoot(broken);
    assert.deepEqual(rules(result.findings), ['syntax']);
    assert.equal(result.findings[0].file, 'src/bad.js');
  } finally {
    rmSync(broken, { recursive: true, force: true });
  }
});

test('wiring: npm lint script and CI workflow run lint, test, evidence', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.lint, 'node scripts/lint.mjs');
  const ci = readFileSync(join(ROOT, '.github/workflows/ci.yml'), 'utf8');
  assert.match(ci, /node-version:\s*20/);
  assert.match(ci, /npm ci/);
  assert.match(ci, /npm run lint/);
  assert.match(ci, /npm test/);
  assert.match(ci, /npm run evidence/);
});
