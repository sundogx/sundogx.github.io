// Round 29 QA (qa29): Convention practice's worker paths and a slow first visit with early taps.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/qa29.pw.mjs [--only=fail,hang,throw,switch,slow,offline]
import { chromium, serve, checks, sleep, args } from './lib/pw.mjs';
const A = args(), ONLY = A.only ? A.only.split(',') : null, on = k => !ONLY || ONLY.includes(k);
let mode = '';
const srv = await serve({
  realConfig: () => mode === 'sw', // the service worker's install checks config.js's bytes against sw.js HASH: a stand-in would fail it
  route(p, req, res) {
    if (p === '/js/conv-worker.js' && mode === 'fail') { res.writeHead(404); res.end(); return true; }
    if (p === '/js/conv-worker.js' && mode === 'hang') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end('self.onmessage = () => {};'); return true; }
    if (p === '/js/conv-worker.js' && mode === 'throw') { res.writeHead(200, { 'content-type': 'text/javascript' }); res.end('self.onmessage = () => { throw new Error("boom"); };'); return true; }
    return false;
  },
  delay: p => mode === 'slow' ? (/\/js\/min\/(conventions|progress|bidreview)\.js$/.test(p) ? 2500 : /\.js$/.test(p) ? 150 : 0)
    : mode === 'slowworker' && /conv-worker\.js$/.test(p) ? 1200 : 0,
});
const browser = await chromium.launch({ channel: 'chrome' });
const C = checks(), { check } = C;
async function fresh(vp = { width: 390, height: 844 }, sw = 'block') {
  const ctx = await browser.newContext({ viewport: vp, serviceWorkers: sw });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  page.on('response', r => { if (r.status() >= 400 && !/favicon|conv-worker|\/api\//.test(r.url())) errs.push(r.status() + ' ' + r.url()); });
  return { ctx, page, errs };
}
const bpState = page => page.evaluate(() => ({ on: typeof BP !== 'undefined' && BP.on, conv: typeof BP !== 'undefined' && BP.conv && BP.conv.id, sel: (document.getElementById('bpConv') || {}).value, miss: typeof BP !== 'undefined' && !!BP.convMiss, opening: typeof Conv !== 'undefined' && !!Conv.opening }));

// worker failing to load / never answering / throwing: Conventions still opens with a deal found on the page
for (const m of ['fail', 'hang', 'throw']) {
  if (!on(m)) continue;
  mode = m;
  const { ctx, page, errs } = await fresh();
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  const t0 = Date.now();
  await page.click('#convBtn');
  await page.waitForFunction(() => BP.on, null, { timeout: 8000 }).catch(() => { });
  const st = await bpState(page), ms = Date.now() - t0;
  check(st.on && st.conv === 'stayman' && st.sel === 'stayman', `${m}: Conventions opens with a Stayman deal ${JSON.stringify(st)} after ${ms} ms`);
  // finish the auction and go on: the next deal (asked of the dead worker) still comes
  await page.evaluate(() => { while (!BP.done) bpCall(botCall(BP.hands.S, 'S', BP.dealer, BP.auction, BP.vul).call); });
  await sleep(300); await page.keyboard.press('n'); await sleep(300);
  const st2 = await bpState(page);
  check(st2.on && st2.conv === 'stayman', `${m}: next deal also a Stayman deal ${JSON.stringify(st2)}`);
  const bad = errs.filter(e => !(m === 'throw' && /boom/.test(e)) && !(m === 'fail' && /404|Failed to load/.test(e)));
  check(!bad.length, `${m}: no page errors ${bad.join(' | ')}`);
  await ctx.close();
}

// switching conventions mid-search: the deal on show always matches the Deals menu
if (on('switch')) {
  mode = 'slowworker';
  const { ctx, page, errs } = await fresh();
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  await page.click('#convBtn');
  await page.waitForFunction(() => BP.on, null, { timeout: 8000 });
  for (const [i, id] of ['j2nt', 'transfer', 'negx', 'stayman', 'weak2'].entries()) {
    // end the auction (the next deal is asked of the slow worker), switch the menu, then Next
    await page.evaluate(() => { while (!BP.done) bpCall(botCall(BP.hands.S, 'S', BP.dealer, BP.auction, BP.vul).call); });
    await sleep(i * 150);
    await page.selectOption('#bpConv', id);
    await sleep(50);
    await page.keyboard.press('n'); await sleep(50);
    let st = await bpState(page);
    check(st.on && (st.conv === id || st.miss) && st.sel === id, `switch after the auction to ${id}: deal ${st.conv} menu ${st.sel}`);
    // before your first call: switching replaces the deal at once
    const id2 = id === 'stayman' ? 'rkcb' : 'stayman';
    await page.selectOption('#bpConv', id2); await sleep(50);
    st = await bpState(page);
    check(st.on && (st.conv === id2 || st.miss) && st.sel === id2, `switch before a call to ${id2}: deal ${st.conv} menu ${st.sel}`);
    await page.selectOption('#bpConv', id); await sleep(50);
  }
  // waiting long enough that every stale worker answer has come
  await sleep(2500);
  const st = await bpState(page);
  check(st.conv === st.sel || st.miss, `after the worker answers: deal ${st.conv} still matches the menu ${st.sel}`);
  // leave while a search is pending, choose another convention from home (via Bidding practice menu value), reopen
  await page.evaluate(() => { while (!BP.done) bpCall(botCall(BP.hands.S, 'S', BP.dealer, BP.auction, BP.vul).call); });
  await page.selectOption('#bpConv', 'splinter');
  await page.evaluate(() => document.getElementById('bpLeave').click());
  await page.evaluate(() => document.getElementById('convBtn').click());
  await page.waitForFunction(() => BP.on, null, { timeout: 8000 });
  await sleep(300);
  const st3 = await bpState(page);
  check(st3.conv === 'splinter' && st3.sel === 'splinter', `reopened from home: ${JSON.stringify(st3)}`);
  check(!errs.length, `switch: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}

// Options > Deals "A convention": the board's deal matches the convention even after changing it mid-play
if (on('practice')) {
  mode = 'slowworker';
  const { ctx, page, errs } = await fresh();
  await page.goto(srv.base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof Conv !== 'undefined');
  const res = await page.evaluate(async () => {
    Prefs.deals = 'conv'; Prefs.dealConv = 'stayman';
    const out = [];
    const t = { board: 1, dealer: 'N', vul: 'None' };
    out.push(!!practiceDeal(t, 'conv')); // asks the worker for board 2's stayman
    Prefs.dealConv = 'j2nt'; // changed before board 2
    await new Promise(r => setTimeout(r, 1800));
    const h = practiceDeal({ board: 2, dealer: boardDealer(2), vul: boardVul(2) }, 'conv');
    out.push(!!h && Conv.at('j2nt', Conv.auction(h, boardDealer(2), boardVul(2))) >= 0);
    return out;
  });
  check(res.every(Boolean), `practice deals: a changed convention isn't given the old one's deal ${res}`);
  check(!errs.length, `practice: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}

// slow first visit: scripts held back; early taps on Conventions, Your progress, a hand record
if (on('slow')) {
  mode = 'slow';
  for (const what of ['conv', 'prog', 'record', 'histrecord', 'convthenprog']) {
    const { ctx, page, errs } = await fresh();
    await page.goto(srv.base, { waitUntil: 'commit' });
    await page.waitForSelector('#convBtn', { state: 'attached' });
    const t0 = Date.now();
    // tap as soon as the button can be tapped
    const tap = async sel => { for (let i = 0; i < 200; i++) { const ok = await page.evaluate(s => { const b = document.querySelector(s); if (!b || document.readyState === 'loading') return false; b.click(); return true; }, sel).catch(() => false); if (ok) return true; await sleep(25); } return false; };
    if (what === 'conv' || what === 'convthenprog') {
      await tap('#convBtn');
      if (what === 'record') { const box = await page.evaluate(() => !!document.getElementById('brvBox')); check(box, `slow visit, hand record opened before bidreview.js (${JSON.stringify(rec)}): the bid review shows once it has loaded (${box})`); }
    if (what === 'convthenprog') { await sleep(200); await tap('#progBtn'); }
    }
    if (what === 'prog') await tap('#progBtn');
    let rec = null;
    if (what === 'record') { // a hand record of a robot-played board opened before bidreview.js has arrived
      await tap('#practiceBtn');
      await page.waitForFunction(() => typeof T !== 'undefined' && T.hands && typeof simulateBoard === 'function', null, { timeout: 15000 });
      rec = await page.evaluate(() => { const R = seededRand('qa29rec'), h = deal(R), o = simulateBoard(h, T.dealer, T.vul);
        T.history.push({ board: T.board, dealer: T.dealer, vul: T.vul, hands: h, auction: o.auction, contract: o.contract, tricks: o.tricks, declTricks: o.declTricks, scoreNS: o.scoreNS });
        showRecord(T.history.length - 1, false); return { bidreview: typeof BidReview !== 'undefined', box: !!document.getElementById('brvBox') }; });
    }
    if (what === 'histrecord') { // fixes29b: a History board (Stats.record, openRecord = null) opened before bidreview.js has arrived
      await page.waitForFunction(() => typeof Stats !== 'undefined' && typeof simulateBoard === 'function' && typeof me !== 'undefined' && typeof showRecord === 'function', null, { timeout: 15000 }); // (History opens only once app.js has run: on a slow visit stats.js arrives first)
      rec = await page.evaluate(() => { const R = seededRand('qa29hist'), h = deal(R), o = simulateBoard(h, 'N', 'None');
        Stats.list.push({ id: 'qa29hist', seat: 'S', mode: 'practice', table: 'Test', date: Date.now(), h: { board: 1, dealer: 'N', vul: 'None', hands: h, auction: o.auction, contract: o.contract, tricks: o.tricks, declTricks: o.declTricks, scoreNS: o.scoreNS } });
        Stats.record('qa29hist'); return { bidreview: typeof BidReview !== 'undefined', open: !!document.querySelector('#modalRoot [data-hist]'), calls: o.auction.filter(a => a.by === 'S').length }; });
    }
    await page.waitForLoadState('load'); await sleep(4000);
    if (what === 'histrecord') {
      const r = await page.evaluate(() => { const b = document.getElementById('brvBox'); if (b && !b.open) b.querySelector('summary').click(); return new Promise(res => setTimeout(() => res({ box: !!b, rows: document.querySelectorAll('#brvBody tr').length - 1, inHist: !!(b && b.closest('[data-hist]')) }), 300)); });
      check(!rec.bidreview && rec.open && r.box && r.inHist && r.rows === rec.calls, `slow visit, History board opened before bidreview.js (${JSON.stringify(rec)}): its bid review shows once loaded ${JSON.stringify(r)}`);
    }
    const st = await page.evaluate(() => ({ bp: typeof BP !== 'undefined' && BP.on, conv: typeof BP !== 'undefined' && BP.conv && BP.conv.id, prog: !!document.querySelector('.pgbox'), home: !document.getElementById('home').classList.contains('hidden'), dialogs: document.querySelectorAll('dialog[open], .modal:not(.hidden)').length }));
    if (what === 'conv') check(st.bp && st.conv === 'stayman' && !st.prog, `slow visit, early Conventions tap: opens once ${JSON.stringify(st)} (${Date.now() - t0} ms)`);
    if (what === 'prog') check(st.prog && !st.bp, `slow visit, early Your progress tap: opens ${JSON.stringify(st)}`);
    if (what === 'record') { const box = await page.evaluate(() => !!document.getElementById('brvBox')); check(box, `slow visit, hand record opened before bidreview.js (${JSON.stringify(rec)}): the bid review shows once it has loaded (${box})`); }
    if (what === 'convthenprog') check(!(st.bp && st.prog), `slow visit, Conventions then Your progress: not both open ${JSON.stringify(st)}`);
    check(!errs.length, `slow ${what}: no page errors ${errs.join(' | ')}`);
    await ctx.close();
  }
}
// offline visit after the first (service worker installed): the worker and its scripts come from the cache, and a
// first visit that goes offline before the worker file was fetched falls back to the page search
if (on('offline')) {
  mode = 'sw';
  for (const kind of ['cached', 'uncached']) {
    const { ctx, page, errs } = await fresh({ width: 390, height: 844 }, 'allow');
    await ctx.route(/workers\.dev/, r => r.abort()); // the real config.js's game server: not reached from the test
    await page.goto(srv.base, { waitUntil: 'load' });
    if (kind === 'cached') {
      await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 60000 }).catch(() => { });
      // Poll the resolved cache lookup before taking the context offline.
      const cacheDeadline = Date.now() + 60000;
      while (!(await page.evaluate(async () => !!(await caches.match('js/conv-worker.js')))) && Date.now() < cacheDeadline) await sleep(500);
      const ctl = await page.evaluate(() => !!navigator.serviceWorker.controller);
      console.log('  sw controller', ctl);
      if (!ctl) await page.reload({ waitUntil: 'load' }); // the first visit isn't controlled until the worker claims it
      await ctx.setOffline(true);
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 30000 });
    } else {
      await page.waitForFunction(() => typeof Conv !== 'undefined', null, { timeout: 15000 });
      await ctx.setOffline(true); // the worker file was never fetched and there is no service worker copy yet
      await page.evaluate(() => navigator.serviceWorker.getRegistrations().then(rs => Promise.all(rs.map(r => r.unregister())))).catch(() => { });
    }
    await page.waitForFunction(() => typeof Conv !== 'undefined', null, { timeout: 15000 });
    await page.evaluate(() => document.getElementById('convBtn').click());
    await page.waitForFunction(() => BP.on, null, { timeout: 8000 }).catch(() => { });
    const st = await bpState(page), w = await page.evaluate(() => ({ w: !!Conv.w, fail: !!Conv.wFail }));
    check(st.on && st.conv === 'stayman', `offline ${kind}: Conventions opens with a Stayman deal ${JSON.stringify(st)} worker ${JSON.stringify(w)}`);
    if (kind === 'cached') check(w.w && !w.fail, `offline cached: the deal came from the worker ${JSON.stringify(w)}`);
    await page.evaluate(() => { while (!BP.done) bpCall(botCall(BP.hands.S, 'S', BP.dealer, BP.auction, BP.vul).call); });
    await sleep(800); await page.keyboard.press('n'); await sleep(200);
    const st2 = await bpState(page);
    check(st2.on && st2.conv === 'stayman', `offline ${kind}: the next deal too ${JSON.stringify(st2)}`);
    const bad = errs.filter(e => !/ERR_INTERNET_DISCONNECTED|net::|Failed to fetch|workers\.dev/.test(e));
    check(!bad.length, `offline ${kind}: no page errors ${bad.join(' | ')}`);
    await ctx.close();
  }
}

