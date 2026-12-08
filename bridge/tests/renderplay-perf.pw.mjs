// Replay four seeded deals in Chrome at desktop and phone sizes. Time the toolbar, felt and hand, and
// a synchronous style/layout flush separately. DOM and screenshots use full renders at settled frames.
// NODE_PATH=<playwright-core node_modules> node tests/renderplay-perf.pw.mjs [--before=/path/to/render.js] [--before-table=/path/to/table.js] [--samples=7]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT, args, chromium, serve } from './lib/pw.mjs';

const options = args();
if (options.shots) mkdirSync(options.shots, { recursive: true });
const samplesPerVariant = Number(options.samples ?? 7);
assert(Number.isInteger(samplesPerVariant) && samplesPerVariant > 0, '--samples must be a positive integer');
assert(!options['before-table'] || options.before, '--before-table requires --before');
const labels = options.before ? ['before', 'after'] : ['after'];
const sources = new Map([['/js/min/render.js', (options.before ? [options.before] : []).concat(path.join(ROOT, 'js/render.js')).map(file => readFileSync(file))]]);
if (options['before-table']) sources.set('/js/min/table.js', [options['before-table'], path.join(ROOT, 'js/table.js')].map(file => readFileSync(file)));
const server = await serve({
  route(p, req, res) {
    if (!sources.has(p)) return false;
    res.writeHead(200, { 'content-type': 'text/javascript' });
    res.end(sources.get(p)[Number(req.headers['x-render-variant']) || 0]);
    return true;
  },
});
const browser = await chromium.launch({ channel: 'chrome' });
const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 16);
const median = values => [...values].sort((a, b) => a - b)[values.length >> 1];
try {
  for (const [device, width, height, rate] of [['desktop', 1280, 800, 1], ['phone', 390, 844, 4]]) {
    const variants = [];
    for (const [index, label] of labels.entries()) {
      const context = await browser.newContext({
        viewport: { width, height }, isMobile: device === 'phone', hasTouch: device === 'phone',
        deviceScaleFactor: device === 'phone' ? 3 : 1, serviceWorkers: 'block',
        extraHTTPHeaders: { 'x-render-variant': String(index) },
      });
      const origin = new URL(server.base).origin;
      await context.route(url => url.origin !== origin, route => route.abort());
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(server.base);
      await page.evaluate(() => {
        const deals = ['S', 'W', 'N', 'E'].map((declarer, i) => {
          const t = newTable({ local: true, name: 'Render replay' });
          t.id = 'REPLAY';
          t.seed = 'render-perf-' + i;
          t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'human', id: me.id }, W: { kind: 'robot' } };
          t.oneOff = true;
          startBoard(t);
          t.board = i + 1;
          const strain = ['N', 'H', 'S', 'C'][i];
          for (let s = t.dealer; s !== declarer; s = nextSeat(s)) t.auction.push({ by: s, call: 'P' });
          t.auction.push({ by: declarer, call: '1' + strain });
          for (let s = nextSeat(declarer); s !== declarer; s = nextSeat(s)) t.auction.push({ by: s, call: 'P' });
          t.phase = 'play';
          t.contract = { level: 1, strain, declarer, doubled: 0 };
          return t;
        });
        robotTimer = -1;
        window.testReplay = {
          start(i) {
            T = structuredClone(deals[i]);
            selCard = null;
            showTableView();
            render();
          },
          playCard() {
            const seat = turnSeat(T), legal = legalPlays(T.hands, T.play, T.contract, seat);
            if (A.card(T, seat, legal[0]) === false) throw new Error('Invalid replay card');
          },
          frames() { return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))); },
          snapshot() {
            const tr = $('felt').querySelector('.trick');
            if (tr) {
              const pc = tr.parentElement, cs = getComputedStyle(tr), n = p => parseFloat(cs.getPropertyValue(p));
              const expected = Math.max(0.5, Math.min(1, (pc.clientWidth - 2) / (2 * (n('--tw') + n('--tg'))), (pc.clientHeight - 2) / (2 * n('--th') + 8))).toFixed(3);
              if (tr.style.getPropertyValue('--tk') !== expected) throw new Error('Trick fitting changed');
            }
            return [$('felt').innerHTML, $('myHand').innerHTML, $('playInfo').innerHTML,
              $('lastTrickBtn').outerHTML, $('undoBtn').outerHTML, $('claimBtn').outerHTML, document.activeElement === document.body ? null : document.activeElement?.outerHTML];
          },
          async verify(i) {
            const out = [];
            const root = $('felt');
            const records = [];
            const mutation = new MutationObserver(batch => records.push(...batch));
            const tally = { seatAdds: 0, backsAdds: 0, backCardsAdded: 0, centerChanges: 0 };
            this.start(i);
            await this.frames();
            out.push(this.snapshot());
            mutation.observe(root, { subtree: true, childList: true });
            const center = root.lastElementChild;
            for (let step = 0; step < 51; step++) {
              this.playCard();
              render();
              await this.frames();
              if (root.lastElementChild !== center) tally.centerChanges++;
              out.push(this.snapshot());
              if (step % 4 === 3) {
                root.querySelector('[data-cleartrick]').click();
                await this.frames();
                if (root.querySelector('.trick')) throw new Error('Tap to clear did not remove trick');
                out.push(this.snapshot());
              }
              for (const record of [...records.splice(0), ...mutation.takeRecords()]) {
                for (const node of record.addedNodes) {
                  if (node.nodeType !== 1) continue;
                  tally.seatAdds += Number(node.matches('.seat')) + node.querySelectorAll('.seat').length;
                  tally.backsAdds += Number(node.matches('.backs')) + node.querySelectorAll('.backs').length;
                  tally.backCardsAdded += Number(node.matches('.backs i')) + node.querySelectorAll('.backs i').length;
                }
              }
            }
            mutation.disconnect();
            return { out, tally };
          },
          measure(laps) {
            const totals = { top: 0, render: 0, flush: 0 };
            for (let lap = 0; lap < laps; lap++) {
              this.start(lap % deals.length);
              for (let step = 0; step < 51; step++) {
                this.playCard();
                const start = performance.now();
                renderTop();
                const topEnd = performance.now();
                renderFelt(); renderHand();
                const end = performance.now();
                $('felt').getBoundingClientRect();
                $('myHand').getBoundingClientRect();
                totals.top += topEnd - start;
                totals.render += end - topEnd;
                totals.flush += performance.now() - end;
              }
            }
            return Object.fromEntries(Object.entries(totals).map(([k, n]) => [k, n / (51 * laps)]));
          },
        };
      });
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate });
      variants.push({ context, page, label, errors, samples: [] });
    }

    // Alternate variants and start each sample from frame-settled geometry.
    for (const variant of variants) await variant.page.evaluate(() => testReplay.measure(3));
    for (let s = 0; s < samplesPerVariant; s++) {
      for (const { page, samples } of s % 2 ? [...variants].reverse() : variants) {
        await page.evaluate(() => testReplay.frames());
        samples.push(await page.evaluate(() => testReplay.measure(4)));
      }
    }

    for (const variant of variants) {
      const { page, label, errors, samples } = variant;
      const checked = [], tallies = [];
      for (const i of [0, 1, 2, 3]) {
        const result = await page.evaluate(i => testReplay.verify(i), i);
        checked.push(result.out);
        tallies.push(result.tally);
      }
      const screenshots = [];
      for (const step of [0, 3, 4, 15, 40]) {
        await page.evaluate(async step => {
          testReplay.start(0);
          for (let i = 0; i < step; i++) { testReplay.playCard(); render(); }
          await document.fonts.ready;
          await testReplay.frames();
        }, step);
        const shot = options.shots ? path.join(options.shots, `${device}-${label}-${step}.png`) : undefined;
        screenshots.push(hash(await page.locator('#tableView').screenshot({ animations: 'disabled', path: shot })));
      }
      variant.checked = checked;
      variant.screenshots = screenshots;
      assert.deepEqual(errors, []);
      const mutations = Object.fromEntries(Object.keys(tallies[0]).map(key => [key, tallies.reduce((sum, tally) => sum + tally[key], 0)]));
      assert.equal(mutations.centerChanges, 0, 'The trick center should stay mounted during play');
      if (label === 'after') assert.equal(mutations.backCardsAdded, 0, 'Playing cards should not rebuild the hidden stacks');
      console.log(JSON.stringify({ device, label, dom: hash(JSON.stringify(checked)), states: checked.flat().length, mutations, screenshots, samples,
        median: { top: median(samples.map(x => x.top)), render: median(samples.map(x => x.render)), flush: median(samples.map(x => x.flush)), total: median(samples.map(x => x.top + x.render + x.flush)) },
      }));
    }
    if (variants.length === 2) {
      const [baseline, candidate] = variants;
      for (let i = 0; i < baseline.checked.length; i++) {
        for (let j = 0; j < baseline.checked[i].length; j++) {
          const position = `${device}, deal ${i + 1}, position ${j}`;
          assert.equal(hash(JSON.stringify(candidate.checked[i][j])), hash(JSON.stringify(baseline.checked[i][j])), position);
        }
      }
      assert.deepEqual(candidate.screenshots, baseline.screenshots, device + ' screenshots');
    }
    for (const v of variants) await v.context.close();
  }
} finally {
  await browser.close();
  await server.close();
}
