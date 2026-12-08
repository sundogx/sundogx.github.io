// ===== Robots: card play and how robots answer claims (bidding is in js/bidding.js) =====
if (typeof require !== 'undefined' && typeof SEATS === 'undefined') Object.assign(globalThis, require('./engine.js'));
if (typeof require !== 'undefined' && typeof botCall === 'undefined') Object.assign(globalThis, require('./bidding.js'));
if (typeof require !== 'undefined' && typeof botLead === 'undefined') Object.assign(globalThis, require('./leads.js'));
// ---- Card play ----
const FIN_SHARE = 0.45; // declarer's third hand finesses only if the second hand has at least this share of the opponents' high cards
// BOT_OFF k (test knob): switch feature k off, to measure it. Settled features have no knob (round 39 folded them, and
// dropped the experiments measured as no gain: hold-up, trump-lead score, signal readings, p2fin, d23). (rolldef, the
// defenders' rollouts: round 22, at ROLL_CARDS 200, +0.062 +- 0.013 IMPs a board (20,000 boards), and against a
// double-dummy declarer (tests/r19-vsdd.js) -0.019 +- 0.027: on.)
// (round 30) BOT_OFF rolldecl / rolldef also stop that side's second-hand follow rollouts (rollfol: those alone).
const OFF = k => !!globalThis.BOT_OFF && globalThis.BOT_OFF.includes(k);
const EXP = k => !!globalThis.BOT_EXP && globalThis.BOT_EXP.includes(k); // BOT_EXP 'end': the endgame search and rollouts off a server table (tests)
// ---- Card play v2: finesses, covering honours, ruffing in the short hand, signals ----
// Weights of the features in swF (a defender's lead after the opening lead), dsF (a discard), dlF (the declaring side's
// lead) and flF (following suit; only the groups listed, side + seat 1|2 + n|s), by contract kind: fitted with
// tests/heurfit.js (ridge regression, x10) to the average of the double-dummy result and a heuristic play-out (Y=mix).
// (round 18) BOT_DLEAD_W.suit, BOT_SWITCH_W.NT and BOT_SWITCH_W.suit refit (tests/r18-fit.js on tests/r18-hfdump.js data,
// decisions with 8+ cards left, ridge toward the old weights) to a mix of the double-dummy result and the play-out: 0.35 x
// DD + 0.65 x play-out (suit leads), 0.2 / 0.8 (NT switches), 0.5 / 0.5 (suit switches); the held-out choices gain on both.
// Fresh checks (tests/r18-stim.js, server budget): declarer +0.092 +- 0.019 IMPs/board (20,000 boards), NT switches
// +0.051 +- 0.009 (20,000), suit switches +0.022 +- 0.009 (40,000).
const BOT_SWITCH_NAMES = ['sigUp', 'sigDown', 'partnerLed', 'iLed', 'trump', 'throughHonour', 'upToWeak', 'dummyRuffs', 'ruffSluff', 'kNoA', 'qNoAK', 'master', 'myLen', 'dummyLen', 'seqTop', 'doubletonRuff', 'singletonRuff', 'declBid', 'dummyBid', 'partnerBid', 'dummyMasters', 'dummyLongSuit', 'partnerRuffs', 'declVoid', 'aceNoK', 'masters2', 'trumpPassive', 'declRuffs', 'cashUrgent', 'intoTenace', 'noHonour', 'tenace', 'unseen', 'dmSingleRuff', 'trumpDmShort', 'trumpDeclVoid'];
const BOT_DISCARD_NAMES = ['hcp', 'len', 'masters', 'mateLen', 'mateMasters', 'dummyLen', 'guardDummy', 'unguards', 'voidToRuff', 'singleton', 'sigUp', 'sigDown', 'ledSuit', 'higherUnseen', 'unseen', 'longCards', 'trump'];
const BOT_SWITCH_W = { NT: [1.23, 0.18, 2.04, 1.16, 0, 0.06, 2.04, 0, 0, -0.32, 0.42, 0.42, 0.33, -0.64, 0.79, 0, 0, -1.95, 0.2, 1.9, -0.34, 0.39, 0, 2.49, -0.5, 3.32, 0, 0, 0.71, -0.31, 0.22, -0.38, 0.24, 0, 0, 0], suit: [0.4, 0, 0.36, -0.04, -2.49, 0.05, 0.96, -2.27, 0.06, -0.38, -0.07, 0.02, 0.1, -0.04, 0.68, 0.05, 0.8, -0.42, 0.19, 0.26, -0.27, -0.37, 1.62, 2.16, -0.34, 0.17, 1.87, -3.32, 0.81, -0.97, 0, -0.08, -0.13, 0, 0, 0] };
// (round 37) SW_REFIT37: BOT_SWITCH_W.suit refit (tests/r18-hfdump.js KINDS=switch, 30,000 boards; tests/r18-fit.js Y=w0.5,
// ridge lam 500) with three new features (dmSingleRuff, trumpDmShort, trumpDeclVoid). false keeps the round 18 weights.
const SW_REFIT37 = true;
if (SW_REFIT37) BOT_SWITCH_W.suit = [0.2, 0, 0.1, 0.1, -1.9, 0.2, 0.7, -2.2, -0.3, -0.1, 0, 0.4, 0.1, -0.1, 0.6, 0.1, 0.7, -0.9, 0.1, 0.2, -0.7, -0.2, 0.9, -0.3, -0.4, 0.1, 1.4, -0.4, 0.5, -0.6, 0, -0.3, 0, 0.3, 0.8, 0.4];
const BOT_DLEAD_NAMES = ['rule', 'trump', 'trumpOppLeft', 'trumpNone', 'partnerRuffs', 'shortRuffs', 'oppRuffs', 'sure', 'gain', 'lost', 'myMasters', 'cashSure', 'oppLen', 'shortFirst', 'towardTenace', 'ruffRisk', 'crossruff', 'len', 'noHonour', 'toPartner', 'trumpShort', 'givesTrick', 'partnerMasters', 'trumpLong', 'trumpKillsRuff', 'ruffLoser', 'sideDevFirst', 'trumpOkLosers', 'loserIn', 'trumpWithDev', 'trumpCtrl', 'longEstab', 'lastEntryP', 'lastEntryM'];
const BOT_DLEAD_W = { NT: [0.7, 0, 0, 0, 0, 0, 0, 0.8, 0.9, -0.8, 0.4, 1, -0.5, 0, 0.9, 0, 0, 0.1, 1, 0.6, 0, -2.7, -0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], suit: [0.7, -0.64, 0.88, -1.42, 1.34, 0.16, -1.61, 0.46, 0.66, 0.26, 0.14, 0.18, 0.05, -0.23, 0.35, -1.36, 0.23, -0.15, 0.5, 0.02, -0.65, -0.67, 0.18, -0.09, -1.09, 0.52, -0.42, 0.22, -0.58, -0.47, 0, 0, 0, 0] };
// (round 38) DL_REFIT38: BOT_DLEAD_W.suit refit (tests/r18-hfdump.js KINDS=lead SKIPLATE=7, 24,000 boards; tests/r18-fit.js
// Y=roll, ridge toward the old weights, lam 10000) with four new features: trumpCtrl (a trump lead while we hold the top
// trump), longEstab (a side suit of 7+ cards to develop whose long hand has an entry outside it), lastEntryP / lastEntryM
// (the suit holds the last masters partner / I have outside trumps). Fits to DD (Y=w0.5, w0.3) lost against heuristic
// defenders; NT refits gained nothing (NT kept). false keeps the round 18 weights (the new features then weigh 0).
const DL_REFIT38 = true;
if (DL_REFIT38) BOT_DLEAD_W.suit = [0.56, -0.5, 0.91, -1.31, 1.06, 0.11, -1.57, 0.35, 0.58, 0.19, 0.06, 0.18, 0.03, -0.28, 0.38, -1.28, 0.12, -0.15, 0.42, -0.23, -0.56, -0.77, 0.16, -0.1, -0.99, 0.47, -0.4, 0.18, -0.4, -0.49, 0.07, 0.15, -0.16, -0.27];
const BOT_FOLLOW_NAMES = ['rule', 'low', 'wins', 'sureWin', 'overtake', 'above', 'honour', 'rank', 'coverHonour', 'setNow', 'nextBeats', 'endgame', 'unblock', 'finesse1', 'secondWin', 'honourDoubleton', 'high', 'ourLead', 'finFew', 'finMany', 'fin2Few'];
const BOT_FOLLOW_W = { decl1n: [-0.8, -0.8, 1.8, 2.8, 0, 0.9, -1.1, -0.5, 2.2, 2.8, 0, 0.4, 1.4, 0.8, -1, 0.5, -2.4, 0, -0.6, 0.8, 0.3], decl1s: [0, -0.7, 1.1, 1.9, 0, 0.5, -0.6, -0.4, 1.5, 1.9, 0, 0.7, 0.7, 0.6, -0.8, 0.5, -1.1, 0, 0.1, 0.5, -0.1], def1n: [0.4, -0.3, 3, 5.6, 0, 0.2, 0.4, -2.1, 0.6, 0.3, 1, 0.2, 0, -0.2, -2.6, 0.2, -0.6, 0, -1.8, 0.6, -0.5], def1s: [0.1, -0.3, 1.7, 3.2, 0, 0.3, 0.1, -1, 1.7, 0.3, 0.9, 0.4, 0, -0.3, -1.4, 0.5, -0.5, 0, 0, 0.2, -0.7], def2n: [2.4, -1.5, 2.4, 10.4, -6.1, 0.3, 2.1, -3.1, 0, 0.9, -0.5, 1.9, 0, 3.6, 0, 1, -0.1, 0, -1.9, 2.6, 2], def2s: [0.9, -0.3, 2.8, 7.7, -5.2, -0.1, 1.8, -1.9, 0, 1, 0, 0.4, 0, 1.1, 0, 0.2, -0.2, 0, -0.8, 1.8, -0.2] };
// (round 38) FL_REFIT38: BOT_FOLLOW_W refit on follow decisions dumped with eqBeat and eqBeatDecl on (tests/r18-hfdump.js
// KINDS=follow, 40,000 boards; tests/r18-fit.js Y=w0.5, ridge toward the old weights, lam 500). Only decl1s and def2n
// gained held out; the other groups keep BOT_FOLLOW_W. tests/r32-stim.js, 80,000 boards a side on 4 seeds: declarer
// +0.010 +- 0.003 IMPs/board (+0.003 +- 0.001 tricks), defenders +0.010 +- 0.003 (+0.004 +- 0.001). r19-vsdd K 12,
// 200 boards a side: decl +0.065 +- 0.053, def +0.051 +- 0.029. false keeps the old weights.
const FL_REFIT38 = true;
const BOT_FOLLOW_W38 = { decl1s: [0.2, -1.1, 1.6, 2.7, 0, 0.4, 0.8, -1, 1.8, 2.7, 0, 0.6, 0.5, 0.8, -1.2, 0.2, -1.2, 0, -0.2, 0.6, 0], def2n: [1.4, -1.2, 2.5, 10.5, -4.4, 0.1, 2.4, -2.5, 0, 1.2, -0.2, 1.5, 0, 2.4, 0, 0.7, -0.9, 0, -2.1, 1.9, 1.3] };
const BOT_DISCARD_W = { declNT: [-0.2, 0.6, -0.3, 0.1, -0.3, 0.1, 0.3, -1, 0, -1.1, 0, 0, 0, 0.1, 0.1, 0.1, 0], declSuit: [-0.1, 0.1, 0, 0.1, -0.3, 0.1, -0.2, -0.6, 1, -0.3, 0, 0, 0, 0.1, 0.1, 0.3, 0], defNT: [0.1, 0.3, -0.4, 0, 0, 0, 0.5, -1.2, 0, -0.3, 0.2, 0, -0.1, 0.4, 0.1, 0.8, 0], defSuit: [-0.1, 0.3, -0.1, 0, 0, 0, 0.2, -0.7, 0.9, -0.4, 0, 0.2, 0, 0.1, 0, 0.3, 0] };
// What each seat's calls showed (the meanings auctionMetas in js/bidding.js gives every call, as shown() reads
// them): HCP range and suit lengths, worked out once per auction (a small cache keyed by the calls).
const shownCache = new Map();
// the key string of an auction array, kept on the array (speed: oppShare reads it twice a decision; in rollouts the
// array is shared); remade when the array's length, last call object or vul changes
const shownKeys = new WeakMap();
function seatShown(auction, vul, who) {
  const n = auction.length, last = n ? auction[n - 1] : null;
  let kc = shownKeys.get(auction);
  if (!kc || kc.n !== n || kc.last !== last || kc.vul !== vul) shownKeys.set(auction, kc = { n, last, vul, key: (vul || '') + ':' + auction.map(a => a.by + a.call).join(' ') });
  const key = kc.key;
  let m = shownCache.get(key);
  if (!m) {
    const metasOf = typeof auctionMetas === 'function' ? auctionMetas : _metas;
    const metas = metasOf(auction, vul);
    m = {};
    for (const w of SEATS) {
      const r = { pts: 0, ptsMax: 37, len: { S: 0, H: 0, D: 0, C: 0 } };
      auction.forEach((a, i) => { const x = metas[i]; if (a.by !== w || !x) return; r.pts = Math.max(r.pts, x.lo); r.ptsMax = Math.min(r.ptsMax, x.hi); for (const su of SUITS) if (x.mn && x.mn[su]) r.len[su] = Math.max(r.len[su], x.mn[su]); });
      if (r.ptsMax < r.pts) r.ptsMax = r.pts;
      m[w] = r;
    }
    if (shownCache.size > 64) shownCache.clear();
    shownCache.set(key, m);
  }
  return m[who];
}
function botFeatures(t, seat, kind) { const r = botPlay(t, seat, kind); return r && r.opts ? r : null; }
const BP_SUIT_IX = { S: 0, H: 1, D: 2, C: 3 }, BP_CH = new Int8Array(128).fill(-1);
'SHDC'.split('').forEach((x, i) => { BP_CH[x.charCodeAt(0)] = 13 * i; }); RANKS.split('').forEach((x, i) => { BP_CH[x.charCodeAt(0)] = i; }); // (no suit letter is a rank)
const BP_IX = x => BP_CH[x.charCodeAt(0)] + BP_CH[x.charCodeAt(1)]; // a card's index, suit * 13 + rank (0..51)
const BP_CARD = []; for (let i = 0; i < 52; i++) BP_CARD.push('SHDC'[Math.floor(i / 13)] + RANKS[i % 13]); // the card of each index (= suit + RANKS[rank], made once: speed)
const bpDot = (f, W) => { let a = 0; for (let i = 0; i < f.length; i++) a += f[i] * W[i]; return a; }; // = f.reduce((a, x, i) => a + x * W[i], 0)
let botWhy = ''; // which rule chose the last card (tests/heurstim.js leak report)
const R = (why, card) => { botWhy = why; return card; };
function botPlay(t, seat, want) {
  const card = botPlayH(t, seat, want);
  // the endgame search runs at a real table (not in js/ddplay.js's replay of the play so far, which calls botPlay
  // for every card of every layout), and not for the practice robots set to Beginner
  if (want || OFF('end')) return card;
  if (!EXP('end') && (t.phase !== 'play' || (typeof Learn !== 'undefined' && (() => { try { const lv = Learn.robotLevel(t, seat); return lv && lv.heuristic; } catch (e) { return false; } })()))) return card;
  const e = botEndgame(t, seat, card);
  if (e) return e !== card ? R('endSim', e) : card;
  if (OFF('roll')) return card;
  // (a failure here must not stop a server table: the alarm would retry the same position forever)
  const why = botWhy;
  let r = null;
  try { r = botRollout(t, seat, card, endGave && !!(globalThis.END_ROLLFB != null ? +globalThis.END_ROLLFB : END_ROLLFB)); } catch (err) { r = null; }
  botWhy = why; // (the rollouts' simulated cards set it too)
  return r && r !== card && legalPlays(t.hands, t.play, t.contract, seat).includes(r) ? R('roll', r) : card;
}
// (round 19) Rollouts: a lead after the first trick (declarer's suit choice, a defender's switch) with more cards left
// than the endgame search takes, at a server table (not in the page, whose robots solve double dummy, and not for
// Beginner). Deal the unseen cards ROLL_K times (as the endgame does: suits shown out of, the layouts that fit the
// auction best first), play the heuristic's card and the card of the next best suit by the fitted weights (ROLL_NC
// candidates) in each layout, the rest of the hand by the heuristic for all four seats, and lead the other suit if it
// beats the heuristic's card by more than ROLL_M IMPs a layout on average (ROLL_MD for the defenders). Within ROLL_CARDS
// heuristic cards (about 8 microseconds each in Node), fewer layouts with more cards left; under 2 layouts, none.
// Measured with tests/r19-stim.js (server budget, endgame search on) and against double-dummy-sampling opponents
// (tests/r19-vsdd.js). BOT_OFF roll: off; rolldecl / rolldef: one side. The budget is set
// for the free plan's ~10 ms of CPU a request: in a cold Node process, botPlay at these leads p95 ~4 ms. With 300
// cards the gain was three times larger (declarer +0.24 IMPs a board, defenders +0.15) but p95 ~11 ms, max 25 ms.
// ROLL_FIXED: the features and auction limits, ROLL_LAY: dealing and scoring one layout of the pool (in heuristic cards).
// ROLL_WARM: tries in a new isolate that only warm the code.
// (round 22) ROLL_CARDS 150 -> 200 (2 layouts at every lead with 8-12 cards; 150: only at 8 cards): declarer +0.13 to +0.17 IMPs
// a board against 150 (tests/r19-stim.js); 250 or 225 (any K) no better than 200, 300 +0.04 more but p95 over 5 ms.
// Cold Node process, rollout leads (tests/r22-rollcpu.mjs): p95 ~3.7 ms (150: ~2.5). ROLL_RAMP: after the warm-up
// tries, the budget rises from ROLL_COLD to ROLL_CARDS over this many tries (the first full-budget tries in an isolate
// cost about twice the later ones).
// (round 23) src/warm.js now plays 4 boards' rollout leads at full budget when the isolate starts (ROLL_WARMUP: not
// counted), so ROLL_WARM and ROLL_RAMP are 0: full rollouts from an isolate's first try. tests/r23-warmcmp.mjs, 12 seeds
// x 30 boards, fresh processes, min of 3: rollout leads p95 ~3.0 ms, max ~6 ms, 0 over 10 (6 / 24 with the old warm-up: p95 ~3.4).
// (round 29) ROLL_DD: a play-out stops at the first trick with ROLL_DD cards left in each hand and the rest is solved double
// dummy (claimSolver, all four hands of the layout; up to ROLL_DDN nodes a solve and ROLL_DDT a decision, past them the
// heuristic plays it out). With 5 cards a solve costs ~300 nodes (~50 microseconds, ROLL_DDC = 6 heuristic cards in the
// budget) instead of ~19 heuristic cards, and the last tricks are played as the robots' endgame search plays them.
// The CPU saved buys a third candidate suit (ROLL_NC 2 -> 3) and ROLL_CARDS 200 -> 300 (2-3 layouts; 12-card leads too).
// tests/r19-stim.js against main's settings, 5,000 boards a seed, IMPs a board: declarer +0.27 / +0.16 / +0.33 (+-0.05),
// defenders +0.03 / +0.08 (+-0.04); tests/heurstim.js END=1 vs main: declarer +0.27 +- 0.05, defenders +0.07 +- 0.04;
// against DD-sampling opponents (tests/r19-vsdd.js): see HANDOFF-r29-roll29.md. Without the solve (ROLL_DD 0) the same
// NC 3 / 300 cards gain only +0.07 (declarer, first seed: the solve is most of the gain); ROLL_DD 4 (cheaper) +0.12, 6 costs ~1200 nodes a solve. Main-thread CPU at
// rollout leads (tests/r23-warmcmp.mjs CPU=thread): p95 1.6 -> 2.5 ms, max 2.3 -> 4.0 ms; all robot steps (perfsim
// WARM=1 CPU=thread) p95 ~2.6 ms, 0 over 10 ms.
// (round 31 roll31) With the CPU round 30 freed (no __name wrappers, faster heuristic and engine), declarer's leads use
// 6 layouts (ROLL_K) within 600 cards (ROLL_CARDS) from a pool of 64 (ROLL_POOL). tests/r19-stim.js vs K 3 / 300 / 32,
// declarer IMPs a board: K 4/400/64 +0.049 +- 0.026; K 5/500/64 +0.088 +- 0.030, +0.087 +- 0.027 (s31a 8k, s31b 10k);
// K 5/500/32 +0.064 +- 0.029; K 6/600/64 +0.154 +- 0.031, +0.109 +- 0.029; K 7/700/64 +0.125 +- 0.032 (s31a), but
// per-step CPU p99 ~5 ms and max 8-11 ms (tests/perfsim.mjs WARM=1 CPU=thread): too close to the 10 ms limit.
// Not better: another card of the heuristic's suit as a candidate (-0.008 +- 0.025), ROLL_DD 6 (+0.031 +- 0.034 at
// ~+80% rollout CPU), follow rollouts at 500 cards (ROLL_CARDSF: +0.007 +- 0.010). See HANDOFF-r31-roll31.md.
// (round 32 dec32) ROLL_K 6 -> 10 with ROLL_CARDS kept at 600: K only caps the layouts where the card budget allows more
// (8-10 cards left: 12-card leads still get 5 layouts), so the dearest decision costs the same. tests/r19-stim.js SIDE=decl
// vs K 6, IMPs a board: +0.032 +- 0.018 (d32c 8k), +0.027 +- 0.016 (d32d 10k), +0.036 +- 0.017 (d32e 10k); tricks +0.009
// +- 0.004. K 8: +0.033 +- 0.016 (d32c). Flat or worse: margin ROLL_M 0.25, ROLL_NC 4, third-hand follow rollouts
// (ROLL_FPOS 12), trick-1 follow rollouts at the follows' 300 cards (ROLL_CARDS1 below). See HANDOFF-r32-dec32.md.
// (round 39 roll39) ROLL_CARDS 600 -> 800 (12-card leads 5 -> 7 layouts, 10-11 cards up to K). tests/r32-stim.js NEWEXP=end
// OLDEXP=end SIDE=decl vs 600, IMPs a board (tricks): +0.033 +- 0.024 (s39a 6k), +0.039 +- 0.019 (s39b 10k), +0.016 +- 0.019
// (s39c 10k), pooled ~+0.029 +- 0.011 (+0.006 +- 0.003). 1000: +0.022 +- 0.028 and r32-alarmcpu max up to 8.3 ms (busy machine): no.
// Fewer candidates for more layouts (ROLL_NC 2, K 14): -0.030 +- 0.038. See HANDOFF-r39-roll39.md.
const ROLL_K = 10, ROLL_CARDS = 800, ROLL_POOL = 64, ROLL_NC = 3, ROLL_M = 0.5, ROLL_MD = 0;
// (round 29 defroll29) The defenders' switches (two hidden hands, declarer's among them) gain from more layouts: ROLL_KD 5
// layouts within ROLL_CARDSD 500 cards from a pool of ROLL_POOLD 64 (declarer's leads keep K 3 / 300 / 32). tests/r19-stim.js
// SIDE=def against 3 / 300 / 32: +0.058 / +0.083 / +0.055 / +0.065 IMPs a board (+- 0.023, 4 seeds of 8-10k boards; pool 32:
// +0.06 / +0.06 / +0.03). No better: 7 layouts / 700 cards, 10 / 1000, margin ROLL_MD 0.5 or 1, all four suits as candidates
// (NC 4: -0.06), adding partner's opening-lead suit or dummy's shortest suit (rarely not already a candidate), DD finish
// from 4 or 6 cards (ROLL_DDD 4: -0.04, 6: -0.02). Rollout CPU (r23-warmcmp CPU=thread): p95 1.7 -> 2.3 ms, max 2.9 -> 4.0.
// Test knobs (defenders only): ROLL_KD, ROLL_CARDSD, ROLL_POOLD, ROLL_NCD, ROLL_DDD.
// (round 39 roll39) ROLL_KD 5 -> 7, ROLL_CARDSD 500 -> 700. tests/r32-stim.js NEWEXP=end OLDEXP=end SIDE=def vs 5 / 500, IMPs a
// board: +0.032 +- 0.025 (s39a 6k), +0.022 +- 0.019 (s39b 10k), +0.041 +- 0.018 (s39c 10k), pooled ~+0.032 +- 0.012 (tricks
// +0.009 +- 0.002); r32-alarmcpu p95 / max unchanged. KD 8 with 2 candidates (ROLL_NCD 2): -0.010 +- 0.030.
// (round 42 budget42) ROLL_KD 7 -> 9, ROLL_CARDSD 700 -> 900, paid for by round 41's CPU cuts. tests/r32-stim.js NEWEXP=end
// OLDEXP=end SIDE=def vs 7 / 700, IMPs a board: +0.034 +- 0.017 (b42d 10k), +0.035 +- 0.016 (b42e 10k), +0.024 +- 0.015
// (b42f 10k), pooled +0.031 +- 0.009 (tricks +0.006 +- 0.002); tests/r19-vsdd.js def K 12 (DD declarers): -0.005 +- 0.031
// (2k, flat). r32-alarmcpu p95 below round 40's (0a8a511); max the same on ac1, +0.8 ms on ac2 (first board; over8 the same).
// Not chosen: END_NODES 40000 (p95 +5% over round 40, declarer +0.012, defenders 0), ROLL_CARDS 900 (+0.008 +- 0.012).
const ROLL_KD = 9, ROLL_CARDSD = 900, ROLL_POOLD = 64;
// (round 32 sw32) The defenders' rollouts carry almost no double-dummy signal (tests/r32-swdiag.js: their changes are neutral in
// DD tricks; even heuristic play-outs on the real layout recover only ~1/4 of what the best of the three candidates would),
// so a candidate's rollout value now adds the fitted switch weights' score against the heuristic's card as a prior:
// ROLL_PRIOR IMPs a layout per unit of score (bpDot with BOT_SWITCH_W; NT / suit contracts), and the margin ROLL_MD 2 -> 0
// IMPs a layout. tests/r19-stim.js SIDE=def against main, 10,000 boards a seed, IMPs a board (tricks a board):
// sw32h +0.048 +- 0.020 (+0.021 +- 0.005), sw32i +0.057 +- 0.021 (+0.024 +- 0.005), sw32j +0.091 +- 0.020 (+0.024 +- 0.005),
// pooled +0.065 +- 0.012 (+0.023 +- 0.003); sw32g (before round 32 perf34) +0.074 +- 0.021. Margin 0 without the prior: -0.026 /
// -0.046 (+- 0.025); the prior with margin 2: -0.031 / +0.026 (+- 0.017).
// Prior 1 / 2 (NT / suit): +0.077 (sw32f), +0.071 (sw32g); 2 / 4: +0.061 (sw32f, +- 0.025-0.030).
// Not better: double dummy straight after each candidate at 8-card leads (3 layouts, ~18k nodes a call: -0.011 +- 0.014),
// DD finish from 6 cards. No CPU cost (a few dot products). Test knobs: ROLL_PRN, ROLL_PRS (0: off), ROLL_MD.
const ROLL_PRIOR = { N: 1, S: 1 };
// (round 39 leak39) ROLL_PRD: the same prior for declarer's leads (the fitted lead weights' score, IMPs a layout a unit; 0: off).
// tests/r39-leakmap.js: declarer's rollout changes lose double-dummy tricks against the heuristic's card. See HANDOFF-r39-leak39.md.
const ROLL_PRD = 0;
// (round 42 cand42) ROLL_CX: extra candidates for declarer's leads, added while the card budget still pays for ROLL_CXK
// layouts with them (8-9 cards left): h = the other end of the heuristic's suit (its top card for a low one, its lowest
// for a high one; not when the two are equals), s = the fourth suit's card. '': off. tests/r39-leakmap.js CDBG=1: the
// auction-aware SD-best card is among the 3 candidates in 75% of declarer's fixable lead leaks (low vs honour in a tried
// suit 0.039, fourth suit 0.007 of 0.19 tricks/board). tests/r32-stim.js SIDE=decl NEWEXP=end OLDEXP=end vs main, IMPs a
// board (tricks): CXK 8 +0.031 +- 0.017 (+0.010, c42a 5k), +0.033 +- 0.015 (+0.008, c42b 6k), +0.015 +- 0.014 (+0.003,
// c42c 6k), pooled ~+0.025 +- 0.009 (+0.006 +- 0.002); r19-vsdd decl +0.009 +- 0.028, -0.017 +- 0.036 (c42v, c42w 1200). CXK 6: +0.039 +- 0.029, +0.013 +- 0.027. CXK 10 (no layout
// lost, 8 cards only): +0.019 +- 0.013, +0.002 +- 0.007. r32-alarmcpu unchanged (the card budget bounds it). BOT_OFF rollcx: off.
const ROLL_CX = 'hs', ROLL_CXK = 8;
const ROLL_DD = 5, ROLL_DDN = 4000, ROLL_DDC = 6, ROLL_DDT = 20000;
// (round 30 play30) Following at 8-12 cards left, where tests/r30-defprobe.js found the heuristic's next biggest double-dummy
// losses after the leads: in second hand (ROLL_FPOS '1') the heuristic's card against the lowest, the cheapest card that
// beats the trick so far and the highest (one card of each run of equals, ROLL_NF 3 in all), the same layouts and
// play-outs as the leads (ROLL_KF 5 layouts within ROLL_CARDSF 300 cards, margin ROLL_MF 0.5 IMPs a layout). tests/r19-stim.js
// against main, 6,000 boards a seed: declarer +0.089 / +0.104 / +0.106 (+- 0.025), defenders +0.042 / +0.080 / +0.049
// (+- 0.026). Third hand lost (declarer -0.034, defenders -0.026 +- 0.02): not used; margins 0.25 / 1 no different.
// Discards (the lowest card of each other suit as candidates): flat, removed in round 39 (see HANDOFF-r30-play30.md).
// BOT_OFF rollfol: off. ROLL_FSIDE: 'd' declarer, 'f' defenders (test knob).
const ROLL_CARDSF = 300, ROLL_KF = 5, ROLL_MF = 0.5;
// (round 32 dec32) Dummy's card at trick 1 (second hand, 13 cards: the only follow with 13 cards left, since the leads
// come after the opening lead) the same way, within ROLL_CARDS1 = 600 cards (as a lead's budget, so no dearer than the
// dearest lead; 4-5 layouts). tests/r19-stim.js SIDE=decl against none, IMPs a board: +0.036 +- 0.020 (d32k 8k),
// +0.020 +- 0.020 (d32l 10k), +0.062 +- 0.019 (d32m 10k); tricks +0.013 / +0.005 / +0.020 (+- 0.005). At the follows'
// 300 cards (2 layouts): +0.003 +- 0.030 (d32a); at 400: +0.004 +- 0.019 (d32l). ROLL_MAXLEFT 12: off.
const ROLL_CARDS1 = 600;
// (round 30 play30) The layouts of the rollouts and of the endgame search (botEndgame, endPool) are dealt at random and
// the best fits to the auction kept; now a layout in which the hidden opening leader would not have led that card by
// the robots' lead convention (js/leads.js leadCards; the page's DD sampler checks a similar table, ddplay.js ddLeadCards) costs ROLL_LPEN /
// ROLL_ELPEN misfit points (an HCP outside the shown range costs 1, a card of length 2). tests/r19-stim.js against
// none, 6,000 boards a seed (pf11, pf12, pf13, pf14, pf18, pf19): declarer +0.053 / +0.025 / +0.098 / -0.003 / +0.102 /
// +0.034 (+- 0.037; pooled +0.052 +- 0.015), defenders +0.039 / +0.015 / +0.003 / +0.027 / -0.002 / +0.023 (+- 0.022;
// pooled +0.018 +- 0.009). Endgame part alone: declarer ~+0.012 +- 0.007; 6 points instead of 3: no better (pf15).
const ROLL_LPEN = 3, ROLL_ELPEN = 3;
// (round 32 roll3rd38) Declarer's third hand (partner led, second hand played; 8-12 cards left) by the same follow
// rollouts (the heuristic's card, the lowest, the cheapest winner), declaring side only (ROLL_THIRD; 0: off), within
// ROLL_CARDS3 = 600 cards (a lead's budget), up to ROLL_K3 8 layouts, margin ROLL_M3 1.5 IMPs a layout (only clear
// changes: the changes are double-dummy-worse on average, tests/r32-stim.js leak). tests/r32-stim.js SIDE=decl against
// main, 10,000 boards a seed, IMPs a board: r3c +0.036 +- 0.015, r3d +0.009 +- 0.014, r3e +0.045 +- 0.016, r3f -0.003 +- 0.017,
// r3g +0.020 +- 0.015, r3h +0.024 +- 0.016 (pooled +0.022 +- 0.006; without r3c, where the margin was picked, +0.019 +- 0.007); tricks +0.004 +- 0.001. Margin 0.5 (the follows'): flat (K 5: -0.006 / -0.012, K 8:
// +0.008 / +0.013 / -0.020, +- 0.020). CPU (tests/r32-alarmcpu.mjs): no invocation over 8 ms.
const ROLL_THIRD = 1, ROLL_CARDS3 = 600, ROLL_K3 = 8, ROLL_M3 = 1.5;
// (round 40 dsr40) Declarer's discards and ruffs at 8-12 cards left (no rollout covered them; tests/r39-leakmap.js: ~0.07
// tricks/board lost against DD, ~0.03 SD-visible) by the same follow rollouts: candidates the heuristic's card, the
// cheapest winning ruff, the lowest trump and the lowest card of each other suit (ROLL_NV 4 in all), within ROLL_CARDSV
// cards, up to ROLL_KV layouts, margin ROLL_MV IMPs a layout. ROLL_VSEL: n NT discards, s suit discards, r suit contracts holding a trump.
// tests/r32-stim.js SIDE=decl NEWEXP=end,rollvoid OLDEXP=end, IMPs a board (tricks): NT discards only, 8 layouts in 600
// cards: +0.038 +- 0.016 (+0.010 +- 0.004, v40b 4k), +0.030 +- 0.013 (+0.009 +- 0.003, v40c 6k); all three kinds, 5 layouts
// in 400 cards: +0.011 +- 0.027 (+0.003 +- 0.006, v40a 3k); suit discards added to NT: +0.006 +- 0.005 (18 of 4k boards changed, v40f).
// tests/r19-vsdd.js decl (DD-sampling defenders), NT discards: +0.051 +- 0.017 (+0.011 +- 0.004, v40e 2k). tests/r32-alarmcpu.mjs: p95 4.26 -> 4.19 ms, max 6.98 -> 7.60, none
// over 8. ROLL_VOID 0: off (BOT_EXP 'rollvoid': on, tests).
const ROLL_VOID = 1, ROLL_VSEL = 'n', ROLL_NV = 4, ROLL_CARDSV = 600, ROLL_KV = 8, ROLL_MV = 0.5, ROLL_VMAX = 12;
// (round 41 ntd41) NT discards: keep guards and long cards. A suit is kept (not discarded from, unless every suit is) when
// DISC_KEEP holds g: the declaring side's guard (K x, Q x x: as many cards under the top as unseen cards above it, 1-2 of
// them, partner no guard of its own, the opponents 2+ more cards); G: a defender's guard, dummy holding 3+; l: the
// declaring side's running suit (3+ cards, longer than partner's and than the longer opponent's share (half, rounded up), and the
// side's masters as many as that share); b: the short hand's spot under partner's long suit (partner 4+, the side's top within one).
// r: the NT discard rollout (ROLL_VOID) drops the candidates of kept suits too. '' off (BOT_EXP 'ntkeep': 'glr', 'ntk<mode>': that mode, tests).
// Measured (declarer side): tests/r41-keepeval.js, the changed decisions solved DD and over 16 SD layouts, per board: lr
// DD +0.0040 +- 0.0016, SD +0.0046 +- 0.0016 (keep41), DD +0.0027 +- 0.0019, SD +0.0007 +- 0.0017 (keep41b); g alone
// about 0 (rare). tests/r32-stim.js SIDE=decl NEWEXP=end,ntklr OLDEXP=end: +0.007 +- 0.012 IMPs (+0.001 +- 0.003 tricks,
// n41b 6k), +0.003 +- 0.013 (+0.004 +- 0.004, n41c 4k); tests/r19-vsdd.js decl (v41b 2k): +0.010 +- 0.019 IMPs (+0.005 +- 0.007 tricks). G
// (defenders): flat (+0.006 +- 0.017, 2k). An earlier long-suit test (count only, no masters) was DD-worse. lr on: positive on
// every measure (pooled DD about +0.0034 +- 0.0012 per board, 6 better / 0 worse), CPU unchanged.
const DISC_KEEP = 'lr';
const discKeepM = () => { if (globalThis.DISC_KEEP != null) return String(globalThis.DISC_KEEP);
  const e = globalThis.BOT_EXP; if (e) for (const k of e) if (k.startsWith('ntk')) return k === 'ntkeep' ? 'glr' : k.slice(3); // ('ntkgl': mode gl)
  return DISC_KEEP; };
