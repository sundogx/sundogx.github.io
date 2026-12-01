// Lobby polling (round 20): the home page asks for the table list every 30 s while the tab is visible, not while it is
// hidden, and at once when the tab or window comes back (at most once in 5 s). Real Chrome with a fake clock.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/lobbypoll.pw.mjs
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
let asks = 0;
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/api/tables') { asks++; res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"tables":[]}'); }
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.clock.install();
  // document.hidden is set by hand (headless Chrome is always visible)
  await page.addInitScript(() => { window.__hidden = false; Object.defineProperty(Document.prototype, 'hidden', { get: () => window.__hidden, configurable: true }); });
  await page.goto(`http://localhost:${server.address().port}/`);
  await page.waitForFunction(() => document.querySelector('#tableList .empty'));
  await sleep(300);
  const settle = async () => { await sleep(400); return asks; };
  let a0 = await settle();
  check(a0 >= 1, `the list is asked for when the page opens (${a0})`);
  await page.clock.runFor(95e3); let a1 = await settle();
  check(a1 - a0 === 3, `visible for 95 s: 3 more asks (every 30 s; was 9 at every 10 s): ${a1 - a0}`);
  await page.evaluate(() => { window.__hidden = true; document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(120e3); let a2 = await settle();
  check(a2 === a1, `hidden for 2 minutes: no asks (${a2 - a1})`);
  await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
  let a3 = await settle();
  check(a3 - a2 === 1, `back to the tab: asked at once (${a3 - a2})`);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  let a4 = await settle();
  check(a4 === a3, `window focus right after: not asked again (${a4 - a3})`);
  await page.clock.runFor(6000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  let a5 = await settle();
  check(a5 - a4 === 1, `window focus 6 s later: asked (${a5 - a4})`);
} finally { await browser.close(); server.close(); }
console.log(fails ? `${fails} FAILED` : 'lobbypoll: all passed');
process.exitCode = fails ? 1 : 0;
