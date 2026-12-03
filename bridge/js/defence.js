/* feature: defence */
// ===== Defence practice: find the defender's card at the critical moment =====
// Single-dummy defensive problems, like the defence chapters of Bridge Master or Kantar's defence quizzes: you defend
// (East or West) after the opening lead and a few tricks, you see your hand and dummy, the auction and the tricks so
// far, and you pick the card. The problems come from random deals: the robots bid them (botCall) and play them
// (botPlay, the heuristic robot, for all four hands); at each defender's card after the opening lead the position is
// solved double dummy (DDS, js/wasm) on the actual deal, and it becomes a problem only when the choice matters (some
// card costs a trick or more) and the right card also comes out best on layouts consistent with the auction and the
// play so far (js/ddplay.js ddDeals, the robots' own sampler, weighting layouts by how well they explain the play): so
// the answer needs no peek at the hidden hands. Grading is on the actual deal; the explanation gives both numbers.
// Problems are found in a worker (this same file, js/min/defence.js, with the robots' scripts and the solver), one
// ahead while you solve the current one. Score in localStorage (bridge-df). Own screen, built on first use;
// read-only use of engine.js / bidding.js / bots.js / ddplay.js. Loaded before app.js; uses app.js / explorer.js
// helpers at run time.
const DF = {
  on: false, gen: 0, p: null, pick: null, phase: 'idle', // 'finding', 'ask', 'done'
  fromTable: false, w: null, noW: false, fails: 0, ahead: null, want: 0, idle: 0, err: '', group: 'all',
  miss: null, rev: null, lastRev: false, missMsg: '', // saved missed problems (loaded on first use), the one on screen, its note
};
const DF_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const DF_RANKS = '23456789TJQKA';
// DD sampling for the check: the robots' defender settings (js/analysis.js RobotDD.DEF), more layouts than a robot uses
const DF_OPTS = { k: 24, minK: 12, pool: 96, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1 };
const DF_MARGIN = 0.3; // the right cards beat every wrong card by at least this much on average over the layouts

