// (round 36 infer36) How well the best K of P random layouts fit the defenders' auction limits when the real layout fits
// (zeroFrac: share of fitting layouts; topKpen: mean penalty of the K kept). Usage: node tests/r36-poolfit.js [boards] [P]
const B = __dirname + '/../';
Object.assign(globalThis, require(B + 'js/engine.js'));
const NB = require(B + 'js/bots.js'); const D = require(B + 'js/ddplay.js');
const N = +process.argv[2] || 1000, P = +process.argv[3] || 64, K = 10;
const agg = {}; const add = (k, v) => { const a = agg[k] || (agg[k] = { n: 0, s: 0 }); a.n++; a.s += v; };
for (let g = 0; g < N; g++) {
  const rand = seededRand('i36:' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = NB.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const L = nextSeat(ct.declarer), Rr = partnerOf(L);
  const lim = [L, Rr].map(s => D.ddAuctionLimits(auction, s, vul, true, true, D.DD_LIMX));
  const realPen = D.ddSeatPen(lim[0], hands[L]) + D.ddSeatPen(lim[1], hands[Rr]);
  if (realPen) continue;
  const pool = hands[L].concat(hands[Rr]);
  const r2 = seededRand('x' + g); const pens = [];
  for (let k = 0; k < P; k++) { const a = pool.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r2() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } pens.push(D.ddSeatPen(lim[0], a.slice(0, 13)) + D.ddSeatPen(lim[1], a.slice(13))); }
  pens.sort((a, b) => a - b);
  const z = pens.filter(x => !x).length, topK = pens.slice(0, K).reduce((a, b) => a + b, 0) / K;
  const tight = lim.some(l => l.hcpMax - l.hcpMin <= 6 || SUITS.some(s => l.lenMin[s] >= 5)) ? 'tight' : 'loose';
  add('all zeroFrac', z / P); add('all topKpen', topK); add('all topKbad', pens[K - 1] > 0 ? 1 : 0);
  add(tight + ' zeroFrac', z / P); add(tight + ' topKpen', topK); add(tight + ' topKbad(K-th>0)', pens[K - 1] > 0 ? 1 : 0); add(tight + ' best>0', pens[0] > 0 ? 1 : 0);
}
for (const [k, a] of Object.entries(agg)) console.log(k.padEnd(28), a.n, (a.s / a.n).toFixed(3));
