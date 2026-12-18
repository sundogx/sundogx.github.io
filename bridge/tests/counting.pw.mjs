// Counting practice (js/counting.js) in real Chrome, phone (390 px) and desktop (1280 px).
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/counting.pw.mjs [--shots=<dir>] [--headed]
// Opens the screen from the home page (dealt in the worker), steps through the tricks by click and by key, the
// "Earlier tricks" box, answers by tapping (right and wrong) and by typing digits, checks the explanations, score
// and focus, Next deal, the More menu at a practice table (Leave goes back to the table), Escape to home, no
// sideways scrolling, no main-thread long task over 50 ms while on the screen, and no page errors.
import { serve, chromium, args, sleep, ROOT } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const { server, base: BASE } = await serve({ route(p, req, res) {
  if (p !== '/js/min/counting.js') return false;
  // Exercise the current source through the normal lazy loader and worker URL, without rebuilding assets.
  res.writeHead(200, { 'content-type': 'text/javascript' });
  res.end(fs.readFileSync(path.join(ROOT, 'js/counting.js')));
  return true;
} });
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const vp of ['phone', 'desktop']) {
  const phone = vp === 'phone', W = phone ? 390 : 1280;
  console.log(`-- ${W} px`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const phase = () => page.evaluate(() => CT.phase);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.removeItem('bridge-ct'); localStorage.removeItem('bridge-ct-open'); });
  await sleep(1500); // page start-up (solver compile...) is not this screen's
  await page.evaluate(() => { window.__long = []; window.__loaf = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__long.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: false }); try { new PerformanceObserver(l => { for (const e of l.getEntries()) window.__loaf.push([Math.round(e.duration), Math.round((e.renderStart || e.startTime + e.duration) - e.startTime), Math.round(e.scripts.reduce((n, s) => n + s.duration, 0))]); }).observe({ type: 'long-animation-frame', buffered: false }); } catch (e) { window.__loaf = null; } });

  await tap('#countingBtn');
  await page.waitForFunction(() => CT.phase === 'watch', null, { timeout: 15000 });
  check(await page.evaluate(() => !!CT.w), 'dealt in the worker');
  check(await page.evaluate(() => !document.getElementById('counting').classList.contains('hidden') && document.getElementById('home').classList.contains('hidden')), 'screen shown, home hidden');
  const n = await page.evaluate(() => CT.d.tricks.length);
  check(n >= 5 && n <= 8, `5-8 tricks by default (${n})`);
  // focus comes once the problem is painted (perf14: not inside the worker message's task)
  check(await page.waitForFunction(() => document.activeElement && document.activeElement.matches('[data-ctstep]'), null, { timeout: 2000 }).then(() => true, () => false), 'focus on Next trick');
  // the worker explained the calls (perf14): the same as callDescriptions works out on the page
  check(await page.evaluate(() => { const a = CT.d.auction, v = CT.d.vul, key = ltDescKey(a, v), w = callDescCache.get(key); if (!w) return false; callDescCache.delete(key); const mine = callDescriptions(a, v); callDescCache.set(key, w); return JSON.stringify(w) === JSON.stringify(mine); }), 'calls explained by the worker = callDescriptions');
  check(await page.evaluate(() => document.querySelectorAll('#ctTable .ct-trick .ct-c b').length === 4), 'trick 1: four cards on the table');
  check(await page.evaluate(() => document.querySelectorAll('#ctAuction .agrid').length > 0 || document.getElementById('ctAuction').textContent.length > 0), 'auction shown');
  // South's hand loses the card played to trick 1
  const before = await page.evaluate(() => CT.d.hands.S.length - document.querySelectorAll('#ctTable .ct-hand:last-child .rk').length);
  check(before === 1, 'your hand without the card on the table');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-counting-watch.png`), fullPage: true });
  await tap('[data-ctstep]');
  check(await page.evaluate(() => CT.shown) === 2, 'Next trick (tap)');
  await page.keyboard.press('ArrowRight');
  check(await page.evaluate(() => CT.shown) === 3, 'Next trick (ArrowRight)');
  check(await page.evaluate(() => !document.querySelector('#ctTable .ct-rows')), 'earlier tricks hidden by default');
  await tap('#ctOpen');
  check(await page.evaluate(() => document.querySelectorAll('#ctTable .ct-rows tr').length === 3), 'Earlier tricks: two rows shown');
  await tap('#ctOpen');
  for (let i = 3; i < n; i++) await page.keyboard.press('n');
  check(await page.evaluate(() => !!document.querySelector('[data-ctask]')), 'last trick: Questions button');
  check(overflow ? (await overflow()) <= 0 : true, 'no sideways scrolling (watch)');
  // Make the first answer accept two digits regardless of the randomly dealt questions.
  await page.evaluate(() => { CT.qs[0].max = Math.max(CT.qs[0].max, 10); });
  await page.keyboard.press('ArrowRight');
  check(await phase() === 'ask', 'Questions');
  check(await page.evaluate(() => document.activeElement && document.activeElement.matches('.ct-pad')), 'focus on the answer pad group');
  const inView = sel => page.evaluate(s => { const r = document.querySelector(s).getBoundingClientRect(); return r.top >= -1 && r.bottom <= window.innerHeight + 1; /* subpixel */ }, sel);
  check(await inView('.ct-pad'), 'answer pad scrolled into view');
  await page.keyboard.press('Enter'); await sleep(100);
  check(await page.evaluate(() => CT.qi === 0 && CT.qs[0].got == null), 'a stray Enter answers nothing');
  const qs = await page.evaluate(() => CT.qs.map(q => ({ ans: q.ans, max: q.max, text: q.text })));
  console.log('     questions:', qs.map(q => q.text.replace(/<[^>]+>/g, '') + ' = ' + q.ans).join(' | '));
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-counting-ask.png`), fullPage: true });
  const firstAnswer = `[data-ctans="${qs[0].ans}"]`;
  if (!phone) await page.focus(firstAnswer);
  await page.keyboard.press('1');
  check(await page.evaluate(() => CT.qi === 0), 'first digit waits for a second digit');
  if (phone) await tap(firstAnswer);
  else await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.querySelector('.ct-ans li.ct-ok') && /right/.test(document.querySelector('.ct-ans li').textContent)), 'right answer marked and explained');
  await sleep(1000);
  check(await page.evaluate(() => CT.qi === 1 && CT.qs[1].got == null), 'submitting with an answer button clears the pending digit');
  // a pad going past 9: type one above its top (two digits), kept as typed, not clamped; a 0-9 pad: a wrong digit
  // round 27: on a pad 0-19 (29...) "20" can't be typed: the page answers 2 at once as no number from 20 up is on the pad;
  // then a two-digit wrong answer on the pad (deal-dependent before: West's points shown has pad 0-19 on some deals)
  const top = Math.max(qs[1].max, qs[1].ans, 9), wrong = top < 10 ? (qs[1].ans === 0 ? 1 : 0) : (top + 1) % 10 ? top + 1 : qs[1].ans === top ? top - 1 : top;
  for (const ch of String(wrong)) await page.keyboard.press(ch);
  await sleep(1100);
  check(await page.evaluate(() => CT.qs[1].got) === wrong, `typed answer kept as typed (${wrong}, pad 0-${top})`);
  check(await page.evaluate(() => document.querySelectorAll('.ct-ans li.ct-no').length === 1 && /the answer is/.test(document.querySelector('.ct-ans li.ct-no').textContent)), 'wrong answer shows the right one and the count');
  if (qs[2]) { await tap(`[data-ctans="${qs[2].ans}"]`); }
  check(await phase() === 'done', 'all answered');
  const st = await page.evaluate(() => JSON.parse(localStorage.getItem('bridge-ct')));
  check(st && st.n === qs.length && st.good === qs.length - 1 && st.deals === 1 && st.perfect === 0, 'score kept: ' + JSON.stringify(st));
  check(/Right \d+ of \d+/.test(await page.textContent('#ctScore')), 'score line');
  // round 26: a long score (big numbers) stays on one line on phones, so the screen below doesn't move when it changes (also at 360 px)
  check(await page.evaluate(async phone => { const bar = document.querySelector('#counting .topbar'), el = document.getElementById('ctScore'), keep = [localStorage.getItem('bridge-ct'), innerWidth];
    const hs = []; for (const st of [{ n: 1, good: 1, deals: 1, perfect: 1, streak: 1 }, { n: 12345, good: 12000, deals: 4000, perfect: 3999, streak: 1234 }]) { localStorage.setItem('bridge-ct', JSON.stringify(st)); ctRenderScore(); hs.push(bar.getBoundingClientRect().height); }
    localStorage.setItem('bridge-ct', keep[0]); ctRenderScore(); return hs[0] === hs[1] && el.title === el.textContent ? true : hs.join(' '); }, phone) === true, 'score text length does not change the top bar height');
  check(await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-ctnext]')), 'focus on Next deal');
  await sleep(50); check(await inView('[data-ctnext]'), 'Next deal scrolled into view ' + await page.evaluate(() => { const r = document.querySelector('[data-ctnext]').getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom), innerHeight, scrollY, document.documentElement.scrollHeight].join(' '); }));
  await page.evaluate(() => document.querySelectorAll('#counting details').forEach(d => { d.open = true; }));
  check(await page.evaluate(() => document.querySelectorAll('#counting .ct-rows tr').length === CT.d.tricks.length + 1 && document.querySelectorAll('#counting .diagram .rows').length === 4), 'the tricks and the deal');
  check((await overflow()) <= 0, 'no sideways scrolling (answers)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-counting-done.png`), fullPage: true });
  await page.keyboard.press('n');
  await page.waitForFunction(() => CT.phase === 'watch', null, { timeout: 15000 });
  check(true, 'Next deal (N)');
  // a call in the auction explains itself
  const call = await page.$('#ctAuction [data-alert]');
  if (call) { await call.click(); check(await page.evaluate(() => !!document.getElementById('explainPop')), 'tap a call: its meaning'); await page.keyboard.press('Escape'); check(await page.evaluate(() => !document.getElementById('explainPop') && CT.on), 'Escape closes the meaning first'); }
  await page.selectOption('#ctLen', 'long');
  await page.waitForFunction(() => CT.phase === 'watch', null, { timeout: 15000 });
  check(await page.evaluate(() => CT.d.tricks.length >= 8), 'menu: 8-11 tricks deals again');
  // perf14: on a loaded machine the browser's own style, layout and paint of a new screen can pass 50 ms by itself, so
  // the check is on the work before the frame's rendering (scripts and tasks: [frame ms, before rendering, scripts]),
  // from Long Animation Frames; without that API, on whole long tasks as before
  const longs = await page.evaluate(() => window.__long.slice()), loaf = await page.evaluate(() => window.__loaf && window.__loaf.filter(f => f[0] > 50));
  check(loaf ? !loaf.some(f => f[1] > 50) : !longs.some(x => x > 50), `no long task over 50 ms on the screen (tasks ${JSON.stringify(longs)}, frames ${JSON.stringify(loaf)})`);
  // dark mode (after the long-task check: switching the colour scheme restyles the whole page): the trick's cards stay black on white
  await page.emulateMedia({ colorScheme: 'dark' });
  check(await page.evaluate(() => { const b = document.querySelector('#ctTable .ct-c b'); return !!b && getComputedStyle(b).color === 'rgb(0, 0, 0)'; }), 'dark mode: trick cards readable (black on white)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-counting-dark.png`) });
  await page.emulateMedia({ colorScheme: 'light' });
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.getElementById('home').classList.contains('hidden') && document.getElementById('counting').classList.contains('hidden') && !CT.w), 'Escape: home, worker closed');
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'countingBtn'), 'focus back on Counting practice');
  // from a practice table's More menu; Leave goes back to the table
  await tap('#practiceBtn');
  await page.waitForFunction(() => typeof T !== 'undefined' && T && !document.getElementById('tableView').classList.contains('hidden'), null, { timeout: 10000 });
  if (phone) await page.evaluate(() => document.querySelector('#moreBox [data-counting]').click()); // the phone's More sits in the side menu
  else { check((await overflow()) <= 0, 'table top bar still fits with the new button'); if (shots) await page.screenshot({ path: path.join(shots, `${W}-counting-tablebar.png`) }); await tap('#moreBtn'); await tap('#moreBox [data-counting]'); } // desktop: the tools open from More, as a menu (ux4)
  await page.waitForFunction(() => CT.phase === 'watch', null, { timeout: 15000 });
  check(await page.evaluate(() => document.getElementById('tableView').classList.contains('hidden')), 'More > Counting practice opens over the table');
  await tap('#ctLeave');
  check(await page.evaluate(() => !document.getElementById('tableView').classList.contains('hidden') && document.getElementById('counting').classList.contains('hidden')), 'Leave: back to the table');
  check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exitCode = fails ? 1 : 0;
