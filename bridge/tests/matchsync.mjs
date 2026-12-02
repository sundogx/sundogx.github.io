// Server test (round 22): finished boards stored in chunks and team-match rooms sending only their new boards
// (src/worker.js BoardStore, TableRoom.save/syncOther/gotOther). Runs a team match (two TableRoom rooms, four robots
// each, the same deals) with src/worker.js and with the version at a base commit in Node (stub for
// 'cloudflare:workers', mock storage, RPC calls structured-cloned), past MAX_BOARDS (100) so the oldest boards drop
// out, with wakes (a new instance on the same storage) now and then, and checks that every message to every
// connection is the same, and the boards each room holds (its own, and its copy of the other room's) after a last
// wake. Also a match started by the base and taken over by this version at a wake (rows stored the old way).
// Prints rows and bytes written a board.
// usage: node build.mjs && node tests/matchsync.mjs [base=b3326f2] [boards=110]
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path'; import assert from 'assert'; import v8 from 'v8';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'b3326f2', BOARDS = +(process.argv[3] || 110);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'matchsync-'));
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
const NEW = await bundle('new', fs.readFileSync(path.join(root, 'src/worker.js'), 'utf8') + '\nexport { BoardStore };');
fs.rmSync(tmp, { recursive: true, force: true });
const G = await import(pathToFileURL(path.join(root, 'src/game.js')).href);

let fakeNow = 0; const realNow = Date.now; Date.now = () => fakeNow || realNow();
class Storage {
  constructor() { this.m = new Map(); this.written = 0; this.bytes = 0; this.hw = 0; this.hb = 0; this.alarm = null; }
  async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) r.set(x, structuredClone(this.m.get(x))); return r; } return structuredClone(this.m.get(k)); }
  async put(k, v) { const o = typeof k === 'object' ? k : { [k]: v }; for (const [a, b] of Object.entries(o)) { this.m.set(a, structuredClone(b)); const z = v8.serialize(b).length; this.written++; this.bytes += z; if (a[0] === 'h' || a[0] === 'o') { this.hw++; this.hb += z; } } }
  async delete(k) { for (const x of [].concat(k)) { this.m.delete(x); this.written++; } }
  async list({ prefix = '' } = {}) { const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); return new Map(ks.map(k => [k, structuredClone(this.m.get(k))])); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(at) { this.alarm = at; }
  async getAlarm() { return this.alarm; }
  async deleteAlarm() { this.alarm = null; }
}
const settle = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };

// A room's update about its new boards is lost (the call fails) when its last board is 4 mod 9: the next update or
// a pull (pullOther, as when someone connects) must catch the other room up the same way in both versions.
let lostCalls = 0; const err = console.error; console.error = (e, ...r) => { if (e && e.message === 'lost call') lostCalls++; else err(e, ...r); };
const lastOf = h => Array.isArray(h) && h.length ? h[h.length - 1].board : 0;
const lost = (f, a) => (f === 'setOther' && lastOf(a) % 9 === 4) || (f === 'syncOther' && a && a.add && lastOf(a.add) % 9 === 4);
// versionAt(board, code) gives the module a room runs from that board on (a switch happens at the next wake). At
// each wake the boards a room holds must come back as they were, also when the code changes (except from this
// version to the base, which can't read chunks: a rollback; the base then starts from no boards).
async function run(versionAt, boards, wakeEvery) {
  fakeNow = 1.77e12;
  const sent = [], host = 'u' + '0'.repeat(16), codes = ['OPENR', 'CLOSR'], rooms = {}, ctxs = {};
  const env = { ROBOT_DELAY_SCALE: '1', LOBBY: { idFromName: x => x, get: () => ({ update: async () => { }, remove: async () => { } }) },
    TABLE: { idFromName: x => x, get: code => new Proxy({}, { get: (_, f) => async (...a) => { await null; if (lost(f, a[0])) throw new Error('lost call'); if (!rooms[code][f]) throw new TypeError(`The RPC receiver does not implement the method "${f}".`); const r = await rooms[code][f](...structuredClone(a)); return structuredClone(r); } }) } };
  const socks = {};
  for (const code of codes) {
    const sock = (i, att) => ({ readyState: 1, _a: structuredClone(att), i, deserializeAttachment() { return structuredClone(this._a); }, serializeAttachment(a) { this._a = structuredClone(a); }, send(s) { sent.push(code + this.i + ':' + s); }, close() { this.readyState = 3; } });
    socks[code] = [sock(0, { uid: host, name: 'Host', sid: 's0', ip: 'ip', at: fakeNow, helloAt: fakeNow }), sock(1, { uid: 'u' + '7'.repeat(16), name: 'Watcher', sid: 's1', ip: 'ip2', at: fakeNow, helloAt: fakeNow })];
    ctxs[code] = { storage: new Storage(), getWebSockets: () => socks[code], getWebSocketAutoResponseTimestamp: () => new Date(fakeNow), setWebSocketAutoResponse() { }, acceptWebSocket() { } };
  }
  let bAt = 0; const ver = {};
  const wake = async code => {
    const ctx = ctxs[code], prev = rooms[code], M = versionAt(bAt, code), before = prev && JSON.stringify([prev.t.history, prev.other]);
    ctx.blockConcurrencyWhile = f => (ctx.ready = f()); rooms[code] = new M.TableRoom(ctx, env); await ctx.ready;
    if (prev && !(ver[code] === NEW && M === OLD)) assert.equal(JSON.stringify([rooms[code].t.history, rooms[code].other]), before, 'boards held changed at a wake in ' + code);
    ver[code] = M;
  };
  for (const code of codes) await wake(code);
  const ts = codes.map((code, i) => {
    const t = G.newTable({ name: 'match ' + i, priv: true, local: false });
    t.id = code; t.seed = 'match-seed'; t.kibSee = false; t.host = t.createdBy = host;
    t.match = { id: 'OPENR', room: i ? 'Closed' : 'Open', otherCode: codes[1 - i] };
    for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
    G.startBoard(t); return t;
  });
  for (let i = 0; i < 2; i++) await rooms[codes[i]].init(ts[i]);
  let steps = 0;
  const boardsDone = c => rooms[c].t.board - (rooms[c].t.phase === 'done' ? 0 : 1);
  while (Math.min(...codes.map(boardsDone)) < boards && steps < boards * 400) {
    steps++;
    if (steps % wakeEvery === 0) { bAt = Math.min(...codes.map(boardsDone)); for (const c of codes) await wake(c); await settle(); continue; }
    const c = codes.find(c => rooms[c].t.phase === 'done' && boardsDone(c) < boards);
    if (steps % 61 === 0) { for (const c of codes) { rooms[c].pulledAt = 0; rooms[c].pullOther(); } await settle(); continue; }
    if (c) { await rooms[c].webSocketMessage(socks[c][0], JSON.stringify({ type: 'act', name: 'next', args: [] })); await settle(); continue; }
    const live = codes.filter(c => boardsDone(c) < boards && ctxs[c].storage.alarm != null);
    if (!live.length) break;
    const r = live.reduce((a, b) => ctxs[a].storage.alarm <= ctxs[b].storage.alarm ? a : b);
    fakeNow = Math.max(fakeNow, ctxs[r].storage.alarm);
    for (const w of socks[r]) w._a.seen = fakeNow;
    await rooms[r].alarm(); await settle();
  }
  for (const c of codes) assert.ok(boardsDone(c) >= boards, 'boards not finished in ' + c);
  await settle();
  bAt = boards; for (const c of codes) await wake(c);
  const held = codes.map(c => JSON.stringify([rooms[c].t.history, rooms[c].other]));
  const sum = k => codes.map(c => ctxs[c].storage[k]);
  return { sent, held, written: sum('written'), bytes: sum('bytes'), hw: sum('hw'), hb: sum('hb'), keys: codes.map(c => [...ctxs[c].storage.m.keys()].sort().join(' ')) };
}