// mine, mate (the declaring side's partner; [] for a defender), un (the cards the chooser can't see): ranks, highest first
function bpKeepSuit(m, decl, mine, mate, un, dmN) {
  const n = mine.length; if (!n) return false;
  const above = r => { let k = 0; for (let i = 0; i < un.length; i++) if (un[i] > r) k++; return k; };
  if (n >= 2 && (decl ? m.includes('g') : m.includes('G') && dmN >= 3)) {
    const unA = above(mine[0]);
    if (unA >= 1 && unA <= 2 && unA === n - 1 && un.length - unA >= 2 && !(mate.length && above(mate[0]) < mate.length)) return true;
  }
  if (!decl) return false;
  const sideA = above(Math.max(mine[0], mate.length ? mate[0] : -1));
  if (m.includes('l') && n >= 3 && n > mate.length && n > Math.ceil(un.length / 2) && !sideA) { // running: the side's masters
    let k = 0; const t = un.length ? un[0] : -1; for (let i = 0; i < n; i++) if (mine[i] > t) k++; for (let i = 0; i < mate.length; i++) if (mate[i] > t) k++;
    if (k >= Math.ceil(un.length / 2)) return true;
  }
  if (m.includes('b') && n >= 2 && mate.length >= 4 && mate.length > n && sideA <= 1 && mine[n - 2] > mate[mate.length - 1]) return true;
  return false;
}
const rollThird = (onDecl, pos) => pos === 2 && onDecl && !OFF('rollfol') && !!(globalThis.ROLL_THIRD != null ? +globalThis.ROLL_THIRD : ROLL_THIRD);
const rollFolOn = (onDecl, pos) => rollThird(onDecl, pos) || !OFF('rollfol') && String(globalThis.ROLL_FPOS || '1').includes(String(pos)) && String(globalThis.ROLL_FSIDE || 'df').includes(onDecl ? 'd' : 'f');
const ROLL_FIXED = 12, ROLL_LAY = 1, ROLL_WARM = 0, ROLL_RAMP = 0, ROLL_COLD = 150;
let botRollStats = { calls: 0, cards: 0, changed: 0, ms: 0, max: 0, tries: 0 };
const bpNow = () => typeof performance !== 'undefined' ? performance.now() : Date.now();
// A random layout of the two hidden hands (botRollout, botEndgame): cards of a suit one hand has shown out of go to
// the other, the rest at random. The split of the pool into those is the same for every deal, so it is made once
// (speed; the same hands, in the same order, from the same calls of rand). Returns deal1(): new arrays each time, or null.
function bpDealer(pool, out, hidden, n0, n1, rand) {
  const F0 = [], F1 = [], FR = [], o0 = out[hidden[0]], o1 = out[hidden[1]], k0 = hidden[0], k1 = hidden[1];
  for (let i = 0; i < pool.length; i++) { const x = pool[i]; if (o0.has(x[0])) F1.push(x); else if (o1.has(x[0])) F0.push(x); else FR.push(x); }
  const free = FR.slice(); // (scratch)
  return () => {
    if (F0.length > n0 || F1.length > n1) return null;
    for (let i = 0; i < FR.length; i++) free[i] = FR[i];
    for (let i = free.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const z = free[i]; free[i] = free[j]; free[j] = z; }
    const h0 = F0.slice(), h1 = F1.slice();
    let i = 0; for (; i < free.length && h0.length < n0; i++) h0.push(free[i]);
    for (; i < free.length; i++) h1.push(free[i]);
    const o = {}; o[k0] = h0; o[k1] = h1; return o; // (= { [hidden[0]]: h0, [hidden[1]]: h1 }, faster)
  };
}
function botRollout(t, seat, rc, fb) { // fb: the endgame search gave up on its budget (END_ROLLFB)
  if (t.local) return null;
  const play = t.play, c = t.contract, hands = t.hands;
  if (!play.tricks.length) return null; // after the opening lead only
  const tr0 = currentTrick(play), pos = tr0 ? tr0.cards.length : 0;
  const my = remainingHand(hands, play, seat), left = my.length;
  if (left <= END_TRICKS && !(fb && left > ROLL_DD) || left > (+globalThis.ROLL_MAXLEFT || 13)) return null; // (13: dummy's card at trick 1, round 32)
  const decl = c.declarer, dummy = partnerOf(decl), onDecl = sameSide(seat, decl);
  if (OFF(onDecl ? 'rolldecl' : 'rolldef')) return null;
  let cands, prior = null; const xc = [];
  const vd = !!pos && onDecl && left <= ROLL_VMAX && !my.some(x => x[0] === tr0.cards[0].card[0]) && !OFF('rollfol') && (EXP('rollvoid') || !!(globalThis.ROLL_VOID != null ? +globalThis.ROLL_VOID : ROLL_VOID))
    && String(globalThis.ROLL_VSEL || ROLL_VSEL).includes(c.strain === 'N' ? 'n' : my.some(x => x[0] === c.strain) ? 'r' : 's');
  if (pos && vd) { // (round 40) declarer's discard or ruff: the heuristic's card against the cheapest ruff that wins, the
    // lowest trump and the lowest card of each other suit (ROLL_NV in all)
    const tt = tr0.cards, tp = c.strain !== 'N' ? c.strain : null, led = tt[0].card[0];
    let w = tt[0]; for (const pc of tt) if (pc.card[0] === w.card[0] ? rankOf(pc.card) > rankOf(w.card) : (tp && pc.card[0] === tp)) w = pc;
    const lo = a => a.reduce((x, y) => rankOf(y) < rankOf(x) ? y : x), tr = tp ? my.filter(x => x[0] === tp) : [];
    const win = tr.filter(x => w.card[0] !== tp || rankOf(x) > rankOf(w.card)), oc = [];
    if (win.length) oc.push(lo(win));
    if (tr.length) oc.push(lo(tr));
    for (const su of SUITS) if (su !== tp && su !== led) { const xs = my.filter(x => x[0] === su); if (xs.length) oc.push(lo(xs)); }
    cands = [rc]; const nv = +globalThis.ROLL_NV || ROLL_NV, dk = !tp && discKeepM();
    if (dk && dk.includes('r')) { // (round 41) drop the kept suits' candidates (DISC_KEEP)
      const mate = remainingHand(hands, play, partnerOf(seat)), opp = remainingHand(hands, play, nextSeat(seat)).concat(remainingHand(hands, play, partnerOf(nextSeat(seat))));
      const rk = (arr, s) => arr.filter(x => x[0] === s).map(rankOf).sort((a, b) => b - a);
      for (let i = oc.length - 1; i >= 0; i--) { const s = oc[i][0]; if (bpKeepSuit(dk, true, rk(my, s), rk(mate, s), rk(opp, s), 0)) oc.splice(i, 1); }
    }
    for (const x of oc) if (!cands.includes(x) && !(x[0] === rc[0] && x[0] !== tp) && cands.length < nv) cands.push(x);
  } else if (pos) { // (round 30) following: the heuristic's card against the lowest, the cheapest winner and the highest
    const led = tr0.cards[0].card[0], fs = my.filter(x => x[0] === led);
    if (fs.length < 2 || !rollFolOn(onDecl, pos)) return null;
    const gone = new Set(), cl = []; for (const tr of play.tricks) if (tr.cards.length === 4) for (const pc of tr.cards) gone.add(pc.card); // (completed tricks only: a card on the table splits a run)
    for (const x of fs.slice().sort((a, b) => rankOf(a) - rankOf(b))) { // one card of each run of equals
      const y = cl[cl.length - 1]; let eq = !!y;
      for (let r = rankOf(y || x) + 1; eq && r < rankOf(x); r++) if (!gone.has(led + RANKS[r])) eq = false;
      if (eq) { if (x === rc) cl[cl.length - 1] = rc; } else cl.push(x);
    }
    if (cl.length < 2) return null;
    const beat = cl.find(x => { const tt = tr0.cards; let w = tt[0]; for (const pc of tt) if (pc.card[0] === w.card[0] ? rankOf(pc.card) > rankOf(w.card) : (c.strain !== 'N' && pc.card[0] === c.strain)) w = pc; return w.card[0] === led ? rankOf(x) > rankOf(w.card) : false; });
    cands = [rc];
    for (const x of [cl[0], beat, cl[cl.length - 1]]) if (x && !cands.includes(x) && cands.length < (+globalThis.ROLL_NF || 3)) cands.push(x);
  } else {
  const kind = onDecl ? 'lead' : 'switch', st = bpStash;
  // (= botPlayH(t, seat, kind) when botPlay's own botPlayH call was the last one, which kept them: speed). Only botPlay may
  // call botRollout: called on its own after t changed with no botPlayH call between, it would reuse stale features.
  const F = st && st.id === bpCalls && st.t === t && st.seat === seat ? (st.kind === kind ? st.make() : null) : botPlayH(t, seat, kind);
  if (!F || !F.opts) return null;
  // the heuristic's card and the next best suits by the fitted weights (ROLL_NC candidates in all)
  const W = (onDecl ? BOT_DLEAD_W : BOT_SWITCH_W)[F.group];
  const others = F.opts.filter(o => suitOf(o.card) !== suitOf(rc)).map(o => ({ card: o.card, v: W ? bpDot(o.f, W) : 0 })).sort((a, b) => b.v - a.v);
  const nc = onDecl ? (+globalThis.ROLL_NC || ROLL_NC) : (+globalThis.ROLL_NCD || +globalThis.ROLL_NC || ROLL_NC);
  cands = [rc, ...others.slice(0, nc - 1).map(o => o.card)];
  const cx = onDecl && !OFF('rollcx') ? String(globalThis.ROLL_CX != null ? globalThis.ROLL_CX : ROLL_CX) : ''; // (BOT_OFF rollcx: off)
  if (cx) {
    if (cx.includes('h')) {
      const ms = my.filter(x => x[0] === rc[0]).sort((a, b) => rankOf(b) - rankOf(a));
      const alt = ms.length > 1 ? (ms[0] === rc ? ms[ms.length - 1] : ms[0]) : null;
      if (alt) { // (not when the two cards are equals: every rank between them is ours or gone)
        const ours = new Set([...my, ...remainingHand(hands, play, partnerOf(seat))]); for (const tr of play.tricks) for (const pc of tr.cards) ours.add(pc.card);
        let eq = true; const a = Math.min(rankOf(alt), rankOf(rc)), b = Math.max(rankOf(alt), rankOf(rc));
        for (let r = a + 1; eq && r < b; r++) if (!ours.has(rc[0] + RANKS[r])) eq = false;
        if (!eq) xc.push(alt);
      }
    }
    if (cx.includes('s')) for (const o of others.slice(nc - 1)) xc.push(o.card);
  }
  if (globalThis.ROLL_CDBG) globalThis.ROLL_CLAST = { cands: cands.slice(), opts: [rc, ...others.map(o => o.card)] }; // (test: tests/r39-leakmap.js CDBG=1)
  { const kp = c.strain === 'N' ? globalThis.ROLL_PRN : globalThis.ROLL_PRS, lam = onDecl ? +(globalThis.ROLL_PRD || ROLL_PRD) : kp != null ? +kp : ROLL_PRIOR[c.strain === 'N' ? 'N' : 'S']; // (round 32) the fitted weights' score as a prior, lam IMPs a layout a unit
    if (lam && W) { const o0 = F.opts.find(o => suitOf(o.card) === suitOf(rc)), v0 = o0 ? bpDot(o0.f, W) : 0; prior = cands.map((x, i) => i ? lam * (others[i - 1].v - v0) : 0); } }
  }
  if (cands.length < 2) return null;
  const visible = new Set([seat, dummy]); if (onDecl) visible.add(decl);
  const hidden = SEATS.filter(s => !visible.has(s));
  if (hidden.length !== 2) return null;
  const rem = {}; for (const s of SEATS) rem[s] = remainingHand(hands, play, s);
  const pool = [...rem[hidden[0]], ...rem[hidden[1]]].sort();
  const out = { [hidden[0]]: new Set(), [hidden[1]]: new Set() };
  for (const x of play.tricks) for (const pc of x.cards.slice(1)) if (pc.card[0] !== x.cards[0].card[0] && out[pc.seat]) out[pc.seat].add(x.cards[0].card[0]);
  const n0 = rem[hidden[0]].length, n1 = rem[hidden[1]].length;
  const rand = seededRand('roll:' + seat + ':' + SEATS.map(s => visible.has(s) ? rem[s].join('') : '').join('|') + ':' + pool.join('') + ':' + play.tricks.map(x => x.cards.map(pc => pc.card).join('')).join(''));
  const deal1 = bpDealer(pool, out, hidden, n0, n1, rand);
  // The budget, in heuristic cards, covers all the work: the auction limits and the pool of layouts as well as the
  // play-outs. In a new isolate the code is cold (several times slower): its first ROLL_WARM tries only play out the
  // heuristic's card in one layout (fewer than 48 cards), to warm the code, and keep the heuristic's card.
  const nw = globalThis.ROLL_WARM != null ? +globalThis.ROLL_WARM : ROLL_WARM, wu = !!globalThis.ROLL_WARMUP, tr = wu ? 1e9 : botRollStats.tries++, warm = tr < nw;
  const ramp = globalThis.ROLL_RAMP != null ? +globalThis.ROLL_RAMP : ROLL_RAMP, full = (vd && (+globalThis.ROLL_CARDSV || ROLL_CARDSV)) || (pos && left === 13 && (+globalThis.ROLL_CARDS1 || ROLL_CARDS1)) || (rollThird(onDecl, pos) && (+globalThis.ROLL_CARDS3 || ROLL_CARDS3)) || (pos && (+globalThis.ROLL_CARDSF || ROLL_CARDSF)) || (!onDecl && (+globalThis.ROLL_CARDSD || ROLL_CARDSD)) || +globalThis.ROLL_CARDS || ROLL_CARDS;
  const budget = Math.round(full <= ROLL_COLD || tr - nw >= ramp ? full : ROLL_COLD + (full - ROLL_COLD) * Math.max(0, tr - nw) / ramp) - ROLL_FIXED;
  const E = rollE(onDecl);
  let per = cands.length * (E > 0 && E < left ? 4 * (left - E) - 1 - pos + (+globalThis.ROLL_DDC || ROLL_DDC) : 4 * left - 1 - pos), lay = ROLL_LAY;
  let K = warm ? 1 : Math.min((vd && (+globalThis.ROLL_KV || ROLL_KV)) || (rollThird(onDecl, pos) && (+globalThis.ROLL_K3 || ROLL_K3)) || (pos && (+globalThis.ROLL_KF || ROLL_KF)) || (!onDecl && (+globalThis.ROLL_KD || ROLL_KD)) || +globalThis.ROLL_K || ROLL_K, Math.floor(budget / (per + lay)));
  if (xc.length && !warm) { // ROLL_CX: the extra candidates while the budget still pays for ROLL_CXK layouts
    const pc = per / cands.length, kx = Math.min(K, +globalThis.ROLL_CXK || ROLL_CXK); // (pc: cards a candidate's play-out)
    for (const x of xc) { const k2 = Math.floor(budget / ((cands.length + 1) * pc + lay)); if (!cands.includes(x) && k2 >= kx) { cands.push(x); if (prior) prior.push(0); per = pc * cands.length; K = Math.min(K, k2); } }
    if (globalThis.ROLL_CDBG && globalThis.ROLL_CLAST) globalThis.ROLL_CLAST.cands = cands.slice();
  }
  if (K < (warm ? 1 : 2)) return null;
  // the layouts that fit what each hidden hand's calls showed best first (as botEndgame's eauc), as many as the budget
  // leaves room for (up to ROLL_POOL)
  // (round 36 infer36) ROLL_PMIN: at least this many layouts in the pool, whatever the budget (dealing one costs far less
  // than a play-out; with a tight auction, e.g. a defender's 1NT or long suit, only ~15% of random layouts fit, and the
  // best 10 of 64 held a misfit 64% of the time, of 256 13%: tests/r36-poolfit.js). 0: off. With END_POOL 96 -> 256,
  // tests/r32-stim.js NEWEXP=end, IMPs a board (tricks): defenders +0.132 +- 0.044 (+0.035, i36c 2k), -0.073 +- 0.044
  // (-0.021, i36e 2k), +0.108 +- 0.048 (+0.032, i36f 2.5k), pooled ~+0.06 +- 0.03 (+0.017 +- 0.007); declarer +0.072 +- 0.040
  // (+0.026 +- 0.009, i36c 2.5k), +0.046 +- 0.046 (+0.004, i36d 2k), pooled ~+0.06 +- 0.03. tests/r32-alarmcpu.mjs: p95 3.05 -> 3.07 ms, max 4.57 -> 4.80.
  const pmin = globalThis.ROLL_PMIN != null ? +globalThis.ROLL_PMIN : ROLL_PMIN;
  const P = warm ? 1 : Math.max(K, pmin, Math.min((!onDecl && (+globalThis.ROLL_POOLD || ROLL_POOLD)) || +globalThis.ROLL_POOL || ROLL_POOL, Math.floor((budget - K * per) / lay))), lims = warm ? null : hidden.map(w => endLimits(t.auction || [], w, t.vul));
  const HV = { A: 4, K: 3, Q: 2, J: 1 }, SI = CL_SUIT, base = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  for (const tr of play.tricks) for (const pc of tr.cards) { const j = hidden.indexOf(pc.seat); if (j >= 0) { base[j][4] += HV[pc.card[1]] || 0; base[j][SI[pc.card[0]]]++; } }
  for (const x of pool) { base[1][4] += HV[x[1]] || 0; base[1][SI[x[0]]]++; }
  const pen1 = (lim, pts, l) => {
    let p = 0;
    if (pts < lim.hcpMin) p += lim.hcpMin - pts;
    if (pts > lim.hcpMax) p += pts - lim.hcpMax;
    let short = false;
    for (let i = 0; i < 4; i++) { const su = SUITS[i], n = l[i]; if (n < lim.lenMin[su]) p += 2 * (lim.lenMin[su] - n); if (n > lim.lenMax[su]) p += 2 * (n - lim.lenMax[su]); if (n < 2) short = true; }
    return lim.bal && short ? p + 2 : p;
  };
  let lays = [], pens = [];
  const a0 = [0, 0, 0, 0, 0], a1 = [0, 0, 0, 0, 0];
  const playedBy = { [hidden[0]]: [], [hidden[1]]: [] };
  for (const tr of play.tricks) for (const pc of tr.cards) if (playedBy[pc.seat]) playedBy[pc.seat].push(pc.card);
  // (round 30) a hidden opening leader whose layout would not lead that card by the robots' convention (js/leads.js
  // leadCards: top of a sequence, fourth best ...) costs ROLL_LPEN points of misfit (botEndgame: ROLL_ELPEN)
  const lpen = lims ? (globalThis.ROLL_LPEN != null ? +globalThis.ROLL_LPEN : ROLL_LPEN) : 0, ol = play.tricks[0].cards[0], olj = hidden.indexOf(ol.seat);
  const lc = lpen && olj >= 0 ? leadCards : null;
  let lpm = 0; if (lc) for (const x of playedBy[ol.seat]) if (x[0] === ol.card[0]) lpm |= 1 << rankOf(x); // (the opening leader's played cards of the led suit, a rank mask)
  // (round 41 cpu41) the pool as endPool's suit masks (the same rand() calls, layouts and penalties as the loop below; only
  // the best K layouts are dealt as card arrays: speed). ROLL_POOLOLD: the old loop (test knob)
  if (lims && !globalThis.ROLL_POOLOLD) {
    const ld = lc ? { j: olj, s: SI[ol.card[0]], su: ol.card[0], pm: lpm, poolS: 0, card: ol.card, strain: c.strain, pen: lpen } : null;
    if (ld) for (const x of pool) if (x[0] === ld.su) ld.poolS |= 1 << rankOf(x);
    const r = endPool(pool, out, hidden, n0, n1, rand, P, base, lims, ld, true);
    if (!r) return null;
    const ks = r.lays.length > K ? r.lays.slice(0, K) : r.lays;
    for (let i = 0; i < ks.length; i++) lays.push(r.hands(ks[i]));
  } else for (let k = 0; k < P; k++) {
    const h = deal1(); if (!h) return null;
    for (let i = 0; i < 5; i++) { a0[i] = base[0][i]; a1[i] = base[1][i]; }
    { const hh = h[hidden[0]]; for (let q = 0; q < hh.length; q++) { const x = hh[q], v = HV[x[1]] || 0, i = SI[x[0]]; a0[4] += v; a0[i]++; a1[4] -= v; a1[i]--; } }
    let pn = lims ? pen1(lims[0], a0[4], a0) + pen1(lims[1], a1[4], a1) : 0;
    if (lc) { const su = ol.card[0], f = h[ol.seat]; let m = lpm; for (let q = 0; q < f.length; q++) if (f[q][0] === su) m |= 1 << rankOf(f[q]); if (!bpLeadOk(m, c.strain, ol.card)) pn += lpen; } // (= !lc(playedBy[ol.seat].concat(h[ol.seat]), c.strain).includes(ol.card))
    lays.push(h); pens.push(pn);
  }
  if (pens.length) lays = lays.map((h, i) => i).sort((a, b) => pens[a] - pens[b]).slice(0, K).map(i => lays[i]);
  const M = vd ? (globalThis.ROLL_MV != null ? +globalThis.ROLL_MV : ROLL_MV) : rollThird(onDecl, pos) ? (globalThis.ROLL_M3 != null ? +globalThis.ROLL_M3 : ROLL_M3) : pos ? (globalThis.ROLL_MF != null ? +globalThis.ROLL_MF : ROLL_MF) : onDecl ? (globalThis.ROLL_M != null ? +globalThis.ROLL_M : ROLL_M) : (globalThis.ROLL_MD != null ? +globalThis.ROLL_MD : ROLL_MD);
  if (warm) { rollPick(t, seat, rc, [rc], lays, visible, playedBy, M); return null; }
  return rollPick(t, seat, rc, cands, lays, visible, playedBy, M, prior);
}
// the cards a hand holds when a play-out's double-dummy finish starts
function rollE(onDecl) {
  return !onDecl && globalThis.ROLL_DDD != null ? +globalThis.ROLL_DDD : globalThis.ROLL_DD != null ? +globalThis.ROLL_DD : ROLL_DD;
}
// Plays each candidate in each layout (the hidden hands' whole 13 cards: the cards they played plus the layout's) and
// the rest of the hand by the heuristic for all four seats; the candidate with the best mean IMPs against the
// heuristic's card rc if that is more than M a layout, else rc.
function rollPick(t, seat, rc, cands, lays, visible, playedBy, M, prior = null) {
  const play = t.play, c = t.contract, hands = t.hands, onDecl = sameSide(seat, c.declarer);
  const left = remainingHand(hands, play, seat).length, tr0 = currentTrick(play), pos = tr0 ? tr0.cards.length : 0;
  const wu = !!globalThis.ROLL_WARMUP; // (src/warm.js: not counted)
  if (!wu) botRollStats.calls++;
  const tm0 = bpNow();
  const ri = cands.indexOf(rc);
  const val = cands.map(() => 0);
  const E = rollE(onDecl), ENODES = (!onDecl && +globalThis.ROLL_DDND) || +globalThis.ROLL_DDN || ROLL_DDN, dside = SEATS.indexOf(c.declarer) & 1, tts = {}, ETOT = (!onDecl && +globalThis.ROLL_DDTD) || +globalThis.ROLL_DDT || ROLL_DDT;
  let nd = 0; // (nodes so far)
  for (const h of lays) {
    const H = {}; for (const s of SEATS) H[s] = visible.has(s) ? hands[s] : [...(playedBy[s] || []), ...h[s]];
    const res = cands.map(x => {
      const p2 = { tricks: play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) };
      const t2 = { hands: H, auction: t.auction, contract: c, vul: t.vul, play: p2 };
      applyPlay(p2, c, seat, x);
      let j = 4 * left - 1 - pos, d = -1;
      if (E > 0 && E < left && ETOT - nd >= 200) {
        for (let q = 4 * (left - E) - 1 - pos; q > 0; q--, j--) { const s2 = playTurn(p2, c); applyPlay(p2, c, s2, botPlayH(t2, s2)); }
        const rh = {}; for (const s of SEATS) rh[s] = remainingHand(H, p2, s);
        const S = claimSolver(claimPos({ play: p2, contract: c }, rh), dside, Math.min(ENODES, ETOT - nd), tts), v = S.value();
        nd += S.nodes();
        if (!wu) { botRollStats.nodes = (botRollStats.nodes || 0) + S.nodes(); botRollStats.solves = (botRollStats.solves || 0) + 1; }
        if (v !== null) d = bpTricksWon(p2, c).decl + v; else if (!wu) botRollStats.fails = (botRollStats.fails || 0) + 1;
      }
      if (d < 0) { for (; j > 0; j--) { const s2 = playTurn(p2, c); applyPlay(p2, c, s2, botPlayH(t2, s2)); } d = bpTricksWon(p2, c).decl; }
      if (!wu) botRollStats.cards += 4 * left - 1 - pos - j;
      return (onDecl ? 1 : -1) * scoreContract(c, d, t.vul);
    });
    for (let i = 0; i < cands.length; i++) val[i] += toImps(res[i] - res[ri]);
  }
  if (prior) for (let i = 0; i < cands.length; i++) val[i] += (prior[i] || 0) * lays.length;
  let best = ri, bs = M * lays.length;
  for (let i = 0; i < cands.length; i++) if (val[i] > bs + 1e-9) { bs = val[i]; best = i; }
  if (wu) return cands[best];
  if (best !== ri) botRollStats.changed++;
  { const dt = bpNow() - tm0; botRollStats.ms += dt; if (dt > botRollStats.max) botRollStats.max = dt; }
  return cands[best];
}
// (round 19) The opening lead the same way (three hidden hands dealt at random, the layouts that fit the auction best
// first, botLead's card against the next best suit by its prior) lost: r19x6 2,000 boards, def -0.097 +- 0.057 IMPs
// (margin 1) and -0.167 +- 0.068 (margin 0.5). Not used.
// The endgame (round 10): with END_TRICKS or fewer cards left, deal the cards this seat can't see at random (keeping
// to the suits each hand has shown out of), solve each layout double dummy (claimSolver) after each candidate card,
// and play the card with the best total score over the layouts; the heuristic's card unless another scores higher.
// Up to END_LAYOUTS layouts within END_NODES search nodes (about 0.1 microseconds each in Node since round 21; the server has 10 ms of
// CPU for a request), more in the page; with fewer than 4 layouts solved, the heuristic's card. (round 12: in the page
// 9 cards / 16 layouts / 150000 nodes gained +0.3 IMPs a board with botPlay's own card, but nothing in the page's real
// pipeline, where the DD sampler plays and botPlay only breaks ties; not worth 25-40 ms of main thread a card.)
// (round 24) Server END_NODES 5000 -> 15000, END_LAYOUTS 24 -> 48 (the nodes bind: 48 or 64 layouts cost the same), with
// the CPU freed in rounds 20-23. tests/heurstim.js END=1, 5,000 boards against 5000/24 (declarer / defenders, IMPs a board):
// 10000 nodes +0.16 / +0.06, 15000 +0.16 / +0.12 and +0.18 / +0.14 (two seeds; against DD-sampling opponents,
// tests/r19-vsdd.js 800 boards: +0.14 +- 0.05 / +0.08 +- 0.04), 20000 +0.25 / +0.12 (+0.26 / +0.14 on a second seed),
// 25000 a further +0.03 / +0.04. CPU per robot card, fresh processes with src/warm.js (tests/r23-warmcmp.mjs ORD=all,
// 6 x 30 boards, min of 3, all threads): 15000 p95 2.6 ms, max 9.7, 0 over 10 ms; 20000 p95 3.4 but 8-12 over 10 ms
// (mostly the first endgame decisions in a new isolate). END_TRICKS 8 (20000 nodes) lost to 7 (declarer -0.03 +- 0.02).
// (round 31 roll31) END_NODES 15000 -> 25000 (CPU freed in round 30). tests/r19-stim.js vs 15000 (declarer / defenders):
// 20000 +0.044 +- 0.010 / +0.016 +- 0.009 (s31a 8k), +0.011 +- 0.009 / +0.017 +- 0.008 (s31b 10k); 25000 +0.064 +- 0.012 /
// +0.044 +- 0.011 (s31a); 30000 +0.084 +- 0.014 / +0.057 +- 0.013 (s31a) but per-step CPU p99 ~5 ms. src/warm.js warms at the same budget.
// (round 39 roll39) END_NODES 25000 -> 35000. tests/r32-stim.js NEWEXP=end OLDEXP=end vs 25000, IMPs a board (tricks): declarer
// +0.022 +- 0.011 / +0.012 +- 0.008 / +0.013 +- 0.010 (s39a 6k, s39b, s39c 10k; pooled ~+0.015 +- 0.005, tricks +0.006 +- 0.001),
// defenders +0.008 +- 0.011 / +0.016 +- 0.008 / +0.017 +- 0.008 (pooled ~+0.015 +- 0.005, tricks +0.004 +- 0.001). 30000:
// declarer +0.014 +- 0.006, defenders +0.005 +- 0.005 (2 seeds). 45000: +0.026 / +0.040 (+- 0.012, s39a) but r32-alarmcpu p95 +50%
// and 6-14 alarms over 5 ms. tests/r32-alarmcpu.mjs (ac1, ac2): p95 1.7 -> 2.1 ms, max ~unchanged (the first moves of a board).
const END_TRICKS = 7, END_LAYOUTS = 48, END_NODES = 35000, END_NODES_PAGE = 30000, END_POOL = 256; // (round 36 infer36: END_POOL 96 -> 256 with ROLL_PMIN, see HANDOFF-r36-infer36.md)
const END_TRICKS_PAGE = 7, END_LAYOUTS_PAGE = 24; // (round 12) the page's limits (globals END_PT, END_PN, END_PL: harness knobs)
let botEndStats = { calls: 0, over: 0, nodes: 0, lays: 0 };
// (round 36 end36) At 7 cards the search solves fewer than END_MINL layouts within END_NODES in about a quarter of the
// decisions (8 cards: two thirds), and those were played by the heuristic alone (the rollouts stop above END_TRICKS).
// END_MINL: the fewest layouts the search must solve (4 -> 2: at 7 cards the give-ups fall from ~24% to a few %).
// tests/r32-stim.js NEWEXP=end against 4, IMPs a board (tricks): defenders +0.033 +- 0.012 (+0.012 +- 0.003; e36d 3k
// boards), declarer +0.008 +- 0.015 (e36c 1.5k), +0.022 +- 0.016 (+0.007 +- 0.004; e36e 2k); tests/r19-vsdd.js def K 12
// (DD-sampling declarer) +0.038 +- 0.021 (+0.016 +- 0.007; 500 boards). No extra CPU (the same node budget).
// END_ROLLFB 1: when the search gives up on the budget, the rollouts (botRollout, double-dummy finish from ROLL_DD cards)
// choose the card instead: declarer +0.012 +- 0.019, defenders +0.036 +- 0.021 (1.5k boards), but r32-alarmcpu max 7.1 -> 9.1
// ms (3 over 8 ms): off. Test knobs: globals END_MINL, END_ROLLFB. See HANDOFF-r36-end36.md.
const END_MINL = 2, END_ROLLFB = 0;
let endGave = false; // the last botEndgame call gave up on the node budget
// What a hidden hand's calls showed, as limits for the endgame's layouts: js/ddplay.js ddAuctionLimits (shown() from
// js/bidding.js, plus the ranges of opening bids and a passed hand), with a 2C opener's minimum never lowered.
const endLimCache = new Map();
const ROLL_LIMX = 0, ROLL_PMIN = 256;
function endLimits(auction, seat, vul) {
  const key = (vul || '') + ':' + seat + ':' + auction.map(a => a.by + a.call).join(' ') + ':' + JSON.stringify([globalThis.BID_OFF, globalThis.BID_K, globalThis.ROLL_LIMX]); // (the bidding's test knobs too)
  let k = endLimCache.get(key);
  if (k) return k;
  // (js/ddplay.js is loaded with this file in the page, its workers and the server bundle)
  const D = typeof ddAuctionLimits === 'function' ? { ddAuctionLimits, ddEndXpen, DD_LIMX: typeof DD_LIMX !== 'undefined' ? DD_LIMX : null } : (() => { const req = require; return req('./ddplay.js'); })();
  // (round 36 infer36) ROLL_LIMX: the DD sampler's readings (DD_LIMX) here too, so a hand that stayed silent after
  // partner's preempt or weak two may hold up to 15 HCP, not 7 (with 7, 60-80% of the real hands misfit: tests/r36-limfit.js)
  const lx = globalThis.ROLL_LIMX != null ? +globalThis.ROLL_LIMX : ROLL_LIMX;
  k = D.ddAuctionLimits(auction, seat, vul, true, true, lx && D.DD_LIMX ? D.DD_LIMX : {});
  // (round 17) a defender's penalty double of the final contract: no trump or HCP minimum from the double (DD_XPEN, DD_XPENH)
  k = D.ddEndXpen(auction, seat, vul, k);
  if (endLimCache.size > 64) endLimCache.clear();
  endLimCache.set(key, k);
  return k;
}
// botEndgame's pool of P layouts (round 22, out of botEndgame so this loop is compiled on its own: speed), dealt as
// bpDealer's deal1 would (the same rand() calls and the same split of the shuffled cards), each kept only as the first
// hidden hand's suit masks (LM[4k ...]; the second hand holds the rest of the pool), with its penalty from card indices.
// base: each hidden hand's points and suit lengths before the layout's cards; lims: their auction limits. Returns
// { lays: layout indices, best fit first, LM } or null if the shown-out suits can't be dealt.
// (round 31 perf33) = leadCards(h, strain).includes(card) (js/leads.js) where h is card's suit's cards as a rank mask m
// (bit r: rank r). leadCardOf reads only the ranks and whether strain is 'N', so its rank is kept per mask and NT/suit
// (made at the first use of each; speed: the layout pools ask this for every layout)
const BP_LEADR = new Int8Array(16384).fill(-2);
function bpLeadOk(m, strain, card) {
  if (!m) return false;
  const k = (strain === 'N' ? 8192 : 0) | m;
  let r = BP_LEADR[k];
  if (r === -2) { const h = []; for (let q = 12; q >= 0; q--) if (m & (1 << q)) h.push('S' + RANKS[q]); r = BP_LEADR[k] = rankOf(leadCardOf(h, strain)); }
  return r === rankOf(card);
}
// endPool's hand penalty (see there): L = endPenLims(lim): hcpMin, hcpMax, bal (1/0), lenMin S H D C, lenMax S H D C
function endPenLims(lim) { return Float64Array.of(lim.hcpMin, lim.hcpMax, lim.bal ? 1 : 0, ...SUITS.map(su => lim.lenMin[su]), ...SUITS.map(su => lim.lenMax[su])); }
function endPen(L, pts, l) {
  let p = 0;
  if (pts < L[0]) p += L[0] - pts;
  if (pts > L[1]) p += pts - L[1];
  let short = false;
  for (let i = 0; i < 4; i++) { const n = l[i]; if (n < L[3 + i]) p += 2 * (L[3 + i] - n); if (n > L[7 + i]) p += 2 * (n - L[7 + i]); if (n < 2) short = true; }
  return L[2] && short ? p + 2 : p;
}
function endPool(pool, out, hidden, n0, n1, rand, P, base, lims, ld, keep = false) { // ld: the opening lead check (botEndgame, ROLL_ELPEN); keep (botRollout): also each layout's shuffle, to deal its hands
  const HV = { A: 4, K: 3, Q: 2, J: 1 }, SI = CL_SUIT;
  // (a hand's penalty: js/ddplay.js ddSeatPen's terms in the same order; the limits copied into arrays first, for speed)
  // (round 44 cold44) one top-level function (endPen) over a Float64Array of the limits, not two closures made on each
  // call: V8 kept deoptimising the closures (wrong map, ~30 times in 5 boards of tests/r32-alarmcpu.mjs). Same values.
  const L0 = endPenLims(lims[0]), L1 = endPenLims(lims[1]);
  // bpDealer's split: F0 (to the first hand), F1 (to the second), FR (shuffled, the first hand's share first)
  const o0 = out[hidden[0]], o1 = out[hidden[1]], FR = [], f0 = [0, 0, 0, 0, 0], fm = [0, 0, 0, 0], F0 = keep ? [] : null, F1 = keep ? [] : null;
  let nF0 = 0, nF1 = 0;
  for (let i = 0; i < pool.length; i++) {
    const x = pool[i];
    if (o0.has(x[0])) { nF1++; if (keep) F1.push(x); }
    else if (o1.has(x[0])) { nF0++; if (keep) F0.push(x); f0[4] += HV[x[1]] || 0; f0[SI[x[0]]]++; fm[SI[x[0]]] |= 1 << rankOf(x); }
    else FR.push(x);
  }
  if (nF0 > n0 || nF1 > n1) return null;
  const nR = FR.length, nR0 = Math.max(0, Math.min(nR, n0 - nF0)), frV = new Int8Array(nR), frS = new Int8Array(nR), frB = new Int32Array(nR), perm = new Int8Array(nR);
  for (let i = 0; i < nR; i++) { const x = FR[i]; frV[i] = HV[x[1]] || 0; frS[i] = SI[x[0]]; frB[i] = 1 << rankOf(x); }
  const a0 = [0, 0, 0, 0, 0], a1 = [0, 0, 0, 0, 0];
  const LM = new Int32Array(4 * Math.max(0, Math.ceil(P))), pens = [], PM = keep ? new Int8Array(nR * Math.max(0, Math.ceil(P))) : null;
  for (let k = 0; k < P; k++) {
    for (let i = 0; i < nR; i++) perm[i] = i;
    for (let i = nR - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const z = perm[i]; perm[i] = perm[j]; perm[j] = z; }
    if (keep) PM.set(perm, k * nR);
    // (a0, a1: the first hand's points and lengths, the second's: whole numbers, in any order the same sums)
    for (let i = 0; i < 5; i++) { a0[i] = base[0][i]; a1[i] = base[1][i]; }
    LM[4 * k] = fm[0]; LM[4 * k + 1] = fm[1]; LM[4 * k + 2] = fm[2]; LM[4 * k + 3] = fm[3];
    if (nF0) for (let i = 0; i < 4; i++) { const v = f0[i]; a0[i] += v; a1[i] -= v; }
    if (nF0) { a0[4] += f0[4]; a1[4] -= f0[4]; }
    for (let q = 0; q < nR0; q++) {
      const c = perm[q], v = frV[c], i = frS[c]; a0[4] += v; a0[i]++; a1[4] -= v; a1[i]--;
      LM[4 * k + i] |= frB[c];
    }
    pens[k] = endPen(L0, a0[4], a0) + endPen(L1, a1[4], a1);
    if (ld) {
      const m = ld.pm | (ld.j === 0 ? LM[4 * k + ld.s] : ld.poolS ^ LM[4 * k + ld.s]);
      if (!bpLeadOk(m, ld.strain, ld.card)) pens[k] += ld.pen; // (= !ld.f(the cards of mask m, ld.strain).includes(ld.card))
    }
  }
  // the layouts by penalty, equal ones in the dealt order (as a stable sort): one number each, penalty * 1024 + index,
  // sorted as numbers when the penalties are small whole numbers (speed), else by a stable sort
  let whole = true;
  for (let k = 0; k < P; k++) { const x = pens[k]; if (!(Number.isInteger(x) && x >= 0 && x < 1e6)) whole = false; }
  let lays;
  if (whole && Number.isInteger(P) && P <= 1024) { const o = new Float64Array(P); for (let k = 0; k < P; k++) o[k] = pens[k] * 1024 + k; o.sort(); lays = new Int32Array(P); for (let k = 0; k < P; k++) lays[k] = o[k] % 1024; }
  else lays = pens.map((x, i) => i).sort((a, b) => pens[a] - pens[b]); // stable: equal fits keep the dealt order
  // (keep) layout k's hands as bpDealer's deal1 makes them, the same cards in the same order
  const hands = keep ? k => { const h0 = F0.slice(), h1 = F1.slice(), q = k * nR; for (let i = 0; i < nR; i++) (i < nR0 ? h0 : h1).push(FR[PM[q + i]]); const o = {}; o[hidden[0]] = h0; o[hidden[1]] = h1; return o; } : null;
  return { lays, LM, hands };
}
function botEndgame(t, seat, rc) {
  endGave = false;
  const play = t.play, c = t.contract, hands = t.hands;
  const my = remainingHand(hands, play, seat);
  const left = my.length;
  if (left > (t.local ? +globalThis.END_PT || END_TRICKS_PAGE : +globalThis.END_TRICKS || END_TRICKS) || left < 2) return null;
  const legal = legalPlays(hands, play, c, seat);
  if (legal.length < 2) return null;
  const decl = c.declarer, dummy = partnerOf(decl), onDecl = sameSide(seat, decl);
  const dummyUp = play.tricks.length > 0 && play.tricks[0].cards.length > 0;
  const visible = new Set([seat]);
  if (dummyUp) visible.add(dummy);
  if (onDecl) { visible.add(decl); visible.add(dummy); }
  const hidden = SEATS.filter(s => !visible.has(s));
  if (hidden.length !== 2) return null;
  const rem = {}; for (const s of SEATS) rem[s] = remainingHand(hands, play, s);
  const pool = [...rem[hidden[0]], ...rem[hidden[1]]].sort(); // (sorted: its order mustn't depend on who holds what)
  const out = { [hidden[0]]: new Set(), [hidden[1]]: new Set() };
  for (const x of play.tricks) for (const pc of x.cards.slice(1)) if (pc.card[0] !== x.cards[0].card[0] && out[pc.seat]) out[pc.seat].add(x.cards[0].card[0]);
  // distinct candidates: one card of each run of equals in this hand (no unseen or partner's card between them).
  // (round 30) A card in the trick in progress of the led suit or trumps splits a run (conservative: a beaten one does too, costing only nodes): with
  // the 9 led, T and 8 are not equal. END_GONEOLD (test knob): the old reading, every card on the table counted as gone.
  const gone = globalThis.END_GONEOLD ? playedCards(play) : new Set(), tcur = play.tricks[play.tricks.length - 1];
  if (!globalThis.END_GONEOLD) for (const tr of play.tricks) for (const pc of tr.cards) {
    if (tr.cards.length === 4 || tr !== tcur || (pc.card[0] !== tr.cards[0].card[0] && pc.card[0] !== c.strain)) gone.add(pc.card);
  }
  const cands = [];
  for (const x of legal.slice().sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(a) - rankOf(b))) {
    const y = cands[cands.length - 1];
    let eq = !!y && y[0] === x[0];
    for (let r = rankOf(y || x) + 1; eq && r < rankOf(x); r++) if (!gone.has(x[0] + RANKS[r])) eq = false;
    if (eq) { if (x === rc) cands[cands.length - 1] = rc; } else cands.push(x);
  }
  if (cands.length < 2) return null;
  const n0 = rem[hidden[0]].length, n1 = rem[hidden[1]].length;
  // seeded only from what this seat can see (its hand, the hands it sees, the unseen cards as a sorted set and the play
  // so far), so positions that look the same to it sample the same layouts
  const rand = seededRand(seat + ':' + SEATS.map(s => visible.has(s) ? rem[s].join('') : '').join('|') + ':' + pool.join('') + ':' + play.tricks.map(x => x.cards.map(pc => pc.card).join('')).join(''));
  const side = SEATS.indexOf(seat) & 1, need = c.level + 6;
  const sc = cands.map(() => 0), L = +globalThis.END_LAYOUTS || (t.local ? +globalThis.END_PL || END_LAYOUTS_PAGE : END_LAYOUTS);
  const budget = +globalThis.END_NODES || (t.local ? +globalThis.END_PN || END_NODES_PAGE : END_NODES);
  let nodes = 0, n = 0;
  botEndStats.calls++;
  const ri = Math.max(0, cands.indexOf(rc));
  // the same for every layout (worked out once): each candidate's play, the tricks the side has after it and the
  // position's trick in progress; the visible hands' cards as masks (claimPos)
  const pre = cands.map(x => {
    const p2 = { tricks: play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) };
    applyPlay(p2, c, seat, x);
    const tw = tricksWon(p2, c), q = claimPos({ play: p2, contract: c }, { ...rem, [seat]: rem[seat].filter(y => y !== x) });
    return { got: sameSide(seat, decl) ? tw.decl : tw.def, trump: q.trump, leader: q.leader, cur: q.cur, i: SEATS.indexOf(seat) * 4 + CL_SUIT[x[0]], bit: 1 << rankOf(x) };
  });
  const hv = new Array(16).fill(0), hid = hidden.map(s => SEATS.indexOf(s) * 4);
  for (let i = 0; i < 4; i++) if (visible.has(SEATS[i])) for (const x of rem[SEATS[i]]) hv[i * 4 + CL_SUIT[x[0]]] |= 1 << rankOf(x);
  // a random layout: cards of a suit one hand has shown out of go to the other, the rest at random
  let deal1 = null;
  // (round 11) deal a pool of END_POOL layouts and solve the ones that fit the auction best first (what each hidden
  // hand's calls showed, its whole 13 cards: held in the layout plus played; js/ddplay.js ddSeatPen); BOT_OFF eauc: off
  // (round 22) the pool as suit masks (endPool: the same rand() calls and layouts as deal1, speed); poolM: the pool's cards
  let lays = null, LM = null;
  const poolM = [0, 0, 0, 0];
  for (const x of pool) poolM[CL_SUIT[x[0]]] |= 1 << rankOf(x);
  if (!OFF('eauc')) {
    const P = +globalThis.END_POOL || END_POOL, lims = hidden.map(w => endLimits(t.auction || [], w, t.vul));
    // each hidden hand's points and suit lengths: the cards it played, plus (per layout) the cards it holds; the second
    // hand holds the rest of the pool
    const HV = { A: 4, K: 3, Q: 2, J: 1 }, SI = CL_SUIT, base = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
    for (const tr of play.tricks) for (const pc of tr.cards) { const j = hidden.indexOf(pc.seat); if (j >= 0) { base[j][4] += HV[pc.card[1]] || 0; base[j][SI[pc.card[0]]]++; } }
    for (const x of pool) { base[1][4] += HV[x[1]] || 0; base[1][SI[x[0]]]++; }
    let ld = null;
    const lpen = globalThis.ROLL_ELPEN != null ? +globalThis.ROLL_ELPEN : ROLL_ELPEN, ol = play.tricks[0].cards[0], olj = hidden.indexOf(ol.seat);
    if (lpen && olj >= 0) {
      const su = ol.card[0], si = SI[su];
      let pm = 0, poolS = 0;
      for (const tr of play.tricks) for (const pc of tr.cards) if (pc.seat === ol.seat && pc.card[0] === su) pm |= 1 << rankOf(pc.card);
      for (const x of pool) if (x[0] === su) poolS |= 1 << rankOf(x);
      ld = { j: olj, s: si, su, pm, poolS, card: ol.card, strain: c.strain, pen: lpen, f: leadCards };
    }
    const r = endPool(pool, out, hidden, n0, n1, rand, P, base, lims, ld);
    if (!r) return null;
    lays = r.lays; LM = r.LM;
  }
  // (round 11) the solves of this decision share one transposition table (the same side and trumps: a position's
  // bounds hold whatever layout it came from), so more layouts fit in the budget
  const ttShare = {};
  // (round 12) the tricks after a card, as win() steps up or down from a guess (the heuristic card's count on the
  // last layout, or this layout's for the other cards): a binary search costs log2(tricks left) solves
  let guess = -1;
  const stepVal = (S, v, got) => {
    let r = S.win(v - got);
    if (r) { while (r === true && v - got < left) { r = S.win(v + 1 - got); if (r) v++; } if (r === false) r = true; }
    else { while (r === false && v > got) { v--; r = S.win(v - got); } }
    return r === null ? null : v;
  };
  for (let k = 0; k < L && nodes < budget; k++) {
    const hl = hv.slice();
    if (lays) { if (k >= lays.length) return null; const q = 4 * lays[k]; for (let su = 0; su < 4; su++) { const m = LM[q + su]; hl[hid[0] + su] |= m; hl[hid[1] + su] |= poolM[su] ^ m; } }
    else {
      if (!deal1) deal1 = bpDealer(pool, out, hidden, n0, n1, rand);
      const h = deal1();
      if (!h) return null;
      for (let j = 0; j < 2; j++) { const hh = h[hidden[j]]; for (let q = 0; q < hh.length; q++) { const x = hh[q]; hl[hid[j] + CL_SUIT[x[0]]] |= 1 << rankOf(x); } }
    }
    // this side's tricks after each candidate: the heuristic's card exactly, the others compared with it
    const val = cands.map(() => 0), order = [ri, ...cands.keys()].filter((i, j) => j === 0 || i !== ri);
    let ok = true, base = 0;
    for (const i of order) {
      const P = pre[i], got = P.got, h2 = hl.slice();
      h2[P.i] &= ~P.bit;
      const S = claimSolver({ h: h2, trump: P.trump, leader: P.leader, cur: P.cur }, side, Math.max(1, budget - nodes), ttShare);
      let v;
      if (i === ri) { if (guess >= got) v = stepVal(S, Math.min(guess, got + left), got); else { v = S.value(); if (v !== null) v += got; } if (v !== null) guess = v; }
      else v = stepVal(S, base, got); // up or down from the heuristic card's count, one trick at a time
      nodes += S.nodes();
      if (v === null) { ok = false; break; }
      val[i] = v;
      if (i === ri) base = v;
    }
    if (!ok) break;
    for (let i = 0; i < cands.length; i++) { const dT = onDecl ? val[i] : 13 - val[i]; const s = scoreContract(c, dT, t.vul); sc[i] += onDecl ? s : -s; }
    n++;
    if (n >= 8 && sc.every(x => x === sc[0])) break; // no difference so far: the heuristic's card
  }
  botEndStats.nodes += nodes; botEndStats.lays += n;
  if (nodes >= budget) botEndStats.over++;
  if (n < (+globalThis.END_MINL || END_MINL)) { endGave = nodes >= budget; return null; }
  let best = cands.indexOf(rc), bs = best >= 0 ? sc[best] : -1e18;
  for (let i = 0; i < cands.length; i++) if (sc[i] > bs + 1e-9) { bs = sc[i]; best = i; }
  return cands[best];
}
// the card table of botPlayH0 (made once; a fresh one if botPlayH is ever called from inside itself)
const BP_MK = new Uint8Array(52);
let bpDepth = 0;
// (audit r19 item 8) botPlayH without `want` keeps, at a declarer's lead or a defender's switch, how to make the
// features botPlayH(t, seat, 'lead' | 'switch') would return, for botRollout right after it (valid only until the next
// botPlayH call: bpCalls counts them; the card table mk must still hold this call's marks)
let bpCalls = 0, bpStash = null;
function botPlayH(t, seat, want) {
  bpCalls++;
  const mk = bpDepth ? new Uint8Array(52) : BP_MK.fill(0);
  bpDepth++;
  try { return botPlayH0(t, seat, want, mk); } finally { bpDepth--; }
}
// botPlayH0's card-list helpers (round 30: at module level, not made again on every call; speed): the lowest and highest
// card (the first of equal ranks), the cards of suit s (= arr.filter(x => suitOf(x) === s)) and how many there are
function bpLow(arr) { let a = arr[0]; if (arr.length === 0) throw new TypeError('Reduce of empty array with no initial value'); for (let i = 1; i < arr.length; i++) if (rankOf(arr[i]) < rankOf(a)) a = arr[i]; return a; }
function bpHigh(arr) { let a = arr[0]; if (arr.length === 0) throw new TypeError('Reduce of empty array with no initial value'); for (let i = 1; i < arr.length; i++) if (rankOf(arr[i]) > rankOf(a)) a = arr[i]; return a; }
function bpOf(arr, s) { const out = []; for (let i = 0; i < arr.length; i++) if (arr[i][0] === s) out.push(arr[i]); return out; }
// = arr.sort((a, b) => rankOf(b) - rankOf(a)) (a stable sort): the sort is skipped when arr is already in that order, as
// a hand's cards of one suit mostly are (speed)
const bpRankDesc = (a, b) => rankOf(b) - rankOf(a);
function bpSortDesc(arr) { for (let i = 1; i < arr.length; i++) if (rankOf(arr[i - 1]) < rankOf(arr[i])) return arr.sort(bpRankDesc); return arr; }
// (round 41) = arr.slice().sort(cmp)[0] (a stable sort: the first of the least), without the sort (speed)
function bpFirst(arr, cmp) { let a = arr[0]; for (let i = 1; i < arr.length; i++) if (cmp(arr[i], a) < 0) a = arr[i]; return a; }
function bpOfN(arr, s) { let n = 0; for (let i = 0; i < arr.length; i++) if (arr[i][0] === s) n++; return n; }
// = tricksWon(play, contract) (js/engine.js) with trickWinner's rule written in (no completedTricks or slice lists; speed)
function bpTricksWon(play, contract) {
  let decl = 0, def = 0;
  const tr = play.tricks, st = contract.strain;
  for (let i = 0; i < tr.length; i++) {
    const cs = tr[i].cards;
    if (cs.length !== 4) continue;
    let best = cs[0];
    for (let j = 1; j < 4; j++) {
      const pc = cs[j], su = pc.card[0], bs = best.card[0];
      if (su === bs) { if (rankOf(pc.card) > rankOf(best.card)) best = pc; } else if (st !== 'N' && su === st) best = pc;
    }
    if (sameSide(best.seat, contract.declarer)) decl++; else def++;
  }
  return { decl, def };
}
// = hcp([card]) and hcp(cards) (js/engine.js) without its table object (speed)
const BP_HV = x => { const c = x[1]; return c === 'A' ? 4 : c === 'K' ? 3 : c === 'Q' ? 2 : c === 'J' ? 1 : 0; };
function bpHcp(cards) { let n = 0; for (let i = 0; i < cards.length; i++) n += BP_HV(cards[i]); return n; }
// botPlayH0's follow groups (BOT_FOLLOW_W keys) by side, position 1-3 and trumps, as written strings (speed)
const BP_FG = ['def1n', 'def1s', 'def2n', 'def2s', 'def3n', 'def3s', 'decl1n', 'decl1s', 'decl2n', 'decl2s', 'decl3n', 'decl3s'];
// suitCount's scratch rank lists (it never runs inside itself)
const BP_SCA = new Int8Array(13), BP_SCB = new Int8Array(13), BP_SCO = new Int8Array(13);
// isMaster's table: per suit the highest rank with neither mark 1 (played) nor 2 (ours), -1 when there is none
// (round 41) into a scratch table for the outermost call (its card table is BP_MK), not a new one each call; speed
const BP_MT = new Int8Array(4);
function bpMtop(mk) {
  const m = mk === BP_MK ? BP_MT : new Int8Array(4);
  for (let si = 0; si < 4; si++) { let top = -1; for (let r = 12; r >= 0; r--) if (!(mk[si * 13 + r] & 3)) { top = r; break; } m[si] = top; }
  return m;
}
// the suits each seat has shown out of (bit BP_SB[suit] of v[seat]), from every trick so far; false when a trick has no cards
const BP_SB = { S: 1, H: 2, D: 4, C: 8 };
function bpVoids(tricks) {
  const v = { N: 0, E: 0, S: 0, W: 0 };
  for (let i = 0; i < tricks.length; i++) {
    const cs = tricks[i].cards;
    if (!cs.length) return false;
    const ls = cs[0].card[0];
    for (let j = 1; j < cs.length; j++) { const pc = cs[j]; if (pc.card[0] !== ls) v[pc.seat] |= BP_SB[ls]; }
  }
  return v;
}
// = remainingHand for a hand when mk marks the played cards (bit 1): the same cards in the same order; each card kept
// gets the marks `bits` (never bit 1)
function bpRem(hand, mk, bits) { const out = []; for (let i = 0; i < hand.length; i++) { const x = hand[i], j = BP_IX(x); if (!(mk[j] & 1)) { out.push(x); mk[j] |= bits; } } return out; }
function botPlayH0(t, seat, want, mk) { // want (tests/heurfit.js): return the features of a decision instead of a card
  const c = t.contract, play = t.play, hands = t.hands;
  const trump = c.strain === 'N' ? null : c.strain;
  // every card by index (suit * 13 + rank, BP_IX): 1 played, 2 ours (this hand, and partner's on the declaring side),
  // 4 known (played or seen), 8 dummy's, 16 this hand's, 32 partner's (pCards); a table instead of Sets (speed).
  // The played cards are marked first, and the hands left (= remainingHand) read from the table.
  const tricks = play.tricks;
  for (let i = 0; i < tricks.length; i++) { const cs = tricks[i].cards; for (let j = 0; j < cs.length; j++) mk[BP_IX(cs[j].card)] |= 5; }
  const my = bpRem(hands[seat], mk, 22);
  let legal = my; // = legalPlays (follow suit if we can)
  { const tr0 = currentTrick(play); if (tr0 && tr0.cards.length) { const f = bpOf(my, tr0.cards[0].card[0]); if (f.length) legal = f; } }
  if (legal.length === 1) return want ? null : R('L5', legal[0]);
  const decl = c.declarer, dummy = partnerOf(decl);
  const partner = partnerOf(seat);
  const onDeclSide = sameSide(seat, decl);
  const dummyUp = play.tricks.length > 0 && play.tricks[0].cards.length > 0;
  // (round 31) bpRem marks the cards it keeps as it goes (none of these marks is bit 1, the only one it reads; speed)
  const dummyCards = dummyUp ? bpRem(hands[dummy], mk, 12) : [];
  const pCards = onDeclSide ? bpRem(hands[partner], mk, 38) : (seat === dummy ? [] : (partner === dummy ? dummyCards : []));
  if (!onDeclSide) for (let i = 0; i < pCards.length; i++) mk[BP_IX(pCards[i])] |= 36;
  const low = bpLow, high = bpHigh, of = bpOf, ofN = bpOfN; // (module-level helpers: no closures made per call, speed)
  // how many ranks of suit s between lo and hi (both left out) have no mark m: m 4 unseen, m 3 neither played nor ours
  const nFree = (s, m, lo = -1, hi = 13) => { let n = 0; for (let r = lo + 1, b = BP_SUIT_IX[s] * 13; r < hi; r++) if (!(mk[b + r] & m)) n++; return n; };
  // (round 31) mtop: per suit the highest rank neither played nor ours (-1: none), made at the first question (the marks
  // don't change after the top of the call): a card is a master when no such rank is above it; speed
  let mtop = null;
  const unseenAboveN = card => nFree(card[0], 4, rankOf(card)); // unseen cards higher than `card` in its suit
  const nMaster = arr => { let n = 0; for (let i = 0; i < arr.length; i++) if (isMaster(arr[i])) n++; return n; }; // = arr.filter(isMaster).length
  const isMaster = card => { // no higher card outside our side
    const si = BP_SUIT_IX[card[0]];
    if (si === undefined) { const b = NaN; for (let r = rankOf(card) + 1; r < 13; r++) if (!(mk[b + r] & 3)) return false; return true; }
    if (mtop === null) mtop = bpMtop(mk);
    return mtop[si] <= rankOf(card);
  };
  const oppTrumpsLeft = () => trump ? nFree(trump, 3) : 0;
  // signals: partner's first discard/follow in each suit (high spot = encourage)
  const signals = {};
  if (!onDeclSide) for (let ti = 0; ti < tricks.length; ti++) {
    const tr = tricks[ti], ledS = suitOf(tr.cards[0].card);
    for (let j = 1; j < tr.cards.length; j++) { const pc = tr.cards[j]; if (pc.seat !== partner) continue;
      const s = suitOf(pc.card);
      if (signals[s] !== undefined) continue;
      if (s !== ledS || tr.cards[0].seat === seat) signals[s] = rankOf(pc.card) >= 5 ? 1 : -1; // 7 or higher encourages
    }
  }
  const trick = currentTrick(play);
  // known voids: a seat that failed to follow suit is void in it
  // (round 31: one pass over the tricks per call, made at the first question, = play.tricks.some(tr => suitOf(tr.cards[0].card)
  // === su && tr.cards.some(pc => pc.seat === who && suitOf(pc.card) !== su)); speed. A trick without cards (never made by
  // applyPlay) keeps the original's scan.)
  let voidT = null;
  const voidIn = (who, su) => {
    if (voidT === null) voidT = bpVoids(tricks);
    if (voidT === false) return tricks.some(tr => suitOf(tr.cards[0].card) === su && tr.cards.some(pc => pc.seat === who && suitOf(pc.card) !== su));
    return ((voidT[who] | 0) & (BP_SB[su] | 0)) !== 0;
  };

  // the declaring side's estimate of a defender's share of the opponents' unseen high cards, from the auction
  // (shown() in js/bidding.js; a hand that passed when it could open has at most 11) less the high cards it has played
  let oppSh = null;
  const oppShare = who => {
    if (!oppSh) {
      const a = t.auction || [], L = nextSeat(decl), Rh = partnerOf(L);
      const ourH = bpHcp(hands[decl]) + bpHcp(hands[dummy]);
      const T = 40 - ourH;
      const rng = w => {
        let lo = 0, hi = 37;
        try { const sh = seatShown(a, t.vul, w); lo = sh.pts || 0; hi = sh.ptsMax || 37; } catch (e) { /* none */ }
        const i0 = a.findIndex(x => x.by === w);
        if (i0 >= 0 && a[i0].call === 'P') { let bid = false; for (let j = 0; j < i0 && !bid; j++) bid = bidValue(a[j].call) >= 0; if (!bid) hi = Math.min(hi, 11); } // (= !a.slice(0, i0).some(bid))
        return [Math.min(lo, T), Math.min(hi, T)];
      };
      const [l1, h1] = rng(L), [l2, h2] = rng(Rh);
      let e1 = (T + (l1 + h1) / 2 - (l2 + h2) / 2) / 2;
      e1 = Math.max(l1, Math.min(h1, Math.max(T - h2, Math.min(T - l2, e1))));
      const pl = w => { let n = 0; for (const tr of play.tricks) for (const pc of tr.cards) if (pc.seat === w) n += BP_HV(pc.card); return n; };
      const r1 = Math.max(0, e1 - pl(L)), r2 = Math.max(0, T - e1 - pl(Rh));
      oppSh = { [L]: r1 + r2 ? r1 / (r1 + r2) : 0.5, [Rh]: r1 + r2 ? r2 / (r1 + r2) : 0.5 };
    }
    return oppSh[who];
  };
  const defToSet = () => 8 - c.level - bpTricksWon(play, c).def; // the defenders' tricks still needed to beat the contract
  // a defender's sure winner: a master that neither declarer (known void) nor dummy (void) can ruff
  const defSure = x => isMaster(x) && (!trump || x[0] === trump || (!(voidIn(decl, x[0]) && !voidIn(decl, trump)) && !(dummyUp && ofN(dummyCards, x[0]) === 0 && ofN(dummyCards, trump))));

  // ---- declarer's count (both hands are visible to the declaring side) ----
  // For each suit: our cards in this hand (A) and partner's (B), the opponents' (O), all high to low;
  // sure: tricks from the top; dev: tricks once the suit is developed (round by round, our top card wins if it
  // beats theirs, else we duck and their top card wins), lost: rounds lost while developing it.
  let scMemo = null; // (the same every time in one call; callers only read it)
  const suitCount = () => {
    if (scMemo) return scMemo;
    const info = {};
    let sure = 0;
    for (let si = 0; si < 4; si++) {
      // a, b, o: the ranks of A, B, O (high to low) in scratch tables, each list's live part from its head h* to its tail t*
      // (round 31: = rank arrays with shift() taking the top and pop() the bottom; no lists made; speed)
      const s = SUITS[si], A = [], B = [], O = [], a = BP_SCA, b = BP_SCB, o = BP_SCO;
      let na = 0, nb = 0, no = 0;
      for (let r = 12; r >= 0; r--) { const m = mk[si * 13 + r], x = BP_CARD[si * 13 + r]; if (m & 16) { A.push(x); a[na++] = r; } if (m & 32) { B.push(x); b[nb++] = r; } if (!(m & 3)) { O.push(x); o[no++] = r; } }
      const L = Math.max(na, nb), oTop = no ? o[0] : -1;
      let mast = 0; for (let i = 0; i < na; i++) if (a[i] > oTop) mast++; for (let i = 0; i < nb; i++) if (b[i] > oTop) mast++;
      const sr = !no || mast >= no ? L : Math.min(mast, L);
      let won = 0, lost = 0, ha = 0, ta0 = na - 1, hb = 0, tb0 = nb - 1, ho = 0, to0 = no - 1;
      for (let r = 0; r < L; r++) {
        const ta = ha <= ta0 ? a[ha] : -1, tb = hb <= tb0 ? b[hb] : -1, their = ho <= to0 ? o[ho] : -1;
        if (Math.max(ta, tb) > their) {
          won++;
          if (ta >= tb) { if (ha <= ta0) ha++; if (hb <= tb0) tb0--; } else { if (hb <= tb0) hb++; if (ha <= ta0) ta0--; }
          if (ho <= to0) to0--; if (ho <= to0) to0--;
        } else { lost++; if (ha <= ta0) ta0--; if (hb <= tb0) tb0--; if (ho <= to0) ho++; if (ho <= to0) to0--; }
      }
      info[s] = { A, B, O, L, sure: sr, dev: won, lost };
      sure += s === trump && O.length ? Math.min(sr, L) : sr;
    }
    return (scMemo = { info, sure, need: c.level + 6 - bpTricksWon(play, c).decl });
  };
  // a card that forces out higher cards without losing to lower ones: we hold a lower card with no opponents' card between
  const solid = x => {
    const b = BP_SUIT_IX[x[0]] * 13;
    for (let r = rankOf(x) - 1; r >= 0; r--) { const m = mk[b + r]; if (m & 2) return true; if (!(m & 1)) return false; }
    return false;
  };
  // cashing winners in a suit where partner is shorter and holds a master: lead low to it (high from the short side first)
  const cashIn = x => {
    const su = suitOf(x), mine = of(my, su), oth = of(pCards, su);
    if (!oth.length || oth.length >= mine.length) return x;
    const top = high(oth), lo = low(mine);
    return isMaster(top) && rankOf(lo) < rankOf(top) ? lo : x;
  };
  // ---------- leading ----------
  if (!trick || trick.cards.length === 0) {
    if (play.tricks.length === 0 && !onDeclSide) return R('L48', botLead(hands[seat], t.auction || [], c, seat, t.vul)); // opening lead: js/leads.js
    if (onDeclSide) {
      // (the declaring side's closures are made only here, where they are used: speed)
      // the declaring side on lead
      const declPlan = () => {
        const { info, sure, need } = suitCount();
        const other = pCards;
        if (trump) {
          const T = info[trump];
          const ourTop = Math.max(T.A.length ? rankOf(T.A[0]) : -1, T.B.length ? rankOf(T.B[0]) : -1);
          // ruff losers in the short trump hand
          if (T.B.length > 0 && T.B.length < T.A.length) {
            for (const s of SUITS) if (s !== trump && !info[s].B.length && info[s].A.length && !info[s].A.every(isMaster)) return R('ruffShort', low(info[s].A));
            // partner has a singleton: cash the master (ours or partner's) to make the void, when we have losers to ruff
            for (const s of SUITS) {
              const I = info[s];
              if (s === trump || I.B.length !== 1 || I.A.length < 2 || I.A.slice(1).every(isMaster)) continue;
              if (isMaster(I.B[0]) && rankOf(low(I.A)) < rankOf(I.B[0])) return R('mkVoid', low(I.A));
              if (isMaster(I.A[0])) return R('mkVoid', I.A[0]);
            }
          }
          // draw trumps, but leave the opponents' trumps that are higher than all of ours
          if (T.O.some(x => rankOf(x) < ourTop)) {
            if (T.A.length) {
              const m = T.A.filter(isMaster);
              if (m.length) return R('drawTrump', cashIn(high(m)));
              if (T.B.length && rankOf(T.B[0]) > rankOf(T.A[0])) return R('drawTrumpToward', low(T.A));
              if (solid(T.A[0])) return R('drawTrumpSeq', T.A[0]);
              // (round 17) not the lowest when a higher trump of ours tops a sequence (KJT874: the J forces, low loses to the 9):
              // the lowest such card. Fresh seed r17dt2, 20,000 boards, server budget: decl +0.009 +- 0.004 IMPs/board.
              const sq = T.A.filter(x => x !== low(T.A) && solid(x));
              if (sq.length) return R('drawTrumpSolid', low(sq));
              return R('drawTrumpLow', low(T.A));
            }
            for (const s of SUITS) if (s !== trump && info[s].A.length && info[s].B.some(isMaster)) return R('toDrawTrump', low(info[s].A));
          }
        }
        if (sure >= need) return null; // enough winners: cash them (below), short hand first
        // not enough: develop the suit that gains the most tricks, rather than cashing winners
        let best = null, gain = 0;
        for (const s of SUITS) {
          if (s === trump) continue;
          const I = info[s]; if (!I.A.length) continue;
          const g = I.dev - I.sure;
          if (g > gain || (g === gain && best && g > 0 && I.lost < info[best].lost)) { best = s; gain = g; }
        }
        if (!best) return null;
        const { A, B } = info[best];
        if (B.length && rankOf(B[0]) > rankOf(A[0])) return R('devToward', low(A)); // toward the honours
        if (isMaster(A[0])) return R('devHigh', cashIn(A[0]));
        if (solid(A[0])) return R('devHigh', A[0]);
        return R('devLow', low(A));
      };

      // the declaring side on lead: the rules (declPlan first), then the fitted choice of suit (dlF, BOT_DLEAD_W) may override
      const declRule = () => {
        const other = pCards;
        const masters = legal.filter(isMaster);
        const p = declPlan(); if (p) return p;
        if (trump) {
          const opp = oppTrumpsLeft();
          const myT = ofN(my, trump), otT = ofN(other, trump);
          // ruff losers in the short trump hand before drawing trumps
          if (opp && otT > 0 && otT < myT) {
            for (const s of SUITS) if (s !== trump && ofN(other, s) === 0 && ofN(my, s) && !of(my, s).every(isMaster)) return R('ruffShort', low(of(my, s)));
          }
          // draw trumps, unless every trump the opponents hold beats all of ours (they take those anyway)
          let ourTopT = -1; // (= Math.max(-1, ...of(my, trump).map(rankOf), ...of(other, trump).map(rankOf)); speed)
          for (let i = 0; i < my.length; i++) if (my[i][0] === trump && rankOf(my[i]) > ourTopT) ourTopT = rankOf(my[i]);
          for (let i = 0; i < other.length; i++) if (other[i][0] === trump && rankOf(other[i]) > ourTopT) ourTopT = rankOf(other[i]);
          const allHigh = !nFree(trump, 3, -1, ourTopT + 1);
          if (opp && myT && !allHigh) { const tm = of(legal, trump); const m = tm.filter(isMaster); return R('drawTrump', m.length ? cashIn(high(m)) : low(tm)); }
          if (opp && !myT && otT) {
            // get to the other hand to draw trumps: lead a suit where partner has a master
            for (const s of SUITS) if (ofN(my, s) && of(other, s).some(isMaster)) return R('toDrawTrump', low(of(my, s)));
          }
        }
        // NT / trumps drawn: cash established winners in a suit where we keep the lead or unblock the short hand
        for (const s of SUITS) {
          const mine = of(my, s), oth = of(other, s);
          if (!mine.length) continue;
          const mm = mine.filter(isMaster);
          if (mm.length && (mine.length <= oth.length ? true : mm.length === mine.length || !oth.some(isMaster))) {
            // play from the short hand first (unblock)
            if (mine.length <= oth.length || !oth.length) return R('L72', high(mm));
          }
        }
        // finesse: lead low toward a tenace in the other hand (e.g. AQ, KJ)
        if (!OFF('fin')) for (const s of SUITS) {
          if (!ofN(my, s) || ofN(other, s) < 2) continue; // (round 31: counted before the lists are made; speed)
          const oth = bpSortDesc(of(other, s)); // (= .sort((a, b) => rankOf(b) - rankOf(a)), stable)
          const top = oth[0];
          if (isMaster(top)) {
            if (unseenAboveN(oth[1]) === 1 && rankOf(oth[1]) >= 8) return R('L82', low(of(my, s))); // missing exactly one card between: finesse
          }
        }
        if (masters.length) return R('L85', cashIn(high(masters)));
        // establish our longest combined suit
        const best = bpFirst(SUITS.filter(s => ofN(my, s) && s !== trump), (a, b) => (ofN(my, b) + ofN(other, b)) - (ofN(my, a) + ofN(other, a)));
        if (best) { const m = of(my, best); const seq = bpSortDesc(m); return R('establish', seq.length >= 2 && rankOf(seq[0]) - rankOf(seq[1]) === 1 && rankOf(seq[0]) >= 9 ? seq[0] : low(m)); }
        return R('L89', low(legal));
      };
      // the card the declaring side leads in a suit: a master from the short hand, low toward partner's higher cards,
      // the top of a sequence, else low
      const declCardIn = s => {
        const mine = bpSortDesc(of(legal, s)), oth = bpSortDesc(of(pCards, s));
        const mm = mine.filter(isMaster);
        if (mm.length && (mine.length <= oth.length || !oth.some(isMaster))) return mm[0];
        if (mm.length && cashIn(mm[0]) !== mm[0]) return cashIn(mm[0]);
        if (oth.length && rankOf(oth[0]) > rankOf(mine[0])) return mine[mine.length - 1];
        if (mm.length || solid(mine[0])) return mine[0];
        return mine[mine.length - 1];
      };
      let dlInfo = null, lc = null;
      // loser count for a suit contract (round 6): the long trump hand's losers per side suit (the first three rounds
      // not covered by our winners from the top), the ruffs the short trump hand can take of them, and whether drawing
      // the opponents' trumps would leave the short hand too few trumps for those ruffs
      const loserCount = () => {
        const { info, sure, need } = dlInfo, T = info[trump];
        const aLong = T.A.length >= T.B.length, sT = aLong ? T.B.length : T.A.length, oppT = T.O.length;
        const los = {}, ruffs = {}; let losTot = 0, ruffTot = 0;
        for (const s of SUITS) {
          if (s === trump) { los[s] = 0; ruffs[s] = 0; continue; }
          const I = info[s], lL = aLong ? I.A.length : I.B.length, lS = aLong ? I.B.length : I.A.length;
          const l = Math.max(0, Math.min(lL, 3) - Math.min(I.sure, 3));
          los[s] = l; losTot += l;
          ruffs[s] = sT && lS < lL ? Math.min(l, lL - lS) : 0; ruffTot += ruffs[s];
        }
        ruffTot = Math.min(ruffTot, sT);
        const kill = oppT > 0 && ruffTot > 0 && sT - Math.ceil(oppT / 2) < ruffTot;
        const dev = SUITS.some(x => x !== trump && info[x].dev > info[x].sure);
        return { los, ruffs, losTot, ruffTot, kill, allowed: 13 - (c.level + 6), dev: dev && sure < need };
      };
      const dlF = (s, rc) => {
        if (!dlInfo) dlInfo = suitCount();
        if (trump && !lc) lc = loserCount();
        const { info, sure, need } = dlInfo, I = info[s], side = !!trump && s !== trump;
        const oppT = trump ? info[trump].O.length : 0, myT = trump ? info[trump].A.length : 0, pT = trump ? info[trump].B.length : 0;
        const lho = nextSeat(seat), rho = partnerOf(lho);
        const card = s === suitOf(rc) ? rc : declCardIn(s);
        const oth = I.B, mineM = nMaster(I.A), othM = nMaster(I.B);
        const ten = oth.length >= 2 && isMaster(oth[0]) && unseenAboveN(oth[1]) === 1;
        const f = [
          s === suitOf(rc) ? 1 : 0, s === trump ? 1 : 0, s === trump && oppT ? 1 : 0, s === trump && !oppT ? 1 : 0,
          side && !oth.length && pT ? 1 : 0, side && !oth.length && pT && pT < myT ? 1 : 0,
          side && oppT && ((voidIn(lho, s) && !voidIn(lho, trump)) || (voidIn(rho, s) && !voidIn(rho, trump))) ? 1 : 0,
          Math.min(I.sure, 5), I.dev - I.sure, I.lost, mineM, sure >= need ? Math.min(I.sure, 5) : 0, I.O.length,
          I.A.length <= oth.length && mineM ? 1 : 0, ten ? 1 : 0, side && oppT && I.O.length <= 3 ? 1 : 0,
          side && !oth.length && pT && myT && SUITS.some(x => x !== trump && x !== s && !info[x].A.length && info[x].B.length) ? 1 : 0,
          I.A.length + oth.length, Math.max(I.A.length ? rankOf(I.A[0]) : -1, oth.length ? rankOf(oth[0]) : -1) < 9 ? 1 : 0,
          othM && !mineM ? 1 : 0, s === trump && sure < need ? 1 : 0,
          !isMaster(card) && !solid(card) && !(oth.length && rankOf(oth[0]) > rankOf(card)) ? 1 : 0,
          othM, s === trump && oppT && myT + pT >= 2 * oppT ? 1 : 0,
          // (the suit-contract features, set below: round 31, not spread from a second array; speed)
          0, 0, 0, 0, 0, 0,
          0, 0, 0, 0, // (round 41: the last four, set at the end; not pushed, speed)
        ];
        if (trump) {
          const n = f.length - 10;
          f[n] = s === trump && lc.kill ? 1 : 0; f[n + 1] = side && lc.ruffs[s] ? Math.min(lc.ruffs[s], 2) : 0;
          f[n + 2] = side && oppT && lc.dev && I.dev > I.sure ? 1 : 0;
          f[n + 3] = s === trump && oppT && lc.losTot - lc.ruffTot <= lc.allowed ? 1 : 0;
          f[n + 4] = side ? lc.los[s] : 0; f[n + 5] = s === trump && oppT && lc.dev ? 1 : 0;
        }
        // (round 38) trumpCtrl, longEstab, lastEntryP, lastEntryM
        let entA = 0, entB = 0; // masters outside s (and trumps) in my hand / partner's
        for (const x of SUITS) if (x !== s && x !== trump) { entA += nMaster(info[x].A); entB += nMaster(info[x].B); }
        const longA = I.A.length >= oth.length;
        const n4 = f.length - 4;
        f[n4] = s === trump && oppT && (nMaster(info[trump].A) + nMaster(info[trump].B)) > 0 ? 1 : 0;
        f[n4 + 1] = s !== trump && I.A.length + oth.length >= 7 && I.dev > I.sure && (longA ? entA + (trump ? nMaster(info[trump].A) : 0) : entB + (trump ? nMaster(info[trump].B) : 0)) > 0 ? 1 : 0;
        f[n4 + 2] = s !== trump && othM && !entB ? 1 : 0; f[n4 + 3] = s !== trump && mineM && !entA ? 1 : 0;
        return f;
      };
      const rc = declRule(), rwhy = botWhy;
      const cand = SUITS.filter(s => ofN(legal, s));
      const dlFs = {}, dlF1 = s => dlFs[s] || (dlFs[s] = dlF(s, rc)); // (each suit's features worked out once)
      if (!want) bpStash = { id: bpCalls, t, seat, kind: 'lead', make: () => cand.length > 1 ? { group: trump ? 'suit' : 'NT', opts: cand.map(s => ({ f: dlF1(s), card: s === suitOf(rc) ? rc : declCardIn(s) })) } : null };
      if (want === 'lead') return cand.length > 1 ? { group: trump ? 'suit' : 'NT', opts: cand.map(s => ({ f: dlF(s, rc), card: s === suitOf(rc) ? rc : declCardIn(s) })) } : null;
      if (cand.length < 2) return R(rwhy, rc);
      const W = BOT_DLEAD_W[trump ? 'suit' : 'NT'];
      let best = null, bs = -1e9;
      for (const s of cand) { const v = bpDot(dlF1(s), W); if (v > bs) { bs = v; best = s; } }
      return best === suitOf(rc) ? R(rwhy, rc) : R('dlFit', declCardIn(best));
    }
    // defender leading later in the hand
    const firstLead = play.tricks[0].cards[0];
    const dummyLeft = nextSeat(seat) === dummy; // dummy plays right after me
    const cand = SUITS.filter(s => ofN(legal, s));
    // cash setting tricks: our sure winners are exactly the tricks that beat the contract. With more than that, or
    // in a doubled contract (we play for the biggest penalty), cashing early mostly sets up declarer's cards instead:
    // the switch below chooses (measured with tests/heurstim.js, OVER=0..2).
    if (!OFF('setcash') && !c.doubled) {
      const toSet = defToSet(), sure = legal.filter(defSure);
      if (toSet > 0 && sure.length === toSet) return want ? null : R('L103', high(sure));
    }
    const leadCardIn = s => { // a winner, the top of a sequence or of a doubleton, else low
      const m = of(legal, s), mm = m.filter(isMaster);
      if (mm.length) return high(mm);
      const sorted = bpSortDesc(m.slice()); // (= .sort((a, b) => rankOf(b) - rankOf(a)), stable)
      if (sorted.length >= 2 && rankOf(sorted[0]) - rankOf(sorted[1]) === 1 && rankOf(sorted[0]) >= 9) return sorted[0];
      return sorted.length === 2 ? sorted[0] : low(m);
    };
    // features of leading each suit (weights fitted to double-dummy results by tests/heurfit.js)
    // (round 28) natural bids only: an artificial call (Stayman, a transfer, a cue bid, a slam try) doesn't bid its suit (js/leads.js leadNatural)
    let natB = null;
    const bidBy = (who, s) => { const a = t.auction || []; if (!natB) natB = leadNatural(a, t.vul); return a.some((x, i) => x.by === who && natB[i].includes(s)); };
    // dummy has a long suit it can run (discards for declarer's losers)
    const dmMaster = x => { for (let r = rankOf(x) + 1; r < 13; r++) { if (!(mk[BP_SUIT_IX[x[0]] * 13 + r] & 9)) return false; } return true; };
    // (round 31) dmRun[x]: the test for suit x, the same whatever s0 is: worked out once per call; speed
    let dmRun = null;
    const dummyRun = s0 => {
      if (!dmRun) { dmRun = {}; for (const x of SUITS) dmRun[x] = x !== trump && ofN(dummyCards, x) >= 4 && of(dummyCards, x).filter(dmMaster).length >= 2; }
      return SUITS.some(x => x !== s0 && dmRun[x]);
    };
    // dummy holds a tenace (two honours with exactly one unseen card between them)
    const dmTenace = dm => { const h = bpSortDesc(dm.filter(x => rankOf(x) >= 9)); for (let i = 0; i + 1 < h.length; i++) { const gap = nFree(h[i][0], 4, rankOf(h[i + 1]), rankOf(h[i])); if (gap === 1 && isMaster(h[i])) return true; } return false; };
    const myTenace = srt => { for (let i = 0; i + 1 < srt.length; i++) if (rankOf(srt[i + 1]) >= 9 && rankOf(srt[i]) - rankOf(srt[i + 1]) === 2 && !(mk[BP_SUIT_IX[srt[0][0]] * 13 + rankOf(srt[i]) - 1] & 4)) return true; return false; };
    const swF = s => {
      const dm = of(dummyCards, s), mine = of(my, s), dT = trump ? ofN(dummyCards, trump) : 0, myT = trump ? ofN(my, trump) : 0;
      const srt = bpSortDesc(mine.slice()), side = trump && s !== trump;
      // (round 31) one pass over each list for what the features ask of it (= has(r), some, every, filter(isMaster).length; speed)
      let hA = false, hK = false, hQ = false, mM = 0, mHiNM = false, mAllLo = true, dHiNM = false, dAllLo = true, dM = 0, d10 = false, dK = false;
      for (let i = 0; i < mine.length; i++) {
        const x = mine[i], ch = x[1], r = rankOf(x), m = isMaster(x);
        if (ch === 'A') hA = true; else if (ch === 'K') hK = true; else if (ch === 'Q') hQ = true;
        if (m) mM++; if (r >= 9 && !m) mHiNM = true; if (!(r < 9)) mAllLo = false;
      }
      for (let i = 0; i < dm.length; i++) {
        const x = dm[i], r = rankOf(x), m = isMaster(x);
        if (m) dM++; if (r >= 9 && !m) dHiNM = true; if (!(r < 9)) dAllLo = false; if (r >= 10) d10 = true; if (x[1] === 'K') dK = true;
      }
      return [
        signals[s] === 1 ? 1 : 0, signals[s] === -1 ? 1 : 0,
        firstLead.seat === partner && suitOf(firstLead.card) === s ? 1 : 0, firstLead.seat === seat && suitOf(firstLead.card) === s ? 1 : 0,
        s === trump ? 1 : 0,
        dummyLeft && dHiNM ? 1 : 0, !dummyLeft && dm.length && dAllLo ? 1 : 0,
        side && !dm.length && dT ? 1 : 0, side && !dm.length && voidIn(decl, s) && dT ? 1 : 0,
        hK && !hA ? 1 : 0, hQ && !hK && !hA ? 1 : 0, mM > 0 ? 1 : 0,
        mine.length, dm.length,
        srt.length >= 2 && rankOf(srt[0]) >= 8 && rankOf(srt[0]) - rankOf(srt[1]) === 1 ? 1 : 0,
        side && myT && mine.length === 2 ? 1 : 0, side && myT && mine.length === 1 ? 1 : 0,
        bidBy(decl, s) ? 1 : 0, bidBy(dummy, s) ? 1 : 0, bidBy(partner, s) ? 1 : 0,
        dM, dm.length >= 4 && d10 ? 1 : 0,
        side && voidIn(partner, s) && !voidIn(partner, trump) ? 1 : 0, voidIn(decl, s) ? 1 : 0,
        hA && !hK && !dK && !(mk[BP_SUIT_IX[s] * 13 + 11] & 1) ? 1 : 0, Math.min(2, mM) === 2 ? 1 : 0,
        s === trump && !mHiNM ? 1 : 0,
        side && voidIn(decl, s) && !voidIn(decl, trump) ? 1 : 0,
        mM > 0 && dummyRun(s) ? 1 : 0,
        !dummyLeft && dmTenace(dm) ? 1 : 0, mAllLo ? 1 : 0, myTenace(srt) ? 1 : 0,
        nFree(s, 4) / 4,
        // (round 37) dummy's ruffing value and declarer's voids: dummy holds a singleton here and trumps; a trump lead
        // while dummy is short (0-1) with trumps in a side suit; a trump lead after declarer has shown out of a side suit
        side && dm.length === 1 && dT ? 1 : 0,
        s === trump && SUITS.some(x => x !== trump && ofN(dummyCards, x) <= 1) && dT ? 1 : 0,
        s === trump && SUITS.some(x => x !== trump && voidIn(decl, x)) ? 1 : 0,
      ];
    };
    const swFs = {}, swF1 = s => swFs[s] || (swFs[s] = swF(s)); // (each suit's features worked out once)
    if (!want) { const c0 = cand.slice(); bpStash = { id: bpCalls, t, seat, kind: 'switch', make: () => c0.length > 1 ? { group: trump ? 'suit' : 'NT', opts: c0.map(s => ({ f: swF1(s), card: leadCardIn(s) })) } : null }; }
    if (want === 'switch') return cand.length > 1 ? { group: trump ? 'suit' : 'NT', opts: cand.map(s => ({ f: swF(s), card: leadCardIn(s) })) } : null;
    const W = BOT_SWITCH_W[trump ? 'suit' : 'NT'], sc = {};
    for (const s of cand) sc[s] = bpDot(swF1(s), W);
    // a crossruff: declarer has shown out of a side suit, dummy has trumps and is short in a suit we hold: lead
    // trumps (unless that gives up a trump honour)
    if (trump && sc[trump] !== undefined) {
      const dT = ofN(dummyCards, trump), mT = of(my, trump);
      const ruffable = SUITS.some(x => x !== trump && ofN(dummyCards, x) <= 1 && ofN(my, x) + (voidIn(partner, x) ? 0 : 1) >= 3 && !voidIn(decl, x));
      const cross = SUITS.some(x => x !== trump && voidIn(decl, x));
      if (dT && ruffable && cross && !mT.some(x => rankOf(x) >= 9 && !isMaster(x))) sc[trump] += 1.5;
    }
    return R('defSwitch', leadCardIn(bpFirst(cand, (a, b) => sc[b] - sc[a]))); // (= cand.sort(...)[0])
  }

  // ---------- following ----------
  const led = suitOf(trick.cards[0].card);
  const winSeat = trickWinner(trick, c.strain);
  const winCard = trick.cards.find(x => x.seat === winSeat).card;
  const pos = trick.cards.length; // 1 second hand, 2 third hand, 3 fourth hand
  const beats = card => {
    const ws = suitOf(winCard), s = suitOf(card);
    if (s === ws) return rankOf(card) > rankOf(winCard);
    return !!trump && s === trump && ws !== trump;
  };
  const partnerWinning = winSeat === partner;
  // is partner's card sure to win? (4th hand can't beat it)
  const safe = () => {
    if (!partnerWinning) return false;
    if (pos === 3) return true;
    const lhoNext = nextSeat(seat);
    const lhoCards = lhoNext === dummy && dummyUp ? dummyCards : (onDeclSide && lhoNext === partner ? pCards : null);
    if (lhoCards) { const f = of(lhoCards, led); const cand = f.length ? f : (trump ? of(lhoCards, trump) : []); return !cand.some(x => (suitOf(x) === suitOf(winCard) && rankOf(x) > rankOf(winCard)) || (trump && suitOf(x) === trump && suitOf(winCard) !== trump)); }
    return isMaster(winCard) || unseenAboveN(winCard) === 0;
  };
  const follow = of(legal, led);
  if (follow.length) {
    const winners = follow.filter(beats);
    // With dummy playing last, win as cheaply as possible when we can beat its highest follower.
    if (!want && !onDeclSide && pos === 2 && nextSeat(seat) === dummy && !safe()) {
      const dummySuit = of(dummyCards, led);
      if (dummySuit.length) {
        const dummyTop = rankOf(high(dummySuit));
        const sure = winners.filter(x => rankOf(x) > dummyTop);
        if (sure.length) return R('thirdBeatDummy', low(sure));
      }
    }
    // signal attitude when not trying to win (defender)
    const signal = () => {
      if (onDeclSide) return R('L157', low(follow));
      if (of(my, led).some(x => rankOf(x) >= 10) && trick.cards[0].seat === partner) { const spots = follow.filter(x => rankOf(x) < 9); if (spots.length) return high(spots); }
      return R('L160', low(follow));
    };
    // features of following with card x (weights fitted by tests/heurfit.js, kind follow)
    const later = []; // (= [1, 2, 3].filter(i => i > pos).map(i => SEATS[(SEATS.indexOf(trick.cards[0].seat) + i) % 4]); speed)
    for (let i = 1, l0 = SEATS.indexOf(trick.cards[0].seat); i <= 3; i++) if (i > pos) later.push(SEATS[(l0 + i) % 4]);
    const visibleOf = who => who === seat ? my : (who === dummy && dummyUp) ? dummyCards : (onDeclSide && who === partner) ? pCards : null;
    const canBeat = (who, x) => { // (round 31: = of(v, led) and some higher, without making the list; speed)
      const v = visibleOf(who); if (!v) return null;
      let has = false; const rx = rankOf(x);
      for (let i = 0; i < v.length; i++) { const y = v[i]; if (y[0] === led) { has = true; if (rankOf(y) > rx) return true; } }
      if (has) return false;
      return !!trump && led !== trump && ofN(v, trump) > 0;
    };
    const sureWin = x => beats(x) && later.every(w => sameSide(w, seat) || (canBeat(w, x) === null ? unseenAboveN(x) === 0 && !(trump && led !== trump && voidIn(w, led) && !voidIn(w, trump)) : !canBeat(w, x)));
    let toSetF = null;
    // (round 31) what flF reads that is the same for every card, worked out at its first call; speed
    let flI = false, ledHon, nextOpp, mineL, othL, left, oppN, lowF, highF, sameLed;
    const flF = (x, rc, sureW) => {
      if (!flI) {
        flI = true; ledHon = rankOf(trick.cards[0].card) >= 9; nextOpp = later.find(w => !sameSide(w, seat));
        mineL = ofN(my, led); othL = onDeclSide ? ofN(pCards, led) : 0; left = 13 - play.tricks.length + 1;
        oppN = nFree(led, 4);
        lowF = low(follow); highF = high(follow); sameLed = sameSide(trick.cards[0].seat, seat);
      }
      const b = beats(x), k = unseenAboveN(x);
      if (toSetF === null) toSetF = onDeclSide ? 0 : defToSet() - my.filter(y => suitOf(y) !== led && defSure(y)).length;
      const nb = nextOpp ? canBeat(nextOpp, x) : null;
      return [
        x === rc ? 1 : 0, x === lowF ? 1 : 0, b ? 1 : 0, sureW.includes(x) ? 1 : 0, partnerWinning && b ? 1 : 0,
        Math.min(k, 4), rankOf(x) >= 9 ? 1 : 0, Math.max(0, rankOf(x) - 8),
        pos === 1 && ledHon && b ? 1 : 0, sureW.includes(x) && toSetF <= 1 ? 1 : 0,
        nb === true ? 1 : 0, left <= 4 && b ? 1 : 0, onDeclSide && rankOf(x) >= 9 && mineL <= 2 && othL > mineL + 1 ? 1 : 0,
        b && k === 1 ? 1 : 0, pos === 1 && b && !sureW.includes(x) ? 1 : 0, mineL === 2 && rankOf(x) >= 9 ? 1 : 0,
        x === highF ? 1 : 0, sameLed ? 1 : 0,
        b && k === 1 && oppN <= 2 ? 1 : 0, b && k === 1 && oppN >= 4 ? 1 : 0, b && k === 2 && oppN <= 3 ? 1 : 0,
      ];
    };
    const followRule = () => {
      // (round 26) ovt: the declaring side, partner's card wins the trick and partner has no more of the suit; this hand
      // holds two or more masters of it and no master in another suit (no entry): overtake with the lowest master, to run
      // the suit. Notrump, and suit contracts once the opponents have no trumps.
      // tests/r19-stim.js SIDE=decl, server budget: seed def26g 6,447 boards +0.030 +- 0.009 IMPs/board (+0.009 tricks),
      // fresh def26k 9,944 boards +0.016 +- 0.009 (+0.005). Notrump only: +0.018 +- 0.008 (def26g). With opponents' trumps
      // left as well: def26g +0.034, def26k +0.010 (more boards changed, no better).
      if (onDeclSide && (!trump || !oppTrumpsLeft()) && pos >= 2 && partnerWinning && !ofN(pCards, led)) {
        const mm = follow.filter(x => isMaster(x) && beats(x));
        if (mm.length && follow.filter(isMaster).length >= 2) {
          // (round 36) ovtReach: an outside master is an entry only if partner can reach it, i.e. holds a lower card of
          // its suit, or (trumps) a card of a suit this hand is void in. BOT_OFF 'ovtReach': any outside master counts.
          const reach = x => OFF('ovtReach') || pCards.some(y => (y[0] === x[0] && rankOf(y) < rankOf(x)) || (x[0] === trump && y[0] !== led && !ofN(my, y[0])));
          const outsideMasters = my.filter(x => x[0] !== led && isMaster(x) && reach(x));
          if (!outsideMasters.length) return R('ovt', low(mm));
          // In notrump, a master opposite a void gives us no entry. Take the lead now if
          // fourth hand could beat partner's last card in the suit.
          if (!trump && pos === 2 && !safe() && !voidIn(nextSeat(seat), led) &&
              !outsideMasters.some(x => ofN(pCards, x[0]))) return R('ovtNoEntry', low(mm));
        }
      }
      if (partnerWinning && safe()) {
        // Unblock a doubleton when a forced overtake would strand partner's winners.
        if (onDeclSide && follow.length === 2 && (!trump || !oppTrumpsLeft())) {
          const top = high(follow), spot = low(follow);
          const partnerSuit = of(pCards, led);
          if (partnerSuit.length >= 2 && !beats(top)) {
            const nextWinner = high(partnerSuit);
            if (rankOf(spot) < rankOf(nextWinner) && rankOf(nextWinner) < rankOf(top) && nMaster(partnerSuit) >= 2 &&
                !pCards.some(x => x[0] !== led && isMaster(x) && ofN(my, x[0]))) return R('unblockFollow', top);
          }
        }
        // (round 36 sig36, BOT_OFF ovtrun) notrump defender: overtake partner's card with the master and run the suit when
        // after it this hand holds more of the suit than all the other hands together (the rest of the suit unseen to us)
        if (!onDeclSide && !trump && !OFF('ovtrun')) {
          const mine = of(my, led), top = high(mine);
          if (isMaster(top) && beats(top)) {
            if (mine.length - 1 > nFree(led, 3)) return R('ovtRun', top);
          }
        }
        return R('L162', signal());
      }
      if (!winners.length) return R('L163', signal());
      if (pos === 3) return R('L164', low(winners));
      if (pos === 1) {
        // second hand low, but cover an honour with an honour
        const ledCard = trick.cards[0].card;
        if (rankOf(ledCard) >= 9 && !onDeclSide) {
          const cover = winners.filter(x => rankOf(x) >= 9);
          const nextIsDummy = nextSeat(seat) === dummy && dummyUp;
          const dummyHasSeq = nextIsDummy && of(dummyCards, led).some(x => rankOf(x) === rankOf(ledCard) - 1);
          if (cover.length && !dummyHasSeq) return R('L172', low(cover));
        }
        const m = winners.filter(isMaster);
        // declaring side: partner plays fourth and holds a master that beats the card led: play low and let it win
        // (round 7)
        if (onDeclSide) {
          const pf = of(pCards, led);
          if (pf.length && isMaster(high(pf)) && rankOf(high(pf)) > rankOf(winCard)) return R('p2low', low(follow));
        }
        if (!OFF('second') && onDeclSide && m.length) return R('L182', low(m));
        // defender: take a master when it and our other sure winners beat the contract
        if (!onDeclSide && m.length) {
          if (1 + my.filter(x => suitOf(x) !== led && defSure(x)).length >= defToSet()) return R('set2', low(m));
        }
        return R('L183', low(follow));
      }
      // third hand
      // finesse: partner (our hand) led low; play the cheapest card that beats the current winner
      if (onDeclSide) {
        // card counting: the fourth hand known void wins nothing (unless it ruffs); the second hand showed out, so the
        // fourth hand holds every unseen card and a finesse can't work; otherwise finesse only against one missing card
        const fourth = nextSeat(seat), second = trick.cards[1].seat;
        if (voidIn(fourth, led)) {
          if (trump && led !== trump && oppTrumpsLeft() && !voidIn(fourth, trump)) return R('3rdRuffed', low(follow));
          if (partnerWinning) return R('p3void', low(follow)); // partner's card wins: don't waste ours (round 9)
          return R('3rdVoid', low(winners));
        }
        const k = x => unseenAboveN(x), kmin = Math.min(...winners.map(k));
        let lim = voidIn(second, led) || (kmin === 0 && (() => { const q = suitCount(); return q.sure >= q.need; })()) ? kmin : Math.max(1, kmin);
        // (round 32) finDrop: our side holds at least as many masters in the suit as the opponents hold unseen cards: every
        // card of theirs falls under the masters, so the finesse can only lose a trick. tests/r32-stim.js SIDE=decl, server
        // budget, against main: f34b 8k +0.043 +- 0.012 IMPs/board (+0.008 +- 0.002 tricks), fresh f34c 10k +0.018 +- 0.010
        // (+0.006), f34d 10k +0.007 +- 0.008 (+0.002). (Limits on the unseen count instead, U <= 2 / 3 / 4: +0.016 / +0.034 /
        // +0.041 on f34b; a guess for the drop with 2 masters against 3: no better.)
        if (lim > kmin) {
          const b = BP_SUIT_IX[led] * 13; let U = 0, top = -1, M = 0;
          for (let r = 12; r >= 0; r--) if (!(mk[b + r] & 3)) { U++; if (top < 0) top = r; }
          for (let r = 12; r > top; r--) if (mk[b + r] & 48) M++;
          if (M >= U) lim = kmin;
          // (round 36 nt36) drop9: eight ever, nine never. The opponents held four cards or fewer at this trick (U + the
          // second hand's card) and we hold two masters: play for the drop. tests/r32-stim.js SIDE=decl: nt36b 6k +0.024 +-
          // 0.009 IMPs/board (+0.005 +- 0.002 tricks), nt36c 12k +0.007 +- 0.005 (+0.003 +- 0.001), nt36d 12k +0.001 +- 0.005
          // (+0.001 +- 0.001); NT only: +0.003 +- 0.006. BOT_OFF 'drop9': off.
          else if (U + 1 <= 4 && M >= 2 && !OFF('drop9')) lim = kmin;
        }
        // the auction says the second hand has few of the opponents' remaining high cards: don't finesse
        if (lim > kmin && oppShare(second) < FIN_SHARE) lim = kmin;
        // (round 32) p3fin: partner's card wins so far and is itself the finesse (no more unseen cards above it than we would
        // finesse against, e.g. the ten led from KJT towards the ace): let it run. Against finDrop alone: f34d 10k +0.021 +-
        // 0.009 IMPs/board (+0.004 +- 0.002 tricks), f34e 10k +0.011 +- 0.008 (+0.004).
        if (partnerWinning && lim > kmin && k(winCard) <= lim) return R('p3fin', low(follow));
        // partner's card is as good as our cheapest winner (no unseen card between them): don't overtake it (round 9)
        if (partnerWinning && k(winCard) === kmin) return R('p3eq', low(follow));
        return R(lim > kmin ? '3rdFin' : '3rdTop', low(winners.filter(x => k(x) <= lim)));
      }
      // defender third hand: high, but cheapest of equals
      const top = high(winners);
      const seq = follow.filter(x => rankOf(x) <= rankOf(top) && rankOf(x) >= rankOf(winCard) && !nFree(led, 4, rankOf(x), rankOf(top)) && beats(x));
      return R('L201', seq.length ? low(seq) : top);
    };
    const rc = followRule(), rwhy = botWhy;
    // Keep the unblock and entry rules when choosing among follow cards.
    if (follow.length < 2 || rwhy === 'p2low' || rwhy === 'unblockFollow' || rwhy === 'ovtNoEntry' || rwhy === 'L162') return R(rwhy, rc);
    // the fitted choice among a few candidate cards (flF, BOT_FOLLOW_W): the rule's card, low, the cheapest winner,
    // the cheapest sure winner, high; equal cards (no unseen card between them) count once, as the lowest
    // (round 36) eqBeat: a defender in second or third seat: two cards with the trick's winning card between them (one
    // beats it, one doesn't) are not equal, though no unseen card lies between (QJ8 after the ten led and the nine gone:
    // the jack wins, the eight doesn't). Before, the cheapest winner merged into the low card and was never weighed.
    // BOT_OFF 'eqBeat': off.
    // (round 37) eqBeatDecl: the same for declarer and dummy in every seat. r32-stim SIDE=decl, 72k boards on 4 seeds:
    // +0.010 +- 0.002 IMPs/board (+0.003 tricks); every seed positive. With the endgame search (EXP end) +0.002 +- 0.006
    // (12k); r19-vsdd decl K 12 -0.000 +- 0.013 (+0.004 +- 0.003 tricks, 3k). BOT_OFF 'eqBeatDecl': off.
    const eqB = (!onDeclSide && (pos === 1 || pos === 2) && !OFF('eqBeat')) || (onDeclSide && !OFF('eqBeatDecl'));
    const equal = (x, y) => { if (eqB && beats(x) !== beats(y)) return false; const lo = Math.min(rankOf(x), rankOf(y)), hi = Math.max(rankOf(x), rankOf(y)); for (let r = lo + 1, b = BP_SUIT_IX[led] * 13; r < hi; r++) { const m = mk[b + r]; if (!(m & 4) || (!onDeclSide && m & 8) || (onDeclSide && m & 32)) return false; } return true; };
    const sureW = winners.filter(x => sureWin(x));
    const opts = [];
    for (const x of [rc, low(follow), winners.length ? low(winners) : null, sureW.length ? low(sureW) : null, high(follow)]) {
      if (!x) continue;
      let pick = x; // (rc as it is; another card: the lowest card equal to it = follow.filter(equal).reduce(lowest, x))
      if (x !== rc) for (let i = 0; i < follow.length; i++) { const y = follow[i]; if (equal(x, y) && rankOf(y) < rankOf(pick)) pick = y; }
      if (!opts.some(o => o === pick || (o !== rc && equal(o, pick)) || (o === rc && pick !== rc && equal(o, pick)))) opts.push(pick);
    }
    const group = pos >= 1 && pos <= 3 ? BP_FG[(onDeclSide ? 6 : 0) + 2 * (pos - 1) + (trump ? 1 : 0)] : (onDeclSide ? 'decl' : 'def') + pos + (trump ? 's' : 'n');
    if (want === 'follow') return opts.length > 1 ? { group, opts: opts.map(x => ({ f: flF(x, rc, sureW), card: x })) } : null;
    const W = (FL_REFIT38 && BOT_FOLLOW_W38[group]) || BOT_FOLLOW_W[group];
    if (!W || opts.length < 2) return R(rwhy, rc);
    let best = rc, bs = -1e9;
    for (const x of opts) { const v = bpDot(flF(x, rc, sureW), W); if (v > bs + 1e-9) { bs = v; best = x; } }
    return best === rc ? R(rwhy, rc) : R('flFit', best);
  }
  // void in the led suit
  if (trump && ofN(legal, trump) && !(partnerWinning && safe())) {
    const ruffs = of(legal, trump).filter(beats);
    // a defender in second seat: dummy plays next and will ruff too: ruff only above dummy's trumps; dummy follows
    // but the trick may still be partner's (an unseen card beats the best of the led card and dummy's): don't ruff
    let skip = false;
    if (ruffs.length && pos === 1 && !onDeclSide && nextSeat(seat) === dummy && dummyUp) {
      const f3 = of(dummyCards, led), t3 = of(dummyCards, trump);
      if (!f3.length && t3.length) {
        const over = ruffs.filter(x => rankOf(x) > rankOf(high(t3)));
        if (over.length) return R('ruffOver', low(over));
        skip = true;
      } else if (f3.length) {
        const best = [trick.cards[0].card, ...f3].reduce((a, b) => rankOf(b) > rankOf(a) ? b : a);
        if (unseenAboveN(best) && !voidIn(partner, led)) skip = true;
      }
    }
    // Secure the setting trick in third hand when a low ruff can be overruffed by dummy and a top trump can win.
    if (ruffs.length > 1 && pos === 2 && !onDeclSide && nextSeat(seat) === dummy && !ofN(dummyCards, led)) {
      const dummyTrumps = of(dummyCards, trump);
      if (dummyTrumps.length) {
        const dummyTop = rankOf(high(dummyTrumps));
        const over = ruffs.filter(x => rankOf(x) > dummyTop);
        if (over.length && over.length < ruffs.length) {
          const cheapest = low(over);
          if (isMaster(cheapest) && bpTricksWon(play, c).def === 13 - (c.level + 6)) return R('ruffOver', cheapest);
        }
      }
    }
    // dummy led a card that partner may beat, and our trumps may make tricks of their own: don't ruff
    if (ruffs.length && !skip && pos === 1 && !onDeclSide && trick.cards[0].seat === dummy) {
      const ledC = trick.cards[0].card;
      if (unseenAboveN(ledC) && !voidIn(partner, led) && of(my, trump).some(x => rankOf(x) >= 9)) skip = true;
    }
    // (round 23) the opponents' cards of the led suit we can't see, and the later opponents who may overruff (shown out of
    // the led suit, or none of it left unseen; not shown out of trumps)
    const ledUnseen = nFree(led, 4);
    const overruffer = w => !sameSide(w, seat) && !(w === dummy && dummyUp) && (voidIn(w, led) || !ledUnseen) && !voidIn(w, trump);
    // the declaring side second: partner plays fourth and holds a master that beats the card led: discard and let it
    // win, unless the third hand may ruff it. Fresh seed p23a2, 8,000 boards, server budget (tests/r19-stim.js SIDE=decl):
    // declarer +0.059 +- 0.011 IMPs/board, +0.014 +- 0.002 tricks (215 boards changed). (Tried, flat: ruffing with a master
    // trump when a later opponent may overruff, both sides; letting a void short-trump partner ruff in fourth seat; a defender
    // third ruffing over dummy (void, fourth) or discarding.)
    if (ruffs.length && !skip && pos === 1 && onDeclSide) {
      const pf = of(pCards, led);
      if (pf.length && isMaster(high(pf)) && rankOf(high(pf)) > rankOf(winCard) && !(oppTrumpsLeft() && overruffer(nextSeat(seat)))) skip = true;
    }
    // When both declaring hands are void, let the shorter hand take the sure ruff.
    // Keep the longer hand's trumps and use this turn to discard a loser.
    if (ruffs.length > 1 && !skip && pos === 1 && onDeclSide && !ofN(pCards, led) &&
        legal.some(x => x[0] !== trump && !isMaster(x))) {
      const partnerTrumps = of(pCards, trump);
      if (partnerTrumps.length && partnerTrumps.length < ruffs.length &&
          (isMaster(low(partnerTrumps)) || voidIn(nextSeat(seat), trump))) skip = true;
    }
    if (ruffs.length && !skip) return R('L206', low(ruffs));
  }
  // discard: as defender, signal with a high spot in a suit we like, else throw from the weakest suit
  const cands = SUITS.filter(s => s !== trump && ofN(legal, s));
  let pool = cands.length ? cands : SUITS.filter(s => ofN(legal, s));
  // keep the masters: don't throw a winner while another suit has a loser to throw
  if (want !== 'discard' && pool.length > 1) {
    const p2 = pool.filter(s => !isMaster(low(of(legal, s))));
    if (p2.length) pool = p2;
  }
  if (!trump && pool.length > 1) { const dk = discKeepM(); if (dk) { // (round 41) keep guards and long cards (DISC_KEEP)
    const rk = (arr, s) => { const o = []; for (let i = 0; i < arr.length; i++) if (arr[i][0] === s) o.push(rankOf(arr[i])); return o.sort((a, b) => b - a); };
    const p2 = pool.filter(s => { const un = []; for (let r = 12, b = BP_SUIT_IX[s] * 13; r >= 0; r--) if (!(mk[b + r] & 4)) un.push(r);
      return !bpKeepSuit(dk, onDeclSide, rk(my, s), onDeclSide ? rk(pCards, s) : [], un, ofN(dummyCards, s)); });
    if (p2.length) pool = p2;
  } }
  // features of discarding from each suit (weights fitted to double-dummy results by tests/heurfit.js)
  // (round 31: counted card by card, no lists made: mine = of(my, s), mate = partner's (declaring side), dm = dummy's (or
  // declarer's, for dummy), unseen = the unseen cards of s; the same numbers; speed)
  const dsF = s => {
    let mineN = 0, hc = 0, mineM = 0, hasK = false, hasQ = false, top = -1, mateN = 0, mateM = 0, dmN = 0, unN = 0, unA = 0;
    for (let i = 0; i < my.length; i++) {
      const x = my[i]; if (x[0] !== s) continue;
      mineN++; hc += BP_HV(x); if (isMaster(x)) mineM++;
      if (x[1] === 'K') hasK = true; else if (x[1] === 'Q') hasQ = true;
      const r = rankOf(x); if (r > top) top = r;
    }
    if (onDeclSide) for (let i = 0; i < pCards.length; i++) { const x = pCards[i]; if (x[0] === s) { mateN++; if (isMaster(x)) mateM++; } }
    dmN = ofN(seat === dummy ? pCards : dummyCards, s);
    for (let r = 0, b = BP_SUIT_IX[s] * 13; r < 13; r++) if (!(mk[b + r] & 4)) { unN++; if (r > top) unA++; }
    const myT = trump ? ofN(my, trump) : 0;
    return [
      hc, mineN, mineM, mateN, mateM, dmN,
      mineN >= dmN && dmN >= 3 ? 1 : 0, (hasK && mineN === 2) || (hasQ && mineN === 3) ? 1 : 0,
      mineN === 1 && trump && s !== trump && myT ? 1 : 0, mineN === 1 ? 1 : 0,
      signals[s] === 1 ? 1 : 0, signals[s] === -1 ? 1 : 0, !onDeclSide && suitOf(play.tricks[0].cards[0].card) === s ? 1 : 0,
      unA, unN, mineN > unN ? 1 : 0, s === trump ? 1 : 0,
    ];
  };
  const dsKey = onDeclSide ? (trump ? 'declSuit' : 'declNT') : (trump ? 'defSuit' : 'defNT');
  if (want === 'discard') return pool.length > 1 ? { group: dsKey, opts: pool.map(s => ({ f: dsF(s), card: low(of(legal, s)) })) } : null;
  if (pool.length > 1) {
    const W = BOT_DISCARD_W[dsKey], sc = {};
    for (const s of pool) sc[s] = bpDot(dsF(s), W);
    const best = bpFirst(pool, (a, b) => sc[b] - sc[a]);
    return R('discFit', low(of(legal, best)));
  }
  if (!onDeclSide) {
    const liked = pool.find(s => of(my, s).some(x => rankOf(x) >= 11) && signals[s] === undefined);
    if (liked && ofN(legal, liked) >= 3) { const spots = of(legal, liked).filter(x => rankOf(x) < 9); if (spots.length) return R('discSignal', high(spots)); }
  }
  return R('L216', low(of(legal, bpFirst(pool, (a, b) => (hcp(of(my, a)) - hcp(of(my, b))) || (ofN(my, b) - ofN(my, a))))));
}

