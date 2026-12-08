// The practice screens index.html loads after the home page (feature: perf15): a tap on their button before the file
// has arrived still opens the screen once it has, exactly once. Each file is held back 2 s by the test server.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/lazyload.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const LATE = /\/js\/min\/(card|flashcards|counting|scoring|defence|declarer|explorer|bidpractice|conventions|progress|bidreview)\.js$/;
const srv = await serve({ delay: p => LATE.test(p) ? 2000 : 0 }), BASE = srv.base;
const browser = await chromium.launch({ channel: 'chrome' });
const C = checks(), { check } = C;
for (const [btn, id, fn, state] of [['countingBtn', 'counting', 'startCounting', 'CT'], ['scoringBtn', 'scoring', 'startScoring', 'SQ'], ['defenceBtn', 'defence', 'startDefence', 'DF'], ['declarerBtn', 'declarer', 'startDeclarer', 'DC'], ['flashBtn', 'flashcards', 'startFlashcards', 'FC']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(f => typeof window[f] !== 'function', fn), `${id}: not loaded yet at DOMContentLoaded`);
  await page.evaluate(b => document.getElementById(b).click(), btn);
  await page.waitForFunction(i => { const e = document.getElementById(i); return e && !e.classList.contains('hidden'); }, id, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(i => { const e = document.getElementById(i); return !!e && !e.classList.contains('hidden') && document.getElementById('home').classList.contains('hidden'); }, id), `${id}: an early tap opens it once loaded`);
  check(await page.evaluate(s => eval(`typeof ${s} !== 'undefined' && ${s}.on`), state), `${id}: running`);
  await page.waitForLoadState('load'); await sleep(300);
  check(!errs.length, `${id}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// round 29: conventions.js, bidreview.js and progress.js load after the load event (each held back 2 s here too): the
// load event doesn't wait for them, the home count is there at DOMContentLoaded (js/stats.js), an early tap on
// Conventions or Your progress loads that file at once and opens it once
for (const [btn, check1, name] of [['convBtn', () => typeof BP !== 'undefined' && BP.on && !!BP.conv, 'conventions'], ['progBtn', () => !!document.querySelector('.pgbox'), 'progress']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [], asked = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('request', r => { const m = /js\/min\/(conventions|progress|bidreview)\.js/.exec(r.url()); if (m) asked.push(m[1]); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(() => /^\d+\/\d+$/.test(document.querySelector('#progBtn .pc-n').textContent)), `${name}: home count filled at DOMContentLoaded (${await page.evaluate(() => document.querySelector('#progBtn .pc-n').textContent)})`);
  check(!asked.length, `${name}: the three late files not asked for before the tap (${asked.join(',')})`);
  await page.evaluate(b => document.getElementById(b).click(), btn);
  await sleep(100);
  check(asked.length === 1 && asked[0] === name, `${name}: the tap asks for its file at once (${asked.join(',')})`);
  await page.waitForFunction(check1, null, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(check1), `${name}: an early tap opens it once loaded`);
  await page.waitForLoadState('load'); await sleep(2600);
  check(await page.evaluate(() => typeof Conv !== 'undefined' && typeof BidReview !== 'undefined' && typeof Progress !== 'undefined'), `${name}: all three loaded after the load event`);
  check(!errs.length, `${name}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  const counting = page.locator('#countingBtn');
  await counting.press('Enter');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => typeof startCounting === 'function');
  await sleep(50);
  check(await page.locator('#home').isVisible(), 'Escape cancels an early request to open Counting');
  await counting.click({ timeout: 3000 }).catch(() => { });
  check(await page.locator('#counting').isVisible(), 'Counting can still open normally after the cancelled request');
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => showOptions());
  await page.locator('#modalRoot [data-syscard]').click();
  await page.locator('#modalRoot .modal').click({ position: { x: 2, y: 2 } });
  await page.waitForFunction(() => typeof showSystemCard === 'function');
  await sleep(50);
  check(await page.locator('#modalRoot .modal').count() === 0, 'dismissing Options keeps a late System Card from reopening it');
  await ctx.close();
}
{
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  const page = await ctx.newPage();
  await ctx.route('**/js/min/progress.js', route => route.abort('connectionreset'), { times: 1 });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.locator('#progBtn').click();
  const retry = page.getByText('Could not load that screen. Choose it again to retry.', { exact: true });
  await retry.waitFor({ timeout: 4000 }).catch(() => { });
  check(await retry.isVisible(), 'a failed request gives feedback when the user asked to open the screen');
  if (!(await page.locator('.pgbox').isVisible())) await page.locator('#progBtn').click({ timeout: 3000 }).catch(() => { });
  await page.locator('.pgbox').waitFor({ timeout: 6000 }).catch(() => { });
  check(await page.locator('.pgbox').isVisible(), 'tapping the action again opens Your progress');
  await ctx.close();
}
// round 38: Bidding practice (home) and the Bidding explorer (the table's tools) load on first tap too; the bx* screen
// helpers they share stay in js/bx.js, loaded with the page
for (const [name, open, sel, id, on] of [['bidpractice', null, '#bidPracticeBtn', 'bidPractice', 'BP'], ['explorer', () => startPractice(false), '[data-explorer]', 'explorer', 'EX']]) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  check(await page.evaluate(() => typeof bxOpenScreen === 'function' && typeof bxHideScreens === 'function'), `${name}: the bx helpers are there at DOMContentLoaded`);
  if (open) { await page.waitForFunction(() => typeof startPractice === 'function'); await page.evaluate(open); await page.locator('#tableView').waitFor(); }
  const early = await page.evaluate(n => typeof window[n] !== 'function', name === 'explorer' ? 'startExplorer' : 'startBidPractice');
  await page.evaluate(s => document.querySelector(s).click(), sel);
  await page.waitForFunction(i => { const e = document.getElementById(i); return e && !e.classList.contains('hidden'); }, id, { timeout: 15000 }).catch(() => { });
  check(early && await page.evaluate(([i, s]) => !!document.getElementById(i) && !document.getElementById(i).classList.contains('hidden') && eval(s).on, [id, on]), `${name}: an early tap opens it once loaded (not loaded at the tap: ${early})`);
  await page.waitForLoadState('load'); await sleep(2600);
  check(!errs.length, `${name}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
// conventions.js wraps Bidding practice's functions whichever of the two files runs first: here bidpractice.js last
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await ctx.route('**/js/min/bidpractice.js', async route => { await sleep(3000); route.continue(); });
  await page.goto(BASE, { waitUntil: 'domcontentloaded' });
  await page.evaluate(() => document.getElementById('convBtn').click());
  await page.waitForFunction(() => typeof BP !== 'undefined' && BP.on && !!BP.conv, null, { timeout: 15000 }).catch(() => { });
  check(await page.evaluate(() => typeof BP !== 'undefined' && BP.on && !!BP.conv && Conv.hooked && /Conv\.settle/.test(String(bpNext))), 'Conventions opens and wraps Bidding practice when bidpractice.js runs last');
  check(!errs.length, `conventions first: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); await srv.close();
C.done();
