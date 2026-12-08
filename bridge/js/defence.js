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
// read-only use of engine.js / bidding.js / bots.js / ddplay.js. Loaded before app.js; uses app.js / bx.js
// helpers at run time.
if (typeof require !== 'undefined' && typeof trAuction === 'undefined') Object.assign(globalThis, require('./trainer.js')); // Node tests (feature: trainer)
const DF = {
  on: false, gen: 0, p: null, pick: null, phase: 'idle', // 'finding', 'ask', 'done'
  fromTable: false, w: null, noW: false, fails: 0, ahead: null, want: 0, idle: 0, err: '', group: 'all',
  miss: null, rev: null, lastRev: false, missMsg: '', // saved missed problems (loaded on first use), the one on screen, its note
};
// DD sampling for the check: the robots' defender settings (js/analysis.js RobotDD.DEF), more layouts than a robot uses
const DF_OPTS = { k: 24, minK: 12, pool: 96, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1 };

// ---- The deal (pure; tests/defencetest.js) ----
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
  const ledCard = cur[0].card, ledBy = cur[0].seat, T = TR_RANKS.indexOf('T');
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
// How often each kind of moment is kept (the rest are skipped): 'win cheaply' and plain discards turn up most.
const DF_KEEP = { fourth: 0.3, 'fourth-keep': 0.5, 'fourth-win': 0.4, discard: 0.6 };
// What a defender can count at this point, from the auction and the play (shown before the card, on request):
// the HCP you see (your hand, dummy, cards played) and declarer's range by the robots' system, declarer's suit lengths
// shown in the auction, and who showed out of what. -> { seen, decl: { min, max, len }, played: { S, P }, outs: [] }
function dfCount(t, seat) {
  const pts = cs => cs.reduce((n, x) => n + (TR_HCP[x[1]] || 0), 0), partner = partnerOf(seat);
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
    played: { S: playedBy.S.filter(x => TR_HCP[x[1]]), P: playedBy[partner].filter(x => TR_HCP[x[1]]) },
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
// Plays the deal with the robots and returns the first defender's decision from trick `from` on (after the opening
// lead) where a card costs a trick on the actual deal and the right cards beat every wrong card on the sampled
// layouts by TR_MARGIN. null when the deal has none. stats (optional) counts the tries for the tests.
async function dfFind(d, solve, rand = Math.random, from = 0, stats = null, group = 'all') {
  const t = trTable(d), c = d.contract;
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
      if (view && trClasses(t, seat, legal).length > 1) {
        if (stats) stats.solved = (stats.solved || 0) + 1;
        const dd = await solve(trJob(t, seat));
        const hi = Math.max(...legal.map(x => dd[x])), lo = Math.min(...legal.map(x => dd[x]));
        if (hi - lo >= 1 && trNatural(t, legal).some(x => dd[x] < hi)) {
          if (stats) stats.matter = (stats.matter || 0) + 1;
          const best = legal.filter(x => dd[x] === hi), wrong = legal.filter(x => dd[x] < hi);
          const kind = dfKind(t, seat, legal, best);
          const sm = dfGroupOf(kind.id, group) ? await trSampled(DF_OPTS, t, seat, legal, solve, rand) : null;
          if (sm) {
            const goodAvg = Math.min(...best.map(x => sm.avg[x])), wrongAvg = Math.max(...wrong.map(x => sm.avg[x]));
            const won = trWon(t.play.tricks, c.strain), need = 8 - c.level;
            const crosses = won.def + hi >= need && wrong.some(x => won.def + dd[x] < need); // the right card beats it, a wrong one lets it make
            if (goodAvg >= wrongAvg + TR_MARGIN && (stats && stats.keepAll || (rand() < (DF_KEEP[kind.id] ?? 1) && (crosses || rand() < TR_KEEP_OVER)))) {
              // the line after each group of equal cards (the lowest of each), to show after whichever card you pick
              const lines = [];
              for (const cl of trClasses(t, seat, legal)) {
                const x = cl.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
                lines.push({ cards: cl, line: await trLine(t, seat, x, solve) });
              }
              return {
                dealer: d.dealer, vul: d.vul, hands: d.hands, auction: d.auction, contract: c,
                tricks: trCopyTricks(t.play.tricks), seat, legal, dd, best, robot, won,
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
function dfMake(solve, rand = Math.random, tries = 1, stats = null, group = 'all') { return trMake(dfFind, 5, solve, rand, tries, stats, group); }

// ---- Missed problems come back (pure; tests/missedtest.js; js/trainer.js trMiss*), kept in bridge-df-missed ----
const DF_MISS = { KEY: 'bridge-df-missed', MAX: 30, DAYS: [1, 3, 7], AFTER: [5, 15, 40], LEARNED: 3, DAY: 864e5 };
// a saved problem made safe (js/trainer.js trProbClean) with its count; -> a clean copy or null
const dfProbClean = (p, mover = ['E', 'W']) => trProbClean(p, mover, DF_LESSON, (k, h) => (h.lim(k.decl) && h.lim(k.part) && h.obj(k.played) && h.cards(k.played.S) && h.cards(k.played.P)
  ? { you: k.you, dummy: k.dummy, decl: h.limC(k.decl), part: h.limC(k.part), played: { S: k.played.S.slice(), P: k.played.P.slice() }, outs: h.outs } : null));
const dfMissClean = v => trMissClean(DF_MISS, dfProbClean, v), dfMissAdd = (...a) => trMissAdd(DF_MISS, ...a), dfMissGrade = (...a) => trMissGrade(DF_MISS, ...a);
const dfMissPick = (...a) => trMissPick(dfGroupOf, ...a), dfMissText = (...a) => trMissText(DF_MISS, ...a);

// ---- Screen (js/trainer.js tr*: K = DF_K) ----
const DF_TARGET = c => 13 - (6 + c.level) + 1; // tricks the defence needs to beat the contract
const DF_K = {
  s: DF, M: DF_MISS, x: 'df', id: 'defence', name: 'Defence practice', groups: DF_GROUPS, groupOf: dfGroupOf, clean: dfProbClean,
  prog: 'def', btn: 'defenceBtn', finding: 'a defender\'s card', render: () => dfRender(),
  side: { base: p => p.won.def, need: DF_TARGET, gives: 'the defence', hidden: 'the hidden hands', explain: 'the robots\' cards', robot: 'defender', whose: 'the defence', lessons: DF_LESSON,
    res: (base, n, need, c) => (base + n >= need ? `beats ${contractHTML(c, true)} by ${base + n - need + 1}` : `lets ${contractHTML(c, true)} make${13 - base - n > 6 + c.level ? ' with ' + trN(13 - base - n - 6 - c.level, 'overtrick') : ''}`) },
};
function startDefence() { trStart(DF_K); }
function dfShow(p, rev, soon) { trShow(DF_K, p, rev, soon); }
function dfDrop() { trDrop(DF_K); }
function dfMiss() { return trMiss(DF_K); }
function dfGot(m) { trGot(DF_K, m); }
if (typeof document === 'undefined' && typeof importScripts === 'function') { // the problem-finding worker
  importScripts('engine.js', 'bidding.js', 'leads.js', 'bots.js', 'trainer.js', 'ddplay.js', '../wasm/compiled.js');
  trWorkerMain('df', dfMake);
} else trHooks(DF_K);
function dfRender() {
  if (!trEl('defence')) return;
  trRenderScore(DF_K);
  const info = trEl('dfInfo'), tab = trEl('dfTable'), box = trEl('dfResult'), auc = trEl('dfAuction');
  if (trRenderWait(DF_K, info, tab, box, auc)) return;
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
  setHTML(auc, `<div class="df-auc">${auctionGridHTML(view, p.auction.slice(), p.dealer, p.vul, you)}</div>${trTricksHTML(DF_K, p)}`); // the same before and after the answer: not rebuilt (perf14)
  box.innerHTML = done ? trResultHTML(DF_K) : '';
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
  const rest = 40 - k.you - k.dummy, sy = trSuit;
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
  const pl = (cs, who) => cs.length ? `${who} has played ${cs.map(trCard).join(' ')} (${cs.reduce((n, x) => n + TR_HCP[x[1]], 0)} HCP).` : '';
  const a = pl(k.played.S, 'Declarer'), b = pl(k.played.P, 'Partner');
  if (a || b) li.push([a, b].filter(Boolean).join(' '));
  for (const o of k.outs) li.push(`${o.seat === 'S' ? 'Declarer' : 'Partner'} showed out of ${sy(o.suit)} at trick ${o.trick}.`);
  return `<details class="df-count"><summary>Count the hand</summary><ul>${li.map(x => `<li>${x}</li>`).join('')}</ul></details>`;
}

if (typeof module !== 'undefined') module.exports = { dfProbClean, dfMissClean, dfMissAdd, dfMissGrade, dfMissPick, dfMissDue: trMissDue, dfMissId: trMissId, dfMissText, DF_MISS, dfRange, dfGroupOf, DF_GROUPS, dfCount, dfClasses: trClasses, dfLine: trLine, dfNatural: trNatural, dfAuction: trAuction, dfTurn: trTurn, dfTry: trTry, dfWon: trWon, dfJob: trJob, dfKind, dfSampled: (...a) => trSampled(DF_OPTS, ...a), dfFind, dfMake, dfRobotWrong: trRobotWrong, DF_OPTS, DF_MARGIN: TR_MARGIN, DF_LESSON };
