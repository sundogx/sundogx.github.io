// Service worker test: the old worker must not delete the new version's copy while it installs (feature: perf21).
// Version N1 changes js/min/app.js, and its install is slowed down (app.js answers after 4 s). Meanwhile a second tab
// opens: its hello makes the old worker tidy up (prune). Checks that the N1 copy survives, ends up with all of N1's
// files byte for byte, that N1 takes over, and that N1 then opens offline. N1 also changes index.html, and the server
// hands it out rewritten (as antivirus HTTPS scanning or a company proxy may): the page is saved as it comes, not
// turned down for not matching HASH.
// Needs playwright-core and Chrome:  NODE_PATH=<dir with playwright-core> node tests/swprune.pw.js .
const { chromium } = require('playwright-core');
const http = require('http'), fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');
const SRC = path.resolve(process.argv[2] || '.');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const hash = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
const base0 = {};
const walk = d => { for (const f of fs.readdirSync(path.join(SRC, d))) { const rel = d ? d + '/' + f : f; if (['ben', 'node_modules', 'tests', 'src', '.wrangler'].includes(rel)) continue; const st = fs.statSync(path.join(SRC, rel)); if (st.isDirectory()) walk(rel); else base0[rel] = fs.readFileSync(path.join(SRC, rel)); } };
walk('');
function build(v, change = {}) {
  const out = { ...base0, ...change };
  let sw = out['sw.js'].toString().replace(/const CACHE = '[^']*'/, `const CACHE = 'bridge-v${v}'`);
  const H = JSON.parse(sw.match(/^const HASH = (.*);$/m)[1]);
  for (const u of Object.keys(H)) H[u] = hash(out[u === './' ? 'index.html' : u]);
  sw = sw.replace(/^const HASH = .*$/m, () => 'const HASH = ' + JSON.stringify(H) + ';');
  out['sw.js'] = Buffer.from(sw);
  return out;
}
const files = { N: build('N'), N1: build('N1', { 'js/min/app.js': Buffer.from(base0['js/min/app.js'].toString() + "\n;self.__N1 = 1;\n"), 'index.html': Buffer.from(base0['index.html'].toString() + '\n<!-- N1 -->\n') }) };
const proxied = Buffer.from(files.N1['index.html'].toString().replace('</head>', '<script>/* injected by a proxy */</script></head>'));
let ver = 'N', up = true, slow = false, slowHit = false;
const srv = http.createServer((req, res) => {
  if (!up) { req.socket.destroy(); return; }
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/^\/bridge\//, '');
  if (p === '' || p.endsWith('/')) p += 'index.html';
  const v = ver, f = v === 'N1' && p === 'index.html' ? proxied : files[v][p];
  if (!f) { res.writeHead(404); return res.end(); }
  const send = () => { res.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'cache-control': 'max-age=600' }); res.end(f); };
  if (slow && v === 'N1' && p === 'js/min/app.js') { slowHit = true; setTimeout(send, 4000); } else send();
});
let fails = 0;
const check = (ok, msg) => { console.log((ok ? 'ok   ' : 'FAIL ') + msg); if (!ok) fails++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sum = b => { let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; return h + ':' + b.length; };
(async () => {
  await new Promise(r => srv.listen(0, r));
  const base = `http://localhost:${srv.address().port}/bridge/`;
  const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(os.tmpdir(), 'swp')), { channel: 'chrome', headless: true });
  const page = ctx.pages()[0] || await ctx.newPage();
  const errs = [];
  const watch = p => p.on('pageerror', e => errs.push(String(e)));
  watch(page);
  await page.goto(base); await page.evaluate(() => navigator.serviceWorker.ready); await sleep(1500);
  const keys = p => p.evaluate(async () => (await caches.keys()).filter(k => k.startsWith('bridge-v')).sort().join(','));
  check(await keys(page) === 'bridge-vN', 'N installed');

  ver = 'N1'; slow = true;
  page.evaluate(() => navigator.serviceWorker.getRegistration().then(r => r.update())).catch(() => { });
  for (let i = 0; i < 50 && !slowHit; i++) await sleep(100);
  check(slowHit, 'N1 is installing (its app.js is on the way)');
  const p2 = await ctx.newPage(); watch(p2);
  await p2.goto(base); await sleep(800); // its hello: the old worker prunes
  const mid = await keys(page);
  console.log('mid-install, after a second tab\'s hello:', mid);
  check(mid === 'bridge-vN,bridge-vN1', 'the N1 copy survives the old worker tidying up during the install');
  // (the home-screen page reloads itself onto N1 meanwhile)
  const current = () => p2.evaluate(async () => { const r = await (await caches.open('bridge-meta')).match('meta'); return r ? (await r.json()).current : null; }).catch(() => null);
  for (let i = 0; i < 150 && await current() !== 'bridge-vN1'; i++) await sleep(100);
  check(await current() === 'bridge-vN1', 'N1 took over');
  const p4 = await ctx.newPage(); watch(p4); await p4.goto(base); await sleep(1000);
  const copy = await p4.evaluate(async () => {
    const c = await caches.open('bridge-vN1'), out = {};
    for (const k of await c.keys()) { const b = new Uint8Array(await (await c.match(k)).arrayBuffer()); let h = 0; for (const x of b) h = (h * 31 + x) >>> 0; out[new URL(k.url).pathname.replace(/^\/bridge\//, '') || 'index.html'] = h + ':' + b.length; }
    return out;
  });
  const core = Object.keys(JSON.parse(files.N1['sw.js'].toString().match(/^const HASH = (.*);$/m)[1])).map(u => u === './' ? 'index.html' : u);
  const bad = core.filter(u => copy[u] !== sum(u === 'index.html' ? proxied : files.N1[u]));
  check(!bad.length && Object.keys(copy).length === core.length, `N1 copy: all ${core.length} files present and byte-equal to N1's, index.html as the proxy rewrote it (${Object.keys(copy).length} saved) ${bad.length ? JSON.stringify(bad.slice(0, 5)) : ''}`);

  up = false;
  const p3 = await ctx.newPage(); watch(p3);
  let off = null;
  try { await p3.goto(base, { timeout: 8000 }); await sleep(1500); off = await p3.evaluate(() => ({ n1: self.__N1 === 1, app: typeof T !== 'undefined' })); } catch (e) { off = { error: e.message.split('\n')[0] }; }
  console.log('offline', JSON.stringify(off));
  check(off && off.n1 && off.app, 'offline: N1 opens');
  check(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 5)));
  console.log(fails ? `${fails} FAILED` : 'all ok');
  await ctx.close(); srv.close(); process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
