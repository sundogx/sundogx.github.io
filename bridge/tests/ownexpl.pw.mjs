// Own calls with a robot partner: candidate previews and auction explanations use the same 2/1 meaning.
//   node tests/ownexpl.pw.mjs
import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
const A = args();
const srv = await serve(), BASE = srv.base;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const C = checks(), { check } = C;
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, serviceWorkers: 'block' });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
await page.goto(BASE); await sleep(600);
await page.evaluate(() => { Prefs.confirmBid = true; Prefs.speed = 'fast'; });
await page.click('#practiceBtn');
let mine = 0;
let firstPreview;
for (let k = 0; k < 120 && mine < 3; k++) {
  await sleep(250);
  const s = await page.evaluate(() => T && { phase: T.phase, turn: turnSeat(T), n: T.auction.length });
  if (!s || s.phase !== 'auction') { if (s && s.phase !== 'auction' && mine) break; continue; }
  if (s.turn !== 'S') continue;
  if (mine === 0) {
    await page.locator('#bbLevels [data-level]:enabled').first().tap();
    const strain = page.locator('#bidArea [data-strain]:enabled').first();
    firstPreview = await strain.getAttribute('data-bid-preview');
    check(!!firstPreview?.trim(), 'a legal strain has a hover explanation');
    const stable = await page.evaluate(() => {
      const buttons = [...$('bidArea').querySelectorAll('button')];
      for (let i = 0; i < 50; i++) renderBidBox();
      return [...$('bidArea').querySelectorAll('button')].every((button, i) => button === buttons[i]);
    });
    check(stable, 'unchanged redraws keep the bidding controls in place');
    const { online, restricted } = await page.evaluate(() => {
      const seat = mySeat(T), partner = partnerOf(seat);
      const legal = legalCalls(T.dealer, T.auction), bid = legal.find(c => bidValue(c) >= 0);
      const variants = [
        { ...T, challenge: {} },
        { ...T, seats: { ...T.seats, [partner]: { kind: 'human' } } },
      ];
      const online = bidPreview({ ...T, local: false }, seat, legal)(bid);
      const restricted = variants.map(table => bidPreview(table, seat, legal)(bid));
      localStorage.setItem('bridge-ben', '1');
      try { restricted.push(bidPreview(T, seat, legal)(bid)); }
      finally { localStorage.removeItem('bridge-ben'); }
      return { online, restricted };
    });
    check(online === firstPreview, 'the online bidding box uses the same meaning with a built-in robot partner');
    check(restricted.every(text => text === ''), 'preview is disabled in challenges and with human or BEN partners');
    await strain.tap();
    check(await page.locator('#bbMeaning').isVisible() &&
      await page.locator('#bbMeaning').textContent() === firstPreview, 'selected bid shows its meaning at phone width');
    check(await page.evaluate(() => {
      const box = $('bbChoice').getBoundingClientRect();
      return box.top >= -1 && box.bottom <= innerHeight + 1;
    }), 'the meaning and confirmation buttons are both in the phone viewport after selection');
    check(await page.evaluate(() => T.auction.length) === s.n, 'preview leaves the auction unchanged');
    const confirm = page.locator('[data-confirmcall]');
    check(await confirm.evaluate(el => document.activeElement === el), 'selecting a bid focuses confirmation');
    await page.setViewportSize({ width: 844, height: 390 });
    const rotationKeepsChoice = await page.waitForFunction(() => {
      const box = $('bbChoice').getBoundingClientRect();
      return box.top >= -1 && box.bottom <= innerHeight + 1 && document.activeElement?.dataset.confirmcall === '1';
    }, null, { timeout: 2500 }).then(() => true, () => false);
    check(rotationKeepsChoice, 'phone rotation keeps the pending bid explanation and confirmation in view');
    await page.setViewportSize({ width: 390, height: 844 });
    const more = page.locator('#moreBtn');
    await more.focus();
    await page.keyboard.press('Enter');
    check(await more.getAttribute('aria-expanded') === 'true' && await page.evaluate(() => T.auction.length) === s.n,
      'Enter on More opens its menu without submitting the pending bid');
    await page.keyboard.press('Enter');
    const cancel = page.locator('[data-cancelcall]');
    await cancel.focus();
    await page.evaluate(() => renderBidBox());
    check(await cancel.evaluate(el => el === document.activeElement), 'a redraw keeps focus on Cancel');
    await page.keyboard.press('Enter');
    check(await page.locator('#bbMeaning').isHidden() && await page.evaluate(() => T.auction.length) === s.n,
      'keyboard activation of Cancel hides the preview and keeps the bid unsubmitted');
    check(await strain.evaluate(el => document.activeElement === el), 'Cancel returns focus to the selected strain');
    await page.keyboard.down('Enter');
    await page.keyboard.down('Enter');
    await page.keyboard.up('Enter');
    check(await confirm.isVisible() && await page.evaluate(() => T.auction.length) === s.n,
      'holding Enter selects the strain and leaves the bid unsubmitted');
    await page.evaluate(() => {
      // A replacement deal can have the same board number and auction.
      T.boardStart += 1;
      renderBidBox();
    });
    check(await confirm.isHidden(), 'a replacement deal invalidates an unsubmitted bid');
    await strain.tap();
    await page.locator('#alertChk').check();
    await page.locator('#alertText').fill('My own alert text');
  } else { await page.click('#bidArea [data-call="P"]').catch(() => { }); await sleep(150); }
  await page.locator('[data-confirmcall]').press('Enter', { timeout: 1500 }).catch(() => { });
  mine++;
}
await sleep(400);
const cells = await page.evaluate(() => { const out = []; T.auction.forEach((a, i) => { if (a.by !== 'S') return; const c = document.querySelector(`#pane-auction .agrid [data-ai="${i}"]`) || document.querySelector(`.agrid [data-ai="${i}"]`); out.push({ call: a.call, t: c?.dataset.alert ?? null }); }); return out; });
console.log(JSON.stringify(cells));
const bid = cells.find(c => /^[1-7]/.test(c.call));
check(bid && bid.t, `South's bid ${bid && bid.call} is explained: ${bid && bid.t}`);
check(firstPreview && bid?.t === firstPreview, 'the posted call shows the same system meaning even with a self-alert');
const own = await page.evaluate(() => {
  const i = T.auction.findIndex(a => a.by === 'S' && bidValue(a.call) >= 0);
  const meanings = [...document.querySelectorAll(`.agrid [data-ai="${i}"]`)].map(el => el.dataset.alert);
  const opponentView = new DOMParser().parseFromString(auctionGridHTML(T, T.auction, T.dealer, T.vul, 'E'), 'text/html');
  const opponent = opponentView.querySelector(`[data-ai="${i}"]`);
  return { meanings, opponent: opponent?.dataset.alert };
});
check(own.meanings.length > 0 && own.meanings.every(text => text === firstPreview) && own.opponent === 'Alert: My own alert text',
  'only South sees the system meaning while opponents see the typed alert');
check(!errs.length, 'no page errors ' + errs.join(' / '));
await browser.close(); await srv.close(); process.exit(C.done() ? 1 : 0);