// ===== Claims: how robots answer them, and when robots claim =====
// A claim is judged on the actual cards. A claim of n tricks is accepted when the claimer's side takes at least n
// of the remaining tricks double dummy: whatever the opponents do, the claimer's side has a line that makes n.
// (Under Law 70 doubtful points go against the claimer; a finesse that happens to work is the doubtful case this
// doesn't catch. Robots' own claims are stricter: see robotClaimCount.)
// claimSolver is an exact double-dummy search in plain JavaScript (the server can't run the WebAssembly solver,
// and the page's is asynchronous): alpha-beta as a yes/no question ("can this side take n?"), one card of each run
// of equals, a transposition table at the start of each trick keyed by the relative order of the cards left, and a
// quick count of top winners for the side on lead. Up to 7 tricks left it always finishes within the server budget
// (p99 about 2 ms), 8 tricks 90% (p99 5 ms; tests/claimtest.js); past its node budget it answers null and the
// callers fall back to claimTopTricks (the server first goes on searching over several requests: claimHoldsStep).
const CL_SUIT = { S: 0, H: 1, D: 2, C: 3 }, CL_BUDGET = { budget: true };
// Node budgets (about 0.1 microseconds a node in Node since round 21): answering a claim, and a robot deciding whether to claim (tried at
// each of its leads). The server has 10 ms of CPU for a whole request; a practice table in the page has more time.
const CLAIM_NODES = 20000, ROBOT_CLAIM_NODES = 6000;
const CLAIM_NODES_PAGE = 300000, ROBOT_CLAIM_NODES_PAGE = 30000;
const clBits = m => { m -= (m >>> 1) & 0x55555555; m = (m & 0x33333333) + ((m >>> 2) & 0x33333333); return (((m + (m >>> 4)) & 0x0F0F0F0F) * 0x01010101) >>> 24; };
const clTop = m => 31 - Math.clz32(m); // highest rank in a mask, -1 if none
const clLow = m => 31 - Math.clz32(m & -m);
const clPC = new Uint8Array(1 << 13); for (let m = 1; m < 1 << 13; m++) clPC[m] = clPC[m >> 1] + (m & 1); // bits set in a 13-bit rank mask (speed)

