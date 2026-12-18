// Defence practice (js/defence.js) in real Chrome, portrait and landscape phones and desktop, light and dark.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/defence.pw.mjs [--shots=<dir>] [--headed]
// Opens the screen from the home page (problems found in the worker), checks the position (your hand and dummy face
// up, partner and declarer hidden, only legal cards playable), answers right by tap and wrong by keyboard, the
// explanation (tricks per card, the sampled check, the two lines of play, the deal), score and focus, the next problem
// coming from the worker's spare, Count the hand, the menu of moments (ruffs and discards only), the More menu at a practice table (Leave goes back to the table), Escape to home
// (worker closed), no sideways scrolling, dark mode readable, no main-thread long task over 50 ms, no page errors;
// and without the solver (wasm blocked) a message instead of an endless wait.
import { serve, chromium, args, sleep, ROOT } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const { server, base: BASE } = await serve({
  route(p, req, res) {
    // Test the source in both the page and the worker without rebuilding the shared assets.
    if (p !== '/js/min/defence.js') return false;
    res.writeHead(200, { 'content-type': 'text/javascript' });
    fs.createReadStream(path.join(ROOT, 'js/defence.js')).pipe(res);
    return true;
  },
});
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const [width, height] of [[320, 568], [568, 320], [390, 844], [1280, 800]]) {
  const phone = width < 900, W = width;
  console.log(`-- ${width} × ${height}`);
  const ctx = await browser.newContext({ viewport: { width, height }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => localStorage.removeItem('bridge-df'));
  await sleep(1500); // page start-up (solver compile...) is not this screen's
  await page.evaluate(() => { window.__long = []; window.__loaf = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false }); try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__loaf.push([Math.round(e.duration), Math.round((e.renderStart || e.startTime + e.duration) - e.startTime), Math.round(e.scripts.reduce((n, s) => n + s.duration, 0))]); }).observe({ type: 'long-animation-frame', buffered: false }); } catch (e) { window.__loaf = null; } });

  check(await page.evaluate(() => { const b = document.getElementById('defenceBtn'); return !!b && b.previousElementSibling && ['countingBtn', 'scoringBtn'].includes(b.previousElementSibling.id) && document.querySelectorAll('#defenceBtn, #scoringBtn').length <= 2 && (!b.nextElementSibling || b.nextElementSibling.id === 'declarerBtn'); }), 'home button after Counting practice / Scoring (Declarer practice may follow)');
  await tap('#defenceBtn');
  check(await page.evaluate(() => DF.phase === 'finding' && /Finding a problem/.test(document.getElementById('dfInfo').textContent)), 'finding message while the worker works');
  const t0 = Date.now();
  await page.waitForFunction(() => DF.phase === 'ask', null, { timeout: 30000 });
  console.log(`     first problem in ${Date.now() - t0} ms`);
  check(await page.evaluate(() => !!DF.w), 'found in the worker');
  check(await page.evaluate(() => !document.getElementById('defence').classList.contains('hidden') && document.getElementById('home').classList.contains('hidden')), 'screen shown, home hidden');
  const P = await page.evaluate(() => ({ seat: DF.p.seat, legal: DF.p.legal, best: DF.p.best, dd: DF.p.dd, kind: DF.p.kind.id, decl: DF.p.contract.declarer }));
  console.log(`     ${P.kind}: ${P.seat}, best ${P.best.join(' ')}, legal ${P.legal.join(' ')}`);
  check(P.decl === 'S' && (P.seat === 'E' || P.seat === 'W'), 'South declares, you defend as East or West');
  check(P.legal.some(c => P.dd[c] < P.dd[P.best[0]]), 'some card costs a trick');
  const playable = await page.evaluate(() => [...document.querySelectorAll('#dfTable .rk.play')].map(b => b.dataset.play).sort());
  check(JSON.stringify(playable) === JSON.stringify(P.legal.slice().sort()), 'exactly the legal cards are playable');
  check(await page.evaluate(() => document.querySelectorAll('#dfTable .tr-hid').length === 2 && document.querySelectorAll('#dfTable .rows').length === 2), 'your hand and dummy face up, partner and declarer hidden');
  // focus comes once the problem is painted (perf14: not inside the worker message's task)
  check(await page.waitForFunction(() => document.activeElement && document.activeElement.matches('#dfTable .rk.play'), null, { timeout: 2000 }).then(() => true, () => false), 'focus on a playable card');
  // the worker explained the calls (perf14): the same as callDescriptions works out on the page
  check(await page.evaluate(() => { const a = DF.p.auction, v = DF.p.vul, key = ltDescKey(a, v), w = callDescCache.get(key); if (!w) return false; callDescCache.delete(key); const mine = callDescriptions(a, v); callDescCache.set(key, w); return JSON.stringify(w) === JSON.stringify(mine); }), 'calls explained by the worker = callDescriptions');
  check(await page.evaluate(() => document.getElementById('dfAuction').textContent.length > 0), 'auction shown');
  check((await overflow()) <= 0, 'no sideways scrolling (problem)');
  await page.evaluate(() => { document.querySelector('#dfInfo .tr-count').open = true; });
  check(await page.evaluate(() => /You hold \d+ HCP and dummy \d+/.test(document.querySelector('#dfInfo .tr-count').textContent)), 'Count the hand: HCP seen');
  check((await overflow()) <= 0, 'no sideways scrolling (count open)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-defence-ask.png`), fullPage: true });
  // right answer by tap
  await tap(`#dfTable [data-play="${P.best[0]}"]`);
  check(await page.evaluate(() => DF.phase === 'done' && /^Right\./.test(document.querySelector('#dfResult .tr-ok').textContent)), 'right card: Right');
  check(await page.evaluate(() => /Not a guess: on \d+ layouts/.test(document.getElementById('dfResult').textContent)), 'the sampled check is explained');
  check(await page.evaluate(() => document.querySelectorAll('#dfResult .tr-line').length === 2 && document.querySelectorAll('#dfResult .tr-line li').length >= 2), 'two lines of play');
  check(await page.evaluate(() => document.querySelectorAll('#dfTable .tr-hid').length === 0), 'all hands shown after the answer');
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('bridge-df')));
  check(st && st.n === 1 && st.good === 1 && st.streak === 1, 'score kept: ' + JSON.stringify(st));
  check(/Right 1 of 1/.test(await page.textContent('#dfScore')), 'score line');
  check(await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-dfnext]')), 'focus on Next problem');
  const inView = sel => page.evaluate(s => { const r = document.querySelector(s)?.getBoundingClientRect(); return !!r && r.top >= -1 && r.bottom <= window.innerHeight + 1; }, sel);
  await sleep(50); check(await inView('[data-dfnext]'), 'Next problem scrolled into view');
  // the daily-goal toast (3.5 s) over Next problem: taps go through to the button (polish29: it covered it at 390x844)
  const under = await page.evaluate(() => { toast('Daily goal reached: 10 today. See Your progress for your streak.', 3500); const b = document.querySelector('[data-dfnext]').getBoundingClientRect(), t = document.querySelector('.toast').getBoundingClientRect();
    const x = Math.max(b.left, t.left) + 4, y = Math.max(b.top, t.top) + 4, over = x < Math.min(b.right, t.right) && y < Math.min(b.bottom, t.bottom), e = document.elementFromPoint(over ? x : (b.left + b.right) / 2, over ? y : (b.top + b.bottom) / 2);
    document.querySelectorAll('.toast').forEach(d => d.remove()); return { over, hit: !!(e && e.closest('[data-dfnext]')) }; });
  check(under.hit, `a toast over Next problem lets taps through (${under.over ? 'overlapping' : 'not overlapping at this size'})`);
  await page.evaluate(() => document.querySelectorAll('#defence details').forEach(d => { d.open = true; }));
  check((await overflow()) <= 0, 'no sideways scrolling (answer)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-defence-right.png`), fullPage: true });
  // the next problem: from the worker's spare (wait for it), then a wrong card by keyboard
  await page.waitForFunction(() => !!DF.ahead, null, { timeout: 30000 });
  await page.keyboard.press('n');
  check(await page.evaluate(() => DF.phase === 'ask'), 'N: next problem at once (the spare)');
  check(await page.evaluate(() => document.activeElement.matches('#dfTable .rk.play')), 'next problem focuses a playable card');
  check(await inView('#dfTable .rk.play:focus'), 'next problem scrolls the focused card into view');
  const Q = await page.evaluate(() => ({ legal: DF.p.legal, dd: DF.p.dd, best: DF.p.best }));
  const wrong = Q.legal.find(c => Q.dd[c] < Q.dd[Q.best[0]]);
  await page.focus(`#dfTable [data-play="${wrong}"]`); await page.keyboard.press('Enter');
  check(await page.evaluate(() => DF.phase === 'done' && /costs \d+ tricks?\./.test(document.querySelector('#dfResult .tr-bad').textContent)), 'wrong card (Enter): costs n tricks');
  check(await page.evaluate(() => { const s = JSON.parse(localStorage.getItem('bridge-df')); return s.n === 2 && s.good === 1 && s.streak === 0; }), 'wrong answer scored, streak reset');
  check(await page.evaluate(() => document.activeElement.matches('[data-dfnext]:focus-visible')), 'keyboard reveal visibly focuses Next problem');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-defence-wrong.png`), fullPage: true });
  // Hold the new worker's real reply so the keyboard can move focus during the search.
  const oldGen = await page.evaluate(() => DF.gen);
  await page.locator('#dfGroup').evaluate(group => group.addEventListener('change', () => {
    const worker = DF.w, receive = worker.onmessage;
    worker.onmessage = event => {
      if (!event.isTrusted) return receive.call(worker, event);
      worker.onmessage = receive;
      window.releaseDefenceReply = () => receive.call(worker, event);
    };
  }, { once: true }));
  await page.selectOption('#dfGroup', 'void');
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => DF.phase === 'finding'), 'Enter on Next problem waits when there is no spare');
  await page.locator('#dfGroup').focus();
  await page.keyboard.press('Tab');
  check(await page.evaluate(() => document.activeElement.id === 'dfLeave'), 'Tab moves to Leave while the worker searches');
  check(await page.evaluate(gen => {
    DF.w.dispatchEvent(new MessageEvent('message', { data: { gen, error: 'stale generation' } }));
    return DF.phase === 'finding' && DF.want === DF.gen && !DF.err && document.activeElement.id === 'dfLeave';
  }, oldGen), 'stale reply leaves the search running and focus on Leave');
  await page.waitForFunction(() => !!window.releaseDefenceReply, null, { timeout: 30000 });
  await page.evaluate(async () => {
    window.releaseDefenceReply();
    await new Promise(resolve => requestAnimationFrame(() => setTimeout(resolve, 0)));
  });
  check(await page.evaluate(() => DF.phase === 'ask' && ['ruff', 'noruff', 'discard'].includes(DF.p.kind.id) && localStorage.getItem('bridge-df-group') === 'void'), 'menu: ruffs and discards only (' + await page.evaluate(() => DF.p && DF.p.kind.id) + ')');
  check(await page.evaluate(() => document.activeElement.matches('#dfLeave:focus-visible')), 'worker reply preserves visible keyboard focus on Leave');
  await page.selectOption('#dfGroup', 'all');
  await page.waitForFunction(() => DF.phase === 'ask', null, { timeout: 30000 });
  await tap(`#dfTable [data-play="${await page.evaluate(() => DF.p.legal[0])}"]`);
  const call = await page.$('#dfAuction [data-alert]');
  if (call) { await call.click(); check(await page.evaluate(() => !!document.getElementById('explainPop')), 'tap a call: its meaning'); await page.keyboard.press('Escape'); check(await page.evaluate(() => !document.getElementById('explainPop') && DF.on), 'Escape closes the meaning first'); }
  // perf14: on a loaded machine the browser's own style, layout and paint of a new screen can pass 50 ms by itself, so
  // the check is on the work before the frame's rendering (scripts and tasks: [frame ms, before rendering, scripts]),
  // from Long Animation Frames; without that API, on whole long tasks as before
  const longs = await page.evaluate(() => window.__long.slice()), loaf = await page.evaluate(() => window.__loaf && window.__loaf.filter(f => f[0] > 50));
  check(loaf ? !loaf.some(f => f[1] > 50) : !longs.some(x => x > 50), `no long task over 50 ms on the screen (tasks ${JSON.stringify(longs)}, frames ${JSON.stringify(loaf)})`);
  // dark mode (after the long-task check: switching the colour scheme restyles the whole page)
  await page.emulateMedia({ colorScheme: 'dark' });
  check(await page.evaluate(() => { const r = document.querySelector('#dfTable .rows'); const cs = getComputedStyle(r); return cs.backgroundColor === 'rgb(255, 255, 255)' && cs.color === 'rgb(17, 17, 17)'; }), 'dark mode: hands dark on white');
  check(await page.evaluate(() => { const p = document.querySelector('#dfResult p'), c = getComputedStyle(p).color; const m = c.match(/\d+/g).map(Number); return m[0] + m[1] + m[2] > 380; }), 'dark mode: explanation text light');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-defence-dark.png`), fullPage: true });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.getElementById('home').classList.contains('hidden') && document.getElementById('defence').classList.contains('hidden') && !DF.w && !DF.on), 'Escape: home, worker closed');
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'defenceBtn'), 'focus back on Defence practice');
  // from a practice table's More menu; Leave goes back to the table
  await tap('#practiceBtn');
  await page.waitForFunction(() => typeof T !== 'undefined' && T && !document.getElementById('tableView').classList.contains('hidden'), null, { timeout: 10000 });
  if (phone) await page.evaluate(() => document.querySelector('#moreBox [data-defence]').click());
  else { check((await overflow()) <= 0, 'table top bar still fits with the new button'); if (shots) await page.screenshot({ path: path.join(shots, `${W}-defence-tablebar.png`) }); await tap('#moreBtn'); await tap('#moreBox [data-defence]'); } // desktop: the tools open from More (ux4)
  await page.waitForFunction(() => DF.phase === 'ask', null, { timeout: 30000 });
  check(await page.evaluate(() => document.getElementById('tableView').classList.contains('hidden')), 'More > Defence practice opens over the table');
  await tap('#dfLeave');
  check(await page.evaluate(() => !document.getElementById('tableView').classList.contains('hidden') && document.getElementById('defence').classList.contains('hidden') && !DF.w), 'Leave: back to the table, worker closed');
  check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
// Fast open/Escape and rapid menu changes: replies from closed workers and old generations cannot change state or focus.
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => { window.__old = []; });
  const rememberWorker = () => page.evaluate(() => { if (DF.w) window.__old.push({ worker: DF.w, gen: DF.gen }); });
  for (let i = 0; i < 4; i++) {
    await page.click('#defenceBtn');
    await rememberWorker();
    await page.keyboard.press('Escape');
  }
  await page.click('#defenceBtn');
  for (const g of ['lead', 'void', 'follow', 'all', 'lead', 'all']) { await rememberWorker(); await page.selectOption('#dfGroup', g); }
  // a late error event from each old worker (as a terminated or replaced worker can send) is ignored
  const n = await page.evaluate(() => { let k = 0; for (const { worker } of window.__old) if (worker !== DF.w) { worker.dispatchEvent(new ErrorEvent('error', { message: 'late' })); k++; } return k; });
  await page.waitForFunction(() => DF.phase === 'ask', null, { timeout: 30000 }).catch(() => { });
  check(n >= 4 && await page.evaluate(() => DF.phase === 'ask' && !DF.noW && !DF.err && DF.fails === 0), `fast open/Escape and menu changes: still works (${n} old workers sent errors)`);
  await page.waitForFunction(() => document.activeElement.matches('#dfTable .rk.play'), null, { timeout: 2000 });
  check(await page.evaluate(() => {
    const focused = document.activeElement, problem = DF.p, current = DF.w, ahead = DF.ahead, wanted = DF.want;
    for (const { worker, gen } of window.__old) {
      if (worker === current) continue;
      worker.dispatchEvent(new MessageEvent('message', { data: { gen, error: 'stale worker reply' } }));
      current.dispatchEvent(new MessageEvent('message', { data: { gen, error: 'stale generation' } }));
    }
    return document.activeElement === focused && DF.p === problem && DF.w === current && DF.ahead === ahead && DF.want === wanted && !DF.err;
  }), 'stale messages preserve the current problem, pending request and card focus');
  check(!errs.length, 'fast open/Escape: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
// no solver (the wasm can't be fetched): a message, not an endless "Finding"
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  await ctx.route(/compiled\.wasm/, r => r.abort());
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.click('#defenceBtn');
  await page.waitForFunction(() => /failed|stopped|doesn't allow/.test(document.getElementById('dfInfo').textContent), null, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(() => /failed|stopped|doesn't allow/.test(document.getElementById('dfInfo').textContent)), 'no solver: says so (' + await page.textContent('#dfInfo') + ')');
  check(await page.evaluate(() => !!document.querySelector('#dfInfo [data-dfretry]')), 'no solver: Try again button');
  check(!errs.length, 'no solver: no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exitCode = fails ? 1 : 0;
