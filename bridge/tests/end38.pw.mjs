// Round 38 (end38): the tap that ends a board draws the result first; the history record (Stats.note) and the board's
// analysis wait until that frame is painted (render.js afterPaint). Checks: the result is drawn in the same task, the
// record is kept after the frame, a page closed at once (pagehide) or hidden still keeps it, and a reload finds it saved.
//   NODE_PATH=<dir with playwright-core> node tests/end38.pw.mjs
import { chromium, serve, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const errs = [];
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const page = await ctx.newPage();
page.on('pageerror', e => errs.push(String(e)));
await page.goto(srv.base); await sleep(1000);
// end the current practice board at once: 1NT by South, 8 tricks
const end = how => page.evaluate(async how => {
  await act(s => { s.contract = { level: 1, strain: 'N', declarer: 'S', doubled: 0 }; s.phase = 'play'; finishBoard(s, 8); });
  const id = `p:${T.id}:${T.board}:${T.history[T.history.length - 1].hands.N.join('')}`;
  const r = { drawn: !!document.querySelector('#tableView [data-next]'), keptAtOnce: Stats.keys.has(id), id };
  if (how === 'pagehide') window.dispatchEvent(new PageTransitionEvent('pagehide'));
  if (how === 'hidden') { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); delete document.hidden; }
  r.keptSync = Stats.keys.has(id);
  await new Promise(res => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(res, 50))));
  r.keptLater = Stats.keys.has(id);
  await Stats.open(); await new Promise(res => setTimeout(res, 100));
  r.listed = Stats.list.some(x => x.id === id);
  return r;
}, how);
const next = () => page.evaluate(() => doAct('next'));
await page.evaluate(() => startPractice(true)); await sleep(800);
let r = await end('');
check(r.drawn, 'the result panel (Next board) is drawn in the tap that ends the board');
check(!r.keptAtOnce && r.keptLater && r.listed, `the history record waits for the painted frame, then is kept (at once ${r.keptAtOnce}, later ${r.keptLater})`);
const ids = [r.id];
await next(); await sleep(500);
r = await end('pagehide');
check(r.keptSync && r.listed, 'a page closed right after the board ends still keeps its record (pagehide)');
ids.push(r.id);
await next(); await sleep(500);
r = await end('hidden');
check(r.keptSync && r.listed, 'a page hidden right after the board ends still keeps its record (visibilitychange)');
ids.push(r.id);
await sleep(300);
await page.reload(); await sleep(1200);
const saved = await page.evaluate(async ids => { await Stats.open(); return ids.map(id => Stats.list.some(x => x.id === id)); }, ids);
check(saved.every(Boolean), `after a reload all 3 records are in the saved history (${saved})`);
check(!errs.length, 'no page errors ' + errs.join(' | '));
await browser.close(); srv.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exit(fails ? 1 : 0);
