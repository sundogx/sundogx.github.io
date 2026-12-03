// Lobby polling (round 20): the home page asks for the table list every 30 s while the tab is visible, not while it is
// hidden, and at once when the tab or window comes back (at most once in 5 s). Real Chrome with a fake clock.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/lobbypoll.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
let asks = 0;
const srv = await serve({ route(p, req, res) { if (p !== '/api/tables') return false; asks++; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"tables":[]}'); return true; } });
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const C = checks(), { check } = C;
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.clock.install();
  // document.hidden is set by hand (headless Chrome is always visible)
  await page.addInitScript(() => { window.__hidden = false; Object.defineProperty(Document.prototype, 'hidden', { get: () => window.__hidden, configurable: true }); });
  await page.goto(srv.base);
  await page.waitForFunction(() => document.querySelector('#tableList .empty'));
  await sleep(300);
  // (round 30: a fixed 400 ms wait missed asks still on their way on a loaded machine, "3 more asks: 2". Wait up to
  // 5 s for the asks expected, then 400 ms more for any extra one.)
  const settle = async (want = 0) => { for (let i = 0; i < 50 && asks < want; i++) await sleep(100); await sleep(400); return asks; };
  let a0 = await settle();
  check(a0 >= 1, `the list is asked for when the page opens (${a0})`);
  await page.clock.runFor(95e3); let a1 = await settle(a0 + 3);
  check(a1 - a0 === 3, `visible for 95 s: 3 more asks (every 30 s; was 9 at every 10 s): ${a1 - a0}`);
  await page.evaluate(() => { window.__hidden = true; document.dispatchEvent(new Event('visibilitychange')); });
  await page.clock.runFor(120e3); let a2 = await settle();
  check(a2 === a1, `hidden for 2 minutes: no asks (${a2 - a1})`);
  await page.evaluate(() => { window.__hidden = false; document.dispatchEvent(new Event('visibilitychange')); });
  let a3 = await settle(a2 + 1);
  check(a3 - a2 === 1, `back to the tab: asked at once (${a3 - a2})`);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  let a4 = await settle();
  check(a4 === a3, `window focus right after: not asked again (${a4 - a3})`);
  await page.clock.runFor(6000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  let a5 = await settle(a4 + 1);
  check(a5 - a4 === 1, `window focus 6 s later: asked (${a5 - a4})`);
} finally { await browser.close(); await srv.close(); }
C.done();
