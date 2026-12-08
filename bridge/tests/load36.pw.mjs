// Round 36 load36: page-load cost up to a playable practice board, on a simulated slow phone.
// Real Chrome, 390x844, 4x CPU throttle (CDP Emulation.setCPUThrottlingRate), DevTools "Fast 3G" (562.5 ms RTT,
// 1.44 Mbit/s down, 675 kbit/s up), files gzipped as GitHub Pages serves them. Cold = new context, empty cache, no
// service worker; warm = a reload once the service worker controls the page (everything from its cache).
// The page taps "Practice with robots" the moment app.js has run (a person tapping at once). One JSON line per load:
//   fcp     first contentful paint (ms from navigation start)
//   app     app.js has run: the home page's buttons work (= first interaction possible)
//   board   the practice table is open with your hand on the felt (a board is playable)
//   jsKB    minified JS bytes the page had loaded (and so parsed) by `app` (sum of the files' sizes on disk)
//   lt*     long tasks (> 50 ms) from navigation start until `board`: count, total ms, longest
//   load    the load event
//   NODE_PATH=<dir with playwright-core> node tests/load36.pw.mjs [--runs=5] [--root=<bridge dir>] [--net=none] [--cert=c.pem --key=k.pem] [--list]
// --list prints each load's resource waterfall: [file, start, end, transfer bytes, protocol].
import { createRequire } from 'node:module';
import http from 'node:http'; import http2 from 'node:http2'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import zlib from 'node:zlib';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = A.root ? path.resolve(A.root) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const gzCache = new Map();
const handler = (req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"tables":[]}'); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const type = TYPES[path.extname(f)] || 'application/octet-stream', gz = /text|javascript|json|wasm/.test(type) && /gzip/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=600', ...(gz ? { 'content-encoding': 'gzip' } : {}) });
  const data = fs.readFileSync(f);
  if (gz && !gzCache.has(f)) gzCache.set(f, zlib.gzipSync(data));
  res.end(gz ? gzCache.get(f) : data);
};
// --cert=<pem> --key=<pem>: HTTP/2 over TLS, as GitHub Pages serves the site (one connection, every file at once)
const tls = A.cert && { cert: fs.readFileSync(A.cert), key: fs.readFileSync(A.key), allowHTTP1: true };
const server = tls ? http2.createSecureServer(tls, handler) : http.createServer(handler);
const sessions = new Set(); server.on('session', s => { sessions.add(s); s.on('close', () => sessions.delete(s)); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `${tls ? 'https' : 'http'}://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed, args: tls ? ['--ignore-certificate-errors'] : [] });
const NET = A.net === 'none' ? null : { offline: false, latency: 562.5, downloadThroughput: 1.6 * 1024 * 1024 / 8 * 0.9, uploadThroughput: 750 * 1024 / 8 * 0.9 };
const INIT = () => {
  const m = window.__m = { app: 0, board: 0, lt: [], clicked: 0 };
  new PerformanceObserver(l => { for (const e of l.getEntries()) m.lt.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
  const iv = setInterval(() => {
    if (!m.app && typeof goHome === 'function' && typeof startPractice === 'function' && document.getElementById('practiceBtn')) {
      m.app = performance.now();
      m.scripts = performance.getEntriesByType('resource').filter(r => r.initiatorType === 'script' || /\.js$/.test(r.name)).map(r => r.name);
      document.getElementById('practiceBtn').click(); m.clicked = 1;
    }
    if (m.clicked && !m.board && typeof T !== 'undefined' && T && T.hands && document.querySelector('#tableView [data-play], #tableView .card, #tableView .hand')) { m.board = performance.now(); clearInterval(iv); }
  }, 4);
};
const size = u => { try { return fs.statSync(path.join(ROOT, new URL(u).pathname)).size; } catch { return 0; } };
async function measure(page) {
  await page.waitForFunction(() => window.__m && window.__m.board, null, { timeout: 120000, polling: 50 });
  await sleep(300);
  return page.evaluate(() => {
    const n = performance.getEntriesByType('navigation')[0], fcp = performance.getEntriesByName('first-contentful-paint')[0], m = window.__m;
    const lt = m.lt.filter(([s]) => s < m.board);
    const t0 = performance.now(); let x = 0; for (let i = 0; i < 3e7; i++) x += i % 7; const cpu = Math.round(performance.now() - t0); // throttle check: ~35 ms unthrottled on a fast Mac
    const wf = performance.getEntriesByType('resource').map(r => [r.name.replace(location.origin + location.pathname, ''), Math.round(r.startTime), Math.round(r.responseEnd), r.transferSize, r.nextHopProtocol]);
    return { wf, proto: n.nextHopProtocol, fcp: fcp ? Math.round(fcp.startTime) : null, app: Math.round(m.app), board: Math.round(m.board), load: Math.round(n.loadEventEnd), cpu, scripts: m.scripts,
      ltN: lt.length, ltMs: Math.round(lt.reduce((a, [, d]) => a + d, 0)), ltMax: Math.round(Math.max(0, ...lt.map(([, d]) => d))) };
  }).then(r => { r.jsKB = Math.round([...new Set(r.scripts)].reduce((a, u) => a + size(u), 0) / 1024); r.nJS = new Set(r.scripts).size; delete r.scripts; if (A.list) console.log(JSON.stringify(r.wf)); delete r.wf; return r; });
}
const runs = +(A.runs || 5), out = [];
try {
  for (let run = 0; run < runs; run++) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, ignoreHTTPSErrors: !!tls });
    await ctx.addInitScript(INIT);
    await ctx.route(u => !u.href.startsWith(BASE), r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"tables":[]}' }));
    const page = await ctx.newPage(); const errs = [];
    page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 3).join(' ')));
    const cdp = await ctx.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    if (NET) await cdp.send('Network.emulateNetworkConditions', NET);
    await page.goto(BASE, { waitUntil: 'commit', timeout: 120000 });
    const cold = await measure(page);
    await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 120000 });
    await page.evaluate(() => localStorage.clear()); // no saved practice board: the warm load deals a new one too
    await sleep(500);
    await page.goto(BASE, { waitUntil: 'commit', timeout: 120000 });
    const warm = await measure(page);
    const warmSW = await page.evaluate(() => !!navigator.serviceWorker.controller);
    const row = { run, cold, warm, warmSW, errs };
    console.log(JSON.stringify(row)); out.push(row);
    await ctx.close();
  }
} finally { await browser.close(); for (const s of sessions) s.destroy(); server.close(); }
const med = (k, f) => { const v = out.map(o => o[k][f]).sort((a, b) => a - b); return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2; };
for (const k of ['cold', 'warm']) console.log('median ' + k + ' ' + JSON.stringify(Object.fromEntries(['fcp', 'app', 'board', 'load', 'jsKB', 'nJS', 'ltN', 'ltMs', 'ltMax'].map(f => [f, med(k, f)]))));
if (out.some(o => o.errs.length || !o.warmSW)) { console.log('FAIL: page errors or no service worker'); process.exitCode = 1; }
