// Server unit test and bench (round 20): runs src/worker.js against the version at a base commit, in Node, with a stub
// for 'cloudflare:workers' and a mock storage that counts rows. Checks that
//   - the daily leaderboard (Lobby dailyPost/dailyGet) gives byte-identical answers, including after a wake,
//   - the lobby's table list (Lobby update/remove/list) gives identical answers,
//   - a robot table (TableRoom alarms, onlookers) plays the same moves and sends the same messages,
// and prints the CPU time and storage rows read before and after.
// usage: node build.mjs && node tests/serverbench.mjs [base=e823147] [rows=1000,4000,20000]
// (needs git and the esbuild package from wrangler's install; times are indicative on a loaded machine)
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path'; import assert from 'assert';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'e823147';
const SIZES = (process.argv[3] || '1000,4000,20000').split(',').map(Number);

// ---------- bundle both versions ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'srvbench-'));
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
const oldSrc = execFileSync('git', ['show', base + ':bridge/src/worker.js'], { cwd: root }).toString();
const OLD = await bundle('old', oldSrc), NEW = await bundle('new', fs.readFileSync(path.join(root, 'src/worker.js'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });

// ---------- mock Durable Object storage (counts rows read and written) ----------
let fakeNow = 0; const realNow = Date.now; Date.now = () => fakeNow || realNow();
class Storage {
  constructor() { this.m = new Map(); this.read = 0; this.written = 0; this.alarm = null; }
  async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) { r.set(x, structuredClone(this.m.get(x))); this.read++; } return r; } this.read++; return structuredClone(this.m.get(k)); }
  async put(k, v) { if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) { this.m.set(a, structuredClone(b)); this.written++; } } else { this.m.set(k, structuredClone(v)); this.written++; } }
  async delete(k) { for (const x of [].concat(k)) { this.m.delete(x); this.written++; } }
  async list({ prefix = '', limit = Infinity } = {}) {
    const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort().slice(0, limit);
    this.read += ks.length; return new Map(ks.map(k => [k, structuredClone(this.m.get(k))]));
  }
  async deleteAll() { this.m.clear(); }
  async setAlarm(at) { this.alarm = at; this.written++; }
  async getAlarm() { return this.alarm; }
  async deleteAlarm() { this.alarm = null; }
}
const cpu = () => process.cpuUsage().user / 1000;
const rnd = (() => { let s = 12345; return () => (s = (Math.imul(s, 1103515245) + 12345) >>> 0) / 4294967296; })();
const hex16 = () => Array.from({ length: 16 }, () => '0123456789abcdef'[Math.floor(rnd() * 16)]).join('');
const SCORES = [-300, -200, -100, -50, 110, 140, 170, 420, 450, 620, 650, 980];

