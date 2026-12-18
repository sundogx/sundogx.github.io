// Service worker copy-by-hash test (feature: perf20). Real local HTTP server, persistent Chrome profile, service worker on.
// Version N is the repository as it is; version N1 changes only js/min/app.js (a marker appended; sw.js's CACHE and
// its HASH line updated the way build.mjs writes them). Checks that the update downloads only sw.js and app.js (no
// compiled.wasm, compiled.js, icons, CSS or other scripts), that the new copy holds exactly N1's files and its solver
// works, that a page left open on N keeps getting N's files (and its solver works), and that N1 opens offline.
// Then version N2 changes config.js: it is downloaded, the rest copied. Then version N3 changes app.js, but the server
// first keeps handing out N2's app.js (a stale CDN copy): the install tries once more past the HTTP cache and fails
// (N2 stays); once the right app.js is served, N3 installs. N3's HASH also leaves out icon-192.png (a file not in
// HASH is saved as it comes). (feature: perf21)
// Needs playwright-core and Chrome:  NODE_PATH=<dir with playwright-core> node tests/swhash.pw.js .
const { chromium } = require('playwright-core');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const SRC = path.resolve(process.argv[2] || '.');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const hash = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const base0 = {};
const walk = d => { for (const f of fs.readdirSync(path.join(SRC, d))) { const rel = d ? d + '/' + f : f; if (['ben', 'node_modules', 'tests', 'src', '.wrangler'].includes(rel)) continue; const st = fs.statSync(path.join(SRC, rel)); if (st.isDirectory()) walk(rel); else base0[rel] = fs.readFileSync(path.join(SRC, rel)); } };
walk('');
function build(v, change = {}, drop = []) {
  const out = { ...base0, ...change };
  let sw = out['sw.js'].toString().replace(/const CACHE = '[^']*'/, `const CACHE = 'bridge-v${v}'`);
  const H = JSON.parse(sw.match(/^const HASH = (.*);$/m)[1]);
  for (const u of Object.keys(H)) if (drop.includes(u)) delete H[u]; else H[u] = hash(out[u === './' ? 'index.html' : u]);
  sw = sw.replace(/^const HASH = .*$/m, () => 'const HASH = ' + JSON.stringify(H) + ';');
  out['sw.js'] = Buffer.from(sw);
  return out;
}
const appN1 = Buffer.from(base0['js/min/app.js'].toString() + "\n;self.__N1 = 1;\n");
const appN3 = Buffer.from(base0['js/min/app.js'].toString() + "\n;self.__N3 = 1;\n");
const configN2 = Buffer.from(base0['config.js'].toString() + '\n// N2\n');
const files = { N: build('N'), N1: build('N1', { 'js/min/app.js': appN1 }), N2: build('N2', { 'js/min/app.js': appN1, 'config.js': configN2 }),
  N3: build('N3', { 'js/min/app.js': appN3, 'config.js': configN2 }, ['icon-192.png']) };
