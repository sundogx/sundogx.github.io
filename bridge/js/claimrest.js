// ======================= Claim the rest (feature: claimrest, round 32) =======================
// Loaded before js/render.js and js/app.js; uses their globals and table.js's (T, turnSeat, myLegal, mySeat, dummySeat, doAct, claimWatch, ...).
// At the start of a trick, when the hand you lead from (yours, or dummy's when you declare) holds only winners that
// nobody can beat or ruff, the empty middle of the table offers "Claim the rest": one tap claims every trick left,
// through the usual claim action (robot opponents accept it, since it holds double dummy).
// Only cards the player can see are used: the cards still out are the deck less the cards played, the leader's hand and
// partner's when it is face up (dummy, or your own hand when dummy leads). A defender's partner's cards count as out.
// The test is plain and sure: in each suit every card of the leader's beats every other card still in play (partner's too,
// so the suit can't block), and in a suit contract the opponents can't ruff: they have no trumps left, or the leader's
// trumps are all top and at least as many as all trumps out, so drawing them first leaves the rest good.
const ClaimRest = {
  // all of `hand` wins, leading from it; `out`: cards that may be in an opponent's hand; `partner`: partner's known cards
  allWinners(hand, out, partner, strain) {
    if (hand.length < 2) return false; // the last trick plays itself
    const others = out.concat(partner);
    for (const s of SUITS) {
      const mine = hand.filter(c => suitOf(c) === s);
      if (!mine.length) continue;
      const low = Math.min(...mine.map(rankOf));
      if (others.some(c => suitOf(c) === s && rankOf(c) > low)) return false;
    }
    if (strain && strain !== 'N') {
      const oppTr = out.filter(c => suitOf(c) === strain).length;
      if (oppTr && hand.filter(c => suitOf(c) === strain).length < oppTr) return false;
    }
    return true;
  },
  // what the player at seat `mine` sees: the leader's cards, partner's known cards and the cards out (null if not offered)
  view(t, mine) {
    if (!t || t.phase !== 'play' || t.claim || t.timeUp || !mine || !t.contract) return null;
    const tricks = t.play.tricks, tr = tricks[tricks.length - 1];
    if (!tr || tr.cards.length !== 4) return null; // the start of a trick, after the first
    const ts = turnSeat(t);
    if (!ts || controllerOf(t, ts) !== mine) return null;
    const dm = dummySeat(t), pt = partnerOf(ts);
    const known = s => s === mine || s === dm;
    const hand = remainingHand(t.hands, t.play, ts);
    const partner = known(pt) && Array.isArray(t.hands[pt]) ? remainingHand(t.hands, t.play, pt) : [];
    const seen = new Set(hand.concat(partner));
    for (const x of tricks) for (const pc of x.cards) seen.add(pc.card);
    const out = [];
    for (const s of SUITS) for (const r of RANKS) if (!seen.has(s + r)) out.push(s + r);
    return { hand, partner, out, left: 13 - completedTricks(t.play).length };
  },
  offered(t) {
    const v = this.view(t, mySeat(t));
    return !!v && v.left === v.hand.length && this.allWinners(v.hand, v.out, v.partner, t.contract.strain);
  },
  html(t) { return this.offered(t) ? '<br><button class="btn small crest" data-claimrest="1" title="All your cards are winners">Claim the rest</button>' : ''; },
  claim() {
    if (!this.offered(T)) return;
    const left = 13 - completedTricks(T.play).length, lc = T.chat[T.chat.length - 1];
    claimWatch = { id: T.id, board: T.board, mark: lc ? chatKey(lc) : '' }; // a rejection is told, as from the claim dialog
    doAct('claim', left, left);
  },
};
if (typeof document !== 'undefined') document.addEventListener('click', e => {
  if (!e.target.closest || !e.target.closest('[data-claimrest]')) return;
  e.preventDefault(); e.stopPropagation(); ClaimRest.claim();
}, true);
if (typeof module !== 'undefined') module.exports = { ClaimRest };
