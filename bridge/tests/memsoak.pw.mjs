// Long-session memory check (feature: perf15). Real Chrome, 390x844. Plays practice boards (South passes and plays its
// first legal card; robots at fast speed, one-tap cards), then opens and leaves every
// practice screen several times. After each phase it forces a garbage collection and prints the JS heap, DOM nodes,
// event listeners (Memory.getDOMCounters) and open workers, so growth that never comes back shows up.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/memsoak.pw.mjs [--boards=30] [--rounds=3]
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
await ctx.addInitScript(() => { try { const p = JSON.parse(localStorage.getItem('bridge-prefs') || '{}'); p.speed = 'fast'; p.confirm = false; localStorage.setItem('bridge-prefs', JSON.stringify(p)); } catch (e) { } });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
await page.goto(BASE, { waitUntil: 'load' });
await sleep(1500);
async function snap(label) {
  for (let i = 0; i < 3; i++) { await cdp.send('HeapProfiler.collectGarbage'); await sleep(300); }
  const pm = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  const dc = await cdp.send('Memory.getDOMCounters');
  const workers = browser.contexts()[0].pages()[0].workers().length;
  const st = await page.evaluate(() => ({ hist: typeof T !== 'undefined' && T && T.history ? T.history.length : null, chat: typeof T !== 'undefined' && T && T.chat ? T.chat.length : null, board: typeof T !== 'undefined' && T ? T.board : null, detachedHint: document.querySelectorAll('*').length }));
  const row = { label, heapMB: +(pm.JSHeapUsedSize / 1048576).toFixed(2), nodes: dc.nodes, liveNodes: st.detachedHint, listeners: dc.jsEventListeners, docs: dc.documents, workers, ...st };
  console.log(JSON.stringify(row)); return row;
}
const rows = [await snap('start')];
// ---- practice boards
await page.tap('#practiceBtn');
const want = +(A.boards || 30), t0 = Date.now();
// count finished boards (T.history grows by one per board; T.board can be null before the table exists and stays put while a claim waits)
const done = () => page.evaluate(() => typeof T !== 'undefined' && T && T.history ? T.history.length : 0);
await page.waitForFunction(() => typeof T !== 'undefined' && T && T.history, null, { timeout: 15000 }).catch(() => { });
let base = await done(), played = 0;
while (played < want && Date.now() - t0 < +(A.maxsecs || 1200) * 1000) {
  await page.evaluate(() => {
    const q = s => document.querySelector(s);
    const c = q('[data-confirmcall]'); if (c && !c.disabled) return c.click();
    const p = q('#bidArea:not(.hidden) [data-call="P"]:not([disabled])'); if (p) return p.click();
    const cl = q('[data-claim="yes"]'); if (cl) return cl.click(); // a robot's claim waits for South to accept
    const card = q('.card[data-play].legal, .rk.play[data-play]'); if (card) return card.click();
    const n = q('[data-next]'); if (n) return n.click();
    const m = q('#modalRoot .modal'); if (m) { const x = m.querySelector('[data-close], .mclose, button'); if (x) x.click(); }
  }).catch(() => { });
  await sleep(150);
  const d = await done().catch(() => base + played);
  while (base + played < d && played < want) { played++; if (played % 10 === 0) rows.push(await snap(`after ${played} boards`)); }
}
console.log(`played ${played} boards in ${Math.round((Date.now() - t0) / 1000)} s`);
// ---- each practice screen, several times, from the home page
await page.evaluate(() => { if (typeof goHome === 'function') goHome(); else { const b = document.getElementById('leaveBtn'); if (b) b.click(); } });
await sleep(1000);
const MODES = [['bidPracticeBtn', 'bidpractice'], ['flashBtn', 'flashcards'], ['explorerBtn', 'explorer'], ['drillsBtn', 'drills'], ['scoringBtn', 'scoring'], ['leadTrainerBtn', 'leadtrainer'], ['countingBtn', 'counting'], ['defenceBtn', 'defence'], ['declarerBtn', 'declarer']];
for (let r = 0; r < +(A.rounds || 3); r++) {
  for (const [btn, id] of MODES) {
    await page.evaluate(b => { const e = document.getElementById(b); if (e && !document.getElementById('home').classList.contains('hidden')) e.click(); }, btn).catch(() => { });
    await sleep(2500);
    await page.keyboard.press('Escape'); await sleep(400);
    if (await page.evaluate(() => document.getElementById('home').classList.contains('hidden'))) { await page.keyboard.press('Escape'); await sleep(400); }
  }
  rows.push(await snap(`modes round ${r + 1}`));
}
console.log('errors: ' + JSON.stringify(errs.slice(0, 5)));
await browser.close(); server.close();
