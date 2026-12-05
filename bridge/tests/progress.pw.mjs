// Your progress (js/progress.js) in real Chrome, phone (390x844, light and dark) and desktop (1280).
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/progress.pw.mjs [--shots=<dir>] [--headed]
// Home: the groups stay 4/2/6 (r30 solver: Card play's sixth button fills its last row) and keep their height (Card play's first row at the fold, as on main), the Your progress
// button sits on the Review heading's line (phone) or in the row's empty slot (desktop) without covering anything and
// shows today's count. With a seeded log and History boards the window shows today against the goal, the streak, the
// calendar and a row per skill with 8 weekly bars and the change; changing the goal (keyboard) redraws and is kept;
// answering a Lead practice problem and a Scoring question adds to the log; Practise opens the screen; Options and
// History open the window; Escape closes it; no sideways scroll, no page errors; the home page loads with no layout
// shift (today's count fills a space kept for it, polish29).
import { chromium, serve, args, checks, sleep, cardRowWithout } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
// axe-core (optional: npm i axe-core next to playwright-core) checks the window for serious or critical findings
let AXE = null;
for (const d of [...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean), process.cwd()]) { try { AXE = fs.readFileSync(createRequire(path.join(d, 'x.js')).resolve('axe-core/axe.min.js'), 'utf8'); break; } catch { } }
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

// a log of the last 20 days (Lead practice improving, Scoring steady) and History boards judged double dummy
const seed = () => {
  const D = 864e5, key = t => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const days = {};
  for (let b = 1; b < 20; b++) if (b !== 9) days[key(Date.now() - b * D)] = { lead: [b < 7 ? 8 : 5, 10], score: [3, 4] };
  localStorage.setItem('bridge-prog', JSON.stringify({ v: 1, goal: 10, days }));
};
const seedBoards = () => {
  const D = 864e5, mk = (back, role, rv, lost) => ({ id: 'p:x:' + back + role, date: Date.now() - back * D, seat: 'S', mode: 'practice', role, score: 0, parImps: lost ? -lost : 0,
    par: { ns: 0, c: null, ddT: 9 }, rv: { v: Leaks.V, decl: 0, def: 0, lead: 0, ...rv },
    h: { board: 1, contract: role === 'declarer' ? { level: 3, strain: 'N', declarer: 'S', doubled: 0 } : { level: 4, strain: 'S', declarer: 'W', doubled: 0 }, declTricks: 9, vul: 'None', scoreNS: 0, hands: {}, tricks: [{ cards: [{ seat: role === 'declarer' ? 'W' : 'N', card: 'SA' }] }] } });
  const rs = [mk(0, 'declarer', {}), mk(1, 'declarer', { decl: 1 }), mk(2, 'defender', { def: 1 }), mk(10, 'declarer', {}), mk(12, 'defender', {})];
  Leaks.bid = r => null; // these made-up boards have no hands: no contract loss
  Stats.list.push(...rs);
};