// A suit's key (claimSolver's suitKey) with the card of rank r taken out (M: the suit's cards below r, others may be
// set): its 2 bits go, the bits of the cards below it stay and the rest moves down 2 (speed: suitKey from the key before)
function clKeyDel(v, r, M) { const i2 = 2 * clPC[M & ((1 << r) - 1)]; return ((v >>> (i2 + 2)) << i2) | (v & ((1 << i2) - 1)); }

// The position on a table: remaining cards as rank masks h[seat * 4 + suit] (seats in SEATS order), the trump suit
// (-1 at no trumps), the leader of the trick in progress and the cards already played to it. `hands` (remaining
// cards by seat) replaces the real ones, for trying other layouts.
function claimPos(t, hands) {
  const play = t.play, c = t.contract, h = new Array(16).fill(0);
  for (let i = 0; i < 4; i++) { const hh = hands ? hands[SEATS[i]] : remainingHand(t.hands, play, SEATS[i]); for (let q = 0; q < hh.length; q++) { const x = hh[q]; h[i * 4 + CL_SUIT[x[0]]] |= 1 << rankOf(x); } }
  const tr = play.tricks[play.tricks.length - 1], open = !!(tr && tr.cards.length < 4);
  const cur = open ? tr.cards.map(pc => [SEATS.indexOf(pc.seat), CL_SUIT[pc.card[0]], rankOf(pc.card)]) : [];
  return { h, trump: c.strain === 'N' ? -1 : CL_SUIT[c.strain], leader: SEATS.indexOf(open ? tr.leader : playTurn(play, c)), cur };
}

