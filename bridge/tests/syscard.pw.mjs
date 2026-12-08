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
    const mobile = width < 1000, landscape = height === 320, fallback = width === 390;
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
    if (fallback) await ctx.route('**/js/syscard-worker.js', route => route.abort());
    if (landscape) await ctx.route('**/js/syscard-worker.js', async route => {
      if (requested.length === 2) await workerGate;
      await route.continue();
    });
    await page.goto(srv.base);
    await page.locator('#practiceBtn').click();
    await page.locator('#moreBtn').click();
    await page.locator('#toolsBox [data-syscard]').click();
    const card = page.locator('.sc-box'), field = card.getByRole('searchbox');
    const entries = card.locator('.sc li:visible');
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
    await button.click();
    await field.fill('Stayman');
    C.check(await entries.count() > 0 && !(await opening.isVisible()), `${width}: search works while generating an example`);
    await field.fill('1NT balanced 15');
    await opening.locator('.sc-auc').waitFor({ timeout: 6000 });
    C.check(requested.length === 1 && /15-17|15 to 17/.test(await opening.textContent()),
      `${width}: example loads through the ${fallback ? 'fallback' : 'worker'}`);
    await button.click();
    await button.click();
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
    await again.click();
    await page.keyboard.press('Escape');
    C.check(await card.isHidden(), `${width}: the card can close during a search`);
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
