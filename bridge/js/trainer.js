/* feature: trainer */
// Helpers shared by the practice screens Defence (js/defence.js), Declarer (js/declarer.js) and Counting (js/counting.js):
// the robots' deal and auction, the solver job, groups of equal cards, the missed-problem id, a few screen helpers.
// Pure, read-only use of engine.js / bidding.js / bots.js / ddplay.js globals. Loaded before those screens (index.html
// loader, sw.js CORE); their workers importScripts it; Node tests get it with require.
const TR_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const TR_RANKS = '23456789TJQKA';
const TR_MARGIN = 0.3; // the right cards beat every wrong card by at least this much on average over the layouts
// Problems where the card only changes an overtrick or an undertrick are kept half the time (about a third of
// problems decide the contract before this thinning, about half after it).
const TR_KEEP_OVER = 0.5;
// Problem workers close after this long with nothing to do.
const TR_IDLE_MS = 60000;
function trAuction(hands, dealer, vul) {
  const a = [];
  while (!auctionOver(a)) {
    const s = auctionTurn(dealer, a), r = botCall(hands[s], s, dealer, a, vul);
    a.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
  }
  return a;
}
// Turn the deal so South declares (k quarter turns clockwise): seats renamed, vulnerability swapped on odd turns.
const trSeat = (s, k) => SEATS[(SEATS.indexOf(s) + k) & 3];
function trTurn(d) {
  const k = (SEATS.indexOf('S') - SEATS.indexOf(d.contract.declarer) + 4) & 3;
  if (!k) return d;
  const hands = {}; for (const s of SEATS) hands[trSeat(s, k)] = d.hands[s];
  const vul = k & 1 ? ({ NS: 'EW', EW: 'NS' })[d.vul] || d.vul : d.vul;
  const auction = d.auction.map(a => ({ ...a, by: trSeat(a.by, k) }));
  return { ...d, hands, vul, dealer: trSeat(d.dealer, k), auction, contract: finalContract(auction) };
}
// One random deal the robots bid to a contract, turned so South declares (null when passed out).
function trTry(rand = Math.random) {
  const board = 1 + Math.floor(rand() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal(rand);
  const auction = trAuction(hands, dealer, vul), contract = finalContract(auction);
  return contract ? trTurn({ dealer, vul, hands, auction, contract }) : null;
}
const trTable = d => ({ hands: d.hands, auction: d.auction, contract: d.contract, vul: d.vul, dealer: d.dealer, play: { tricks: [] } });
const trCopyTricks = tricks => tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ seat: x.seat, card: x.card })) }));
// tricks won so far by the defence and by declarer (completed tricks)
function trWon(tricks, strain) {
  let def = 0, decl = 0;
  for (const t of tricks) if (t.cards.length === 4) { if (sideOf(trickWinner(t, strain)) === 'NS') decl++; else def++; }
  return { def, decl };
}
// The solver job for the seat to play now (as js/ddplay.js ddJob, from the actual hands).
function trJob(t, seat) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr : null;
  const hands = {}; for (const s of SEATS) hands[s] = remainingHand(t.hands, t.play, s);
  return { trump: DD_TRUMP[t.contract.strain], first: SEATS.indexOf(cur ? cur.leader : seat), trick: cur ? cur.cards.map(x => x.card) : [], pbn: ddPBN(hands), hands, mover: seat };
}
// Groups of equal cards in the hand (as js/ddplay.js ddClasses, but a card in the trick in progress still counts:
// over dummy's jack, Q and 10 are not equal). -> [[cards]]
function trClasses(t, seat, legal) {
  const gone = new Set(), mine = new Set(remainingHand(t.hands, t.play, seat));
  t.play.tricks.forEach(tr => { if (tr.cards.length === 4) tr.cards.forEach(x => gone.add(x.card)); });
  const out = [];
  for (const s of SUITS) {
    const cs = legal.filter(x => x[0] === s).sort((a, b) => rankOf(b) - rankOf(a));
    let cur = null;
    for (const x of cs) {
      if (cur) {
        let same = true;
        for (let r = rankOf(x) + 1; r < rankOf(cur[cur.length - 1]); r++) { const y = s + TR_RANKS[r]; if (!gone.has(y) && !mine.has(y)) { same = false; break; } }
        if (same) { cur.push(x); continue; }
      }
      cur = [x]; out.push(cur);
    }
  }
  return out;
}
// The cards a defender would naturally consider: the lowest card of each suit, and the highest when following suit
// or on lead. A position is a problem only if one of them is wrong (else the only wrong card is, say, a winner
// thrown away: no thinking needed).
function trNatural(t, legal) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr.cards : [];
  const out = new Set();
  for (const s of SUITS) {
    const cs = legal.filter(c => c[0] === s).sort((a, b) => rankOf(a) - rankOf(b));
    if (!cs.length) continue;
    out.add(cs[0]);
    if (!cur.length || cur[0].card[0] === s) out.add(cs[cs.length - 1]);
  }
  return [...out];
}
// How the robot's own card at the table did (for the explanation): null when it was right.
const trRobotWrong = p => p.dd[p.robot] < p.dd[p.best[0]];
const trMissId = p => p.seat + p.tricks.reduce((n, t) => n + t.cards.length, 0) + ':' + SEATS.map(s => p.hands[s].join('')).join('.');
const trMissDue = (it, now, n) => now >= it.due || n >= it.at;
const trEl = id => document.getElementById(id);
const trCard = c => (typeof cardText === 'function' ? cardText(c) : SYM[c[0]] + c[1]);
const trSort = cs => cs.slice().sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(b) - rankOf(a));
const trN = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// the calls of an auction explained, in a worker (= callDescriptions, js/render.js)
const trDescs = (a, v) => { try { const ms = auctionMetas(a, v); return a.map((x, i) => ({ text: describeCall(a, i, v, ms), alert: (ms[i] && ms[i].alert) || null })); } catch (er) { return null; } };
// a suit symbol, hearts and diamonds red
const trSuit = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${SYM[s]}</span>`;
if (typeof module !== 'undefined') module.exports = { TR_HCP, TR_RANKS, TR_MARGIN, TR_KEEP_OVER, TR_IDLE_MS, trAuction, trSeat, trTurn, trTry, trTable, trCopyTricks, trWon, trJob, trClasses, trNatural, trRobotWrong, trMissId, trMissDue, trEl, trCard, trSort, trN, trDescs, trSuit };
