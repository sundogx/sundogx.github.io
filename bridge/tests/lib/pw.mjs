// Playwright helpers for the tests/*.pw.mjs scripts: playwright-core, a static server for bridge/, flags and checks.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/x.pw.mjs [--headed] [--only=a,b] ...
//   import { chromium, args, serve, checks, sleep } from './lib/pw.mjs';
//   const A = args();                                   // { headed: '1', only: 'a,b', ... } from --k[=v]
//   const srv = await serve({ route(p, req, res) { ... return true if answered } , delay: p => ms });
//   const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
//   const { check, done } = checks();  check(ok, 'message');  ...  await browser.close(); srv.close(); done();
// playwright-core is looked up in NODE_PATH, then the current folder, then bridge/node_modules.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..'); // bridge/
function loadPlaywright() {
  const tries = [...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean), process.cwd(), ROOT];
  for (const d of tries) { try { return createRequire(path.join(d, 'x.js'))('playwright-core'); } catch { } }
  throw new Error('playwright-core not found: npm i playwright-core in a scratch folder and set NODE_PATH=<that folder>/node_modules');
}
export const { chromium } = loadPlaywright();
export const sleep = ms => new Promise(r => setTimeout(r, ms));
// --k=v flags (and bare --k = '1'; bare words map to '1' too)
export const args = (argv = process.argv.slice(2)) => Object.fromEntries(argv.map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
export const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
// Serves bridge/ on 127.0.0.1 (a free port unless given). /config.js says "no server" (BRIDGE_API = '') unless api is
// given. realConfig (true, or a function called per request) serves the real config.js instead: the service worker's
// install checks config.js's bytes against sw.js HASH, so with the stand-in it always fails (the page then points at
// the real game server: block it with ctx.route(/workers\.dev/, r => r.abort())). route(p, req, res) may answer a path
// itself (return true); delay(p) holds a file back that many ms.
// Returns { base: 'http://localhost:<port>/', port, server, close() }.
export async function serve({ root = ROOT, port = 0, api = '', realConfig = false, route, delay } = {}) {
  const server = http.createServer(async (req, res) => {
    let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
    if (route && await route(p, req, res)) return;
    if (p === '/config.js' && !(typeof realConfig === 'function' ? realConfig() : realConfig)) { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(`window.BRIDGE_API = ${JSON.stringify(api)};`); }
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(root, p);
    if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const ms = delay && delay(p); if (ms) await sleep(ms);
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  });
  await new Promise(r => server.listen(port, '127.0.0.1', r));
  const p = server.address().port;
  return { server, port: p, base: `http://localhost:${p}/`, close: () => new Promise(r => { server.closeAllConnections?.(); server.close(r); }) };
}
// ok / FAIL lines; done() prints the summary and sets the exit code.
export function checks() {
  let fails = 0, n = 0;
  return {
    check(ok, m) { n++; console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; return ok; },
    get fails() { return fails; },
    done() { console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`); process.exitCode = fails ? 1 : 0; return fails; },
  };
}
// Card play's first row on the home page (#leadTrainerBtn's top, rounded) as shown, and with the buttons `ids` taken out
// (display:none). A feature button that must not move Card play passes when both match: a computed expectation, not a
// pinned pixel value that breaks whenever something above Card play changes (round 32: "Challenge a friend" moved it 48 px).
export const cardRowWithout = (page, ids) => page.evaluate(ids => {
  const top = () => Math.round(document.getElementById('leadTrainerBtn').getBoundingClientRect().top);
  const shown = top(), els = ids.map(id => document.getElementById(id)), old = els.map(e => e.style.display);
  els.forEach(e => { e.style.display = 'none'; });
  const without = top();
  els.forEach((e, i) => { e.style.display = old[i]; });
  return { shown, without };
}, ids);
