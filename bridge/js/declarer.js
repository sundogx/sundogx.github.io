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
// read-only use of engine.js / bidding.js / bots.js / ddplay.js. Shares its helpers and screen code with js/defence.js (js/trainer.js).
// Loaded before app.js; uses app.js / bx.js helpers at run time.
if (typeof require !== 'undefined' && typeof trAuction === 'undefined') Object.assign(globalThis, require('./trainer.js')); // Node tests (feature: trainer)
const DC = {
  on: false, gen: 0, p: null, pick: null, phase: 'idle', // 'finding', 'ask', 'done'
  fromTable: false, w: null, noW: false, fails: 0, ahead: null, want: 0, idle: 0, err: '', group: 'all',
  miss: null, rev: null, lastRev: false, missMsg: '', // saved missed problems (loaded on first use), the one on screen, its note
};
// DD sampling for the check: the robots' declarer settings (js/analysis.js RobotDD.DECL), 24 layouts from 96
const DC_OPTS = { k: 24, minK: 12, pool: 96, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1 };

// ---- The deal (pure; tests/declarertest.js) ----
// Turn the deal so South declares (k quarter turns clockwise): seats renamed, vulnerability swapped on odd turns.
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
  const T = TR_RANKS.indexOf('T'), other = partnerOf(seat);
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
  const unseenAbove = r => { for (let q = r + 1; q < 13; q++) if (!known.has(ledSuit + TR_RANKS[q])) return true; return false; };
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
// Declarer's count (shown before the card, on request): HCP you see, the defenders' ranges from the auction (each
// narrowed by the other), their suits, honours and show-outs, trumps out, and sure tricks (top winners) per suit.
function dcCount(t) {
  const pts = cs => cs.reduce((n, x) => n + (TR_HCP[x[1]] || 0), 0), done = t.play.tricks;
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
    for (let r = 12; r >= 0; r--) { const y = su + TR_RANKS[r]; if (ours.has(y)) n++; else if (!gone.has(y)) break; }
    sure[su] = Math.min(n, lenMax);
  }
  return {
    you: pts(t.hands.S), dummy: pts(t.hands.N),
    W: lw ? { min: lw.hcpMin, max: lw.hcpMax, len: lw.lenMin } : null,
    E: le ? { min: le.hcpMin, max: le.hcpMax, len: le.lenMin } : null,
    played: { W: playedBy.W.filter(x => TR_HCP[x[1]]), E: playedBy.E.filter(x => TR_HCP[x[1]]) },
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
// Plays the deal with the robots and returns the first decision of declarer's (either hand) from trick `from` on where
// a natural card costs a trick on the actual deal and the right cards beat every wrong card on the sampled layouts.
async function dcFind(d, solve, rand = Math.random, from = 0, stats = null, group = 'all') {
  const t = trTable(d), c = d.contract;
  for (let guard = 0; guard < 52; guard++) {
    const seat = playTurn(t.play, c);
    if (!seat) return null;
    const done = t.play.tricks.filter(x => x.cards.length === 4).length;
    if (done >= 9) return null; // the last four tricks: little left to plan
    const lead = !t.play.tricks.length;
    const robot = botPlay(t, seat);
    if ((seat === 'S' || seat === 'N') && !lead && done >= from) {
      const legal = legalPlays(t.hands, t.play, c, seat);
      if (legal.length > 1 && trClasses(t, seat, legal).length > 1) {
        if (stats) stats.solved = (stats.solved || 0) + 1;
        const dd = await solve(trJob(t, seat));
        const hi = Math.max(...legal.map(x => dd[x])), lo = Math.min(...legal.map(x => dd[x]));
        if (hi - lo >= 1 && trNatural(t, legal).some(x => dd[x] < hi)) {
          if (stats) stats.matter = (stats.matter || 0) + 1;
          const best = legal.filter(x => dd[x] === hi), wrong = legal.filter(x => dd[x] < hi);
          const kind = dcKind(t, seat, legal, best);
          const won = trWon(t.play.tricks, c.strain), need = 6 + c.level;
          const crosses = won.decl + hi >= need && wrong.some(x => won.decl + dd[x] < need); // right makes, a wrong card fails
          const keep = stats && stats.keepAll || (rand() < (DC_KEEP[kind.id] ?? 1) && (crosses || rand() < TR_KEEP_OVER));
          const sm = keep && dcGroupOf(kind.id, group) ? await trSampled(DC_OPTS, t, seat, legal, solve, rand) : null;
          if (sm) {
            const goodAvg = Math.min(...best.map(x => sm.avg[x])), wrongAvg = Math.max(...wrong.map(x => sm.avg[x]));
            if (goodAvg >= wrongAvg + TR_MARGIN) {
              const lines = [];
              for (const cl of trClasses(t, seat, legal)) {
                const x = cl.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
                lines.push({ cards: cl, line: await trLine(t, seat, x, solve) });
              }
              return {
                dealer: d.dealer, vul: d.vul, hands: d.hands, auction: d.auction, contract: c,
                tricks: trCopyTricks(t.play.tricks), seat, legal, dd, best, robot, won,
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
function dcMake(solve, rand = Math.random, tries = 1, stats = null, group = 'all') { return trMake(dcFind, 4, solve, rand, tries, stats, group); }

// ---- Missed problems come back (pure; tests/missedtest.js; js/trainer.js trMiss*), kept in bridge-dc-missed ----
const DC_MISS = { KEY: 'bridge-dc-missed', MAX: 30, DAYS: [1, 3, 7], AFTER: [5, 15, 40], LEARNED: 3, DAY: 864e5 };
// a saved problem made safe (js/trainer.js trProbClean) with its count and crosses; -> a clean copy or null
function dcProbClean(p, mover = ['S', 'N']) {
  const out = trProbClean(p, mover, DC_LESSON, (k, h) => (h.lim(k.W) && h.lim(k.E) && h.obj(k.played) && h.cards(k.played.W) && h.cards(k.played.E) && h.num(k.trumpsOut) && h.obj(k.sure) && SUITS.every(s => h.num(k.sure[s]))
    ? { you: k.you, dummy: k.dummy, W: h.limC(k.W), E: h.limC(k.E), played: { W: k.played.W.slice(), E: k.played.E.slice() }, outs: h.outs, trumpsOut: k.trumpsOut, sure: h.pick(k.sure, SUITS) } : null));
  if (out) out.crosses = !!p.crosses;
  return out;
}
const dcMissClean = v => trMissClean(DC_MISS, dcProbClean, v), dcMissAdd = (...a) => trMissAdd(DC_MISS, ...a), dcMissGrade = (...a) => trMissGrade(DC_MISS, ...a);
const dcMissPick = (...a) => trMissPick(dcGroupOf, ...a), dcMissText = (...a) => trMissText(DC_MISS, ...a);

// ---- Screen (js/trainer.js tr*: K = DC_K) ----
const DC_K = {
  s: DC, M: DC_MISS, x: 'dc', id: 'declarer', name: 'Declarer play practice', groups: DC_GROUPS, groupOf: dcGroupOf, clean: dcProbClean,
  prog: 'decl', btn: 'declarerBtn', finding: 'one of declarer\'s cards', render: () => dcRender(),
  side: { base: p => p.won.decl, need: c => 6 + c.level, gives: 'you', hidden: 'the defenders\' hands', explain: 'the defenders\' cards', robot: 'declarer', whose: 'you', lessons: DC_LESSON,
    res: (base, n, need, c) => (base + n >= need ? `makes ${contractHTML(c, true)}${base + n > need ? ' with ' + trN(base + n - need, 'overtrick') : ''}` : `goes ${need - base - n} down`) },
};
function startDeclarer() { trStart(DC_K); }
function dcShow(p, rev, soon) { trShow(DC_K, p, rev, soon); }
function dcDrop() { trDrop(DC_K); }
function dcMiss() { return trMiss(DC_K); }
function dcGot(m) { trGot(DC_K, m); }
if (typeof document === 'undefined' && typeof importScripts === 'function') { // the problem-finding worker
  importScripts('engine.js', 'bidding.js', 'leads.js', 'bots.js', 'trainer.js', 'ddplay.js', '../wasm/compiled.js');
  trWorkerMain('dc', dcMake);
} else trHooks(DC_K);
function dcRender() {
  if (!trEl('declarer')) return;
  trRenderScore(DC_K);
  const info = trEl('dcInfo'), tab = trEl('dcTable'), box = trEl('dcResult'), auc = trEl('dcAuction');
  if (trRenderWait(DC_K, info, tab, box, auc)) return;
  const p = DC.p, c = p.contract, mover = p.seat, done = DC.phase === 'done';
  const need = 6 + c.level, left = Math.max(0, need - p.won.decl);
  const trickNo = p.tricks.filter(x => x.cards.length === 4).length + 1;
  info.innerHTML = `<p class="dc-head">${DC.rev ? '<span class="note">Review: a problem you missed before.</span><br>' : ''}${contractHTML(c)}, ${vulText(p.vul)}. You are declarer (South).<br>
    Trick ${trickNo}. You have ${trN(p.won.decl, 'trick')}, the defence ${p.won.def}; you need ${need}${p.won.decl ? ` (${left} more)` : ''}.<br>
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
  setHTML(auc, `<div class="dc-auc">${auctionGridHTML(view, p.auction.slice(), p.dealer, p.vul, 'S')}</div>${trTricksHTML(DC_K, p)}`); // the same before and after the answer: not rebuilt (perf14)
  box.innerHTML = done ? trResultHTML(DC_K) : '';
}
// "Count your tricks": what declarer can know now, folded away until asked for
function dcCountHTML(p) {
  const k = p.count; if (!k) return '';
  const rest = 40 - k.you - k.dummy, li = [], need = Math.max(0, 6 + p.contract.level - p.won.decl);
  const sure = SUITS.reduce((n, s) => n + k.sure[s], 0);
  li.push(`Sure tricks (top winners) from here: ${SUITS.filter(s => k.sure[s]).map(s => `${trSuit(s)} ${k.sure[s]}`).join(', ') || 'none'}, ${sure} in all; ${need ? `you need ${need} more` : 'the contract is already made'}.`);
  if (k.trumpsOut > 0) li.push(`The defenders still hold ${trN(k.trumpsOut, 'trump')}.`);
  li.push(`You hold ${k.you} HCP and dummy ${k.dummy}, so the defenders have ${rest} between them.`);
  const { lo, hi } = dcRange(k), A = k.W || { min: 0, max: 37 }, B = k.E || { min: 0, max: 37 };
  const rng = (a, b) => (a === b ? `${a}` : `${a}–${b}`);
  if (lo <= hi && (lo > 0 || hi < rest)) li.push(`From the bidding (the robots' system, so roughly): West about ${rng(lo, hi)} HCP, East about ${rng(rest - hi, rest - lo)}.`);
  else if (lo > hi) li.push(`The bidding doesn't add up: West showed about ${rng(A.min, Math.min(A.max, rest))} HCP, East about ${rng(B.min, Math.min(B.max, rest))}.`);
  for (const [who, x] of [['West', k.W], ['East', k.E]]) {
    const lens = x ? SUITS.filter(s => x.len[s] >= 4).map(s => `${x.len[s]}+ ${trSuit(s)}`) : [];
    if (lens.length) li.push(`${who}'s suits in the auction: ${lens.join(', ')}.`);
  }
  const pl = (cs, who) => cs.length ? `${who} has played ${cs.map(trCard).join(' ')} (${cs.reduce((n, x) => n + TR_HCP[x[1]], 0)} HCP).` : '';
  const a = pl(k.played.W, 'West'), b = pl(k.played.E, 'East');
  if (a || b) li.push([a, b].filter(Boolean).join(' '));
  for (const o of k.outs) li.push(`${SEAT_NAME[o.seat]} showed out of ${trSuit(o.suit)} at trick ${o.trick}.`);
  return `<details class="dc-count"><summary>Count your tricks</summary><ul>${li.map(x => `<li>${x}</li>`).join('')}</ul></details>`;
}

if (typeof module !== 'undefined') module.exports = { dcProbClean, dcMissClean, dcMissAdd, dcMissGrade, dcMissPick, dcMissDue: trMissDue, dcMissId: trMissId, dcMissText, DC_MISS, dcRange, dcGroupOf, DC_GROUPS, dcCount, dcClasses: trClasses, dcLine: trLine, dcNatural: trNatural, dcAuction: trAuction, dcTurn: trTurn, dcTry: trTry, dcWon: trWon, dcJob: trJob, dcKind, dcSampled: (...a) => trSampled(DC_OPTS, ...a), dcFind, dcMake, dcRobotWrong: trRobotWrong, dcTrumpsOut, DC_OPTS, DC_MARGIN: TR_MARGIN, DC_LESSON };
