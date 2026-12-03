/* feature: declarer */
// ===== Declarer play practice: find declarer's card at the critical moment =====
// The declarer counterpart of Defence practice (js/defence.js), like Bridge Master's declarer problems: you are
// declarer (South) after the opening lead or a few tricks later, you see your hand and dummy, the auction and the
// tricks so far, and you pick the card, from your hand or from dummy (draw trumps or not, finesse or drop, hold up,
// duck, ruff a loser, unblock...). The problems come from random deals: the robots bid them (botCall) and play them
// (botPlay for all four hands); at each of declarer's cards (either hand) the position is solved double dummy (DDS,
// js/wasm) on the actual deal, and it becomes a problem only when a natural card (the lowest of a suit, or the highest
// when following or leading) costs a trick or more, and the right card also comes out best on layouts of the
// defenders' hands consistent with the auction and the play so far (js/ddplay.js ddDeals with declarer's view and the
// robots' declarer settings, layouts weighted by how well they explain the defenders' cards): so the answer needs no
// peek at the hidden hands. Grading is on the actual deal; the explanation gives both numbers and the DD lines.
// Problems are found in a worker (this same file, js/min/declarer.js, with the robots' scripts and the solver), one
// ahead while you solve the current one. Score in localStorage (bridge-dc). Own screen, built on first use;
// read-only use of engine.js / bidding.js / bots.js / ddplay.js. Helpers copied from js/defence.js (not shared, so
// either file can change alone). Loaded before app.js; uses app.js / explorer.js helpers at run time.
const DC = {
  on: false, gen: 0, p: null, pick: null, phase: 'idle', // 'finding', 'ask', 'done'
  fromTable: false, w: null, noW: false, fails: 0, ahead: null, want: 0, idle: 0, err: '', group: 'all',
  miss: null, rev: null, lastRev: false, missMsg: '', // saved missed problems (loaded on first use), the one on screen, its note
};
const DC_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const DC_RANKS = '23456789TJQKA';
// DD sampling for the check: the robots' declarer settings (js/analysis.js RobotDD.DECL), 24 layouts from 96
const DC_OPTS = { k: 24, minK: 12, pool: 96, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1 };
const DC_MARGIN = 0.3; // the right cards beat every wrong card by at least this much on average over the layouts