// side: 0 for N-S, 1 for E-W. Returns { win(n), value(), nodes() }: win(n) says whether `side` takes at least n of
// the remaining tricks (the one in progress included), value() how many it takes; both null past maxNodes.
let clTable = null, clBufs = null;
const clNewTT = () => { const n = 1 << 16; return { E: new Int32Array(n * 8), mask: n - 1, gen: 0 }; };
function clTT() { // 2^16 entries, made once; entry i is E[8i ... 8i + 7]: the 4 key words, the solve's gen, lo, hi, best (one cache line half)
  if (!clTable) clTable = clNewTT();
  return clTable;
}
function claimSolver(pos, side, maxNodes = CLAIM_NODES, share = null) { // share: {} kept by the caller (the same side and trumps), so its solves share the transposition table
  const h = new Int32Array(16), trump = pos.trump, k0 = pos.cur.length;
  // the cards of every trick on the search path (index: 4 * trick + place in the trick), the moves tried there and
  // the keys kept for the search after the card that ends a trick: scratch tables shared by all solvers (a search
  // runs to its end before another starts; win() puts back the cards of the trick in progress)
  if (!clBufs) clBufs = { tSeat: new Int8Array(56), tSuit: new Int8Array(56), tRank: new Int8Array(56), mvBuf: new Int32Array(56 * 14), kBuf: new Int32Array(56 * 14 * 4), kOk: new Uint8Array(56 * 14), kW: new Int8Array(56 * 14), kH: new Int32Array(56 * 14), tWin: new Int8Array(56), tM: new Int32Array(56), tK: new Int32Array(56), tKA: new Int32Array(56 * 4) };
  // tWin[b + k]: the place (index) of the card winning the trick so far after card k; tM[b + su]: the trick's cards
  // in suit su so far (b, the trick's first index, is a multiple of 4); tK[b + su]: suit su's key (suitKey) at the
  // start of the trick (speed)
  const { tSeat, tSuit, tRank, mvBuf, kBuf, kOk, kW, kH, tWin, tM, tK, tKA } = clBufs;
  const setCur = () => {
    tM.fill(0);
    for (let k = 0; k < k0; k++) { const q = pos.cur[k], w = tWin[k - 1]; tSeat[k] = q[0]; tSuit[k] = q[1]; tRank[k] = q[2]; tM[q[1]] |= 1 << q[2]; tWin[k] = !k ? 0 : (q[1] === tSuit[w] ? q[2] > tRank[w] : q[1] === trump) ? k : w; }
  };
  let cards = 0; for (let i = 0; i < 16; i++) { h[i] = pos.h[i]; cards += clBits(h[i]); }
  const L0 = (cards + k0) / 4;
  let leader = pos.leader, left = L0, nodes = 0;

  // Bounds on the tricks `side` takes from a trick's start, into bLo / bHi (round 32: one pass over the hands for
  // what were quick(), topTrumps() and most(), same values) (speed).
  // quick: tricks the side on lead (L) can surely take straight off. In a trump contract where the opponents have
  // trumps, only the leader's top trumps count, plus its side winners if those top trumps draw the opponents' trumps.
  // Otherwise: the leader's winners, or the leader's winners, then a low card to partner's winners in one suit and
  // partner's winners elsewhere (when neither hand has to throw a counted winner meanwhile). A hand's winners in a
  // suit while it keeps the lead (cash): its cards above every other card in the suit, and all of them once the
  // opponents are out of the suit and partner can't be forced to overtake.
  // topTrumps: sure tricks for a side however play goes: in a trump contract, trumps in one hand above all the
  // other side's trumps. most: at most this many tricks for a side: a trick won in a suit uses up a card of it in
  // each of its hands, so no more than the longer holding (plus, in a trump contract, one trick per trump it holds).
  let bHi = 0;
  function bounds() {
    const L = leader, P = L ^ 2, A = (L + 1) & 3, B = (L + 3) & 3, mine = (L & 1) === side;
    let q = -1;
    let tS = 0, tO = 0; // topTrumps(side), topTrumps(side ^ 1)
    if (trump >= 0) {
      const tL = h[L * 4 + trump], tP = h[P * 4 + trump], tA = h[A * 4 + trump], tB = h[B * 4 + trump];
      const oppTr = Math.max(clPC[tA], clPC[tB]);
      if (oppTr) {
        const tops = tL ? clPC[tL >>> (clTop(tP | tA | tB) + 1)] : 0;
        if (tops < oppTr) q = tops;
      }
      const hiO = clTop(tA | tB) + 1, hiM = clTop(tL | tP) + 1; // (above the leader's opponents' trumps, above the leader's side's)
      const tMine = Math.max(clPC[tL >>> hiO], clPC[tP >>> hiO]), tOpp = Math.max(clPC[tA >>> hiM], clPC[tB >>> hiM]);
      if (mine) { tS = tMine; tO = tOpp; } else { tS = tOpp; tO = tMine; }
    }
    let nM = 0, nO = 0; // most(): the leader's side, the other side (before the cap at left)
    let lc = 0, pc = 0, lw0 = 0, lw1 = 0, lw2 = 0, lw3 = 0, pw0 = 0, pw1 = 0, pw2 = 0, pw3 = 0;
    for (let su = 0; su < 4; su++) {
      const mL = h[L * 4 + su], mP = h[P * 4 + su], mA = h[A * 4 + su], mB = h[B * 4 + su];
      const cL = clPC[mL], cP = clPC[mP], cA = clPC[mA], cB = clPC[mB];
      if (su === trump) { nM += cL + cP; nO += cA + cB; } else { nM += cL > cP ? cL : cP; nO += cA > cB ? cA : cB; }
      if (q < 0) {
        const ab = cA > cB ? cA : cB;
        let lw = 0, pw = 0;
        if (mL) { const tops = clPC[mL >>> (clTop(mP | mA | mB) + 1)]; lw = tops >= ab && (!mP || clTop(mP) < clLow(mL)) ? cL : tops; }
        if (mP) { const tops = clPC[mP >>> (clTop(mL | mA | mB) + 1)]; pw = tops >= ab && (!mL || clTop(mL) < clLow(mP)) ? cP : tops; }
        lc += lw; pc += pw;
        if (su === 0) { lw0 = lw; pw0 = pw; } else if (su === 1) { lw1 = lw; pw1 = pw; } else if (su === 2) { lw2 = lw; pw2 = pw; } else { lw3 = lw; pw3 = pw; }
      }
    }
    if (q < 0) {
      let best = lc;
      for (let s = 0; s < 4; s++) {
        const pw = s === 0 ? pw0 : s === 1 ? pw1 : s === 2 ? pw2 : pw3, mL = h[L * 4 + s];
        if (!pw || !mL || clTop(mL) > clTop(h[P * 4 + s])) continue; // needs a low card to cross with
        const lcs = lc - (s === 0 ? lw0 : s === 1 ? lw1 : s === 2 ? lw2 : lw3);
        if (lcs + pc <= left && lcs + pc > best) best = lcs + pc;
      }
      q = Math.min(best, left);
    }
    if (nM > left) nM = left;
    if (nO > left) nO = left;
    const mostS = mine ? nM : nO, mostO = mine ? nO : nM;
    bHi = Math.min(mine ? left : left - q, left - tO, mostS);
    return Math.max(mine ? q : 0, tS, left - mostO);
  }
  // The transposition table (shared by all solvers, one at a time: entries of another solve count as empty). The key
  // is, suit by suit, who holds each remaining card from the top (relative ranks only), and the leader. An entry
  // holds bounds on the tricks this side takes from the position and the lead that settled it; an entry may be
  // overwritten by another position, which only loses the bounds.
  const T = share && share.T || clTT(); // (share.T: a table of the caller's own, claimHoldsStep)
  const gen = share && share.gen === T.gen && share.trump === trump && share.side === side ? T.gen : (T.gen = (T.gen + 1) | 0);
  if (share) { share.gen = gen; share.trump = trump; share.side = side; }
  const ES = T.E, tmask = T.mask;
  let key0 = 0, key1 = 0, key2 = 0, key3 = 0;
  function suitKey(su) { // (the holder's 2 bits, 0-3, are bit r of h[4 + su] | h[12 + su] and of h[8 + su] | h[12 + su])
    const b = h[4 + su], c = h[8 + su], d = h[12 + su], B = b | d, C = c | d;
    let v = 1;
    for (let m = h[su] | B | c; m;) { const r = 31 - Math.clz32(m); m ^= 1 << r; v = (v << 2) | ((B >>> r) & 1) | (((C >>> r) & 1) << 1); }
    return v;
  }
  function keyOf() { key0 = suitKey(0) | (leader << 28); key1 = suitKey(1); key2 = suitKey(2); key3 = suitKey(3); }
  // At the 4th card of a trick each candidate card changes only its own suit's key: the suits' keys after the first
  // three cards, tKA[4 * (b + 2) ...], kept as each card is played (round 22: the card's suit's key with its 2 bits
  // deleted, keyDel, from the keys before it, tKA[4 * (b + k - 1) ...] or tK[b ...] at the trick's first card) (speed)

  function keyHash() { // the current key's table index
    let x = Math.imul(key0 ^ Math.imul(key1, 0x9E3779B1) ^ Math.imul(key2, 0x85EBCA77) ^ Math.imul(key3, 0xC2B2AE3D), 0x27D4EB2F);
    x ^= x >>> 15;
    return x & tmask;
  }
  function slot(i) { // where the current key (of index i) lives (or would): >= 0 if found, ~slot if not
    const j = i << 3;
    return ES[j + 4] === gen && ES[j] === key0 && ES[j + 1] === key1 && ES[j + 2] === key2 && ES[j + 3] === key3 ? i : ~i;
  }
  function put(i, lo, hi, best) { const j = i << 3; ES[j] = key0; ES[j + 1] = key1; ES[j + 2] = key2; ES[j + 3] = key3; ES[j + 4] = gen; ES[j + 5] = lo; ES[j + 6] = hi; ES[j + 7] = best; }
  let lastBest = -1; // the lead that settled the last trick searched from its start
  // The cards worth trying at place i of the search path (one of each run of equals), likeliest best first, into
  // mvBuf[i * 14 ...] (the move in the low 8 bits); returns how many. Leads and cards out of the led suit only:
  // trick() makes the follow-suit list itself (round 32: the unused copy here dropped).
  function moves(seat, k, b, best) {
    const o0 = (b + k) * 14;
    let n = 0;
    const led = k ? tSuit[b] : -1;
    const w = k ? tWin[b + k - 1] : b;
    const partnerWins = k > 0 && (tSeat[w] & 1) === (seat & 1);
    // The scores of one suit's cards all differ (on lead my cards above all the others' are one run, so one card),
    // so the cards are made from the lowest up, for fewer moves in the sort (the order is the same: equal scores only
    // come from different suits, made in suit order) (speed)
    if (!k) {
      for (let su = 0; su < 4; su++) {
        const m = h[seat * 4 + su]; if (!m) continue;
        const others = h[((seat + 1) & 3) * 4 + su] | h[((seat + 2) & 3) * 4 + su] | h[((seat + 3) & 3) * 4 + su];
        const all = others | m, top = clTop(others), pTop = clTop(h[(seat ^ 2) * 4 + su]);
        for (let x = m; x;) {
          const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
          if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue; // equal to my next card up, which stands for both
          const s = best >= 0 && best >> 4 === su && clPC[all >>> (r + 1)] === (best & 15) ? 1000 : r > top ? 100 + clPC[m] : (pTop === top && top >= 0 ? 50 : 0) - r;
          // (one word per move: score, then 15 - its place in the generation order, so equal scores keep that order, then the move)
          const pk = ((s + 128) << 12) | ((15 - n) << 8) | (su << 4) | r;
          let i = n++;
          while (i > 0 && mvBuf[o0 + i - 1] < pk) { mvBuf[o0 + i] = mvBuf[o0 + i - 1]; i--; }
          mvBuf[o0 + i] = pk;
        }
      }
      return n;
    }
    // Out of the led suit (trick() calls this only then, so su !== led): a card that wins the trick so far scores
    // 60 - r, others 3 * (cards in the suit) - r, less 30 for a trump; here as s + 128 with each suit's parts
    // worked out once (round 32, speed; the same scores as before)
    const wS = tSuit[w], wR = tRank[w];
    for (let su = 0; su < 4; su++) {
      const m = h[seat * 4 + su]; if (!m) continue;
      const others = h[((seat + 1) & 3) * 4 + su] | h[((seat + 2) & 3) * 4 + su] | h[((seat + 3) & 3) * 4 + su] | tM[b + su];
      const c1 = 128 + 3 * clPC[m] - (su === trump ? 30 : 0), thr = partnerWins ? 13 : su === wS ? wR : su === trump ? -1 : 13, sb = su << 4; // (a card above thr wins the trick so far)
      for (let x = m; x;) {
        const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
        if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue; // equal to my next card up, which stands for both
        const pk = ((r > thr ? 188 - r : c1 - r) << 12) | ((15 - n) << 8) | sb | r;
        let i = n++;
        while (i > 0 && mvBuf[o0 + i - 1] < pk) { mvBuf[o0 + i] = mvBuf[o0 + i - 1]; i--; }
        mvBuf[o0 + i] = pk;
      }
    }
    return n;
  }
  function trick(k, need, best) { // best: at the start of a trick, the lead that settled this position before
    if (++nodes > maxNodes) throw CL_BUDGET;
    const b = (L0 - left) * 4, seat = (leader + k) & 3, isMax = (seat & 1) === side, o0 = (b + k) * 14;
    let n = 0;
    if (k && h[seat * 4 + tSuit[b]]) { // following suit (most nodes; round 30, speed: not in moves()): the cards that beat
      // the trick so far (when partner isn't winning it), lowest first, then the others, lowest first (round 22: the
      // order a sort by score gave, all scores differing; a run of equals never spans thr, the card at thr being in the trick)
      const led = tSuit[b], w = tWin[b + k - 1], m = h[seat * 4 + led];
      const others = h[((seat + 1) & 3) * 4 + led] | h[((seat + 2) & 3) * 4 + led] | h[((seat + 3) & 3) * 4 + led] | tM[b + led];
      const thr = (tSeat[w] & 1) === (seat & 1) ? 13 : led === tSuit[w] ? tRank[w] : led === trump ? -1 : 13;
      const lowM = thr < 0 ? 0 : m & ((1 << (thr + 1)) - 1);
      for (let x = m ^ lowM; x;) {
        const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
        if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue;
        mvBuf[o0 + n++] = (led << 4) | r;
      }
      for (let x = lowM; x;) {
        const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
        if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue;
        mvBuf[o0 + n++] = (led << 4) | r;
      }
    } else n = moves(seat, k, b, k ? -1 : best);
    if (k === 3) { // a card that ends the trick in a position whose bounds settle it
      const q3 = 4 * (b + 2), sk0 = tKA[q3], sk1 = tKA[q3 + 1], sk2 = tKA[q3 + 2], sk3 = tKA[q3 + 3];
      // (round 32, speed: the card stays in h and leader / left as they are; clKeyDel counts only the cards below it)
      const w2 = tWin[b + 2], wS = tSuit[w2], wR = tRank[w2], wSeat = tSeat[w2], left1 = left - 1;
      for (let i = 0; i < n; i++) {
        const mv = mvBuf[o0 + i] & 255, su = mv >> 4;
        const w = (su === wS ? (mv & 15) > wR : su === trump) ? seat : wSeat, nd = need - ((w & 1) === side ? 1 : 0);
        kW[o0 + i] = w; // (kept for the search below)
        let res = -1;
        kOk[o0 + i] = 0;
        if (nd <= 0) res = 1; else if (nd > left1) res = 0;
        else if (left1 > 1) {
          const M = h[su] | h[4 + su] | h[8 + su] | h[12 + su];
          if (su === 0) { key0 = clKeyDel(sk0, mv & 15, M); key1 = sk1; key2 = sk2; key3 = sk3; }
          else if (su === 1) { key0 = sk0; key1 = clKeyDel(sk1, mv & 15, M); key2 = sk2; key3 = sk3; }
          else if (su === 2) { key0 = sk0; key1 = sk1; key2 = clKeyDel(sk2, mv & 15, M); key3 = sk3; }
          else { key0 = sk0; key1 = sk1; key2 = sk2; key3 = clKeyDel(sk3, mv & 15, M); }
          key0 |= w << 28;
          const q = (o0 + i) * 4, hx = keyHash(); kBuf[q] = key0; kBuf[q + 1] = key1; kBuf[q + 2] = key2; kBuf[q + 3] = key3; kOk[o0 + i] = 1; kH[o0 + i] = hx;
          const j = slot(hx); if (j >= 0) res = ES[(j << 3) + 5] >= nd ? 1 : ES[(j << 3) + 6] < nd ? 0 : -1;
        }
        if (res === (isMax ? 1 : 0)) return isMax;
      }
    }
    if (k === 3) { // (round 30, speed) the trick's last card: nothing reads its place in the trick tables (tSeat ... tM) after it
      for (let i = 0; i < n; i++) {
        const mv = mvBuf[o0 + i] & 255, su = mv >> 4, bit = 1 << (mv & 15);
        h[seat * 4 + su] ^= bit;
        const w = kW[o0 + i], old = leader;
        leader = w; left--;
        const res = search(need - ((w & 1) === side ? 1 : 0), kOk[o0 + i] ? (o0 + i) * 4 : -1);
        leader = old; left++;
        h[seat * 4 + su] ^= bit;
        if (res === isMax) return res;
      }
      return !isMax;
    }
    tSeat[b + k] = seat;
    for (let i = 0; i < n; i++) {
      const mv = mvBuf[o0 + i] & 255, su = mv >> 4, r = mv & 15, bit = 1 << r;
      h[seat * 4 + su] ^= bit; tSuit[b + k] = su; tRank[b + k] = r;
      if (k < 3 && left > 2) { // the suits' keys after this card (only its own suit's changes; the 4th card's table look needs them with 2+ tricks left after it)
        const q = 4 * (b + k), p = k ? q - 4 : -1;
        if (k) { tKA[q] = tKA[p]; tKA[q + 1] = tKA[p + 1]; tKA[q + 2] = tKA[p + 2]; tKA[q + 3] = tKA[p + 3]; }
        else { tKA[q] = tK[b]; tKA[q + 1] = tK[b + 1]; tKA[q + 2] = tK[b + 2]; tKA[q + 3] = tK[b + 3]; }
        tKA[q + su] = clKeyDel(tKA[q + su], r, h[su] | h[4 + su] | h[8 + su] | h[12 + su]);
      }
      let res;
      if (k) { const w = tWin[b + k - 1]; tWin[b + k] = (su === tSuit[w] ? r > tRank[w] : su === trump) ? b + k : w; } else tWin[b] = b;
      tM[b + su] ^= bit;
      res = trick(k + 1, need);
      h[seat * 4 + su] ^= bit; tM[b + su] ^= bit;
      if (res === isMax) {
        if (!k) lastBest = (su << 4) | clPC[(h[su] | h[4 + su] | h[8 + su] | h[12 + su]) >>> (r + 1)];
        return res;
      }
    }
    if (!k) lastBest = -1;
    return !isMax;
  }
  function search(need, kq = -1) { // at the start of a trick; kq: where kBuf holds this position's key, if it does
    if (need <= 0) return true;
    if (need > left) return false;
    if (left === 1) { // the last trick: one card each
      let w = -1, ws = 0, wr = 0;
      for (let i = 0; i < 4; i++) {
        const s = (leader + i) & 3; let su = 0; while (su < 3 && !h[s * 4 + su]) su++; // (never past this seat's suits)
        const r = clTop(h[s * 4 + su]);
        if (w < 0 || (su === ws ? r > wr : su === trump)) { w = s; ws = su; wr = r; }
      }
      return (w & 1) === side;
    }
    let hx;
    if (kq >= 0) { key0 = kBuf[kq]; key1 = kBuf[kq + 1]; key2 = kBuf[kq + 2]; key3 = kBuf[kq + 3]; hx = kH[kq >> 2]; } else { keyOf(); hx = keyHash(); }
    let i = slot(hx), lo, hi, best = -1;
    if (i >= 0) { lo = ES[(i << 3) + 5]; hi = ES[(i << 3) + 6]; best = ES[(i << 3) + 7]; }
    else {
      lo = bounds(); hi = bHi;
      put(~i, lo, hi, -1);
    }
    if (lo >= need) return true;
    if (hi < need) return false;
    const k0_ = key0, k1 = key1, k2 = key2, k3 = key3, b = (L0 - left) * 4;
    tK[b] = key0 & 0x0FFFFFFF; tK[b + 1] = key1; tK[b + 2] = key2; tK[b + 3] = key3;
    lastBest = -1;
    const res = trick(0, need, best);
    if (res) lo = need; else hi = need - 1;
    if (lastBest >= 0) best = lastBest;
    key0 = k0_; key1 = k1; key2 = k2; key3 = k3;
    i = slot(hx);
    if (i >= 0) { lo = Math.max(lo, ES[(i << 3) + 5]); hi = Math.min(hi, ES[(i << 3) + 6]); } else i = ~i; // (another position may have taken the slot meanwhile)
    put(i, lo, hi, best);
    return res;
  }
  function win(n) {
    setCur();
    if (k0) for (let su = 0; su < 4; su++) tKA[4 * (k0 - 1) + su] = suitKey(su); // the keys after the trick in progress's cards so far
    try { return n <= 0 ? true : n > L0 ? false : k0 ? trick(k0, n) : search(n); } catch (e) { if (e === CL_BUDGET) return null; throw e; }
  }
  return {
    win,
    value() {
      let lo = 0, hi = L0;
      while (lo < hi) { const mid = (lo + hi + 1) >> 1, r = win(mid); if (r === null) return null; if (r) lo = mid; else hi = mid - 1; }
      return lo;
    },
    nodes: () => nodes,
  };
}