const o = await run(() => OLD, BOARDS, 997), n = await run(() => NEW, BOARDS, 997);
const same = (x, y, what) => {
  assert.equal(x.sent.length, y.sent.length, what + ': number of messages differs');
  for (let i = 0; i < y.sent.length; i++) if (x.sent[i] !== y.sent[i]) assert.fail(`${what}: message ${i} differs:\nnew ${x.sent[i].slice(0, 400)}\nold ${y.sent[i].slice(0, 400)}`);
  assert.deepEqual(x.held, y.held, what + ': boards held after a wake differ');
};
same(n, o, 'match');
const per = (r, k) => (r[k][0] + r[k][1]) / (2 * BOARDS);
console.log(`match, ${BOARDS} boards a room, wakes every 997 steps: same ${o.sent.length} messages and boards held as ${base}`);
console.log(`  a room writes ${per(o, 'written').toFixed(1)} -> ${per(n, 'written').toFixed(1)} rows and ${(per(o, 'bytes') / 1024).toFixed(1)} -> ${(per(n, 'bytes') / 1024).toFixed(1)} KB a board (every move's table row included); of which the boards (own and the other room's): ${per(o, 'hw').toFixed(2)} -> ${per(n, 'hw').toFixed(2)} rows, ${(per(o, 'hb') / 1024).toFixed(1)} -> ${(per(n, 'hb') / 1024).toFixed(1)} KB`);
const B2 = Math.min(BOARDS, 70), sw = B2 >> 1;
const t = await run(b => b < sw ? OLD : NEW, B2, 499);
const o2 = await run(() => OLD, B2, 499);
same(t, o2, 'match taken over at a wake');
for (const k of t.keys) assert.ok(/\bh:0\b/.test(k) && /\bo:0\b/.test(k) && !/\b(h|other)( |$)/.test(k), 'the takeover did not move the boards into chunks: ' + k);
console.log(`match started by ${base}, taken over at a wake after board ${sw}: same ${o2.sent.length} messages and boards held`);
assert.ok(lostCalls > 0, 'no lost calls: the test needs them');
console.log(`(${lostCalls} board updates lost and caught up, pulls every 61 steps)`);
// a deploy with the rooms on different code: the Open room on this version, the Closed room on the base (syncOther
// is missing there: the Open room falls back to setOther and getHistory)
const mx = await run((b, c) => c === 'OPENR' ? NEW : OLD, B2, 499);
// (the fallback is one more call, so the two rooms' messages may interleave in another order: compared room by room)
for (const c of ['OPENR', 'CLOSR']) { const f = r => ({ ...r, sent: r.sent.filter(x => x.startsWith(c)) }); same(f(mx), f(o2), 'rooms on different versions, ' + c); }
console.log(`Open room on this version, Closed room on ${base}: same ${o2.sent.length} messages and boards held`);
// a rollback: this version, then the base from a wake (it can't read the chunks, so it starts again from no boards and
// writes the old keys), then this version again from a wake: it must take the base's newer boards
const R = Math.min(BOARDS, 60), r1 = Math.round(R / 3), r2 = Math.round(2 * R / 3);
await run(b => b < r1 ? NEW : b < r2 ? OLD : NEW, R, 199);
console.log(`rollback (this version, ${base} from about board ${r1}, this version from about board ${r2}): boards held kept at every wake back on this version`);

// BoardStore alone: random lists (boards added, trimmed to 100, emptied, replaced by copies; wakes; the old key
// written by old code after the chunks), each saved and read back
{
  let s1 = 1; const r = () => (s1 = (Math.imul(s1, 1103515245) + 12345) >>> 0) / 4294967296;
  for (let trial = 0; trial < 200; trial++) {
    const st = new Map(); let list = [], board = 0, S = new NEW.BoardStore('h', 'h');
    if (r() < 0.3) { for (let i = 0, n = Math.floor(r() * 100); i < n; i++) list.push({ board: ++board }); st.set('h', structuredClone(list)); }
    const get = () => { const m = new Map(); for (const k of S.keys()) if (st.has(k)) m.set(k, structuredClone(st.get(k))); return m; };
    list = S.load(get());
    for (let step = 0; step < 300; step++) {
      const x = r();
      if (x < 0.65) { list = list.concat([{ board: ++board }]); if (r() < 0.1) list = list.concat([{ board: ++board }]); if (list.length > 100) list.splice(0, list.length - 100); }
      else if (x < 0.7) list = [];
      else if (x < 0.75) list = structuredClone(list);
      else if (x < 0.8) { S = new NEW.BoardStore('h', 'h'); list = S.load(get()); }
      else if (x < 0.83) { list = [{ board: ++board }]; st.set('h', structuredClone(list)); S = new NEW.BoardStore('h', 'h'); assert.deepEqual(S.load(get()), list, 'old key written after the chunks not taken'); list = S.load(get()); }
      const pl = S.plan(list);
      if (pl) { for (const [k, v] of Object.entries(pl.puts)) st.set(k, structuredClone(v)); S.commit(pl); if (S.dropLegacy) { S.dropLegacy = false; st.delete('h'); } }
      assert.deepEqual(new NEW.BoardStore('h', 'h').load(get()), list, `BoardStore: trial ${trial} step ${step}`);
    }
  }
  console.log('BoardStore: 200 x 300 random steps (emptied lists and old keys written after the chunks included) read back the same');
}
console.log('matchsync: all passed');
