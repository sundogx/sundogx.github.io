// Round 32 qa36: play practice boards as a person would (robot-suggested calls through the bidding box, cards by tap,
// a claim near the end, Next), on phone and desktop. Fails on page errors, a board that stalls, or sideways scroll.
//   NODE_PATH=<dir with playwright-core> node tests/human36.pw.mjs [--boards=3] [--vp=phone,land,desktop|both] [--shots=dir]
import { chromium, args, serve, sleep, checks } from './lib/pw.mjs';
const A = args(), BOARDS = +(A.boards || 3), VPS = (A.vp || 'both') === 'both' ? ['phone', 'desktop'] : A.vp.split(',');
const { server, base } = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const PART = { N: 'S', S: 'N', E: 'W', W: 'E' };
for (const vp of VPS) {
  const phone = vp !== 'desktop'; // phone 390x844, land 844x390 (a sideways phone)
  const ctx = await browser.newContext({ viewport: vp === 'land' ? { width: 844, height: 390 } : phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tapEl = async el => { try { if (phone) await el.tap({ timeout: 3000 }); else await el.click({ timeout: 3000 }); return true; } catch (e) { return false; } };
  const tap = async sel => { const el = await page.$(sel); return el ? tapEl(el) : false; };
  if (A.online) {
    await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
    await ctx.addInitScript(vp => localStorage.setItem('bt:me', JSON.stringify({ name: 'Human' + vp, secret: 'sekret-human36-' + vp + '-0123456789' })), vp);
    await page.goto(A.online); await sleep(800);
    await tap('#createBtn');
    await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 15000 });
    for (let i = 0; i < 6; i++) { const b = await page.$('[data-robot]'); if (!b) break; await tapEl(b); await sleep(1200); }
    check(await page.evaluate(() => ['N', 'E', 'S', 'W'].every(s => T.seats[s])), `${vp}: online table ${await page.evaluate(() => T.id)} full with three robots`);
  } else {
    await page.goto(base); await sleep(800);
    await tap('#practiceBtn'); await sleep(800);
  }
  let boards = 0, claims = 0, last = '', lastAt = Date.now();
  const t0 = Date.now();
  while (boards < BOARDS && Date.now() - t0 < 300000) {
    const s = await page.evaluate(() => T && {
      k: T.board + ':' + T.phase + ':' + T.auction.length + ':' + T.play.tricks.reduce((n, t) => n + t.cards.length, 0) + ':' + !!T.claim, phase: T.phase, turn: turnSeat(T), me: mySeat(T),
      modal: !!document.querySelector('#modalRoot .modal'), claim: !!T.claim, tricks: T.play.tricks.length,
      claimMe: !!(T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]), decl: T.contract && T.contract.declarer
    });
    if (!s) { await sleep(300); continue; }
    if (s.k !== last) { last = s.k; lastAt = Date.now(); } else if (Date.now() - lastAt > 30000) { check(false, `${vp}: board stalls at ${s.k} turn ${s.turn} modal ${s.modal}`); if (A.shots) await page.screenshot({ path: `${A.shots}/${vp}-stall.png` }); break; }
    if (s.modal) { const b = await page.$('#modalRoot .modal button.primary'); if (b) await tapEl(b); else await page.keyboard.press('Escape'); await sleep(300); continue; }
    if (s.phase === 'done') {
      boards++;
      if (A.shots) await page.screenshot({ path: `${A.shots}/${vp}-b${boards}.png` });
      if (!(await tap('#tableView [data-next]'))) await page.evaluate(() => doAct('next'));
      await sleep(800); continue;
    }
    if (s.claimMe) { if (!(await tap('#felt [data-claim="yes"]'))) await page.evaluate(() => doAct('respond', true)); await sleep(300); continue; }
    const mine = s.turn === s.me || (s.phase === 'play' && s.decl === s.me && s.turn === PART[s.me]);
    if (!mine) { await sleep(200); continue; }
    if (s.phase === 'auction') {
      const call = await page.evaluate(() => { const m = mySeat(T), r = botCall(T.hands[m], m, T.dealer, T.auction, T.vul); return typeof r === 'string' ? r : r && r.call || 'P'; });
      let ok;
      if (/^\d/.test(call)) ok = (await tap(`#bbLevels [data-level="${call[0]}"]`)) && (await tap(`#bbStrains [data-strain="${call.slice(1)}"]`));
      else ok = await tap(`#bidArea [data-call="${call}"]`);
      await sleep(120); await tap('[data-confirmcall]'); await sleep(300);
      if (!ok) check(false, `${vp}: could not tap call ${call}`);
      continue;
    }
    if (s.tricks >= 11 && s.decl === s.me && !s.claim && claims < 3 && (await page.$('#claimBtn:not(.hidden):not([disabled])'))) {
      if (await tap('#claimBtn')) { claims++; await sleep(500); continue; }
    }
    const cards = await page.$$('#tableView [data-play]');
    if (!cards.length) { await sleep(200); continue; }
    const el = cards[Math.floor(Math.random() * cards.length)];
    const bb = await el.boundingBox(); if (!bb) { await sleep(200); continue; }
    const hit = async () => { if (phone) await page.touchscreen.tap(bb.x + 6, bb.y + 12); else await page.mouse.click(bb.x + 6, bb.y + 12); }; // fan cards overlap: the visible left edge
    await hit(); await sleep(250);
    if (await page.evaluate(() => typeof selCard !== 'undefined' && !!selCard)) { await hit(); await sleep(200); }
  }
  check(boards >= BOARDS, `${vp}: ${boards} boards played to the end (claims tried ${claims})`);
  check(!errs.length, `${vp}: no page errors ${errs.slice(0, 3).join(' | ')}`);
  const sx = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  check(sx <= 1, `${vp}: no sideways scroll (${sx})`);
  await ctx.close();
}
await browser.close(); server.close(); done();