// Does the claimer's side take at least n of the remaining tricks double dummy? null if too big to work out.
function claimHolds(t, by, n, maxNodes = CLAIM_NODES) {
  const left = 13 - completedTricks(t.play).length;
  if (n <= 0) return true;
  if (n > left) return false;
  return claimSolver(claimPos(t), SEATS.indexOf(by) & 1, maxNodes).win(n);
}
// claimHolds spread over several calls (round 32, the server's answer to a claim the first search can't settle:
// js/table.js claimAnswer, src/table-room.js claimThink): each call searches up to maxNodes more nodes, going on
// from the work of the calls before with the same st ({}, kept in memory by the caller) through a transposition
// table of its own (st.T), which no other search uses; a claim answered in other requests in between only costs
// some of that work (its solve starts a new gen). CLAIM_STEPS calls of CLAIM_NODES settle about as many claims as
// one search of CLAIM_STEPS * CLAIM_NODES nodes (300,000, a practice table's CLAIM_NODES_PAGE): with 8 tricks left
// all true claims on tests/claimtest.js-style positions, 9 99%, 10 87%, 11 64% (one search of CLAIM_NODES: 85%, 71%, 25%, 17%).
const CLAIM_STEPS = 15;
let clClaimTT = null;
function claimHoldsStep(t, by, n, maxNodes, st) {
  const left = 13 - completedTricks(t.play).length;
  if (n <= 0) return true;
  if (n > left) return false;
  if (!st.T) st.T = clClaimTT || (clClaimTT = clNewTT());
  return claimSolver(claimPos(t), SEATS.indexOf(by) & 1, maxNodes, st).win(n);
}
// A robot's answer to a claim of n tricks by `by`: exact when the search finishes, otherwise only a claim within
// the conservative count of sure winners is accepted. A concession of everything is always accepted.
function claimAccept(t, by, n, maxNodes = CLAIM_NODES) {
  if (n === 0) return true;
  const r = claimHolds(t, by, n, maxNodes);
  return r !== null ? r : n <= claimTopTricks(t, by);
}
// How many of the remaining tricks the claimer's side takes double dummy (the conservative count if too big).
function sureTricks(t, claimer) {
  const v = claimSolver(claimPos(t), SEATS.indexOf(claimer) & 1).value();
  return v !== null ? v : claimTopTricks(t, claimer);
}

