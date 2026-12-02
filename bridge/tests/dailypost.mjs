// Server test (rounds 21-22): Lobby daily results (src/worker.js). Runs the Lobby of src/worker.js and of the
// version at a base commit in Node (stub for 'cloudflare:workers', mock storage) on the same posts and checks every
// answer (ok, 409 already played, 429 too many from one address, 503 board full), every leaderboard and the stored
// results (as records: the base keeps one row a result, round 22 keeps column chunks), across a wake (a new instance
// on the same storage), the day's alarm, and a day stored by the base being taken over (copied into chunks).
// Prints the rows read and written a post, and the CPU of the first read after a wake.
// usage: node build.mjs && node --expose-gc tests/dailypost.mjs [base=bebf03f]
import { execFileSync } from 'child_process';
import fs from 'fs'; import v8 from 'v8'; import os from 'os'; import path from 'path'; import assert from 'assert';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'bebf03f';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dailypost-'));
const stub = { name: 'cf', setup(b) {
  b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'cf', namespace: 'cf' }));
  b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' }));
} };
async function bundle(name, contents) {
  const out = path.join(tmp, name + '.mjs');
  await esbuild.build({ stdin: { contents, resolveDir: path.join(root, 'src'), sourcefile: name + '.js' }, bundle: true, format: 'esm', platform: 'neutral', outfile: out, plugins: [stub], logLevel: 'error' });
  return import(pathToFileURL(out).href);
}
globalThis.WebSocketRequestResponsePair = class { constructor(a, b) { this.a = a; this.b = b; } };
const OLD = await bundle('old', execFileSync('git', ['show', base + ':bridge/src/worker.js'], { cwd: root }).toString());
const NEW = await bundle('new', fs.readFileSync(path.join(root, 'src/worker.js'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });

let fakeNow = 0; Date.now = () => fakeNow;
class Storage { // values kept serialised (v8.serialize), as the Durable Object's SQLite store does: a read deserialises
  constructor() { this.m = new Map(); this.read = 0; this.written = 0; this.alarm = null; }
  async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) { r.set(x, v8.deserialize(this.m.get(x))); this.read++; } return r; } this.read++; return this.m.has(k) ? v8.deserialize(this.m.get(k)) : undefined; }
  async put(k, v) { if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) { this.m.set(a, v8.serialize(b)); this.written++; } } else { this.m.set(k, v8.serialize(v)); this.written++; } }
  async delete(k) { for (const x of [].concat(k)) this.m.delete(x); }
  async list({ prefix = '' } = {}) { const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); this.read += ks.length; return new Map(ks.map(k => [k, v8.deserialize(this.m.get(k))])); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(at) { this.alarm = at; }
  async getAlarm() { return this.alarm; }
  value(k) { return v8.deserialize(this.m.get(k)); }
  copy() { const s = new Storage(); s.m = new Map(this.m); s.alarm = this.alarm; return s; }
}
// The results stored, as records sorted by key (base: 'r:' rows and 'n:' counts; round 22: 'k:' chunks, whose last
// chunk a board holds the count), and the rest of the keys as they are.
function records(st) {
  const rows = [], n = {}, other = [];
  const ks = [...st.m.keys()].sort();
  const chunked = ks.some(k => k.startsWith('k:'));
  for (const k of ks) {
    const v = st.value(k);
    if (k.startsWith('k:')) { const b = +k.split(':')[1]; n[b] = v.n; v.u.forEach((u, i) => rows.push(['r:' + b + ':' + u, { uid: u, name: v.m[i], board: b, contract: v.c[i] == null ? null : JSON.parse(v.c[i]), declTricks: v.t[i], score: v.s[i], at: v.a[i] }])); }
    else if (k.startsWith('r:') || k.startsWith('n:')) { if (!chunked) { if (k[0] === 'r') rows.push([k, v]); else n[k.slice(2)] = v; } }
    else other.push([k, v]);
  }
  for (const b in n) if (!n[b]) delete n[b];
  return { rows: rows.sort((x, y) => x[0] < y[0] ? -1 : 1), n, other };
}
const rnd = (() => { let s = 777; return () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296; })();
let so = new Storage(), sn = new Storage();
await so.put('n:3', 4990); await sn.put('n:3', 4990); // board 3 nearly full: 503 after 10 posts (and the new Lobby takes over a day stored the old way)
let o = new OLD.Lobby({ storage: so }, {}), n = new NEW.Lobby({ storage: sn }, {});
const players = Array.from({ length: 120 }, (_, i) => 'u' + String(i).padStart(16, '0'));
const counts = {}; let posts = 0, readO = 0, readN = 0, wroteO = 0, wroteN = 0, okPosts = 0, takeovers = 0;
const sameStore = () => assert.deepEqual(records(sn), records(so), 'stored results differ');
fakeNow = 1.8e12;
for (let i = 0; i < 4000; i++) {
  fakeNow += Math.floor(rnd() * 20000);
  const r = rnd();
  if (r < 0.01) { // a wake; now and then on a day stored by the base (as on the day this change goes live)
    if (rnd() < 0.3) { sn = so.copy(); takeovers++; }
    o = new OLD.Lobby({ storage: so }, {}); n = new NEW.Lobby({ storage: sn }, {}); continue;
  }
  if (r < 0.012) { fakeNow += 32 * 24 * 3600e3; await o.alarm(); await n.alarm(); sameStore(); continue; } // the day's alarm
  if (r < 0.2) { const uid = rnd() < 0.2 ? '' : players[Math.floor(rnd() * players.length)]; assert.equal(JSON.stringify(await n.dailyGet(uid)), JSON.stringify(await o.dailyGet(uid))); continue; }
  const uid = players[Math.floor(rnd() * players.length)], board = 1 + Math.floor(rnd() * 4);
  const rec = { uid, name: 'P' + uid.slice(-3), board, contract: null, declTricks: null, score: [-100, 110, 140, 420][Math.floor(rnd() * 4)] };
  const ip = 'ip' + Math.floor(rnd() * 6); // few addresses: some go over 40 an hour
  const r0 = so.read, r1 = sn.read, w0 = so.written, w1 = sn.written;
  const a = await o.dailyPost(structuredClone(rec), ip), b = await n.dailyPost(structuredClone(rec), ip);
  readO += so.read - r0; readN += sn.read - r1; posts++;
  if (a.ok) { okPosts++; wroteO += so.written - w0; wroteN += sn.written - w1; }
  assert.deepEqual(b, a, 'answer differs at post ' + posts);
  const k = a.ok ? 'ok' : a.status; counts[k] = (counts[k] || 0) + 1;
  if (posts % 50 === 0) sameStore();
}
sameStore();
for (const k of ['ok', 409, 429, 503]) assert.ok(counts[k] > 0, 'no ' + k + ' answers: the test needs them');
console.log(`dailypost: ${posts} posts (${JSON.stringify(counts)}), answers, leaderboards and stored rows identical to ${base} (${takeovers} takeovers of a day stored the old way); rows read a post ${(readO / posts).toFixed(2)} -> ${(readN / posts).toFixed(2)} (leaderboard lists included); rows written an accepted post ${(wroteO / okPosts).toFixed(3)} -> ${(wroteN / okPosts).toFixed(3)} (takeovers and the day's mark included)`);

