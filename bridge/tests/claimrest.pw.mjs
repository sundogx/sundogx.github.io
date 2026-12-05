// Claim the rest (js/claimrest.js): offered at the start of a trick when every card in the hand on lead is a winner; one tap claims them all.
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
  await page.evaluate(() => startPractice(true)); await sleep(500);
  // play boards (first legal card, robots claims declined by the page's own flow) until the offer shows
  let found = false, wrong = 0;
  for (let i = 0; i < 600 && !found; i++) {
    const r = await page.evaluate(() => {
      // as play starts, South gets thirteen top cards at 7NT: after West's lead South is on lead with only winners
      if (T.phase === 'play' && !T.play.tricks.length && !T.crSet) {
        const S = ['SA', 'SK', 'SQ', 'SJ', 'HA', 'HK', 'HQ', 'HJ', 'DA', 'DK', 'DQ', 'CA', 'CK'], rest = [];
        for (const su of SUITS) for (const r of RANKS) if (!S.includes(su + r)) rest.push(su + r);
        T.hands = { S, N: rest.slice(0, 13), E: rest.slice(13, 26), W: rest.slice(26) }; T.contract = { level: 7, strain: 'N', doubled: 0, declarer: 'S' }; T.crSet = 1; render(); return 'set';
      }
      if (T.phase === 'done') { doAct('next'); return 'next'; }
      if (T.claim) { if (T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true); return 'claim'; }
      const b = document.querySelector('#felt [data-claimrest]');
      if (b) return 'offer';
      const ts = turnSeat(T); if (!ts || controllerOf(T, ts) !== mySeat(T)) return 'wait';
      if (T.phase === 'auction') { doAct('call', 'P'); return 'call'; }
      const l = myLegal(T, ts); if (!l.length) return 'wait';
      // offered must mean: the side really takes every trick left double dummy (checked here with the claim solver)
      if (ClaimRest.offered(T)) return claimHolds(T, ts, 13 - completedTricks(T.play).length) === false ? 'false-offer' : 'offer-hidden';
      doAct('card', ts, l.reduce((a, c) => rankOf(c) > rankOf(a) ? c : a)); return 'card';
    });
    if (r === 'false-offer') wrong++; if (r === 'offer') found = true; else await sleep(r === 'wait' ? 120 : 40);
  }
  check(found, `${name}: Claim the rest offered`); check(!wrong, `${name}: no offer that fails double dummy`);
  if (!found) { await ctx.close(); continue; }
  await sleep(300);
  if (shots) await page.screenshot({ path: `${shots}/claimrest-${name}.png` });
  const btn = await page.$('#felt [data-claimrest]');
  const box = await btn.boundingBox();
  check(box && box.x >= 0 && box.x + box.width <= w && box.y >= 0 && box.y + box.height <= h, `${name}: the button is on screen`);
  const before = await page.evaluate(() => ({ left: 13 - completedTricks(T.play).length, side: sideOf(controllerOf(T, turnSeat(T))), b: T.board, n: T.history.length }));
  if (mob) await btn.tap(); else await btn.click();
  await sleep(800);
  const after = await page.evaluate(() => ({ phase: T.phase, lt: !!document.querySelector('#modalRoot .modal'), last: T.history[T.history.length - 1] }));
  check(after.phase === 'done' && after.last && after.last.board === before.b, `${name}: the claim of ${before.left} was accepted and the board ended`);
  check(!after.lt, `${name}: the tap didn't open the last trick`);
  if (shots) await page.screenshot({ path: `${shots}/claimrest-${name}-done.png` });
  check(!errs.length, `${name}: no errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fails ? `claimrest: ${fails} failed` : 'claimrest: all passed'); process.exit(fails ? 1 : 0);
