// Lead practice's deals from js/ltdeal-worker.js (perf12) in real Chrome.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/ltdeal.pw.mjs [--headed]
// Checks that each deal the worker sends is what the page itself would make of it: the auction is the robots' own
// (ltAuction worked out again on the page from the same hands: same calls and alerts), the contract is East's and of
// the kind chosen, and the explanations put into app.js's callDescriptions cache equal what callDescriptions works out
// on the page. Also: Next shows the deal found ahead at once, a change of kind deals that kind, Leave ends the worker,
// and without the worker (its script missing) the deals are made on the page as before. No page errors.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
let block = false;
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (block && p.endsWith('/ltdeal-worker.js')) { res.writeHead(404); return res.end(); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };

// the deal on screen against the page's own working: auction, contract, kind, explanations
const VERIFY = () => {
  const key = (LT.vul || '') + '|' + LT.auction.map(a => a.by + a.call).join(' ');
  const cached = callDescCache.get(key);
  callDescCache.delete(key);
  const fresh = callDescriptions(LT.auction, LT.vul);
  const again = ltAuction(LT.hands, LT.dealer, LT.vul);
  return {
    auction: JSON.stringify(again) === JSON.stringify(LT.auction),
    contract: JSON.stringify(finalContract(again)) === JSON.stringify(LT.contract) && (ltWanted(LT.contract, LT.kind) || (LT.kind === 'nt' && ltWanted(LT.contract, 'any'))), // a rare kind: any after 3 s
    descs: !!cached && JSON.stringify(cached) === JSON.stringify(fresh),
    hands: ['N', 'E', 'S', 'W'].every(s => LT.hands[s].length === 13) && new Set(Object.values(LT.hands).flat()).size === 52,
  };
};

const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|bridge\.sundogx|CORS/.test(m.text())) errs.push('console: ' + m.text()); });
await page.addInitScript(() => {
  const OW = window.Worker; window.__lw = { made: 0, posts: 0, ended: 0 };
  window.Worker = function (u, o) {
    const w = new OW(u, o);
    if (/ltdeal-worker/.test(String(u))) {
      window.__lw.made++;
      const pm = w.postMessage.bind(w), te = w.terminate.bind(w);
      w.postMessage = (...a) => { window.__lw.posts++; return pm(...a); };
      w.terminate = () => { window.__lw.ended++; return te(); };
    }
    return w;
  };
});
await page.goto(BASE); await sleep(500);
await page.evaluate(() => { localStorage.setItem('bridge-lt-kind', 'any'); LT.kind = 'any'; startLeadTrainer(); });
let all = { auction: 0, contract: 0, descs: 0, hands: 0 }, n = 0, instant = 0;
for (const kind of ['any', 'game', 'nt', 'suit']) {
  await page.waitForFunction(() => LT.phase === 'lead', null, { timeout: 20000 });
  await page.evaluate(k => { const s = document.getElementById('ltKind'); s.value = k; s.dispatchEvent(new Event('change')); }, kind);
  for (let i = 0; i < 6; i++) {
    await page.waitForFunction(() => LT.phase === 'lead', null, { timeout: 20000 });
    const v = await page.evaluate(VERIFY);
    for (const k in all) all[k] += v[k] ? 1 : 0;
    n++;
    // the next deal is found while "you think": then Next shows it within the same task
    await page.waitForFunction(() => LT.pre && LT.pre.d, null, { timeout: 20000 });
    if (await page.evaluate(() => { ltNext(); return LT.phase === 'lead'; })) instant++;
  }
}
check(all.hands === n, `worker deals: ${all.hands}/${n} are whole deals`);
check(all.auction === n, `worker deals: ${all.auction}/${n} auctions are the page's own robots' auctions (same calls and alerts)`);
check(all.contract === n, `worker deals: ${all.contract}/${n} contracts are East's, of the kind chosen (notrump: any after 3 s, as before)`);
check(all.descs === n, `worker deals: ${all.descs}/${n} explanations put in callDescriptions' cache equal the page's own`);
check(instant === n, `Next with the deal found ahead: shown at once ${instant}/${n}`);
const lw = await page.evaluate(() => window.__lw);
check(lw.made === 1, `one dealing worker for the whole session (${lw.made})`);
await page.waitForFunction(() => LT.phase === 'lead', null, { timeout: 20000 });
await page.click('#ltLeave'); await sleep(200);
const lw2 = await page.evaluate(() => ({ ...window.__lw, dw: !!LT.dw }));
check(lw2.ended === 1 && !lw2.dw && await page.isVisible('#home'), 'Leave ends the dealing worker');
// without the worker script: dealt on the page as before
block = true;
const page2 = await ctx.newPage();
page2.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
await page2.goto(BASE); await sleep(500);
await page2.evaluate(() => startLeadTrainer());
let ok2 = 0;
for (let i = 0; i < 4; i++) {
  await page2.waitForFunction(() => LT.phase === 'lead', null, { timeout: 20000 });
  const v = await page2.evaluate(() => ({ a: JSON.stringify(ltAuction(LT.hands, LT.dealer, LT.vul)) === JSON.stringify(LT.auction) && ltWanted(LT.contract, LT.kind), fail: LT.dwFail }));
  if (v.a && v.fail) ok2++;
  await page2.evaluate(() => ltNext());
}
check(ok2 === 4, `worker script missing: ${ok2}/4 deals made on the page`);
// Leave and back at once while an error from the first worker is already queued (it fails as Leave runs): the new
// worker must stay. Review fix: the old worker's error handler set dwFail and dropped the new one for the session.
// The queued event is played by calling the first worker's handler after the new worker is made.
block = false;
const page3 = await ctx.newPage();
page3.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
await page3.goto(BASE); await sleep(500);
await page3.evaluate(() => {
  startLeadTrainer();
  const old = LT.dw, onerr = old.onerror, onmsg = old.onmessage;
  leaveLeadTrainer(); startLeadTrainer();
  onerr.call(old, new Event('error')); onmsg.call(old, { data: { k: LT.n, d: null } }); // late events from the dropped worker
});
await page3.waitForFunction(() => LT.phase === 'lead', null, { timeout: 20000 });
await page3.waitForFunction(() => LT.pre && LT.pre.d, null, { timeout: 20000 }).catch(() => { });
const st3 = await page3.evaluate(() => ({ dw: !!LT.dw, fail: LT.dwFail, pre: !!(LT.pre && LT.pre.d) }));
check(st3.dw && !st3.fail && st3.pre, `late error from a worker dropped by Leave: the new worker deals on (worker ${st3.dw}, failed ${st3.fail}, next deal ready ${st3.pre})`);
check(!errs.length, `no page errors ${errs.join(' | ')}`);
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'ltdeal.pw: all ok');
process.exitCode = fails ? 1 : 0;
