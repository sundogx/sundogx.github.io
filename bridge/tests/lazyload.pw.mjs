// The practice screens index.html loads after the home page (feature: perf15): a tap on their button before the file
// has arrived still opens the screen once it has, exactly once. Each file is held back 2 s by the test server.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/lazyload.pw.mjs
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
const LATE = /\/js\/min\/(card|flashcards|counting|scoring|defence|declarer)\.js$/;
const server = http.createServer(async (req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  if (LATE.test(p)) await sleep(2000);
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome' });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
for (const [btn, id, fn, state] of [['countingBtn', 'counting', 'startCounting', 'CT'], ['scoringBtn', 'scoring', 'startScoring', 'SQ'], ['defenceBtn', 'defence', 'startDefence', 'DF'], ['declarerBtn', 'declarer', 'startDeclarer', 'DC'], ['flashBtn', 'flashcards', 'startFlashcards', 'FC']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(f => typeof window[f] !== 'function', fn), `${id}: not loaded yet at DOMContentLoaded`);
  await page.evaluate(b => document.getElementById(b).click(), btn);
  await page.waitForFunction(i => { const e = document.getElementById(i); return e && !e.classList.contains('hidden'); }, id, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(i => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && document.getElementById('home').classList.contains('hidden'); }, id), `${id}: an early tap opens it once loaded`);
  check(await page.evaluate(s => eval(`typeof ${s} !== 'undefined' && ${s}.on`), state), `${id}: running`);
  await page.waitForLoadState('load'); await sleep(300);
  check(!errs.length, `${id}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'lazyload.pw: all ok'); process.exitCode = fails ? 1 : 0;
