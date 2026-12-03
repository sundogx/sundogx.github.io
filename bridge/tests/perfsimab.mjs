// tests/perfsim.mjs as an in-process A/B (round 22; separate processes vary too much on a loaded machine): two game
// bundles play the same robot boards in turn, R rounds (round 1 is perfsim's cold run, later rounds are warm); prints
// per bundle the total play-step CPU (min and median over rounds), the median of the rounds' p99 and max step, and
// the decision hash of each round (all must match perfsim's hash for the seed).
// usage: node tests/perfsimab.mjs a.mjs b.mjs [seed=p] [boards=300] [rounds=6]
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [, , fa, fb, seed = 'p', N = '300', R = '6'] = process.argv;
const Gs = [await import(pathToFileURL(resolve(fa)).href + '?a'), await import(pathToFileURL(resolve(fb)).href + '?b')];
// CPU=thread (round 30 perf32): the main thread's CPU only (steadier on a loaded machine), as in perfsim.mjs
const cpu = process.env.CPU === 'thread' ? () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1e3; } : () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e3; };
function run(G) {
  G.setMe({ id: 'h', name: 'H' });
  const t = G.newTable({ name: 'perf', priv: false, local: false });
  for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
  t.seed = 'perf:' + seed;
  const play = [], trace = [];
  for (let b = 0; b < +N; b++) {
    G.startBoard(t);
    const line = [];
    for (let k = 0; k < 200 && (t.phase === 'auction' || t.phase === 'play'); k++) {
      const ph = t.phase, a = cpu();
      G.A.robotStep(t);
      if (ph === 'play') play.push(cpu() - a);
      if (t.phase === 'auction' && !t.auction.length) { t.phase = 'done'; break; }
    }
    if (t.phase === 'play' && t.claim) line.push('C' + t.claim.by + t.claim.tricks);
    const h = t.history[t.history.length - 1];
    trace.push([t.board, t.auction.map(x => x.call).join(' '), t.play.tricks.map(tr => tr.cards.map(pc => pc.card).join('')).join(' '), h ? h.declTricks : null, line.join('')].join('|'));
    t.phase = 'done';
  }
  const s = play.sort((x, y) => x - y), q = p => s[Math.min(s.length - 1, Math.floor(p * s.length))];
  return { total: s.reduce((a, x) => a + x, 0), p99: q(0.99), max: s[s.length - 1], hash: createHash('sha1').update(trace.join('\n')).digest('hex').slice(0, 12) };
}
const res = [[], []];
for (let r = 0; r < +R; r++) for (const j of (r & 1 ? [1, 0] : [0, 1])) res[j].push(run(Gs[j]));
const med = a => { const s = a.slice().sort((x, y) => x - y); return s[s.length >> 1]; };
for (const j of [0, 1]) {
  const x = res[j];
  console.log(`${[fa, fb][j]}: total ms first ${x[0].total.toFixed(0)} min ${Math.min(...x.map(y => y.total)).toFixed(0)} med ${med(x.map(y => y.total)).toFixed(0)} | p99 med ${med(x.map(y => y.p99)).toFixed(2)} | max med ${med(x.map(y => y.max)).toFixed(1)} | hashes ${[...new Set(x.map(y => y.hash))].join(',')}`);
}
