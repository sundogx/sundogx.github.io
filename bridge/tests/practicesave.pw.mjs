// Practice save (feature: perf20): the live board ('bt:practice') and the finished boards ('bt:practice-hist') are
// saved apart. Real Chrome, 4x CPU throttle. Checks that a saved table in the old single-key format still loads (home
// label, Continue practice with its 60 boards), is rewritten in the new format, survives reloads and a finished board;
// and measures one save (stringify + localStorage.setItem) the old way and the new way with 60 boards played.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/practicesave.pw.mjs [--root=<bridge dir>]
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = A.root ? path.resolve(A.root) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (p.startsWith('/api/')) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"tables":[]}'); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const ctx = await browser.newContext({ serviceWorkers: 'block' });
await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) { localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })); localStorage.setItem('bt:me', JSON.stringify({ name: 'Tester', secret: 'sekret-123456' })); } });
const page = await ctx.newPage(); const errs = [];
page.on('pageerror', e => errs.push(String(e)));
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
async function playTo(stop) {
  for (let i = 0; i < 800; i++) {
    const s = await page.evaluate(() => {
      if (!T) return 'none';
      if (T.phase === 'done') return 'done';
      if (T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true);
      else if (isMyTurn(T)) { const ts = turnSeat(T); if (T.phase === 'auction') doAct('call', 'P'); else doAct('card', ts, legalPlays(T.hands, T.play, T.contract, ts)[0]); }
      return T.phase;
    });
    if (stop(s)) return s;
    await sleep(100);
  }
  return 'timeout';
}
await page.goto(BASE); await sleep(800);
// one real finished board, as practice records it
await page.click('#practiceBtn');
check(await playTo(s => s === 'done') === 'done', 'a practice board played to the end');
// the old format: one key, the table with its last 60 boards (what main e823147 wrote)
await page.evaluate(() => {
  const rec = T.history[T.history.length - 1];
  T.history = Array.from({ length: 60 }, (_, i) => ({ ...structuredClone(rec), board: i + 1 }));
  T.board = 60;
  window.__old = { ...T, history: T.history.slice(-60), chat: T.chat.slice(-60), claim: null, savedAt: Date.now() };
});
// ---- the cost of one save, 4x CPU
const cdp = await ctx.newCDPSession(page);
const measure = () => page.evaluate(() => {
  const med = a => a.sort((x, y) => x - y)[a.length >> 1];
  const time = fn => { const r = []; for (let i = 0; i < 9; i++) { const t0 = performance.now(); for (let j = 0; j < 10; j++) fn(); r.push((performance.now() - t0) / 10); } return +med(r).toFixed(3); }; // ms per call: median of 9 batches of 10
  const oldSave = () => localStorage.setItem('bt:practice-old', JSON.stringify({ ...T, history: T.history.slice(-60), chat: T.chat.slice(-60), claim: null, savedAt: Date.now() }));
  const strOld = () => JSON.stringify({ ...T, history: T.history.slice(-60), chat: T.chat.slice(-60), claim: null, savedAt: Date.now() });
  const strLive = () => JSON.stringify({ ...T, history: [], histN: 60, chat: T.chat.slice(-60), claim: null, savedAt: Date.now() });
  writePractice(true);
  const r = {
    oldChars: strOld().length, liveChars: localStorage.getItem('bt:practice').length, histChars: localStorage.getItem('bt:practice-hist').length,
    oldStringifyMs: time(strOld), newStringifyMs: time(strLive),
    oldSaveMs: time(oldSave), newSaveMs: time(() => writePractice(false)), newBoardEndSaveMs: time(() => writePractice(true)),
    oldParseMs: time(() => JSON.parse(localStorage.getItem('bt:practice-old'))), newLabelParseMs: time(() => savedPracticeLive()),
  };
  localStorage.removeItem('bt:practice-old');
  return r;
});
const cost1 = await measure();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
const cost = await measure();
await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
console.log('save cost, 60 boards, 1x CPU (ms per call):', JSON.stringify(cost1));
console.log('save cost, 60 boards, 4x CPU (ms per call):', JSON.stringify(cost));
check(cost.liveChars < 10000 && cost.newSaveMs < cost.oldSaveMs, 'a save during play writes only the live board');

