// Bidding practice review and bid confirmation in Chrome at phone and desktop sizes.
//   NODE_PATH="$(cat /tmp/bridge-tools-active)/browser/node_modules" node tests/bidpractice.pw.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chromium, serve } from './lib/pw.mjs';

// Exercise current source without rebuilding shared generated assets.
const sources = Object.fromEntries(['analysis', 'bidpractice'].map(name =>
  [`/js/min/${name}.js`, readFileSync(new URL(`../js/${name}.js`, import.meta.url))]));
const srv = await serve({ route(path, req, res) {
  if (!sources[path]) return false;
  res.writeHead(200, { 'content-type': 'text/javascript' });
  res.end(sources[path]);
  return true;
} });

let browser;
try {
  browser = await chromium.launch({ channel: 'chrome' });
  for (const { name, viewport, mobile } of [
    { name: 'small phone', viewport: { width: 320, height: 568 }, mobile: true },
    { name: 'phone', viewport: { width: 390, height: 844 }, mobile: true },
    { name: 'desktop', viewport: { width: 1280, height: 800 }, mobile: false },
  ]) {
    const context = await browser.newContext({ viewport, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'block' });
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      const activate = element => mobile ? element.tap() : element.click();
      await page.goto(srv.base);
      await page.evaluate(() => {
        Prefs.confirmBid = true;
        // Let the real solver run, but withhold its result until the reviewer has started reading.
        window.testPracticeEntry = ddEntry;
        window.testPracticeAnalysis = 'pending';
        ddEntry = hands => {
          if (hands !== BP.hands || window.testPracticeAnalysis === 'ready') return window.testPracticeEntry(hands);
          if (window.testPracticeAnalysis === 'failed') return { failed: true };
        };
      });
      const practice = page.locator('#bidPractice');
      await activate(page.locator('#bidPracticeBtn'));

      const southCalls = () => page.evaluate(() => BP.auction.filter(call => call.by === 'S').length);
      const level = practice.locator('[data-bplevel]:enabled').first();
      const strain = practice.locator('.st [data-bpcall]:enabled').first();
      const preview = practice.locator('#bpMeaning');
      const confirm = practice.locator('[data-bpconfirm]');
      await activate(level);
      const hover = await strain.getAttribute('title');
      assert.match(hover, /Your robot partner reads this as:/);
      if (!mobile) await strain.hover();
      await activate(strain);
      assert.equal(await southCalls(), 0, 'selecting a bid leaves the auction unchanged');
      assert.match(await preview.textContent(), /Your robot partner reads this as:/);
      assert.equal(await preview.textContent(), hover, 'hover and confirmation show the same explanation');
      assert.equal(await practice.locator('#bpChoice').evaluate(el => {
        const b = el.getBoundingClientRect();
        return b.top >= -1 && b.bottom <= innerHeight + 1;
      }), true, 'the confirmation and its explanation fit in view');
      assert.equal(await confirm.getAttribute('aria-describedby'), 'bpMeaning');
      assert.equal(await confirm.evaluate(el => el === document.activeElement), true);
      if (mobile) {
        await page.setViewportSize({ width: viewport.height, height: viewport.width });
        await page.waitForFunction(() => {
          const b = document.getElementById('bpChoice').getBoundingClientRect();
          return b.top >= -1 && b.bottom <= innerHeight + 1;
        });
        assert.equal(await confirm.evaluate(el => el === document.activeElement), true, 'rotation preserves focus while keeping confirmation visible');
        await page.setViewportSize(viewport);
      }
      if (mobile) await activate(practice.getByRole('button', { name: 'Cancel', exact: true }));
      else await page.keyboard.press('Escape');
      assert.equal(await preview.count(), 0, 'cancelling clears the preview');
      assert.equal(await southCalls(), 0, 'cancelling leaves the auction unchanged');
      assert.equal(await strain.evaluate(el => el === document.activeElement), true);
      await activate(strain);
      if (mobile) await activate(confirm);
      else await page.keyboard.press('Enter');
      assert.equal(await southCalls(), 1, 'confirming submits exactly one bid');

      const finishWithPasses = async (board, confirmation) => {
        const heading = practice.getByRole('heading', { name: `Board ${board} review` });
        const pass = practice.locator('#bpBox').getByRole('button', { name: 'Pass', exact: true });
        for (let turn = 0; turn < 50 && await pass.isVisible(); turn++) {
          await activate(pass);
          if (confirmation) await activate(confirm);
        }
        await heading.waitFor({ state: 'visible' });
        assert.equal(await heading.evaluate(el => el === document.activeElement), true, 'review receives focus when the auction ends');
        assert.equal(await heading.evaluate(el => {
          const bounds = el.getBoundingClientRect();
          return bounds.top >= 0 && bounds.bottom <= innerHeight;
        }), true, 'the review heading is in the viewport');
        return heading;
      };

      const heading = await finishWithPasses(1, true);
      const analysis = practice.locator('#bpAnalysis');
      const next = practice.getByRole('button', { name: 'Next deal', exact: true });
      const comparison = practice.getByRole('table', { name: 'Your calls compared with the robot' });
      assert.deepEqual(await comparison.getByRole('columnheader').allTextContents(), ['You', 'Robot', "Robot's call means"]);
      assert.equal(await comparison.locator('tbody tr').count(), await southCalls());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, 'the review fits the viewport width');
      assert.equal(await analysis.getAttribute('aria-live'), 'polite');
      assert.match(await analysis.textContent(), /Analysing/);

      await comparison.evaluate(el => { window.testPracticeComparison = el; });
      await heading.evaluate(el => {
        window.testPracticeHeading = el;
        window.testPracticeNext = document.querySelector('[data-bpnext]');
      });
      const leave = practice.getByRole('button', { name: 'Leave', exact: true });
      if (mobile) await leave.focus();
      else {
        await page.keyboard.press('Tab');
        assert.equal(await next.evaluate(el => el === document.activeElement), true, 'Next deal follows the review in tab order');
        await page.keyboard.press('Shift+Tab');
        assert.equal(await leave.evaluate(el => el === document.activeElement), true);
      }
      await page.waitForFunction(() => window.testPracticeEntry(BP.hands)?.done, null, { timeout: 15000 });
      await page.evaluate(async () => {
        window.testPracticeAnalysis = 'ready';
        onDDUpdate('an unrelated deal');
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      });
      assert.match(await analysis.textContent(), /Analysing/, 'an unrelated solver update leaves the review alone');
      await page.evaluate(() => { onDDUpdate(handsKey(BP.hands)); });
      await analysis.getByText('Robot in your seat:', { exact: true }).waitFor();
      assert.equal(await leave.evaluate(el => el === document.activeElement), true, 'analysis does not pull focus away');
      assert.equal(await comparison.evaluate(el => el === window.testPracticeComparison), true);
      assert.equal(await heading.evaluate(el => el === window.testPracticeHeading), true);
      assert.equal(await next.evaluate(el => el === window.testPracticeNext), true);
      assert.match(await practice.locator('#bpScore').textContent(), /^1 deal, /, 'the completed board is scored once');

      await page.evaluate(() => { Prefs.confirmBid = false; window.testPracticeAnalysis = 'pending'; });
      if (mobile) await activate(next);
      else {
        await page.evaluate(() => showOptions());
        await page.keyboard.press('n');
        assert.equal(await page.evaluate(() => BP.board), 1, 'shortcuts do not submit actions behind a dialog');
        await page.keyboard.press('Escape');
        await page.keyboard.press('n');
      }
      if (mobile) await activate(level);
      else await page.keyboard.press(await level.getAttribute('data-bplevel'));
      assert.match(await strain.getAttribute('title'), /Your robot partner reads this as:/,
        'hover explanations are available with confirmation turned off');
      if (!mobile) {
        const call = await strain.getAttribute('data-bpcall');
        await page.keyboard.press(call[1].toLowerCase());
        assert.equal(await page.evaluate(() => BP.auction.find(a => a.by === 'S').call), call);
      }
      await finishWithPasses(2, false);
      assert.equal(await confirm.count(), 0, 'confirmation remains optional');
      await page.evaluate(() => { window.testPracticeAnalysis = 'failed'; onDDUpdate(handsKey(BP.hands)); });
      await analysis.getByText("Double-dummy analysis isn't available for this deal.", { exact: true }).waitFor();
      assert.equal(await comparison.isVisible(), true, 'comparison is available when analysis fails');
      assert.equal(await next.isVisible(), true, 'Next deal is available when analysis fails');
      assert.equal(await practice.locator('#bpReview').evaluate(el => el === document.activeElement), true);
      assert.match(await practice.locator('#bpScore').textContent(), /^1 deal, /, 'unanalysed board does not change the running score');
      const announcement = await page.evaluate(() => {
        clearTableSpeech();
        BP.dealer = 'N';
        BP.auction = [{ by: 'N', call: '1N' }, { by: 'E', call: '2H' }];
        BP.done = false;
        BP.srN = 0;
        bpRender();
        return srSay.q.join(' ');
      });
      assert.match(announcement, /North: 1 notrump\. Announced 15 to 17\./);
      const robotCalls = practice.locator('#bpAuction [data-alert]');
      const popup = page.locator('#explainPop');
      for (const call of [robotCalls.nth(0), robotCalls.nth(1)]) {
        await activate(call);
        assert.equal(await popup.textContent(), await call.getAttribute('data-alert'));
      }
      await activate(robotCalls.nth(1));
      assert.equal(await popup.count(), 0, 'activating the same call closes its explanation');
      const restarted = await page.evaluate(() => {
        clearTableSpeech();
        srQueue(['East: 2 hearts.']);
        const uncontested = document.getElementById('bpUnc');
        uncontested.checked = true;
        uncontested.dispatchEvent(new Event('change', { bubbles: true }));
        return srSay.q.join(' ');
      });
      assert.match(restarted, /East: Pass\./, 'the restarted auction announces the new robot calls');
      assert.doesNotMatch(restarted, /East: 2 hearts\./, 'the replaced calls are removed from the announcement queue');
      if (!mobile) {
        await page.evaluate(() => { BP.auction = [{ by: 'N', call: '1N' }, { by: 'E', call: '2H' }]; bpRender(); });
        await page.keyboard.press('x');
        assert.equal(await page.evaluate(() => BP.auction.find(a => a.by === 'S').call), 'X');
      }
      assert.deepEqual(errors, []);
      console.log(`ok ${name} ${viewport.width}×${viewport.height}: confirmation, review focus, score update, analysis failure, and next deal`);
    } finally {
      await context.close();
    }
  }
} finally {
  await browser?.close();
  await srv.close();
}
