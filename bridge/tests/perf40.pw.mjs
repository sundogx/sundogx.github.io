// Round 40 perf40: a practice session on a 390x844 phone at --rate x CPU (default 4), seeded Math.random. Per board:
//   tap     your card taps, input to the next painted frame (Event Timing): median and max ms
//   robot   long tasks (> 50 ms) while a robot is to play: count, total, longest
//   end     the tap that ends the board, input to the next frame; and long tasks from then until the Review opens
//   review  the Review tap (hand record with the double dummy check), input to frame; long tasks until the check is done
//   loaf    the longest animation frames (> 50 ms) with the scripts that ran in them (--loaf)
//   NODE_PATH=<dir with playwright-core> node tests/perf40.pw.mjs [--rate=4] [--boards=3] [--loaf]
import { chromium, args, serve, sleep } from './lib/pw.mjs';
const A = args(); const RATE = Number(A.rate || 4), BOARDS = Number(A.boards || 3);
const { close, base } = await serve(A.root ? { root: A.root } : {});
const browser = await chromium.launch({ channel: 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3, serviceWorkers: 'block' });
await ctx.addInitScript(() => {
  let s = 12345; Math.random = () => ((s = (s * 1103515245 + 12345) >>> 0) / 4294967296);
  const P = window.__P = { long: [], ev: [], loaf: [], mark: [] };
  new PerformanceObserver(l => { for (const e of l.getEntries()) P.long.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (/pointerup|click|touchend|keydown/.test(e.name)) P.ev.push([e.startTime, e.duration, e.name, e.target && e.target.closest && (e.target.closest('[data-play],[data-next],[data-review],[data-confirmcall]') || {}).outerHTML?.slice(0, 40)]); }).observe({ type: 'event', durationThreshold: 16, buffered: true });
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) P.loaf.push([e.startTime, e.duration, e.blockingDuration, (e.scripts || []).map(s => [Math.round(s.duration), s.invoker, (s.sourceFunctionName || ''), (s.sourceURL || '').split('/').pop() + ':' + s.sourceCharPosition])]); }).observe({ type: 'long-animation-frame', buffered: true }); } catch { }
});
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
const tapEl = async el => { try { await el.tap({ timeout: 3000 }); return true; } catch { return false; } };
const tap = async sel => { const el = await page.$(sel); return el ? tapEl(el) : false; };
const now = () => page.evaluate(() => performance.now());
const mark = k => page.evaluate(k => __P.mark.push([k, performance.now()]), k);
const st = () => page.evaluate(() => typeof T !== 'undefined' && T && { phase: T.phase, ctrl: T.phase === 'play' && turnSeat(T) ? controllerOf(T, turnSeat(T)) : turnSeat(T), me: mySeat(T), claimMe: !!(T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]), modal: !!document.querySelector('#modalRoot .modal') });
await page.goto(base); await sleep(1500);
const cdp = await ctx.newCDPSession(page);
await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
await tap('#practiceBtn'); await sleep(1500);
// --prof[=ms]: a V8 CPU profile of the Review tap and the next ms (700): self time by function, top --top (25)
async function profile(label) {
  const { profile } = await cdp.send('Profiler.stop');
  const byId = new Map(profile.nodes.map(n => [n.id, n])), self = new Map(), dt = profile.timeDeltas; let tot = 0;
  profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame, k = `${f.functionName || '(anon)'} ${(f.url || '').split('/').pop()}:${f.lineNumber + 1}`; if (/^\((idle|program)\)/.test(k)) return; const d = (dt[i + 1] || 0) / 1000; self.set(k, (self.get(k) || 0) + d); tot += d; });
  console.log(`== ${label}: busy ${tot.toFixed(1)} ms`);
  [...self].sort((a, b) => b[1] - a[1]).slice(0, +(A.top || 25)).forEach(([k, v]) => console.log(v.toFixed(1).padStart(7), k));
}
// robot-turn windows: [start, end] in page time, closed when it is my turn again or the phase changes
let boards = 0, boardStart = 0, robotFrom = null, robotWin = [], myTaps = [], playStart = null; const t0 = Date.now(); const rows = [];
const inWin = (t, w) => w.some(([a, b]) => t >= a && t < b);
const sum = l => ({ n: l.length, ms: Math.round(l.reduce((a, [, d]) => a + d, 0)), max: Math.round(Math.max(0, ...l.map(([, d]) => d))) });
const med = v => { v = [...v].sort((a, b) => a - b); return v.length ? Math.round((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2) : null; };
while (boards < BOARDS && Date.now() - t0 < 900000) {
  const s = await st(); if (!s) { await sleep(300); continue; }
  const robotTurn = s.phase === 'play' && s.ctrl !== s.me && !s.claimMe;
  if (robotTurn && robotFrom == null) robotFrom = await now();
  if (!robotTurn && robotFrom != null) { robotWin.push([robotFrom, await now()]); robotFrom = null; }
  if (s.phase === 'play' && playStart == null) playStart = await now();
  if (s.phase === 'done') {
    if (playStart != null) {
      // the board-end tap was the last of my taps; wait for the frame and the after-paint work, then Review
      await sleep(3000);
      const tEnd = myTaps.length ? myTaps[myTaps.length - 1] : playStart;
      const tRev = await now();
      if (A.prof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 200 }); await cdp.send('Profiler.start'); }
      const chunks = []; if (A.trace) { cdp.on('Tracing.dataCollected', d => chunks.push(...d.value)); await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline', transferMode: 'ReportEvents' }); }
      await tap('#tableView [data-review]');
      if (A.trace) {
        await sleep(700); const done = new Promise(r => cdp.once('Tracing.tracingComplete', r)); await cdp.send('Tracing.end'); await done;
        // the renderer main thread: the click task's slices (X events) by name, with nesting folded (self time is not split out)
        const main = chunks.find(e => e.name === 'thread_name' && e.args.name === 'CrRendererMain'); const ev = chunks.filter(e => main && e.pid === main.pid && e.tid === main.tid && e.ph === 'X' && e.dur);
        const by = {}; for (const e of ev) { const k = e.name; (by[k] = by[k] || [0, 0])[0] += e.dur / 1000; by[k][1]++; }
        console.log('== trace review ' + (boards + 1) + ': ' + Object.entries(by).filter(([, v]) => v[0] > 1).sort((a, b) => b[1][0] - a[1][0]).map(([k, v]) => `${k} ${v[0].toFixed(1)}ms/${v[1]}`).join(', '));
        for (const e of ev.filter(e => /^(Layout|UpdateLayoutTree|RecalculateStyles)$/.test(e.name) && e.dur > 3000)) console.log('   ', e.name, (e.dur / 1000).toFixed(1), JSON.stringify(e.args).slice(0, 300));
      }
      if (A.prof) { await sleep(+A.prof > 1 ? +A.prof : 700); await profile('review ' + (boards + 1)); }
      // wait until the double dummy check of the play is done (the note "Checking each card" is gone)
      for (let i = 0; i < 300; i++) { await sleep(200); const busy = await page.evaluate(() => !!document.querySelector('#modalRoot .modal') && /Checking each card/.test(document.querySelector('#modalRoot').textContent)); if (!busy && i > 2) break; }
      await sleep(1000);
      const tDone = await now();
      const P = await page.evaluate(() => __P);
      const ev = P.ev.filter(e => e[0] >= playStart);
      const evAt = t => { const e = ev.filter(x => x[0] >= t - 5).sort((a, b) => a[0] - b[0])[0]; return e ? Math.round(e[1]) : null; };
      const tapsMs = myTaps.slice(0, -1).map(t => { const e = ev.filter(x => x[0] >= t - 40 && x[0] < t + 400); return e.length ? Math.max(...e.map(x => x[1])) : 0; });
      const L = P.long.filter(([t]) => t >= playStart);
      const row = {
        board: ++boards, played: await page.evaluate(() => T.history[T.history.length - 1].tricks?.length * 4 || 0),
        tap: { n: tapsMs.length, med: med(tapsMs), max: Math.round(Math.max(0, ...tapsMs)), over100: tapsMs.filter(x => x > 100).length },
        robot: sum(L.filter(([t]) => inWin(t, robotWin))),
        end: { frame: evAt(tEnd - 40), long: sum(L.filter(([t]) => t >= tEnd - 40 && t < tRev)) },
        review: { frame: evAt(tRev), long: sum(L.filter(([t]) => t >= tRev && t < tDone)) },
        otherLong: sum(L.filter(([t]) => !inWin(t, robotWin) && t < tEnd - 40)),
        auctionLong: sum(P.long.filter(([t]) => t >= boardStart && t < playStart)),
      };
      if (A.loaf) row.loaf = P.loaf.filter(f => f[0] >= boardStart && f[1] > 50).map(f => [Math.round(f[0]), Math.round(f[1]), Math.round(f[2]), f[3].filter(x => x[0] > 5)]);
      console.log(JSON.stringify(row)); rows.push(row);
      await page.evaluate(() => { __P.long = []; __P.ev = []; __P.loaf = []; });
      robotWin = []; myTaps = []; playStart = null; robotFrom = null;
    }
    for (let i = 0; i < 3 && await page.$('#modalRoot .modal'); i++) { await page.keyboard.press('Escape'); await sleep(250); }
    boardStart = await now(); await tap('#tableView [data-next]'); await sleep(1500); continue;
  }
  if (s.modal) { const b = await page.$('#modalRoot .modal button.primary'); if (b) await tapEl(b); else await page.keyboard.press('Escape'); await sleep(300); continue; }
  if (s.claimMe) { if (!(await tap('#felt [data-claim="yes"]'))) await page.evaluate(() => doAct('respond', true)); await sleep(300); continue; }
  if (s.ctrl !== s.me) { await sleep(100); continue; }
  if (s.phase === 'auction') {
    const call = await page.evaluate(() => { const m = mySeat(T), r = botCall(T.hands[m], m, T.dealer, T.auction, T.vul); return typeof r === 'string' ? r : r && r.call || 'P'; });
    if (/^\d/.test(call)) { await tap(`#bbLevels [data-level="${call[0]}"]`); await tap(`#bbStrains [data-strain="${call.slice(1)}"]`); } else await tap(`#bidArea [data-call="${call}"]`);
    await sleep(120); await tap('[data-confirmcall]'); await sleep(300); continue;
  }
  const els = await page.$$('#tableView [data-play]'); if (!els.length) { await sleep(150); continue; }
  const bb = await els[0].boundingBox(); if (!bb) { await sleep(150); continue; }
  await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(200);
  if (await page.evaluate(() => !!selCard)) { myTaps.push(await now()); await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(150); }
  else myTaps.push((await now()) - 200);
}
const agg = f => med(rows.map(f));
console.log('median ' + JSON.stringify({ tapMed: agg(r => r.tap.med), tapMax: agg(r => r.tap.max), robotLongMs: agg(r => r.robot.ms), robotLongMax: agg(r => r.robot.max), endFrame: agg(r => r.end.frame), endLongMax: agg(r => r.end.long.max), reviewFrame: agg(r => r.review.frame), reviewLongMs: agg(r => r.review.long.ms), reviewLongMax: agg(r => r.review.long.max) }));
console.log('errors', errs);
await browser.close(); close();