// ---------- rollback: the base posts on a day after this version stored it in chunks; this version folds its rows in ----------
for (const start of ['new', 'old']) { // a day begun by this version, or by the base and taken over
  const sn = new Storage(), sr = new Storage(); // sr: what the leaderboard must show (every result kept, as rows)
  fakeNow = 2.0e12;
  const mk = (i, board) => ({ uid: 'w' + String(i % 37).padStart(16, '0'), name: 'W' + i, board, contract: { level: 1 + i % 7, strain: 'CDHSN'[i % 5], declarer: 'NESW'[i % 4], doubled: i % 3 }, declTricks: 7 + i % 6, score: [-100, 110, 140, 420, 620][i % 5] });
  const keep = async rec => { const k = 'r:' + rec.board + ':' + rec.uid; if (!(await sr.get(k))) await sr.put(k, { ...rec, at: fakeNow }); };
  let i = 0;
  const post = async (L, n) => { for (let j = 0; j < n; j++, i++) { fakeNow += 1000; const rec = mk(i, 1 + i % 4); const r = await L.dailyPost(structuredClone(rec), 'q' + i); if (r.ok) await keep(rec); } };
  const check = async (what) => { const L = new NEW.Lobby({ storage: sn }, {}), R = new OLD.Lobby({ storage: sr }, {}); for (const u of ['', 'w' + '0'.repeat(15) + '3', 'w' + '0'.repeat(14) + '20']) assert.equal(JSON.stringify(await L.dailyGet(u)), JSON.stringify(await R.dailyGet(u)), what); return L; };
  await post(start === 'new' ? new NEW.Lobby({ storage: sn }, {}) : new OLD.Lobby({ storage: sn }, {}), 40);
  await check(start + ': before the rollback');
  await post(new OLD.Lobby({ storage: sn }, {}), 30); // the base, after a rollback: some uids post a second time (it can't see the chunks): the first result stays
  const L = await check(start + ': back on this version after the rollback');
  await post(L, 20); await check(start + ': posts after');
  await post(new OLD.Lobby({ storage: sn }, {}), 25); await check(start + ': a second rollback');
  const w0 = sn.written; await check(start + ': a wake with nothing new'); assert.equal(sn.written, w0, 'a wake with nothing new from the base wrote rows');
}
console.log('rollback: results the base posted after the chunks were made are folded in (days begun by either version); leaderboards identical');