// ---- The deal (pure; tests/declarertest.js) ----
function dcAuction(hands, dealer, vul) {
  const a = [];
  while (!auctionOver(a)) {
    const s = auctionTurn(dealer, a), r = botCall(hands[s], s, dealer, a, vul);
    a.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
  }
  return a;
}
// Turn the deal so South declares (k quarter turns clockwise): seats renamed, vulnerability swapped on odd turns.
const dcSeat = (s, k) => SEATS[(SEATS.indexOf(s) + k) & 3];
function dcTurn(d) {
  const k = (SEATS.indexOf('S') - SEATS.indexOf(d.contract.declarer) + 4) & 3;
  if (!k) return d;
  const hands = {}; for (const s of SEATS) hands[dcSeat(s, k)] = d.hands[s];
  const vul = k & 1 ? ({ NS: 'EW', EW: 'NS' })[d.vul] || d.vul : d.vul;
  const auction = d.auction.map(a => ({ ...a, by: dcSeat(a.by, k) }));
  return { ...d, hands, vul, dealer: dcSeat(d.dealer, k), auction, contract: finalContract(auction) };
}
function dcTry(rand = Math.random) {
  const board = 1 + Math.floor(rand() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal(rand);
  const auction = dcAuction(hands, dealer, vul), contract = finalContract(auction);
  return contract ? dcTurn({ dealer, vul, hands, auction, contract }) : null;
}
const dcTable = d => ({ hands: d.hands, auction: d.auction, contract: d.contract, vul: d.vul, dealer: d.dealer, play: { tricks: [] } });
const dcCopyTricks = tricks => tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ seat: x.seat, card: x.card })) }));
function dcWon(tricks, strain) {
  let def = 0, decl = 0;
  for (const t of tricks) if (t.cards.length === 4) { if (sideOf(trickWinner(t, strain)) === 'NS') decl++; else def++; }
  return { def, decl };
}
function dcJob(t, seat) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr : null;
  const hands = {}; for (const s of SEATS) hands[s] = remainingHand(t.hands, t.play, s);
  return { trump: DD_TRUMP[t.contract.strain], first: SEATS.indexOf(cur ? cur.leader : seat), trick: cur ? cur.cards.map(x => x.card) : [], pbn: ddPBN(hands), hands, mover: seat };
}
// Trumps the defenders still hold, as declarer counts them (13 less declarer's and dummy's and the trumps played).
function dcTrumpsOut(t) {
  const st = t.contract.strain; if (st === 'N') return 0;
  let n = 13 - remainingHand(t.hands, t.play, 'S').filter(c => c[0] === st).length - remainingHand(t.hands, t.play, 'N').filter(c => c[0] === st).length;
  for (const tr of t.play.tricks) for (const x of tr.cards) if (x.card[0] === st) n--;
  return n;
}
// What kind of moment it is, from the position and the right cards (for the heading and the explanation).
function dcKind(t, seat, legal, best) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr.cards : [];
  const strain = t.contract.strain, pos = cur.length; // 0 lead, 1 second hand, 2 third, 3 fourth
  const T = DC_RANKS.indexOf('T'), other = partnerOf(seat);
  const first = !t.play.tricks.some(x => x.cards.length === 4);
  if (!pos) {
    const out = dcTrumpsOut(t);
    if (strain !== 'N' && out > 0 && legal.some(c => c[0] === strain) && legal.some(c => c[0] !== strain)) {
      if (best.every(c => c[0] === strain)) return { id: 'draw', title: 'Draw trumps?' };
      if (best.every(c => c[0] !== strain)) return { id: 'nodraw', title: 'Draw trumps?' };
    }
    // which card of a suit: the right cards are all in one suit, or the wrong ones are (the right cards of that suit
    // all above, or all below, its wrong cards; right cards in other suits are fine too)
    const wrong = legal.filter(c => !best.includes(c));
    const s0 = best.every(c => c[0] === best[0][0]) ? best[0][0] : wrong.length && wrong.every(c => c[0] === wrong[0][0]) ? wrong[0][0] : null;
    const bestS = s0 ? best.filter(c => c[0] === s0) : [];
    if (bestS.length) {
      const mine = legal.filter(c => c[0] === s0).sort((a, b) => rankOf(a) - rankOf(b)), wrongS = mine.filter(c => !best.includes(c));
      if (wrongS.length && bestS.every(c => wrongS.every(w => rankOf(c) > rankOf(w)))) {
        const otherLen = remainingHand(t.hands, t.play, other).filter(c => c[0] === s0).length;
        if (mine.length <= otherLen && bestS.every(c => rankOf(c) >= T)) return { id: 'unblock-lead', title: 'Which card do you lead?' };
        return { id: 'lead-high', title: 'Which card do you lead?' };
      }
      if (wrongS.length && bestS.every(c => wrongS.every(w => rankOf(c) < rankOf(w)))) return { id: 'lead-low', title: 'Which card do you lead?' };
    }
    return { id: 'suit', title: 'Which suit next?' };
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
  const tc = cur.map(x => ({ seat: x.seat, card: x.card }));
  const wins = c => sameSide(trickWinner({ cards: tc.concat([{ seat, card: c }]) }, strain), seat); // wins the trick so far
  const winning = trickWinner({ cards: tc }, strain), top = cur.find(x => x.seat === winning);
  // a card of the led suit the defender still to play may hold (not in your two hands, not played): above rank r?
  const known = new Set(remainingHand(t.hands, t.play, seat).concat(remainingHand(t.hands, t.play, other)));
  t.play.tricks.forEach(x => x.cards.forEach(y => known.add(y.card)));
  const unseenAbove = r => { for (let q = r + 1; q < 13; q++) if (!known.has(ledSuit + DC_RANKS[q])) return true; return false; };
  if (pos === 3) {
    if (best.every(wins) && wrongF.some(c => !wins(c))) return { id: 'win', title: first ? 'Win the first trick or hold up?' : 'Win it or duck?' };
    if (best.every(c => !wins(c)) && wrongF.some(wins)) return { id: 'holdup', title: first ? 'Win the first trick or hold up?' : 'Win it or duck?' };
    if (winning === other && highSide && bestF.every(c => rankOf(c) >= T && rankOf(c) < rankOf(top.card))) return { id: 'unblock', title: 'Unblock?' };
    if (lowSide && (follow.every(wins) || !follow.some(wins))) return { id: 'keep', title: 'Last to play: which card?' };
    return { id: 'fourth', title: 'Last to play: which card?' };
  }
  if (pos === 2) { // you led from the other hand, second hand has played
    if (winning === other && highSide && bestF.every(c => rankOf(c) >= T && rankOf(c) < rankOf(top.card))) return { id: 'unblock', title: 'Unblock?' };
    // a finesse: the right card is not your highest but beats second hand's card; play for the drop / rise: the highest
    // (only when the trick is not already yours for sure: the defender still to play may beat the card that wins now)
    const open = winning !== other || unseenAbove(rankOf(top.card));
    if (open && bestF.length === best.length && best.every(wins) && unseenAbove(Math.max(...best.map(rankOf))) && wrongF.some(c => rankOf(c) > rankOf(best[0]) && wins(c))) return { id: 'finesse', title: 'Finesse or play high?' };
    if (open && highSide && best.every(wins) && wrongF.some(c => wins(c) && unseenAbove(rankOf(c)))) return { id: 'rise', title: 'Finesse or play high?' };
    if (best.every(c => !wins(c)) && wrongF.some(wins)) return { id: 'duck', title: 'Win it or duck?' };
    if (best.every(wins) && wrongF.some(c => !wins(c))) return { id: 'cover', title: 'Win it or duck?' };
    return { id: 'third', title: 'Which card from this hand?' };
  }
  // second hand: a defender led
  if (lowSide) return { id: 'second-low', title: first ? 'Which card at trick one?' : 'Second hand: low or high?' };
  if (highSide) return { id: 'second-high', title: first ? 'Which card at trick one?' : 'Second hand: low or high?' };
  return { id: 'second', title: first ? 'Which card at trick one?' : 'Second hand: which card?' };
}
// The kind's lesson, one sentence.
const DC_LESSON = {
  'draw': 'Draw trumps now: the defenders\' trumps could ruff your winners, and nothing needs your trumps first.',
  'nodraw': 'Not yet: first ruff a loser in the short trump hand, set up or cash the tricks you need, or keep a trump for control.',
  'unblock-lead': 'Play the high card from the short hand first, so the suit runs and the last winners are not stranded.',
  'lead-high': 'Lead high here: a low card loses the trick or the entry you need.',
  'lead-low': 'Lead low (towards your honours, or to keep your high card as an entry), not the high card.',
  'suit': 'Count your winners and losers, then play the suit that makes the tricks you need while you still have the entries and the control.',
  'ruff': 'Ruff: a loser goes on a trump that would not make a trick otherwise.',
  'noruff': 'Don\'t ruff here: discard a loser instead, or keep your trumps for control.',
  'discard': 'Discard a loser you can\'t otherwise avoid, and keep the cards (and the length) you still need.',
  'win': 'Win now: ducking gives the defence a trick or time it shouldn\'t have.',
  'holdup': 'Hold up (duck): let the defence have this trick so the danger hand runs out of the suit, or so you keep your entries.',
  'unblock': 'Unblock: play the high card under the other hand\'s winner so the suit can be run.',
  'keep': 'The trick is decided whichever card you play: keep the card that matters later.',
  'fourth': 'Last to play: win as cheaply as possible, or keep the card you need for later.',
  'finesse': 'Finesse: play the lower card, playing the missing honour to be with second hand (the defender who has just played), as the odds and what the defence has shown say it more likely is.',
  'rise': 'Play high, don\'t finesse: by the odds and the bidding and play so far the finesse is wrong here (play for the drop, or take the sure trick).',
  'duck': 'Duck: lose this trick now to keep communications or set up the suit while you still have control.',
  'cover': 'Win it now: ducking loses a trick you can take, or gives the defence time.',
  'third': 'Choose the card that takes the trick (or not) with the entries you need later in mind.',
  'second-low': 'Play low from this hand: keep your high card for later, or let the defender\'s card run round to your other hand.',
  'second-high': 'Play high now: take the trick (or cover) while you can; ducking costs a trick.',
  'second': 'Think about which of your cards can be caught or promoted, and where you want to win the trick.',
};
// Groups of equal cards in the hand to play (as defence.js dfClasses: completed tricks gone, own hand only).
function dcClasses(t, seat, legal) {
  const gone = new Set(), mine = new Set(remainingHand(t.hands, t.play, seat));
  t.play.tricks.forEach(tr => { if (tr.cards.length === 4) tr.cards.forEach(x => gone.add(x.card)); });
  const out = [];
  for (const s of SUITS) {
    const cs = legal.filter(x => x[0] === s).sort((a, b) => rankOf(b) - rankOf(a));
    let cur = null;
    for (const x of cs) {
      if (cur) {
        let same = true;
        for (let r = rankOf(x) + 1; r < rankOf(cur[cur.length - 1]); r++) { const y = s + DC_RANKS[r]; if (!gone.has(y) && !mine.has(y)) { same = false; break; } }
        if (same) { cur.push(x); continue; }
      }
      cur = [x]; out.push(cur);
    }
  }
  return out;
}
// The cards declarer would naturally consider: the lowest of each suit, the highest when following suit or on lead.
function dcNatural(t, legal) {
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
// Sampled check from declarer's view (both hands seen): per card the weighted average tricks for declarer over layouts
// of the defenders' hands consistent with the auction and the play, and how often each card is best.
async function dcSampled(t, seat, legal, solve, rand) {
  const view = ddView(t, seat), opts = { ...DC_OPTS, rand };
  const { deals, weights } = ddDeals(view, opts);
  if (!deals || deals.length < DC_OPTS.minK) return null;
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
// The double-dummy line after `card`: every hand plays a best card (the lowest of equals) to the end of the trick and
// up to `more` cards beyond. -> [{ seat, card }] starting with `card`.
async function dcLine(t, seat, card, solve, more = 8) {
  const c = t.contract, play = { tricks: dcCopyTricks(t.play.tricks) }, tt = { ...t, play }, out = [{ seat, card }];
  applyPlay(play, c, seat, card);
  for (let i = 0; i < 16; i++) {
    const s = playTurn(play, c); if (!s) break;
    const cur = play.tricks[play.tricks.length - 1];
    if (cur.cards.length === 4 || !cur.cards.length) { if (more <= 0) break; }
    const legal = legalPlays(t.hands, play, c, s);
    let x;
    if (legal.length === 1) x = legal[0];
    else {
      const r = await solve(dcJob(tt, s)), hi = Math.max(...legal.map(y => r[y]));
      x = legal.filter(y => r[y] === hi).sort((a, b) => rankOf(a) - rankOf(b))[0];
    }
    applyPlay(play, c, s, x); out.push({ seat: s, card: x }); more--;
  }
  return out;
}
// Declarer's count (shown before the card, on request): HCP you see, the defenders' ranges from the auction (each
// narrowed by the other), their suits, honours and show-outs, trumps out, and sure tricks (top winners) per suit.
function dcCount(t) {
  const pts = cs => cs.reduce((n, x) => n + (DC_HCP[x[1]] || 0), 0), done = t.play.tricks;
  const playedBy = { W: [], E: [] }, outs = [], gone = new Set();
  done.forEach((tr, i) => {
    const led = tr.cards[0].card[0];
    for (const { seat: s, card } of tr.cards) {
      gone.add(card); // (cards in the trick in progress are gone too: they can't win a later trick)
      if (s !== 'W' && s !== 'E') continue;
      playedBy[s].push(card);
      if (card[0] !== led && !outs.some(o => o.seat === s && o.suit === led)) outs.push({ seat: s, suit: led, trick: i + 1 });
    }
  });
  const limOf = x => { try { return typeof ddAuctionLimits === 'function' ? ddAuctionLimits(t.auction, x, t.vul) : null; } catch (e) { return null; } };
  const lw = limOf('W'), le = limOf('E');
  const S = remainingHand(t.hands, t.play, 'S'), N = remainingHand(t.hands, t.play, 'N');
  // top winners per suit: the cards from the top down that you hold (or are gone), capped by the longer hand
  const sure = {};
  for (const su of SUITS) {
    const ours = new Set(S.concat(N).filter(c => c[0] === su)), lenMax = Math.max(S.filter(c => c[0] === su).length, N.filter(c => c[0] === su).length);
    let n = 0;
    for (let r = 12; r >= 0; r--) { const y = su + DC_RANKS[r]; if (ours.has(y)) n++; else if (!gone.has(y)) break; }
    sure[su] = Math.min(n, lenMax);
  }
  return {
    you: pts(t.hands.S), dummy: pts(t.hands.N),
    W: lw ? { min: lw.hcpMin, max: lw.hcpMax, len: lw.lenMin } : null,
    E: le ? { min: le.hcpMin, max: le.hcpMax, len: le.lenMin } : null,
    played: { W: playedBy.W.filter(x => DC_HCP[x[1]]), E: playedBy.E.filter(x => DC_HCP[x[1]]) },
    outs, trumpsOut: dcTrumpsOut(t), sure,
  };
}
// West's HCP range from both defenders' bidding, each narrowed by the other: { lo, hi } (lo > hi: doesn't add up)
function dcRange(k) {
  const rest = 40 - k.you - k.dummy, A = k.W || { min: 0, max: 37 }, B = k.E || { min: 0, max: 37 };
  return { lo: Math.max(A.min, rest - B.max, 0), hi: Math.min(A.max, rest - B.min, rest) };
}
const DC_GROUPS = [['all', 'All moments'], ['lead', 'Leads: trumps, which suit'], ['follow', 'Finesses, ducks, hold-ups'], ['void', 'Ruffs and discards']];
function dcGroupOf(id, group) {
  if (!group || group === 'all') return true;
  const g = ['draw', 'nodraw', 'unblock-lead', 'lead-high', 'lead-low', 'suit'].includes(id) ? 'lead' : ['ruff', 'noruff', 'discard'].includes(id) ? 'void' : 'follow';
  return g === group;
}
// How often each kind of moment is kept (the rest are skipped): the commonest, least instructive ones are thinned.
const DC_KEEP = { fourth: 0.3, keep: 0.4, win: 0.4, cover: 0.5, 'second': 0.5, 'third': 0.5, discard: 0.6 }; // (seed r, 77 problems unthinned: win 16, suit 19, ruff 8, discard 6)
// Problems where the card changes only an over- or undertrick are kept half the time.
const DC_KEEP_OVER = 0.5;
// Plays the deal with the robots and returns the first decision of declarer's (either hand) from trick `from` on where
// a natural card costs a trick on the actual deal and the right cards beat every wrong card on the sampled layouts.
async function dcFind(d, solve, rand = Math.random, from = 0, stats = null, group = 'all') {
  const t = dcTable(d), c = d.contract;
  for (let guard = 0; guard < 52; guard++) {
    const seat = playTurn(t.play, c);
    if (!seat) return null;
    const done = t.play.tricks.filter(x => x.cards.length === 4).length;
    if (done >= 9) return null; // the last four tricks: little left to plan
    const lead = !t.play.tricks.length;
    const robot = botPlay(t, seat);
    if ((seat === 'S' || seat === 'N') && !lead && done >= from) {
      const legal = legalPlays(t.hands, t.play, c, seat);
      if (legal.length > 1 && dcClasses(t, seat, legal).length > 1) {
        if (stats) stats.solved = (stats.solved || 0) + 1;
        const dd = await solve(dcJob(t, seat));
        const hi = Math.max(...legal.map(x => dd[x])), lo = Math.min(...legal.map(x => dd[x]));
        if (hi - lo >= 1 && dcNatural(t, legal).some(x => dd[x] < hi)) {
          if (stats) stats.matter = (stats.matter || 0) + 1;
          const best = legal.filter(x => dd[x] === hi), wrong = legal.filter(x => dd[x] < hi);
          const kind = dcKind(t, seat, legal, best);
          const won = dcWon(t.play.tricks, c.strain), need = 6 + c.level;
          const crosses = won.decl + hi >= need && wrong.some(x => won.decl + dd[x] < need); // right makes, a wrong card fails
          const keep = stats && stats.keepAll || (rand() < (DC_KEEP[kind.id] ?? 1) && (crosses || rand() < DC_KEEP_OVER));
          const sm = keep && dcGroupOf(kind.id, group) ? await dcSampled(t, seat, legal, solve, rand) : null;
          if (sm) {
            const goodAvg = Math.min(...best.map(x => sm.avg[x])), wrongAvg = Math.max(...wrong.map(x => sm.avg[x]));
            if (goodAvg >= wrongAvg + DC_MARGIN) {
              const lines = [];
              for (const cl of dcClasses(t, seat, legal)) {
                const x = cl.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
                lines.push({ cards: cl, line: await dcLine(t, seat, x, solve) });
              }
              return {
                dealer: d.dealer, vul: d.vul, hands: d.hands, auction: d.auction, contract: c,
                tricks: dcCopyTricks(t.play.tricks), seat, legal, dd, best, robot, won,
                kind, samp: sm, lines, count: dcCount(t), crosses,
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
async function dcMake(solve, rand = Math.random, tries = 1, stats = null, group = 'all') {
  for (let i = 0; i < tries; i++) {
    const d = dcTry(rand); if (!d) continue;
    if (stats) stats.deals = (stats.deals || 0) + 1;
    const p = await dcFind(d, solve, rand, Math.floor(rand() * 4), stats, group);
    if (p) return p;
  }
  return null;
}
const dcRobotWrong = p => p.dd[p.robot] < p.dd[p.best[0]];

// ---- Missed problems come back (pure; tests/missedtest.js; copied from js/defence.js) ----
// A problem you get wrong is kept whole (deal, auction, tricks, position, the solved answers, sample and lines), so it
// is shown again with no solving. It comes back after 1, 3 and 7 days or after 5, 15 and 40 other problems, whichever
// is first (a Leitner box, as Your mistakes in js/drills.js; as in js/defence.js): right moves it up a box and right three times in a row
// it is learned (dropped); wrong sends it back to box 0. Due problems are mixed in with new ones (never two reviews in
// a row); "Review missed (n)" in the menu goes through them all, due or not. Kept in localStorage (bridge-dc-missed),
// at most DC_MISS.MAX problems (the oldest dropped), checked entry by entry on load (a bad entry is dropped).
const DC_MISS = { KEY: 'bridge-dc-missed', MAX: 30, DAYS: [1, 3, 7], AFTER: [5, 15, 40], LEARNED: 3, DAY: 864e5 };
const dcMissId = p => p.seat + p.tricks.reduce((n, t) => n + t.cards.length, 0) + ':' + SEATS.map(s => p.hands[s].join('')).join('.');
// a saved problem made safe: every field the screen reads is checked; -> a clean copy or null
function dcProbClean(p, mover = ['S', 'N']) {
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
  if (!obj(p.kind) || typeof p.kind.id !== 'string' || !Object.prototype.hasOwnProperty.call(DC_LESSON, p.kind.id) || typeof p.kind.title !== 'string' || !/^[A-Za-z ?:,'-]{1,60}$/.test(p.kind.title)) return null;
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
  if (obj(k) && num(k.you) && num(k.dummy) && lim(k.W) && lim(k.E) && obj(k.played) && cards(k.played.W) && cards(k.played.E)
    && arr(k.outs) && k.outs.every(o => obj(o) && seat(o.seat) && SUITS.includes(o.suit) && int(o.trick, 1, 13))
    && num(k.trumpsOut) && obj(k.sure) && SUITS.every(s => num(k.sure[s]))) out.count = { you: k.you, dummy: k.dummy, W: limC(k.W), E: limC(k.E), played: { W: k.played.W.slice(), E: k.played.E.slice() }, outs: outsC(k.outs), trumpsOut: k.trumpsOut, sure: pick(k.sure, SUITS) };
  out.crosses = !!p.crosses;
  return out;
}
// the saved list made safe: -> [{ id, p, box, due, at }], newest first, no repeats, at most DC_MISS.MAX
function dcMissClean(v) {
  const out = [], seen = new Set();
  if (!v || typeof v !== 'object' || !Array.isArray(v.items)) return out;
  for (const it of v.items) {
    if (out.length >= DC_MISS.MAX) break;
    if (!it || typeof it !== 'object' || !Number.isInteger(it.box) || it.box < 0 || it.box >= DC_MISS.LEARNED || !Number.isFinite(it.due) || !Number.isFinite(it.at)) continue;
    const p = dcProbClean(it.p); if (!p) continue;
    const id = dcMissId(p); if (seen.has(id)) continue;
    seen.add(id); out.push({ id, p, box: it.box, due: it.due, at: it.at });
  }
  return out;
}
const dcMissWhen = (box, now, n) => ({ due: now + DC_MISS.DAYS[box] * DC_MISS.DAY, at: n + DC_MISS.AFTER[box] });
// a problem just missed (n: problems answered so far): kept at box 0, first in the list (again at box 0 if it was there)
function dcMissAdd(list, p, now, n) {
  const id = dcMissId(p);
  return [{ id, p, box: 0, ...dcMissWhen(0, now, n) }].concat(list.filter(x => x.id !== id)).slice(0, DC_MISS.MAX);
}
// a saved problem answered again: right -> next box (learned and dropped at LEARNED), wrong -> box 0. Right before it is
// due (a practice repeat from Review missed) leaves it as it was, so a problem can't be learned in a few seconds.
// -> { list, it, early }
function dcMissGrade(list, id, right, now, n, due = true) {
  const old = list.find(x => x.id === id); if (!old) return { list, it: null };
  if (right && !due) return { list, it: old, early: true };
  const box = right ? old.box + 1 : 0;
  if (box >= DC_MISS.LEARNED) return { list: list.filter(x => x.id !== id), it: { ...old, box } };
  const it = { ...old, box, ...dcMissWhen(box, now, n) };
  return { list: list.map(x => (x.id === id ? it : x)), it };
}
const dcMissDue = (it, now, n) => now >= it.due || n >= it.at;
// the next saved problem to show: the earliest due in the group (any = every saved one, due or not), not `skip` unless
// it is the only one. -> item or null
function dcMissPick(list, now, n, group, skip, any) {
  const c = list.filter(x => (any || (dcMissDue(x, now, n) && dcGroupOf(x.p.kind.id, group))));
  const d = c.filter(x => x.id !== skip), pool = d.length || !any ? d : c;
  return pool.slice().sort((a, b) => a.due - b.due || a.at - b.at)[0] || null;
}
// what the result says about the problem's next showing
// (early: a practice repeat, right before it was due; saved false: storage failed, kept for this visit only)
function dcMissText(it, fresh, early = false, saved = true) {
  if (!it) return '';
  if (early) return 'Practice before it is due: not counted in your score, and it comes back as planned.';
  if (!saved) return fresh ? 'Not saved (this browser\'s storage is full or blocked): it comes back during this visit only.' : 'Not saved (this browser\'s storage is full or blocked): the change lasts for this visit only.';
  if (it.box >= DC_MISS.LEARNED) return 'Right three times in a row: learned, it won\'t come back.';
  const d = DC_MISS.DAYS[it.box], when = `${d === 1 ? 'tomorrow' : `in ${d} days`} or after ${DC_MISS.AFTER[it.box]} other problems`;
  return fresh ? `Saved in Review missed: it comes back ${when}.` : `It comes back ${when}.`;
}

// ---- Screen ----
const dcEl = id => document.getElementById(id);
const dcCard = c => (typeof cardText === 'function' ? cardText(c) : SYM[c[0]] + c[1]);
const dcSort = cs => cs.slice().sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(b) - rankOf(a));
const dcStats = () => {
  const v = (typeof Local !== 'undefined' && Local.get('bridge-dc')) || {}, st = {};
  for (const k of ['n', 'good', 'streak', 'best']) st[k] = Number.isFinite(+v[k]) ? +v[k] : 0;
  return st;
};
function dcBuild() {
  if (dcEl('declarer')) return;
  const s = document.createElement('section');
  s.id = 'declarer'; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt">Declarer play practice</span><span class="code" id="dcScore"></span>
    <select id="dcGroup" aria-label="Which moments">${DC_GROUPS.map(o => `<option value="${o[0]}"${o[0] === DC.group ? ' selected' : ''}>${o[1]}</option>`).join('')}<option value="missed">Review missed</option></select>
    <button class="btn small" id="dcLeave">Leave</button></div>
    <div class="bp-wrap"><div class="bp-main"><div id="dcInfo"></div><div id="dcTable"></div><div id="dcResult" aria-live="polite"></div></div>
    <div class="bp-side" id="dcAuction"></div></div>`;
  dcEl('tableView').after(s);
  s.addEventListener('click', dcClick);
  dcEl('dcGroup').addEventListener('change', e => {
    DC.group = e.target.value; // ('missed' is not kept: the next visit starts with new problems)
    if (DC.group !== 'missed') try { localStorage.setItem('bridge-dc-group', DC.group); } catch (er) { }
    DC.ahead = null; DC.want = 0; DC.gen++; dcDrop();
    if (DC.phase !== 'done') dcNext(); else dcAsk();
  });
}
if (typeof document !== 'undefined') try { const g = localStorage.getItem('bridge-dc-group'); if (DC_GROUPS.some(o => o[0] === g)) DC.group = g; } catch (e) { }
// the kept group (bridge-dc-group), or all moments
function dcGroupReset() { DC.group = 'all'; try { const g = localStorage.getItem('bridge-dc-group'); if (DC_GROUPS.some(o => o[0] === g)) DC.group = g; } catch (e) { } }
function startDeclarer() {
  dcBuild();
  DC.fromTable = bxOpenScreen('declarer');
  DC.on = true; DC.miss = null; // (read again: another tab may have changed it)
  dcGroupReset(); // each visit starts with new problems in the kept group (not in Review missed)
  if (dcEl('dcGroup')) dcEl('dcGroup').value = DC.group;
  dcNext();
}
function dcStop() { DC.on = false; DC.gen++; DC.ahead = null; DC.want = 0; dcDrop(); }
function dcHide() {
  const el = typeof document !== 'undefined' && dcEl('declarer');
  dcStop();
  if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); if (typeof hideExplain === 'function') hideExplain(); }
}
function dcLeave() { dcStop(); bxCloseScreen('declarer', DC.fromTable, 'declarerBtn'); }
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); dcHide(); }; // eslint-disable-line no-func-assign
}

const DC_IDLE_MS = 60000;
function dcWorker() {
  if (DC.w || DC.noW) return DC.w;
  try {
    const w = new Worker('js/min/declarer.js');
    if (typeof ddGiveWasm === 'function') ddGiveWasm(w);
    w.onmessage = e => { if (DC.w === w) dcGot(e.data); };
    w.onerror = e => {
      if (e && e.preventDefault) e.preventDefault();
      if (DC.w !== w) return;
      dcDrop(); DC.want = 0;
      if (++DC.fails >= 2) { DC.noW = true; DC.err = 'The problem finder stopped twice: the solver could not start in this browser.'; if (DC.phase === 'finding') dcRender(); }
      else if (DC.phase === 'finding') dcAsk();
    };
    DC.w = w;
  } catch (e) { DC.noW = true; DC.err = 'Declarer play practice needs Web Workers, which this browser doesn\'t allow.'; }
  return DC.w;
}
function dcDrop() { clearTimeout(DC.idle); const w = DC.w; DC.w = null; if (w) { w.onmessage = null; w.onerror = e => e.preventDefault(); /* a load error after the drop (importScripts cut off by terminate) is not an uncaught page error (round 25) */ try { w.terminate(); } catch (e) { } } }
function dcAsk() { // (none while reviewing missed problems)
  if (DC.want || DC.group === 'missed') return;
  const w = dcWorker();
  if (!w) { if (!DC.err) DC.err = 'Declarer play practice needs Web Workers and the solver, which this browser doesn\'t allow.'; if (DC.phase === 'finding') dcRender(); return; }
  DC.want = DC.gen; clearTimeout(DC.idle);
  w.postMessage({ dc: 1, gen: DC.gen, group: DC.group });
}
function dcGot(m) {
  if (!m || m.gen !== DC.gen) return;
  if (m.p && typeof ltDescsIn === 'function') ltDescsIn(m.p.auction, m.p.vul, m.descs); // the worker explained the calls (perf14)
  DC.want = 0; DC.fails = 0;
  if (!m.p) {
    if (m.error) DC.err = 'The problem finder failed: ' + m.error;
    if (DC.phase === 'finding') { if (DC.err) dcRender(); else dcAsk(); }
    else { clearTimeout(DC.idle); DC.idle = setTimeout(dcDrop, DC_IDLE_MS); }
    return;
  }
  if (DC.phase === 'finding') { dcShow(m.p, null, true); dcAsk(); }
  else { DC.ahead = m.p; clearTimeout(DC.idle); DC.idle = setTimeout(dcDrop, DC_IDLE_MS); }
}
function dcShow(p, rev = null, soon = false) {
  Object.assign(DC, { p, pick: null, phase: 'ask', rev, lastRev: !!rev, missMsg: '' });
  dcRender();
  if (!soon) { dcFocus(); return; }
  // shown from the worker's message: focusing at once would force the new layout inside that task (~25-35 ms at 4x
  // CPU the first time), so focus once it is painted, unless the player has moved on (perf14)
  const gen = DC.gen, go = () => {
    const a = document.activeElement, r = dcEl('declarer');
    if (gen === DC.gen && DC.p === p && DC.phase === 'ask' && r && (!a || a === document.body || r.contains(a) || !a.getClientRects().length)) dcFocus();
  };
  if (typeof requestAnimationFrame === 'function' && !document.hidden) requestAnimationFrame(() => setTimeout(go, 0)); else go();
}
// the saved missed problems (read once per visit) and saving them
function dcMiss() { if (!DC.miss) DC.miss = dcMissClean(typeof Local !== 'undefined' && Local.get(DC_MISS.KEY)); return DC.miss; }
function dcMissSave(list) { // -> saved (false: storage full or blocked; the list still works for this visit)
  DC.miss = list;
  try { localStorage.setItem(DC_MISS.KEY, JSON.stringify({ v: 1, items: list })); return true; } catch (e) { return false; }
}
function dcNext() {
  if (!DC.noW) DC.err = '';
  const now = Date.now(), n = dcStats().n, prev = DC.rev;
  if (DC.group === 'missed') { // reviewing: every saved problem in turn, no worker
    const it = dcMissPick(dcMiss(), now, n, 'all', prev, true);
    if (it) dcShow(it.p, it.id);
    else { Object.assign(DC, { phase: 'empty', p: null, pick: null, rev: null }); dcRender(); dcFocus(); }
    return;
  }
  // a missed problem that is due comes back between new ones (never two in a row)
  const due = !DC.lastRev && dcMissPick(dcMiss(), now, n, DC.group, prev, false);
  if (due) { dcShow(due.p, due.id); if (!DC.ahead) dcAsk(); return; }
  if (DC.ahead) { const p = DC.ahead; DC.ahead = null; dcShow(p); dcAsk(); return; }
  Object.assign(DC, { phase: 'finding', p: null, pick: null, rev: null, lastRev: false });
  dcRender();
  dcAsk();
}
if (typeof document === 'undefined' && typeof importScripts === 'function') { // the problem-finding worker
  importScripts('engine.js', 'bidding.js', 'leads.js', 'bots.js', 'ddplay.js', '../wasm/compiled.js');
  let mod = null, solve = null;
  const descs = (a, v) => { try { const ms = auctionMetas(a, v); return a.map((x, i) => ({ text: describeCall(a, i, v, ms), alert: (ms[i] && ms[i].alert) || null })); } catch (er) { return null; } }; // = callDescriptions (js/render.js)
  self.onmessage = async e => {
    const m = e.data;
    if (m && m.wasm) { mod = mod || m.wasm; return; }
    if (!m || !m.dc) return;
    try {
      if (!solve) {
        if (!mod) mod = await WebAssembly.compile(await (await fetch('../wasm/compiled.wasm')).arrayBuffer());
        solve = ddSolver(create_dds_module, mod);
      }
      const t0 = Date.now();
      let p = null;
      while (!p && Date.now() - t0 < 20000) p = await dcMake(solve, Math.random, 1, null, m.group || 'all');
      self.postMessage({ gen: m.gen, p, descs: p ? descs(p.auction, p.vul) : null }); // the calls explained here, not on the page (perf14)
    } catch (err) { self.postMessage({ gen: m.gen, p: null, error: String(err && err.message || err) }); }
  };
}

function dcRenderScore() {
  const st = dcStats(), el = dcEl('dcScore'); if (!el) return;
  const m = dcMiss().length, o = dcEl('dcGroup') && dcEl('dcGroup').querySelector('option[value="missed"]');
  el.textContent = [st.n ? `Right ${st.good} of ${st.n} (${Math.round(100 * st.good / st.n)}%) · streak ${st.streak}` : '', m ? `to review ${m}` : ''].filter(Boolean).join(' · ');
  if (o) o.textContent = `Review missed (${m})`;
  if (dcEl('dcGroup') && dcEl('dcGroup').value !== DC.group) dcEl('dcGroup').value = DC.group;
}
const dcN = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function dcRender() {
  if (!dcEl('declarer')) return;
  dcRenderScore();
  const info = dcEl('dcInfo'), tab = dcEl('dcTable'), box = dcEl('dcResult'), auc = dcEl('dcAuction');
  if (DC.phase === 'empty') {
    info.innerHTML = '<p class="note" role="status">No missed problems to review. A problem you get wrong is saved here and comes back after a day or a few other problems.</p><div class="row"><button class="btn" data-dcnew="1">New problems</button></div>';
    tab.innerHTML = box.innerHTML = ''; auc.style.minHeight = ''; setHTML(auc, '');
    return;
  }
  if (DC.phase === 'finding' || !DC.p) {
    info.innerHTML = DC.err ? `<p>${esc(DC.err)}</p><div class="row"><button class="btn" data-dcretry="1">Try again</button></div>` : '<p class="note">Finding a problem: the robots bid and play random deals until one of declarer\'s cards matters…</p>';
    tab.innerHTML = box.innerHTML = ''; const aucH = auc.firstChild || auc.style.minHeight ? auc.offsetHeight : 0; /* perf28: an empty auction box with no height held is 0 px high (phone and desktop): no forced layout on a screen's first open */ auc.style.minHeight = aucH ? auc.getBoundingClientRect().height + 'px' : ''; /* exact: offsetHeight rounds, a 1 px jump (round 25) */ setHTML(auc, aucH || !matchMedia('(max-width: 640px)').matches ? '' : `<div class="dc-auc" style="visibility:hidden" aria-hidden="true">${auctionGridHTML({ seats: {}, auction: [], phase: 'done' }, [], 'N', 'None', 'S')}</div>`); /* round 25: nothing shown before (first problem, or after "Review missed" had none): an empty auction holds its place on phones */ // keep the old auction's space while waiting: phones show it above the table, which would jump up and back down (ux6)
    return;
  }
  const p = DC.p, c = p.contract, mover = p.seat, done = DC.phase === 'done';
  const need = 6 + c.level, left = Math.max(0, need - p.won.decl);
  const trickNo = p.tricks.filter(x => x.cards.length === 4).length + 1;
  info.innerHTML = `<p class="dc-head">${DC.rev ? '<span class="note">Review: a problem you missed before.</span><br>' : ''}${contractHTML(c)}, ${vulText(p.vul)}. You are declarer (South).<br>
    Trick ${trickNo}. You have ${dcN(p.won.decl, 'trick')}, the defence ${p.won.def}; you need ${need}${p.won.decl ? ` (${left} more)` : ''}.<br>
    ${done ? '' : `<b>Find the best card ${mover === 'N' ? 'from dummy' : 'from your hand'}.</b>`}</p>`;
  info.innerHTML += done ? '' : dcCountHTML(p);
  const rem = s => { const used = new Set(); p.tricks.forEach(t => t.cards.forEach(x => used.add(x.card))); return p.hands[s].filter(x => !used.has(x)); };
  const lab = s => `<div class="lbl">${SEAT_NAME[s]} · ${s === 'S' ? 'You' : s === 'N' ? 'Dummy' : 'Defender'}${s === mover && !done ? ' · to play' : ''}</div>`;
  const hand = s => {
    const cards = rem(s), seen = done || s === 'S' || s === 'N';
    if (!seen) return `<div class="dc-hid">${lab(s)}<div class="note">${cards.length} cards</div></div>`;
    return `<div class="${s === mover && !done ? 'dc-mover' : ''}">${lab(s)}${rowsHTML(cards, s === mover && !done ? p.legal : [], s)}</div>`;
  };
  const cur = p.tricks.length && p.tricks[p.tricks.length - 1].cards.length < 4 ? p.tricks[p.tricks.length - 1].cards : [];
  const shown = cur.concat(DC.pick ? [{ seat: mover, card: DC.pick }] : []);
  const centre = shown.length ? `<div class="tr cmp">${shown.map(x => `<div class="at-${x.seat}" title="${SEAT_NAME[x.seat]}">${cardHTML(x.card, x.card === DC.pick ? 'dc-you' : '', 'tabindex="-1"')}</div>`).join('')}</div>`
    : `<div class="tr"><span class="lbl">${mover === 'N' ? 'Dummy leads' : 'You lead'}</span></div>`;
  tab.innerHTML = `<div class="replay dc-table"><div class="diagram"><div></div>${hand('N')}<div></div>${hand('W')}${centre}${hand('E')}<div></div>${hand('S')}<div></div></div></div>`;
  const view = { seats: Object.fromEntries(SEATS.map(s => [s, { kind: 'robot' }])), auction: p.auction, phase: 'done' };
  auc.style.minHeight = '';
  setHTML(auc, `<div class="dc-auc">${auctionGridHTML(view, p.auction.slice(), p.dealer, p.vul, 'S')}</div>${dcTricksHTML(p)}`); // the same before and after the answer: not rebuilt (perf14)
  box.innerHTML = done ? dcResultHTML() : '';
}
const dcSy = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${SYM[s]}</span>`;
// "Count your tricks": what declarer can know now, folded away until asked for
function dcCountHTML(p) {
  const k = p.count; if (!k) return '';
  const rest = 40 - k.you - k.dummy, li = [], need = Math.max(0, 6 + p.contract.level - p.won.decl);
  const sure = SUITS.reduce((n, s) => n + k.sure[s], 0);
  li.push(`Sure tricks (top winners) from here: ${SUITS.filter(s => k.sure[s]).map(s => `${dcSy(s)} ${k.sure[s]}`).join(', ') || 'none'}, ${sure} in all; ${need ? `you need ${need} more` : 'the contract is already made'}.`);
  if (k.trumpsOut > 0) li.push(`The defenders still hold ${dcN(k.trumpsOut, 'trump')}.`);
  li.push(`You hold ${k.you} HCP and dummy ${k.dummy}, so the defenders have ${rest} between them.`);
  const { lo, hi } = dcRange(k), A = k.W || { min: 0, max: 37 }, B = k.E || { min: 0, max: 37 };
  const rng = (a, b) => (a === b ? `${a}` : `${a}–${b}`);
  if (lo <= hi && (lo > 0 || hi < rest)) li.push(`From the bidding (the robots' system, so roughly): West about ${rng(lo, hi)} HCP, East about ${rng(rest - hi, rest - lo)}.`);
  else if (lo > hi) li.push(`The bidding doesn't add up: West showed about ${rng(A.min, Math.min(A.max, rest))} HCP, East about ${rng(B.min, Math.min(B.max, rest))}.`);
  for (const [who, x] of [['West', k.W], ['East', k.E]]) {
    const lens = x ? SUITS.filter(s => x.len[s] >= 4).map(s => `${x.len[s]}+ ${dcSy(s)}`) : [];
    if (lens.length) li.push(`${who}'s suits in the auction: ${lens.join(', ')}.`);
  }
  const pl = (cs, who) => cs.length ? `${who} has played ${cs.map(dcCard).join(' ')} (${cs.reduce((n, x) => n + DC_HCP[x[1]], 0)} HCP).` : '';
  const a = pl(k.played.W, 'West'), b = pl(k.played.E, 'East');
  if (a || b) li.push([a, b].filter(Boolean).join(' '));
  for (const o of k.outs) li.push(`${SEAT_NAME[o.seat]} showed out of ${dcSy(o.suit)} at trick ${o.trick}.`);
  return `<details class="dc-count"><summary>Count your tricks</summary><ul>${li.map(x => `<li>${x}</li>`).join('')}</ul></details>`;
}
function dcTricksHTML(p) {
  const full = p.tricks.filter(t => t.cards.length === 4);
  if (!full.length) return '';
  const rows = full.map((tr, n) => {
    const w = trickWinner(tr, p.contract.strain);
    return `<li><span class="note">${n + 1}.</span> ${tr.cards.map(pc => `<span class="${pc.seat === w ? 'dc-win' : ''}" title="${SEAT_NAME[pc.seat]}">${pc.seat}&nbsp;${dcCard(pc.card)}</span>`).join(' ')}</li>`;
  }).join('');
  const open = typeof window === 'undefined' || !window.matchMedia || !window.matchMedia('(max-width: 640px)').matches;
  return `<details class="dc-tricks"${open ? ' open' : ''}><summary>Tricks so far (${full.length})</summary><ol>${rows}</ol></details>`;
}
function dcLineHTML(line) {
  const rows = []; let row = [];
  const start = DC.p.tricks.length && DC.p.tricks[DC.p.tricks.length - 1].cards.length < 4 ? DC.p.tricks[DC.p.tricks.length - 1].cards.length : 0;
  let k = start;
  for (const x of line) { row.push(`${x.seat}&nbsp;${dcCard(x.card)}`); if (++k % 4 === 0) { rows.push(row.join(' ')); row = []; } }
  if (row.length) rows.push(row.join(' '));
  return rows.map(r => `<li>${r}</li>`).join('');
}
function dcResultHTML() {
  const p = DC.p, c = p.contract, dd = p.dd, base = p.won.decl, need = 6 + c.level, pick = DC.pick;
  const hi = dd[p.best[0]], mine = dd[pick], right = mine === hi;
  const res = n => (base + n >= need ? `makes ${contractHTML(c, true)}${base + n > need ? ' with ' + dcN(base + n - need, 'overtrick') : ''}` : `goes ${need - base - n} down`);
  const bestTxt = p.best.length === 1 ? dcCard(p.best[0]) : p.best.length <= 4 ? dcSort(p.best).map(dcCard).join(' ') + ' (any of them)' : 'the right cards';
  const head = right
    ? `<p class="dc-ok"><b>Right.</b> ${dcCard(pick)} gives you ${base + hi} tricks: it ${res(hi)}.</p>`
    : `<p class="dc-bad"><b>${dcCard(pick)} costs ${dcN(hi - mine, 'trick')}.</b> It gives you ${base + mine} tricks (${res(mine)}); ${bestTxt} ${p.best.length === 1 ? 'gives' : 'give'} ${base + hi} (${res(hi)}).</p>`;
  const by = new Map();
  for (const x of p.legal) { const t = base + dd[x]; if (!by.has(t)) by.set(t, []); by.get(t).push(x); }
  const rows = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([t, cs]) => `<tr><td class="num">${t}</td><td>${dcSort(cs).map(x => `<span class="${x === pick ? 'dc-youc' : ''}">${dcCard(x)}</span>`).join(' ')}</td></tr>`).join('');
  const sm = p.samp, wrong = p.legal.filter(x => dd[x] < hi);
  const goodAvg = Math.min(...p.best.map(x => sm.avg[x])), bw = wrong.slice().sort((a, b) => sm.avg[b] - sm.avg[a])[0];
  const one = p.best.length === 1;
  const samp = `Not a guess: on ${sm.n} layouts of the defenders' hands that fit the auction and the play so far (weighted by how well they explain the defenders' cards), ${one ? dcCard(p.best[0]) : 'the right cards'} average${one ? 's' : ''} ${one ? '' : 'at least '}${(base + goodAvg).toFixed(1)} tricks${one ? `, and is the best card on ${sm.top[p.best[0]]} of the ${sm.n} layouts (counted unweighted)` : ''}; the best wrong card, ${dcCard(bw)}, averages ${(base + sm.avg[bw]).toFixed(1)}.`;
  const lesson = DC_LESSON[p.kind.id];
  const robot = p.robot === pick ? '' : dcRobotWrong(p) ? ` The robot declarer played ${dcCard(p.robot)} here, which costs ${dcN(hi - dd[p.robot], 'trick')}.` : ` The robot declarer played ${dcCard(p.robot)}.`;
  const lineOf = x => p.lines.find(l => l.cards.includes(x));
  const nat = dcNatural({ play: { tricks: p.tricks } }, p.legal).filter(x => dd[x] < hi).sort((a, b) => dd[b] - dd[a] || rankOf(a) - rankOf(b));
  const other = right ? (dd[p.robot] < hi ? p.robot : nat[0] || wrong[0]) : p.best.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
  const lineFor = x => { const L = lineOf(x); if (!L) return null; const y = L.line[0].card; return L.line.map(e => e.card === y ? { ...e, card: x } : e.card === x ? { ...e, card: y } : e); };
  const L1 = lineFor(pick), L2 = lineFor(other);
  const lineBox = (L, lab) => L ? `<div><div class="lbl">${lab}</div><ol class="dc-line">${dcLineHTML(L)}</ol></div>` : '';
  return `<div class="bp-res">${head}${DC.missMsg ? `<p class="note">${DC.missMsg}</p>` : ''}
    <p><b>${p.kind.title}</b>${lesson ? ' ' + lesson : ''}${robot}</p>
    <table class="bp-cmp dc-cards"><tr><th class="num">Tricks</th><th>Your card</th></tr>${rows}</table>
    <p class="note">Tricks for you in the whole deal, double dummy (every hand known), after each card. ${samp}</p>
    <p class="note">Each line: best play by everyone (double dummy) from your card on.</p>
    <div class="dc-lines">${lineBox(L1, `After your ${dcCard(pick)}:`)}${lineBox(L2, `After ${dcCard(other)} (${right ? 'wrong' : 'right'}):`)}</div>
    <details class="lt-deal"><summary>The deal</summary>${dcDiagramHTML()}</details>
    <div class="row"><button class="btn primary" data-dcnext="1">Next problem</button></div></div>`;
}
function dcDiagramHTML() {
  const H = DC.p.hands, pts = cs => cs.reduce((n, x) => n + (DC_HCP[x[1]] || 0), 0);
  const h = s => `<div><div class="lbl">${SEAT_NAME[s]} · ${pts(H[s])} HCP</div>${rowsHTML(H[s])}</div>`;
  return `<div class="diagram dc-deal"><div></div>${h('N')}<div></div>${h('W')}<div class="lbl">${contractHTML(DC.p.contract)}</div>${h('E')}<div></div>${h('S')}<div></div></div>`;
}
function dcFocus() {
  const r = dcEl('declarer'); if (!r || !DC.on) return;
  const b = r.querySelector(DC.phase === 'done' ? '[data-dcnext]' : DC.phase === 'empty' ? '[data-dcnew]' : '#dcTable .rk.play');
  if (!b) return;
  b.focus({ preventScroll: true });
  if (DC.phase === 'done' && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
}
function dcChoose(card) {
  if (DC.phase !== 'ask' || !DC.p.legal.includes(card)) return;
  DC.pick = card; DC.phase = 'done';
  const right = DC.p.dd[card] === DC.p.dd[DC.p.best[0]], st = dcStats(), now = Date.now();
  // a saved problem shown before it is due (Review missed) is practice: not in the score, and it can't move up a box
  const old = DC.rev && dcMiss().find(x => x.id === DC.rev), due = !old || dcMissDue(old, now, st.n);
  if (due) {
    st.n++; if (right) { st.good++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
    if (typeof Local !== 'undefined') Local.set('bridge-dc', st);
    if (typeof progLog === 'function') progLog('decl', right); // feature: progress
  }
  // missed problems: a wrong new one is saved; a saved one moves up a box (when due) or back to box 0
  if (DC.rev) {
    const g = dcMissGrade(dcMiss(), DC.rev, right, now, st.n, due), ok = g.early || dcMissSave(g.list);
    DC.missMsg = (due || g.early ? '' : 'Practice before it is due (not counted in your score). ') + dcMissText(g.it, false, g.early, ok);
  } else if (!right) { const l = dcMissAdd(dcMiss(), DC.p, now, st.n); DC.missMsg = dcMissText(l[0], true, false, dcMissSave(l)); }
  dcRender(); dcFocus();
}
function dcClick(e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'dcLeave') dcLeave();
  else if (d.play) dcChoose(d.play);
  else if (d.dcnext) dcNext();
  else if (d.dcnew) { dcGroupReset(); dcNext(); if (dcEl('dcGroup')) dcEl('dcGroup').focus({ preventScroll: true }); } // (the first card takes focus when the problem comes)
  else if (d.dcretry) { Object.assign(DC, { err: '', fails: 0, noW: false, want: 0 }); DC.gen++; dcDrop(); dcNext(); }
  else if (d.alert) { if (dcEl('explainPop')) hideExplain(); else showExplain(b, d.alert); }
  else return;
  e.stopPropagation();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-declarer]')) startDeclarer(); });
  window.addEventListener('keydown', e => {
    const el = dcEl('declarer');
    if (!el || el.classList.contains('hidden') || (dcEl('modalRoot') && dcEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (dcEl('explainPop')) hideExplain(); else dcLeave(); return; }
    if (e.repeat) { e.preventDefault(); return; }
    if (/input|select|textarea/i.test(e.target.tagName || '')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#declarer .agrid [data-alert]')) { e.preventDefault(); if (dcEl('explainPop')) hideExplain(); else showExplain(e.target, e.target.dataset.alert); return; }
    if (DC.phase === 'done' && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); dcNext(); }
  }, true);
}

if (typeof module !== 'undefined') module.exports = { dcProbClean, dcMissClean, dcMissAdd, dcMissGrade, dcMissPick, dcMissDue, dcMissId, dcMissText, DC_MISS, dcRange, dcGroupOf, DC_GROUPS, dcCount, dcClasses, dcLine, dcNatural, dcAuction, dcTurn, dcTry, dcWon, dcJob, dcKind, dcSampled, dcFind, dcMake, dcRobotWrong, dcTrumpsOut, DC_OPTS, DC_MARGIN, DC_LESSON };
