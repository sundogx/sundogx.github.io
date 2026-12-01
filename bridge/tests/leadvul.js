// Round 20 (playperf20): does the board's vulnerability change the heuristic opening lead (botLead) or what shown()
// reads for each seat? botPlayH now passes t.vul to botLead (before: undefined), so auctionMetas' one-entry memo
// stops flipping between the two values. Prints the number of leads and seat readings that differ.
// usage: node tests/leadvul.js [boards=20000] [seed=lv]
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js'); globalThis.shown = B.shown;
const L = require('../js/leads.js');
const N = +process.argv[2] || 20000, seed = process.argv[3] || 'lv';
let leads = 0, dl = 0, reads = 0, dr = 0;
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction);
  if (!ct) continue;
  const ld = nextSeat(ct.declarer);
  leads++; if (L.botLead(hands[ld], auction, ct, ld, vul) !== L.botLead(hands[ld], auction, ct, ld)) dl++;
  for (const s of SEATS) { reads++; if (JSON.stringify(B.shown(auction, s, vul)) !== JSON.stringify(B.shown(auction, s))) dr++; }
}
console.log(JSON.stringify({ boards: N, leads, leadsDiffer: dl, seatReadings: reads, readingsDiffer: dr }));