// a late file (conventions.js, progress.js) that failed to arrive (a dropped connection just after the page loaded):
// a tap on its button later tries again and opens the screen, instead of doing nothing until a reload
if (on('latefail')) {
  mode = 'latefail';
  for (const [btn, name, ok] of [['convBtn', 'conventions', () => typeof BP !== 'undefined' && BP.on && !!BP.conv], ['progBtn', 'progress', () => !!document.querySelector('.pgbox')]]) {
    const { ctx, page, errs } = await fresh();
    let fails = 0;
    await ctx.route(new RegExp(`/js/min/${name}\\.js`), r => { if (fails++ === 0) return r.abort('connectionreset'); return r.continue(); });
    await page.goto(srv.base, { waitUntil: 'load' });
    await sleep(1500);
    await page.evaluate(b => document.getElementById(b).click(), btn);
    await page.waitForFunction(ok, null, { timeout: 8000 }).catch(() => { });
    check(await page.evaluate(ok), `${name}: failed to load once, a tap loads it again and opens it (requests ${fails})`);
    const bad = errs.filter(e => !/net::|ERR_|Failed to load/.test(e));
    check(!bad.length, `latefail ${name}: no page errors ${bad.join(' | ')}`);
    await ctx.close();
  }
}
await browser.close(); await srv.close();
C.done();
