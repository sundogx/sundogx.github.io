// Compare cached practice results with the synchronous robot table in Chrome.
import assert from 'node:assert/strict';
import { chromium, serve } from './lib/pw.mjs';

const server = await serve({ realConfig: true });
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'allow' });
  await context.route(url => url.origin !== new URL(server.base).origin, route => route.abort());
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(server.base);
  await page.waitForFunction(() => navigator.serviceWorker.controller?.state === 'activated');
  const cached = await page.evaluate(async () => !!(await caches.match('js/compare-worker.js')));
  assert.equal(cached, true, 'the comparison worker is precached');
  await context.setOffline(true);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  const outcome = await page.evaluate(async () => {
    const fixture = i => {
      const t = newTable({ local: true, name: 'Practice comparison fixture' });
      t.seed = 'practice-comparison:' + i;
      t.board = i;
      startBoard(t);
      t.phase = 'play';
      t.contract = { level: 1, strain: 'N', doubled: 0, declarer: t.dealer };
      for (let card = 0; card < 4; card++) {
        const seat = playTurn(t.play, t.contract);
        applyPlay(t.play, t.contract, seat, legalPlays(t.hands, t.play, t.contract, seat)[0]);
      }
      return t;
    };
    const ready = t => new Promise(resolve => {
      const expires = performance.now() + 3000;
      const check = () => {
        if (readyPracticeComparison(t)) resolve(true);
        else if (performance.now() > expires) resolve(false);
        else requestAnimationFrame(check);
      };
      check();
    });
    const ms = [];
    let mismatches = 0, fallbackCalls = 0;
    const simulate = simulateBoard;
    simulateBoard = (...args) => { fallbackCalls++; return simulate(...args); };
    try {
      for (let i = 0; i < 30; i++) {
        const t = fixture(i);
        const requestedAt = performance.now();
        if (i === 0) {
          // Open through the real table render with the human on lead.
          const leader = playTurn(t.play, t.contract);
          t.seats = Object.fromEntries(SEATS.map(s => [s, s === leader ? { kind: 'human', id: me.id } : { kind: 'robot' }]));
          openTable(t);
        } else preparePracticeComparison(t);
        if (!await ready(t)) throw new Error('the offline worker failed to prepare board ' + t.board);
        const prepare = performance.now() - requestedAt;
        const before = structuredClone(t), after = structuredClone(t);
        const start = performance.now();
        finishBoard(after, 7);
        const fast = performance.now() - start;
        if (fallbackCalls !== i) throw new Error('a pending comparison should use the ready worker result');
        clearPracticeComparison();
        const slowAt = performance.now();
        finishBoard(before, 7);
        ms.push({ prepare, fast, slow: performance.now() - slowAt });
        if (JSON.stringify(before.history.at(-1).other) !== JSON.stringify(after.history.at(-1).other)) mismatches++;
        if (i === 0) goHome();
      }
      const t = fixture(31);
      preparePracticeComparison(t);
      if (!await ready(t)) throw new Error('stale-result probe did not become ready');
      const changed = structuredClone(t);
      [changed.hands.N[0], changed.hands.S[0]] = [changed.hands.S[0], changed.hands.N[0]];
      const changedBefore = fallbackCalls;
      finishBoard(changed, 7);
      if (fallbackCalls !== changedBefore + 1) throw new Error('a different deal must use the synchronous comparison');
      const early = fixture(32);
      preparePracticeComparison(early);
      finishBoard(early, 7);
      if (fallbackCalls !== changedBefore + 2) throw new Error('an early finish must use the synchronous comparison');
    } finally { simulateBoard = simulate; clearPracticeComparison(); }
    const median = list => list.sort((a, b) => a - b)[list.length >> 1];
    return { boards: ms.length, mismatches, backgroundMedianMs: median(ms.map(m => m.prepare)),
      cachedMedianMs: median(ms.map(m => m.fast)), syncMedianMs: median(ms.map(m => m.slow)) };
  });
  assert.equal(outcome.mismatches, 0);
  assert.deepEqual(errors, []);
  console.log('Offline worker and synchronous comparison agree:', JSON.stringify(outcome));
} finally {
  await browser.close();
  await server.close();
}
