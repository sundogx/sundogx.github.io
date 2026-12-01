// Speed and identity bench for the drills' bidding check (js/drills.js drBidExtract), as in tests/drillbidtest.js.
// Usage: node tests/drbidbench.js [bidding.js=js/bidding.js] [boards=2000] [out=-]
// Robots bid seeded boards with slips by one seat (30% of its calls); drBidExtract then checks each board (made-up DD
// table). Prints ms a board for drBidExtract; out gets every auction and the problems found (cmp it between versions).
const path = require('path');
Object.assign(globalThis, require(path.join(__dirname, '../js/engine.js')));
Object.assign(globalThis, require(path.resolve(process.argv[2] || path.join(__dirname, '../js/bidding.js'))));
const D = require(path.join(__dirname, '../js/drills.js'));
const N = +process.argv[3] || 2000, OUT = process.argv[4] || '-';
const dealRnd = seededRand('drillbid'), rnd = seededRand('drillbid-slips');
function fakeDD(hands) {
  const t = {};
  for (const d of SEATS) {
    t[d] = {}; const p = partnerOf(d), pts = hcp(hands[d]) + hcp(hands[p]);
    for (const st of ['N', 'S', 'H', 'D', 'C']) {
      const fit = st === 'N' ? 0 : hands[d].concat(hands[p]).filter(c => c[0] === st).length - 8;
      t[d][st] = Math.max(0, Math.min(13, Math.round(6.5 + (pts - 20) / 3 + (st === 'N' ? 0 : fit * 0.8))));
    }
  }
  return t;
}
const robotCall = (hands, dealer, au, vul) => { const by = auctionTurn(dealer, au), r = botCall(hands[by], by, dealer, au, vul); return r.alert ? { call: r.call, by, alert: r.alert } : { call: r.call, by }; };
let ms = 0; const lines = [];
for (let g = 0; g < N; g++) {
  const bn = g + 1, dealer = boardDealer(bn), vul = boardVul(bn), hands = deal(dealRnd), dd = fakeDD(hands);
  const seat = SEATS[g % 4], auction = [];
  while (!auctionOver(auction) && auction.length < 80) {
    const c = robotCall(hands, dealer, auction, vul);
    if (c.by === seat && rnd() < 0.3) {
      const legal = legalCalls(dealer, auction), v = bidValue(c.call);
      const near = legal.filter(x => x === 'P' || (bidValue(x) >= 0 && (v < 0 ? bidValue(x) < 10 + Math.max(0, ...auction.map(a => bidValue(a.call))) : Math.abs(bidValue(x) - v) <= 6)));
      auction.push({ call: near[Math.floor(rnd() * near.length)] || 'P', by: seat });
    } else auction.push(c);
  }
  const r = { id: 'p::' + g, date: 1e12 + g, seat, h: { board: bn, dealer, vul, hands, auction, contract: finalContract(auction) } };
  const t0 = process.hrtime.bigint(), found = D.drBidExtract(r, dd); ms += Number(process.hrtime.bigint() - t0) / 1e6;
  lines.push(bn + ' ' + auction.map(a => a.call + (a.alert ? '[' + a.alert + ']' : '')).join(' ') + '\n ' + JSON.stringify(found));
}
if (OUT !== '-') require('fs').writeFileSync(OUT, lines.join('\n') + '\n');
console.log(JSON.stringify({ boards: N, msPerBoard: +(ms / N).toFixed(3) }));
