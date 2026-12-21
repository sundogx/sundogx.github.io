// g1: endgame layouts solved per decision by cards left (botEndStats deltas), with HX on (env HX, default ROLL_HXPEN=1)
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const N = +process.argv[2] || 30, seed = process.argv[3] || 'g1endl';
for (const [k, v] of (process.env.HX || 'ROLL_HXPEN=1').split(' ').filter(Boolean).map(x => x.split('='))) globalThis[k] = v;
const agg = {};
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  globalThis.BOT_EXP = ['end'];
  for (let i = 0; i < 52; i++) {
    const s = playTurn(t.play, ct), left = 13 - Math.floor(i / 4), dside = sameSide(s, ct.declarer) ? 'decl' : 'def';
    const e0 = { ...B.botEndStats() }; const c = B.botPlay(t, s); const e1 = B.botEndStats();
    if (e1.calls > e0.calls) { const k = dside + left, a = agg[k] || (agg[k] = { n: 0, lays: 0, over: 0, hist: {} }); a.n++; a.lays += e1.lays - e0.lays; a.over += e1.over - e0.over; const L = e1.lays - e0.lays; a.hist[L] = (a.hist[L] || 0) + 1; }
    applyPlay(t.play, ct, s, c);
  }
}
for (const [k, a] of Object.entries(agg).sort()) { const xs = []; for (const [L, n] of Object.entries(a.hist)) for (let i = 0; i < n; i++) xs.push(+L); xs.sort((x, y) => x - y);
  console.log(`${k.padEnd(6)} n ${String(a.n).padStart(4)} lays/call ${(a.lays / a.n).toFixed(1)} over ${(100 * a.over / a.n).toFixed(0)}%  p10 ${xs[Math.floor(.1 * xs.length)]} p50 ${xs[Math.floor(.5 * xs.length)]} p90 ${xs[Math.floor(.9 * xs.length)]}`); }
