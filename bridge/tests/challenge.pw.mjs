// Challenge a friend in real Chrome: Alice starts one and plays it, Bob opens her link, plays the same boards (with a
// reload mid-board), both see the comparison, Alice gets Bob's link back. South's calls and cards are the robots'.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/challenge.pw.mjs [desk|phone|land] [4|8] [--shots=dir]
import { chromium, serve, sleep, args } from './lib/pw.mjs';
const OUT = args().shots;
const VP = { desk: { width: 1280, height: 800 }, phone: { width: 390, height: 844 }, land: { width: 844, height: 390 } };
const pos = process.argv.slice(2).filter(a => !a.startsWith('--'));
const which = pos[0] || 'desk', N = +(pos[1] || 4);
const vp = VP[which], touch = which !== 'desk';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
async function page(name) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  const p = await ctx.newPage(); p.errs = [];
  p.on('pageerror', e => p.errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) p.errs.push('console: ' + m.text()); });
  p.shot = async n => { if (OUT) await p.screenshot({ path: `${OUT}/${which}-${name}-${n}.png` }); };
  return p;
}
const click = (p, sel) => touch ? p.tap(sel, { timeout: 5000 }) : p.click(sel, { timeout: 5000 });
// South's calls and cards by the robots' own logic, until the board ends
const playBoard = p => p.evaluate(async () => {
  const t0 = Date.now();
  while (T && T.phase !== 'done' && Date.now() - t0 < 120000) {
    if (T.claim && T.claim.need && T.claim.need.includes('S') && !(T.claim.acc || {}).S) { doAct('respond', true); await new Promise(r => setTimeout(r, 200)); continue; }
    const s = turnSeat(T);
    if (s && controllerOf(T, s) === 'S' && !document.querySelector('#modalRoot .modal') && (T.phase === 'auction' || !trickHold.until || Date.now() > trickHold.until)) {
      if (T.phase === 'auction') doAct('call', botCall(T.hands.S, 'S', T.dealer, T.auction, T.vul).call);
      else doAct('card', s, botPlay(T, s));
    }
    await new Promise(r => setTimeout(r, 120));
  }
  return T && T.phase;
});
const t0 = Date.now();
// ---- Alice starts a challenge ----
const a = await page('alice');
await a.goto(srv.base); await sleep(800);
await a.evaluate(() => { Prefs.speed = 'fast'; });
await a.fill('#nameInput', 'Alice');
await a.shot('0home');
await click(a, '#chalBtn'); await sleep(300);
await a.shot('1dialog');
if (N === 8) await click(a, '.chsz:nth-child(2) span');
await click(a, '#chNew'); await sleep(800);
check(await a.evaluate(() => !!(T && T.challenge && T.board === 1 && T.seed.startsWith('ch:'))), 'challenge table open at board 1');
check(await a.evaluate(() => $('undoBtn').classList.contains('hidden') && !hintOK(T) && !Learn.ok(T) && !Skip.ok(T)), 'undo, hint, learning aids, skip off');
for (let k = 1; k <= N; k++) {
  if (k === 2) { await a.waitForTimeout(400); await a.shot('2play'); }
  check(await playBoard(a) === 'done', `Alice board ${k} done`);
  await sleep(500);
  if (k === 1) await a.shot('3result1');
  if (k < N) { check(await a.evaluate(() => !!$('tableView').querySelector('[data-next]')), 'Next board offered'); await a.evaluate(() => doAct('next')); await sleep(400); }
}
await a.shot('4resultLast');
check(await a.evaluate(() => !$('tableView').querySelector('[data-next]') && !!$('tableView').querySelector('[data-chres]')), 'after the last board: Results, no Next');
await click(a, '#tableView [data-chres]'); await sleep(300);
await a.shot('5resultsAlone');
const link = await a.evaluate(() => Chal.url(Chal.get(T.challenge)));
console.log('link length', link.length);
const aliceBoards = await a.evaluate(() => T.history.map(h => h.board + ':' + h.scoreNS));
// ---- Bob opens it ----
const b = await page('bob');
await b.goto(srv.base + link.slice(link.indexOf('#'))); await sleep(1200);
await b.evaluate(() => { Prefs.speed = 'fast'; });
await b.shot('6invite');
check(await b.evaluate(() => /Alice/.test(document.querySelector('#modalRoot').textContent) && !!document.querySelector('#chName')), 'invite names Alice and asks a name');
await b.fill('#chName', 'Bob'); await click(b, '#chGo'); await sleep(800);
const same = await b.evaluate(() => JSON.stringify(T.hands));
const aHands1 = await a.evaluate(() => JSON.stringify(T.history[0].hands));
check(same === aHands1, 'Bob gets the same board 1');
// reload mid-board: the same board comes back
await playBoard(b); await b.evaluate(() => doAct('next')); await sleep(600);
await b.evaluate(() => doAct('call', botCall(T.hands.S, 'S', T.dealer, T.auction, T.vul).call)).catch(() => { });
await sleep(1500);
const before = await b.evaluate(() => ({ board: T.board, n: T.auction.length }));
await b.reload(); await sleep(1200);
const sp = await b.evaluate(() => Chal.all().map(c => c.s)[0]);
await click(b, '#chalBtn'); await sleep(300);
await click(b, '[data-chopen]'); await sleep(800);
const after = await b.evaluate(() => ({ board: T.board, n: T.auction.length }));
check(after.board === before.board && after.n >= before.n, `reload keeps board ${before.board} (${before.n} -> ${after.n} calls)`);
for (let k = after.board; k <= N; k++) {
  check(await playBoard(b) === 'done', `Bob board ${k} done`); await sleep(400);
  if (k < N) { await b.evaluate(() => doAct('next')); await sleep(400); }
}
await click(b, '#tableView [data-chres]'); await sleep(300);
await b.shot('7resultsBob');
check(await b.evaluate(() => /won by|A tie/.test(document.querySelector('#modalRoot').textContent)), 'Bob sees the comparison');
const back = await b.evaluate(() => Chal.url(Chal.get(Chal.all()[0].s)));
// a board cell opens that player's board
await click(b, '[data-chb="1:0"]'); await sleep(600);
await b.shot('8board');
check(await b.evaluate(() => /^Alice's board 1$/.test(document.querySelector('#modalRoot h2').textContent)), 'a cell opens that player\'s board, named');
await click(b, '#chBack'); await sleep(300);
check(await b.evaluate(() => !!document.querySelector('#modalRoot [data-chb]')), 'Results goes back from the board');
// ---- back to Alice ----
await a.evaluate(() => closeModal());
await a.goto(srv.base + back.slice(back.indexOf('#'))); await sleep(1200);
await a.shot('9resultsAlice');
const txt = await a.evaluate(() => document.querySelector('#modalRoot').textContent);
check(/Bob/.test(txt) && /won by|A tie/.test(txt), 'Alice sees Bob\'s boards');
const tot = await a.evaluate(() => { const c = Chal.all()[0], s = Chal.score(c); return s.total; });
check(tot.length === 2 && Math.abs(tot[0] + tot[1]) < 1e-9, 'totals opposite: ' + tot);
// the home list
await a.evaluate(() => closeModal()); await click(a, '#moreBtn'); await sleep(300); await click(a, '#moreBox [data-chal]'); await sleep(300); await a.shot('10list');
check(await a.evaluate(() => document.querySelectorAll('#modalRoot [data-chopen]').length === 1), 'More > Challenge a friend lists it');
// a second challenge started mid-board keeps the first one's unfinished board (round 32: one saved table each)
// South opens 1C rather than pass with no bid yet: a board passed out is finished and the next one starts (round 32 qa36)
await a.evaluate(() => { closeModal(); goHome(); }); await sleep(400);
await click(a, '#chalBtn'); await sleep(300); await click(a, '#chNew'); await sleep(800);
const x = await a.evaluate(async () => { for (let i = 0; i < 3 && T.phase === 'auction'; i++) { while (turnSeat(T) !== 'S') await new Promise(r => setTimeout(r, 100)); const c = botCall(T.hands.S, 'S', T.dealer, T.auction, T.vul).call; doAct('call', c === 'P' && T.auction.every(a => a.call === 'P') ? '1C' : c); await new Promise(r => setTimeout(r, 300)); } return { id: T.challenge, n: T.auction.length, phase: T.phase }; });
await sleep(400);
await a.evaluate(() => goHome()); await sleep(400); // Leave mid-board
await click(a, '#chalBtn'); await sleep(300); await click(a, '#chNew'); await sleep(800);
check(await a.evaluate(id => T.challenge !== id && T.board === 1, x.id), 'second challenge starts at board 1');
await sleep(1500);
await a.evaluate(() => goHome()); await sleep(400); // Leave mid-board
await click(a, '#chalBtn'); await sleep(300); await click(a, `[data-chopen="${x.id}"]`); await sleep(800);
const y = await a.evaluate(() => ({ id: T.challenge, board: T.board, n: T.auction.length }));
check(y.id === x.id && y.board === 1 && y.n >= x.n, `the first challenge's board comes back (${x.n} -> ${y.n} calls)`);
for (const [n, p] of [['Alice', a], ['Bob', b]]) check(!p.errs.length, `${n}: no page errors ${p.errs.join(' | ')}`);
console.log(`${fails ? fails + ' FAILED' : 'all ok'} in ${Math.round((Date.now() - t0) / 1000)} s`);
await browser.close(); srv.close(); process.exit(fails ? 1 : 0);
