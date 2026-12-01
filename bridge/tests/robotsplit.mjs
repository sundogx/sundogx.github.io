// Server test (round 21): the robot's claim check split from its card (src/worker.js TableRoom.claimFirst). Runs
// TableRoom tables of src/worker.js and of the version at a base commit in Node (stub for 'cloudflare:workers', mock
// storage, as tests/serverbench.mjs) and checks that every call, card, claim and message is the same, and the final
// stored table too. Prints the CPU time per alarm (max, p99) before and after and the extra alarms per board.
// TOP=n lists the n slowest alarms. Tables: four robots; and robots North-South with East-West people away (robot stand-ins, which never claim).
// usage: node build.mjs && node [--expose-gc] tests/robotsplit.mjs [base=bebf03f] [boards=60] [boards with stand-ins=20]
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path'; import assert from 'assert';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const esbuild = require('esbuild');
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const base = process.argv[2] || 'bebf03f', B1 = +(process.argv[3] || 60), B2 = +(process.argv[4] || 20);

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'robotsplit-'));
const stub = { name: 'cf', setup(b) {
  b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'cf', namespace: 'cf' }));
  b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' }));
} };
async function bundle(name, contents) { // (each bundle has its own copy of game.js: its own caches and rollout warm-up count, as a new isolate)
  const out = path.join(tmp, name + '.mjs');
  await esbuild.build({ stdin: { contents, resolveDir: path.join(root, 'src'), sourcefile: name + '.js' }, bundle: true, format: 'esm', platform: 'neutral', outfile: out, plugins: [stub], logLevel: 'error' });
  return import(pathToFileURL(out).href);
}
globalThis.WebSocketRequestResponsePair = class { constructor(a, b) { this.a = a; this.b = b; } };
const oldSrc = execFileSync('git', ['show', base + ':bridge/src/worker.js'], { cwd: root }).toString();
const OLD = await bundle('old', oldSrc), NEW = await bundle('new', fs.readFileSync(path.join(root, 'src/worker.js'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const G = await import(pathToFileURL(path.join(root, 'src/game.js')).href);

let fakeNow = 0; const realNow = Date.now; Date.now = () => fakeNow || realNow();
class Storage {
  constructor() { this.m = new Map(); this.written = 0; this.alarm = null; this.alarms = 0; }
  async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) r.set(x, structuredClone(this.m.get(x))); return r; } return structuredClone(this.m.get(k)); }
  async put(k, v) { if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) { this.m.set(a, structuredClone(b)); this.written++; } } else { this.m.set(k, structuredClone(v)); this.written++; } }
  async delete(k) { for (const x of [].concat(k)) { this.m.delete(x); this.written++; } }
  async list({ prefix = '' } = {}) { const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); return new Map(ks.map(k => [k, structuredClone(this.m.get(k))])); }
  async deleteAll() { this.m.clear(); }
  async setAlarm(at) { this.alarm = at; this.written++; this.alarms++; }
  async getAlarm() { return this.alarm; }
  async deleteAlarm() { this.alarm = null; }
}
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

