import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
const read=(p)=>readFile(new URL(`../${p}`,import.meta.url),'utf8');
test('social handles are direct safe redirects with canonical fallback',async()=>{
 const app=await read('public/app.js');
 assert.match(app,/function socialProfileUrl/);
 assert.match(app,/https:\/\/x\.com\/\$\{handle\}/);
 assert.match(app,/https:\/\/t\.me\/\$\{handle\}/);
 assert.match(app,/class="socialHandle"/);
 assert.match(app,/Open \$\{platform\} profile for/);
 assert.match(app,/normalizeExternalUrl\(item\.url/);
 assert.doesNotMatch(app,/Source profile/);
});
test('How guide is popup on reload with clear close and opt out',async()=>{
 const [app,html]=await Promise.all([read('public/app.js'),read('public/index.html')]);
 assert.match(html,/id="howModal"[^>]*role="dialog" aria-modal="true"/);
 assert.match(html,/id="howClose"[^>]*aria-label="Close How TRIAD works"/);
 assert.match(html,/Do not show this on reload/);
 assert.match(html,/data-open-how>How TRIAD works/);
 assert.match(app,/triadHowHidden/);
 assert.match(app,/if \(!hidden\) openHow\(null\)/);
 assert.match(app,/e\.target\.id === 'howModal'/);
 assert.match(app,/Escape/);
});
test('Settings is separate from guide and spacing gap is tightened',async()=>{
 const [app,css]=await Promise.all([read('public/app.js'),read('public/styles.css')]);
 const settings=app.slice(app.indexOf('async function viewSettings'),app.indexOf('// Watch buttons'));
 assert.match(settings,/Your TRIAD, your way/);
 assert.match(settings,/Appearance/); assert.match(settings,/Data status/); assert.match(settings,/Account/);
 assert.doesNotMatch(settings,/The problem: copying blind/);
 assert.match(css,/\.view\{flex:0 1 auto;padding-bottom:26px\}/);
 assert.match(css,/\.foot\{margin:10px auto 0\}/);
});
