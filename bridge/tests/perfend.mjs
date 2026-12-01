// Warm cost of the server's endgame work (round 19 perf13): positions at the start of tricks 6-8 (heuristic play to
// there), then robotClaimCount, botPlayH (the heuristic card, x10) (ROBOT_CLAIM_NODES 6000) and botPlay (botEndgame, END_NODES 5000, or rollouts at 8
// cards) on each, repeated; prints the best of the repetitions in ms and a checksum of the answers.
// usage: node tests/perfend.mjs [game.mjs=src/game.js] [boards=200] [reps=5]
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
const [, , file = 'src/game.js', N = '200', R = '5'] = process.argv;
const G = await import(pathToFileURL(resolve(file)).href);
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
const best = { claim: 1e9, play: 1e9, heur: 1e9 }; let sum = '';
for (let r = 0; r < +R; r++) {
  let a = cpu(), out = [];
  for (const t of pos) out.push(G.robotClaimCount(t, G.controllerOf(t, t.seat), 6000));
  best.claim = Math.min(best.claim, cpu() - a);
  a = cpu();
  for (const t of pos) out.push(G.botPlay(t, t.seat));
  best.play = Math.min(best.play, cpu() - a);
  a = cpu();
  for (let k = 0; k < 10; k++) for (const t of pos) out.push(G.botPlayH(t, t.seat));
  best.heur = Math.min(best.heur, cpu() - a);
  sum = out.join(',');
}
let h = 0; for (let i = 0; i < sum.length; i++) h = (Math.imul(h, 31) + sum.charCodeAt(i)) | 0;
console.log(JSON.stringify({ positions: pos.length, claimMs: +best.claim.toFixed(1), playMs: +best.play.toFixed(1), usClaim: +(1000 * best.claim / pos.length).toFixed(0), usPlay: +(1000 * best.play / pos.length).toFixed(0), usHeur: +(100 * best.heur / pos.length).toFixed(1), check: h }));
