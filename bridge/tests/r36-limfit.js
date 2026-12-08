// (round 36 infer36) How often the real hidden hands misfit the auction limits the robots' layouts are dealt to (penalty
// > 0 by ddSeatPen), by what the seat did, with the rollouts' old limits (no DD_LIMX) and the DD sampler's. Usage: node tests/r36-limfit.js [boards]
const B = __dirname + '/../';
Object.assign(globalThis, require(B + 'js/engine.js'));
const NB = require(B + 'js/bots.js'); const D = require(B + 'js/ddplay.js');
const N = +process.argv[2] || 2000;
const agg = {};
const add = (k, v) => { const a = agg[k] || (agg[k] = { n: 0, s: 0, bad: 0 }); a.n++; a.s += v; if (v) a.bad++; };
const cat = (auction, seat) => {
  const i0 = auction.findIndex(a => a.by === seat), first = auction[i0];
  const anyBid = auction.slice(0, i0).some(a => bidValue(a.call) >= 0);
  const mine = auction.filter(a => a.by === seat);
  if (!anyBid) return 'open:' + (first.call === 'P' ? (mine.every(a => a.call === 'P') ? 'passAll' : 'pass-then-bid') : /^1[CDHS]/.test(first.call) ? '1suit' : first.call.length === 2 && /^[23][CDHS]/.test(first.call) ? 'pre' : first.call);
  if (mine.every(a => a.call === 'P')) { const op = auction.find(a => bidValue(a.call) >= 0); return (sameSide(op.by, seat) ? 'silentPartner:' : 'silentOpp:') + op.call; }
  return 'bidder';
};
for (let g = 0; g < N; g++) {
  const rand = seededRand('i36:' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = NB.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  for (const s of SEATS) {
    const k0 = D.ddAuctionLimits(auction, s, vul, true, true), k1 = D.ddAuctionLimits(auction, s, vul, true, false, D.DD_LIMX ? { p6c: 1, pre: 15, cont: 10 } : {});
    const p0 = D.ddSeatPen(k0, hands[s]), p1 = D.ddSeatPen(k1, hands[s]);
    const c = cat(auction, s);
    add('ALL bots', p0); add('ALL ddlimx', p1);
    add('bots ' + c, p0); if (p1 !== p0) add('limx ' + c, p1);
    // which term
    const pts = hcp(hands[s]), L = suitLengths(hands[s]);
    if (pts > k0.hcpMax) add('term hcpOver ' + c, pts - k0.hcpMax);
    if (pts < k0.hcpMin) add('term hcpUnder ' + c, k0.hcpMin - pts);
    for (const su of SUITS) { if (L[su] < k0.lenMin[su]) add('term lenUnder ' + c, k0.lenMin[su] - L[su]); if (L[su] > k0.lenMax[su]) add('term lenOver ' + c, L[su] - k0.lenMax[su]); }
  }
}
for (const [k, a] of Object.entries(agg).sort()) if (a.n >= 20 || k.startsWith('term')) console.log(k.padEnd(40), a.n, 'mean', (a.s / a.n).toFixed(3), 'bad%', (100 * a.bad / a.n).toFixed(1));
