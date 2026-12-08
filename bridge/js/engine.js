// ===== Bridge rules engine (pure, no DOM) =====
const SEATS = ['N', 'E', 'S', 'W'];
const SEAT_NAME = { N: 'North', E: 'East', S: 'South', W: 'West' };
const SUITS = ['S', 'H', 'D', 'C'];           // display order
const STRAINS = ['C', 'D', 'H', 'S', 'N'];    // bidding order
const RANKS = '23456789TJQKA';
const SYM = { S: '♠', H: '♥', D: '♦', C: '♣', N: 'NT' };
const VUL_TABLE = ['None','NS','EW','Both','NS','EW','Both','None','EW','Both','None','NS','Both','None','NS','EW'];

const nextSeat = s => SEATS[(SEATS.indexOf(s) + 1) % 4];
const partnerOf = s => SEATS[(SEATS.indexOf(s) + 2) % 4];
const sideOf = s => (s === 'N' || s === 'S') ? 'NS' : 'EW';
const sameSide = (a, b) => sideOf(a) === sideOf(b);
const suitOf = c => c[0];
const RANK_CC = new Int8Array(128).fill(-1); [...RANKS].forEach((r, i) => { RANK_CC[r.charCodeAt(0)] = i; });
const rankOf = c => { const k = c.charCodeAt(1); return k < 128 ? RANK_CC[k] : -1; }; // = RANKS.indexOf(c[1]) for any one character (-1 for none or any other), by a char-code table (speed)
const rankLabel = r => (r === 'T' ? '10' : r);

// (board numbers below 1, e.g. an imported "Board 0", wrap round like any other: board 0 is board 16)
function boardDealer(n) { return SEATS[(((n - 1) % 4) + 4) % 4]; }
function boardVul(n) { return VUL_TABLE[(((n - 1) % 16) + 16) % 16]; }
function isVul(vul, seat) { return vul === 'Both' || vul === sideOf(seat); }

// sortHand's order as one number a card: suit (SUITS order, -1 first), then rank high to low, then place (= the stable
// sort's order for equal cards); the cards are sorted by these numbers (speed: no comparator calls)
const SORT_SUIT_CC = new Int8Array(128).fill(-1); SUITS.forEach((s, i) => { SORT_SUIT_CC[s.charCodeAt(0)] = i; });
const sortKeys = new Int32Array(64);
function sortHand(cards) {
  const n = cards.length;
  if (n <= 64 && Array.isArray(cards)) {
    let ok = true;
    for (let i = 0; i < n; i++) {
      const c = cards[i];
      if (typeof c !== 'string' || c.length < 1) { ok = false; break; }
      const k0 = c.charCodeAt(0), sa = k0 < 128 ? SORT_SUIT_CC[k0] : -1;
      const key = ((sa + 1) * 16 + (13 - rankOf(c))) * 64 + i;
      let j = i - 1; // insertion sort (keys are all different, so this is the one order)
      while (j >= 0 && sortKeys[j] > key) { sortKeys[j + 1] = sortKeys[j]; j--; }
      sortKeys[j + 1] = key;
    }
    if (ok) {
      const out = new Array(n);
      for (let i = 0; i < n; i++) out[i] = cards[sortKeys[i] & 63];
      return out;
    }
  }
  return cards.slice().sort((a, b) => {
    const sa = SUITS.indexOf(suitOf(a)), sb = SUITS.indexOf(suitOf(b));
    return sa !== sb ? sa - sb : rankOf(b) - rankOf(a);
  });
}

