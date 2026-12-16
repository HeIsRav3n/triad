import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8');

test('guide opens instantly from static copy with fixed geometry', async () => {
  const [app, css] = await Promise.all([read('public/app.js'), read('public/styles.css')]);
  assert.doesNotMatch(app, /Opening the guide/);
  assert.match(app, /function openHow\(opener = null\) \{[\s\S]*?howModalBody'\)\.innerHTML = howGuideHtml\(\);[\s\S]*?modal\.hidden = false;/);
  assert.match(app, /class="howAcc"/);
  assert.match(css, /\.howModalCard\{width:min\(860px,100%\);height:min\(92dvh,900px\)/);
  assert.match(css, /\.howModalBody\{flex:1 1 auto;min-height:0;overflow-y:auto/);
  assert.match(css, /height:min\(94dvh,900px\)/);
});

test('no stale app: versioned assets, network first worker, revalidating code', async () => {
  const [html, app, sw] = await Promise.all([read('public/index.html'), read('public/app.js'), read('public/sw.js')]);
  for (const asset of ['styles.css', 'motion.css', 'app.js', 'motion.js', 'theme-boot.js']) {
    assert.match(html, new RegExp(`${asset.replace('.', '\\.')}\\?v=`), asset);
  }
  assert.match(app, /from '\.\/store\.js\?v=/);
  assert.match(app, /from '\.\/product\.js\?v=/);
  assert.match(sw, /triad-shell-v10/);
  assert.match(sw, /Network first/);
  assert.doesNotMatch(sw, /triad-shell-v1'/);
});

test('social logos are visible marks, never visible profile text', async () => {
  const app = await read('public/app.js');
  assert.doesNotMatch(app, />Open profile</);
  assert.doesNotMatch(app, />Source profile</);
  assert.match(app, /socialLogoSvg/);
  assert.match(app, /aria-label="\$\{esc\(label\)\}"/);
});
