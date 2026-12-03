// (round 30 end30) Endgame decisions (7 cards or fewer, robots in all four seats, BOT_EXP end) where js/bots.js botEndgame's
// old candidate dedupe (END_GONEOLD=1: every card of the trick in progress counted as gone) picks a different card.
// usage: node tests/r30-endgone.js [boards=300] [seed=cnt]
const B = require('path').join(__dirname, '../js/');
Object.assign(globalThis, require(B + 'engine.js'));
const NB = require(B + 'bots.js');
globalThis.BOT_EXP = ['end'];
const N = +process.argv[2] || 300, seed = process.argv[3] || 'cnt';
let dec = 0, diff = 0, tcur = 0; const ex = [];
for (let g = 0; g < N; g++) {
  const rand = seededRand(seed + ':' + g);
  const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = NB.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s }); }
  const ct = finalContract(auction); if (!ct) continue;
  const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) {
    const s = playTurn(t.play, ct);
    const left = remainingHand(hands, t.play, s).length;
    let card;
    if (left <= 7 && left >= 2 && legalPlays(hands, t.play, ct, s).length > 1) {
      dec++;
      const tr = t.play.tricks[t.play.tricks.length - 1]; if (tr && tr.cards.length && tr.cards.length < 4) tcur++;
      globalThis.END_GONEOLD = 1; const a = NB.botPlay(t, s); delete globalThis.END_GONEOLD;
      card = NB.botPlay(t, s);
      if (a !== card) { diff++; if (ex.length < 5) ex.push({ g, s, old: a, now: card, trick: tr && tr.cards.map(x => x.card).join(' '), my: legalPlays(hands, t.play, ct, s).join(' '), strain: ct.strain }); }
    } else card = NB.botPlay(t, s);
    applyPlay(t.play, ct, s, card);
  }
}
console.log(JSON.stringify({ N, seed, endDecisions: dec, following: tcur, changed: diff, pct: (100 * diff / dec).toFixed(2), ex }, null, 1));
