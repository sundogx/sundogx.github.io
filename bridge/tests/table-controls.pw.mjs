// Desktop and phone regressions for table keyboard commands, the auction, and the live region.
import { chromium, serve, checks } from './lib/pw.mjs';

const srv = await serve(), browser = await chromium.launch({ channel: 'chrome' });
const C = checks();
const countCards = page => page.evaluate(() => T.play.tricks.reduce((n, t) => n + t.cards.length, 0));
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  const errs = [];
  page.on('pageerror', err => errs.push(err.message));
  await page.goto(srv.base);
  await page.evaluate(() => {
    window.controlDeal = (seed, dealer = 'S') => {
      const t = newTable({ name: 'Controls fixture', local: true });
      t.seats = { S: { kind: 'human', id: me.id }, N: { kind: 'robot' }, E: { kind: 'robot' }, W: { kind: 'robot' } };
      t.seed = seed;
      startBoard(t);
      t.dealer = dealer;
      return t;
    };
    window.controlContract = t => {
      for (const call of ['1N', 'P', 'P', 'P']) A.call(t, turnSeat(t), call);
      return t;
    };
    for (let i = 0; i < 100; i++) {
      const t = controlContract(controlDeal('controls-play-' + i));
      for (let j = 0; j < 4; j++) {
        const seat = turnSeat(t);
        A.card(t, seat, legalPlays(t.hands, t.play, t.contract, seat)[0]);
      }
      if (controllerOf(t, turnSeat(t)) === 'S') { openTable(t); return; }
    }
    throw new Error('No test deal with South or dummy on lead');
  });
  const count = await countCards(page);
  await page.keyboard.press('ArrowRight');
  C.check(await page.evaluate(() => !!selCard && document.activeElement.dataset.play === selCard), 'ArrowRight selects and focuses a playable card');
  await page.locator('#lastTrickBtn').focus();
  await page.keyboard.press('Enter');
  C.check(await page.locator('#modalRoot .modal').isVisible() && await countCards(page) === count,
    'Enter on Last trick opens its dialog and leaves the selected card unplayed');
  await page.keyboard.press('Escape');

  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator('#sideBtn').click();
  await page.locator('#tab-auction').focus();
  await page.keyboard.press('ArrowRight');
  const chat = page.locator('#tab-chat');
  C.check(await chat.evaluate(el => el === document.activeElement && el.getAttribute('aria-selected') === 'true') &&
    await countCards(page) === count, 'ArrowRight moves between drawer tabs and leaves the hand untouched');
  await page.evaluate(() => {
    tabAuto = true;
    tabPhaseKey = T.id + ':' + T.board + ':auction';
    autoTab(T);
  });
  C.check(await page.locator('#tab-auction').evaluate(el => el === document.activeElement && el.getAttribute('aria-selected') === 'true'),
    'the automatic Auction tab selection moves focus with it');
  await page.keyboard.press('ArrowRight');
  C.check(await chat.evaluate(el => el === document.activeElement), 'the next arrow starts at the newly selected Auction tab');
  await page.keyboard.press('Escape');
  C.check(await page.locator('#sideBtn').getAttribute('aria-expanded') === 'false', 'Escape closes the drawer');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  C.check(await countCards(page) > count, 'Enter on the focused card plays it');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => {
    const t = controlDeal('controls-scroll', 'N');
    for (let i = 0; i < 18; i++) A.call(t, turnSeat(t), legalCalls(t.dealer, t.auction).find(c => bidValue(c) >= 0));
    openTable(t);
  });
  await page.waitForFunction(() => {
    const el = document.querySelector('#felt .agrid');
    return el && el.scrollTop > 0;
  });
  const scroll = await page.evaluate(async () => {
    const g = document.querySelector('#felt .agrid');
    g.scrollTop = 0;
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const el = g.querySelector('[data-ai="0"]');
    showExplain(el, el.dataset.alert);
    doAct('chat', 'Chat while reviewing the opening');
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { top: g.scrollTop, same: g === document.querySelector('#felt .agrid'), bubble: !!$('explainPop') };
  });
  C.check(scroll.top === 0 && scroll.same && scroll.bubble, 'chat preserves the auction scroll position and explanation');
  const explained = page.locator('#felt .agrid [data-ai]');
  const firstCall = explained.nth(0), nextCall = explained.nth(1);
  await page.keyboard.press('Escape');
  await firstCall.hover();
  const tooltip = page.locator('#bidTooltip');
  C.check(await tooltip.textContent() === await firstCall.getAttribute('data-alert'),
    'hovering an auction call opens its explanation');
  await tooltip.hover();
  C.check(await tooltip.isVisible(), 'the pointer can move onto the explanation to read it');
  await page.keyboard.press('Escape');
  C.check(await tooltip.isHidden(), 'Escape dismisses the hover explanation');
  await firstCall.focus();
  C.check(await tooltip.textContent() === await firstCall.getAttribute('data-alert'),
    'keyboard focus reveals the same explanation');
  await page.keyboard.press('Enter');
  await nextCall.focus();
  await page.keyboard.press('Enter');
  const bubble = page.locator('#explainPop');
  C.check(await bubble.textContent() === await nextCall.getAttribute('data-alert'),
    'keyboard activation replaces the previous call’s explanation with the newly focused call');
  await page.keyboard.press('Enter');
  C.check(await bubble.isHidden(), 'activating the same call again closes its explanation');
  await page.keyboard.press('Enter');
  const moved = await page.evaluate(() => {
    const g = document.querySelector('#felt .agrid'), before = g.scrollTop;
    g.scrollTop = g.scrollHeight;
    return g.scrollTop !== before;
  });
  await bubble.waitFor({ state: 'hidden', timeout: 3000 });
  C.check(moved, 'scrolling the auction closes a bubble anchored to the old position');
  const openedAfterFocusScroll = await page.evaluate(async () => {
    const grid = document.querySelector('#felt .agrid');
    const call = grid.querySelector('[data-ai="0"]');
    const before = grid.scrollTop;
    call.focus();
    const scrolled = grid.scrollTop !== before;
    call.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return scrolled && $('explainPop')?.textContent === call.dataset.alert;
  });
  C.check(openedAfterFocusScroll, 'focus scrolling preserves an explanation opened at the new call position');

  const spoken = await page.evaluate(() => {
    const t = controlDeal('controls-announcement', 'N');
    srAnnounce(t);
    A.call(t, 'N', '1N');
    A.call(t, 'E', '2D', 'Natural suit overcall', false);
    srAnnounce(t);
    const auction = srSay.q.join(' ');
    const privateAlert = controlDeal('controls-partner-alert', 'N');
    srAnnounce(privateAlert);
    A.call(privateAlert, 'N', '1C', 'Partner alert text', false);
    srAnnounce(privateAlert);
    const partner = srSay.q.join(' ');
    const lead = controlContract(controlDeal('controls-dummy'));
    srAnnounce(lead);
    A.card(lead, 'W', lead.hands.W[0]);
    srAnnounce(lead);
    srAnnounce(lead);
    return { auction, partner, dummy: srSay.q.join(' ') };
  });
  C.check(/North: 1 notrump\. Announced 15 to 17\./.test(spoken.auction) &&
    /East: 2 diamonds\. Alert\./.test(spoken.auction), 'the live region identifies announcements and opponent alerts');
  C.check(!/Alert/.test(spoken.partner), 'the live region keeps a human partner’s own alert private');
  C.check((spoken.dummy.match(/Play from dummy/g) || []).length === 1, 'the live region says Play from dummy once per turn');

  await page.evaluate(() => {
    const t = controlContract(controlDeal('controls-review'));
    t.oneOff = true;
    for (let i = 0; i < 52; i++) {
      const seat = turnSeat(t);
      A.card(t, seat, legalPlays(t.hands, t.play, t.contract, seat)[0]);
    }
    openTable(t);
  });
  const review = page.locator('#tableView [data-review]:visible').first();
  await review.focus();
  await page.keyboard.press('Enter');
  const replayStart = page.locator('#replayBox [data-rp="start"]');
  C.check(await replayStart.evaluate(el => el === document.activeElement), 'opening the replay focuses its Start button');
  await page.keyboard.press('Tab');
  C.check(await page.locator('#replayBox [data-rp="trickback"]').evaluate(el => el === document.activeElement),
    'Tab moves through the replay controls before the board export buttons');
  await page.keyboard.press('Escape');
  C.check(await review.evaluate(el => el === document.activeElement), 'closing the replay returns focus to the review button');
  C.check(errs.length === 0, 'no page errors ' + errs.join(' / '));
} finally {
  await browser.close();
  await srv.close();
}
C.done();