// ---- The deal (pure; tests/defencetest.js) ----
function dfAuction(hands, dealer, vul) {
  const a = [];
  while (!auctionOver(a)) {
    const s = auctionTurn(dealer, a), r = botCall(hands[s], s, dealer, a, vul);
    a.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
  }
  return a;
}
// Turn the deal so South declares (k quarter turns clockwise): seats renamed, vulnerability swapped on odd turns.
const dfSeat = (s, k) => SEATS[(SEATS.indexOf(s) + k) & 3];
function dfTurn(d) {
  const k = (SEATS.indexOf('S') - SEATS.indexOf(d.contract.declarer) + 4) & 3;
  if (!k) return d;
  const hands = {}; for (const s of SEATS) hands[dfSeat(s, k)] = d.hands[s];
  const vul = k & 1 ? ({ NS: 'EW', EW: 'NS' })[d.vul] || d.vul : d.vul;
  const auction = d.auction.map(a => ({ ...a, by: dfSeat(a.by, k) }));
  return { ...d, hands, vul, dealer: dfSeat(d.dealer, k), auction, contract: finalContract(auction) };
}
// One random deal the robots bid to a contract, turned so South declares (null when passed out).
function dfTry(rand = Math.random) {
  const board = 1 + Math.floor(rand() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal(rand);
  const auction = dfAuction(hands, dealer, vul), contract = finalContract(auction);
  return contract ? dfTurn({ dealer, vul, hands, auction, contract }) : null;
}
const dfTable = d => ({ hands: d.hands, auction: d.auction, contract: d.contract, vul: d.vul, dealer: d.dealer, play: { tricks: [] } });
const dfCopyTricks = tricks => tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ seat: x.seat, card: x.card })) }));
// tricks won so far by the defence and by declarer (completed tricks)
function dfWon(tricks, strain) {
  let def = 0, decl = 0;
  for (const t of tricks) if (t.cards.length === 4) { if (sideOf(trickWinner(t, strain)) === 'NS') decl++; else def++; }
  return { def, decl };
}
// The solver job for the seat to play now (as js/ddplay.js ddJob, from the actual hands).
function dfJob(t, seat) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr : null;
  const hands = {}; for (const s of SEATS) hands[s] = remainingHand(t.hands, t.play, s);
  return { trump: DD_TRUMP[t.contract.strain], first: SEATS.indexOf(cur ? cur.leader : seat), trick: cur ? cur.cards.map(x => x.card) : [], pbn: ddPBN(hands), hands, mover: seat };
}
// What kind of moment it is, from the position and the right cards (for the heading and the explanation).
function dfKind(t, seat, legal, best) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr.cards : [];
  const strain = t.contract.strain, b = best[0], pos = cur.length; // 0 lead, 1 second hand, 2 third, 3 fourth
  if (!pos) {
    const prev = t.play.tricks.filter(x => x.cards.length === 4);
    const ours = prev.filter(x => sideOf(x.leader) === 'EW').map(x => x.cards[0].card[0]);
    const led = new Set(ours);
    if (strain !== 'N' && best.every(c => c[0] === strain)) return { id: 'trump', title: 'Lead a trump?' };
    if (best.every(c => led.has(c[0]))) return { id: 'cont', title: 'Lead on: which suit?' };
    return { id: 'switch', title: 'Find the switch' };
  }
  const ledSuit = cur[0].card[0];
  if (!legal.some(c => c[0] === ledSuit)) {
    if (strain !== 'N' && legal.some(c => c[0] === strain)) {
      if (best.every(c => c[0] === strain)) return { id: 'ruff', title: 'Ruff or discard?' };
      if (best.every(c => c[0] !== strain)) return { id: 'noruff', title: 'Ruff or discard?' };
    }
    return { id: 'discard', title: 'What do you discard?' };
  }
  const follow = legal.filter(c => c[0] === ledSuit).sort((x, y) => rankOf(x) - rankOf(y));
  const bestF = best.filter(c => c[0] === ledSuit), wrongF = follow.filter(c => !best.includes(c));
  const lowSide = bestF.length === best.length && wrongF.length && bestF.every(c => wrongF.every(w => rankOf(c) < rankOf(w)));
  const highSide = bestF.length === best.length && wrongF.length && bestF.every(c => wrongF.every(w => rankOf(c) > rankOf(w)));
  const ledCard = cur[0].card, ledBy = cur[0].seat, T = DF_RANKS.indexOf('T');
  const wins = c => sameSide(trickWinner({ cards: cur.map(x => ({ seat: x.seat, card: x.card })).concat([{ seat, card: c }]) }, strain), seat);
  if (pos === 1) {
    const hon = rankOf(ledCard) >= T && follow.some(c => rankOf(c) > rankOf(ledCard)) && follow.some(c => rankOf(c) < rankOf(ledCard));
    if (hon && highSide) return { id: 'cover', title: 'Cover the honour?' };
    if (hon && lowSide) return { id: 'nocover', title: 'Cover the honour?' };
    if (lowSide) return { id: 'second-low', title: 'Second hand: low or high?' };
    if (highSide) return { id: 'second-high', title: 'Second hand: low or high?' };
    return { id: 'second', title: 'Second hand: which card?' };
  }
  if (pos === 2) {
    const partnerLed = sideOf(ledBy) === 'EW';
    const winning = trickWinner({ cards: cur.map(x => ({ seat: x.seat, card: x.card })) }, strain);
    // unblock: partner is winning the trick and your right card is an honour below partner's card (it can't be to win)
    const top = cur.find(x => x.seat === winning);
    if (partnerLed && winning === partnerOf(seat) && highSide && bestF.every(c => rankOf(c) >= T && rankOf(c) < rankOf(top.card))) return { id: 'unblock', title: 'Unblock?' };
    if (highSide) return { id: 'third-high', title: 'Third hand: how high?' };
    if (lowSide) return { id: 'third-low', title: 'Third hand: high or not?' };
    return { id: 'third', title: 'Third hand: which card?' };
  }
  if (best.every(wins) && wrongF.some(c => !wins(c))) return { id: 'fourth-win', title: 'Last to play: win it?' };
  if (best.every(c => !wins(c)) && wrongF.some(wins)) return { id: 'fourth-duck', title: 'Last to play: win it?' };
  if (lowSide && (follow.every(wins) || !follow.some(wins))) return { id: 'fourth-keep', title: 'Last to play: which card?' };
  return { id: 'fourth', title: 'Last to play: which card?' };
}
// The kind's lesson, one sentence (null when nothing general fits).
const DF_LESSON = {
  'cover': 'Cover an honour with an honour when the cover can promote a card for your side (yours or partner\'s).',
  'nocover': 'Don\'t cover when the cover can promote nothing for your side: it only gives declarer a trick.',
  'second': 'Second hand: think about which of your cards can be promoted or caught.',
  'third': 'Third hand: play the card that wins or forces declarer\'s honour, but no higher than you need.',
  'fourth-win': 'Take the trick now: it may not come back.',
  'fourth-duck': 'Duck: here winning now costs a trick later.',
  'fourth-keep': 'The trick goes the same way whichever card you play: keep your high cards for later.',
  'fourth': 'Last to play: win as cheaply as you can, or keep the card that matters.',
  'second-low': 'Second hand low: let declarer guess, and keep your high card to capture an honour later.',
  'second-high': 'Here second hand low is wrong: take or split while you can, before declarer gets the trick or a discard.',
  'unblock': 'Unblock: get your high card out of the way so partner\'s winners in the suit can be cashed.',
  'third-high': 'Third hand high: make declarer pay for the trick.',
  'third-low': 'Third hand high is wrong here: a lower card wins or keeps the right honour back.',
  'ruff': 'Ruff: take the trick while you can.',
  'noruff': 'Don\'t ruff here: the trump or the discard is worth more.',
  'discard': 'Discard from the suit you don\'t need to keep: count what declarer and dummy hold.',
  'switch': 'Count declarer\'s tricks: the switch must set up or cash the tricks you need before declarer\'s winners come in.',
  'cont': 'Keep at the suit: it sets up or cashes the tricks the defence needs.',
  'trump': 'A trump lead cuts down dummy\'s ruffs.',
};
// Groups of equal cards in the hand (as js/ddplay.js ddClasses, but a card in the trick in progress still counts:
// over dummy's jack, Q and 10 are not equal). -> [[cards]]
function dfClasses(t, seat, legal) {
  const gone = new Set(), mine = new Set(remainingHand(t.hands, t.play, seat));
  t.play.tricks.forEach(tr => { if (tr.cards.length === 4) tr.cards.forEach(x => gone.add(x.card)); });
  const out = [];
  for (const s of SUITS) {
    const cs = legal.filter(x => x[0] === s).sort((a, b) => rankOf(b) - rankOf(a));
    let cur = null;
    for (const x of cs) {
      if (cur) {
        let same = true;
        for (let r = rankOf(x) + 1; r < rankOf(cur[cur.length - 1]); r++) { const y = s + DF_RANKS[r]; if (!gone.has(y) && !mine.has(y)) { same = false; break; } }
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
function dfNatural(t, legal) {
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
// Sampled check: per card, the average tricks for the defence over layouts consistent with the auction and the play
// (from this defender's view), and how often each card is best. -> { n, avg: {card}, top: {card} } or null.
async function dfSampled(t, seat, legal, solve, rand) {
  const view = ddView(t, seat), opts = { ...DF_OPTS, rand };
  const { deals, weights } = ddDeals(view, opts);
  if (!deals || deals.length < DF_OPTS.minK) return null;
  const avg = {}, top = {}; let wsum = 0;
  for (const c of legal) { avg[c] = 0; top[c] = 0; }
  for (let i = 0; i < deals.length; i++) {
    const r = await solve(ddJob(view, deals[i])), w = weights ? weights[i] : 1;
    const best = Math.max(...legal.map(c => r[c]));
    for (const c of legal) { avg[c] += w * r[c]; if (r[c] === best) top[c]++; }
    wsum += w;
  }
  if (!(wsum > 0)) return null;
  for (const c of legal) avg[c] = avg[c] / wsum;
  return { n: deals.length, avg, top };
}
// The double-dummy line after `card`: every hand plays a best card (for its side, the lowest of equals) to the end of
// the trick and up to `more` cards beyond. -> [{ seat, card }] starting with `card`.
async function dfLine(t, seat, card, solve, more = 8) {
  const c = t.contract, play = { tricks: dfCopyTricks(t.play.tricks) }, tt = { ...t, play }, out = [{ seat, card }];
  applyPlay(play, c, seat, card);
  for (let i = 0; i < 16; i++) {
    const s = playTurn(play, c); if (!s) break;
    const cur = play.tricks[play.tricks.length - 1];
    if (cur.cards.length === 4 || !cur.cards.length) { if (more <= 0) break; } // a trick ended: stop when out of budget
    const legal = legalPlays(t.hands, play, c, s);
    let x;
    if (legal.length === 1) x = legal[0];
    else {
      const r = await solve(dfJob(tt, s)), hi = Math.max(...legal.map(y => r[y]));
      x = legal.filter(y => r[y] === hi).sort((a, b) => rankOf(a) - rankOf(b))[0];
    }
    applyPlay(play, c, s, x); out.push({ seat: s, card: x }); more--;
  }
  return out;
}
// How often each kind of moment is kept (the rest are skipped): 'win cheaply' and plain discards turn up most.
const DF_KEEP = { fourth: 0.3, 'fourth-keep': 0.5, 'fourth-win': 0.4, discard: 0.6 };
// What a defender can count at this point, from the auction and the play (shown before the card, on request):
// the HCP you see (your hand, dummy, cards played) and declarer's range by the robots' system, declarer's suit lengths
// shown in the auction, and who showed out of what. -> { seen, decl: { min, max, len }, played: { S, P }, outs: [] }
function dfCount(t, seat) {
  const pts = cs => cs.reduce((n, x) => n + (DF_HCP[x[1]] || 0), 0), partner = partnerOf(seat);
  const done = t.play.tricks;
  const playedBy = { S: [], [partner]: [] }, outs = [];
  done.forEach((tr, i) => {
    const led = tr.cards[0].card[0];
    for (const { seat: s, card } of tr.cards) {
      if (s !== 'S' && s !== partner) continue;
      playedBy[s].push(card);
      if (card[0] !== led && !outs.some(o => o.seat === s && o.suit === led)) outs.push({ seat: s, suit: led, trick: i + 1 });
    }
  });
  const limOf = x => { try { return typeof ddAuctionLimits === 'function' ? ddAuctionLimits(t.auction, x, t.vul) : null; } catch (e) { return null; } };
  const lim = limOf('S'), plim = limOf(partner);
  return {
    you: pts(t.hands[seat]), dummy: pts(t.hands.N),
    decl: lim ? { min: lim.hcpMin, max: lim.hcpMax, len: lim.lenMin } : null,
    part: plim ? { min: plim.hcpMin, max: plim.hcpMax, len: plim.lenMin } : null,
    played: { S: playedBy.S.filter(x => DF_HCP[x[1]]), P: playedBy[partner].filter(x => DF_HCP[x[1]]) },
    outs,
  };
}
// The menu's groups of moments
const DF_GROUPS = [['all', 'All moments'], ['follow', 'Following suit'], ['lead', 'Leads and switches'], ['void', 'Ruffs and discards']];
function dfGroupOf(id, group) {
  if (!group || group === 'all') return true;
  const g = ['switch', 'cont', 'trump'].includes(id) ? 'lead' : ['ruff', 'noruff', 'discard'].includes(id) ? 'void' : 'follow';
  return g === group;
}
// Problems where the card only changes an overtrick or an undertrick are kept half the time (about a third of
// problems decide the contract before this thinning, about half after it).
const DF_KEEP_OVER = 0.5;
// Plays the deal with the robots and returns the first defender's decision from trick `from` on (after the opening
// lead) where a card costs a trick on the actual deal and the right cards beat every wrong card on the sampled
// layouts by DF_MARGIN. null when the deal has none. stats (optional) counts the tries for the tests.
async function dfFind(d, solve, rand = Math.random, from = 0, stats = null, group = 'all') {
  const t = dfTable(d), c = d.contract;
  for (let guard = 0; guard < 52; guard++) {
    const seat = playTurn(t.play, c);
    if (!seat) return null;
    const nTricks = t.play.tricks.length, cur = t.play.tricks[nTricks - 1];
    const first = !nTricks || (nTricks === 1 && !cur.cards.length);
    const done = t.play.tricks.filter(x => x.cards.length === 4).length;
    if (done >= 9) return null; // the last four tricks: little left to think about
    const robot = botPlay(t, seat);
    if ((seat === 'E' || seat === 'W') && !first && done >= from) {
      const legal = legalPlays(t.hands, t.play, c, seat);
      const view = legal.length > 1 && ddView(t, seat);
      if (view && dfClasses(t, seat, legal).length > 1) {
        if (stats) stats.solved = (stats.solved || 0) + 1;
        const dd = await solve(dfJob(t, seat));
        const hi = Math.max(...legal.map(x => dd[x])), lo = Math.min(...legal.map(x => dd[x]));
        if (hi - lo >= 1 && dfNatural(t, legal).some(x => dd[x] < hi)) {
          if (stats) stats.matter = (stats.matter || 0) + 1;
          const best = legal.filter(x => dd[x] === hi), wrong = legal.filter(x => dd[x] < hi);
          const kind = dfKind(t, seat, legal, best);
          const sm = dfGroupOf(kind.id, group) ? await dfSampled(t, seat, legal, solve, rand) : null;
          if (sm) {
            const goodAvg = Math.min(...best.map(x => sm.avg[x])), wrongAvg = Math.max(...wrong.map(x => sm.avg[x]));
            const won = dfWon(t.play.tricks, c.strain), need = 8 - c.level;
            const crosses = won.def + hi >= need && wrong.some(x => won.def + dd[x] < need); // the right card beats it, a wrong one lets it make
            if (goodAvg >= wrongAvg + DF_MARGIN && (stats && stats.keepAll || (rand() < (DF_KEEP[kind.id] ?? 1) && (crosses || rand() < DF_KEEP_OVER)))) {
              // the line after each group of equal cards (the lowest of each), to show after whichever card you pick
              const lines = [];
              for (const cl of dfClasses(t, seat, legal)) {
                const x = cl.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
                lines.push({ cards: cl, line: await dfLine(t, seat, x, solve) });
              }
              return {
                dealer: d.dealer, vul: d.vul, hands: d.hands, auction: d.auction, contract: c,
                tricks: dfCopyTricks(t.play.tricks), seat, legal, dd, best, robot, won,
                kind, samp: sm, lines, count: dfCount(t, seat),
              };
            }
            if (stats) stats.guess = (stats.guess || 0) + 1;
          }
        }
      }
    }
    applyPlay(t.play, c, seat, robot);
  }
  return null;
}
// A whole problem from random deals (up to `tries` deals), or null.
async function dfMake(solve, rand = Math.random, tries = 1, stats = null, group = 'all') {
  for (let i = 0; i < tries; i++) {
    const d = dfTry(rand); if (!d) continue;
    if (stats) stats.deals = (stats.deals || 0) + 1;
    const p = await dfFind(d, solve, rand, Math.floor(rand() * 5), stats, group);
    if (p) return p;
  }
  return null;
}
// How the robot's own card at the table did (for the explanation): null when it was right.
const dfRobotWrong = p => p.dd[p.robot] < p.dd[p.best[0]];

// ---- Missed problems come back (pure; tests/missedtest.js) ----
// A problem you get wrong is kept whole (deal, auction, tricks, position, the solved answers, sample and lines), so it
// is shown again with no solving. It comes back after 1, 3 and 7 days or after 5, 15 and 40 other problems, whichever
// is first (a Leitner box, as Your mistakes in js/drills.js): right moves it up a box and right three times in a row
// it is learned (dropped); wrong sends it back to box 0. Due problems are mixed in with new ones (never two reviews in
// a row); "Review missed (n)" in the menu goes through them all, due or not. Kept in localStorage (bridge-df-missed),
// at most DF_MISS.MAX problems (the oldest dropped), checked entry by entry on load (a bad entry is dropped).
const DF_MISS = { KEY: 'bridge-df-missed', MAX: 30, DAYS: [1, 3, 7], AFTER: [5, 15, 40], LEARNED: 3, DAY: 864e5 };
const dfMissId = p => p.seat + p.tricks.reduce((n, t) => n + t.cards.length, 0) + ':' + SEATS.map(s => p.hands[s].join('')).join('.');
// a saved problem made safe: every field the screen reads is checked; -> a clean copy or null
function dfProbClean(p, mover = ['E', 'W']) {
  const obj = o => !!o && typeof o === 'object' && !Array.isArray(o), arr = Array.isArray;
  const card = c => typeof c === 'string' && /^[SHDC][2-9TJQKA]$/.test(c), seat = s => SEATS.includes(s);
  const num = v => typeof v === 'number' && Number.isFinite(v), int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const cards = (a, max = 13) => arr(a) && a.length <= max && a.every(card);
  if (!obj(p) || !seat(p.dealer) || !['None', 'NS', 'EW', 'Both'].includes(p.vul) || !obj(p.hands)) return null;
  const all = new Set();
  for (const s of SEATS) { if (!cards(p.hands[s]) || p.hands[s].length !== 13) return null; p.hands[s].forEach(c => all.add(c)); }
  if (all.size !== 52) return null;
  const owner = c => SEATS.find(s => p.hands[s].includes(c));
  const c = p.contract;
  if (!obj(c) || !int(c.level, 1, 7) || typeof c.strain !== 'string' || c.strain.length !== 1 || !'SHDCN'.includes(c.strain) || c.declarer !== 'S' || ![0, 1, 2].includes(c.doubled || 0)) return null;
  if (!arr(p.auction) || p.auction.length < 4 || p.auction.length > 60 || !p.auction.every(a => obj(a) && seat(a.by) && typeof a.call === 'string' && /^(P|X|XX|[1-7][SHDCN])$/.test(a.call) && (a.alert === undefined || typeof a.alert === 'string' && a.alert.length < 300))) return null;
  if (!arr(p.tricks) || p.tricks.length > 13 || !p.tricks.every((t, i) => obj(t) && seat(t.leader) && arr(t.cards) && t.cards.length >= 1 && t.cards.length <= 4
    && (t.cards.length === 4 || i === p.tricks.length - 1) && t.cards.every(x => obj(x) && seat(x.seat) && card(x.card) && owner(x.card) === x.seat))) return null;
  if (!mover.includes(p.seat) || !cards(p.legal) || !p.legal.length || !p.legal.every(x => owner(x) === p.seat)) return null;
  if (!obj(p.dd) || !p.legal.every(x => int(p.dd[x], 0, 13))) return null;
  const hi = Math.max(...p.legal.map(x => p.dd[x]));
  if (!cards(p.best) || !p.best.length || !p.best.every(x => p.legal.includes(x) && p.dd[x] === hi) || !p.legal.some(x => p.dd[x] < hi)) return null;
  if (!p.legal.includes(p.robot) || !obj(p.won) || !int(p.won.def, 0, 13) || !int(p.won.decl, 0, 13)) return null;
  if (!obj(p.kind) || typeof p.kind.id !== 'string' || !Object.prototype.hasOwnProperty.call(DF_LESSON, p.kind.id) || typeof p.kind.title !== 'string' || !/^[A-Za-z ?:,'-]{1,60}$/.test(p.kind.title)) return null;
  const sm = p.samp;
  if (!obj(sm) || !int(sm.n, 1, 1000) || !obj(sm.avg) || !obj(sm.top) || !p.legal.every(x => num(sm.avg[x]) && num(sm.top[x]))) return null;
  if (!arr(p.lines) || p.lines.length > 52 || !p.lines.every(l => obj(l) && cards(l.cards) && l.cards.every(x => p.legal.includes(x)) && arr(l.line) && l.line.length >= 1 && l.line.length <= 20 && l.line.every(x => obj(x) && seat(x.seat) && card(x.card)))) return null;
  // rebuilt from the checked fields only (nothing unknown kept, nothing shared with the saved object)
  const pick = (o, ks) => Object.fromEntries(ks.map(x => [x, o[x]]));
  const hands = {}; for (const s of SEATS) hands[s] = p.hands[s].slice();
  const out = {
    dealer: p.dealer, vul: p.vul, hands,
    auction: p.auction.map(a => (a.alert === undefined ? { by: a.by, call: a.call } : { by: a.by, call: a.call, alert: a.alert })),
    contract: { level: c.level, strain: c.strain, doubled: c.doubled || 0, declarer: c.declarer },
    tricks: p.tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ seat: x.seat, card: x.card })) })),
    seat: p.seat, legal: p.legal.slice(), dd: pick(p.dd, p.legal), best: p.best.slice(), robot: p.robot,
    won: { def: p.won.def, decl: p.won.decl }, kind: { id: p.kind.id, title: p.kind.title },
    samp: { n: sm.n, avg: pick(sm.avg, p.legal), top: pick(sm.top, p.legal) },
    lines: p.lines.map(l => ({ cards: l.cards.slice(), line: l.line.map(x => ({ seat: x.seat, card: x.card })) })), count: null,
  };
  const limC = x => x && { min: x.min, max: x.max, len: pick(x.len, SUITS) }, outsC = os => os.map(o => ({ seat: o.seat, suit: o.suit, trick: o.trick }));
  // the count (shown on request): kept only if its every field is sound (else the problem shows without it)
  const k = p.count, lim = x => x === null || (obj(x) && num(x.min) && num(x.max) && obj(x.len) && SUITS.every(s => num(x.len[s])));
  if (obj(k) && num(k.you) && num(k.dummy) && lim(k.decl) && lim(k.part) && obj(k.played) && cards(k.played.S) && cards(k.played.P)
    && arr(k.outs) && k.outs.every(o => obj(o) && seat(o.seat) && SUITS.includes(o.suit) && int(o.trick, 1, 13))) out.count = { you: k.you, dummy: k.dummy, decl: limC(k.decl), part: limC(k.part), played: { S: k.played.S.slice(), P: k.played.P.slice() }, outs: outsC(k.outs) };
  return out;
}
// the saved list made safe: -> [{ id, p, box, due, at }], newest first, no repeats, at most DF_MISS.MAX
function dfMissClean(v) {
  const out = [], seen = new Set();
  if (!v || typeof v !== 'object' || !Array.isArray(v.items)) return out;
  for (const it of v.items) {
    if (out.length >= DF_MISS.MAX) break;
    if (!it || typeof it !== 'object' || !Number.isInteger(it.box) || it.box < 0 || it.box >= DF_MISS.LEARNED || !Number.isFinite(it.due) || !Number.isFinite(it.at)) continue;
    const p = dfProbClean(it.p); if (!p) continue;
    const id = dfMissId(p); if (seen.has(id)) continue;
    seen.add(id); out.push({ id, p, box: it.box, due: it.due, at: it.at });
  }
  return out;
}
const dfMissWhen = (box, now, n) => ({ due: now + DF_MISS.DAYS[box] * DF_MISS.DAY, at: n + DF_MISS.AFTER[box] });
// a problem just missed (n: problems answered so far): kept at box 0, first in the list (again at box 0 if it was there)
function dfMissAdd(list, p, now, n) {
  const id = dfMissId(p);
  return [{ id, p, box: 0, ...dfMissWhen(0, now, n) }].concat(list.filter(x => x.id !== id)).slice(0, DF_MISS.MAX);
}
// a saved problem answered again: right -> next box (learned and dropped at LEARNED), wrong -> box 0. Right before it is
// due (a practice repeat from Review missed) leaves it as it was, so a problem can't be learned in a few seconds.
// -> { list, it, early }
function dfMissGrade(list, id, right, now, n, due = true) {
  const old = list.find(x => x.id === id); if (!old) return { list, it: null };
  if (right && !due) return { list, it: old, early: true };
  const box = right ? old.box + 1 : 0;
  if (box >= DF_MISS.LEARNED) return { list: list.filter(x => x.id !== id), it: { ...old, box } };
  const it = { ...old, box, ...dfMissWhen(box, now, n) };
  return { list: list.map(x => (x.id === id ? it : x)), it };
}
const dfMissDue = (it, now, n) => now >= it.due || n >= it.at;
// the next saved problem to show: the earliest due in the group (any = every saved one, due or not), not `skip` unless
// it is the only one. -> item or null
function dfMissPick(list, now, n, group, skip, any) {
  const c = list.filter(x => (any || (dfMissDue(x, now, n) && dfGroupOf(x.p.kind.id, group))));
  const d = c.filter(x => x.id !== skip), pool = d.length || !any ? d : c;
  return pool.slice().sort((a, b) => a.due - b.due || a.at - b.at)[0] || null;
}
// what the result says about the problem's next showing
// (early: a practice repeat, right before it was due; saved false: storage failed, kept for this visit only)
function dfMissText(it, fresh, early = false, saved = true) {
  if (!it) return '';
  if (early) return 'Practice before it is due: not counted in your score, and it comes back as planned.';
  if (!saved) return fresh ? 'Not saved (this browser\'s storage is full or blocked): it comes back during this visit only.' : 'Not saved (this browser\'s storage is full or blocked): the change lasts for this visit only.';
  if (it.box >= DF_MISS.LEARNED) return 'Right three times in a row: learned, it won\'t come back.';
  const d = DF_MISS.DAYS[it.box], when = `${d === 1 ? 'tomorrow' : `in ${d} days`} or after ${DF_MISS.AFTER[it.box]} other problems`;
  return fresh ? `Saved in Review missed: it comes back ${when}.` : `It comes back ${when}.`;
}

// ---- Screen ----
const dfEl = id => document.getElementById(id);
const dfCard = c => (typeof cardText === 'function' ? cardText(c) : SYM[c[0]] + c[1]);
const dfSort = cs => cs.slice().sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(b) - rankOf(a));
const dfStats = () => {
  const v = (typeof Local !== 'undefined' && Local.get('bridge-df')) || {}, st = {};
  for (const k of ['n', 'good', 'streak', 'best']) st[k] = Number.isFinite(+v[k]) ? +v[k] : 0;
  return st;
};
function dfBuild() {
  if (dfEl('defence')) return;
  const s = document.createElement('section');
  s.id = 'defence'; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt">Defence practice</span><span class="code" id="dfScore"></span>
    <select id="dfGroup" aria-label="Which moments">${DF_GROUPS.map(o => `<option value="${o[0]}"${o[0] === DF.group ? ' selected' : ''}>${o[1]}</option>`).join('')}<option value="missed">Review missed</option></select>
    <button class="btn small" id="dfLeave">Leave</button></div>
    <div class="bp-wrap"><div class="bp-main"><div id="dfInfo"></div><div id="dfTable"></div><div id="dfResult" aria-live="polite"></div></div>
    <div class="bp-side" id="dfAuction"></div></div>`;
  dfEl('tableView').after(s);
  s.addEventListener('click', dfClick);
  dfEl('dfGroup').addEventListener('change', e => {
    DF.group = e.target.value; // ('missed' is not kept: the next visit starts with new problems)
    if (DF.group !== 'missed') try { localStorage.setItem('bridge-df-group', DF.group); } catch (er) { }
    // the spare and any search in progress were for the old choice: start again (the problem on screen stays if answered)
    DF.ahead = null; DF.want = 0; DF.gen++; dfDrop();
    if (DF.phase !== 'done') dfNext(); else dfAsk();
  });
}
if (typeof document !== 'undefined') try { const g = localStorage.getItem('bridge-df-group'); if (DF_GROUPS.some(o => o[0] === g)) DF.group = g; } catch (e) { }
// the kept group (bridge-df-group), or all moments
function dfGroupReset() { DF.group = 'all'; try { const g = localStorage.getItem('bridge-df-group'); if (DF_GROUPS.some(o => o[0] === g)) DF.group = g; } catch (e) { } }
function startDefence() {
  dfBuild();
  DF.fromTable = bxOpenScreen('defence');
  DF.on = true; DF.miss = null; // (read again: another tab may have changed it)
  dfGroupReset(); // each visit starts with new problems in the kept group (not in Review missed)
  if (dfEl('dfGroup')) dfEl('dfGroup').value = DF.group;
  dfNext();
}
function dfStop() { DF.on = false; DF.gen++; DF.ahead = null; DF.want = 0; dfDrop(); }
function dfHide() { // another screen takes over
  const el = typeof document !== 'undefined' && dfEl('defence');
  dfStop();
  if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); if (typeof hideExplain === 'function') hideExplain(); }
}
function dfLeave() { dfStop(); bxCloseScreen('defence', DF.fromTable, 'defenceBtn'); }
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); dfHide(); }; // eslint-disable-line no-func-assign
}

// Problems are found in a worker (this file, js/min/defence.js, with the robots' scripts and the solver): a problem
// takes ~0.1-2 s of bidding, play and solving. The worker finds the next one while you think about this one.
const DF_IDLE_MS = 60000;
function dfWorker() {
  if (DF.w || DF.noW) return DF.w;
  try {
    const w = new Worker('js/min/defence.js');
    if (typeof ddGiveWasm === 'function') ddGiveWasm(w); // the page's compiled solver, if it has one
    w.onmessage = e => { if (DF.w === w) dfGot(e.data); };
    w.onerror = e => { // a failed worker is made again once; a second failure ends it (Try again starts over)
      if (e && e.preventDefault) e.preventDefault();
      if (DF.w !== w) return; // an old worker, already replaced or closed (fast Escape, menu changes)
      dfDrop(); DF.want = 0;
      if (++DF.fails >= 2) { DF.noW = true; DF.err = 'The problem finder stopped twice: the solver could not start in this browser.'; if (DF.phase === 'finding') dfRender(); }
      else if (DF.phase === 'finding') dfAsk();
    };
    DF.w = w;
  } catch (e) { DF.noW = true; DF.err = 'Defence practice needs Web Workers, which this browser doesn\'t allow.'; }
  return DF.w;
}
function dfDrop() { clearTimeout(DF.idle); const w = DF.w; DF.w = null; if (w) { w.onmessage = null; w.onerror = e => e.preventDefault(); /* a load error after the drop (importScripts cut off by terminate) is not an uncaught page error (round 25) */ try { w.terminate(); } catch (e) { } } }
function dfAsk() { // ask the worker for one problem (unless one is on the way; none while reviewing missed problems)
  if (DF.want || DF.group === 'missed') return;
  const w = dfWorker();
  if (!w) { if (!DF.err) DF.err = 'Defence practice needs Web Workers and the solver, which this browser doesn\'t allow.'; if (DF.phase === 'finding') dfRender(); return; }
  DF.want = DF.gen; clearTimeout(DF.idle);
  w.postMessage({ df: 1, gen: DF.gen, group: DF.group });
}
function dfGot(m) {
  if (!m || m.gen !== DF.gen) return;
  if (m.p && typeof ltDescsIn === 'function') ltDescsIn(m.p.auction, m.p.vul, m.descs); // the worker explained the calls (perf14)
  DF.want = 0; DF.fails = 0; // the worker works
  if (!m.p) {
    if (m.error) DF.err = 'The problem finder failed: ' + m.error;
    if (DF.phase === 'finding') { if (DF.err) dfRender(); else dfAsk(); }
    else { clearTimeout(DF.idle); DF.idle = setTimeout(dfDrop, DF_IDLE_MS); } // no spare this time: close when idle
    return;
  }
  if (DF.phase === 'finding') { dfShow(m.p, null, true); dfAsk(); } // and the next one, ready for later
  else { DF.ahead = m.p; clearTimeout(DF.idle); DF.idle = setTimeout(dfDrop, DF_IDLE_MS); }
}
function dfShow(p, rev = null, soon = false) {
  Object.assign(DF, { p, pick: null, phase: 'ask', rev, lastRev: !!rev, missMsg: '' });
  dfRender();
  if (!soon) { dfFocus(); return; }
  // shown from the worker's message: focusing at once would force the new layout inside that task (~25-35 ms at 4x
  // CPU the first time), so focus once it is painted, unless the player has moved on (perf14)
  const gen = DF.gen, go = () => {
    const a = document.activeElement, r = dfEl('defence');
    if (gen === DF.gen && DF.p === p && DF.phase === 'ask' && r && (!a || a === document.body || r.contains(a) || !a.getClientRects().length)) dfFocus();
  };
  if (typeof requestAnimationFrame === 'function' && !document.hidden) requestAnimationFrame(() => setTimeout(go, 0)); else go();
}
// the saved missed problems (read once per visit) and saving them
function dfMiss() { if (!DF.miss) DF.miss = dfMissClean(typeof Local !== 'undefined' && Local.get(DF_MISS.KEY)); return DF.miss; }
function dfMissSave(list) { // -> saved (false: storage full or blocked; the list still works for this visit)
  DF.miss = list;
  try { localStorage.setItem(DF_MISS.KEY, JSON.stringify({ v: 1, items: list })); return true; } catch (e) { return false; }
}
function dfNext() {
  if (!DF.noW) DF.err = '';
  const now = Date.now(), n = dfStats().n, prev = DF.rev;
  if (DF.group === 'missed') { // reviewing: every saved problem in turn, no worker
    const it = dfMissPick(dfMiss(), now, n, 'all', prev, true);
    if (it) dfShow(it.p, it.id);
    else { Object.assign(DF, { phase: 'empty', p: null, pick: null, rev: null }); dfRender(); dfFocus(); }
    return;
  }
  // a missed problem that is due comes back between new ones (never two in a row)
  const due = !DF.lastRev && dfMissPick(dfMiss(), now, n, DF.group, prev, false);
  if (due) { dfShow(due.p, due.id); if (!DF.ahead) dfAsk(); return; }
  if (DF.ahead) { const p = DF.ahead; DF.ahead = null; dfShow(p); dfAsk(); return; }
  Object.assign(DF, { phase: 'finding', p: null, pick: null, rev: null, lastRev: false });
  dfRender();
  dfAsk();
}
if (typeof document === 'undefined' && typeof importScripts === 'function') { // the problem-finding worker
  importScripts('engine.js', 'bidding.js', 'leads.js', 'bots.js', 'ddplay.js', '../wasm/compiled.js');
  let mod = null, solve = null;
  const descs = (a, v) => { try { const ms = auctionMetas(a, v); return a.map((x, i) => ({ text: describeCall(a, i, v, ms), alert: (ms[i] && ms[i].alert) || null })); } catch (er) { return null; } }; // = callDescriptions (js/render.js)
  self.onmessage = async e => {
    const m = e.data;
    if (m && m.wasm) { mod = mod || m.wasm; return; }
    if (!m || !m.df) return;
    try {
      if (!solve) {
        if (!mod) mod = await WebAssembly.compile(await (await fetch('../wasm/compiled.wasm')).arrayBuffer());
        solve = ddSolver(create_dds_module, mod);
      }
      const t0 = Date.now();
      let p = null;
      while (!p && Date.now() - t0 < 20000) p = await dfMake(solve, Math.random, 1, null, m.group || 'all');
      self.postMessage({ gen: m.gen, p, descs: p ? descs(p.auction, p.vul) : null }); // the calls explained here, not on the page (perf14)
    } catch (err) { self.postMessage({ gen: m.gen, p: null, error: String(err && err.message || err) }); }
  };
}

function dfRenderScore() {
  const st = dfStats(), el = dfEl('dfScore'); if (!el) return;
  const m = dfMiss().length, o = dfEl('dfGroup') && dfEl('dfGroup').querySelector('option[value="missed"]');
  el.textContent = [st.n ? `Right ${st.good} of ${st.n} (${Math.round(100 * st.good / st.n)}%) · streak ${st.streak}` : '', m ? `to review ${m}` : ''].filter(Boolean).join(' · ');
  if (o) o.textContent = `Review missed (${m})`;
  if (dfEl('dfGroup') && dfEl('dfGroup').value !== DF.group) dfEl('dfGroup').value = DF.group;
}
const DF_TARGET = c => 13 - (6 + c.level) + 1; // tricks the defence needs to beat the contract
function dfRender() {
  if (!dfEl('defence')) return;
  dfRenderScore();
  const info = dfEl('dfInfo'), tab = dfEl('dfTable'), box = dfEl('dfResult'), auc = dfEl('dfAuction');
  if (DF.phase === 'empty') {
    info.innerHTML = '<p class="note" role="status">No missed problems to review. A problem you get wrong is saved here and comes back after a day or a few other problems.</p><div class="row"><button class="btn" data-dfnew="1">New problems</button></div>';
    tab.innerHTML = box.innerHTML = ''; auc.style.minHeight = ''; setHTML(auc, '');
    return;
  }
  if (DF.phase === 'finding' || !DF.p) {
    info.innerHTML = DF.err ? `<p>${esc(DF.err)}</p><div class="row"><button class="btn" data-dfretry="1">Try again</button></div>` : '<p class="note">Finding a problem: the robots bid and play random deals until a defender\'s card matters…</p>';
    tab.innerHTML = box.innerHTML = ''; const aucH = auc.firstChild || auc.style.minHeight ? auc.offsetHeight : 0; /* perf28: an empty auction box with no height held is 0 px high (phone and desktop): no forced layout on a screen's first open */ auc.style.minHeight = aucH ? auc.getBoundingClientRect().height + 'px' : ''; /* exact: offsetHeight rounds, a 1 px jump (round 25) */ setHTML(auc, aucH || !matchMedia('(max-width: 640px)').matches ? '' : `<div class="df-auc" style="visibility:hidden" aria-hidden="true">${auctionGridHTML({ seats: {}, auction: [], phase: 'done' }, [], 'N', 'None', 'S')}</div>`); /* round 25: nothing shown before (first problem, or after "Review missed" had none): an empty auction holds its place on phones */ // keep the old auction's space while waiting: phones show it above the table, which would jump up and back down (ux6)
    return;
  }
  const p = DF.p, c = p.contract, you = p.seat, partner = partnerOf(you), done = DF.phase === 'done';
  const need = DF_TARGET(c), left = Math.max(0, need - p.won.def);
  const trickNo = p.tricks.filter(x => x.cards.length === 4).length + 1;
  info.innerHTML = `<p class="df-head">${DF.rev ? '<span class="note">Review: a problem you missed before.</span><br>' : ''}${contractHTML(c)}, ${vulText(p.vul)}. You are ${SEAT_NAME[you]}, defending.<br>
    Trick ${trickNo}. The defence has ${p.won.def} trick${p.won.def === 1 ? '' : 's'}, declarer ${p.won.decl}; you need ${need} to beat it${p.won.def ? ` (${left} more)` : ''}.<br>
    ${done ? '' : '<b>Find the best card.</b>'}</p>`;
  info.innerHTML += done ? '' : dfCountHTML(p);
  const rem = s => { const used = new Set(); p.tricks.forEach(t => t.cards.forEach(x => used.add(x.card))); return p.hands[s].filter(x => !used.has(x)); };
  const lab = s => `<div class="lbl">${SEAT_NAME[s]} · ${s === you ? 'You' : s === 'N' ? 'Dummy' : s === 'S' ? 'Declarer' : 'Partner'}</div>`;
  const hand = s => {
    const cards = rem(s), seen = done || s === you || s === 'N';
    if (!seen) return `<div class="df-hid">${lab(s)}<div class="note">${cards.length} cards</div></div>`;
    return `<div class="${s === you && !done ? 'df-mover' : ''}">${lab(s)}${rowsHTML(cards, s === you && !done ? p.legal : [], s)}</div>`;
  };
  const cur = p.tricks.length && p.tricks[p.tricks.length - 1].cards.length < 4 ? p.tricks[p.tricks.length - 1].cards : [];
  const shown = cur.concat(DF.pick ? [{ seat: you, card: DF.pick }] : []);
  const centre = shown.length ? `<div class="tr cmp">${shown.map(x => `<div class="at-${x.seat}" title="${SEAT_NAME[x.seat]}">${cardHTML(x.card, x.card === DF.pick ? 'df-you' : '', 'tabindex="-1"')}</div>`).join('')}</div>`
    : `<div class="tr"><span class="lbl">You lead</span></div>`;
  tab.innerHTML = `<div class="replay df-table"><div class="diagram"><div></div>${hand('N')}<div></div>${hand('W')}${centre}${hand('E')}<div></div>${hand('S')}<div></div></div></div>`;
  const view = { seats: Object.fromEntries(SEATS.map(s => [s, { kind: 'robot' }])), auction: p.auction, phase: 'done' };
  auc.style.minHeight = '';
  setHTML(auc, `<div class="df-auc">${auctionGridHTML(view, p.auction.slice(), p.dealer, p.vul, you)}</div>${dfTricksHTML(p)}`); // the same before and after the answer: not rebuilt (perf14)
  box.innerHTML = done ? dfResultHTML() : '';
}
// Declarer's HCP range from both sides' bidding (the robots' system), each narrowed by the other: { dlo, dhi } (dlo > dhi:
// the bidding doesn't add up)
function dfRange(k) {
  const rest = 40 - k.you - k.dummy, D = k.decl || { min: 0, max: 37 }, P = k.part || { min: 0, max: 37 };
  return { dlo: Math.max(D.min, rest - P.max, 0), dhi: Math.min(D.max, rest - P.min, rest) };
}
// "Count the hand": what you can know now, folded away until asked for
function dfCountHTML(p) {
  const k = p.count; if (!k) return '';
  const rest = 40 - k.you - k.dummy, sy = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${SYM[s]}</span>`;
  const li = [];
  li.push(`You hold ${k.you} HCP and dummy ${k.dummy}, so declarer and partner have ${rest} between them.`);
  // declarer's and partner's ranges by the robots' system, each narrowed by the other (they add up to `rest`)
  const D = k.decl || { min: 0, max: 37 }, P = k.part || { min: 0, max: 37 }, { dlo, dhi } = dfRange(k);
  const rng = (lo, hi) => (lo === hi ? `${lo}` : `${lo}–${hi}`);
  if (dlo <= dhi && (dlo > 0 || dhi < rest)) li.push(`From the bidding (the robots' system, so roughly): declarer about ${rng(dlo, dhi)} HCP, partner about ${rng(rest - dhi, rest - dlo)}.`);
  else if (dlo > dhi) li.push(`The bidding doesn't add up (someone's hand is off the robots' system): declarer showed about ${rng(D.min, Math.min(D.max, rest))} HCP, partner about ${rng(P.min, Math.min(P.max, rest))}.`);
  for (const [who, x] of [['Declarer', k.decl], ['Partner', k.part]]) {
    const lens = x ? SUITS.filter(s => x.len[s] >= 4).map(s => `${x.len[s]}+ ${sy(s)}`) : [];
    if (lens.length) li.push(`${who}'s suits in the auction: ${lens.join(', ')}.`);
  }
  const pl = (cs, who) => cs.length ? `${who} has played ${cs.map(dfCard).join(' ')} (${cs.reduce((n, x) => n + DF_HCP[x[1]], 0)} HCP).` : '';
  const a = pl(k.played.S, 'Declarer'), b = pl(k.played.P, 'Partner');
  if (a || b) li.push([a, b].filter(Boolean).join(' '));
  for (const o of k.outs) li.push(`${o.seat === 'S' ? 'Declarer' : 'Partner'} showed out of ${sy(o.suit)} at trick ${o.trick}.`);
  return `<details class="df-count"><summary>Count the hand</summary><ul>${li.map(x => `<li>${x}</li>`).join('')}</ul></details>`;
}
// the tricks before this one, leader's card first, the winner bold (open by default: you need them to count)
function dfTricksHTML(p) {
  const full = p.tricks.filter(t => t.cards.length === 4);
  if (!full.length) return '';
  const rows = full.map((tr, n) => {
    const w = trickWinner(tr, p.contract.strain);
    return `<li><span class="note">${n + 1}.</span> ${tr.cards.map(pc => `<span class="${pc.seat === w ? 'df-win' : ''}" title="${SEAT_NAME[pc.seat]}">${pc.seat}&nbsp;${dfCard(pc.card)}</span>`).join(' ')}</li>`;
  }).join('');
  // open on wide screens; on phones (auction and tricks above the hands) closed, so the problem shows without scrolling
  const open = typeof window === 'undefined' || !window.matchMedia || !window.matchMedia('(max-width: 640px)').matches;
  return `<details class="df-tricks"${open ? ' open' : ''}><summary>Tricks so far (${full.length})</summary><ol>${rows}</ol></details>`;
}
// a line of play, a trick per row (the trick in progress first)
function dfLineHTML(line) {
  const rows = []; let row = [];
  const start = DF.p.tricks.length && DF.p.tricks[DF.p.tricks.length - 1].cards.length < 4 ? DF.p.tricks[DF.p.tricks.length - 1].cards.length : 0;
  let k = start;
  for (const x of line) { row.push(`${x.seat}&nbsp;${dfCard(x.card)}`); if (++k % 4 === 0) { rows.push(row.join(' ')); row = []; } }
  if (row.length) rows.push(row.join(' '));
  return rows.map(r => `<li>${r}</li>`).join('');
}
const dfN = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function dfResultHTML() {
  const p = DF.p, c = p.contract, dd = p.dd, base = p.won.def, need = DF_TARGET(c), pick = DF.pick;
  const hi = dd[p.best[0]], mine = dd[pick], right = mine === hi;
  const res = n => (base + n >= need ? `beats ${contractHTML(c, true)} by ${base + n - need + 1}` : `lets ${contractHTML(c, true)} make${13 - base - n > 6 + c.level ? ' with ' + dfN(13 - base - n - 6 - c.level, 'overtrick') : ''}`);
  const bestTxt = p.best.length === 1 ? dfCard(p.best[0]) : p.best.length <= 4 ? dfSort(p.best).map(dfCard).join(' ') + ' (any of them)' : 'the right cards';
  const head = right
    ? `<p class="df-ok"><b>Right.</b> ${dfCard(pick)} gives the defence ${base + hi} tricks: it ${res(hi)}.</p>`
    : `<p class="df-bad"><b>${dfCard(pick)} costs ${dfN(hi - mine, 'trick')}.</b> It gives the defence ${base + mine} tricks (${res(mine)}); ${bestTxt} ${p.best.length === 1 ? 'gives' : 'give'} ${base + hi} (${res(hi)}).</p>`;
  // tricks per card on this deal, best first, equal cards together
  const by = new Map();
  for (const x of p.legal) { const t = base + dd[x]; if (!by.has(t)) by.set(t, []); by.get(t).push(x); }
  const rows = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([t, cs]) => `<tr><td class="num">${t}</td><td>${dfSort(cs).map(x => `<span class="${x === pick ? 'df-youc' : ''}">${dfCard(x)}</span>`).join(' ')}</td></tr>`).join('');
  // the check on layouts consistent with the auction and the play: the average of the right cards and the best wrong one
  const sm = p.samp, wrong = p.legal.filter(x => dd[x] < hi);
  const goodAvg = Math.min(...p.best.map(x => sm.avg[x])), bw = wrong.slice().sort((a, b) => sm.avg[b] - sm.avg[a])[0];
  const one = p.best.length === 1;
  const samp = `Not a guess: on ${sm.n} layouts of the hidden hands that fit the auction and the play so far (weighted by how well they explain the robots' cards), ${one ? dfCard(p.best[0]) : 'the right cards'} average${one ? 's' : ''} ${one ? '' : 'at least '}${(base + goodAvg).toFixed(1)} tricks${one ? `, and is the best card on ${sm.top[p.best[0]]} of the ${sm.n} layouts (counted unweighted)` : ''}; the best wrong card, ${dfCard(bw)}, averages ${(base + sm.avg[bw]).toFixed(1)}.`;
  const lesson = DF_LESSON[p.kind.id];
  const robot = p.robot === pick ? '' : dfRobotWrong(p) ? ` The robot defender played ${dfCard(p.robot)} here, which costs ${dfN(hi - dd[p.robot], 'trick')}.` : ` The robot defender played ${dfCard(p.robot)}.`;
  // the line after your card (or a card equal to it), and after a right card or the most natural wrong one
  const lineOf = x => p.lines.find(l => l.cards.includes(x));
  const nat = dfNatural({ play: { tricks: p.tricks } }, p.legal).filter(x => dd[x] < hi).sort((a, b) => dd[b] - dd[a] || rankOf(a) - rankOf(b));
  const other = right ? (dd[p.robot] < hi ? p.robot : nat[0] || wrong[0]) : p.best.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
  // a group's line starts with its lowest card: for an equal card, swap the two (equal cards are interchangeable)
  const lineFor = x => { const L = lineOf(x); if (!L) return null; const y = L.line[0].card; return L.line.map(e => e.card === y ? { ...e, card: x } : e.card === x ? { ...e, card: y } : e); };
  const L1 = lineFor(pick), L2 = lineFor(other);
  const lineBox = (L, lab) => L ? `<div><div class="lbl">${lab}</div><ol class="df-line">${dfLineHTML(L)}</ol></div>` : '';
  return `<div class="bp-res">${head}${DF.missMsg ? `<p class="note">${DF.missMsg}</p>` : ''}
    <p><b>${p.kind.title}</b>${lesson ? ' ' + lesson : ''}${robot}</p>
    <table class="bp-cmp df-cards"><tr><th class="num">Tricks</th><th>Your card</th></tr>${rows}</table>
    <p class="note">Tricks for the defence in the whole deal, double dummy (every hand known), after each card. ${samp}</p>
    <p class="note">Each line: best play by everyone (double dummy) from your card on.</p>
    <div class="df-lines">${lineBox(L1, `After your ${dfCard(pick)}:`)}${lineBox(L2, `After ${dfCard(other)} (${right ? 'wrong' : 'right'}):`)}</div>
    <details class="lt-deal"><summary>The deal</summary>${dfDiagramHTML()}</details>
    <div class="row"><button class="btn primary" data-dfnext="1">Next problem</button></div></div>`;
}
function dfDiagramHTML() {
  const H = DF.p.hands, pts = cs => cs.reduce((n, x) => n + (DF_HCP[x[1]] || 0), 0);
  const h = s => `<div><div class="lbl">${SEAT_NAME[s]} · ${pts(H[s])} HCP</div>${rowsHTML(H[s])}</div>`;
  return `<div class="diagram df-deal"><div></div>${h('N')}<div></div>${h('W')}<div class="lbl">${contractHTML(DF.p.contract)}</div>${h('E')}<div></div>${h('S')}<div></div></div>`;
}
function dfFocus() {
  const r = dfEl('defence'); if (!r || !DF.on) return;
  const b = r.querySelector(DF.phase === 'done' ? '[data-dfnext]' : DF.phase === 'empty' ? '[data-dfnew]' : '#dfTable .rk.play');
  if (!b) return;
  b.focus({ preventScroll: true });
  if (DF.phase === 'done' && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
}
function dfChoose(card) {
  if (DF.phase !== 'ask' || !DF.p.legal.includes(card)) return;
  DF.pick = card; DF.phase = 'done';
  const right = DF.p.dd[card] === DF.p.dd[DF.p.best[0]], st = dfStats(), now = Date.now();
  // a saved problem shown before it is due (Review missed) is practice: not in the score, and it can't move up a box
  const old = DF.rev && dfMiss().find(x => x.id === DF.rev), due = !old || dfMissDue(old, now, st.n);
  if (due) {
    st.n++; if (right) { st.good++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
    if (typeof Local !== 'undefined') Local.set('bridge-df', st);
    if (typeof progLog === 'function') progLog('def', right); // feature: progress
  }
  // missed problems: a wrong new one is saved; a saved one moves up a box (when due) or back to box 0
  if (DF.rev) {
    const g = dfMissGrade(dfMiss(), DF.rev, right, now, st.n, due), ok = g.early || dfMissSave(g.list);
    DF.missMsg = (due || g.early ? '' : 'Practice before it is due (not counted in your score). ') + dfMissText(g.it, false, g.early, ok);
  } else if (!right) { const l = dfMissAdd(dfMiss(), DF.p, now, st.n); DF.missMsg = dfMissText(l[0], true, false, dfMissSave(l)); }
  dfRender(); dfFocus();
}
function dfClick(e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'dfLeave') dfLeave();
  else if (d.play) dfChoose(d.play);
  else if (d.dfnext) dfNext();
  else if (d.dfnew) { dfGroupReset(); dfNext(); if (dfEl('dfGroup')) dfEl('dfGroup').focus({ preventScroll: true }); } // (the first card takes focus when the problem comes)
  else if (d.dfretry) { Object.assign(DF, { err: '', fails: 0, noW: false, want: 0 }); DF.gen++; dfDrop(); dfNext(); }
  else if (d.alert) { if (dfEl('explainPop')) hideExplain(); else showExplain(b, d.alert); }
  else return;
  e.stopPropagation();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-defence]')) startDefence(); });
  // while the screen is open the table's keys must not reach a table left open under it; Escape leaves, N next
  window.addEventListener('keydown', e => {
    const el = dfEl('defence');
    if (!el || el.classList.contains('hidden') || (dfEl('modalRoot') && dfEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (dfEl('explainPop')) hideExplain(); else dfLeave(); return; }
    if (e.repeat) { e.preventDefault(); return; }
    if (/input|select|textarea/i.test(e.target.tagName || '')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#defence .agrid [data-alert]')) { e.preventDefault(); if (dfEl('explainPop')) hideExplain(); else showExplain(e.target, e.target.dataset.alert); return; }
    if (DF.phase === 'done' && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); dfNext(); }
  }, true);
}

if (typeof module !== 'undefined') module.exports = { dfProbClean, dfMissClean, dfMissAdd, dfMissGrade, dfMissPick, dfMissDue, dfMissId, dfMissText, DF_MISS, dfRange, dfGroupOf, DF_GROUPS, dfCount, dfClasses, dfLine, dfNatural, dfAuction, dfTurn, dfTry, dfWon, dfJob, dfKind, dfSampled, dfFind, dfMake, dfRobotWrong, DF_OPTS, DF_MARGIN, DF_LESSON };