let ver = 'N', up = true, log = [], stale = false;
const srv = http.createServer((req, res) => {
  if (!up) { req.socket.destroy(); return; }
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/bridge\//, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  const f = stale && ver === 'N3' && p === 'js/min/app.js' ? files.N2[p] : files[ver][p];
  log.push({ p, v: ver, n: f ? f.length : 0, noCache: /no-cache/.test(req.headers['cache-control'] || '') });
  if (!f) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600', 'x-ver': ver }); res.end(f);
});
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
// what the page runs (N1's marker), what a fetch of app.js gets now, and whether a new solver worker (which fetches
// compiled.wasm itself through the service worker) solves a deal
const probe = page => page.evaluate(async () => {
  const app = await (await fetch('js/min/app.js')).text();
  const w = new Worker('js/dds-worker.js');
  const deal = (() => { const d = [...SUITS].flatMap(s => [...RANKS].map(r => s + r)); const h = { N: [], E: [], S: [], W: [] }; d.forEach((c, i) => h[SEATS[i % 4]].push(c)); return h; })();
  const dd = await new Promise(res => { w.onmessage = e => { if (e.data && e.data.done) res('solved'); }; w.onerror = e => res('error ' + e.message); w.postMessage({ k: 1, h: deal, st: 'N' }); setTimeout(() => res('timeout'), 20000); });
  w.terminate();
  return { n1: self.__N1 === 1, fetchN1: app.includes('__N1'), n3: self.__N3 === 1, fetchN3: app.includes('__N3'), dd, caches: (await caches.keys()).filter(k => k.startsWith('bridge-v')).sort().join(',') };
});
async function playSome(page, cards) {
  for (let i = 0; i < 400; i++) {
    const s = await page.evaluate(() => {
      if (!T || T.phase === 'done') return 99;
      if (T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true);
      else if (isMyTurn(T)) { const ts = turnSeat(T); if (T.phase === 'auction') doAct('call', 'P'); else doAct('card', ts, legalPlays(T.hands, T.play, T.contract, ts)[0]); }
      return T.phase === 'play' ? T.play.tricks.reduce((n, t) => n + t.cards.length, 0) : 0;
    });
    if (s >= cards) return s;
    await sleep(150);
  }
  return -1;
}
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = `http://localhost:${srv.address().port}/bridge/`;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'swh')), { channel: 'chrome', headless: true });
  await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) { localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })); localStorage.setItem('bt:me', JSON.stringify({ name: 'Tester', secret: 'sekret-123456' })); } });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errs = [];
  const watch = p => { p.on('pageerror', e => errs.push(String(e))); p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_|api\//.test(m.text())) errs.push(m.text()); }); };
  watch(page);

  // ---- version N: first visit, the service worker installs
  await page.goto(base); await page.evaluate(() => navigator.serviceWorker.ready); await sleep(1500);
  let r = await probe(page);
  console.log('N first visit     ', JSON.stringify(r));
  check(!r.n1 && !r.fetchN1 && r.dd === 'solved' && r.caches === 'bridge-vN', 'N: installed, solver works');
  // an old tab: mid-board practice on N
  await page.click('#practiceBtn');
  check(await playSome(page, 5) >= 5 || await page.evaluate(() => T.phase === 'done'), 'N: practice under way');
  await page.evaluate(() => { window.__same = 1; });

  // ---- deploy N1 (only app.js changed)
  log = []; ver = 'N1';
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  await page.waitForFunction(() => swUpdate === true, null, { timeout: 20000, polling: 20 }).catch(() => { });
  // the old tab, right away: it switched to the new worker as that began activating, before activate pinned it to N (pinsReady)
  const rOld = await probe(page);
  const got = log.map(x => x.p);
  console.log('N1 install downloaded:', JSON.stringify(got), log.reduce((s, x) => s + x.n, 0), 'bytes');
  check(got.includes('sw.js') && got.includes('js/min/app.js'), 'N1: sw.js and the changed app.js downloaded');
  check(!got.some(p => /compiled\.(wasm|js)$/.test(p)), 'N1: compiled.wasm and compiled.js not downloaded');
  check(got.every(p => p === 'sw.js' || p === 'js/min/app.js'), 'N1: nothing else downloaded (icons, CSS, other scripts, index.html)');
  // the new copy holds exactly N1's files
  const copyOf = (page, name) => page.evaluate(async name => {
    const c = await caches.open(name), keys = await c.keys();
    const out = {};
    for (const k of keys) { const b = new Uint8Array(await (await c.match(k)).arrayBuffer()); let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; out[new URL(k.url).pathname.replace(/^\/bridge\//, '') || 'index.html'] = h + ':' + b.length; }
    return out;
  }, name);
  const same = await copyOf(page, 'bridge-vN1');
  const sum = b => { let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; return h + ':' + b.length; };
  const coreN1 = Object.keys(JSON.parse(files.N1['sw.js'].toString().match(/^const HASH = (.*);$/m)[1])).map(u => u === './' ? 'index.html' : u);
  const bad = coreN1.filter(u => same[u] !== sum(files.N1[u]));
  check(!bad.length && Object.keys(same).length === coreN1.length, `N1 copy: all ${coreN1.length} files present and byte-equal to N1's ${bad.length ? JSON.stringify(bad) : ''}`);

  // ---- the old tab keeps N
  console.log('N tab at N1 switch', JSON.stringify(rOld));
  check(!rOld.n1 && !rOld.fetchN1 && rOld.dd === 'solved', 'old tab at the switch: gets N files, solver works');
  r = await probe(page);
  console.log('N tab after N1    ', JSON.stringify(r));
  check(await page.evaluate(() => window.__same === 1) && !r.n1 && !r.fetchN1 && r.dd === 'solved' && r.caches === 'bridge-vN,bridge-vN1', 'old tab: not reloaded mid-board, still gets N files, solver works, N copy kept');
  check(await playSome(page, 99) === 99, 'old tab: the board plays to the end');

  // ---- a new tab gets N1, its solver uses the copied compiled.wasm
  const p2 = await ctx.newPage(); watch(p2);
  await p2.goto(base); await sleep(1500);
  r = await probe(p2);
  console.log('new tab           ', JSON.stringify(r));
  check(r.n1 && r.fetchN1 && r.dd === 'solved', 'new tab: N1, solver works with the copied wasm');

  // ---- offline: N1 opens from its copy, practice and the solver work
  up = false;
  await p2.reload(); await sleep(1500);
  r = await probe(p2);
  console.log('offline           ', JSON.stringify(r));
  check(r.n1 && r.fetchN1 && r.dd === 'solved', 'offline: opens N1, solver works');
  await p2.click('#practiceBtn'); await sleep(800);
  check(await p2.evaluate(() => !!(T && T.local && T.hands)), 'offline: practice opens');
  up = true;

  // ---- N2: config.js changed: it is downloaded, the rest copied
  await page.close(); await sleep(11000);
  log = []; ver = 'N2';
  await p2.evaluate(() => goHome());
  await p2.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()));
  // waitForFunction treats a returned Promise as truthy, even when it resolves to false.
  const n2Deadline = Date.now() + 20000;
  while (!(await p2.evaluate(() => caches.has('bridge-vN2'))) && Date.now() < n2Deadline) await sleep(100);
  await sleep(2500);
  const got2 = log.map(x => x.p);
  console.log('N2 install downloaded:', JSON.stringify(got2));
  check(got2.includes('config.js') && !got2.includes('js/min/app.js') && !got2.includes('js/wasm/compiled.wasm'), 'N2: the changed file is downloaded; unchanged app.js and wasm copied');

  // ---- N3, but the server still hands out N2's app.js: the install fails, N2 stays
  // The page may reload itself while these run (the update takes over an idle home page: feature swreload), which kills
  // the evaluate ("Execution context was destroyed"); wait for the new page and ask again.
  const ev = async (page, fn) => {
    for (let i = 0; ; i++) {
      try { return await page.evaluate(fn); } catch (e) {
        if (i >= 20 || !/context was destroyed|navigat/i.test(e.message)) throw e;
        await page.waitForLoadState('load').catch(() => { }); await sleep(100);
      }
    }
  };
  const current = () => ev(p2, async () => { const r = await (await caches.open('bridge-meta')).match('meta'); return r ? (await r.json()).current : null; });
  const settled = () => ev(p2, () => navigator.serviceWorker.getRegistration().then(r => !!r && !r.installing && !r.waiting));
  log = []; ver = 'N3'; stale = true;
  await p2.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update()).catch(() => { }));
  for (let i = 0; i < 200 && !(log.filter(x => x.p === 'js/min/app.js').length >= 2 && await settled()); i++) await sleep(100);
  await sleep(1000);
  const appGets = log.filter(x => x.p === 'js/min/app.js');
  console.log('N3 stale install: app.js fetched', JSON.stringify(appGets), 'current', await current());
  // (Chrome may try the install a second time at once by itself)
  const tries = log.filter(x => x.p === 'sw.js').length;
  check(tries >= 1 && appGets.length === 2 * tries && appGets.every(x => x.noCache), `N3 stale: each install (${tries}) fetched app.js twice, past the HTTP cache`);
  check(await current() === 'bridge-vN2' && await settled(), 'N3 stale: the install failed, N2 is still the version');
  await p2.reload(); await sleep(1500);
  r = await probe(p2);
  console.log('after failed N3   ', JSON.stringify(r));
  check(r.n1 && r.fetchN1 && !r.n3 && !r.fetchN3 && r.dd === 'solved', 'after the failed install: the page is N2, solver works');

  // ---- the right app.js is served now: N3 installs (the browser would try again on a later visit)
  log = []; stale = false;
  await ev(p2, () => navigator.serviceWorker.getRegistration().then(r => r.update()).catch(() => { }));
  for (let i = 0; i < 200 && await current() !== 'bridge-vN3'; i++) await sleep(100);
  check(await current() === 'bridge-vN3', 'N3: installs once the right file is served');
  const got3 = log.map(x => x.p);
  console.log('N3 install downloaded:', JSON.stringify(got3));
  check(got3.includes('js/min/app.js') && !got3.includes('js/wasm/compiled.wasm'), 'N3: app.js downloaded, wasm still copied');
  await sleep(1000);
  const p3 = await ctx.newPage(); watch(p3);
  await p3.goto(base); await sleep(1500);
  r = await probe(p3);
  console.log('N3 new tab        ', JSON.stringify(r));
  check(r.n3 && r.fetchN3 && !r.n1 && r.dd === 'solved', 'N3: a new tab runs N3, solver works');
  const coreN3 = Object.keys(JSON.parse(files.N2['sw.js'].toString().match(/^const HASH = (.*);$/m)[1])).map(u => u === './' ? 'index.html' : u);
  const same3 = await copyOf(p3, 'bridge-vN3'), bad3 = coreN3.filter(u => same3[u] !== sum(files.N3[u]));
  check(!bad3.length && Object.keys(same3).length === coreN3.length, `N3 copy: all ${coreN3.length} files present and byte-equal to N3's (icon-192.png, not in HASH, too) ${bad3.length ? JSON.stringify(bad3) : ''}`);

  check(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 5)));
  console.log(fails ? `${fails} FAILED` : 'all ok');
  await ctx.close(); srv.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
