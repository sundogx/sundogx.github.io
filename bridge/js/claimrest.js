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
// In the middle of a trick (round 32, crest36) it is offered when the hand to play has a card that surely wins the trick
// and leaves only winners, or (declarer's side) the partner's card already played surely wins and partner's hand is all
// winners: "surely" again from visible cards only (every card out may be held by any later player, who may ruff).
// Key C claims too (js/app.js keyboard).
const ClaimRest = {
  // all of `hand` wins, leading from it; `out`: cards that may be in an opponent's hand; `partner`: partner's known cards
  allWinners(hand, out, partner, strain) {
    return hand.length >= 2 && this.sure(hand, out, partner, strain); // the last trick plays itself
  },
  sure(hand, out, partner, strain) {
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
  // card x, played after y, beats y whatever was led: higher in y's suit, or a trump on a plain card
  beats(x, y, strain) { return suitOf(x) === suitOf(y) ? rankOf(x) > rankOf(y) : strain !== 'N' && suitOf(x) === strain; },
  // the hand to play (`hand`, seat ts) in the middle of trick `tr`: some card gives the claimer's side this trick and every one after.
  // known: partner's cards are seen (declarer and dummy); otherwise they are in `out`.
  mid(tr, ts, hand, out, partner, known, strain) {
    if (hand.length < 2) return false;
    const led = suitOf(tr.cards[0].card), pt = partnerOf(ts), after = [];
    for (let s = ts, i = tr.cards.length; i < 3; i++) after.push(s = nextSeat(s));
    const bs = trickWinner(tr, strain), best = tr.cards.find(pc => pc.seat === bs).card;
    const follow = a => { const f = a.filter(c => suitOf(c) === led); return f.length ? f : a; };
    // card w, winning now, stays winning: no card out beats it, and a seen partner still to play can go under it
    const holds = w => !out.some(x => this.beats(x, w, strain)) && (!after.includes(pt) || follow(partner).some(x => !this.beats(x, w, strain)));
    for (const c of follow(hand)) {
      const rest = hand.filter(x => x !== c);
      if (this.beats(c, best, strain)) { if (holds(c) && this.sure(rest, out, partner, strain)) return true; }
      else if (known && bs === pt && holds(best) && this.sure(partner, out, rest, strain)) return true;
    }
    return false;
  },
  // what the player at seat `mine` sees: the leader's cards, partner's known cards and the cards out (null if not offered)
  view(t, mine) {
    if (!t || t.phase !== 'play' || t.claim || t.timeUp || !mine || !t.contract) return null;
    const tricks = t.play.tricks, tr = tricks[tricks.length - 1];
    if (!tr) return null; // after the opening lead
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
    return { hand, partner, out, known: known(pt), tr: tr.cards.length < 4 ? tr : null, ts, left: 13 - completedTricks(t.play).length };
  },
  offered(t) {
    const v = this.view(t, mySeat(t));
    if (!v || v.left !== v.hand.length) return false;
    return v.tr ? this.mid(v.tr, v.ts, v.hand, v.out, v.partner, v.known, t.contract.strain) : this.allWinners(v.hand, v.out, v.partner, t.contract.strain);
  },
  // round 34 touch34: the C key is named only when a keyboard is likely (not a touch-only device: coarse pointer, no hover)
  keys: () => !(typeof matchMedia === 'function' && matchMedia('(pointer: coarse) and (hover: none)').matches),
  button() { return `<button class="btn small crest" data-claimrest="1" title="All your cards are winners${this.keys() ? ' (C)' : ''}">Claim the rest</button>`; },
  html(t) { return this.offered(t) ? '<br>' + this.button() : ''; },
  midHTML(t, pos) { return pos && this.offered(t) ? `<div class="tslot ${pos} crestslot">${this.button()}</div>` : ''; }, // mid-trick: in the empty place of the card to play
  // round 33: the first time the button shows for a position, screen readers hear it once (#srLive). Queued after this
  // render's own words (srAnnounce runs after renderFelt), so the card just played is said first. Focus stays where it is.
  said: '',
  announce(t) {
    const key = t.id + ':' + t.board + ':' + t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0);
    if (key === this.said || typeof srQueue !== 'function') return;
    this.said = key;
    queueMicrotask(() => srQueue([this.keys() ? 'Claim the rest available, press C.' : 'Claim the rest available.']));
  },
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
