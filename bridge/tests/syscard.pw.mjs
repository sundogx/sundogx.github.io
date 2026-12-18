// Search and example generation from the table's System card. Run with node tests/syscard.pw.mjs.
import { readFileSync } from 'node:fs';
import { chromium, serve, checks } from './lib/pw.mjs';

// Exercise current source without rebuilding shared generated assets.
const source = readFileSync(new URL('../js/card.js', import.meta.url));
const srv = await serve({ route(path, req, res) {
  if (path !== '/js/min/card.js') return false;
  res.writeHead(200, { 'content-type': 'text/javascript' });
  res.end(source);
  return true;
} });
const offlineSrv = await serve({ realConfig: true });
const browser = await chromium.launch({ channel: 'chrome' });
const C = checks();
try {
  for (const { width, height } of [{ width: 390, height: 844 }, { width: 568, height: 320 }, { width: 1280, height: 844 }]) {
    const mobile = width < 1000, landscape = height === 320, portrait = width === 390;
    const ctx = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    const page = await ctx.newPage(), errors = [];
    const requested = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('request', request => {
      if (request.url().endsWith('/js/syscard-worker.js')) requested.push(request.url());
    });
    let releaseWorker;
    const workerGate = new Promise(resolve => { releaseWorker = resolve; });
    // Exercise the sliced fallback in portrait and hold the second worker request in landscape.
    if (portrait) await ctx.route('**/js/syscard-worker.js', route => route.abort());
    if (landscape) await ctx.route('**/js/syscard-worker.js', async route => {
      if (requested.length === 2) await workerGate;
      await route.continue();
    });
    await page.goto(srv.base);
    const activate = locator => mobile ? locator.tap() : locator.click();
    const focused = locator => locator.evaluate(el => el === document.activeElement);
    const more = page.locator('#moreBtn'), openCard = page.locator('#toolsBox [data-syscard]');
    await activate(page.locator('#practiceBtn'));
    await activate(more);
    await page.evaluate(() => {
      window.cardFocusEvents = [];
      $('modalRoot').addEventListener('focusin', e => window.cardFocusEvents.push(e.target.getAttribute('aria-label') || e.target.textContent));
    });
    if (portrait) await openCard.press('Enter');
    else await activate(openCard);
    const card = page.locator('.sc-box'), field = card.getByRole('searchbox');
    const entries = card.locator('.sc li:visible');
    if (portrait) {
      const close = card.getByRole('button', { name: 'Close' });
      C.check(await focused(close), 'portrait: keyboard opening starts at Close');
      C.check(await page.evaluate(() => window.cardFocusEvents.join() === 'Close'), 'portrait: opening moves focus only once');
      await page.keyboard.press('Tab');
      await page.keyboard.type('Stayman');
      const matches = await entries.allTextContents();
      C.check(await focused(field) && await field.inputValue() === 'Stayman' &&
        matches.length > 0 && matches.every(text => /Stayman/i.test(text)),
        'portrait: the first Tab reaches search and typing filters to Stayman');
      await page.keyboard.press('Escape');
      C.check(await card.isHidden() && await focused(more), 'portrait: Escape returns keyboard focus to More');
      await more.tap();
      await openCard.tap();
      await field.tap();
    }
    const all = await entries.count();
    await field.fill('2♣');
    const clubEntries = await entries.allTextContents();
    await field.fill('2 clubs');
    C.check(clubEntries.length > 0 && clubEntries.length < all &&
      JSON.stringify(await entries.allTextContents()) === JSON.stringify(clubEntries), `${width}: suit glyph and words match the same rows`);
    await field.fill('no such convention zz');
    C.check(await entries.count() === 0 && await card.locator('#scMatches').textContent() === 'No matching entries',
      `${width}: empty result is announced`);
    await field.clear();
    C.check(await entries.count() === all, `${width}: clearing shows all entries`);

    await field.fill('1 no-trump balanced 15');
    const noTrumpEntries = await entries.allTextContents();
    await field.fill('1NT balanced 15');
    C.check(noTrumpEntries.length === 1 && noTrumpEntries[0] === (await entries.allTextContents())[0],
      `${width}: no-trump and NT find the same opening`);
    const opening = entries.filter({ hasText: /^1NT: 15-17 balanced/ });
    const button = opening.getByRole('button', { name: 'Example' });
    await activate(button);
    await field.fill('Stayman');
    C.check(await entries.count() > 0 && !(await opening.isVisible()), `${width}: search works while generating an example`);
    await field.fill('1NT balanced 15');
    await opening.locator('.sc-auc').waitFor({ timeout: 6000 });
    C.check(requested.length === 1 && /15-17|15 to 17/.test(await opening.textContent()),
      `${width}: example loads through the ${portrait ? 'fallback' : 'worker'}`);
    await activate(button);
    await activate(button);
    C.check(await opening.locator('.sc-auc').isVisible() && requested.length === 1,
      `${width}: reopening keeps the existing example`);
    const again = opening.getByRole('button', { name: 'Another' });
    if (landscape) {
      const scrollTop = () => card.evaluate(el => el.scrollTop);
      await again.scrollIntoViewIfNeeded();
      const before = await scrollTop();
      try {
        await again.tap();
        await opening.getByRole('status').waitFor();
        C.check(before > 0 && await scrollTop() === before && await opening.locator('.sc-auc').isVisible(),
          'landscape: Another keeps the current example and scroll position while dealing');
      } finally {
        releaseWorker();
      }
      await opening.getByRole('status').waitFor({ state: 'hidden' });
      C.check(requested.length === 2 && await scrollTop() === before && await again.evaluate(el => {
        const button = el.getBoundingClientRect(), dialog = el.closest('.sc-box').getBoundingClientRect();
        return button.top >= dialog.top && button.bottom <= dialog.bottom;
      }), 'landscape: Another stays in view when the new example arrives');
    }
    if (!mobile) {
      // Hold desktop requests so cancellation, no-result replies and focus changes are explicit.
      await page.evaluate(() => {
        const RealWorker = window.Worker;
        window.heldSyscardWorkers = [];
        window.Worker = function (url, options) {
          if (url !== 'js/syscard-worker.js') return new RealWorker(url, options);
          const worker = { postMessage() {}, terminate() { this.terminated = true; } };
          window.heldSyscardWorkers.push(worker);
          return worker;
        };
      });
      const finish = data => page.evaluate(data => window.heldSyscardWorkers.at(-1).onmessage({ data }), data);
      const stopped = () => page.evaluate(() => window.heldSyscardWorkers.map(worker => !!worker.terminated));
      await again.press('Enter');
      await finish(null);
      const retry = opening.getByRole('button', { name: 'Try again' });
      C.check(await retry.isVisible() && await focused(retry), 'desktop: a no-result reply moves focus from Another to Try again');

      await retry.press('Enter');
      await field.fill('Stayman');
      await finish({
        hand: ['SA', 'SK', 'S9', 'S8', 'HA', 'HJ', 'H7', 'DK', 'D6', 'D4', 'CQ', 'C5', 'C2'],
        seat: 'N', auction: [{ by: 'N', call: '1N' }], alert: '15-17 balanced',
      });
      C.check(!(await opening.isVisible()) && await focused(field), 'desktop: a reply to a filtered-out row leaves focus in search');
      await field.fill('1NT balanced 15');
      const output = opening.locator('.sc-out');
      const shown = await output.innerHTML();
      C.check(await again.isVisible() && await opening.locator('.sc-auc').isVisible(), 'desktop: showing the row again reveals the completed retry');

      await again.press('Enter');
      C.check(await again.getAttribute('aria-disabled') === 'true' && await opening.getByRole('status').isVisible(),
        'desktop: Another is marked pending while the request runs');
      await button.press('Enter');
      C.check(await button.getAttribute('aria-expanded') === 'false' && !(await output.isVisible()) && (await stopped())[2],
        'desktop: collapsing the example terminates the pending Another');
      await button.press('Enter');
      C.check(await output.innerHTML() === shown && (await stopped()).length === 3 && await focused(button),
        'desktop: reopening a canceled Another shows the same example without replacing focus or starting another request');

      await field.fill('2NT balanced 20');
      const other = entries.filter({ hasText: /^2NT: 20-21 balanced/ }).getByRole('button', { name: 'Example' });
      await other.press('Enter');
    } else {
      await again.tap();
    }
    await page.keyboard.press('Escape');
    C.check(await card.isHidden(), `${width}: the card can close during example generation`);
    if (!mobile) C.check(await page.evaluate(() => window.heldSyscardWorkers.at(-1).terminated && document.activeElement.id === 'moreBtn'),
      'desktop: Escape stops the pending request and returns keyboard focus to More');
    C.check(errors.length === 0, `${width}: no page errors ${errors.join(' / ')}`);
    await ctx.close();
  }
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 844 } });
  await ctx.route(/workers\.dev\//, route => route.abort());
  const page = await ctx.newPage();
  await page.goto(offlineSrv.base);
  await page.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 20000 });
  await ctx.setOffline(true);
  await page.locator('#practiceBtn').click();
  await page.locator('#moreBtn').click();
  await page.locator('#toolsBox [data-syscard]').click();
  const card = page.locator('.sc-box'), field = card.getByRole('searchbox');
  await field.fill('1NT balanced 15');
  const opening = card.locator('.sc li:visible').filter({ hasText: /^1NT: 15-17 balanced/ });
  // Rule out a quiet fallback masking a missing precached worker during the offline check.
  await page.evaluate(() => { syscardExample = () => { throw new Error('Fallback disabled for this test'); }; });
  await opening.getByRole('button', { name: 'Example' }).click();
  await opening.locator('.sc-auc').waitFor({ timeout: 6000 });
  C.check(await opening.locator('.sc-auc').isVisible(), 'the precached worker generates an example offline');
  await ctx.close();
} finally {
  await browser.close();
  await srv.close();
  await offlineSrv.close();
}
C.done();