// ---------- a past day (read only): built from the old rows without writing; a post then writes the chunks ----------
{
  const so = new Storage(), sn = new Storage();
  fakeNow = 2.1e12;
  for (let i = 0; i < 300; i++) { const rec = { uid: 'v' + String(i).padStart(16, '0'), name: 'V' + i, board: 1 + i % 4, contract: null, declTricks: null, score: [-100, 110, 140][i % 3] }; await new OLD.Lobby({ storage: so }, {}).dailyPost(structuredClone(rec), 'z' + i); }
  for (const [k, v] of so.m) sn.m.set(k, v);
  const w0 = sn.written, L = new NEW.Lobby({ storage: sn }, {}), R = new OLD.Lobby({ storage: so }, {});
  assert.equal(JSON.stringify(await L.dailyGet('v' + '0'.repeat(15) + '7', false)), JSON.stringify(await R.dailyGet('v' + '0'.repeat(15) + '7')), 'read-only leaderboard differs');
  assert.equal(sn.written, w0, 'a read of a past day wrote rows');
  assert.equal(JSON.stringify(await new NEW.Lobby({ storage: sn }, {}).dailyGet('', false)), JSON.stringify(await R.dailyGet('')), 'read-only leaderboard differs at a second wake');
  const rec = { uid: 'v' + '9'.repeat(16), name: 'Late', board: 2, contract: null, declTricks: null, score: 140 };
  assert.deepEqual(await L.dailyPost(structuredClone(rec), 'late'), await R.dailyPost(structuredClone(rec), 'late'));
  assert.ok([...sn.m.keys()].some(k => k.startsWith('k:4:')), 'a post after a read-only load did not write the chunks');
  assert.equal(JSON.stringify(await new NEW.Lobby({ storage: sn }, {}).dailyGet('')), JSON.stringify(await R.dailyGet('')), 'leaderboard differs after the chunks were written');
  console.log('past day: read without writing (identical leaderboards); a later post writes the chunks');
}