// The claim a robot on lead at the start of a trick (seat) would make for its side, or null. It is the number of
// tricks its side takes double dummy, and only if that number doesn't depend on where the cards the robot can't
// see lie: it must hold for every way those cards could be split between the two hands it can't see (keeping
// to suits they have shown out of), so the claim needs no finesse or guess. Unseen cards next to each other in
// rank count as one group (only how many of a group each hand holds is varied). With more layouts than
// maxLayouts, or past the node budget, the robot doesn't claim. known: the answer already worked out elsewhere (the
// page's DD worker, js/dds-worker.js; the same function on the same position), returned as is.
function robotClaimCount(t, seat, maxNodes = CLAIM_NODES, maxLayouts = 120, known = undefined) {
  if (known !== undefined) return known;
  const play = t.play, c = t.contract;
  const tr = play.tricks[play.tricks.length - 1];
  if (!tr || tr.cards.length < 4) return null;
  const left = 13 - completedTricks(play).length;
  if (left < 2) return null;
  const side = SEATS.indexOf(seat) & 1;
  const dummy = partnerOf(c.declarer);
  const hidden = SEATS.filter(s => s !== seat && s !== dummy);
  const rem = {}; for (const s of SEATS) rem[s] = remainingHand(t.hands, play, s);
  const out = { [hidden[0]]: new Set(), [hidden[1]]: new Set() }; // suits each has shown out of
  for (const x of play.tricks) for (const pc of x.cards.slice(1)) if (pc.card[0] !== x.cards[0].card[0] && out[pc.seat]) out[pc.seat].add(x.cards[0].card[0]);
  const seenCards = new Set(SEATS.filter(s => !hidden.includes(s)).flatMap(s => rem[s]));
  const pool = [...rem[hidden[0]], ...rem[hidden[1]]].sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(b) - rankOf(a));
  const groups = []; // runs of unseen cards with no seen card between them
  for (const x of pool) {
    const g = groups[groups.length - 1], y = g && g[g.length - 1];
    let together = !!y && y[0] === x[0];
    for (let r = rankOf(x) + 1; together && r < rankOf(y); r++) if (seenCards.has(x[0] + RANKS[r])) together = false;
    if (together) g.push(x); else groups.push([x]);
  }
  const nA = rem[hidden[0]].length, after = [];
  for (let i = groups.length - 1, n = 0; i >= 0; i--) { after[i] = n; n += groups[i].length; }
  const layouts = [];
  const pick = (gi, a, got) => { // how many of each group hidden[0] holds
    if (layouts.length > maxLayouts) return;
    if (gi === groups.length) { layouts.push(a.slice()); return; }
    const g = groups[gi], s = g[0][0];
    for (let k = 0; k <= g.length; k++) {
      if (got + k > nA || got + k + after[gi] < nA) continue;
      if ((k > 0 && out[hidden[0]].has(s)) || (k < g.length && out[hidden[1]].has(s))) continue;
      a.push(k); pick(gi + 1, a, got + k); a.pop();
    }
  };
  // (round 22) count the layouts first (the same choices as pick, by groups from the last, cnt[got]: the ways to finish
  // with `got` cards dealt to hidden[0]), so a position with too many returns null without listing them (speed)
  let cnt = new Float64Array(nA + 1); cnt[nA] = 1;
  for (let gi = groups.length - 1; gi >= 0; gi--) {
    const g = groups[gi], s = g[0][0], nx = new Float64Array(nA + 1);
    for (let got = 0; got <= nA; got++) {
      let w = 0;
      for (let k = 0; k <= g.length; k++) {
        if (got + k > nA || got + k + after[gi] < nA) continue;
        if ((k > 0 && out[hidden[0]].has(s)) || (k < g.length && out[hidden[1]].has(s))) continue;
        w += cnt[got + k];
      }
      nx[got] = w;
    }
    cnt = nx;
  }
  if (cnt[0] > maxLayouts) return null;
  pick(0, [], 0);
  if (layouts.length > maxLayouts) return null;
  // the exact solve after counting the layouts: a position with too many layouts returns null without it (round 19 audit, -22% solver nodes)
  const S = claimSolver(claimPos(t), side, left > 8 ? Math.min(500, maxNodes) : maxNodes); // early in the play only the plainest claims
  const v = S.value();
  if (v === null) return null;
  let budget = maxNodes - S.nodes();
  for (const a of layouts) {
    const hands = { ...rem, [hidden[0]]: [], [hidden[1]]: [] };
    groups.forEach((g, i) => g.forEach((x, j) => hands[j < a[i] ? hidden[0] : hidden[1]].push(x)));
    if (budget <= 0) return null;
    const L = claimSolver(claimPos(t, hands), side, budget);
    const r = L.win(v);
    budget -= L.nodes();
    if (r !== true) return null; // fails in some layout (or too big to tell): not obvious
  }
  return v;
}

