// Round 33: (1) Claim the rest is told once per position through #srLive and doesn't take the focus; (2) the Challenge
// results buttons (a board, Results, All challenges, Send link, and the table's Results) leave the focus in the dialog.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/sr33focus.pw.mjs
import { chromium, serve, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
await ctx.addInitScript(() => localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast', autoPlay: false, robotLevel: 'beginner', just: 'declare' })));
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(srv.base); await sleep(1000);
// every #srLive write, in order
await page.evaluate(() => { window.srLog = []; new MutationObserver(() => srLog.push($('srLive').textContent)).observe($('srLive'), { childList: true, characterData: true, subtree: true }); });
await page.evaluate(() => startPractice(true)); await sleep(500);
let found = false, last = '';
for (let i = 0; i < 600 && !found; i++) {
  const r = await page.evaluate(() => {
    if (T.phase === 'play' && !T.play.tricks.length && T.crSet !== T.board) {
      const S = ['SA', 'SK', 'SQ', 'SJ', 'HA', 'HK', 'HQ', 'HJ', 'DA', 'DK', 'DQ', 'CA', 'CK'], rest = [];
      for (const su of SUITS) for (const r of RANKS) if (!S.includes(su + r)) rest.push(su + r);
      T.hands = { S, N: rest.slice(0, 13), E: rest.slice(13, 26), W: rest.slice(26) }; T.contract = { level: 7, strain: 'N', doubled: 0, declarer: 'S' }; T.crSet = T.board; render(); return 'set';
    }
    if (T.phase === 'done') { doAct('next'); return 'next'; }
    if (T.claim) { if (T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true); return 'claim'; }
    if (document.querySelector('#felt [data-claimrest]')) return 'offer';
    const ts = turnSeat(T);
    if (!ts || controllerOf(T, ts) !== mySeat(T)) return 'wait';
    if (T.phase === 'auction') { doAct('call', 'P'); return 'call'; }
    const l = myLegal(T, ts); if (!l.length) return 'wait';
    if (ClaimRest.offered(T)) return 'wait'; // a finished trick still shown: the offer comes as it clears
    doAct('card', ts, l.reduce((a, c) => rankOf(c) > rankOf(a) ? c : a)); return 'card';
  });
  if (r === 'offer') found = true; else await sleep(r === 'wait' ? 120 : 40);
  last = r;
}
check(found, 'Claim the rest offered' + (found ? '' : ' (last step: ' + last + ', ' + await page.evaluate(() => T.phase + ' board ' + T.board) + ')'));
const focusBefore = await page.evaluate(() => { const b = $('felt').querySelector('[data-claimrest]'); return document.activeElement === b; });
await sleep(1300);
const said = await page.evaluate(() => srLog.filter(m => /Claim the rest/.test(m)));
check(said.length === 1 && /press C/.test(said[0]), `told once: ${JSON.stringify(said)}`);
check(!focusBefore && await page.evaluate(() => !document.activeElement.closest('[data-claimrest]')), 'the focus did not move to the button');
// more renders at the same position say nothing more
await page.evaluate(() => { render(); render(); renderFelt(); }); await sleep(1300);
check(await page.evaluate(() => srLog.filter(m => /Claim the rest/.test(m)).length) === 1, 'not told again at the same position');
// ---- Challenge results ----
const fx = () => page.evaluate(() => { const a = document.activeElement; return !a || a === document.body ? 'BODY' : (a.id || a.className || a.tagName) + (a.closest('#modalRoot') ? ' (in dialog)' : ''); });
await page.evaluate(() => { closeModal(); leaveTable && leaveTable(); }).catch(() => {});
// Just declare (set above for the offer) would deal the challenge boards again: off here (see HANDOFF-r34-sr34.md)
await page.evaluate(() => { Prefs.just = 'declare'; me.name = me.name || 'Ann'; const c = { s: Chal.newId(), n: 4, p: [] }; Chal.ensureMe(c); Chal.put(c); Chal.play(c.s); window.chId = c.s; }); await sleep(600);
const phase = await page.evaluate(async () => {
  const t0 = Date.now();
  while (T && T.phase !== 'done' && Date.now() - t0 < 120000) {
    if (T.claim && T.claim.need && T.claim.need.includes('S') && !(T.claim.acc || {}).S) { doAct('respond', true); await new Promise(r => setTimeout(r, 200)); continue; }
    const s = turnSeat(T);
    if (s && controllerOf(T, s) === 'S' && !document.querySelector('#modalRoot .modal') && (T.phase === 'auction' || !trickHold.until || Date.now() > trickHold.until)) {
      if (T.phase === 'auction') doAct('call', botCall(T.hands.S, 'S', T.dealer, T.auction, T.vul).call); else doAct('card', s, botPlay(T, s));
    }
    await new Promise(r => setTimeout(r, 120));
  }
  return T && T.phase;
});
check(phase === 'done', 'challenge board 1 played');
await sleep(400);
await page.evaluate(() => Chal.results(chId)); await sleep(300);
console.log('     results open:', await fx());
await page.keyboard.press('Tab'); // as a keyboard user would reach the buttons
await page.focus('[data-chb="0:0"]'); await page.keyboard.press('Enter'); await sleep(400);
let f = await fx(); check(/in dialog/.test(f), `a board cell opens the board: focus ${f}`);
await page.focus('#chBack'); await page.keyboard.press('Enter'); await sleep(400);
f = await fx(); check(/in dialog/.test(f), `Results (back): focus ${f}`);
await page.focus('#chAll'); await page.keyboard.press('Enter'); await sleep(400);
f = await fx(); check(/in dialog/.test(f), `All challenges: focus ${f}`);
await page.evaluate(() => Chal.results(chId)); await sleep(300);
await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
await page.focus('#chSend'); await page.keyboard.press('Enter'); await sleep(600);
f = await fx(); check(/in dialog/.test(f), `Send link: focus ${f}`);
// with the mouse too
await page.click('[data-chb="0:0"]'); await sleep(300); await page.click('#chBack'); await sleep(300);
f = await fx(); check(/in dialog/.test(f), `Results (back, mouse): focus ${f}`);
await page.click('#chAll'); await sleep(300);
f = await fx(); check(/in dialog/.test(f), `All challenges (mouse): focus ${f}`);
// the table's own Results button (after the last board), and closing the window it opens: the focus goes back to it, not to <body>
await page.evaluate(() => { closeModal(); const c = { s: Chal.newId(), n: 1, p: [] }; Chal.ensureMe(c); Chal.put(c); Chal.play(c.s); window.chId = c.s; }); await sleep(600);
check(await page.evaluate(async () => {
  const t0 = Date.now();
  while (T && T.phase !== 'done' && Date.now() - t0 < 120000) {
    if (T.claim && T.claim.need && T.claim.need.includes('S') && !(T.claim.acc || {}).S) { doAct('respond', true); await new Promise(r => setTimeout(r, 200)); continue; }
    const s = turnSeat(T);
    if (s && controllerOf(T, s) === 'S' && !document.querySelector('#modalRoot .modal') && (T.phase === 'auction' || !trickHold.until || Date.now() > trickHold.until)) {
      if (T.phase === 'auction') doAct('call', botCall(T.hands.S, 'S', T.dealer, T.auction, T.vul).call); else doAct('card', s, botPlay(T, s));
    }
    await new Promise(r => setTimeout(r, 120));
  }
  return T && T.phase === 'done';
}), 'one-board challenge played'); await sleep(600);
await page.evaluate(() => closeModal()); await sleep(200);
const rb = await page.$('[data-chres]:not(#modalRoot *)');
check(!!rb, "the table shows Results");
if (rb) {
  await rb.focus(); await page.keyboard.press('Enter'); await sleep(400);
  f = await fx(); check(/in dialog/.test(f), `table Results opens the results: focus ${f}`);
  await sleep(1500); // the table may draw itself again behind the dialog
  await page.keyboard.press('Escape'); await sleep(300);
  if (await page.$('#modalRoot .modal')) { await page.click('#modalRoot .mclose'); await sleep(300); }
  f = await fx(); check(f !== 'BODY', `closing the results: focus ${f}`);
}
check(!errs.length, `no errors ${errs.join(' | ')}`);
await browser.close(); srv.close();
console.log(fails ? `sr33focus: ${fails} failed` : 'sr33focus: all passed'); process.exit(fails ? 1 : 0);
