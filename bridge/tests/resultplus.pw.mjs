// The practice result panel's extras (feature: resultplus): "Double dummy: N" for the contract played (filled in when
// the analysis has that cell), the robot table's score and swing from your side, a Play again button (and A), and the
// U shortcut for Undo. Phone and desktop.
//   NODE_PATH=<dir with playwright-core> node tests/resultplus.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
for (const [w, h] of [[375, 812], [1280, 800]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => startPractice(true)); await sleep(600);
  // U takes back your last call, as the Undo button
  const u = await page.evaluate(async () => {
    for (let i = 0; i < 40 && !(T.phase === 'auction' && isMyTurn(T)); i++) await new Promise(r => setTimeout(r, 100));
    const n0 = T.auction.length; sendCall('P');
    await new Promise(r => setTimeout(r, 50));
    const n1 = T.auction.length, shown = !$('undoBtn').disabled && !$('undoBtn').classList.contains('hidden');
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'u', bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    return { n0, n1, shown, n2: T.auction.length, mine: isMyTurn(T) };
  });
  check(u.n1 > u.n0 && u.shown && u.n2 === u.n0 && u.mine, `${w}px: U undoes your call like the Undo button (${JSON.stringify(u)})`);
  // end the board: 3NT by South, 8 tricks
  await page.evaluate(() => act(s => { s.contract = { level: 3, strain: 'N', declarer: 'S', doubled: 0 }; s.phase = 'play'; finishBoard(s, 8); }));
  let r = null;
  for (let i = 0; i < 60; i++) {
    await sleep(200);
    r = await page.evaluate(() => {
      const b = document.querySelector('#felt .banner.result'), h = T.history[T.history.length - 1], en = ddEntry(h.hands);
      const v = en && en.table.S.N, f = $('felt').getBoundingClientRect(), bb = b.getBoundingClientRect();
      return { dd: b.querySelector('[data-ddres]').textContent, v, text: b.innerText, again: !!b.querySelector('[data-again]'), other: h.other && h.other.scoreNS, ns: h.scoreNS, im: h.other ? toImps(h.scoreNS - h.other.scoreNS) : null, inside: bb.top >= f.top && bb.bottom <= f.bottom && bb.left >= f.left && bb.right <= f.right, over: [...b.querySelectorAll('*')].some(el => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow !== 'visible') };
    });
    if (r.dd) break;
  }
  check(Number.isInteger(r.v) && r.dd === `Double dummy: ${r.v}`, `${w}px: the panel shows declarer's double-dummy tricks once solved ("${r.dd}", table ${r.v})`);
  const im = r.im;
  check(r.text.includes(`Robots ${r.other > 0 ? '+' : ''}${r.other}: ${im ? (im > 0 ? '+' : '') + im + ' IMP' : 'no swing'}`), `${w}px: the robot table's score and swing (${r.text.split('\n').find(x => x.startsWith('Robots'))})`);
  check(r.again, `${w}px: a Play again button`);
  check(r.inside, `${w}px: the panel stays inside the table`);
  // Play again deals the same board again (the hand record's "Play this deal again")
  const p = await page.evaluate(async () => {
    const h = T.history[T.history.length - 1];
    document.querySelector('#felt [data-again]').click();
    await new Promise(r => setTimeout(r, 100));
    return { board: T.board, was: h.board, replayOf: T.replayOf, same: JSON.stringify(T.hands) === JSON.stringify(h.hands), phase: T.phase, dealer: T.dealer === h.dealer, vul: T.vul === h.vul };
  });
  check(p.board === p.was + 1 && p.replayOf === p.was && p.same && p.dealer && p.vul && p.phase === 'auction', `${w}px: Play again deals board ${p.was} again (${JSON.stringify(p)})`);
  // A from the keyboard does the same; the replay of a replay names the first board
  await page.evaluate(() => act(s => { s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); }));
  await sleep(150);
  const k = await page.evaluate(async () => {
    const b0 = T.board; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    return { b0, board: T.board, replayOf: T.replayOf };
  });
  check(k.board === k.b0 + 1 && k.replayOf === p.was, `${w}px: A plays the deal again (${JSON.stringify(k)})`);
  // not in an 8-board match (its boards are fixed)
  const m = await page.evaluate(async () => {
    await act(s => { s.m8 = { n: 8, done: false }; s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
    const on = typeof Match8 !== 'undefined' && Match8.on(T), b = document.querySelector('#felt .banner.result');
    const r = { on, again: !!b.querySelector('[data-again]'), robots: /Robots /.test(b.innerText) };
    await act(s => { delete s.m8; });
    return r;
  });
  check(!m.on || (!m.again && !m.robots), `${w}px: no Play again or robots line during an 8-board match (${JSON.stringify(m)})`);
  // not in a rubber or Chicago either (the deal played again counted in the rubber, with the rubber's next dealer and
  // vulnerability); the Next deal list stays
  const rb = await page.evaluate(async () => {
    await act(s => { s.rubber = { mode: 'chicago', honours: false, log: [] }; s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
    const b0 = T.board; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    await new Promise(r => setTimeout(r, 100));
    const r = { again: !!$('tableView').querySelector('[data-again]'), pick: !!$('tableView').querySelector('[data-dealpick]'), same: T.board === b0 };
    await act(s => { delete s.rubber; });
    return r;
  });
  check(!rb.again && rb.same && rb.pick, `${w}px: no Play again (button or A) in a rubber, the Next deal list stays (${JSON.stringify(rb)})`);
  check(!errs.length, `${w}px: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// short narrow phones: a deal played again adds "Board N again: ..." over the robots' line; the panel still clears North's
// and South's plates (it was ~300 px tall at 320 and 360 px and covered both, and at 375 px in high contrast)
for (const [w, h, hc] of [[320, 640], [360, 640], [375, 667, true]]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  if (hc) await page.addInitScript(() => localStorage.setItem('bridge-prefs', JSON.stringify({ contrast: true })));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => { startPractice(true); stopRobot(); scheduleRobot = () => { }; });
  const playOut = () => page.evaluate(() => act(s => { // every card played, so the panel has Review too
    s.contract = { level: 3, strain: 'N', declarer: 'S', doubled: 1 }; s.phase = 'play'; s.play = { tricks: [] };
    while (s.phase === 'play') { const seat = playTurn(s.play, s.contract); A.card(s, seat, legalPlays(s.hands, s.play, s.contract, seat)[0]); }
  }));
  await playOut(); await page.evaluate(() => playAgain(T.board)); await sleep(100); await playOut();
  let r;
  for (let i = 0; i < 40; i++) {
    await sleep(200);
    r = await page.evaluate(() => {
      const b = document.querySelector('#felt .banner.result'), bb = b.getBoundingClientRect();
      const plates = [...$('felt').querySelectorAll('.plate')].filter(p => { const q = p.getBoundingClientRect(); return q.bottom > bb.top + 1 && q.top < bb.bottom - 1 && q.right > bb.left + 1 && q.left < bb.right - 1; }).map(p => p.textContent.slice(0, 1));
      return { dd: b.querySelector('[data-ddres]').textContent, vs: /again:/.test(b.innerText), robots: /Robots /.test(b.innerText), review: !!b.querySelector('[data-review]'), again: !!b.querySelector('[data-again]'), h: Math.round(bb.height), plates };
    });
    if (r.dd) break;
  }
  check(r.vs && r.robots && r.review && r.again && !r.plates.length, `${w}x${h}${hc ? ' high contrast' : ''}: a deal played again, the panel (${r.h} px) clears the plates (${JSON.stringify(r)})`);
  check(!errs.length, `${w}px: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
