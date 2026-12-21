// (d7b) Opponents who do not play the lowest of equal cards. EQRAND=rand: a concealed opponent following suit plays a
// uniformly random card among the cards exactly equal to the one its robot chose (same suit, every rank between them
// already played or in the same hand); EQRAND=false: the highest of those equals with probability EQP (0.5), else the
// robot's card. Seeded per (seed, board, card index), so paired playouts that share a path draw the same numbers.
function eqGroup(hands, play, seat, card) {
  const rem = new Set(remainingHand(hands, play, seat)), played = new Set();
  for (const t of play.tricks) for (const pc of t.cards) played.add(pc.card);
  const su = card[0], R = '23456789TJQKA', r0 = R.indexOf(card[1]), out = [card];
  for (const dir of [1, -1]) for (let r = r0 + dir; r >= 0 && r < 13; r += dir) {
    const c = su + R[r];
    if (rem.has(c)) out.push(c); else if (!played.has(c)) break;
  }
  return out.sort((a, b) => R.indexOf(a[1]) - R.indexOf(b[1]));
}
function eqAdjust(hands, play, ct, seat, card, key) {
  const mode = process.env.EQRAND;
  if (!mode || seat === partnerOf(ct.declarer)) return card; // dummy is seen: its choice among equals tells nothing
  const t = play.tricks[play.tricks.length - 1];
  if (!t || t.cards.length === 0 || t.cards.length === 4 || t.cards[0].card[0] !== card[0]) return card; // following suit only
  const g = eqGroup(hands, play, seat, card);
  if (g.length < 2) return card;
  const u = seededRand(key)();
  if (mode === 'rand') return g[Math.floor(u * g.length)];
  if (mode === 'false') return u < +(process.env.EQP || 0.5) ? g[g.length - 1] : card;
  return card;
}
// (d7c) the seats EQRAND changes (marked human in t.seats): side 'def' tested -> declarer; 'decl' tested -> the defenders,
// or with EQSEAT=lho only the defender on declarer's left. Dummy never.
function eqHuman(ct, s, side) {
  if (!process.env.EQRAND || s === partnerOf(ct.declarer)) return false;
  if (side === 'def') return s === ct.declarer;
  if (side === 'decl') return !sameSide(s, ct.declarer) && (process.env.EQSEAT !== 'lho' || s === nextSeat(ct.declarer));
  return false;
}
function eqSeats(ct, side) { const o = {}; for (const s of ['N', 'E', 'S', 'W']) o[s] = { kind: eqHuman(ct, s, side) ? 'human' : 'robot' }; return o; }
module.exports = { eqGroup, eqAdjust, eqHuman, eqSeats };
