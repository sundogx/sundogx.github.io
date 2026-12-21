// g1: two copies of bots.js (A = env A, default js/bots-orig.js; B = js/bots.js) play the same boards with the knobs in
// env HX (default ROLL_HXPEN=1), robots in all four seats: every card must match (and the replay counters)
Object.assign(globalThis, require('../js/engine.js'));
const path = require('path');
const MA = require(path.resolve(process.env.A || 'js/bots-orig.js')), MB = require(path.resolve(process.env.B || 'js/bots.js'));
const N = +process.argv[2] || 40, seed = process.argv[3] || 'g1same';
for (const [k, v] of (process.env.HX || 'ROLL_HXPEN=1').split(' ').filter(Boolean).map(x => x.split('='))) globalThis[k] = v;
const cpu = () => { const u = process.threadCpuUsage ? process.threadCpuUsage() : process.cpuUsage(); return (u.user + u.system) / 1000; };
let diff = 0, cardsN = 0; const ms = [0, 0];
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = MA.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const seqs = [];
  for (const [mi, M] of [[0, MA], [1, MB]]) {
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } }, seq = [];
    globalThis.BOT_EXP = ['end'];
    for (let i = 0; i < 52; i++) { const s = playTurn(t.play, ct); const c0 = cpu(); const c = M.botPlay(t, s); ms[mi] += cpu() - c0; seq.push(c); applyPlay(t.play, ct, s, c); }
    globalThis.BOT_EXP = undefined;
    seqs.push(seq.join(''));
  }
  cardsN += 52;
  if (seqs[0] !== seqs[1]) { diff++; if (diff < 5) console.log('board', g, 'differs'); }
}
const sa = MA.botHxStats ? MA.botHxStats() : {}, sb = MB.botHxStats();
console.log(`boards ${N} seed ${seed}: boards differing ${diff}; ms A ${ms[0].toFixed(0)} B ${ms[1].toFixed(0)} (x${(ms[1] / ms[0]).toFixed(3)})`);
console.log('A', JSON.stringify({ ...sa, ms: Math.round(sa.ms) }), '\nB', JSON.stringify({ ...sb, ms: Math.round(sb.ms) }));
