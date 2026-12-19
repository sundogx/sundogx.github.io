// Keyboard focus between your turns (round 44): after a call or a card played from the keyboard the focus waits on the
// bidding box or your hand (out of the Tab order, no ring) instead of the page body, where Tab started again from the
// top; in your next turn the call (Pass) or a legal card takes it again (a11y25). A tap leaves the focus alone (phones).
//   NODE_PATH=<dir with playwright-core> node tests/focuspark.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
const ae = page => page.evaluate(() => { const a = document.activeElement; return a === document.body ? 'body' : a.id ? '#' + a.id : a.dataset.call ? 'call ' + a.dataset.call : a.dataset.play ? 'card' : a.tagName; });
const until = async (page, fn, ms = 15000) => { for (let i = 0; i < ms / 50; i++) { if (await page.evaluate(fn)) return true; await sleep(50); } return false; };
for (const touch of [false, true]) {
  const tag = touch ? '390x844 touch' : '1280x800 keyboard';
  const ctx = await browser.newContext(touch ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(800);
  await page.evaluate(() => { Prefs.confirmBid = false; Prefs.confirmCard = false; startPractice(true); });
  // one hand: the robots' calls and cards come at once, with no robot claim
  await until(page, () => T.phase === 'auction' && isMyTurn(T));
  if (touch) await page.tap('#bidArea [data-call="P"]'); else { await page.focus('#bidArea [data-call="P"]'); await page.keyboard.press('Enter'); }
  await sleep(30);
  const a1 = await ae(page), mine1 = await page.evaluate(() => isMyTurn(T));
  if (!touch) check(a1 === '#bidArea' || mine1, `${tag}: after the call the focus waits on the bidding box (${a1})`);
  else check(a1 !== '#bidArea' && a1 !== '#myHand', `${tag}: a tap leaves the focus alone (${a1})`);
  if (!touch) {
    if (await until(page, () => T.phase === 'auction' && isMyTurn(T), 6000)) { const a = await ae(page); check(a === 'call P', `${tag}: in your next turn Pass has it again (${a})`); await page.keyboard.press('Enter'); }
    // the play: until your turn, then a card from the keyboard
    await page.evaluate(() => act(s => { if (s.phase === 'auction') { s.contract = { level: 2, strain: 'S', declarer: 'W', doubled: 0 }; s.phase = 'play'; s.play = { tricks: [] }; } }));
    if (await until(page, () => T.phase === 'play' && isMyTurn(T))) {
      const a = await ae(page); check(a === 'card', `${tag}: your turn to play: a legal card has the focus (${a})`);
      await page.keyboard.press('Enter'); await sleep(30);
      const b = await ae(page), mine = await page.evaluate(() => isMyTurn(T));
      check(b === '#myHand' || mine, `${tag}: after the card the focus waits on your hand (${b})`);
      const ring = await page.evaluate(() => getComputedStyle($('myHand')).outlineStyle);
      check(ring === 'none', `${tag}: no ring around the whole hand (${ring})`);
      check(await until(page, () => T.phase === 'play' && isMyTurn(T)) && await ae(page) === 'card', `${tag}: in your next turn a card has it again`);
    } else check(false, `${tag}: your turn to play came`);
  }
  check(!errs.length, `${tag}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