function seededRand(str) { // sfc32 with a 128-bit state, seeded from a string (cyrb128 hash)
  let h1 = 1779033703, h2 = 3144134277, h3 = 1013904242, h4 = 2773480762;
  for (let i = 0; i < str.length; i++) {
    const k = str.charCodeAt(i);
    h1 = h2 ^ Math.imul(h1 ^ k, 597399067); h2 = h3 ^ Math.imul(h2 ^ k, 2869860233);
    h3 = h4 ^ Math.imul(h3 ^ k, 951274213); h4 = h1 ^ Math.imul(h4 ^ k, 2716044179);
  }
  h1 = Math.imul(h3 ^ h1 >>> 18, 597399067); h2 = Math.imul(h4 ^ h2 >>> 22, 2869860233);
  h3 = Math.imul(h1 ^ h3 >>> 17, 951274213); h4 = Math.imul(h2 ^ h4 >>> 19, 2716044179);
  // (round 41) the state a, b, c, d in an Int32Array (the same bits as uint32: every step is mod 2^32), not numbers
  // boxed on the heap at each call; speed
  const q = new Int32Array([h1 ^ h2 ^ h3 ^ h4, h2 ^ h1, h3 ^ h1, h4 ^ h1]);
  return () => {
    const a = q[0], b = q[1], c = q[2], d = q[3], t = (a + b | 0) + d | 0, c1 = c << 21 | c >>> 11;
    q[3] = d + 1 | 0; q[0] = b ^ b >>> 9; q[1] = c + (c << 3) | 0; q[2] = c1 + t | 0;
    return (t >>> 0) / 4294967296;
  };
}
function deal(rand = Math.random) {
  const deck = [];
  for (const s of SUITS) for (const r of RANKS) deck.push(s + r);
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const hands = {};
  SEATS.forEach((s, i) => { hands[s] = sortHand(deck.slice(i * 13, i * 13 + 13)); });
  return hands;
}

const HCP_V = { A: 4, K: 3, Q: 2, J: 1 }, HCP_CC = new Int8Array(128); HCP_CC[65] = 4; HCP_CC[75] = 3; HCP_CC[81] = 2; HCP_CC[74] = 1;
function hcp(cards) { // (speed: one table for all calls, by character code; = cards.reduce((t, c) => t + ({A:4,K:3,Q:2,J:1}[c[1]] || 0), 0))
  if (!Array.isArray(cards)) return cards.reduce((t, c) => t + (HCP_V[c[1]] || 0), 0);
  let t = 0;
  for (let i = 0; i < cards.length; i++) {
    if (!(i in cards)) continue; // (reduce skips holes)
    const c = cards[i];
    if (typeof c === 'string') { const k = c.charCodeAt(1); if (k < 128) t += HCP_CC[k]; } // (NaN for a one-character string: 0)
    else t += HCP_V[c[1]] || 0;
  }
  return t;
}
function suitLengths(cards) { // (speed: counted in locals by character code; anything else, or a hole, the plain way)
  if (Array.isArray(cards)) {
    let S = 0, H = 0, D = 0, C = 0, i = 0;
    for (; i < cards.length; i++) {
      const c = cards[i];
      if (typeof c !== 'string') break;
      const k = c.charCodeAt(0);
      if (k === 83) S++; else if (k === 72) H++; else if (k === 68) D++; else if (k === 67) C++; else break;
    }
    if (i === cards.length) return { S, H, D, C };
  }
  const L = { S: 0, H: 0, D: 0, C: 0 };
  cards.forEach(c => L[suitOf(c)]++);
  return L;
}

