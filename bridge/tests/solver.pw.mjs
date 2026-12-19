// Double-dummy solver (js/solver.js, feature: solver) in real Chrome: 390 px light and dark, 1280 px.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/solver.pw.mjs [--shots=<dir>] [--headed]
// Home: Card play gets a sixth button without moving anything (groups 4/2/6, Card play's first row on a phone where it is without the button,
// no layout shift), solver.js loads only after the load event. The screen: typed hands with per-hand status and an
// error, Deal the rest at random, the table and par, a contract played by tapping its number, every legal card's
// tricks (the best = the table's number at the opening lead), Best card by key to the end (declarer takes exactly the
// table's tricks), Back / Forward / Start by key, a pasted deal link with its play as the Forward line, the More menu at
// a practice table (Leave goes back to it), Escape to edit then home, no sideways scroll, no layout shift while
// playing, no page errors.
import { chromium, serve, checks, sleep, args, cardRowWithout } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
// axe-core (optional, next to playwright-core in NODE_PATH): the play screen is checked too (tests/a11y.pw.mjs opens only the deal screen)
const axeSrc = (() => { for (const d of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) { try { return fs.readFileSync(path.join(d, 'axe-core', 'axe.min.js'), 'utf8'); } catch { } } return null; })();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const [vp, scheme] of [['phone', 'light'], ['phone', 'dark'], ['desktop', 'light']]) {
  const phone = vp === 'phone', W = phone ? 390 : 1280, L = `${W} ${scheme}`;
  console.log(`-- ${L}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme });
  await ctx.addInitScript(() => { localStorage.removeItem('bridge-sv'); window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) window.__ls.push(e.value); }).observe({ type: 'layout-shift', buffered: true }); });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  const cls = () => page.evaluate(() => window.__ls.reduce((a, v) => a + v, 0));

  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startSolver === 'function', null, { timeout: 10000 });
  // lazy: asked for only after the load event (index.html's perf15 loader), so the first load isn't slower
  const lazy = await page.evaluate(() => { const e = performance.getEntriesByType('resource').find(r => /js\/min\/solver\.js$/.test(r.name)), n = performance.getEntriesByType('navigation')[0]; return e && n ? [Math.round(e.startTime), Math.round(n.loadEventStart)] : null; });
  check(lazy && lazy[0] >= lazy[1], `${L}: solver.js asked for after the load event (${lazy})`);
  await sleep(800);
  const home = await page.evaluate(() => {
    const groups = [...document.querySelectorAll('.modes .mbtns')].map(g => [...g.children].filter(b => b.offsetParent).length).join('/');
    const b = document.getElementById('solverBtn').getBoundingClientRect(), d = document.getElementById('dealGenBtn').getBoundingClientRect(), lt = document.getElementById('leadTrainerBtn').getBoundingClientRect();
    return { groups, card: Math.round(document.getElementById('leadTrainerBtn').getBoundingClientRect().top), h: b.height, dh: d.height, lh: lt.height, row: Math.abs(b.top - d.top) < 1 };
  });
  check(home.groups === '4/2/6', `${L}: home groups 4/2/6 (${home.groups})`);
  if (phone) { const cr = await cardRowWithout(page, ['solverBtn']); check(cr.shown === cr.without, `${L}: Card play's first row where it is without the solver button (y ${cr.shown}, without ${cr.without})`); }
  check(Math.abs(home.h - home.dh) < 1 && Math.abs(home.h - home.lh) < 1 && home.row, `${L}: the solver button is on Deal setup's row, one line high like Lead practice (${home.h} / ${home.dh} / ${home.lh})`);
  check(await cls() === 0, `${L}: home loads with no layout shift`);
  check(await overflow() <= 0, `${L}: home, no sideways scroll`);

  // the screen
  await tap('#solverBtn');
  await page.waitForSelector('#solver:not(.hidden)');
  check(await page.evaluate(phone => document.getElementById('home').classList.contains('hidden') && (phone ? document.activeElement.dataset.svrand === '1' : document.activeElement.id === 'svInN'), phone), `${L}: screen open, focus on ${phone ? 'New random deal (a touch phone: no keyboard over the screen)' : "North's hand"}`);
  check(await page.evaluate(() => /The table shows/.test(document.getElementById('svSide').textContent)), `${L}: empty deal: the table waits for 52 cards`);
  await page.fill('#svInS', 'AKX');
  check(await page.evaluate(() => document.getElementById('svStS').classList.contains('sv-bad') && /isn't a card rank/.test(document.getElementById('svStS').textContent)), `${L}: a bad rank is marked`);
  await page.fill('#svInS', 'AKQ2 J54 T92');
  check(await page.evaluate(() => /^10 cards$/.test(document.getElementById('svStS').textContent)), `${L}: a part hand counts its cards`);
  await page.fill('#svInN', 'A');
  check(await page.evaluate(() => /in North's and South's hands/.test(document.getElementById('svStN').textContent)), `${L}: a card given twice is named`);
  await page.fill('#svInN', '');
  await tap('[data-svfill]');
  const filled = await page.evaluate(() => { const r = svRead(SV.txt); return { full: r.full, s: SV.txt.S, keep: ['SA', 'SK', 'SQ', 'S2', 'HJ', 'H5', 'H4', 'DT', 'D9', 'D2'].every(c => r.hands.S.includes(c)) }; });
  check(filled.full && filled.keep, `${L}: Deal the rest at random keeps South's cards and completes all four (${filled.s})`);
  await page.waitForFunction(() => document.querySelectorAll('#svSide [data-svplay]').length === 20 && /Par/.test(document.getElementById('svSide').textContent), null, { timeout: 15000 });
  check(true, `${L}: table and par shown`);

  // a fixed deal, typed in
  const D = await page.evaluate(() => { const h = deal(seededRand('solver-pw-1')); return Object.fromEntries(SEATS.map(s => [s, svText(h[s])])); });
  for (const s of ['N', 'E', 'S', 'W']) await page.fill('#svIn' + s, D[s]);
  await page.waitForFunction(() => document.querySelectorAll('#svSide [data-svplay]').length === 20 && /Par/.test(document.getElementById('svSide').textContent), null, { timeout: 15000 });
  const tab = await page.evaluate(() => { const en = ddEntry(SV.hands); return en.table; });
  const shown = await page.evaluate(() => document.querySelector('#svSide [data-svplay="SS"]').textContent);
  check(+shown === tab.S.S, `${L}: the table's South-spades cell shows the solver's ${tab.S.S}`);
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-solver-edit.png`), fullPage: true });
  check(await overflow() <= 0, `${L}: edit, no sideways scroll`);

  // play South's spade contract
  await tap('#svSide [data-svplay="SS"]');
  await page.waitForFunction(() => SV.phase === 'play' && document.querySelectorAll('#solver .sv-cards button').length > 0 && ![...document.querySelectorAll('#solver .sv-cards small')].some(x => x.firstChild.textContent === '·'), null, { timeout: 15000 });
  const st = await page.evaluate(() => ({ mover: svMover(), lvl: SV.contract.level, best: [...document.querySelectorAll('#solver .sv-cards button.best small')].map(x => +x.firstChild.textContent), all: [...document.querySelectorAll('#solver .sv-cards small')].map(x => +x.firstChild.textContent) }));
  check(st.mover === 'W', `${L}: West leads against South (${st.mover})`);
  check(st.lvl === Math.min(7, Math.max(1, tab.S.S - 6)), `${L}: level from the table (${st.lvl})`);
  check(st.best.length > 0 && st.best.every(v => v === tab.S.S) && st.all.every(v => v >= tab.S.S), `${L}: best leads give declarer the table's ${tab.S.S}, none fewer (${st.all.join(',')})`);
  check(await page.evaluate(() => document.querySelector('#svSide [data-svplay="SS"]').classList.contains('on')), `${L}: the contract is outlined in the table`);
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-solver-play.png`), fullPage: true });
  check(await overflow() <= 0, `${L}: play, no sideways scroll`);
  // r31: the hand diagram's playable ranks are 24x24 targets (were 12x24 on a phone), every rank as wide, and the level menu 16 px
  const tgt = await page.evaluate(() => { const rk = [...document.querySelectorAll('.sv-dia .rk')].map(e => e.getBoundingClientRect()), pl = [...document.querySelectorAll('.sv-dia .rk.play')].map(e => e.getBoundingClientRect()), lv = document.getElementById('svLevel'), lr = lv.getBoundingClientRect();
    return { n: pl.length, small: pl.filter(r => r.width < 24 || r.height < 24).length, narrow: rk.filter(r => r.width < 24).length, lvl: [Math.round(lr.height), getComputedStyle(lv).fontSize] }; });
  check(tgt.n > 0 && !tgt.small && !tgt.narrow && tgt.lvl[0] >= 28 && tgt.lvl[1] === '16px', `${L}: (r31) playable ranks 24x24, every rank 24 wide, level menu ${tgt.lvl}`);
  if (axeSrc) {
    await page.addScriptTag({ content: axeSrc });
    const v = await page.evaluate(async () => (await axe.run(document.getElementById('solver'), { resultTypes: ['violations'] })).violations.map(x => `${x.impact} ${x.id} ${x.nodes.map(n => n.target).join(' ')}`));
    check(!v.length, `${L}: axe on the play screen: ${v.join(' | ') || 'no violations'}`);
  } else console.log('     (axe-core not found next to playwright-core: axe check skipped)');
  // a card tapped in the panel: the state line gives its number
  const pick = await page.evaluate(() => { const b = [...document.querySelectorAll('#solver .sv-cards button')].sort((a, c) => +c.querySelector('small').firstChild.textContent - +a.querySelector('small').firstChild.textContent)[0]; return { c: b.dataset.svc, v: +b.querySelector('small').firstChild.textContent }; });
  await tap(`#solver .sv-cards [data-svc="${pick.c}"]`);
  await page.waitForFunction(() => ![...document.querySelectorAll('#solver .sv-cards small')].some(x => x.firstChild.textContent === '·'), null, { timeout: 10000 });
  check(await page.evaluate(v => SV.play.tricks[0].cards.length === 1 && document.querySelector('.sv-state').textContent.includes(`from here: ${v} tricks`), pick.v), `${L}: after the lead its ${pick.v} tricks are the line "from here"`);
  // keys: Back, Forward, Best to the end, Start
  const ls0 = await cls();
  await page.keyboard.press('ArrowLeft');
  check(await page.evaluate(() => SV.play.tricks.length === 0 && SV.redo.length === 1), `${L}: ← takes the card back`);
  await page.keyboard.press('ArrowRight');
  check(await page.evaluate(c => SV.play.tricks[0].cards[0].card === c, pick.c), `${L}: → plays it again`);
  await page.keyboard.press('Home');
  for (let i = 0; i < 52; i++) {
    await page.waitForFunction(() => !svMover() || SV.res.has(svKey(SV.hands, SV.contract, SV.play)), null, { timeout: 10000 });
    await page.keyboard.press('b');
  }
  const end = await page.evaluate(() => ({ n: svCards(SV.play).length, decl: tricksWon(SV.play, SV.contract).decl, txt: document.querySelector('.sv-state').textContent }));
  check(end.n === 52 && end.decl === tab.S.S, `${L}: Best card (B) for all four hands: declarer takes exactly ${tab.S.S} (${end.decl}, ${end.n} cards)`);
  check(/Result: /.test(end.txt) && /N-S [+-]?\d+/.test(end.txt), `${L}: the result and score shown`);
  check(await cls() - ls0 < 0.01, `${L}: no layout shift while playing (${(await cls() - ls0).toFixed(4)})`);
  await page.keyboard.press('Home');
  check(await page.evaluate(() => SV.play.tricks.length === 0 && SV.redo.length === 52), `${L}: Home goes back to the lead, Forward line kept`);
  // keyboard: Tab reaches a card button, Enter plays it
  await page.focus('#solver [data-svbest]');
  await page.keyboard.press('Tab'); await page.keyboard.press('Tab');
  const fc = await page.evaluate(() => document.activeElement && document.activeElement.dataset.svc);
  if (fc) { await page.keyboard.press('Enter'); check(await page.evaluate(c => svCards(SV.play)[0] === c, fc), `${L}: a card played by Tab and Enter (${fc})`); }
  else check(false, `${L}: Tab reaches the cards`);

  // Escape: back to the deal; a pasted deal link with its play
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => SV.phase === 'edit' && document.activeElement.id === 'svInN'), `${L}: Escape goes back to the deal`);
  const link = await page.evaluate(() => {
    const hands = deal(seededRand('solver-pw-2')), c = { level: 3, strain: 'N', declarer: 'S', doubled: 0 };
    const auction = ['P', 'P', '3N', 'P', 'P', 'P'], play = { tricks: [] };
    for (let i = 0; i < 8; i++) { const s = playTurn(play, c); applyPlay(play, c, s, legalPlays(hands, play, c, s)[0]); }
    const h = buildDeal({ board: 3, dealer: 'N', vul: 'EW', hands, calls: auction, plays: play.tricks.flatMap(t => t.cards.map(x => x.card)) });
    return { url: location.origin + '/#deal=' + shareEncode(h), cards: play.tricks.flatMap(t => t.cards.map(x => x.card)) };
  });
  await page.evaluate(() => { document.getElementById('svPaste').open = true; });
  await page.fill('#svPasteIn', link.url);
  await tap('[data-svpaste]');
  await page.waitForFunction(() => SV.phase === 'play', null, { timeout: 5000 });
  const pasted = await page.evaluate(() => ({ c: SV.contract, redo: SV.redo.slice().reverse(), vul: SV.vul, dealer: SV.dealer, next: (document.querySelector('#solver .sv-cards button.next') || {}).dataset }));
  check(pasted.c.level === 3 && pasted.c.strain === 'N' && pasted.c.declarer === 'S' && pasted.vul === 'EW' && pasted.dealer === 'N', `${L}: pasted link: 3NT by South, E-W vulnerable, dealer North`);
  check(JSON.stringify(pasted.redo) === JSON.stringify(link.cards) && pasted.next && pasted.next.svc === link.cards[0], `${L}: its play is the Forward line, the next card outlined`);
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowRight');
  check(await page.evaluate(n => JSON.stringify(svCards(SV.play)) === JSON.stringify(n), link.cards.slice(0, 5)), `${L}: → steps through the board's play`);
  await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
  check(await page.evaluate(() => document.getElementById('solver').classList.contains('hidden') && !document.getElementById('home').classList.contains('hidden') && document.activeElement.id === 'solverBtn'), `${L}: Escape twice goes home, focus on the button`);
  await page.fill('#svInN', '').catch(() => { });

  // from a practice table's More menu, and Leave back to it; the last board at the table
  await tap('#practiceBtn');
  await page.waitForFunction(() => typeof T !== 'undefined' && T && T.phase === 'auction', null, { timeout: 10000 });
  await page.evaluate(() => document.querySelector('#toolsBox [data-solver]').click());
  await page.waitForSelector('#solver:not(.hidden)');
  check(await page.evaluate(() => document.getElementById('tableView').classList.contains('hidden')), `${L}: opened from the table's More menu`);
  await tap('#svLeave');
  check(await page.evaluate(() => !document.getElementById('tableView').classList.contains('hidden') && document.getElementById('solver').classList.contains('hidden')), `${L}: Leave goes back to the table`);
  // a hand record: "Play it out in the solver" under its analysis opens the board with its play as the Forward line
  const rec = await page.evaluate(() => {
    const hands = deal(seededRand('solver-pw-3')), c = { level: 2, strain: 'H', declarer: 'N', doubled: 0 }, play = { tricks: [] };
    for (let i = 0; i < 12; i++) { const s = playTurn(play, c); applyPlay(play, c, s, legalPlays(hands, play, c, s).slice(-1)[0]); }
    const cards = play.tricks.flatMap(t => t.cards.map(x => x.card));
    T.history.push(buildDeal({ board: 5, dealer: 'N', vul: 'NS', hands, calls: ['2H', 'P', 'P', 'P'], plays: cards, claim: 8 }));
    showRecord(T.history.length - 1);
    return cards;
  });
  check(await page.evaluate(() => !!document.querySelector('#modalRoot #ddBox + p [data-svrec]')), `${L}: the hand record has "Play it out in the solver"`);
  await tap('[data-svrec]');
  await page.waitForFunction(() => SV.phase === 'play' && !document.querySelector('#modalRoot .modal'), null, { timeout: 5000 });
  check(await page.evaluate(r => SV.contract.level === 2 && SV.contract.strain === 'H' && SV.contract.declarer === 'N' && JSON.stringify(SV.redo.slice().reverse()) === JSON.stringify(r) && SV.vul === 'NS', rec), `${L}: the record's board, contract, vulnerability and play loaded`);
  await tap('#svLeave');
  check(await page.evaluate(() => !document.getElementById('tableView').classList.contains('hidden')), `${L}: Leave goes back to the table`);
  // History's records (a stand-in table on the box) get it too
  await page.evaluate(() => { const h = T.history[T.history.length - 1]; Stats.list = [{ id: 'svx', h, table: 'x', mode: 'practice', seat: 'S' }]; Stats.record('svx'); });
  check(await page.evaluate(() => { const b = document.querySelector('#modalRoot [data-svrec]'); return !!b && b.svH && b.svH.board === 5; }), `${L}: a History record has it too`);
  await page.keyboard.press('Escape');
  check(!errs.length, `${L}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// review r31 F5: a play-out with long suits (8 spades North, 7 hearts East, 6 clubs West) at 360 and 390 px: the card
// buttons under the diagram never move (the diagram keeps its height from the start of the play), and no layout shift
// at all, input or not
for (const W of [360, 390]) {
  const ctx = await browser.newContext({ viewport: { width: W, height: 800 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => { localStorage.removeItem('bridge-sv'); window.__ls = []; new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__ls.push(e.value); (window.__lsw = window.__lsw || []).push(e.sources.map(x => (x.node && (x.node.id || x.node.className || x.node.nodeName)) + ':' + Math.round(x.previousRect.top) + '>' + Math.round(x.currentRect.top)).join(' ')); } }).observe({ type: 'layout-shift', buffered: true }); });
  const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof startSolver === 'function', null, { timeout: 10000 });
  await page.evaluate(() => startSolver());
  const D = { N: 'AKQJT987 2 432 2', E: '6 AKQJT98 AK 543', S: '432 543 8765 876', W: '5 76 QJT9 AKQJT9' };
  for (const s of ['N', 'E', 'S', 'W']) await page.fill('#svIn' + s, D[s]);
  await page.waitForFunction(() => document.querySelectorAll('#svSide [data-svplay]').length === 20, null, { timeout: 15000 });
  await page.tap('#svSide [data-svplay="NS"]');
  await page.waitForFunction(() => SV.phase === 'play' && document.querySelectorAll('#solver .sv-cards button').length > 0, null, { timeout: 5000 });
  await sleep(300); // (the tap's own change, from the deal to the play, is done)
  await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.__ls = []; window.__lsw = []; });
  const tops = new Set(), heights = new Set(); let shift = 0;
  for (let i = 0; i < 52; i++) {
    await page.waitForFunction(() => !svMover() || SV.res.has(svKey(SV.hands, SV.contract, SV.play)), null, { timeout: 10000 });
    const g = await page.evaluate(() => [Math.round(document.querySelector('#solver .sv-move').getBoundingClientRect().top + scrollY), Math.round(document.querySelector('#solver .sv-dia').getBoundingClientRect().height)]);
    tops.add(g[0]); heights.add(g[1]);
    if (i === 51) shift = await page.evaluate(() => window.__ls.reduce((a, v) => a + v, 0)); // (the last card ends the play: the move panel gives way to the result)
    await page.keyboard.press('b');
  }
  if (shift) console.log(await page.evaluate(() => JSON.stringify(window.__lsw.slice(-6))));
  check(tops.size === 1 && shift === 0, `${W} long suits: the card buttons stay put up to the last card (tops ${[...tops].join(', ')}; diagram ${[...heights].join(', ')}; layout shift ${shift.toFixed(4)})`);
  check(!errs.length, `${W} long suits: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// offline: the service worker keeps solver.js (CORE.push); offline, the screen opens and solves (table and card numbers)
{
  const osrv = await serve({ realConfig: true }); // sw.js checks config.js's bytes against HASH (tests/swinstall.pw.mjs)
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route(/workers\.dev/, r => r.abort());
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(osrv.base, { waitUntil: 'load' });
  await page.evaluate(() => navigator.serviceWorker.ready);
  const cached = await page.waitForFunction(async () => { for (const k of await caches.keys()) if (await (await caches.open(k)).match('js/min/solver.js')) return true; return false; }, null, { timeout: 30000, polling: 500 }).then(() => true, () => false);
  check(cached, 'offline: the service worker saved js/min/solver.js');
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof startSolver === 'function', null, { timeout: 10000 });
  await page.tap('#solverBtn'); await page.tap('[data-svrand]');
  const ok = await page.waitForFunction(() => document.querySelectorAll('#svSide [data-svplay]').length === 20, null, { timeout: 20000 }).then(() => true, () => false);
  check(ok, 'offline: a random deal\'s table');
  if (ok) {
    await page.tap('#svSide [data-svplay="NN"]');
    check(await page.waitForFunction(() => document.querySelectorAll('#solver .sv-cards small').length && ![...document.querySelectorAll('#solver .sv-cards small')].some(x => x.firstChild.textContent === '·'), null, { timeout: 20000 }).then(() => true, () => false), 'offline: the opening leads\' numbers');
  }
  check(!errs.length, `offline: no page errors ${errs.join(' | ')}`);
  await ctx.close(); osrv.server.close();
}
await browser.close(); srv.server.close();
done();
