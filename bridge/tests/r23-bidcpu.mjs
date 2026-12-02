// (round 23 warm23) Cold-process CPU of the robots' calls at a server table: a fresh process imports src/game.js, runs
// src/warm.js's warm-up (WARM=0: none; WARMROLL / WARMA: its rollout boards / auctions), then deals BOARDS boards and
// times each botCall with process.cpuUsage. Prints the first auctions' calls apart from the rest.
// usage: node build.mjs && node tests/r23-bidcpu.mjs [seed=b1] [boards=20]
import { pathToFileURL } from 'node:url';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [, , seed = 'b1', N = '20'] = process.argv;
const G = await import(pathToFileURL(resolve(root, 'src/game.js')).href);
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e3; };
let warmMs = 0;
if (process.env.WARM !== '0') { const { warmRobots } = await import(pathToFileURL(resolve(root, 'src/warm.js')).href); const a = cpu(); warmRobots(G, 1, 1500, +(process.env.WARMA || 1), process.env.WARMROLL != null ? +process.env.WARMROLL : undefined); warmMs = cpu() - a; }
const t = G.newTable({ name: 'bid', priv: false, local: false });
for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
t.seed = 'bidcpu:' + seed;
const first = [], rest = [];
for (let b = 0; b < +N; b++) {
  G.startBoard(t);
  for (let k = 0; t.phase === 'auction' && k < 80; k++) { const s = G.turnSeat(t); const a = cpu(); const r = G.botCall(t.hands[s], s, t.dealer, t.auction, t.vul); (b < 3 ? first : rest).push(cpu() - a); G.A.call(t, s, r.call, r.alert); }
  t.phase = 'done';
}
const st = xs => { const s = xs.slice().sort((x, y) => x - y), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))]; return { n: s.length, med: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), max: +s[s.length - 1].toFixed(1), over10: s.filter(x => x > 10).length }; };
console.log(JSON.stringify({ seed, warmMs: +warmMs.toFixed(1), first3boards: st(first), rest: st(rest) }));
