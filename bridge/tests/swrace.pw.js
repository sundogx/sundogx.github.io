// Service worker race test: three versions in play. A page loaded from A is left open (mid-board) while B is
// deployed (B pins it to A), then C is deployed and its install is slowed down (one file answers after 5 s). While C
// installs, the A page starts a solver worker: the active B worker pins that worker to A, in the stored pins. When C
// activates it must keep that pin (it re-reads the pins; a copy read during install would not have it, and the
// worker would be re-pinned to B, so an A page's solver would load B's files). Checks the worker, asked after C has
// taken over, still gets A's solver binary, and the page still gets A.
// Needs playwright-core and Chrome:  NODE_PATH=<dir with playwright-core> node tests/swrace.pw.js .
const { chromium } = require('playwright-core');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os');
const SRC = path.resolve(process.argv[2] || '.');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
// the solver worker answers a probe with the version of its scripts and of the solver binary it fetches now
// the probe answers in place of the worker's own handler (round 32: since qa31 the worker's strain() read the probe as a
// deal and threw "reading 'N'", a page error that the old /ddPBN/ filter no longer caught)
const PROBE = `\n{ const om = self.onmessage; self.onmessage = e => { if (e.data && e.data.__probe) fetch('wasm/compiled.wasm').then(r => postMessage({ __probe: self.__V, wasm: r.headers.get('x-ver') })); else return om.call(self, e); }; }\n`;
function build(v) {
  const out = {};
  const walk = d => { for (const f of fs.readdirSync(path.join(SRC, d))) { const rel = d ? d + '/' + f : f; if (['ben', 'node_modules', 'tests', 'src', '.wrangler'].includes(rel)) continue; const st = fs.statSync(path.join(SRC, rel)); if (st.isDirectory()) walk(rel); else out[rel] = fs.readFileSync(path.join(SRC, rel)); } };
  walk('');
  for (const rel of Object.keys(out)) if (rel.endsWith('.js')) {
    let s = out[rel].toString();
    // HASH emptied: every version downloads every file afresh, so each response's x-ver header says which version
    // served it (copying unchanged files by hash, perf20, is tested in tests/swhash.pw.js)
    if (rel === 'sw.js') s = s.replace(/const CACHE = '[^']*'/, `const CACHE = 'bridge-v${v}'`).replace(/^const HASH = .*$/m, 'const HASH = {};');
    else s += `\n;(self.__V = self.__V || {})[${JSON.stringify(rel)}] = '${v}';\n` + (rel === 'js/dds-worker.js' ? PROBE : '');
    out[rel] = Buffer.from(s);
  }
  out['index.html'] = Buffer.from(out['index.html'].toString().replace('<title>Bridge</title>', `<title>Bridge</title><meta name="ver" content="${v}">`));
  return out;
}
const files = { A: build('A'), B: build('B'), C: build('C') };
let ver = 'A', slow = false, slowHit = false;
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/bridge\//, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  const v = ver, f = files[v][p];
  if (!f) { res.writeHead(404); return res.end(); }
  const send = () => { res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600', 'x-ver': v }); res.end(f); };
  if (slow && v === 'C' && p === 'js/min/app.js') { slowHit = true; setTimeout(send, 5000); } else send();
});
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function playUntil(page, cards) {
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => {
      if (!T) return -1;
      if (T.phase === 'done') { doAct('next'); return 0; }
      if (T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true);
      else if (isMyTurn(T)) { const ts = turnSeat(T); if (T.phase === 'auction') doAct('call', 'P'); else doAct('card', ts, legalPlays(T.hands, T.play, T.contract, ts)[0]); }
      return T.phase === 'play' ? T.play.tricks.reduce((n, t) => n + t.cards.length, 0) : 0;
    });
    if (s >= cards) return s;
    await sleep(150);
  }
  return -1;
}
const askWorker = page => page.evaluate(() => new Promise(res => {
  const w = window.__w, f = e => { if (e.data && e.data.__probe) { w.removeEventListener('message', f); res({ scripts: [...new Set(Object.values(e.data.__probe || {}))].join(''), wasm: e.data.wasm }); } };
  w.addEventListener('message', f); w.postMessage({ __probe: 1 }); setTimeout(() => res({}), 8000);
}));
const pageV = page => page.evaluate(async () => ({ html: document.querySelector('meta[name=ver]').content, css: (await fetch('style.min.css')).headers.get('x-ver'), caches: (await caches.keys()).filter(k => k.startsWith('bridge-v')).sort().join(',') }));
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = `http://localhost:${srv.address().port}/bridge/`;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'swr')), { channel: 'chrome', headless: true });
  await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) { localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })); localStorage.setItem('bt:me', JSON.stringify({ name: 'Tester', secret: 'sekret-123456' })); } });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => { if (!/ddPBN/.test(e.stack)) errs.push(String(e)); }); // (the solver worker also tries to solve the probe message)
  await page.goto(base); await page.evaluate(() => navigator.serviceWorker.ready); await sleep(800);
  await page.click('#practiceBtn');
  check(await playUntil(page, 3) >= 3, 'A: practice mid-board');
  await page.evaluate(() => { window.__same = 1; });

  // B: the open page is pinned to A
  ver = 'B';
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await page.waitForFunction(() => swUpdate === true, null, { timeout: 20000, polling: 50 }).catch(() => { });
  await sleep(1000);
  let r = await pageV(page);
  console.log('B deployed', JSON.stringify(r));
  check(r.html === 'A' && r.css === 'A' && r.caches === 'bridge-vA,bridge-vB', 'B deployed: the open page still gets A');

  // C, slow install: meanwhile the A page starts a solver worker (pinned to A by the active B worker)
  ver = 'C'; slow = true;
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  for (let i = 0; i < 50 && !slowHit; i++) await sleep(100);
  check(slowHit, 'C is installing (its app.js is on the way)');
  await page.evaluate(() => { window.__w = new Worker('js/dds-worker.js'); });
  const w0 = await askWorker(page);
  console.log('worker during C install', JSON.stringify(w0));
  check(w0.scripts === 'A' && w0.wasm === 'A', 'worker started during the install: A scripts, A binary');
  // C has taken over once the stored state names it current
  const cur = () => page.evaluate(async () => { const r = await (await caches.open('bridge-meta')).match('meta'); return r ? (await r.json()).current : null; });
  for (let i = 0; i < 300 && await cur() !== 'bridge-vC'; i++) await sleep(100);
  check(await cur() === 'bridge-vC', 'C activated');
  await sleep(2000);
  const w1 = await askWorker(page);
  r = await pageV(page);
  console.log('C active: worker', JSON.stringify(w1), 'page', JSON.stringify(r));
  check(w1.wasm === 'A', 'after C took over: the A page\'s worker still gets the A solver binary');
  check(r.html === 'A' && r.css === 'A' && r.caches.includes('bridge-vA') && r.caches.includes('bridge-vC'), 'after C took over: the page still gets A, A copy kept');
  check(await page.evaluate(() => window.__same === 1), 'page not reloaded mid-board');
  check(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 5)));
  console.log(fails ? `${fails} FAILED` : 'all ok');
  await ctx.close(); srv.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
