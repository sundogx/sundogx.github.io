// round 32 ux33: match summary -> a board's hand record -> "‹ Match" -> summary again (click and keyboard)
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/m8back33.pw.mjs
import { chromium, args, serve, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
for (const [name, w, h] of [['phone', 390, 844], ['desk', 1280, 800]]) {
  const mob = name === 'phone';
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mob, hasTouch: mob, serviceWorkers: 'block' });
  await ctx.addInitScript(() => localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })));
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => { PracticeModes.pending = { score: 'match8' }; try { startPractice(true); } finally { PracticeModes.pending = null; } }); await sleep(500);
  // finish one board fast: everybody passes
  for (let i = 0; i < 800; i++) {
    const s = await page.evaluate(() => T.phase); if (s === 'done') break;
    await page.evaluate(() => { if (T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) return doAct('respond', true); const ts = turnSeat(T); if (ts && controllerOf(T, ts) === mySeat(T)) { if (T.phase === 'auction') doAct('call', 'P'); else { const l = myLegal(T, ts); if (l.length) doAct('card', ts, l[0]); } } });
    await sleep(150);
  }
  await page.evaluate(() => Match8.summary()); await sleep(300);
  const row = await page.$('#modalRoot tr[data-m8rec]');
  if (mob) await row.tap(); else await row.click();
  await sleep(400);
  const bk = await page.$('#modalRoot .m8back [data-m8sum]');
  check(!!bk && await page.evaluate(() => !!document.querySelector('#modalRoot #ddBox')), `${name}: the record from the summary has ‹ Match`);
  if (bk) { if (mob) await bk.tap(); else await bk.click(); await sleep(300); }
  check(await page.evaluate(() => !!document.querySelector('#modalRoot tr[data-m8rec]')), `${name}: ‹ Match goes back to the summary`);
  // keyboard
  await page.focus('#modalRoot tr[data-m8rec]'); await page.keyboard.press('Enter'); await sleep(400);
  check(await page.evaluate(() => !!document.querySelector('#modalRoot .m8back')), `${name}: Enter on a summary row: the record has ‹ Match`);
  // a record opened from the table (not the summary) has none
  await page.evaluate(() => { closeModal(); showRecord(T.history.length - 1); }); await sleep(300);
  check(await page.evaluate(() => !document.querySelector('#modalRoot .m8back')), `${name}: a record from the table has no ‹ Match`);
  check(!errs.length, `${name}: no errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fails ? `m8back: ${fails} failed` : 'm8back: all passed'); process.exit(fails ? 1 : 0);