// ---------- 1. daily leaderboard: identical answers ----------
// (second run: few scores and many players, so many ties in the overall ranking)
for (const [NP, POSTS, SC] of [[160, 700, SCORES], [500, 1500, [-100, 110, 140]]]) {
  const env = {};
  const mk = (M, st) => new M.Lobby({ storage: st }, env);
  const so = new Storage(), sn = new Storage();
  const o = mk(OLD, so), n = mk(NEW, sn);
  const players = Array.from({ length: NP }, (_, i) => ({ uid: 'u' + hex16(), name: 'P' + i }));
  let checks = 0;
  const same = async (uid, n2 = n) => { assert.equal(JSON.stringify(await n2.dailyGet(uid)), JSON.stringify(await o.dailyGet(uid))); checks++; };
  await same(''); // empty day
  for (let i = 0; i < POSTS; i++) {
    fakeNow = 1.7e12 + i * 7000; // (> 5 s apart: the old table is rebuilt at least every 5 s anyway)
    const p = players[Math.floor(rnd() * players.length)], board = 1 + Math.floor(rnd() * 4);
    const rec = { uid: p.uid, name: p.name, board, contract: { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, declTricks: 10, score: SC[Math.floor(rnd() * SC.length)] };
    const ip = 'ip' + (i % 97);
    assert.deepEqual(await n.dailyPost(rec, ip), await o.dailyPost(rec, ip));
    if (i === 40) { fakeNow += 1; await same(p.uid); } // load before most posts, so the later posts insert into memory
    if (rnd() < 0.5) { fakeNow += 1; await same(rnd() < 0.2 ? '' : players[Math.floor(rnd() * players.length)].uid); }
  }
  for (const p of players) await same(p.uid);
  // a new instance (the object woke up) lists the same rows
  const n2 = mk(NEW, sn);
  for (const p of players.slice(0, 20)) await same(p.uid, n2);
  // the day's alarm deletes everything
  fakeNow += 32 * 24 * 3600e3; await o.alarm(); await n.alarm();
  await same(players[0].uid);
  await same('u' + hex16()); // someone with no result
  console.log(`daily (${NP} players, ${SC.length} scores): ${checks} leaderboards identical to ${base}`);
}

// ---------- 2. daily leaderboard: CPU and rows read per post + read ----------
for (const N of SIZES) {
  const rows = [];
  for (let i = 0; i < N; i++) {
    const board = 1 + (i % 4), uid = 'u' + hex16();
    rows.push(['r:' + board + ':' + uid, { uid, name: 'N' + i, board, contract: null, declTricks: null, score: SCORES[Math.floor(rnd() * SCORES.length)], at: 1 }]);
  }
  const res = {}, posters = Array.from({ length: 25 }, () => 'u' + hex16());
  for (const [tag, M] of [['old', OLD], ['new', NEW]]) {
    const st = new Storage(); for (const [k, v] of rows) st.m.set(k, v);
    for (let b = 1; b <= 4; b++) st.m.set('n:' + b, Math.min(N / 4, 4000)); // (posts still accepted at 20,000 rows)
    st.m.set('daily', 1);
    const L = new M.Lobby({ storage: st }, {});
    fakeNow = 1.8e12;
    let c0 = cpu(); await L.dailyGet(''); const wake = cpu() - c0;
    const K = N >= 20000 ? 8 : 25, outs = [];
    st.read = 0; c0 = cpu();
    for (let i = 0; i < K; i++) {
      fakeNow += 1000; const uid = posters[i];
      await L.dailyPost({ uid, name: 'X', board: 1 + (i % 4), contract: null, declTricks: null, score: SCORES[i % SCORES.length] }, 'k' + i);
      outs.push(JSON.stringify(await L.dailyGet(uid)));
    }
    const per = (cpu() - c0) / K, read = st.read / K;
    // a second wake, on the rows as this version stored them (round 22: column chunks, copied over at the first wake)
    const L2 = new M.Lobby({ storage: st }, {}); st.read = 0; c0 = cpu(); outs.push(JSON.stringify(await L2.dailyGet(posters[0])));
    res[tag] = { wake, per, read, outs, wake2: cpu() - c0, read2: st.read };
  }
  for (let i = 0; i < res.new.outs.length; i++) if (res.new.outs[i] !== res.old.outs[i]) {
    const x = res.new.outs[i], y = res.old.outs[i]; let j = 0; while (x[j] === y[j]) j++;
    throw new Error(`daily ${N} rows: answer ${i} differs at ${j}: new ...${x.slice(j - 300, j + 200)}\n old ...${y.slice(j - 300, j + 200)}`);
  }
  console.log(`daily ${N} rows: post+read ${res.old.per.toFixed(2)} -> ${res.new.per.toFixed(2)} ms CPU, rows read ${res.old.read.toFixed(0)} -> ${res.new.read.toFixed(0)} a post (first read after a wake ${res.old.wake.toFixed(1)} -> ${res.new.wake.toFixed(1)} ms, rows as stored by the base; after the next wake ${res.old.wake2.toFixed(1)} -> ${res.new.wake2.toFixed(1)} ms, rows read ${res.old.read2} -> ${res.new.read2}); answers identical`);
}

// ---------- 3. lobby table list: identical answers ----------
for (const env of [{}, { TEST_TIME_SCALE: '0.0167' }]) {
  const so = new Storage(), sn = new Storage();
  const o = new OLD.Lobby({ storage: so }, env), n = new NEW.Lobby({ storage: sn }, env);
  const codes = Array.from({ length: 60 }, (_, i) => String.fromCharCode(65 + (i % 26), 65 + Math.floor(i / 26), 75, 76, 77));
  fakeNow = 1.75e12; let checks = 0, nlist = 0;
  for (let i = 0; i < 1500; i++) {
    const r = rnd();
    fakeNow += r < 0.02 ? 13 * 3600e3 : r < 0.1 ? 20 * 60e3 : Math.floor(rnd() * 4000);
    const code = codes[Math.floor(rnd() * codes.length)];
    if (r < 0.55) {
      const s = { code, name: 'T ' + code, phase: 'auction', board: 1, match: false, seats: { N: null, E: { kind: 'robot' }, S: { kind: 'human', name: 'A' }, W: null }, people: rnd() < 0.4 ? 0 : 1 + Math.floor(rnd() * 3), locked: false, boardLimit: 0, updatedAt: rnd() < 0.3 ? fakeNow - 1000 : fakeNow };
      if (rnd() < 0.15 && i) s.updatedAt = fakeNow - 2000; // equal times: listed in code order
      await o.update(structuredClone(s)); await n.update(structuredClone(s));
    } else if (r < 0.62) { await o.remove(code); await n.remove(code); }
    else {
      fakeNow += 3001; // (the old lobby kept a list for 3 s; the Worker now does)
      const a = await o.list(), b = await n.list(); nlist += b.length;
      assert.equal(JSON.stringify(b), JSON.stringify(a)); checks++;
    }
  }
  fakeNow += 3001;
  const n2 = new NEW.Lobby({ storage: sn }, env); // after a wake
  assert.equal(JSON.stringify(await n2.list()), JSON.stringify(await o.list())); checks++;
  await o.clear(); await n.clear(); fakeNow += 3001;
  assert.equal(JSON.stringify(await n.list()), JSON.stringify(await o.list())); checks++;
  console.log(`lobby${env.TEST_TIME_SCALE ? ' (TEST_TIME_SCALE)' : ''}: ${checks} lists identical (${(nlist / checks).toFixed(1)} tables a list on average)`);
}

// ---------- 4. lobby list: CPU and rows read ----------
{
  const res = {};
  for (const [tag, M] of [['old', OLD], ['new', NEW]]) {
    const st = new Storage(), L = new M.Lobby({ storage: st }, {});
    fakeNow = 1.76e12;
    for (let i = 0; i < 50; i++) await L.update({ code: 'T' + i, name: 'x', phase: 'auction', board: 1, match: false, seats: {}, people: 1 + (i % 3), locked: false, boardLimit: 0, updatedAt: fakeNow - i * 1000 });
    st.read = 0; const c0 = cpu(), K = 2000, outs = [];
    for (let i = 0; i < K; i++) { fakeNow += 3001; outs.push(JSON.stringify(await L.list())); if (i % 10 === 0) await L.update({ code: 'T' + (i % 50), name: 'x', phase: 'play', board: 2, match: false, seats: {}, people: 0, locked: false, boardLimit: 0, updatedAt: fakeNow }); }
    res[tag] = { per: (cpu() - c0) / K, read: st.read / K, outs };
  }
  assert.deepEqual(res.new.outs, res.old.outs);
  console.log(`lobby 50 tables: list (cache miss) ${res.old.per.toFixed(3)} -> ${res.new.per.toFixed(3)} ms CPU, rows read ${res.old.read.toFixed(1)} -> ${res.new.read.toFixed(1)} a list; answers identical`);
}

// ---------- 5. a robot table with onlookers: same play, fewer attachment reads ----------
{
  const G = await import(pathToFileURL(path.join(root, 'src/game.js')).href);
  const ONLOOKERS = 20, BOARDS = 2, res = {};
  for (const [tag, M] of [['old', OLD], ['new', NEW]]) {
    fakeNow = 1.77e12;
    let deser = 0;
    const sent = [];
    const sock = (i, att) => ({ readyState: 1, _a: structuredClone(att), i,
      deserializeAttachment() { deser++; return structuredClone(this._a); }, serializeAttachment(a) { this._a = structuredClone(a); },
      send(s) { sent.push(this.i + ':' + s.length + ':' + s.slice(0, 400)); }, close() { this.readyState = 3; } });
    const host = 'u' + '0'.repeat(16);
    const socks = Array.from({ length: ONLOOKERS + 1 }, (_, i) => sock(i, { uid: i ? 'u' + String(i).padStart(16, '1') : host, name: 'P' + i, sid: 's' + i, ip: 'ip', at: fakeNow, helloAt: fakeNow }));
    const st = new Storage();
    const ctx = { storage: st, getWebSockets: () => socks, getWebSocketAutoResponseTimestamp: () => new Date(fakeNow), setWebSocketAutoResponse() { }, blockConcurrencyWhile: f => (ctx.ready = f()), acceptWebSocket() { } };
    const env = { ROBOT_DELAY_SCALE: '1', LOBBY: { idFromName: x => x, get: () => ({ update: async () => { } }) } };
    const room = new M.TableRoom(ctx, env); await ctx.ready;
    const t = G.newTable({ name: 'bench', priv: false, local: false });
    t.id = 'BENCH'; t.seed = 'bench-seed'; t.host = t.createdBy = host;
    for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
    G.startBoard(t);
    await room.init(t);
    const times = []; let alarms = 0;
    while (room.t.history.length < BOARDS && alarms < 400) {
      if (room.t.phase === 'done') { await room.webSocketMessage(socks[0], JSON.stringify({ type: 'act', name: 'next', args: [] })); continue; }
      fakeNow = Math.max(fakeNow, st.alarm || 0); // (an alarm set for now fires at once: the robot's claim check has its own alarm since round 21)
      for (const w of socks) w._a.seen = fakeNow; // everyone still pinging
      const d0 = deser, v0 = room.t.version, c0 = cpu();
      await room.alarm(); alarms++;
      times.push({ ms: cpu() - c0, deser: deser - d0 });
      // a chat line after every 7th move (moves, not alarms: the round-21 claim check adds alarms that change nothing)
      if (room.t.version !== v0 && room.t.version % 7 === 0) await room.webSocketMessage(socks[1 + (room.t.version % ONLOOKERS)], JSON.stringify({ type: 'act', name: 'chat', args: ['hi ' + room.t.version] }));
    }
    res[tag] = { hist: JSON.stringify(room.t.history.map(h => [h.board, h.auction, h.play])), sent: sent.join('\n'), alarms, deser: times.reduce((a, x) => a + x.deser, 0) / times.length, ms: times.map(x => x.ms).sort((a, b) => a - b) };
  }
  assert.equal(res.new.hist, res.old.hist, 'robot play differs');
  // (alarm counts may differ: since round 21 a robot's claim check can take an alarm of its own)
  assert.equal(res.new.sent, res.old.sent, 'messages differ');
  const q = (a, p) => a[Math.min(a.length - 1, Math.floor(p * a.length))].toFixed(2);
  console.log(`robot table, ${ONLOOKERS} onlookers, ${BOARDS} boards (${res.old.alarms} -> ${res.new.alarms} alarms): same calls, cards and messages; attachment reads ${res.old.deser.toFixed(1)} -> ${res.new.deser.toFixed(1)} an alarm; alarm CPU p50 ${q(res.old.ms, 0.5)} -> ${q(res.new.ms, 0.5)} ms (robot search included)`);
}
console.log('serverbench: all passed');
