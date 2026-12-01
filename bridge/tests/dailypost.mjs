// Server test (round 21): Lobby.dailyPost checks from memory (src/worker.js). Runs the Lobby of src/worker.js and of the
// version at a base commit in Node (stub for 'cloudflare:workers', mock storage) on the same posts and checks every
// answer (ok, 409 already played, 429 too many from one address, 503 board full), every leaderboard and the stored rows,
// across a wake (a new instance on the same storage) and the day's alarm. Prints the rows read a post.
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
  constructor() { this.m = new Map(); this.read = 0; this.alarm = null; }
  async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) { r.set(x, v8.deserialize(this.m.get(x))); this.read++; } return r; } this.read++; return this.m.has(k) ? v8.deserialize(this.m.get(k)) : undefined; }
  async put(k, v) { if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) this.m.set(a, v8.serialize(b)); } else this.m.set(k, v8.serialize(v)); }
  async delete(k) { for (const x of [].concat(k)) this.m.delete(x); }
  async list({ prefix = '' } = {}) { const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); this.read += ks.length; return new Map(ks.map(k => [k, v8.deserialize(this.m.get(k))])); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(at) { this.alarm = at; }
  async getAlarm() { return this.alarm; }
  value(k) { return v8.deserialize(this.m.get(k)); }
}
const rnd = (() => { let s = 777; return () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296; })();
const so = new Storage(), sn = new Storage();
await so.put('n:3', 4990); await sn.put('n:3', 4990); // board 3 nearly full: 503 after 10 posts
let o = new OLD.Lobby({ storage: so }, {}), n = new NEW.Lobby({ storage: sn }, {});
const players = Array.from({ length: 120 }, (_, i) => 'u' + String(i).padStart(16, '0'));
const counts = {}; let posts = 0, readO = 0, readN = 0;
const sameStore = () => assert.deepEqual([...sn.m.keys()].sort().map(k => [k, sn.value(k)]), [...so.m.keys()].sort().map(k => [k, so.value(k)]), 'stored rows differ');
fakeNow = 1.8e12;
for (let i = 0; i < 4000; i++) {
  fakeNow += Math.floor(rnd() * 20000);
  const r = rnd();
  if (r < 0.01) { o = new OLD.Lobby({ storage: so }, {}); n = new NEW.Lobby({ storage: sn }, {}); continue; } // a wake
  if (r < 0.012) { fakeNow += 32 * 24 * 3600e3; await o.alarm(); await n.alarm(); sameStore(); continue; } // the day's alarm
  if (r < 0.2) { const uid = rnd() < 0.2 ? '' : players[Math.floor(rnd() * players.length)]; assert.equal(JSON.stringify(await n.dailyGet(uid)), JSON.stringify(await o.dailyGet(uid))); continue; }
  const uid = players[Math.floor(rnd() * players.length)], board = 1 + Math.floor(rnd() * 4);
  const rec = { uid, name: 'P' + uid.slice(-3), board, contract: null, declTricks: null, score: [-100, 110, 140, 420][Math.floor(rnd() * 4)] };
  const ip = 'ip' + Math.floor(rnd() * 6); // few addresses: some go over 40 an hour
  const r0 = so.read, r1 = sn.read;
  const a = await o.dailyPost(structuredClone(rec), ip), b = await n.dailyPost(structuredClone(rec), ip);
  readO += so.read - r0; readN += sn.read - r1; posts++;
  assert.deepEqual(b, a, 'answer differs at post ' + posts);
  const k = a.ok ? 'ok' : a.status; counts[k] = (counts[k] || 0) + 1;
  if (posts % 50 === 0) sameStore();
}
sameStore();
for (const k of ['ok', 409, 429, 503]) assert.ok(counts[k] > 0, 'no ' + k + ' answers: the test needs them');
console.log(`dailypost: ${posts} posts (${JSON.stringify(counts)}), answers, leaderboards and stored rows identical to ${base}; rows read a post ${(readO / posts).toFixed(2)} -> ${(readN / posts).toFixed(2)} (leaderboard lists included)`);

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
  console.log(`daily ${N} results, first read after a wake: ${base} ${med(wo)} ms, new ${med(wn)} ms; leaderboards identical`);
}
