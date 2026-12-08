// Double-dummy analysis (js/analysis.js, js/dds-worker.js) and one deal the solver can't do (round 31). DDS fails on a
// deal where each hand holds one whole suit; the worker's error was retried once and then set DD.failed, which turned
// off the analysis for every board (hand records, the Solver, bidding practice) for two minutes. Now that deal's table
// is worked out without DDS (13 or 0 tricks), and a deal that still fails is marked as failed on its own: the next
// board is analysed as usual. The second part makes the worker throw for one chosen deal.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/ddfail31.pw.mjs
import { chromium, serve, checks, sleep, ROOT } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
const srv = await serve(); const b = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
const R = 'AKQJT98765432'.split('');
const FOUR = { N: R.map(r => 'S' + r), E: R.map(r => 'H' + r), S: R.map(r => 'D' + r), W: R.map(r => 'C' + r) };
const done = (page, h, ms = 30000) => page.waitForFunction(h => { const e = ddEntry(h); return DD.failed || (e && (e.done || e.failed)); }, h, { timeout: ms }).catch(() => { });
try {
  // 1. the four-suit deal itself
  {
    const page = await b.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(srv.base, { waitUntil: 'load' }); await sleep(500);
    await page.evaluate(h => requestDD(h, true), FOUR); await done(page, FOUR);
    const r = await page.evaluate(h => { const e = ddEntry(h); return { failed: DD.failed, done: e && e.done, t: e && JSON.stringify(e.table) }; }, FOUR);
    check(!r.failed && r.done, `four one-suit hands: analysed, the analysis still on (${JSON.stringify(r)})`);
    // N holds spades, S diamonds: N-S take 13 in spades or diamonds, 0 in hearts, clubs and notrump (the defence leads its suit)
    const t = r.t && JSON.parse(r.t);
    check(t && t.N.S === 13 && t.S.D === 13 && t.N.D === 13 && t.E.H === 13 && t.W.C === 13 && t.N.H === 0 && t.N.N === 0 && t.E.N === 0 && t.E.S === 0, `its table: 13 with your own trumps, 0 otherwise (${r.t})`);
    const n = await page.evaluate(() => { const h = deal(seededRand('ddfail31')); requestDD(h, true); return h; }); await done(page, n);
    check(await page.evaluate(h => !DD.failed && ddEntry(h).done, n), 'the next deal is analysed too');
    check(!errs.length, 'no page errors ' + errs.join(' | '));
    await page.close();
  }
  // 2. a deal whose solve throws in the worker: only that deal fails
  {
    const ctx = await b.newContext();
    const src = fs.readFileSync(path.join(ROOT, 'js', 'dds-worker.js'), 'utf8');
    await ctx.route('**/js/dds-worker.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: src.replace("const { k, h, st } = m;", "const { k, h, st } = m; if (h && h.N[0] === 'SA' && h.N[1] === 'SK' && h.N[2] === 'SQ' && h.N[3] === 'HA') { setTimeout(() => { throw new Error('test: this deal fails'); }); return; }") }));
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.goto(srv.base, { waitUntil: 'load' }); await sleep(500);
    const bad = await page.evaluate(() => { const r = seededRand('ddfail31b'); for (;;) { const h = deal(r); const n = h.N; if (n[0] === 'SA' && n[1] === 'SK' && n[2] === 'SQ' && n[3] === 'HA') return h; } });
    await page.evaluate(h => requestDD(h, true), bad); await done(page, bad);
    const r = await page.evaluate(h => ({ failed: DD.failed, en: ddEntry(h) && ddEntry(h).failed, html: ddHTML({ hands: h, vul: 'None' }) }), bad);
    check(!r.failed && r.en, `a deal that fails: marked failed on its own, the analysis stays on (${JSON.stringify({ failed: r.failed, en: r.en })})`);
    check(/this deal/.test(r.html), `its hand record says so (${r.html.replace(/<[^>]+>/g, '')})`);
    const n = await page.evaluate(() => { const h = deal(seededRand('ddfail31c')); requestDD(h, true); return h; }); await done(page, n);
    check(await page.evaluate(h => !DD.failed && ddEntry(h).done, n), 'another deal right after is analysed');
    check(!errs.length, 'no page errors ' + errs.join(' | '));
    await ctx.close();
  }
  // 3. Live result rows and an open record reflect failure without a new table action.
  {
    const page = await b.newPage();
    await page.goto(srv.base);
    await page.evaluate(() => {
      requestDD = () => {}; // deliver solver events in a controlled order
      const makeRecord = board => ({ board, dealer: 'N', vul: 'None', scoreNS: 90, declTricks: 7, auction: [], tricks: [],
        hands: deal(seededRand('dd-result-' + board)), contract: { level: 1, strain: 'N', declarer: 'N', doubled: 0 } });
      T = newTable({ name: 'Analysis results', local: false });
      T.phase = 'done'; T.board = 2; T.history = [makeRecord(1), makeRecord(2)];
      T.hands = T.history[1].hands;
      for (const h of T.history) DD.cache.set(handsKey(h.hands), { table: Object.fromEntries(SEATS.map(s => [s, {}])) });
      showTableView(); renderSide(true); showRecord(0);
      ddDealFail(handsKey(T.history[0].hands));
    });
    await page.waitForFunction(() => document.querySelector('#ddBox').textContent.includes('for this deal'));
    const par = () => page.locator('#pane-results [data-record] td:nth-child(5)').allTextContents();
    check((await par()).join() === '…,–', 'only the failed deal changes from pending to unavailable');
    await page.evaluate(() => ddFail());
    await sleep(100);
    check((await par()).join() === '–,–', 'a global failure clears the rest of the pending results');
    check((await page.locator('#ddBox').textContent()).includes('in this browser'), 'a global failure refreshes the open record');
    const scoring = await page.evaluate(() => {
      closeModal(); DD.failed = false;
      const alice = { id: 'a', kind: 'human', name: 'Alice' }, bob = { id: 'b', kind: 'human', name: 'Bob' };
      const [first, second] = T.history;
      first.scoreNS = 420; first.players = { N: alice, E: bob };
      second.scoreNS = -50; second.players = { E: { ...alice, name: 'Alice 2' }, N: bob };
      let calls = 0;
      parScore = () => { calls++; return { scoreNS: 0 }; };
      for (const h of T.history) DD.cache.set(handsKey(h.hands), { done: true, table: {} });
      renderSide(true);
      const rows = [...document.querySelectorAll('#pane-results .people tr')].slice(1).map(tr => [...tr.cells].map(td => td.textContent));
      return { calls, rows, expected: toImps(420) - toImps(-50) };
    });
    check(scoring.calls === 2, 'results compute par once per board');
    check(JSON.stringify(scoring.rows) === JSON.stringify([['Alice 2', '2', '+' + scoring.expected], ['Bob', '2', String(-scoring.expected)]]),
      `player totals retain the latest names and the sign follows each seat (${JSON.stringify(scoring)})`);
    await page.close();
  }
  // 4. A completed MiniBridge comparison appears and is saved when the solver finishes later.
  {
    const page = await b.newPage();
    await page.goto(srv.base);
    await page.evaluate(() => {
      requestDD = () => {};
      T = newTable({ name: 'MiniBridge comparison', local: true });
      T.phase = 'done'; T.board = 1; T.mini = { board: 1, declarer: 'S' };
      T.hands = deal(seededRand('mini-result-async'));
      const contract = { level: 1, strain: 'N', declarer: 'S', doubled: 0 };
      T.history = [{ board: 1, dealer: 'N', vul: 'None', hands: T.hands, contract, mini: true, scoreNS: 90, declTricks: 7, other: null }];
      showTableView(); renderSide(true); writePractice(true);
      const table = Object.fromEntries(SEATS.map(s => [s, Object.fromEntries(STRAINS.map(st => [st, 7]))]));
      table.S.N = 9;
      const k = handsKey(T.hands);
      DD.cache.set(k, { done: true, table }); ddVersion++; onDDUpdate(k);
    });
    await page.waitForFunction(() => !!Local.get('bt:practice-hist')?.history[0]?.other, null, { timeout: 4000 }).catch(() => {});
    check(await page.evaluate(() => T.history[0].other?.scoreNS === 400), 'the finished MiniBridge comparison appears without a new action');
    check(await page.evaluate(() => Local.get('bt:practice-hist')?.history[0]?.other?.scoreNS === 400), 'the late comparison is saved');
    await page.close();
  }
} finally { await b.close(); srv.close(); C.done(); }
