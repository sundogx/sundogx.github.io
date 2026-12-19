// History's boards are read from IndexedDB in chunks (js/stats.js Stats.open, feature: perf b2), so a long History
// doesn't freeze the page as it opens. Real Chrome, 390x844, 4x CPU throttle:
// 1. 2,000 boards (the most kept) with dates out of key order: Stats.list holds every one, oldest first, ties in key
//    order (what one getAll and the same sort gave), and Stats.keys has every id
// 2. no long task over 120 ms while the page opens and reads them (one getAll took ~290 ms at 4x)
// 3. a board saved after the read (Stats.note) is added once
// 4. an empty database and one of exactly one chunk (200) read correctly too
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/statsload.pw.mjs [--n=2000] [--cpu=4]
import { serve, chromium, args, sleep } from './lib/pw.mjs';
const A = args();
const N = +(A.n || 2000), CPU = +(A.cpu || 4);
const { server, base: BASE } = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const hands = { N: ['SA', 'SK', 'SQ', 'SJ', 'ST', 'S9', 'S8', 'S7', 'S6', 'S5', 'S4', 'S3', 'S2'], E: ['HA', 'HK', 'HQ', 'HJ', 'HT', 'H9', 'H8', 'H7', 'H6', 'H5', 'H4', 'H3', 'H2'], S: ['DA', 'DK', 'DQ', 'DJ', 'DT', 'D9', 'D8', 'D7', 'D6', 'D5', 'D4', 'D3', 'D2'], W: ['CA', 'CK', 'CQ', 'CJ', 'CT', 'C9', 'C8', 'C7', 'C6', 'C5', 'C4', 'C3', 'C2'] };
async function run(n) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
  await ctx.addInitScript(() => {
    window.__lt = [];
    new PerformanceObserver(l => { for (const e of l.getEntries()) window.__lt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  await page.goto(BASE); await page.evaluate(() => Stats.open());
  // records shaped like real ones (a played board's hand record), ids in one order and dates in another, some dates equal
  const want = await page.evaluate(async ([n, hands]) => {
    const rs = [], S4 = ['N', 'E', 'S', 'W'];
    const tricks = Array.from({ length: 13 }, (_, k) => ({ leader: 'N', cards: S4.map(seat => ({ seat, card: hands[seat][k] })) })); // a full play, as a real record has
    for (let i = 0; i < n; i++) {
      const id = `p:t${(i * 7919) % 100003}:${i % 60}:${hands.N.join('')}`;
      rs.push({ id, date: 1.7e12 + ((i * 104729) % 997) * 6e4, seat: 'S', mode: 'practice', table: '', role: 'declarer', score: 420,
        h: { board: i % 60 + 1, dealer: 'N', vul: 'None', hands, auction: [{ by: 'N', call: 'P' }, { by: 'E', call: 'P' }, { by: 'S', call: '4S' }, { by: 'W', call: 'P' }, { by: 'N', call: 'P' }, { by: 'E', call: 'P' }], contract: { level: 4, strain: 'S', declarer: 'S', dbl: '' }, tricks, declTricks: 10, scoreNS: 420,
          other: { auction: [{ by: 'N', call: '1S' }, { by: 'E', call: 'P' }, { by: 'S', call: '4S' }, { by: 'W', call: 'P' }, { by: 'N', call: 'P' }, { by: 'E', call: 'P' }], contract: { level: 4, strain: 'S', declarer: 'N', dbl: '' }, declTricks: 10, scoreNS: 420 } } });
    }
    await new Promise((res, rej) => { const tx = Stats.db.transaction('boards', 'readwrite'), s = tx.objectStore('boards'); s.clear(); for (const r of rs) s.put(r); tx.oncomplete = res; tx.onerror = rej; });
    // what one getAll (key order) and a stable sort by date give
    return rs.slice().sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0).sort((a, b) => a.date - b.date).map(r => r.id);
  }, [n, hands]);
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await page.reload();
  await page.waitForFunction(() => typeof Stats !== 'undefined' && Stats.ready, null, { timeout: 30000 });
  await page.evaluate(() => Stats.ready);
  await sleep(1500);
  const got = await page.evaluate(() => ({ ids: Stats.list.map(r => r.id), keys: Stats.keys.size, sorted: Stats.list.every((r, i) => !i || Stats.list[i - 1].date <= r.date), lt: window.__lt }));
  check(got.ids.length === n && got.keys === n, `${n} boards: all read (${got.ids.length}, ${got.keys} keys)`);
  check(got.sorted && got.ids.join() === want.join(), `${n} boards: oldest first, in the order one read gave`);
  if (n >= 1000) check(Math.max(0, ...got.lt) <= 120, `${n} boards: no long task over 120 ms at ${CPU}x CPU while opening (${JSON.stringify(got.lt)})`);
  // a board saved now is added once (Stats.note waits for the read)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const added = await page.evaluate(async hands => {
    const t = { local: true, id: 'zz', name: '', phase: 'done', history: [{ board: 1, dealer: 'N', vul: 'None', hands, auction: [], contract: null, tricks: [], declTricks: 0, scoreNS: 0 }], seats: { S: { id: me.id, kind: 'human' } } };
    Stats.note(t); Stats.note(t); await Stats.ready; await new Promise(r => setTimeout(r, 300));
    return Stats.list.filter(r => r.id.startsWith('p:zz:')).length; // (at 2,000 the oldest makes room)
  }, hands);
  check(added === 1, `${n} boards: a new board is added once (${added})`);
  check(!errs.length, `${n} boards: no page errors ${errs.slice(0, 2).join(' ')}`);
  await ctx.close();
}
await run(N);
await run(0);
await run(200);
await browser.close(); server.close();
console.log(fails ? `${fails} failed` : 'statsload: all ok');
process.exit(fails ? 1 : 0);