// What robotClaimCount's answer depends on (the deal, the cards played, the contract, the seat, the budgets): the key
// under which the page keeps the worker's answer (js/table.js robotClaim).
function robotClaimKey(t, seat, maxNodes = CLAIM_NODES, maxLayouts = 120) {
  return [SEATS.map(s => t.hands[s].join('')).join(','), t.play.tricks.map(tr => tr.leader + tr.cards.map(pc => pc.seat + pc.card).join('')).join('|'),
    t.contract.level + t.contract.strain + t.contract.declarer, seat, maxNodes, maxLayouts].join(';');
}

// The conservative count used when the exact search is too big: winners that can't be lost (cards in the hand on
// lead, side suits only once the opponents' trumps are drawn), and nothing at all if the opponents are on lead or a
// trick is in progress. exactTricks is the plain minimax (every card tried), kept as the reference for tests.
function exactTricks(t, claimer) {
  const c = t.contract, trump = c.strain === 'N' ? null : c.strain;
  const rem = {}; for (const s of SEATS) rem[s] = remainingHand(t.hands, t.play, s).slice();
  const cur = t.play.tricks.length && t.play.tricks[t.play.tricks.length - 1].cards.length < 4 ? t.play.tricks[t.play.tricks.length - 1].cards.slice() : [];
  const ours = s => sameSide(s, claimer);
  const beats = (x, y, led) => { // does card x beat card y (y currently winning)?
    if (suitOf(x) === suitOf(y)) return rankOf(x) > rankOf(y);
    if (trump && suitOf(x) === trump) return true;
    return false;
  };
  function go(trick, turn) {
    if (SEATS.every(s => !rem[s].length) && !trick.length) return 0;
    let cards = rem[turn];
    if (trick.length) { const f = cards.filter(x => suitOf(x) === suitOf(trick[0].card)); if (f.length) cards = f; }
    const max = ours(turn);
    let best = max ? -1 : 99;
    for (const card of [...new Set(cards)]) {
      const i = rem[turn].indexOf(card); rem[turn].splice(i, 1);
      const nt = trick.concat([{ seat: turn, card }]);
      let v;
      if (nt.length === 4) {
        let w = nt[0]; for (const pc of nt.slice(1)) if (beats(pc.card, w.card)) w = pc;
        v = (ours(w.seat) ? 1 : 0) + go([], w.seat);
      } else v = go(nt, nextSeat(turn));
      rem[turn].splice(i, 0, card);
      if (max ? v > best : v < best) best = v;
    }
    return best;
  }
  const turn = cur.length ? nextSeat(cur[cur.length - 1].seat) : playTurn(t.play, c);
  return go(cur, turn);
}
function claimTopTricks(t, claimer) {
  const c = t.contract, play = t.play, hands = t.hands;
  const left = remainingHand(hands, play, claimer).length;
  const tr = play.tricks[play.tricks.length - 1];
  if (tr && tr.cards.length && tr.cards.length < 4) return 0; // mid-trick: only exact endings are accepted
  const leader = playTurn(play, c);
  const trump = c.strain === 'N' ? null : c.strain;
  const o1 = nextSeat(claimer), o2 = partnerOf(o1);
  const oppHands = [remainingHand(hands, play, o1), remainingHand(hands, play, o2)];
  const opp = [...oppHands[0], ...oppHands[1]];
  const topIn = (cards, s) => Math.max(-1, ...cards.filter(x => suitOf(x) === s).map(rankOf));
  if (!sameSide(leader, claimer)) return 0; // opponents on lead with 5+ tricks left: too many ways to go wrong
  // our side is on lead: count winners in the hand on lead only (no reliance on entries to partner)
  const mine = remainingHand(hands, play, leader);
  const partner = remainingHand(hands, play, partnerOf(leader));
  const winnersIn = s => {
    // a card counts only if it beats every card the opponents AND partner hold in the suit,
    // so partner can never be forced to overtake and strand the rest
    const m = mine.filter(x => suitOf(x) === s), top = Math.max(topIn(opp, s), topIn(partner, s));
    const tops = m.filter(x => rankOf(x) > top).length;
    const oppLen = Math.max(...oppHands.map(h => h.filter(x => suitOf(x) === s).length));
    // once the opponents are out of the suit, the rest are winners too, unless partner may have to overtake one of them
    // (qa32, rulesfuzz: in notrump S8 S4 opposite SJ, the opponents void, counted 2; North wins the spade and has no way back)
    return tops >= oppLen && (!m.length || topIn(partner, s) < Math.min(...m.map(rankOf))) ? m.length : tops;
  };
  let n = 0;
  if (trump) {
    const trumpTops = winnersIn(trump);
    const oppTrumpLen = Math.max(...oppHands.map(h => h.filter(x => suitOf(x) === trump).length));
    n += trumpTops;
    if (oppTrumpLen === 0 || trumpTops >= oppTrumpLen) for (const s of SUITS) if (s !== trump) n += winnersIn(s);
  } else for (const s of SUITS) n += winnersIn(s);
  return Math.min(n, left);
}

function simulateBoard(hands, dealer, vul) {
  const auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
  const contract = finalContract(auction);
  if (!contract) return { auction, contract: null, declTricks: null, scoreNS: 0, tricks: [] };
  const t = { hands, auction, contract, play: { tricks: [] } };
  for (let i = 0; i < 52; i++) { const s = playTurn(t.play, contract); applyPlay(t.play, contract, s, botPlay(t, s)); }
  const d = tricksWon(t.play, contract).decl;
  return { auction, contract, declTricks: d, scoreNS: scoreNS(contract, d, vul), tricks: t.play.tricks };
}
if (typeof module !== 'undefined') module.exports = { simulateBoard, botCall, botPlay, botWhyLast: () => botWhy, botEndStats: () => botEndStats, botRollStats: () => botRollStats, botFeatures, botFeatureNames: k => k === "switch" ? BOT_SWITCH_NAMES : k === "lead" ? BOT_DLEAD_NAMES : k === "follow" ? BOT_FOLLOW_NAMES : BOT_DISCARD_NAMES, sureTricks, exactTricks, shown, claimSolver, claimPos, claimHolds, claimHoldsStep, CLAIM_STEPS, claimAccept, claimTopTricks, robotClaimCount, robotClaimKey };