// ---------- the first read after a wake: identical leaderboards (and its CPU) at 4,000 and 20,000 results ----------
const cpu = () => process.cpuUsage().user / 1000;
for (const N of [4000, 20000]) {
  const rows = [];
  for (let i = 0; i < N; i++) { const board = 1 + (i % 4), uid = 'u' + String(i * 7919 % 100003).padStart(16, '0'); rows.push(['r:' + board + ':' + uid, { uid, name: 'N' + i, board, contract: i % 9 ? { level: 1 + i % 7, strain: 'CDHSN'[i % 5], declarer: 'NESW'[i % 4], doubled: i % 3 } : null, declTricks: i % 9 ? 7 + i % 6 : null, score: [-300, -100, 110, 140, 420, 620][Math.floor(rnd() * 6)], at: 1 }]); }
  const fill = st => { for (const [k, v] of rows) st.put(k, v); for (let b = 1; b <= 4; b++) st.put('n:' + b, N / 4); st.put('daily', 1); };
  const so = new Storage(), sn = new Storage(); fill(so); fill(sn);
  fakeNow = 1.9e12;
  const uids = rows.filter((_, i) => i % 997 === 0).map(r => r[1].uid).concat(['']);
  const o = new OLD.Lobby({ storage: so }, {});
  const t = [];
  for (let w = 0; w < 3; w++) { // three wakes, with posts after the second
    const n = new NEW.Lobby({ storage: sn }, {}), c0 = cpu(), got = await n.dailyGet(uids[0]); t.push(cpu() - c0);
    assert.ok(JSON.stringify(got) === JSON.stringify(await o.dailyGet(uids[0])), `wake ${w + 1} at ${N}: leaderboard differs`);
    for (const u of uids) assert.ok(JSON.stringify(await n.dailyGet(u)) === JSON.stringify(await o.dailyGet(u)), 'leaderboard differs');
    if (w === 1) for (let i = 0; i < 30; i++) { // posts, then a fresh wake must agree
      fakeNow += 1000; const rec = { uid: 'x' + i, name: 'X' + i, board: 1 + (i % 4), contract: { level: 3, strain: 'N', declarer: 'S', doubled: 0 }, declTricks: 9, score: 400 + i % 3 * 30 };
      assert.deepEqual(await n.dailyPost(structuredClone(rec), 'p' + i), await o.dailyPost(structuredClone(rec), 'p' + i));
      assert.ok(JSON.stringify(await n.dailyGet('x' + i)) === JSON.stringify(await o.dailyGet('x' + i)), 'leaderboard differs after a post');
    }
  }
  const n4 = new NEW.Lobby({ storage: sn }, {});
  for (const u of uids.concat(['x3', 'x17'])) assert.ok(JSON.stringify(await n4.dailyGet(u)) === JSON.stringify(await o.dailyGet(u)), 'leaderboard differs after a wake');
  // CPU of the first read after a wake: median of 7 (node --expose-gc: heap emptied first)
  const wake = async (M, st) => { if (globalThis.gc) gc(); const L = new M.Lobby({ storage: st }, {}), c0 = cpu(); await L.dailyGet(uids[0]); return cpu() - c0; };
  const med = a => a.sort((x, y) => x - y)[a.length >> 1].toFixed(1);
  const wo = [], wn = []; for (let i = 0; i < 7; i++) { wo.push(await wake(OLD, so)); wn.push(await wake(NEW, sn)); }
  const r0 = so.read, r1 = sn.read; await new OLD.Lobby({ storage: so }, {}).dailyGet(''); await new NEW.Lobby({ storage: sn }, {}).dailyGet('');
  console.log(`daily ${N} results, first read after a wake: ${base} ${med(wo)} ms, new ${med(wn)} ms (the first, which copies the old rows into chunks: ${t[0].toFixed(1)} ms); rows read ${so.read - r0} -> ${sn.read - r1}; leaderboards identical`);
}
