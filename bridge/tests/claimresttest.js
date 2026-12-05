// Claim the rest (js/claimrest.js ClaimRest.allWinners): whenever it says the hand on lead holds only winners, judged
// from what the player sees, the side really takes every trick left double dummy (claimHolds in js/bots.js). Also a few
// hand-made cases. Usage: node tests/claimresttest.js [boards]   (default 400)
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const { ClaimRest } = require('../js/claimrest.js');
const N = +process.argv[2] || 400;
let fails = 0; const bad = (...m) => { fails++; if (fails < 10) console.log('FAIL', ...m); };
const A = (s, h, o, p, st, want, m) => { if (ClaimRest.allWinners(s.split(' '), o ? o.split(' ') : [], p ? p.split(' ') : [], st) !== want) bad(m); void h; };
// hand-made: [leader, out, partner, strain]
A('SA SK HK', 0, 'SQ S2 HA', '', 'N', false, 'a heart loser');
A('SA SK HA', 0, 'SQ S2 H2', '', 'N', true, 'all top at notrump');
A('SA SK HA', 0, 'SQ C2 H2', '', 'S', true, 'opponents have no trumps');
A('HA HK', 0, 'S2 H3', '', 'S', false, 'a trump out: the heart winners can be ruffed');
A('HA HK SA', 0, 'S2 H2 H3', '', 'S', true, 'the ace draws the last trump');
A('HA SA', 0, 'S2 S3 H3', '', 'S', false, 'more trumps out than the leader has');
A('SA SK HA', 0, 'SQ S2 H2', '', 'S', true, 'AK draw the two trumps out');
A('SK SQ', 0, 'S2', 'SA', 'N', false, 'partner holds the ace: the suit blocks');
A('SA', 0, 'S2', '', 'N', false, 'one card: the last trick plays itself');
const rand = seededRand('claimrest');
let offered = 0, positions = 0;
for (let b = 0; b < N; b++) {
  const hands = deal(rand), dec = SEATS[Math.floor(rand() * 4)];
  const contract = { level: 1, strain: STRAINS[Math.floor(rand() * 5)], doubled: 0, declarer: dec };
  const t = { hands, contract, play: { tricks: [] }, auction: [] }, dm = partnerOf(dec);
  for (let k = 0; k < 52; k++) {
    const s = playTurn(t.play, contract);
    const tr = t.play.tricks[t.play.tricks.length - 1];
    if (tr && tr.cards.length === 4 && k < 48) { // the start of a trick: look from the leader's controller
      positions++;
      const pt = partnerOf(s), knowsPartner = s === dec || s === dm;
      const hand = remainingHand(hands, t.play, s), partner = knowsPartner ? remainingHand(hands, t.play, pt) : [];
      const seen = new Set(hand.concat(partner)); for (const x of t.play.tricks) for (const pc of x.cards) seen.add(pc.card);
      const out = []; for (const su of SUITS) for (const r of RANKS) if (!seen.has(su + r)) out.push(su + r);
      if (ClaimRest.allWinners(hand, out, partner, contract.strain)) {
        offered++;
        const left = 13 - completedTricks(t.play).length;
        if (B.claimHolds(t, s, left) !== true) bad('board', b, 'leader', s, 'claims', left, JSON.stringify(t.play.tricks.length));
      }
    }
    applyPlay(t.play, contract, s, B.botPlay(t, s));
  }
}
console.log(`claimresttest: ${positions} trick starts, offered at ${offered}`);
console.log(fails ? `claimresttest: ${fails} FAILED` : 'claimresttest: ok');
process.exit(fails ? 1 : 0);