async function run(M, standIns, boards) {
  fakeNow = 1.77e12;
  const sent = [];
  const sock = (i, att) => ({ readyState: 1, _a: structuredClone(att), i,
    deserializeAttachment() { return structuredClone(this._a); }, serializeAttachment(a) { this._a = structuredClone(a); },
    send(s) { sent.push(this.i + ':' + s); }, close() { this.readyState = 3; } });
  const host = 'u' + '0'.repeat(16);
  const socks = Array.from({ length: 3 }, (_, i) => sock(i, { uid: i ? 'u' + String(i).padStart(16, '1') : host, name: 'P' + i, sid: 's' + i, ip: 'ip', at: fakeNow, helloAt: fakeNow }));
  const st = new Storage();
  const ctx = { storage: st, getWebSockets: () => socks, getWebSocketAutoResponseTimestamp: () => new Date(fakeNow), setWebSocketAutoResponse() { }, blockConcurrencyWhile: f => (ctx.ready = f()), acceptWebSocket() { } };
  const env = { ROBOT_DELAY_SCALE: '1', LOBBY: { idFromName: x => x, get: () => ({ update: async () => { } }) } };
  const room = new M.TableRoom(ctx, env); await ctx.ready;
  const t = G.newTable({ name: 'split', priv: false, local: false });
  t.id = 'SPLIT'; t.seed = 'split-seed:' + standIns; t.host = t.createdBy = host;
  for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
  if (standIns) for (const s of ['E', 'W']) { t.seats[s] = { kind: 'human', id: 'u' + s.repeat(16), name: 'Away ' + s }; t.away = { ...(t.away || {}), [s]: fakeNow - 1e6 }; t.subs = { ...(t.subs || {}), [s]: true }; }
  G.startBoard(t);
  await room.init(t);
  const ms = [], info = []; let alarms = 0;
  const done = []; // every finished board (the table keeps only the last 100)
  while (done.length < boards && alarms < boards * 200) {
    if (room.t.phase === 'done') { done.push(room.t.history[room.t.history.length - 1]); if (done.length === boards) break; await room.webSocketMessage(socks[0], JSON.stringify({ type: 'act', name: 'next', args: [] })); continue; }
    fakeNow = Math.max(fakeNow, st.alarm || 0); // (an alarm set for now fires at once: no time passes)
    for (const w of socks) w._a.seen = fakeNow;
    const n0 = room.t.phase === 'play' ? room.t.play.tricks.reduce((a, tr) => a + tr.cards.length, 0) : -1;
    if (globalThis.gc) gc({ type: 'minor' }); // (node --expose-gc: the young generation emptied first, so a step isn't billed for the garbage of earlier ones)
    const v0 = room.t.version, c0 = cpu();
    await room.alarm(); alarms++;
    ms.push(cpu() - c0);
    if (process.env.TOP) info.push([ms[ms.length - 1], done.length, n0, room.t.version === v0 ? 'check only' : room.t.claim || room.t.phase === 'done' ? 'claim/end' : '']);
    // a chat line now and then (after moves, not alarms: the split adds alarms that change nothing)
    if (room.t.version !== v0 && room.t.version % 9 === 0) await room.webSocketMessage(socks[1 + (room.t.version % 2)], JSON.stringify({ type: 'act', name: 'chat', args: ['hi ' + room.t.version] }));
  }
  assert.equal(done.length, boards, 'boards not finished');
  if (process.env.TOP) for (const x of info.sort((a, b) => b[0] - a[0]).slice(0, +process.env.TOP)) console.log(`  ${x[0].toFixed(1)} ms board ${x[1]} card#${x[2]} ${x[3]}`);
  return { hist: JSON.stringify(done), t: JSON.stringify(st.m.get('t')), sent, alarms, setAlarms: st.alarms, ms };
}

const q = (a, p) => { const s = a.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const stat = a => `max ${q(a, 1).toFixed(2)} p99 ${q(a, 0.99).toFixed(2)} p95 ${q(a, 0.95).toFixed(2)}`;
for (const [standIns, boards] of [[false, B1], [true, B2]]) {
  if (!boards) continue;
  const o = await run(OLD, standIns, boards), n = await run(NEW, standIns, boards);
  assert.equal(n.hist, o.hist, 'robot calls, cards or claims differ');
  assert.equal(n.t, o.t, 'stored table differs');
  assert.equal(n.sent.length, o.sent.length, 'number of messages differs');
  for (let i = 0; i < o.sent.length; i++) if (n.sent[i] !== o.sent[i]) assert.fail(`message ${i} differs:\nnew ${n.sent[i].slice(0, 300)}\nold ${o.sent[i].slice(0, 300)}`);
  console.log(`${standIns ? 'robots N-S, stand-ins E-W' : 'four robots'}, ${boards} boards: same calls, cards, claims, ${o.sent.length} messages and stored table as ${base}`);
  console.log(`  alarms ${o.alarms} -> ${n.alarms} (+${((n.alarms - o.alarms) / boards).toFixed(2)} a board), setAlarm ${o.setAlarms} -> ${n.setAlarms}`);
  console.log(`  CPU an alarm: before ${stat(o.ms)} | after ${stat(n.ms)} ms`);
}
console.log('robotsplit: all passed');
