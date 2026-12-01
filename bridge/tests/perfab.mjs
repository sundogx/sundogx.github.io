// A/B warm timing in one process (round 19 perf13; the machine's load shifts too much between processes): the same
// positions as tests/perfend.mjs, each of two game bundles timed in turn, R rounds; prints min and median ms per
// position for robotClaimCount (6000 nodes), botPlay (endgame or rollouts) and botPlayH (µs), and whether the answers match.
// usage: node tests/perfab.mjs a.mjs b.mjs [boards=150] [rounds=12]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [, , fa, fb, N = '150', R = '12'] = process.argv;
const Gs = [await import(pathToFileURL(resolve(fa)).href), await import(pathToFileURL(resolve(fb)).href)];
const G = Gs[0];
G.setMe({ id: 'h', name: 'H' });
const pos = [];
const t0 = G.newTable({ name: 'perf', priv: false, local: false });
for (const s of G.SEATS) t0.seats[s] = { kind: 'robot' };
t0.seed = 'perfend';
for (let b = 0; b < +N; b++) {
  G.startBoard(t0);
  while (t0.phase === 'auction') { const s = G.turnSeat(t0); const r = G.botCall(t0.hands[s], s, t0.dealer, t0.auction, t0.vul); G.A.call(t0, s, r.call, r.alert); }
  if (t0.phase !== 'play') continue;
  for (let i = 0; i < 32; i++) {
    const s = G.turnSeat(t0);
    if (i >= 20 && i % 4 === 0) pos.push({ ...t0, play: { tricks: t0.play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) }, seat: s });
    G.A.card(t0, s, G.botPlayH(t0, s));
  }
}
const cpu = () => { const u = process.cpuUsage(); return (u.user + u.system) / 1e3; };
const T = [0, 1].map(() => ({ claim: [], play: [], heur: [], out: '' }));
for (let r = 0; r < +R; r++) for (const j of (r & 1 ? [1, 0] : [0, 1])) {
  const g = Gs[j], out = [];
  let a = cpu(); for (const t of pos) out.push(g.robotClaimCount(t, g.controllerOf(t, t.seat), 6000)); T[j].claim.push(cpu() - a);
  a = cpu(); for (const t of pos) out.push(g.botPlay(t, t.seat)); T[j].play.push(cpu() - a);
  a = cpu(); for (let k = 0; k < 10; k++) for (const t of pos) out.push(g.botPlayH(t, t.seat)); T[j].heur.push((cpu() - a) / 10);
  if (r === +R - 1) T[j].out = out.join(',');
}
const st = (a, sc = 1) => { a = a.slice().sort((x, y) => x - y); return `min ${(sc * a[0] / pos.length).toFixed(0)} med ${(sc * a[a.length >> 1] / pos.length).toFixed(0)}`; };
for (const j of [0, 1]) console.log([fa, fb][j], `claim us/pos ${st(T[j].claim, 1000)} | play us/pos ${st(T[j].play, 1000)} | heur us/card ${st(T[j].heur, 1000)}`);
console.log(`${pos.length} positions; answers ${T[0].out === T[1].out ? 'identical' : 'DIFFER'}`);
