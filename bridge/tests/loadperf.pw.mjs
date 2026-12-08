// Start-up cost on a simulated slow phone (feature: perf15). Real Chrome, 390x844, 4x CPU throttle, Slow 4G
// (562 ms RTT, 1.6 Mbit/s down, 750 kbit/s up, the DevTools/Lighthouse preset). First visit (empty cache, no service
// worker yet), then a repeat visit (reload, served by the service worker), then a third load with the network off
// (offline must still work). Prints one JSON line per run: bytes the page downloaded, DOMContentLoaded (= every
// blocking script has run, so the home screen's buttons work), load, LCP, CLS, main-thread script time and JS heap.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/loadperf.pw.mjs [--runs=3] [--root=<bridge dir>]
// Provide --cert and --key for local HTTPS/HTTP2. --experiment=startup-bundle|config-bottom|config-preload
// alternates fresh browser contexts between the ordinary page and a synthetic candidate.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import http from 'node:http'; import http2 from 'node:http2'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import zlib from 'node:zlib';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = A.root ? path.resolve(A.root) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
if (Boolean(A.cert) !== Boolean(A.key)) throw new Error('--cert and --key must be supplied together');
const tls = A.cert && { cert: fs.readFileSync(A.cert), key: fs.readFileSync(A.key) };
function experimentalFiles(experiment) {
  const files = new Map();
  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  let extraCore = '';
  if (experiment === 'startup-bundle') {
    const scripts = [...html.matchAll(/^<script src="(js\/min\/[^"\n]+\.js)"><\/script>[^\n]*\n/gm)];
    if (!scripts.length) throw new Error('No ordered startup scripts found');
    const bundle = 'js/min/startup-benchmark.js';
    const first = scripts[0], last = scripts.at(-1);
    html = html.slice(0, first.index) + `<script src="${bundle}"></script>\n` + html.slice(last.index + last[0].length);
    files.set(bundle, scripts.map(([, name]) => fs.readFileSync(path.join(ROOT, name), 'utf8')).join(';\n'));
    extraCore = `CORE.push('${bundle}');\n`;
  } else if (experiment === 'config-bottom' || experiment === 'config-preload') {
    const config = html.match(/^<script src="config\.js"><\/script>\n<script>const API_BASE = [^\n]+<\/script>\n/m);
    if (!config) throw new Error('No startup config scripts found');
    html = html.replace(config[0], '').replace('<script src="js/min/engine.js">', config[0] + '<script src="js/min/engine.js">');
    if (experiment === 'config-preload') html = html.replace('<head>', '<head>\n<link rel="preload" href="config.js" as="script">');
  } else throw new Error(`Unknown experiment ${experiment}`);
  const worker = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  const hash = JSON.parse(worker.match(/^const HASH = (.*);$/m)[1]);
  files.set('index.html', html);
  for (const [name, body] of files) hash[name === 'index.html' ? './' : name] = createHash('sha256').update(body).digest('hex').slice(0, 16);
  files.set('sw.js', worker.replace(/^const HASH = .*$/m, () => extraCore + 'const HASH = ' + JSON.stringify(hash) + ';'));
  return files;
}
const alternative = A.experiment ? experimentalFiles(A.experiment) : null;
let overrides = null;
const serveFile = (req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  // config.js is served as it is (sw.js's install checks its bytes against HASH: a stand-in made the install fail, so the
  // test waited forever for the service worker); its game server address is answered with no tables below (ctx.route)
  if (p.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"tables":[]}'); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  const override = overrides?.get(p.slice(1));
  if (override === undefined && (!f.startsWith(ROOT + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory())) { res.writeHead(404); return res.end(); }
  // gzip text files, as GitHub Pages does
  const type = TYPES[path.extname(f)] || 'application/octet-stream', gz = /text|javascript|json|wasm/.test(type) && /gzip/.test(req.headers['accept-encoding'] || '');
  res.writeHead(200, { 'content-type': type, 'cache-control': 'max-age=600', ...(gz ? { 'content-encoding': 'gzip' } : {}) });
  const data = override ?? fs.readFileSync(f);
  res.end(gz ? zlib.gzipSync(data) : data);
};
const server = tls ? http2.createSecureServer(tls, serveFile) : http.createServer(serveFile);
const sessions = new Set();
server.on('session', session => { sessions.add(session); session.on('close', () => sessions.delete(session)); });
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `${tls ? 'https' : 'http'}://localhost:${server.address().port}/`;
// Only this Chrome process sees the throwaway loopback certificate.
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed, args: tls ? ['--ignore-certificate-errors'] : [] });
const NET = { offline: false, latency: 562.5, downloadThroughput: 1.6e6 / 8, uploadThroughput: 750e3 / 8 };
const INIT = () => {
  window.__m = { lcp: 0, cls: 0, shifts: [], app: 0 };
  // app.js has run (its functions exist): the home page's buttons work. Checked between scripts.
  const iv = setInterval(() => { if (typeof goHome === 'function') { window.__m.app = performance.now(); clearInterval(iv); } }, 5);
  new PerformanceObserver(l => { for (const e of l.getEntries()) { window.__m.lcp = e.startTime; (window.__m.all = window.__m.all || []).push([Math.round(e.startTime), e.size, Math.round(e.renderTime), Math.round(e.loadTime), e.element && (e.element.id || e.element.nodeName)]); window.__m.lcpEl = e.element ? (e.element.id || e.element.className || e.element.nodeName) + ':' + (e.element.textContent || '').slice(0, 30) : '?'; } }).observe({ type: 'largest-contentful-paint', buffered: true });
  new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) { window.__m.cls += e.value; window.__m.shifts.push([Math.round(e.startTime), +e.value.toFixed(4), (e.sources || []).map(s => s.node ? (s.node.id || s.node.className || s.node.nodeName) : '?').join(',')]); } }).observe({ type: 'layout-shift', buffered: true });
};
async function measure(page, cdp, bytes) {
  const t = await page.evaluate(() => { const n = performance.getEntriesByType('navigation')[0]; const fcp = performance.getEntriesByName('first-contentful-paint')[0], end = f => { const r = performance.getEntriesByType('resource').find(x => x.name.endsWith(f)); return r ? Math.round(r.responseEnd) : null; };
    return { protocol: n.nextHopProtocol, html: Math.round(n.responseEnd), css: end('style.min.css'), cfg: end('config.js'), fcp: fcp ? Math.round(fcp.startTime) : null, dcl: Math.round(n.domContentLoadedEventEnd), load: Math.round(n.loadEventEnd) }; });
  await sleep(2500);
  const m = await page.evaluate(() => ({ app: Math.round(window.__m.app), lcp: Math.round(window.__m.lcp), lcpEl: window.__m.lcpEl, lcpAll: window.__m.all, cls: +window.__m.cls.toFixed(4), shifts: window.__m.shifts }));
  const pm = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  return { ...t, ...m, kB: +(bytes.n / 1024).toFixed(1), scriptMs: Math.round(pm.ScriptDuration * 1000), taskMs: Math.round(pm.TaskDuration * 1000), heapMB: +(pm.JSHeapUsedSize / 1048576).toFixed(2) };
}
const runs = +(A.runs || 3), out = [];
const variants = alternative ? ['baseline', A.experiment] : ['baseline'];
async function trial(run, variant) {
  overrides = variant === 'baseline' ? null : alternative;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true, ignoreHTTPSErrors: !!tls });
  await ctx.addInitScript(INIT);
  await ctx.route(u => !u.href.startsWith(BASE), r => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: '{"tables":[]}' }));
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 3).join(' ')));
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Network.enable'); await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await cdp.send('Network.emulateNetworkConditions', NET);
  const bytes = { n: 0 };
  const urls = new Map(); cdp.on('Network.requestWillBeSent', e => urls.set(e.requestId, e.request.url.replace(BASE, '')));
  cdp.on('Network.loadingFinished', e => { bytes.n += e.encodedDataLength; if (A.list) bytes.list = [...(bytes.list || []), [urls.get(e.requestId), Math.round(e.encodedDataLength / 1024)]]; });
  await page.goto(BASE, { waitUntil: 'load', timeout: 120000 });
  const first = await measure(page, cdp, bytes);
  if (tls && first.protocol !== 'h2') throw new Error(`Expected HTTP/2, got ${first.protocol}`);
  if (A.list) console.log(JSON.stringify(bytes.list.sort((a, b) => b[1] - a[1]).slice(0, 25)));
  // let the service worker finish installing (it downloads CORE) before the repeat visit
  await page.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 30000 });
  bytes.n = 0;
  await page.reload({ waitUntil: 'load', timeout: 120000 });
  const repeat = await measure(page, cdp, bytes);
  await cdp.send('Network.emulateNetworkConditions', { ...NET, offline: true });
  await ctx.setOffline(true);
  await page.reload({ waitUntil: 'load', timeout: 120000 });
  await sleep(1500);
  const offline = await page.evaluate(async () => {
    const ok = !!document.getElementById('practiceBtn') && typeof render === 'function';
    // every practice screen still opens offline
    const r = {};
    for (const [btn, id] of [['flashBtn', 'flashcards'], ['countingBtn', 'counting'], ['scoringBtn', 'scoring'], ['defenceBtn', 'defence'], ['declarerBtn', 'declarer']]) {
      document.getElementById(btn).click();
      for (let i = 0; i < 100 && !(document.getElementById(id) && !document.getElementById(id).classList.contains('hidden')); i++) await new Promise(res => setTimeout(res, 100));
      r[id] = !!document.getElementById(id) && !document.getElementById(id).classList.contains('hidden');
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      await new Promise(res => setTimeout(res, 300));
    }
    return { ok, ...r, home: !document.getElementById('home').classList.contains('hidden') };
  });
  const row = { run, variant, first, repeat, offline, errs };
  console.log(JSON.stringify(row)); out.push(row);
  await ctx.close();
}
try {
  if (!Number.isInteger(runs) || runs < 1) throw new Error('--runs must be a positive integer');
  for (let run = 0; run < runs; run++) for (const variant of run % 2 ? variants.slice().reverse() : variants) await trial(run, variant);
} finally {
  await browser.close();
  for (const session of sessions) session.destroy();
  server.close();
}
for (const variant of variants) {
  const rows = out.filter(row => row.variant === variant);
  const med = (k, f) => {
    const v = rows.map(o => o[k][f]).sort((a, b) => a - b);
    return (v[Math.floor((v.length - 1) / 2)] + v[Math.floor(v.length / 2)]) / 2;
  };
  const S = {}; for (const k of ['first', 'repeat']) S[k] = Object.fromEntries(['kB', 'app', 'fcp', 'dcl', 'load', 'lcp', 'cls', 'scriptMs', 'taskMs', 'heapMB'].map(f => [f, med(k, f)]));
  console.log('median ' + JSON.stringify({ variant, ...S }));
}
const bad = out.some(o => o.errs.length || !o.offline.ok || !o.offline.flashcards || !o.offline.counting || !o.offline.scoring || !o.offline.defence || !o.offline.declarer);
if (bad) { console.log('FAIL: page errors or offline screens missing'); process.exitCode = 1; }
