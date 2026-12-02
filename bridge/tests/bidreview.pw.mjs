// Your bidding against the robots' (js/bidreview.js) in real Chrome, phone (390 px) and desktop (1280 px), light and dark.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/bidreview.pw.mjs [--shots=<dir>] [--headed]
// A practice table's board where South's first call differs from the robots': the hand record has the folded section
// with "1 of your n calls differs"; opened (by keyboard), each call is listed with the robots' call and meaning, the
// differing row says what the robots reach double dummy once the analysis is in; the open state is kept; a History
// board (Stats.record's stand-in table) gets the section for its own seat; a board you did not bid in has none; this
// table's turned-round board reviews North's calls; a Just declare board has none;
// no sideways scroll, no page errors.
import { chromium, serve, args, checks, sleep } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const [vp, scheme] of [['phone', 'light'], ['desktop', 'light'], ['desktop', 'dark']]) {
  const phone = vp === 'phone', W = phone ? 390 : 1280;
  console.log(`-- ${W} px ${scheme}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof BidReview !== 'undefined');
  await page.evaluate(() => localStorage.removeItem('bridge-brv-open'));
  await page.click('#practiceBtn');
  await page.waitForFunction(() => T && T.local && T.hands && T.hands.S.length === 13);
  // a finished board in this table's results: South's first call is not the robots'
  const info = await page.evaluate(() => {
    for (let k = 0; k < 200; k++) {
      const hands = deal(), dealer = 'N', vul = 'None', au = []; let changed = false;
      while (!auctionOver(au)) {
        const s = auctionTurn(dealer, au), r = botCall(hands[s], s, dealer, au, vul);
        let call = r.call;
        if (s === 'S' && !changed) { changed = true; call = r.call === 'P' ? (legalCalls(dealer, au).includes('1N') ? '1N' : legalCalls(dealer, au).find(c => /^[1-5]/.test(c))) : 'P'; }
        au.push(r.alert && call === r.call ? { by: s, call, alert: r.alert } : { by: s, call });
      }
      const c = finalContract(au); if (!c) continue;
      const n = au.filter(a => a.by === 'S').length; if (n < 2) continue;
      T.history.push({ board: 90 + T.history.length, hands, dealer, vul, auction: au, contract: c, declTricks: 6 + c.level, scoreNS: scoreNS(c, 6 + c.level, vul), tricks: [] });
      requestDD(hands);
      return { i: T.history.length - 1, n };
    }
    return null;
  });
  check(!!info, 'a board with your calls made');
  await page.evaluate(i => showRecord(i), info.i);
  await page.waitForSelector('#brvBox');
  check(await page.evaluate(() => !document.getElementById('brvBox').open), 'the section is folded at first');
  const sum = await page.textContent('#brvBox summary');
  check(new RegExp(`1 of your ${info.n} calls differs`).test(sum), `summary counts the difference (${sum.trim()})`);
  // open it by keyboard
  await page.focus('#brvBox summary'); await page.keyboard.press('Enter');
  check(await page.evaluate(() => document.getElementById('brvBox').open), 'opens with Enter');
  await page.waitForFunction(() => document.querySelectorAll('#brvBody tr').length > 1, null, { timeout: 3000 }).catch(() => { }); // drawn on the toggle event
  check(await page.evaluate(n => document.querySelectorAll('#brvBody tr').length === n + 1 && document.querySelectorAll('#brvBody tr.bp-diff').length === 1, info.n), 'a row per call, one marked different');
  await page.waitForFunction(() => /double dummy/.test(document.querySelector('#brvBody tr.bp-diff').textContent), null, { timeout: 15000 });
  const txt = await page.textContent('#brvBody tr.bp-diff');
  check(/From there (they reach|the board is passed out)/.test(txt) && /IMP|the same as/.test(txt), `the different call: what the robots reach, double dummy (${txt.replace(/\s+/g, ' ').trim().slice(0, 140)})`);
  check(await page.evaluate(() => localStorage.getItem('bridge-brv-open') === '1'), 'open state kept');
  check(await overflow() <= 0, 'no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-bidreview.png`), fullPage: false });
  await page.evaluate(() => { const el = document.getElementById('brvBox'); el.scrollIntoView(); });
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-bidreview2.png`) });
  await page.keyboard.press('Escape');
  // reopened: open at once (kept)
  await page.evaluate(i => showRecord(i), info.i);
  check(await page.evaluate(() => document.getElementById('brvBox').open && document.querySelectorAll('#brvBody tr').length > 1), 'reopened: open, drawn');
  await page.keyboard.press('Escape');
  // a board you only watched (no calls by your seat): no section
  await page.evaluate(i => { const h = structuredClone(T.history[i]); h.auction = h.auction.map(a => a.by === 'S' ? { ...a, by: 'X' } : a); T.history.push(h); showRecord(T.history.length - 1); }, info.i);
  check(await page.evaluate(() => !document.getElementById('brvBox')), 'no calls of yours: no section');
  await page.keyboard.press('Escape');
  // this table's board turned round (Rotate so I'm declarer): your calls are North's in the record
  await page.evaluate(i => { T.rotated = T.history[i].board; showRecord(i); }, info.i);
  check(await page.evaluate(i => document.querySelectorAll('#brvBody tr').length === T.history[i].auction.filter(a => a.by === 'N').length + 1, info.i), 'turned-round board: North\'s calls (yours) reviewed');
  await page.keyboard.press('Escape');
  // the robots bid your hand (Just declare / Just defend): no section
  await page.evaluate(i => { T.rotated = false; T.just = { board: T.history[i].board, mode: 'declare' }; showRecord(i); }, info.i);
  check(await page.evaluate(() => !document.getElementById('brvBox')), 'Just declare board: no section');
  await page.evaluate(() => { T.just = null; });
  await page.keyboard.press('Escape');
  // a History board, drawn with Stats' stand-in table, for its own seat (East here)
  await page.evaluate(i => { const h = T.history[i]; Stats.list.push({ id: 'brvtest', h, seat: 'E', mode: 'practice', table: 'Test' }); Stats.record('brvtest'); }, info.i);
  await page.waitForSelector('#brvBox');
  check(await page.evaluate(() => { const n = T.history[T.history.length - 2].auction.filter(a => a.by === 'E').length; return document.querySelectorAll('#brvBody tr').length === n + 1; }), 'History board: rows for that board\'s seat');
  check(errs.length === 0, `no page errors (${errs.join(' | ')})`);
  await ctx.close();
}
await browser.close(); await srv.close();
done();