// ---- Auction ----
function bidValue(call) { // '1C' -> 0 ... '7N' -> 34; non-bids -> -1
  if (typeof call === 'string') { // (speed: the same as the test below, without a regular expression)
    if (call.length !== 2) return -1;
    const l = call.charCodeAt(0) - 48, k = call.charCodeAt(1);
    const st = k === 67 ? 0 : k === 68 ? 1 : k === 72 ? 2 : k === 83 ? 3 : k === 78 ? 4 : -1; // = STRAINS.indexOf(call[1]) (C D H S N)
    return l >= 1 && l <= 7 && st >= 0 ? (l - 1) * 5 + st : -1;
  }
  if (!/^[1-7][CDHSN]$/.test(call)) return -1;
  return (+call[0] - 1) * 5 + STRAINS.indexOf(call[1]);
}
function lastBid(auction) {
  for (let i = auction.length - 1; i >= 0; i--) if (bidValue(auction[i].call) >= 0) return auction[i];
  return null;
}
function lastNonPass(auction) {
  for (let i = auction.length - 1; i >= 0; i--) if (auction[i].call !== 'P') return auction[i];
  return null;
}
function auctionTurn(dealer, auction) { // = dealer moved on auction.length seats (speed: no loop; a non-seat dealer becomes 'N' after one step as nextSeat does)
  const n = auction.length;
  if (!(n > 0)) return dealer;
  return SEATS[(SEATS.indexOf(dealer) + n) % 4];
}
function auctionOver(auction) {
  const n = auction.length;
  if (n < 4) return false;
  // either 4 passes or bid followed by 3 passes (speed: the last three read directly, = auction.slice(-3).every(a => a.call === 'P'))
  return auction[n - 1].call === 'P' && auction[n - 2].call === 'P' && auction[n - 3].call === 'P';
}
const BID_NAME = []; for (let v = 0; v < 35; v++) BID_NAME.push(`${Math.floor(v / 5) + 1}${STRAINS[v % 5]}`); // '1C' ... '7N'
function legalCalls(dealer, auction) {
  const seat = auctionTurn(dealer, auction);
  const calls = ['P'];
  const lb = lastBid(auction);
  const start = lb ? bidValue(lb.call) + 1 : 0;
  for (let v = start; v < 35; v++) calls.push(BID_NAME[v]);
  const lnp = lastNonPass(auction);
  if (lnp && !sameSide(lnp.by, seat)) {
    if (bidValue(lnp.call) >= 0) calls.push('X');
    if (lnp.call === 'X') calls.push('XX');
  }
  return calls;
}
function isLegalCall(dealer, auction, call) { return legalCalls(dealer, auction).includes(call); }
function finalContract(auction) {
  const lb = lastBid(auction);
  if (!lb) return null; // passed out
  const idx = auction.lastIndexOf(lb);
  let doubled = 0;
  for (let i = idx + 1; i < auction.length; i++) {
    if (auction[i].call === 'X') doubled = 1;
    if (auction[i].call === 'XX') doubled = 2;
  }
  const strain = lb.call[1];
  const side = sideOf(lb.by);
  const declarer = auction.find(a => bidValue(a.call) >= 0 && a.call[1] === strain && sideOf(a.by) === side).by;
  return { level: +lb.call[0], strain, doubled, declarer };
}
function contractText(c) {
  if (!c) return 'Passed out';
  return `${c.level}${SYM[c.strain]}${c.doubled === 1 ? 'X' : c.doubled === 2 ? 'XX' : ''} by ${SEAT_NAME[c.declarer]}`;
}
function callText(call) {
  if (call === 'P') return 'Pass';
  if (call === 'X' || call === 'XX') return call;
  return call[0] + SYM[call[1]];
}

// ---- Play ----
// play state lives in table.play = { tricks: [{leader, cards:[{seat,card}]}] }
function trickWinner(trick, strain) { // (speed: no copy of the cards; the best card's suit and rank kept)
  const cards = trick.cards;
  let best = cards[0], bs = suitOf(best.card), br = rankOf(best.card);
  for (let i = 1; i < cards.length; i++) {
    const pc = cards[i], s = suitOf(pc.card);
    if (s === bs) { const r = rankOf(pc.card); if (r > br) { best = pc; br = r; } }
    else if (strain !== 'N' && s === strain) { best = pc; bs = s; br = rankOf(pc.card); }
  }
  return best.seat;
}
function playedCards(play) {
  const set = new Set();
  for (const t of play.tricks) for (const pc of t.cards) set.add(pc.card);
  return set;
}
// card -> 0..51 from its two character codes (-1 for anything else), and a scratch table of the cards played
const CARD_SUIT_IX = new Int8Array(128).fill(-1); SUITS.forEach((s, i) => { CARD_SUIT_IX[s.charCodeAt(0)] = i; });
const cardIx = c => {
  if (typeof c !== 'string' || c.length !== 2) return -1;
  const a = c.charCodeAt(0), b = c.charCodeAt(1);
  if (a > 127 || b > 127 || CARD_SUIT_IX[a] < 0 || RANK_CC[b] < 0) return -1;
  return CARD_SUIT_IX[a] * 13 + RANK_CC[b];
};
const playedMark = new Uint8Array(52);
function remainingHand(hands, play, seat) { // = hands[seat] less playedCards(play), without building a Set (speed)
  const hand = hands[seat];
  playedMark.fill(0);
  for (const t of play.tricks) for (const pc of t.cards) {
    const i = cardIx(pc.card);
    if (i < 0) { const used = playedCards(play); return hand.filter(c => !used.has(c)); } // not a card: the plain way
    playedMark[i] = 1;
  }
  const out = [];
  for (const c of hand) { const i = cardIx(c); if (i < 0 || !playedMark[i]) out.push(c); }
  return out;
}
function currentTrick(play) {
  const t = play.tricks[play.tricks.length - 1];
  return t && t.cards.length < 4 ? t : null;
}
function completedTricks(play) { return play.tricks.filter(t => t.cards.length === 4); }
function playTurn(play, contract) {
  const t = play.tricks[play.tricks.length - 1];
  if (!t) return nextSeat(contract.declarer);
  if (t.cards.length < 4) {
    const lastSeat = t.cards.length ? t.cards[t.cards.length - 1].seat : null;
    return lastSeat ? nextSeat(lastSeat) : t.leader;
  }
  return trickWinner(t, contract.strain);
}
function legalPlays(hands, play, contract, seat) {
  const hand = remainingHand(hands, play, seat);
  const t = currentTrick(play);
  if (!t || t.cards.length === 0) return hand;
  const led = suitOf(t.cards[0].card);
  const follow = hand.filter(c => suitOf(c) === led);
  return follow.length ? follow : hand;
}
function applyPlay(play, contract, seat, card) {
  let t = currentTrick(play);
  if (!t) { t = { leader: seat, cards: [] }; play.tricks.push(t); }
  t.cards.push({ seat, card });
  return t.cards.length === 4 ? trickWinner(t, contract.strain) : null;
}
function tricksWon(play, contract) {
  let decl = 0, def = 0;
  for (const t of completedTricks(play)) {
    if (sameSide(trickWinner(t, contract.strain), contract.declarer)) decl++; else def++;
  }
  return { decl, def };
}

