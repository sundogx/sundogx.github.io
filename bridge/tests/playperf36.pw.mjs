// rend36: plays practice boards as a person on a 390x844 phone at --rate x CPU (default 4), seeded Math.random. Prints, per
// board, calls and ms per card of render() and its parts, and long tasks; --out=<file> also saves a Chrome trace of board 1
// (with stacks: forced layouts show the JS that caused them). end: the render that first shows the result (js ms, and ms to the frame after it).
//   NODE_PATH=<dir with playwright-core> node tests/playperf36.pw.mjs [--rate=6] [--boards=2] [--out=trace.json]
import fs from 'node:fs';
import { chromium, args, serve, sleep } from './lib/pw.mjs';
const A = args(); const RATE = Number(A.rate || 4), BOARDS = Number(A.boards || 2), OUT = A.out;
const { close, base } = await serve(A.root ? { root: A.root } : {});
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
await ctx.addInitScript(() => {
  let s = 12345; Math.random = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  window.__P = { long: [], calls: {}, ms: {} };
  new PerformanceObserver(l => { for (const e of l.getEntries()) __P.long.push(e.duration); }).observe({ type: 'longtask', buffered: true });
  window.__wrap = () => {
    for (const n of ['render', 'renderFelt', 'renderHand', 'renderTop', 'renderBidBox', 'renderPlayInfo', 'fitTrick', 'renderSide', 'renderOnline', 'showWatchers', 'tick', 'srAnnounce', 'claimFeedback', 'chatUnread', 'refreshSeats', 'updateTitle', 'preparePracticeComparison', 'scheduleRobot', 'autoNext', 'savePractice', 'autoTab', 'requestDD', 'seatBlock', 'colsHTML', 'rowsHTML', 'patchHTML', 'undoBanner', 'awayBanner', 'boardBoxHTML', 'patchBacks', 'setHTML', 'robotDDCard', 'handSuits', 'myLegal', 'finishBoard', 'simulateBoard']) {
      const f = window[n]; if (typeof f !== 'function' || f.__w) continue;
      const g = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { __P.calls[n] = (__P.calls[n] || 0) + 1; __P.ms[n] = (__P.ms[n] || 0) + performance.now() - t; } };
      g.__w = 1; window[n] = g;
    }
    // end38: the render that first shows a board's result: its own time (js) and the time to the frame after it (frame)
    if (!window.render.__e) { const f = window.render; window.render = function (...a) {
      const k = T && T.phase === 'done' && T.id + ':' + T.board, first = k && __P.endKey !== k, t = performance.now();
      try { return f.apply(this, a); } finally { if (first) { __P.endKey = k; const js = performance.now() - t; requestAnimationFrame(() => { const c = new MessageChannel(); c.port1.onmessage = () => { __P.end = { js: +js.toFixed(1), frame: +(performance.now() - t).toFixed(1) }; }; c.port2.postMessage(0); }); } }
    }; window.render.__e = 1; window.render.__w = 1; }
    for (const n of ['midHTML', 'html', 'announce']) { const o = typeof ClaimRest !== 'undefined' && ClaimRest; if (!o || o[n].__w) continue; const f = o[n], k = 'CR.' + n; o[n] = function (...a) { const t = performance.now(); try { return f.apply(this, a); } finally { __P.calls[k] = (__P.calls[k] || 0) + 1; __P.ms[k] = (__P.ms[k] || 0) + performance.now() - t; } }; o[n].__w = 1;
    }
  };
});
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
const tapEl = async el => { try { await el.tap({ timeout: 3000 }); return true; } catch { return false; } };
const tap = async sel => { const el = await page.$(sel); return el ? tapEl(el) : false; };
const st = () => page.evaluate(() => typeof T !== 'undefined' && T && { phase: T.phase, ctrl: T.phase === 'play' && turnSeat(T) ? controllerOf(T, turnSeat(T)) : turnSeat(T), me: mySeat(T), claimMe: !!(T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]), modal: !!document.querySelector('#modalRoot .modal') });
await page.goto(base); await sleep(1500);
await page.evaluate(() => __wrap());
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
await tap('#practiceBtn'); await sleep(1500);
await page.evaluate(() => __wrap());
const chunks = []; cdp.on('Tracing.dataCollected', d => chunks.push(...d.value));
let traced = false, tracing = false, boards = 0; const t0 = Date.now();
const reset = () => page.evaluate(() => { __P.long = []; __P.calls = {}; __P.ms = {}; __P.end = null; });
while (boards < BOARDS && Date.now() - t0 < 900000) {
  const s = await st(); if (!s) { await sleep(300); continue; }
  // the trace starts during the auction: starting V8's profiler blocks the page's thread for 100-200 ms at 4x, which
  // used to land on the robot's opening lead and read as a long task there
  if (s.phase === 'auction' && !boards && OUT && !tracing) { tracing = true; await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack,disabled-by-default-v8.cpu_profiler', transferMode: 'ReportEvents' }); }
  if (s.phase === 'play' && !traced) { await reset(); traced = true; }
  if (s.phase === 'done') {
    if (traced) {
      await sleep(2500);
      const p = await page.evaluate(() => ({ ...__P, played: T.play.tricks.length * 4 })); const played = p.played || 52;
      boards++;
      const per = o => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / played).toFixed(2)]));
      console.log(JSON.stringify({ board: boards, played, callsPerCard: per(p.calls), msPerCard: per(p.ms), end: p.end, long: p.long.length, longMs: Math.round(p.long.reduce((a, b) => a + b, 0)), longMax: Math.round(Math.max(0, ...p.long)) }));
      if (boards === 1 && OUT) { const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done; fs.writeFileSync(OUT, JSON.stringify({ traceEvents: chunks })); }
      traced = false;
    }
    for (let i = 0; i < 3 && await page.$('#modalRoot .modal'); i++) { await page.keyboard.press('Escape'); await sleep(250); }
    await tap('#tableView [data-next]'); await sleep(1500); continue;
  }
  if (s.modal) { const b = await page.$('#modalRoot .modal button.primary'); if (b) await tapEl(b); else await page.keyboard.press('Escape'); await sleep(300); continue; }
  if (s.claimMe) { if (!(await tap('#felt [data-claim="yes"]'))) await page.evaluate(() => doAct('respond', true)); await sleep(300); continue; }
  if (s.ctrl !== s.me) { await sleep(150); continue; }
  if (s.phase === 'auction') {
    const call = await page.evaluate(() => { const m = mySeat(T), r = botCall(T.hands[m], m, T.dealer, T.auction, T.vul); return typeof r === 'string' ? r : r && r.call || 'P'; });
    if (/^\d/.test(call)) { await tap(`#bbLevels [data-level="${call[0]}"]`); await tap(`#bbStrains [data-strain="${call.slice(1)}"]`); } else await tap(`#bidArea [data-call="${call}"]`);
    await sleep(120); await tap('[data-confirmcall]'); await sleep(300); continue;
  }
  const els = await page.$$('#tableView [data-play]'); if (!els.length) { await sleep(150); continue; }
  const bb = await els[0].boundingBox(); if (!bb) { await sleep(150); continue; }
  await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(200);
  if (await page.evaluate(() => !!selCard)) { await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(150); }
}
console.log('errors', errs);
await browser.close(); close();
