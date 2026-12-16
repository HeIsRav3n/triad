import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
const read = (p) => readFile(new URL(`../${p}`, import.meta.url), 'utf8');

test('social profiles use X and Telegram logo buttons, both only when recorded', async () => {
  const [app, server, sample] = await Promise.all([
    read('public/app.js'), read('src/server.js'), read('src/sample.js'),
  ]);
  assert.match(app, /function socialProfiles\(input\)/);
  assert.match(app, /linkedAccounts/);
  assert.match(app, /sourceIdentities/);
  assert.match(app, /SOCIAL_LOGOS = \{/);
  assert.match(app, /socialLogoSvg--\$\{key\}/);
  assert.match(app, /class="socialLogoBtn socialLogoBtn--\$\{esc\(profile\.platform\)\}"/);
  assert.match(app, /Open \$\{platform\} profile for \$\{name\}/);
  assert.match(app, /socialLogoButtons\(input\)/);
  assert.match(app, /socialLogoButtons\(layer, \{ className: 'socialLogoButtons--profile' \}\)/);
  assert.doesNotMatch(app, /Source profile|Open recorded profile|>Open profile</);
  assert.match(server, /publicLinkedAccounts/);
  assert.match(server, /linkedAccounts: publicLinkedAccounts\(t\)/);
  assert.match(sample, /linkedAccounts: \[\{ platform: 'TELEGRAM'/);
});

test('profile eyebrow, badges, metrics and calculated row are scaled cleanly', async () => {
  const [app, css] = await Promise.all([read('public/app.js'), read('public/styles.css')]);
  assert.match(app, /class="tag profileEyebrow"/);
  assert.match(app, /class="profileLayerRow"/);
  assert.match(css, /\.socialLogoBtn\{[^}]*width:40px;height:40px;min-width:40px/s);
  assert.match(css, /\.socialLogoSvg\{display:block;width:18px;height:18px/);
  assert.match(css, /\.profileEyebrow\{[^}]*flex-wrap:wrap/s);
  assert.match(css, /\.profileMetrics \.traderMetric\{min-height:78px/);
  assert.match(css, /\.profileLayerRow\{[^}]*display:flex/s);
  assert.match(css, /\.profileEyebrow\{font-size:10px/);
});

test('social logo buttons cover every trader surface', async () => {
  const [app, css, report, store] = await Promise.all([
    read('public/app.js'), read('public/styles.css'), read('src/report.js'), read('public/store.js'),
  ]);
  for (const marker of [
    'socialLogoButtons(input)', // overview, discover, leaderboard, asset, thesis backer cards
    'socialLogoButtons(merged)', // activity and evidence cards
    'socialLogoButtons(trader)', // evidence events and intelligence
    'socialLogoButtons(r, { className: \'socialLogoButtons--search\' })',
    'socialLogoButtons(v.trader',
    'socialLogoButtons(l)', // compare table
    'socialLogoButtons(report.trader)',
    'guardianPromptSocials',
    "linkedAccounts: i.socialProfiles || []", // watchlist and overview watched chips
    'data-social=',
  ]) assert.ok(app.includes(marker), marker);
  assert.doesNotMatch(app, /Source profile|Open recorded profile|>Open profile</);
  assert.match(report, /trader: traderIdentity/);
  assert.match(store, /socialProfiles: Array\.isArray\(item\.socialProfiles\)/);
  assert.match(css, /\.searchResultRow,\.paletteRow/);
  assert.match(css, /\.guardianPromptSocials/);
  assert.match(css, /\.reportTraderHead/);
});
