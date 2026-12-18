// Hand evaluation practice (js/handeval.js, feature: handeval) in real Chrome: 390 px light and dark, 1280 px.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/handeval.pw.mjs [--shots=<dir>] [--headed]
// Home: the Hand evaluation button sits outside the button grids (groups stay 4/2/6, Card play's first row
// on a phone where it is with the button taken out): at the right of Card play's heading line on a phone, in the third slot of Card play's second row on a
// desktop, overlapping nothing; handeval.js loads only after the load event; no layout shift. The screen: focus on
// the first answer, each question answered by tap or key (digits, two quickly; B/S/U; level + suit), right and wrong
// marked with the count, the hand's columns filled in, the record and score, the opening is the robots' (botCall),
// the question toggles, N for the next hand, no layout shift while answering, Escape home with focus on the button,
// the table's More menu and Leave back to the table, axe on the screen, no sideways scroll, no page errors. Offline:
// the service worker keeps handeval.js and the screen opens offline.
import { chromium, serve, checks, sleep, args, cardRowWithout } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const axeSrc = (() => { for (const d of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) { try { return fs.readFileSync(path.join(d, 'axe-core', 'axe.min.js'), 'utf8'); } catch { } } return null; })();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const [vp, scheme] of [['phone', 'light'], ['phone', 'dark'], ['desktop', 'light']]) {
  const phone = vp === 'phone', W = phone ? 390 : 1280, L = `${W} ${scheme}`;
  console.log(`-- ${L}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme });
  await ctx.addInitScript(() => { localStorage.removeItem('bridge-he'); window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__ls.push(e.value); }).observe({ type: 'layout-shift', buffered: true }); });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const cls = () => page.evaluate(() => window.__ls.reduce((a, v) => a + v, 0));

  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startHandEval === 'function', null, { timeout: 10000 });
  const lazy = await page.evaluate(() => { const e = performance.getEntriesByType('resource').find(r => /js\/min\/handeval\.js$/.test(r.name)), n = performance.getEntriesByType('navigation')[0]; return e && n ? [Math.round(e.startTime), Math.round(n.loadEventStart)] : null; });
  check(lazy && lazy[0] >= lazy[1], `${L}: handeval.js asked for after the load event (${lazy})`);
  await sleep(800);
  const home = await page.evaluate(() => {
    const r = id => document.getElementById(id).getBoundingClientRect();
    const groups = [...document.querySelectorAll('.modes .mbtns')].map(g => [...g.children].filter(b => b.offsetParent).length).join('/');
    const b = r('handEvalBtn'), h2 = document.getElementById('mgCard'), rg = document.createRange(); rg.selectNodeContents(h2); const ht = rg.getBoundingClientRect();
    const others = [...document.querySelectorAll('#home .modes button, #home .modes h2')].filter(x => x.id !== 'handEvalBtn' && x.offsetParent && x.id !== 'mgCard').map(x => x.getBoundingClientRect());
    const hit = (a, c) => a.left < c.right - 0.5 && c.left < a.right - 0.5 && a.top < c.bottom - 0.5 && c.top < a.bottom - 0.5;
    return { groups, card: Math.round(r('leadTrainerBtn').top), b: { l: b.left, r: b.right, t: b.top, bt: b.bottom, h: b.height, w: b.width }, ht: { r: ht.right, t: ht.top, b: ht.bottom }, over: others.some(o => hit(b, o)) || hit(b, ht),
      dg: r('dealGenBtn'), sv: r('solverBtn'), dc: r('defenceBtn'), vw: window.innerWidth, text: document.getElementById('handEvalBtn').textContent };
  });
  check(home.groups === '4/2/6', `${L}: home groups 4/2/6 (${home.groups})`);
  check(!home.over && home.b.r <= home.vw && home.b.l >= 0, `${L}: the button overlaps nothing and fits the screen (${JSON.stringify(home.b)})`);
  if (phone) {
    const cr = await cardRowWithout(page, ['handEvalBtn']);
    check(cr.shown === cr.without, `${L}: Card play's first row where it is without the button (y ${cr.shown}, without ${cr.without})`);
    check(home.b.t < home.ht.b && home.b.bt > home.ht.t && home.b.l > home.ht.r, `${L}: on Card play's heading line, right of the heading`);
  } else check(Math.abs(home.b.t - home.sv.top) < 1 && Math.abs(home.b.h - home.sv.height) < 1 && Math.abs(home.b.w - home.sv.width) < 1 && home.b.l > home.sv.right && Math.abs(home.b.l - home.dc.left) < 1, `${L}: in the slot after Solver, as big as it (${JSON.stringify(home.b)})`);
  check(await cls() === 0, `${L}: home loads with no layout shift`);
  check(await overflow() <= 0, `${L}: home, no sideways scroll`);

  // the screen: all five questions, by tap and by key
  // a corrupt stored record (review r30 F2) is dropped, not shown as NaN%
  await page.evaluate(() => localStorage.setItem('bridge-he', JSON.stringify({ rec: { hcp: 'abc', start: [2, 1], shape: [1, 'x'] } })));
  await tap('#handEvalBtn');
  await page.waitForSelector('#handEval:not(.hidden)');
  check(await page.evaluate(() => JSON.stringify(HE.rec) === '{}' && !/NaN/.test(document.querySelector('.he-rec').textContent)), `${L}: corrupt stored records dropped (no NaN%)`);
  check(await page.evaluate(() => document.getElementById('home').classList.contains('hidden') && document.activeElement.dataset.heans === '0' && HE.qs.join() === 'hcp,ltc,shape,start,open'), `${L}: screen open, five questions, focus on the first answer`);
  const fx = await page.evaluate(() => ({ hcp: HE.f.hcp, ltc: HE.f.losers, cls: HE.f.cls, start: HE.f.start, open: heOpening(HE.cards, HE.vul).call, bot: botCall(HE.cards, 'S', 'S', [], HE.vul).call }));
  check(fx.open === fx.bot, `${L}: the opening asked is the robots' (${fx.open})`);
  const ls0 = await cls(); const fbY = await page.evaluate(() => document.getElementById('heQ').getBoundingClientRect().top);
  // 1 HCP: tap the right number
  await tap(`#heQ [data-heans="${fx.hcp}"]`);
  check(await page.evaluate(n => /^Right: \d+ high-card points?\./.test(document.getElementById('heFb').textContent) && HE.got[0].ok && [...document.querySelectorAll('.he-hand tbody td.n:nth-of-type(2)')].reduce((a, td) => a + +td.textContent, 0) === n, fx.hcp), `${L}: HCP right, the HCP column filled in and adds up`);
  if (phone) check(await page.evaluate(() => { const w = document.getElementById('heWhy'), r = w.getBoundingClientRect(); return w.offsetParent && /\(A 4, K 3, Q 2, J 1\)/.test(w.textContent) && r.bottom <= innerHeight; }), `${L}: the explanation is in the question box, on screen`);
  check(await page.evaluate(() => /Losing tricks/.test(document.querySelector('#heQ h3').textContent) && document.activeElement.dataset.heans === '0'), `${L}: next question, focus on its first answer`);
  // 2 losers: a wrong answer by key
  const wrong = (fx.ltc + 1) % 10;
  await page.keyboard.press(String(wrong));
  await page.waitForFunction(() => HE.got.length === 2, null, { timeout: 3000 });
  check(await page.evaluate(([w, a]) => new RegExp(`^Not quite: ${a} losers? \\(you said ${w}\\)\\.`).test(document.getElementById('heFb').textContent) && !HE.got[1].ok && /loser/.test(document.querySelector('.he-ans li:nth-child(2)').textContent), [wrong, fx.ltc]), `${L}: losers wrong by key, marked with the answer and explained`);
  // 3 shape by key
  await page.keyboard.press({ bal: 'b', semi: 's', unbal: 'u' }[fx.cls]);
  check(await page.evaluate(() => HE.got[2] && HE.got[2].ok && /Right/.test(document.getElementById('heFb').textContent)), `${L}: shape by key`);
  // 4 starting points: two digits typed quickly
  for (const d of String(fx.start)) await page.keyboard.press(d);
  await page.waitForFunction(() => HE.got.length === 4, null, { timeout: 3000 });
  check(await page.evaluate(() => HE.got[3].ok && /starting point/.test(document.getElementById('heFb').textContent)), `${L}: starting points typed (${fx.start})`);
  // 5 the opening, by tap
  await tap(`#heQ [data-heans="${fx.open}"]`);
  check(await page.evaluate(() => HE.got[4].ok && /The robots (open|pass)/.test(document.querySelector(".he-ans li:nth-child(5)").textContent) && /4 of 5 right/.test(document.querySelector('#heQ h3').textContent) && document.activeElement.dataset.henext === '1'), `${L}: opening right, 4 of 5, focus on Next hand`);
  check(await page.evaluate(() => document.getElementById('heScore').textContent === 'This session: 4 of 5 right · streak 3' && /80% \(4 of 5\)|100% \(1 of 1\)/.test(document.querySelector('.he-rec').textContent)), `${L}: score, streak and record`);
  check(await page.evaluate(() => JSON.parse(localStorage.getItem('bridge-he')).rec.ltc.join() === '0,1'), `${L}: the record is kept`);
  check(await cls() - ls0 === 0 && Math.abs(await page.evaluate(() => document.getElementById('heQ').getBoundingClientRect().top) - fbY) < 1, `${L}: no layout shift while answering`);
  if (shots) await page.screenshot({ path: path.join(shots, `handeval-${W}-${scheme}.png`), fullPage: true });
  if (axeSrc) {
    await page.addScriptTag({ content: axeSrc });
    const v = await page.evaluate(async () => (await axe.run(document.getElementById('handEval'), { resultTypes: ['violations'] })).violations.map(x => `${x.impact} ${x.id} ${x.nodes.map(n => n.target).join(' ')}`));
    check(!v.length, `${L}: axe on the screen: ${v.join(' | ') || 'no violations'}`);
  } else console.log('     (axe-core not found next to playwright-core: axe check skipped)');
  check(await overflow() <= 0, `${L}: screen, no sideways scroll`);
  // the toggles: no opening question; N deals the next hand with four questions
  await tap('[data-heask="open"]');
  check(await page.evaluate(() => document.querySelector('[data-heask="open"]').getAttribute('aria-pressed') === 'false' && !HE.ask.includes('open')), `${L}: Opening bid toggled off`);
  // a held Enter on Next hand deals one hand and answers nothing (review r30 F1)
  await page.focus('#heQ [data-henext]');
  await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.down('Enter'); await page.keyboard.up('Enter');
  await sleep(100);
  check(await page.evaluate(() => HE.got.length === 0 && HE.qs.join() === 'hcp,ltc,shape,start' && /Question 1 of 4/.test(document.querySelector('#heQ h3').textContent) && document.querySelectorAll('.he-hand thead th').length === 5), `${L}: a held Enter: next hand, nothing answered; four questions, three count columns`);
  // 3 then 5 on HCP (35 is over the pad): 3 answers HCP and the 5 answers the losers question (review r30 F3)
  await page.keyboard.press('3'); await page.keyboard.press('5');
  await page.waitForFunction(() => HE.got.length === 2, null, { timeout: 3000 }).catch(() => { });
  check(await page.evaluate(() => HE.got.length === 2 && HE.got[0].k === 'hcp' && HE.got[0].v === 3 && HE.got[1].k === 'ltc' && HE.got[1].v === 5), `${L}: 3 then 5 on HCP: HCP 3, losers 5`);
  // New hand
  await tap('#heNew');
  check(await page.evaluate(() => HE.got.length === 0), `${L}: New hand`);
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => document.getElementById('handEval').classList.contains('hidden') && !document.getElementById('home').classList.contains('hidden') && document.activeElement.id === 'handEvalBtn'), `${L}: Escape goes home, focus on the button`);
  // Your progress has a Hand evaluation row (5 answers, 4 right) whose Practise button opens this screen
  await tap('#progBtn');
  await page.waitForFunction(() => !!document.querySelector('#modalRoot .pgtab'), null, { timeout: 5000 });
  check(await page.evaluate(() => { const b = document.querySelector('#modalRoot [data-proggo="startHandEval"]'); const tr = b && b.closest('tr'); return !!tr && /Hand evaluation/.test(tr.textContent) && tr.textContent.includes(`${Math.round(100 * HE.right / HE.n)}%`); }), `${L}: Your progress shows a Hand evaluation row with the session's share right`);
  await tap('#modalRoot [data-proggo="startHandEval"]');
  await page.waitForSelector('#handEval:not(.hidden)');
  check(await page.evaluate(() => !document.querySelector('#modalRoot .modal')), `${L}: its Practise button opens the screen`);
  await page.keyboard.press('Escape');

  // from a practice table's More menu, and Leave back to it
  await tap('#practiceBtn');
  await page.waitForFunction(() => typeof T !== 'undefined' && T && T.phase === 'auction', null, { timeout: 10000 });
  await page.evaluate(() => document.querySelector('#toolsBox [data-handeval]').click());
  await page.waitForSelector('#handEval:not(.hidden)');
  check(await page.evaluate(() => document.getElementById('tableView').classList.contains('hidden') && HE.ask.join() === 'hcp,ltc,shape,start'), `${L}: opened from the table's More menu, the toggles kept`);
  await tap('#heLeave');
  check(await page.evaluate(() => !document.getElementById('tableView').classList.contains('hidden') && document.getElementById('handEval').classList.contains('hidden')), `${L}: Leave goes back to the table`);
  check(!errs.length, `${L}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// offline: the service worker keeps handeval.js (CORE.push); offline, the screen opens and asks
{
  const osrv = await serve({ realConfig: true });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route(/workers\.dev/, r => r.abort());
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(osrv.base, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cacheDeadline = performance.now() + 30000;
  let cached = false;
  while (performance.now() < cacheDeadline) {
    cached = await page.evaluate(async () => !!(await caches.match('js/min/handeval.js')));
    if (cached) break;
    await sleep(500);
  }
  check(cached, 'offline: the service worker saved js/min/handeval.js');
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof startHandEval === 'function', null, { timeout: 10000 });
  await page.tap('#handEvalBtn');
  check(await page.waitForFunction(() => document.querySelectorAll('#heQ [data-heans]').length === 31 && document.querySelectorAll('.he-hand tbody tr').length === 4, null, { timeout: 5000 }).then(() => true, () => false), 'offline: a hand and its first question');
  check(!errs.length, `offline: no page errors ${errs.join(' | ')}`);
  await ctx.close(); osrv.server.close();
}
await browser.close(); srv.server.close();
done();
