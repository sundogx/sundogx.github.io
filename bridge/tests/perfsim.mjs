// Server CPU per robot step (round 19 perf13): a table of four robots (phase play, not local, as at a server
// table), A.robotStep for each call and card (robot claims and their answers included), process.cpuUsage around
// each play step. Prints a hash of every decision (calls, cards, claims) for before/after decision diffs.
// usage: node tests/perfsim.mjs [game.mjs=src/game.js] [seed=p] [boards=30] [trace-out-file]
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { getHeapStatistics } from 'node:v8';
const [, , file = 'src/game.js', seed = 'p', N = '30', traceOut] = process.argv;
// env ROLL_WARM / ROLL_RAMP set the rollout warm-up knobs (js/bots.js) of the same name (round 23: to compare decision hashes with and without WARM)
for (const k of ['ROLL_WARM', 'ROLL_RAMP']) if (process.env[k] != null) globalThis[k] = +process.env[k];
const G = await import(pathToFileURL(resolve(file)).href);
// (round 24) CPU=thread: the main thread's CPU only (leaves out V8's background threads); ORD=1: print every play step's ms
const cpu = process.env.CPU === 'thread' ? () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1e3; } : () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e3; };
// WARM=n: run src/warm.js's warm-up (n played boards) first, as the server does when its isolate starts (not timed in the steps)
let warmMs = 0;
if (process.env.WARM) { const { warmRobots } = await import('../src/warm.js'); const a = cpu(); warmRobots(G, +process.env.WARM); warmMs = cpu() - a; }
G.setMe({ id: 'h', name: 'H' });
const t = G.newTable({ name: 'perf', priv: false, local: false });
for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
t.seed = 'perf:' + seed;
const play = [], trace = [], top = [];
let alloc = 0; // bytes allocated during play steps (V8 total_allocated_bytes)
for (let b = 0; b < +N; b++) {
  G.startBoard(t);
  const line = [];
  for (let k = 0; k < 200 && (t.phase === 'auction' || t.phase === 'play'); k++) {
    let br = ''; // BREAK=1 (diagnostic only: the extra calls change the rollouts' warm-up count): the robot's claim check and its card timed apart
    if (process.env.BREAK && t.phase === 'play') { const by = G.controllerOf(t, G.turnSeat(t)); let a = cpu(); G.robotClaimCount(t, by, 6000); const c1 = cpu() - a; a = cpu(); G.botPlay(t, G.turnSeat(t)); br = ` claim ${c1.toFixed(1)} play ${(cpu() - a).toFixed(1)}`; }
    const al = getHeapStatistics().total_allocated_bytes, ph = t.phase, n0 = ph === 'play' ? t.play.tricks.reduce((a, tr) => a + tr.cards.length, 0) : -1, a = cpu();
    G.A.robotStep(t);
    const dt = cpu() - a;
    if (ph === 'play') { alloc += getHeapStatistics().total_allocated_bytes - al; play.push(dt); top.push([dt, b, n0, (t.claim || t.phase === 'done' ? 'claim/end' : '') + br]); }
    if (t.phase === 'auction' && !t.auction.length) { t.phase = 'done'; break; } // (passed out: redealt elsewhere)
  }
  if (t.phase === 'play' && t.claim) line.push('C' + t.claim.by + t.claim.tricks);
  const h = t.history[t.history.length - 1];
  trace.push([t.board, t.auction.map(x => x.call).join(' '), t.play.tricks.map(tr => tr.cards.map(pc => pc.card).join('')).join(' '), h ? h.declTricks : null, line.join('')].join('|'));
  t.phase = 'done';
}
if (process.env.ORD) console.log('ORD ' + JSON.stringify(play.map(x => +x.toFixed(2))));
const s = play.slice().sort((x, y) => x - y), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
const hash = createHash('sha1').update(trace.join('\n')).digest('hex').slice(0, 12);
if (traceOut) writeFileSync(traceOut, trace.join('\n') + '\n');
if (process.env.TOP) for (const x of top.sort((a, b) => b[0] - a[0]).slice(0, +process.env.TOP)) console.log(x[0].toFixed(1) + 'ms board ' + x[1] + ' card#' + x[2] + ' ' + x[3]);
console.log(JSON.stringify({ seed, boards: +N, steps: s.length, med: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), max: +s[s.length - 1].toFixed(1), over10: s.filter(x => x > 10).length, total: +s.reduce((a, x) => a + x, 0).toFixed(0), kbPerStep: +(alloc / 1024 / s.length).toFixed(1), warmMs: +warmMs.toFixed(1), hash }));
