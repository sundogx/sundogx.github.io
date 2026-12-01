// Own calls with a robot partner: each of South's calls shows (title / tap) what the robots' 2/1 system reads it as.
//   node tests/ownexpl.pw.mjs
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const phone = false;
const want = n => !A.only || A.only.split(',').includes(String(n));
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
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(BASE); await sleep(600);
await page.click('#practiceBtn'); 
let mine = 0;
for (let k = 0; k < 120 && mine < 3; k++) {
  await sleep(250);
  const s = await page.evaluate(() => T && { phase: T.phase, turn: turnSeat(T), n: T.auction.length });
  if (!s || s.phase !== 'auction') { if (s && s.phase !== 'auction' && mine) break; continue; }
  if (s.turn !== 'S') continue;
  if (mine === 0) {
    await page.click('#bbLevels [data-level]:not([disabled])'); await sleep(150);
    await page.click('#bidArea [data-strain]:not([disabled])'); await sleep(150);
  } else { await page.click('#bidArea [data-call="P"]').catch(() => { }); await sleep(150); }
  await page.click('[data-confirmcall]', { timeout: 800 }).catch(() => { });
  mine++;
}
await sleep(400);
const cells = await page.evaluate(() => { const out = []; T.auction.forEach((a, i) => { if (a.by !== 'S') return; const c = document.querySelector(`#pane-auction .agrid [data-ai="${i}"]`) || document.querySelector(`.agrid [data-ai="${i}"]`); out.push({ call: a.call, t: c ? c.getAttribute('title') : null }); }); return out; });
console.log(JSON.stringify(cells));
const bid = cells.find(c => /^[1-7]/.test(c.call));
check(bid && bid.t && bid.t.startsWith('Your robot partner reads this as:'), `South's bid ${bid && bid.call} is explained: ${bid && bid.t}`);
const opp = await page.evaluate(() => [...document.querySelectorAll('.agrid [title]')].map(e => e.getAttribute('title')).filter(t => /Your robot partner/.test(t)).length);
check(opp === cells.filter(c => c.t).length, 'only South\'s calls carry the partner reading');
check(!errs.length, 'no page errors ' + errs.join(' / '));
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
