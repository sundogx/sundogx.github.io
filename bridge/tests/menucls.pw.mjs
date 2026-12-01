// Layout shift after changing the practice menus (Defence "Which moments", Declarer "Which moments", Counting
// "Tricks before the questions") in real Chrome, phone (390x844) and desktop (1280x800): the new problem comes from
// the worker 0.5-1 s later and must not move the page (.bp-main) when it arrives. Sums layout-shift entries
// (like CLS) from the menu change until the new problem is shown + 0.5 s, and checks .bp-main does not move while
// the worker looks. Before the fix (phones: the auction above the table emptied, then came back) 0.22-0.32 per change;
// what is left (< 0.06) is a new auction with more or fewer rounds than the old one. --debug prints each shift's rects.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/menucls.pw.mjs [--headed]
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
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const SCREENS = [
  { id: 'defence', name: 'Defence', btn: '#defenceBtn', sel: '#dfGroup', vals: ['follow', 'lead'], ready: () => DF.phase === 'ask' && !!DF.p, busy: () => DF.phase === 'finding' },
  { id: 'declarer', name: 'Declarer', btn: '#declarerBtn', sel: '#dcGroup', vals: ['follow', 'lead'], ready: () => DC.phase === 'ask' && !!DC.p, busy: () => DC.phase === 'finding' },
  { id: 'counting', name: 'Counting', btn: '#countingBtn', sel: '#ctLen', vals: ['mid', 'short'], ready: () => CT.phase === 'watch' && !!CT.d, busy: () => CT.phase === 'dealing' },
];
for (const vp of ['phone', 'desktop']) {
  const phone = vp === 'phone';
  console.log(`-- ${phone ? '390x844' : '1280x800'}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.removeItem('bridge-df-group'); localStorage.removeItem('bridge-dc-group'); localStorage.removeItem('bridge-ct-len'); });
  await sleep(1500);
  await page.evaluate(d => { window.__dbg = d; window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__ls.push({ t: performance.now(), v: e.value, inp: e.hadRecentInput, src: (e.sources || []).map(s => ((s.node && (s.node.id || s.node.className)) || '?') + (window.__dbg ? '@' + Math.round(s.previousRect.y) + '>' + Math.round(s.currentRect.y) + 'h' + Math.round(s.previousRect.height) + '>' + Math.round(s.currentRect.height) : '')).join(',') }); }).observe({ type: 'layout-shift', buffered: false }); }, !!A.debug);
  for (const S of SCREENS) {
    await page.evaluate(b => document.querySelector(b).click(), S.btn);
    await page.waitForFunction(S.ready, null, { timeout: 30000 });
    await sleep(800);
    for (const v of S.vals) {
      const top = () => page.evaluate(id => Math.round(document.querySelector('#' + id + ' .bp-main').getBoundingClientRect().top), S.id);
      const t0 = await page.evaluate(() => performance.now()), y0 = await top();
      await page.selectOption(S.sel, v);
      const waited = await page.evaluate(S.busy), y1 = await top();
      check(!waited || y1 === y0, `${S.name} menu -> ${v}: the problem area stays put while the worker looks (top ${y0} -> ${y1})`);
      await page.waitForFunction(S.ready, null, { timeout: 30000 });
      await sleep(500);
      const r = await page.evaluate(t0 => { const e = window.__ls.filter(x => x.t >= t0); return { cls: e.filter(x => !x.inp).reduce((n, x) => n + x.v, 0), ms: e.length ? Math.round(e[e.length - 1].t - t0) : 0, src: [...new Set(e.map(x => x.src))].join(' ') }; }, t0);
      check(r.cls < 0.06, `${S.name} menu -> ${v}${waited ? ' (waited for the worker)' : ''}: layout shift ${r.cls.toFixed(3)}${r.cls ? ` at ${r.ms} ms, ${r.src}` : ''}`);
    }
    await page.keyboard.press('Escape'); await sleep(400);
    if (await page.evaluate(() => document.getElementById('home').classList.contains('hidden'))) await page.evaluate(() => typeof showHome === 'function' && showHome());
    await sleep(300);
  }
  check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
