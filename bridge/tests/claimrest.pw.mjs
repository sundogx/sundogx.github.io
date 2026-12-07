// Claim the rest (js/claimrest.js): offered at the start of a trick when every card in the hand on lead is a winner, and in the
// middle of a trick when the hand to play surely wins it and holds only winners; one tap (or key C) claims them all.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/claimrest.pw.mjs [--shots=dir]
import { chromium, serve, sleep } from './lib/pw.mjs';
const shots = (process.argv.find(a => a.startsWith('--shots=')) || '').slice(8);
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
for (const [name, w, h] of [['desk', 1280, 800], ['phone', 390, 844], ['side', 844, 390]]) {
  const mob = name !== 'desk';
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mob, hasTouch: mob, serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast', autoPlay: false, robotLevel: 'beginner', just: 'declare' })));
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => { window.srLog = []; new MutationObserver(() => srLog.push($('srLive').textContent)).observe($('srLive'), { childList: true, characterData: true, subtree: true }); window.srQ = () => srLog.filter(m => /Claim the rest/.test(m)); });
  await page.evaluate(() => startPractice(true)); await sleep(500);
  for (const mode of ['mid', 'start']) {
  const how = mode === 'start' && !mob ? 'key' : mob ? 'tap' : 'click';
  // play boards (highest legal card, robots' claims accepted) until the offer shows: mid = in the middle of a trick, start = on lead
  let found = false, wrong = 0;
  for (let i = 0; i < 600 && !found; i++) {
    const r = await page.evaluate(mode => {
      // as play starts, South gets thirteen top cards at 7NT: South's first card wins trick 1 and leaves only winners
      if (T.phase === 'play' && !T.play.tricks.length && T.crSet !== T.board) {
        const S = ['SA', 'SK', 'SQ', 'SJ', 'HA', 'HK', 'HQ', 'HJ', 'DA', 'DK', 'DQ', 'CA', 'CK'], rest = [];
        for (const su of SUITS) for (const r of RANKS) if (!S.includes(su + r)) rest.push(su + r);
        T.hands = { S, N: rest.slice(0, 13), E: rest.slice(13, 26), W: rest.slice(26) }; T.contract = { level: 7, strain: 'N', doubled: 0, declarer: 'S' }; T.crSet = T.board; render(); return 'set';
      }
      if (T.phase === 'done') { doAct('next'); return 'next'; }
      if (T.claim) { if (T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true); return 'claim'; }
      const ts = turnSeat(T), tr = T.play && T.play.tricks[T.play.tricks.length - 1], mid = !!tr && tr.cards.length < 4;
      const b = document.querySelector('#felt [data-claimrest]');
      if (b && (mode === 'mid') === mid) return 'offer';
      if (!ts || controllerOf(T, ts) !== mySeat(T)) return 'wait';
      if (T.phase === 'auction') { doAct('call', 'P'); return 'call'; }
      const l = myLegal(T, ts); if (!l.length) return 'wait';
      // offered must mean: the side really takes every trick left double dummy (checked here with the claim solver)
      if (ClaimRest.offered(T) && !b) return 'wait'; // a finished trick still shown: the offer comes as it clears
      if (b && claimHolds(T, mySeat(T), 13 - completedTricks(T.play).length) === false) return 'false-offer';
      doAct('card', ts, l.reduce((a, c) => rankOf(c) > rankOf(a) ? c : a)); return 'card';
    }, mode);
    if (r === 'false-offer') { wrong++; console.log(r); break; }
    if (r === 'offer') found = true; else await sleep(r === 'wait' ? 120 : 40);
  }
  check(found, `${name}: Claim the rest offered (${mode} of a trick)`); check(!wrong, `${name}: no offer that fails double dummy (${mode})`);
  if (!found) continue;
  await sleep(300);
  if (shots) await page.screenshot({ path: `${shots}/claimrest-${name}-${mode}.png` });
  const btn = await page.$('#felt [data-claimrest]');
  const box = await btn.boundingBox();
  // round 34 touch34: the C key is named (title, screen reader words) only with a keyboard likely, not on a touch phone
  await page.waitForFunction(() => srQ().length, null, { timeout: 2000 }).catch(() => {});
  const kw = await page.evaluate(() => ({ title: document.querySelector('#felt [data-claimrest]').title, said: srQ(), coarse: matchMedia('(pointer: coarse) and (hover: none)').matches }));
  check(kw.coarse === mob && /\(C\)/.test(kw.title) === !mob && kw.said.length > 0 && kw.said.every(m => /press C/.test(m) === !mob), `${name}: the C key named only on desktop (${mode}): ${JSON.stringify(kw)}`);
  check(box && box.x >= 0 && box.x + box.width <= w && box.y >= 0 && box.y + box.height <= h, `${name}: the button is on screen (${mode})`);
  // the button covers no card in the trick
  const cover = await page.evaluate(() => { const b = document.querySelector('#felt [data-claimrest]').getBoundingClientRect();
    return [...document.querySelectorAll('#felt .tslot:not(.crestslot) .card')].some(c => { const r = c.getBoundingClientRect(); return r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom; }); });
  check(!cover, `${name}: the button covers no card of the trick (${mode})`);
  const before = await page.evaluate(() => ({ left: 13 - completedTricks(T.play).length, b: T.board, n: T.history.length }));
  if (how === 'key') { await page.evaluate(() => document.activeElement && document.activeElement.blur()); await page.keyboard.press('c'); }
  else if (how === 'tap') await btn.tap(); else await btn.click();
  await sleep(800);
  const after = await page.evaluate(() => ({ phase: T.phase, lt: !!document.querySelector('#modalRoot .modal'), last: T.history[T.history.length - 1] }));
  check(after.phase === 'done' && after.last && after.last.board === before.b, `${name}: the claim of ${before.left} (${how}) was accepted and the board ended`);
  check(!after.lt, `${name}: the ${how} didn't open the last trick`);
  if (shots) await page.screenshot({ path: `${shots}/claimrest-${name}-${mode}-done.png` });
  }
  check(!errs.length, `${name}: no errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fails ? `claimrest: ${fails} failed` : 'claimrest: all passed'); process.exit(fails ? 1 : 0);