// ---- Scoring (duplicate) ----
// returns score from the declaring side's perspective
function scoreContract(c, tricks, vul) {
  const v = isVul(vul, c.declarer);
  const need = c.level + 6;
  const dbl = c.doubled || 0; // a contract without the field is undoubled
  const mult = dbl === 2 ? 4 : dbl === 1 ? 2 : 1;
  if (tricks >= need) {
    const per = (c.strain === 'C' || c.strain === 'D') ? 20 : 30;
    let trickScore = c.level * per + (c.strain === 'N' ? 10 : 0);
    trickScore *= mult;
    let score = trickScore;
    score += trickScore >= 100 ? (v ? 500 : 300) : 50;
    if (c.level === 6) score += v ? 750 : 500;
    if (c.level === 7) score += v ? 1500 : 1000;
    if (dbl === 1) score += 50;
    if (dbl === 2) score += 100;
    const over = tricks - need;
    if (dbl === 0) score += over * per;
    else score += over * (v ? 200 : 100) * (dbl === 2 ? 2 : 1);
    return score;
  }
  const down = need - tricks;
  if (dbl === 0) return -down * (v ? 100 : 50);
  let pen = 0;
  for (let i = 1; i <= down; i++) {
    if (v) pen += i === 1 ? 200 : 300;
    else pen += i === 1 ? 100 : i <= 3 ? 200 : 300;
  }
  if (dbl === 2) pen *= 2;
  return -pen;
}
function scoreNS(c, tricks, vul) {
  if (!c) return 0;
  const s = scoreContract(c, tricks, vul);
  return sideOf(c.declarer) === 'NS' ? s : -s;
}
function resultText(c, tricks) {
  if (!c) return 'Passed out';
  const d = tricks - (c.level + 6);
  return d === 0 ? '=' : d > 0 ? `+${d}` : `${d}`;
}
// IMP conversion table (for comparing against par/other results later)
const IMP_STEPS = [20,50,90,130,170,220,270,320,370,430,500,600,750,900,1100,1300,1500,1750,2000,2250,2500,3000,3500,4000];
function toImps(diff) {
  const a = Math.abs(diff); let i = 0;
  while (i < IMP_STEPS.length && a >= IMP_STEPS[i]) i++;
  return diff < 0 ? -i : i;
}

if (typeof module !== 'undefined') module.exports = {
  SEATS, SUITS, STRAINS, RANKS, SYM, SEAT_NAME, nextSeat, partnerOf, sideOf, sameSide, suitOf, rankOf, rankLabel,
  boardDealer, boardVul, isVul, sortHand, deal, seededRand, hcp, suitLengths, bidValue, lastBid, lastNonPass,
  auctionTurn, auctionOver, legalCalls, isLegalCall, finalContract, contractText, callText,
  trickWinner, playedCards, remainingHand, currentTrick, completedTricks, playTurn, legalPlays,
  applyPlay, tricksWon, scoreContract, scoreNS, resultText, toImps
};
