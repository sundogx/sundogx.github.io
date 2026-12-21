// g1: botLeadWith (feature cache on A) = botLead, many hands per auction context (cache hits exercised)
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js'), L = require('../js/leads.js'); globalThis.shown = B.shown;
let n = 0, bad = 0;
const G = +process.argv[2] || 1500, K = +process.argv[3] || 60;
for (let g = 0; g < G; g++) {
  const rand = seededRand('g1leq:' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const seat = nextSeat(ct.declarer), A = L.botLeadCtx(auction, ct, seat, vul);
  // hands that share the other seats' cards with the real deal (the leader's hand re-dealt from leader + partner)
  const pool = hands[seat].concat(hands[partnerOf(seat)]);
  for (let k = 0; k < K; k++) {
    let h;
    if (k === 0) h = hands[seat];
    else if (k % 2) { const r2 = seededRand('g1leqh:' + g + ':' + k), p = pool.slice(); for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; } h = sortHand(p.slice(0, 13)); }
    else h = sortHand(deal(seededRand('g1leqh:' + g + ':' + k)).N);
    const a = L.botLead(h, auction, ct, seat, vul), b = L.botLeadWith(h, A, auction, ct, seat); n++; const M = [0, 0, 0, 0]; for (const x of h) M[SUITS.indexOf(x[0])] |= 1 << rankOf(x); const c2 = L.botLeadWithM(M, A, auction, ct, seat); if (c2 !== a) { bad++; if (bad < 5) console.log("Mdiff", g, k, a, c2); }
    if (a !== b) { bad++; if (bad < 5) console.log('diff', g, k, a, b); }
  }
}
console.log('checked', n, 'differ', bad);