for (const [vp, scheme] of [['phone', 'light'], ['desktop', 'light'], ['phone', 'dark']]) {
  const phone = vp === 'phone', W = phone ? 390 : 1280;
  console.log(`-- ${W} px ${scheme}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme });
  await ctx.addInitScript(seed);
  await ctx.addInitScript(() => { window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__ls.push(e.value); }).observe({ type: 'layout-shift', buffered: true }); });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Progress !== 'undefined');
  await page.evaluate(() => Stats.open());
  await sleep(300);

  // home: groups and heights unchanged, the button placed without overlap
  const lay = await page.evaluate(() => {
    const r = id => document.getElementById(id).getBoundingClientRect();
    const groups = [...document.querySelectorAll('.modes .mbtns')].map(g => [...g.children].filter(b => b.offsetParent).length).join('/');
    const p = r('progBtn'), h = document.getElementById('mgTools').getBoundingClientRect(), sc = r('scoringBtn'), dr = r('drillsBtn');
    const hit = (a, b) => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const txt = document.createRange(); txt.selectNodeContents(document.getElementById('mgTools')); const ht = txt.getBoundingClientRect();
    return { groups, card: Math.round(r('leadTrainerBtn').top), p: { l: p.left, r: p.right, t: p.top, b: p.bottom, h: p.height }, over: hit(p, sc) || hit(p, dr) || hit(p, ht), headMid: (h.top + h.bottom) / 2, rowMid: (sc.top + sc.bottom) / 2, text: document.getElementById('progBtn').textContent.trim() };
  });
  const homeCls = await page.evaluate(() => window.__ls.reduce((a, v) => a + v, 0));
  check(homeCls === 0, `home: no layout shift while loading (the count fills in a reserved space; was 0.0004 at 390 px): ${homeCls.toFixed(5)}`);
  check(lay.groups === '4/2/6', `home groups 4/2/6 (${lay.groups})`);
  if (phone) { const cr = await cardRowWithout(page, ['progBtn']); check(cr.shown === cr.without, `phone: Card play's first row where it is without the progress button (y ${cr.shown}, without ${cr.without})`); }
  check(!lay.over, 'the progress button covers no button or heading text');
  if (phone) check(Math.abs((lay.p.t + lay.p.b) / 2 - lay.headMid) < 6 && lay.p.r <= W - 10, `phone: on the Review heading's line (${JSON.stringify(lay.p)})`);
  else check(Math.abs((lay.p.t + lay.p.b) / 2 - lay.rowMid) < 2 && Math.abs(lay.p.h - 40) < 1, `desktop: in the Review row (${JSON.stringify(lay.p)})`);
  check(/^Your progress \d+\/10$/.test(lay.text), `home button shows today's count: "${lay.text}"`);
  check(await overflow() <= 0, 'home: no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-progress-home.png`) });

  // the window, with History boards
  await page.evaluate(seedBoards);
  await tap('#progBtn');
  await page.waitForSelector('.pgbox', { timeout: 5000 });
  const win = await page.evaluate(() => {
    const b = document.querySelector('.pgbox'), rows = [...b.querySelectorAll('.pgtab tr')].slice(1);
    return {
      title: b.querySelector('h2').textContent, today: b.querySelector('.pgtoday b').textContent, streak: b.querySelector('.pgtoday .note b').textContent, best: b.querySelector('.pgtoday .note').textContent,
      cells: b.querySelectorAll('.pgc:not(.pad)').length, met: b.querySelectorAll('.pgc.met').length,
      rows: rows.map(r => [r.querySelector('th').textContent, r.querySelectorAll('rect').length, r.cells[2].textContent.trim(), r.cells[3].textContent.trim()]),
      focus: document.activeElement && (document.activeElement.className || document.activeElement.id),
    };
  });
  check(win.title === 'Your progress', 'window title');
  check(/^Today: \d+ of 10$/.test(win.today), 'today against the goal: ' + win.today);
  check(win.streak === '8 days', 'streak: yesterday back to 8 days ago (9 days ago has nothing; today not met yet): ' + win.streak);
  check(/best 1[01]$/.test(win.best), 'best streak: 10 to 19 days ago: ' + win.best);
  check(win.cells === 28 && win.met >= 10, `calendar: 28 days, ${win.met} met`);
  const row = n => win.rows.find(r => r[0] === n);
  check(row('Lead practice') && row('Lead practice')[1] === 8 && /^80% \(60\)$/.test(row('Lead practice')[2]) && /▲ 3[0-9]/.test(row('Lead practice')[3]), 'Lead practice row: 8 bars, 80% this week, up: ' + JSON.stringify(row('Lead practice')));
  check(row('Scoring') && /^75%/.test(row('Scoring')[2]) && /= 0/.test(row('Scoring')[3]), 'Scoring row steady: ' + JSON.stringify(row('Scoring')));
  check(row('Declarer play') && /^50% \(2\)$/.test(row('Declarer play')[2]), 'Declarer play from History boards: ' + JSON.stringify(row('Declarer play')));
  check(row('Defence') && /^0% \(1\)$/.test(row('Defence')[2]), 'Defence from History boards: ' + JSON.stringify(row('Defence')));
  check(row('Contracts (against par)'), 'Contracts row');
  check(!row('Counting practice'), 'no row for a screen never used');
  check(await overflow() <= 0, 'window: no sideways scroll');
  const boxOver = await page.evaluate(() => { const b = document.querySelector('.pgbox'); return b.scrollWidth - b.clientWidth; });
  check(boxOver <= 0, `window: nothing wider than the box (${boxOver})`);
  if (AXE) {
    await page.evaluate(AXE);
    const v = await page.evaluate(async () => (await axe.run(document.querySelector('.pgbox'), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } })).violations.filter(x => x.impact === 'serious' || x.impact === 'critical').map(x => x.id + ' ' + x.nodes.slice(0, 2).map(n => n.target.join(' ')).join(', ')));
    check(!v.length, 'axe on the window: no serious or critical findings ' + v.join('; '));
  } else console.log('     (axe-core not found: axe check skipped)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-progress.png`), fullPage: false });
  if (shots) await page.evaluate(() => document.querySelector('.pgbox h4:last-of-type').scrollIntoView());
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-progress-2.png`), fullPage: false });

  // the goal, by keyboard: kept, the window redrawn, the home button follows
  await page.focus('#pgGoal');
  if (phone) await page.keyboard.press('ArrowUp'); // 10 -> 5 (macOS desktop Chrome opens the list on arrows instead)
  else await page.selectOption('#pgGoal', '5');
  await sleep(200);
  const g = await page.evaluate(() => ({ kept: JSON.parse(localStorage.getItem('bridge-prog')).goal, today: document.querySelector('.pgtoday b').textContent, focus: document.activeElement.id, home: document.getElementById('progBtn').textContent }));
  check(g.kept === 5 && / of 5$/.test(g.today) && g.focus === 'pgGoal' && /\/5$/.test(g.home.trim()), 'goal 5 by keyboard: kept, redrawn, focus kept, home button ' + JSON.stringify(g));
  await page.keyboard.press('Escape');
  await sleep(200);
  check(!(await page.$('.pgbox')), 'Escape closes the window');

  // practice answers are logged: a Scoring question
  const before = await page.evaluate(() => (JSON.parse(localStorage.getItem('bridge-prog')).days[progDay()] || {}).score);
  await page.evaluate(() => startScoring());
  await page.waitForSelector('#sqAns', { timeout: 5000 });
  await page.fill('#sqAns', '1');
  await page.keyboard.press('Enter');
  await sleep(200);
  const after = await page.evaluate(() => (JSON.parse(localStorage.getItem('bridge-prog')).days[progDay()] || {}).score);
  check(after && after[1] === (before ? before[1] : 0) + 1, 'a Scoring answer is logged ' + JSON.stringify(after));
  await page.keyboard.press('Escape'); await sleep(300);

  // Practise opens the screen; Options and History open the window
  await page.evaluate(() => Progress.show()); await page.waitForSelector('.pgbox');
  await tap('.pgbox [data-proggo="startLeadTrainer"]');
  await page.waitForFunction(() => typeof LT !== 'undefined' && document.getElementById('ltScreen') && !document.getElementById('ltScreen').classList.contains('hidden') || document.querySelector('.lt-screen, #leadTrainer'), null, { timeout: 5000 }).catch(() => { });
  check(!(await page.$('.pgbox')), 'Practise closes the window');
  check(await page.evaluate(() => !!document.querySelector('[id^="lt"]:not(.hidden)') && document.getElementById('home').offsetParent === null), 'Practise opens Lead practice');
  await page.evaluate(() => goHome()); await sleep(200);
  await page.evaluate(() => showOptions());
  await tap('#modalRoot [data-progress]');
  await page.waitForSelector('.pgbox', { timeout: 5000 });
  check(true, 'Options > Your progress opens the window');
  await page.evaluate(() => Stats.show()); await page.waitForSelector('#modalRoot [data-progress]');
  await tap('#modalRoot [data-progress]');
  await page.waitForSelector('.pgbox', { timeout: 5000 });
  check(true, 'History > Your progress opens the window');
  check(!errs.length, 'no page errors ' + errs.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close(); srv.close(); done();
