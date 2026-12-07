// Round 33 phone33 (round 34 gap34: Options and done-gap checks): a phone walkthrough with screenshots (home, practice with hint/undo/claim, hand record, 8-board match, challenge, progress, options).
//   NODE_PATH=<dir with playwright-core> node tests/walk33.pw.mjs --shots=dir [--vp=phone,land]
import { chromium, args, serve, sleep, checks } from './lib/pw.mjs';
const A = args(), VPS = (A.vp || 'phone,land').split(','), D = A.shots || '.';
const { server, base } = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const PART = { N: 'S', S: 'N', E: 'W', W: 'E' };
for (const vp of VPS) {
  const ctx = await browser.newContext({ viewport: vp === 'land' ? { width: 844, height: 390 } : { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const shot = async n => { if (A.shots) await page.screenshot({ path: `${D}/${vp}-${n}.png` }); };
  const tapEl = async el => { try { await el.tap({ timeout: 3000 }); return true; } catch (e) { return false; } };
  const tap = async sel => { const el = await page.$(sel); return el ? tapEl(el) : false; };
  const closeM = async () => { for (let i = 0; i < 3 && await page.$('#modalRoot .modal'); i++) { await page.keyboard.press('Escape'); await sleep(250); } };
  const st = () => page.evaluate(() => typeof T !== 'undefined' && T && { phase: T.phase, turn: turnSeat(T), ctrl: T.phase === 'play' && turnSeat(T) ? controllerOf(T, turnSeat(T)) : turnSeat(T), me: mySeat(T), tricks: T.play.tricks.length, decl: T.contract && T.contract.declarer, claimMe: !!(T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]), modal: !!document.querySelector('#modalRoot .modal') });
  // walk35: your turn is the seat you control (dummy's cards when you declare; none while you are dummy, the robot declarer plays yours)
  const mineOf = s => s.ctrl === s.me;
  // play the current board as a person; stop when the board is done or stopAt(s) holds
  const playOn = async (stopAt = () => false, budget = 120000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < budget) {
      const s = await st(); if (!s) { await sleep(300); continue; }
      if (s.phase === 'done' || stopAt(s)) return s;
      if (s.modal) { const b = await page.$('#modalRoot .modal button.primary'); if (b) await tapEl(b); else await page.keyboard.press('Escape'); await sleep(300); continue; }
      if (s.claimMe) { if (!(await tap('#felt [data-claim="yes"]'))) await page.evaluate(() => doAct('respond', true)); await sleep(300); continue; }
      if (!mineOf(s)) { await sleep(200); continue; }
      if (s.phase === 'auction') {
        const call = await page.evaluate(() => { const m = mySeat(T), r = botCall(T.hands[m], m, T.dealer, T.auction, T.vul); return typeof r === 'string' ? r : r && r.call || 'P'; });
        if (/^\d/.test(call)) { await tap(`#bbLevels [data-level="${call[0]}"]`); await tap(`#bbStrains [data-strain="${call.slice(1)}"]`); }
        else await tap(`#bidArea [data-call="${call}"]`);
        await sleep(120); await tap('[data-confirmcall]'); await sleep(300); continue;
      }
      const cards = await page.$$('#tableView [data-play]');
      if (!cards.length) { await sleep(200); continue; }
      const el = cards[Math.floor(Math.random() * cards.length)];
      const bb = await el.boundingBox(); if (!bb) { await sleep(200); continue; }
      await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(250);
      if (await page.evaluate(() => typeof selCard !== 'undefined' && !!selCard)) { await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(200); }
    }
    check(false, `${vp}: playOn budget`); return st();
  };
  await page.goto(base); await sleep(1200); await shot('01-home');
  await tap('#practiceBtn'); await sleep(1000); await shot('02-practice-start');
  await playOn(s => s.phase === 'auction' && s.turn === s.me); await shot('03-auction-myturn');
  if (await tap('#hintBtn')) { await sleep(800); await shot('04-hint-auction'); await closeM(); }
  // walk35: when partner declares you are dummy, with no card of your own to play or take back (Undo rightly stays
  // hidden; the 'undo tapped' failures seen in round 34): watch that board end and play the next one
  let s;
  for (let b = 0; b < 6; b++) {
    s = await playOn(s => s.phase === 'play' && mineOf(s));
    if (s.phase === 'play') break;
    await closeM(); await tap('#tableView [data-next]'); await sleep(1000);
  }
  check(s.phase === 'play' && s.decl !== PART[s.me], `${vp}: a board you declare or defend`);
  await shot('05-play-start');
  if (await tap('#hintBtn')) { await sleep(1200); await shot('06-hint-play'); await closeM(); }
  s = await playOn(s => s.phase === 'play' && s.tricks >= 2 && mineOf(s));
  await shot('07-trick2');
  const cards = await page.$$('#tableView [data-play]');
  if (cards[0]) { const bb = await cards[0].boundingBox(); await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(250); await page.touchscreen.tap(bb.x + 6, bb.y + 12); await sleep(500); }
  // gap34: a tap that did not play (sideways it sometimes missed) left nothing to undo: play the card in code then, so Undo is still checked
  if (await page.evaluate(() => document.getElementById('undoBtn').classList.contains('hidden'))) { await page.evaluate(() => { const ts = turnSeat(T), L = myLegal(T, ts); if (L.length) doAct('card', ts, L[0]); }); await sleep(500); }
  await shot('08-after-card'); const u = await tap('#undoBtn'); await sleep(800); await shot('09-after-undo'); check(u, `${vp}: undo tapped`);
  // gap34: after the undo the turn comes back to you (round 33 saw all of South's cards grey sideways)
  { let back = false; for (let i = 0; i < 30 && !back; i++) { back = await page.evaluate(() => T.phase !== 'play' || myLegal(T, turnSeat(T)).length > 0); if (!back) await sleep(200); } check(back, `${vp}: your turn after the undo`); }
  s = await playOn(s => s.phase === 'play' && s.tricks >= 10, 180000);
  await shot('10-late');
  const cr = await page.$('[data-claimrest]');
  if (cr) { await shot('11-claimrest'); await tapEl(cr); await sleep(800); await shot('12-after-claimrest'); }
  else if (await page.$('#claimBtn:not(.hidden):not([disabled])')) { await tap('#claimBtn'); await sleep(700); await shot('11-claim-dialog'); }
  s = await playOn(); await sleep(800); await shot('13-done');
  // gap34: once the board is done, no empty hand area is left under the felt (upright phones)
  if (vp === 'phone') { const gap = await page.evaluate(() => document.getElementById('playInfo').getBoundingClientRect().top - document.getElementById('felt').getBoundingClientRect().bottom); check(gap < 40, `${vp}: no gap under the felt when done (${Math.round(gap)} px)`); }
  if (await tap('#tableView [data-record]') || await tap('[data-record]')) {
    await sleep(1000); await shot('14-record');
    if (await tap('[data-pic]')) { await sleep(1500); await shot('15-image'); await page.keyboard.press('Escape'); await sleep(300); await shot('15b-after-image'); }
  } else check(false, `${vp}: no hand record button`);
  await closeM();
  await tap('#tableView [data-next]'); await sleep(1000); await shot('16-next');
  await page.evaluate(() => PracticeModes.show()); await sleep(500); await shot('17-newpractice');
  await page.check('input[value=match8]'); await tap('#pmStart'); await sleep(1200); await shot('18-match8');
  await playOn(); await sleep(800); await shot('19-match8-done');
  await page.goto(base); await sleep(1000);
  if (await tap('#chalBtn')) { await sleep(1000); await shot('20-challenge'); await closeM(); }
  if (await tap('#progBtn')) { await sleep(1500); await shot('21-progress'); await closeM(); }
  // gap34: Options is the home page's [data-options] button (#settingsBtn is the host's hidden 'Table settings' on the table toolbar)
  const opt = await tap('#home [data-options], .mast [data-options]'); await sleep(800);
  check(opt && await page.evaluate(() => /Options/.test(document.getElementById('modalRoot').innerText)), `${vp}: Options opens after Your progress`);
  await shot('22-options'); await closeM();
  check(!errs.length, `${vp}: no page errors ${errs.slice(0, 3).join(' | ')}`);
  const sx = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(sx <= 1, `${vp}: no sideways scroll (${sx})`);
  await ctx.close();
}
await browser.close(); server.close(); done();
