// botPlayH (the robots' heuristic card choice) before/after check (round 31 perf31): records the positions botPlayH is
// asked about while robot tables play (the table's own calls and the rollouts' play-outs, every k-th kept), then asks
// both game files about each one: the card, the rule that chose it (botWhy) and the features of every `want` kind must
// be the same. Then times both on the positions, R alternating rounds, main-thread CPU (µs a call).
// usage: node tests/heurab.mjs a.mjs b.mjs [seeds=s,t] [boards=30] [every=5] [rounds=8]
// (a.mjs, b.mjs: src/game.js files built by build.mjs, e.g. one from `git show <rev>:bridge/js/bots.js`)
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const [, , fa, fb, seeds = 's,t', N = '30', K = '5', R = '8'] = process.argv;
const dir = mkdtempSync(join(tmpdir(), 'heurab-'));
const load = async (f, tag) => { // a copy with a recording hook in botPlayH and botWhy exported
  const src = readFileSync(resolve(f), 'utf8').replace(/^function botPlayH\(t, seat, want\) \{$/m, 'function botPlayH(t, seat, want) { if (globalThis.__REC) globalThis.__REC(t, seat, want);');
  const out = join(dir, tag + '.mjs'); writeFileSync(out, src + '\nexport const __why = () => botWhy;\n');
  return import(pathToFileURL(out).href);
};
const Gs = [await load(fa, 'a'), await load(fb, 'b')];
const G = Gs[0], P = [];
let n = 0;
const CC = Object.create(null), cc = v => CC[v] || (CC[v] = v); // one string per card, as at a table
globalThis.__REC = (t, seat, want) => { if (want || n++ % +K) return;
  P.push({ t: { contract: t.contract, hands: t.hands, auction: t.auction || [], vul: t.vul, play: { tricks: t.play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.map(pc => ({ seat: pc.seat, card: cc(pc.card) })) })) } }, seat }); };
G.setMe({ id: 'h', name: 'H' });
for (const seed of seeds.split(',')) {
  const t = G.newTable({ name: 'perf', priv: false, local: false });
  for (const s of G.SEATS) t.seats[s] = { kind: 'robot' };
  t.seed = 'perf:' + seed;
  for (let b = 0; b < +N; b++) {
    G.startBoard(t);
    for (let k = 0; k < 200 && (t.phase === 'auction' || t.phase === 'play'); k++) { G.A.robotStep(t); if (t.phase === 'auction' && !t.auction.length) { t.phase = 'done'; break; } }
    t.phase = 'done';
  }
}
globalThis.__REC = null;
const ans = g => { const o = []; for (const p of P) { o.push(g.botPlayH(p.t, p.seat) + '/' + g.__why()); for (const w of ['lead', 'switch', 'follow', 'discard']) { let r; try { r = JSON.stringify(g.botPlayH(p.t, p.seat, w)); } catch (e) { r = 'ERR ' + e.message; } o.push(r); } } return o; };
const A0 = ans(Gs[0]), A1 = ans(Gs[1]);
let diff = 0; for (let i = 0; i < A0.length; i++) if (A0[i] !== A1[i] && diff++ < 5) console.log('DIFF position', (i / 5) | 0, 'answer', i % 5, A0[i].slice(0, 160), '|', A1[i].slice(0, 160));
console.log(`${P.length} positions (of ${n} calls), ${A0.length} answers: ${diff ? diff + ' DIFFER' : 'identical'}`);
const cpu = () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1e3; };
const T = [[], []];
for (let r = 0; r < +R; r++) for (const j of (r & 1 ? [1, 0] : [0, 1])) { const g = Gs[j], a = cpu(); for (const p of P) g.botPlayH(p.t, p.seat); T[j].push(cpu() - a); }
const st = a => { a = a.slice().sort((x, y) => x - y); return `min ${(1000 * a[0] / P.length).toFixed(2)} med ${(1000 * a[a.length >> 1] / P.length).toFixed(2)}`; };
for (const j of [0, 1]) console.log([fa, fb][j], 'µs a call', st(T[j]));
process.exitCode = diff ? 1 : 0;