// ---- the old format still loads, and is rewritten in the new format
await page.evaluate(() => { const o = window.__old; goHome(); localStorage.removeItem('bt:practice-hist'); localStorage.setItem('bt:practice', JSON.stringify(o)); });
await page.reload(); await sleep(800);
check(await page.evaluate(() => /Continue practice/.test($('practiceBtn').textContent) && /Board 60, 60 played/.test($('practiceNote').textContent)), 'old format: home label "Board 60, 60 played"');
await page.click('#practiceBtn'); await sleep(300);
check(await page.evaluate(() => T && T.history.length === 60 && T.history[59].board === 60 && T.board === 60), 'old format: Continue practice has its 60 boards');
await page.evaluate(() => flushPractice());
let st = await page.evaluate(() => { const l = JSON.parse(localStorage.getItem('bt:practice')), h = JSON.parse(localStorage.getItem('bt:practice-hist')); return { histN: l.histN, lh: l.history.length, hid: h.id === l.id, hn: h.history.length }; });
check(st.histN === 60 && st.lh === 0 && st.hid && st.hn === 60, 'rewritten in the new format ' + JSON.stringify(st));
// ---- new format: reload, Continue, play the next board to the end
await page.reload(); await sleep(800);
check(await page.evaluate(() => /Board 60, 60 played/.test($('practiceNote').textContent)), 'new format: home label');
await page.click('#practiceBtn'); await sleep(300);
check(await page.evaluate(() => T.history.length === 60 && T.history[0].board === 1), 'new format: Continue practice has its 60 boards');
await page.evaluate(() => doAct('next')); await sleep(300);
const b0 = await page.evaluate(() => T.board);
await sleep(1500);
// count the writes of each key from here on: during play only the live board is written. Round 27: the new board's
// first save (which writes the history key once, its signature being new after the reload) is flushed first, and each
// write is tagged with the phase it happened in, so a slow poll that sees 'done' only after the board-end save
// (debounced 400 ms) doesn't count that save as one made during play
await page.evaluate(() => { flushPractice(); window.__w = {}; const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { const kk = k + (T && T.phase === 'done' ? '@done' : ''); window.__w[kk] = (window.__w[kk] || 0) + 1; return set.call(this, k, v); }; });
const midPlay = await playTo(s => s === 'done');
const w = await page.evaluate(() => window.__w);
await sleep(1000);
const w2 = await page.evaluate(() => window.__w);
console.log('writes during the board:', JSON.stringify(w), 'after it ended:', JSON.stringify(w2));
check(midPlay === 'done', 'next board played to the end');
check(w['bt:practice'] >= 3 && !w['bt:practice-hist'], 'during play only the live board is written');
check(w2['bt:practice-hist@done'] === 1 && !w2['bt:practice-hist'], 'the history key is written once, when the board ends');
st = await page.evaluate(() => { const h = JSON.parse(localStorage.getItem('bt:practice-hist')); return { n: h.history.length, last: h.history[59].board, mem: T.history.length }; });
check(st.n === 60 && st.last === b0 && st.mem === 61, 'board end: the history key saved with the new board (last 60) ' + JSON.stringify(st));
await page.reload(); await sleep(800);
check(await page.evaluate(() => /Board \d+, 60 played/.test($('practiceNote').textContent)), 'after reload: label');
await page.click('#practiceBtn'); await sleep(300);
check(await page.evaluate(b => T.board === b && T.phase === 'done' && T.history.length === 60 && T.history[59].board === b, b0), 'after reload: the finished board and its history are back');
// a fresh practice table (another id) does not pick up the old history
await page.evaluate(() => { goHome(); startPractice(true); }); await sleep(300);
await page.evaluate(() => flushPractice()); await page.reload(); await sleep(800);
await page.click('#practiceBtn'); await sleep(300);
check(await page.evaluate(() => T.history.length === 0 && T.board === 1), 'New practice: starts with no history');
check(!errs.length, 'no page errors ' + JSON.stringify(errs.slice(0, 3)));
console.log(fails ? fails + ' FAILED' : 'all ok');
await browser.close(); server.close(); process.exit(fails ? 1 : 0);
