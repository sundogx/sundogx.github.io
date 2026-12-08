// Verify the bottom bidding box on a temporary private table with three robots.
// Default to a local Wrangler instance. Pass the deployed URL for a release smoke test.
import assert from 'node:assert/strict';
import { chromium } from './lib/pw.mjs';

const url = new URL(process.argv[2] || 'http://localhost:8954/');
const local = ['localhost', '127.0.0.1'].includes(url.hostname);
const browser = await chromium.launch({ channel: 'chrome' });
const context = await browser.newContext({ viewport: { width: 1280, height: 850 }, serviceWorkers: 'block' });
if (local) await context.route('**/config.js', route => route.fulfill({ contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
const page = await context.newPage();
const errors = [];
let opened = false;
page.on('pageerror', error => errors.push(error.message));
try {
  await page.goto(url.href);
  await page.locator('#nameInput').fill('Bridge hover test');
  await page.locator('#tableName').fill('Private hover smoke test');
  await page.getByText('More options', { exact: true }).click();
  await page.locator('#privateChk').check();
  await page.locator('#createBtn').click();
  await page.waitForFunction(() => T?.private && !T.local && mySeat(T) === 'S');
  opened = true;
  for (const seat of ['N', 'E', 'W']) {
    await page.evaluate(seat => doAct('robot', seat), seat);
    await page.waitForFunction(seat => T.seats[seat]?.kind === 'robot', seat);
  }
  await page.waitForFunction(() => T.phase === 'auction' && turnSeat(T) === 'S');
  const callsBefore = await page.evaluate(() => T.auction.length);
  await page.locator('#bbLevels button:enabled').first().click();
  const candidate = page.locator('#bbStrains button:enabled').first();
  await candidate.hover();
  const tooltip = page.locator('#bidTooltip');
  await tooltip.waitFor({ state: 'visible', timeout: 4000 });
  const meaning = await tooltip.textContent();
  assert.ok(meaning.trim());
  assert.doesNotMatch(meaning, /^Your robot partner reads this as/i);
  assert.equal(await candidate.getAttribute('aria-description'), meaning);
  assert.equal(await page.evaluate(() => T.auction.length), callsBefore);
  await page.keyboard.press('Escape');
  await tooltip.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
  console.log(`Online bid hover shows ${JSON.stringify(meaning)} without submitting the call.`);
} finally {
  try {
    if (opened) {
      await page.evaluate(() => doAct('close'));
      await page.waitForFunction(() => !T);
    }
  } finally { await browser.close(); }
}
