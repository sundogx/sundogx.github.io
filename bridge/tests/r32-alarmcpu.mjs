// (round 32 sw32) Per-invocation server CPU: a TableRoom of four robots (3 sockets, as tests/robotsplit.mjs) in Node, one
// robot move per alarm(); main-thread CPU of each alarm, the minimum over RUNS fresh processes (the moves are the same in
// each run, so this removes other jobs' load). src/worker.js is bundled with its warm-up (src/warm.js), as a new isolate.
// (round 44 cold44) ACPU_FIRST=n: also the first board (a new isolate) and the startup CPU (bundle load + warm-up);
// ACPU_MARK=1 (child only, with node --trace-deopt): prints @@ALARM <board:cards> before each alarm, to place deopts.
// usage: node build.mjs && [ROLL_X=v] node tests/r32-alarmcpu.mjs [bridgeRoot=.] [seed=ac1] [boards=40] [runs=3]
// (bridgeRoot: another tree, e.g. `git archive <commit> bridge` unpacked, with node_modules linked and node build.mjs run)
import { execFileSync } from 'child_process';
import fs from 'fs'; import os from 'os'; import path from 'path';
import { pathToFileURL, fileURLToPath } from 'url';
import { createRequire } from 'module';
const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [root, seed, B, runs] = [path.resolve(process.argv[2] || here), process.argv[3] || 'ac1', +(process.argv[4] || 40), +(process.argv[5] || 3)];
if (process.env.ACPU_CHILD) {
  for (const k of Object.keys(process.env)) if (/^(ROLL_|END_|WARM_)/.test(k)) globalThis[k] = process.env[k];
  const require = createRequire(path.join(here, 'package.json'));
  const esbuild = require('esbuild');
  globalThis.WebSocketRequestResponsePair ??= class { constructor(a, b) { this.a = a; this.b = b; } };
  const stub = { name: 'cf', setup(b) { b.onResolve({ filter: /^cloudflare:workers$/ }, () => ({ path: 'cf', namespace: 'cf' })); b.onLoad({ filter: /.*/, namespace: 'cf' }, () => ({ contents: 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }' })); } };
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'acpu-')), out = path.join(tmp, 'w.mjs'), outG = path.join(tmp, 'g.mjs');
  await esbuild.build({ entryPoints: [path.join(root, 'src/worker.js')], bundle: true, format: 'esm', platform: 'neutral', outfile: out, plugins: [stub], logLevel: 'error' });
  fs.copyFileSync(path.join(root, 'src/game.js'), outG);
  const G = await import(pathToFileURL(outG).href);
  let fakeNow = 0; const realNow = Date.now; Date.now = () => fakeNow || realNow();
  const cpu = () => { const u = process.threadCpuUsage ? process.threadCpuUsage() : process.cpuUsage(); return (u.user + u.system) / 1000; };
  const cpu0 = cpu(); const M = await import(pathToFileURL(out).href); const startMs = cpu() - cpu0; // the bundle's load: compile + warm-up
  class Storage { constructor() { this.m = new Map(); this.alarm = null; }
    async get(k) { if (Array.isArray(k)) { const r = new Map(); for (const x of k) if (this.m.has(x)) r.set(x, structuredClone(this.m.get(x))); return r; } return structuredClone(this.m.get(k)); }
    async put(k, v) { if (typeof k === 'object') { for (const [a, b] of Object.entries(k)) this.m.set(a, structuredClone(b)); } else this.m.set(k, structuredClone(v)); }
    async delete(k) { for (const x of [].concat(k)) this.m.delete(x); }
    async list({ prefix = '' } = {}) { const ks = [...this.m.keys()].filter(k => k.startsWith(prefix)).sort(); return new Map(ks.map(k => [k, structuredClone(this.m.get(k))])); }
    async deleteAll() { this.m.clear(); } async setAlarm(at) { this.alarm = at; } async getAlarm() { return this.alarm; } async deleteAlarm() { this.alarm = null; } }
  fakeNow = 1.77e12;
  const sock = (i, att) => ({ readyState: 1, _a: structuredClone(att), i, deserializeAttachment() { return structuredClone(this._a); }, serializeAttachment(a) { this._a = structuredClone(a); }, send() { }, close() { this.readyState = 3; } });
  const host = 'u' + '0'.repeat(16);
  const socks = Array.from({ length: 3 }, (_, i) => sock(i, { uid: i ? 'u' + String(i).padStart(16, '1') : host, name: 'P' + i, sid: 's' + i, ip: 'ip', at: fakeNow, helloAt: fakeNow }));
  const st = new Storage();
  const ctx = { storage: st, getWebSockets: () => socks, getWebSocketAutoResponseTimestamp: () => new Date(fakeNow), setWebSocketAutoResponse() { }, blockConcurrencyWhile: f => (ctx.ready = f()), acceptWebSocket() { } };
  const env = { ROBOT_DELAY_SCALE: '1', LOBBY: { idFromName: x => x, get: () => ({ update: async () => { } }) } };
  if (process.env.ACPU_MARK) console.log('@@WARMED'); const room = new M.TableRoom(ctx, env); await ctx.ready;
  const t = G.newTable({ name: 'acpu', priv: false, local: false });
  t.id = 'ACPU'; t.seed = 'acpu:' + seed; t.host = t.createdBy = host;
  for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
  G.startBoard(t); await room.init(t);
  const ms = [], tag = []; let done = 0, alarms = 0;
  while (done < B && alarms < B * 200) {
    if (room.t.phase === 'done') { done++; if (done === B) break; await room.webSocketMessage(socks[0], JSON.stringify({ type: 'act', name: 'next', args: [] })); continue; }
    fakeNow = Math.max(fakeNow, st.alarm || 0);
    for (const w of socks) w._a.seen = fakeNow;
    const n0 = room.t.phase === 'play' ? room.t.play.tricks.reduce((a, tr) => a + tr.cards.length, 0) : -1;
    if (process.env.ACPU_MARK) console.log('@@ALARM ' + done + ':' + n0); const c0 = cpu(); await room.alarm(); alarms++; ms.push(cpu() - c0); tag.push(done + ':' + n0);
  }
  process.stdout.write(JSON.stringify({ ms, tag, startMs })); if (process.env.ACPU_DBG) console.error(JSON.stringify(globalThis.__dbg, null, 1));
  fs.rmSync(tmp, { recursive: true, force: true });
} else {
  const all = [];
  for (let r = 0; r < runs; r++) all.push(JSON.parse(execFileSync(process.execPath, [fileURLToPath(import.meta.url), root, seed, String(B)], { env: { ...process.env, ACPU_CHILD: '1' }, maxBuffer: 1e8, stdio: ['ignore', 'pipe', 'ignore'] }).toString()));
  const n = Math.min(...all.map(a => a.ms.length));
  const mn = []; for (let i = 0; i < n; i++) mn.push(Math.min(...all.map(a => a.ms[i])));
  const q = p => { const s = mn.slice().sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const top = mn.map((x, i) => [x, all[0].tag[i]]).sort((a, b) => b[0] - a[0]).slice(0, 3).map(x => x[0].toFixed(2) + '@b' + x[1]).join(' ');
  console.log(`seed ${seed} invocations ${n} p95 ${q(0.95).toFixed(2)} p99 ${q(0.99).toFixed(2)} max ${q(1).toFixed(2)} over5 ${mn.filter(x => x > 5).length} over8 ${mn.filter(x => x > 8).length} total ${mn.reduce((a, b) => a + b, 0).toFixed(0)} ms | top ${top}${new Set(all.map(a => a.ms.length)).size > 1 ? ' | RUNS DIFFER ' + all.map(a => a.ms.length) : ''}`);
  // (round 44 cold44) ACPU_FIRST=n: the first board's slowest n alarms (a new isolate's cold JIT), min over runs
  if (+process.env.ACPU_FIRST) { const f = mn.map((x, i) => [x, all[0].tag[i]]).filter(x => x[1].startsWith('0:')); const bt = {}; mn.forEach((x, i) => { const b = all[0].tag[i].split(':')[0]; bt[b] = (bt[b] || 0) + x; }); const bv = Object.values(bt);
    const sm = all.map(a => a.startMs).sort((a, b) => a - b);
    console.log(`first board: alarms ${f.length} total ${f.reduce((a, x) => a + x[0], 0).toFixed(1)} ms, startup min ${sm[0].toFixed(0)} med ${sm[sm.length >> 1].toFixed(0)} ms (boards 0-4: ${bv.slice(0, 5).map(x => x.toFixed(0)).join(' ')}, mean ${(bv.reduce((a, b) => a + b, 0) / bv.length).toFixed(1)}) | top ` + f.sort((a, b) => b[0] - a[0]).slice(0, +process.env.ACPU_FIRST).map(x => x[0].toFixed(2) + '@b' + x[1]).join(' ')); }
}
