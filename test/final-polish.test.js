import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

function visibleHtmlText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function proseStrings(source) {
  const found = [];
  const pattern = /(['"`])((?:\\.|(?!\1)[\s\S]){0,900}?)\1/g;
  for (const match of source.matchAll(pattern)) {
    let value = match[2]
      .replace(/\$\{[^}]*\}/g, ' ')
      .replace(/<[^>]+>/g, ' ')
      .replace(/https?:\/\/\S+/g, ' ')
      .replace(/@[A-Za-z0-9_]+/g, ' ')
      .replace(/\b(?:equities|crypto|commodities|indices|stocks|forex)-[a-z0-9.-]+\b/gi, ' ')
      .replace(/\btriad\s+(?:check|crowded|trending|theses|trader|compare|health|help)(?:\s+--[a-z-]+(?:\s+\S+)?)*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!value.includes(' ')) continue;
    if (/^(?:Inter|Geist|system-ui|sans-serif|margin-top|font-size|content-type|application\/|public,|private,)/i.test(value)) continue;
    if (/^[a-z0-9_:\-./ ]+$/i.test(value) && !/[.!?]$/.test(value)) continue;
    found.push(value);
  }
  return found;
}

test('live data pill has exact aligned geometry in both themes', async () => {
  const [html, app, css] = await Promise.all([
    read('public/index.html'), read('public/app.js'), read('public/styles.css'),
  ]);
  assert.match(html, /id="modePill" class="modepill"/);
  assert.match(html, /modepilldot[\s\S]*?width="8" height="8"/);
  assert.match(app, /icon\('dot', 'modepilldot', 8\)/);
  assert.match(css, /\.topbar \.modepill\{[\s\S]*?display:inline-flex;align-items:center;justify-content:center;gap:7px;[\s\S]*?height:40px;min-height:40px;padding:0 14px/);
  assert.match(css, /\.topbar \.modepill \.modepilldot\{[\s\S]*?width:8px;height:8px;flex:0 0 8px/);
  assert.match(css, /\.topbar \.modepill \.modepilldot svg\{display:block;width:8px;height:8px\}/);
  assert.match(css, /@media\(max-width:860px\)\{[\s\S]*?\.topbar \.modepill\{height:38px;min-height:38px;padding:0 12px;font-size:12px;gap:7px\}/);
  assert.match(css, /livePulse 2\.4s ease-out infinite/);
  assert.match(css, /prefers-reduced-motion:reduce[\s\S]*?modepill\.live \.modepilldot::after\{animation:none/);
});

test('copyright footer is complete, glassy and safe above mobile navigation', async () => {
  const [html, css] = await Promise.all([read('public/index.html'), read('public/styles.css')]);
  assert.match(html, /<footer class="foot" aria-label="TRIAD footer">/);
  assert.match(html, /© 2026 TRIAD\. All rights reserved\./);
  assert.match(html, /href="#\/ai">Guardian<\/a>/);
  assert.match(html, /href="#\/settings">How TRIAD works<\/a>/);
  assert.match(html, /data-copy-command="triad crowded">Copy CLI command<\/button>/);
  assert.match(css, /\.view\{flex:1 0 auto;width:100%\}/);
  assert.match(css, /\.footInner\{[\s\S]*?border-radius:24px;[\s\S]*?backdrop-filter:blur\(var\(--glass-blur\)\)/);
  assert.match(css, /@media\(max-width:860px\)\{[\s\S]*?\.foot\{width:calc\(100% - 28px\);padding-bottom:calc\(104px \+ env\(safe-area-inset-bottom\)\)\}/);
});

test('visible copy has no hyphen compounds, long dashes or ISO dates', async () => {
  const html = await read('public/index.html');
  const visible = visibleHtmlText(html);
  assert.doesNotMatch(visible, /[A-Za-z]-[A-Za-z]/, visible);
  assert.doesNotMatch(visible, /[–—]/, visible);
  assert.doesNotMatch(visible, /\b\d{4}-\d{2}-\d{2}\b/, visible);

  const files = [
    'public/app.js', 'src/agent.js', 'src/ai.js', 'src/product.js',
    'src/trader.js', 'src/report.js', 'src/avatar.js', 'bin/triad.js',
  ];
  const banned = /\b(?:instruction-like|position-count|importance-weighted|importance-ranked|one-sided|confidence-weighted|co-occurrence|open-time|non-image|evidence-backed)\b/i;
  for (const file of files) {
    const source = await read(file);
    assert.doesNotMatch(source, /[–—]/, file);
    for (const value of proseStrings(source)) {
      assert.doesNotMatch(value, banned, `${file}: ${value}`);
      assert.doesNotMatch(value, /\b\d{4}-\d{2}-\d{2}\b/, `${file}: ${value}`);
    }
  }
  const app = await read('public/app.js');
  assert.doesNotMatch(app, /String\([^)]*(?:At|Time|Date)[^)]*\)\.slice\(0, ?10\)/);
  assert.doesNotMatch(app, /generatedAt\.slice\(0, ?19\)/);
});

test('negative numbers use a proper minus sign in visible formatting', async () => {
  const [app, agent, ai, cli] = await Promise.all([
    read('public/app.js'), read('src/agent.js'), read('src/ai.js'), read('bin/triad.js'),
  ]);
  for (const source of [app, agent, ai, cli]) assert.match(source, /\\u2212|−/);
  assert.match(app, /const displayText =/);
  assert.match(app, /MONTHS\[Number\(month\) - 1\]/);
  assert.match(cli, /text\.replace\(\/\^-\/, '\\u2212'\)/);
});
