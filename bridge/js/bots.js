// ===== Robots: card play and how robots answer claims (bidding is in js/bidding.js) =====
if (typeof require !== 'undefined' && typeof SEATS === 'undefined') Object.assign(globalThis, require('./engine.js'));
if (typeof require !== 'undefined' && typeof botCall === 'undefined') Object.assign(globalThis, require('./bidding.js'));
if (typeof require !== 'undefined' && typeof botLead === 'undefined') Object.assign(globalThis, require('./leads.js'));
// ---- Card play ----
const FIN_SHARE = 0.45; // declarer's third hand finesses only if the second hand has at least this share of the opponents' high cards
// BOT_OFF k (test knob): switch feature k off, to measure it. Settled features have no knob (rounds 39 and 45 folded them).
const OFF = k => !!globalThis.BOT_OFF && globalThis.BOT_OFF.includes(k);
const EXP = k => !!globalThis.BOT_EXP && globalThis.BOT_EXP.includes(k); // BOT_EXP 'end': the endgame search and rollouts off a server table (tests)
// ---- Card play v2: finesses, covering honours, ruffing in the short hand, signals ----
// Weights of the features in swF (a defender's lead after the opening lead), dsF (a discard), dlF (the declaring side's
// lead) and flF (following suit; only the groups listed, side + seat 1|2 + n|s), by contract kind: fitted with
// tests/heurfit.js (ridge regression, x10) to the average of the double-dummy result and a heuristic play-out (Y=mix).
// Refits since (tests/r18-fit.js on tests/r18-hfdump.js dumps): round 18 leads and switches, 37 suit switches, 38 suit leads and follows, 51 suit leads.
const BOT_SWITCH_NAMES = ['sigUp', 'sigDown', 'partnerLed', 'iLed', 'trump', 'throughHonour', 'upToWeak', 'dummyRuffs', 'ruffSluff', 'kNoA', 'qNoAK', 'master', 'myLen', 'dummyLen', 'seqTop', 'doubletonRuff', 'singletonRuff', 'declBid', 'dummyBid', 'partnerBid', 'dummyMasters', 'dummyLongSuit', 'partnerRuffs', 'declVoid', 'aceNoK', 'masters2', 'trumpPassive', 'declRuffs', 'cashUrgent', 'intoTenace', 'noHonour', 'tenace', 'unseen', 'dmSingleRuff', 'trumpDmShort', 'trumpDeclVoid'];
const BOT_DISCARD_NAMES = ['hcp', 'len', 'masters', 'mateLen', 'mateMasters', 'dummyLen', 'guardDummy', 'unguards', 'voidToRuff', 'singleton', 'sigUp', 'sigDown', 'ledSuit', 'higherUnseen', 'unseen', 'longCards', 'trump'];
const BOT_SWITCH_W = { NT: [1.23, 0.18, 2.04, 1.16, 0, 0.06, 2.04, 0, 0, -0.32, 0.42, 0.42, 0.33, -0.64, 0.79, 0, 0, -1.95, 0.2, 1.9, -0.34, 0.39, 0, 2.49, -0.5, 3.32, 0, 0, 0.71, -0.31, 0.22, -0.38, 0.24, 0, 0, 0], suit: [0.2, 0, 0.1, 0.1, -1.9, 0.2, 0.7, -2.2, -0.3, -0.1, 0, 0.4, 0.1, -0.1, 0.6, 0.1, 0.7, -0.9, 0.1, 0.2, -0.7, -0.2, 0.9, -0.3, -0.4, 0.1, 1.4, -0.4, 0.5, -0.6, 0, -0.3, 0, 0.3, 0.8, 0.4] };
const BOT_DLEAD_NAMES = ['rule', 'trump', 'trumpOppLeft', 'trumpNone', 'partnerRuffs', 'shortRuffs', 'oppRuffs', 'sure', 'gain', 'lost', 'myMasters', 'cashSure', 'oppLen', 'shortFirst', 'towardTenace', 'ruffRisk', 'crossruff', 'len', 'noHonour', 'toPartner', 'trumpShort', 'givesTrick', 'partnerMasters', 'trumpLong', 'trumpKillsRuff', 'ruffLoser', 'sideDevFirst', 'trumpOkLosers', 'loserIn', 'trumpWithDev', 'trumpCtrl', 'longEstab', 'lastEntryP', 'lastEntryM'];
const BOT_DLEAD_W = { NT: [0.7, 0, 0, 0, 0, 0, 0, 0.8, 0.9, -0.8, 0.4, 1, -0.5, 0, 0.9, 0, 0, 0.1, 1, 0.6, 0, -2.7, -0.1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], suit: [0.77, -1.14, 1.18, -2.22, 2.22, 0.43, -1.08, 0.86, 0.85, -0.05, -0.01, -0.03, 0.08, -0.5, 0.7, -1.11, 0.66, -0.22, 0.12, -0.19, -0.58, -1, 0.19, 0.24, -1.79, 0.69, -0.76, 0.17, -0.51, -0.68, 1.03, 0.16, -0.15, -0.16] };
const BOT_FOLLOW_NAMES = ['rule', 'low', 'wins', 'sureWin', 'overtake', 'above', 'honour', 'rank', 'coverHonour', 'setNow', 'nextBeats', 'endgame', 'unblock', 'finesse1', 'secondWin', 'honourDoubleton', 'high', 'ourLead', 'finFew', 'finMany', 'fin2Few'];
const BOT_FOLLOW_W = { decl1n: [-0.8, -0.8, 1.8, 2.8, 0, 0.9, -1.1, -0.5, 2.2, 2.8, 0, 0.4, 1.4, 0.8, -1, 0.5, -2.4, 0, -0.6, 0.8, 0.3], decl1s: [0.2, -1.1, 1.6, 2.7, 0, 0.4, 0.8, -1, 1.8, 2.7, 0, 0.6, 0.5, 0.8, -1.2, 0.2, -1.2, 0, -0.2, 0.6, 0], def1n: [0.4, -0.3, 3, 5.6, 0, 0.2, 0.4, -2.1, 0.6, 0.3, 1, 0.2, 0, -0.2, -2.6, 0.2, -0.6, 0, -1.8, 0.6, -0.5], def1s: [0.1, -0.3, 1.7, 3.2, 0, 0.3, 0.1, -1, 1.7, 0.3, 0.9, 0.4, 0, -0.3, -1.4, 0.5, -0.5, 0, 0, 0.2, -0.7], def2n: [1.4, -1.2, 2.5, 10.5, -4.4, 0.1, 2.4, -2.5, 0, 1.2, -0.2, 1.5, 0, 2.4, 0, 0.7, -0.9, 0, -2.1, 1.9, 1.3], def2s: [0.9, -0.3, 2.8, 7.7, -5.2, -0.1, 1.8, -1.9, 0, 1, 0, 0.4, 0, 1.1, 0, 0.2, -0.2, 0, -0.8, 1.8, -0.2] };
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
// (round 19) Rollouts at a server table (not the page, not Beginner): at a lead after trick 1 (declarer's suit, a defender's
// switch), a follow or a discard with more cards left than the endgame search takes, deal the unseen cards (the layouts
// that fit the auction best first), play each candidate card and the rest of the hand by the heuristic for all four seats,
// and play a candidate that beats the heuristic's card by more than the margin (IMPs a layout). Budgets are in heuristic
// cards (~8 microseconds each), sized for the server's ~10 ms of CPU a request. Results per round: HANDOFF.md and HANDOFF-r<N>-*.md.
// BOT_OFF roll: off; rolldecl / rolldef: one side (their follows too); rollfol: the follows; rollcx: ROLL_CX.
// ROLL_FIXED: the features and auction limits, ROLL_LAY: one layout of the pool (in heuristic cards). ROLL_WARM / ROLL_RAMP
// (0 since round 23, src/warm.js warms the isolate; ROLL_WARMUP: its tries, not counted): cold tries, budget ramp from ROLL_COLD.
// ROLL_DD (round 29): a play-out's last ROLL_DD cards a hand are solved double dummy (ROLL_DDN nodes a solve, ROLL_DDT a
// decision, ROLL_DDC heuristic cards in the budget).
// Declarer's leads: ROLL_K layouts within ROLL_CARDS (round 39: 800), pool ROLL_POOL, ROLL_NC candidates, margin ROLL_M.
const ROLL_K = 10, ROLL_CARDS = 800, ROLL_POOL = 64, ROLL_NC = 3, ROLL_M = 0.5, ROLL_MD = 0;
// Defenders' switches (round 29; round 42: 9 / 900; round 52: 16 / 900): test knobs ROLL_KD, ROLL_CARDSD, ROLL_POOLD, ROLL_NCD, ROLL_DDD, margin ROLL_MD.
const ROLL_KD = 16, ROLL_CARDSD = 900, ROLL_POOLD = 64;
// (round 32 sw32; round 53: 0.5 after r49/r52 deeper pools and layouts) Defenders: the fitted switch weights' score against the heuristic's card as a prior, ROLL_PRIOR IMPs a
// layout a unit (NT / suit; test knobs ROLL_PRN, ROLL_PRS, 0: off).
const ROLL_PRIOR = { N: 0.5, S: 0.5 };
// (round 42 cand42) ROLL_CX: extra declarer lead candidates while the budget still pays for ROLL_CXK layouts: h = the other
// end of the heuristic's suit (not when the two are equals), s = the fourth suit's card.
const ROLL_CX = 'hs', ROLL_CXK = 8;
const ROLL_DD = 5, ROLL_DDD = 6, ROLL_DDN = 4000, ROLL_DDC = 6, ROLL_DDT = 20000;
// (round 62) A decision's node total for the double-dummy finishes when they start at 6 cards (either side): ROLL_DDT6
// (test knob; was a hard-coded 16000, so ROLL_DDT / ROLL_DDTD apply only to finishes from 5 or fewer cards).
const ROLL_DDT6 = 16000;
// (round 64 f4) ROLL_DEL: declarer's play-outs are solved from 6 cards (not ROLL_DD 5) at decisions with ROLL_DEL or fewer
// cards left (was 9; BOT_OFF del11: 9). With the faster solver a 6-card solve costs ~100 us (~500 nodes), a 5-card one ~45 us.
// Measured at 11 vs 9 (code 1c9da74): vs robots +0.032 +- 0.010 IMPs (48k), vs DD-sampling defenders -0.035 +- 0.027 (6.2k);
// Round 65 (567a97e): vs robots +0.018 +- 0.016 (20k r65g3a); vs DD defenders +0.011 +- 0.024 (8k r65g3a), pooled with the
// 6.2k above -0.009 +- 0.018. CPU about +0.6% total (r32-alarmcpu ac3).
// 7-card finishes, ROLL_DDT6 10000 / 24000, ROLL_DEL 13 measured flat or worse.
const ROLL_DEL = 11;
// (round 30 play30, round 48) Second-hand follows at 8-12 cards: the heuristic's card, the lowest, the cheapest winner, the highest
// (one card of each run of equals; ROLL_NF 3 in all): declarer ROLL_KF layouts within ROLL_CARDSF (margin ROLL_MF);
// defenders ROLL_KFD layouts within ROLL_CARDSFD (margin ROLL_MFD, matching third-hand rollouts).
// ROLL_FPOS / ROLL_FSIDE ('d' declarer, 'f' defenders): test knobs.
const ROLL_CARDSF = 300, ROLL_KF = 5, ROLL_MF = 0.5, ROLL_CARDSFD = 600, ROLL_KFD = 8, ROLL_MFD = 1.5;
// (round 32 dec32) Dummy's card at trick 1 the same way, within ROLL_CARDS1 cards (ROLL_MAXLEFT 12: off).
const ROLL_CARDS1 = 600;
// (round 30 play30) A layout whose hidden opening leader would not have led that card (js/leads.js leadCards) costs ROLL_LPEN
// (rollouts) / ROLL_ELPEN (endgame) misfit points (an HCP outside the shown range costs 1, a card of length 2).
const ROLL_LPEN = 3, ROLL_ELPEN = 3;
// (round 32, round 47) Third-hand follow rollouts (ROLL_THIRD: 0 off, 1 declarer, 2 both sides): ROLL_CARDS3 cards, ROLL_K3 layouts, margin ROLL_M3.
const ROLL_THIRD = 2, ROLL_CARDS3 = 600, ROLL_K3 = 8, ROLL_M3 = 1.5;
// (round 40 dsr40) Declarer's discards and ruffs at ROLL_VMAX or fewer cards (ROLL_VOID, 0: off; ROLL_VSEL n NT discards, s suit
// discards, r ruffs): the heuristic's card, the cheapest winning ruff, the lowest trump, the lowest of each other suit (ROLL_NV).
const ROLL_VOID = 1, ROLL_VSEL = 'n', ROLL_NV = 4, ROLL_CARDSV = 600, ROLL_KV = 8, ROLL_MV = 0.5, ROLL_VMAX = 12;
// (round 41 ntd41) NT discards by declarer's side keep long running suits (DISC_KEEP l: 3+ cards, longer than partner's and the
// longer opponent's share, with as many of the side's masters as that share); r: the NT discard rollout drops their candidates too.
// Test knob: global DISC_KEEP ('' off).
const DISC_KEEP = 'lr';
const discKeepM = () => globalThis.DISC_KEEP != null ? String(globalThis.DISC_KEEP) : DISC_KEEP;
// mine, mate (partner's cards), un (the cards the chooser can't see): ranks, highest first; declaring side only
function bpKeepSuit(m, mine, mate, un) {
  const n = mine.length;
  if (!m.includes('l') || n < 3 || n <= mate.length || n <= Math.ceil(un.length / 2)) return false;
  const top = Math.max(mine[0], mate.length ? mate[0] : -1); for (let i = 0; i < un.length; i++) if (un[i] > top) return false;
  let k = 0; const t = un.length ? un[0] : -1; for (let i = 0; i < n; i++) if (mine[i] > t) k++; for (let i = 0; i < mate.length; i++) if (mate[i] > t) k++;
  return k >= Math.ceil(un.length / 2); // running: the side's masters
}
const rollThird = (onDecl, pos) => { const rt = globalThis.ROLL_THIRD != null ? +globalThis.ROLL_THIRD : ROLL_THIRD; return pos === 2 && (onDecl ? rt >= 1 : rt >= 2) && !OFF('rollfol'); };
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
  const vd = !!pos && left <= ROLL_VMAX && !my.some(x => x[0] === tr0.cards[0].card[0]) && !OFF('rollfol') && !!(globalThis.ROLL_VOID != null ? +globalThis.ROLL_VOID : ROLL_VOID)
    && (onDecl ? (c.strain === 'N' || (pos < 3 && my.some(x => x[0] === c.strain))) : (c.strain === 'N' || pos === 1 || !my.some(x => x[0] === c.strain)));
  if (pos && vd) { // (round 40) declarer's discard or ruff: the heuristic's card against the cheapest ruff that wins, the
    // lowest trump and the lowest card of each other suit (ROLL_NV in all)
    const tt = tr0.cards, tp = c.strain !== 'N' ? c.strain : null, led = tt[0].card[0];
    let w = tt[0]; for (const pc of tt) if (pc.card[0] === w.card[0] ? rankOf(pc.card) > rankOf(w.card) : (tp && pc.card[0] === tp)) w = pc;
    const lo = a => a.reduce((x, y) => rankOf(y) < rankOf(x) ? y : x), tr = tp ? my.filter(x => x[0] === tp) : [];
    const win = tr.filter(x => w.card[0] !== tp || rankOf(x) > rankOf(w.card)), oc = [];
    if (win.length) oc.push(lo(win));
    if (win.length > 1 && pos < 3) oc.push(win.reduce((x, y) => rankOf(y) > rankOf(x) ? y : x));
    if (tr.length) oc.push(lo(tr));
    for (const su of SUITS) if (su !== tp && su !== led) { const xs = my.filter(x => x[0] === su); if (xs.length) oc.push(lo(xs)); }
    cands = [rc]; const nv = +globalThis.ROLL_NV || ROLL_NV, dk = !tp && discKeepM();
    if (onDecl && dk && dk.includes('r')) { // (round 41) drop the kept suits' candidates (DISC_KEEP)
      const mate = remainingHand(hands, play, partnerOf(seat)), opp = remainingHand(hands, play, nextSeat(seat)).concat(remainingHand(hands, play, partnerOf(nextSeat(seat))));
      const rk = (arr, s) => arr.filter(x => x[0] === s).map(rankOf).sort((a, b) => b - a);
      for (let i = oc.length - 1; i >= 0; i--) { const s = oc[i][0]; if (bpKeepSuit(dk, rk(my, s), rk(mate, s), rk(opp, s))) oc.splice(i, 1); }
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
  if (!onDecl) { const kp = c.strain === 'N' ? globalThis.ROLL_PRN : globalThis.ROLL_PRS, lam = kp != null ? +kp : ROLL_PRIOR[c.strain === 'N' ? 'N' : 'S']; // (round 32) the defenders' prior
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
  // The budget, in heuristic cards, covers all the work: the auction limits and the pool of layouts as well as the
  // play-outs. In a new isolate the code is cold (several times slower): its first ROLL_WARM tries only play out the
  // heuristic's card in one layout (fewer than 48 cards), to warm the code, and keep the heuristic's card.
  const nw = globalThis.ROLL_WARM != null ? +globalThis.ROLL_WARM : ROLL_WARM, wu = !!globalThis.ROLL_WARMUP, tr = wu ? 1e9 : botRollStats.tries++, warm = tr < nw;
  const ramp = globalThis.ROLL_RAMP != null ? +globalThis.ROLL_RAMP : ROLL_RAMP, full = (vd && (+globalThis.ROLL_CARDSV || ROLL_CARDSV)) || (pos && left === 13 && (+globalThis.ROLL_CARDS1 || ROLL_CARDS1)) || (rollThird(onDecl, pos) && (+globalThis.ROLL_CARDS3 || ROLL_CARDS3)) || (pos && (!onDecl ? (+globalThis.ROLL_CARDSFD || ROLL_CARDSFD) : (+globalThis.ROLL_CARDSF || ROLL_CARDSF))) || (!onDecl && (+globalThis.ROLL_CARDSD || ROLL_CARDSD)) || +globalThis.ROLL_CARDS || ROLL_CARDS;
  const budget = Math.round(full <= ROLL_COLD || tr - nw >= ramp ? full : ROLL_COLD + (full - ROLL_COLD) * Math.max(0, tr - nw) / ramp) - ROLL_FIXED;
  const E = onDecl && left <= (globalThis.ROLL_DEL != null ? +globalThis.ROLL_DEL : OFF('del11') ? 9 : ROLL_DEL) && globalThis.ROLL_DD == null ? 6 : rollE(onDecl);
  const ddc = E === 6 ? 12 : (+globalThis.ROLL_DDC || ROLL_DDC);
  let per = cands.length * (E > 0 && E < left ? 4 * (left - E) - 1 - pos + ddc : 4 * left - 1 - pos), lay = ROLL_LAY;
  let K = warm ? 1 : Math.min((vd && (+globalThis.ROLL_KV || ROLL_KV)) || (rollThird(onDecl, pos) && (+globalThis.ROLL_K3 || ROLL_K3)) || (pos && (!onDecl ? (+globalThis.ROLL_KFD || ROLL_KFD) : (+globalThis.ROLL_KF || ROLL_KF))) || (!onDecl && (+globalThis.ROLL_KD || ROLL_KD)) || +globalThis.ROLL_K || ROLL_K, Math.floor(budget / (per + lay)));
  if (xc.length && !warm) { // ROLL_CX: the extra candidates while the budget still pays for ROLL_CXK layouts
    const pc = per / cands.length, kx = Math.min(K, +globalThis.ROLL_CXK || ROLL_CXK); // (pc: cards a candidate's play-out)
    for (const x of xc) { const k2 = Math.floor(budget / ((cands.length + 1) * pc + lay)); if (!cands.includes(x) && k2 >= kx) { cands.push(x); if (prior) prior.push(0); per = pc * cands.length; K = Math.min(K, k2); } }
    if (globalThis.ROLL_CDBG && globalThis.ROLL_CLAST) globalThis.ROLL_CLAST.cands = cands.slice();
  }
  if (K < (warm ? 1 : 2)) return null;
  // the layouts that fit the auction best first, from a pool of up to ROLL_POOL as the budget allows but at least ROLL_PMIN (round 36)
  const pmin = globalThis.ROLL_PMIN != null ? +globalThis.ROLL_PMIN : ROLL_PMIN;
  const P = warm ? 1 : Math.max(K, pmin, Math.min((!onDecl && (+globalThis.ROLL_POOLD || ROLL_POOLD)) || +globalThis.ROLL_POOL || ROLL_POOL, Math.floor((budget - K * per) / lay))), lims = warm ? null : hidden.map(w => endLimits(t.auction || [], w, t.vul));
  const HV = { A: 4, K: 3, Q: 2, J: 1 }, SI = CL_SUIT, base = [[0, 0, 0, 0, 0], [0, 0, 0, 0, 0]];
  for (const tr of play.tricks) for (const pc of tr.cards) { const j = hidden.indexOf(pc.seat); if (j >= 0) { base[j][4] += HV[pc.card[1]] || 0; base[j][SI[pc.card[0]]]++; } }
  for (const x of pool) { base[1][4] += HV[x[1]] || 0; base[1][SI[x[0]]]++; }
  const lays = [];
  const playedBy = { [hidden[0]]: [], [hidden[1]]: [] };
  for (const tr of play.tricks) for (const pc of tr.cards) if (playedBy[pc.seat]) playedBy[pc.seat].push(pc.card);
  // (round 30) a hidden opening leader whose layout would not lead that card by the robots' convention (js/leads.js
  // leadCards: top of a sequence, fourth best ...) costs ROLL_LPEN points of misfit (botEndgame: ROLL_ELPEN)
  const lpen = lims ? (globalThis.ROLL_LPEN != null ? +globalThis.ROLL_LPEN : ROLL_LPEN) : 0, ol = play.tricks[0].cards[0], olj = hidden.indexOf(ol.seat);
  const lhm = olj >= 0 ? bpLeadHum(t, ol.seat) : 0; // (round 66) a person's lead: ROLL_LHUM
  const lc = lpen && olj >= 0 && lhm ? leadCards : null;
  let lpm = 0; if (lc) for (const x of playedBy[ol.seat]) if (x[0] === ol.card[0]) lpm |= 1 << rankOf(x); // (the opening leader's played cards of the led suit, a rank mask)
  // (round 41 cpu41) the pool as endPool's suit masks; only the best K layouts are dealt as card arrays (speed)
  if (lims) {
    const ld = lc ? { j: olj, s: SI[ol.card[0]], su: ol.card[0], pm: lpm, poolS: 0, card: ol.card, strain: c.strain, pen: lpen, any: lhm === 1 } : null;
    if (ld) for (const x of pool) if (x[0] === ld.su) ld.poolS |= 1 << rankOf(x);
    const r = endPool(pool, out, hidden, n0, n1, rand, P, base, lims, ld, true, bpLx(play, hidden, pool, seat, c, t));
    if (!r) return null;
    if (String(globalThis.ROLL_HXWHERE || 'er').includes('r')) bpHx(t, seat, hidden, r, r.hands, K);
    if (globalThis.CX_PROBE) globalThis.CX_PROBE('r', t, seat, hidden, r, K);
    const ks = r.lays.length > K ? r.lays.slice(0, K) : r.lays;
    for (let i = 0; i < ks.length; i++) lays.push(r.hands(ks[i]));
  } else { const h = bpDealer(pool, out, hidden, n0, n1, rand)(); if (!h) return null; lays.push(h); } // (warm-up: one random layout)
  const M = vd ? (globalThis.ROLL_MV != null ? +globalThis.ROLL_MV : ROLL_MV) : rollThird(onDecl, pos) ? (globalThis.ROLL_M3 != null ? +globalThis.ROLL_M3 : ROLL_M3) : pos ? (!onDecl ? (globalThis.ROLL_MFD != null ? +globalThis.ROLL_MFD : ROLL_MFD) : (globalThis.ROLL_MF != null ? +globalThis.ROLL_MF : ROLL_MF)) : onDecl ? (globalThis.ROLL_M != null ? +globalThis.ROLL_M : ROLL_M) : (globalThis.ROLL_MD != null ? +globalThis.ROLL_MD : ROLL_MD);
  if (warm) { rollPick(t, seat, rc, [rc], lays, visible, playedBy, M); return null; }
  return rollPick(t, seat, rc, cands, lays, visible, playedBy, M, prior, E);
}
// the cards a hand holds when a play-out's double-dummy finish starts
// (round 61) defenders' play-outs are solved from 6 cards (ROLL_DDD; was ROLL_DD 5): see HANDOFF-r61-cardplay.md. BOT_OFF ddd6: 5.
function rollE(onDecl) {
  return !onDecl && globalThis.ROLL_DDD != null ? +globalThis.ROLL_DDD : globalThis.ROLL_DD != null ? +globalThis.ROLL_DD : !onDecl && !OFF('ddd6') ? ROLL_DDD : ROLL_DD;
}
// Plays each candidate in each layout (the hidden hands' whole 13 cards: the cards they played plus the layout's) and
// the rest of the hand by the heuristic for all four seats; the candidate with the best mean IMPs against the
// heuristic's card rc if that is more than M a layout, else rc.
function rollStepVal(S, g, maxV) {
  let v = g, r = S.win(v);
  if (r) { while (r === true && v < maxV) { r = S.win(v + 1); if (r) v++; } if (r === false) r = true; }
  else { while (r === false && v > 0) { v--; r = S.win(v); } }
  return r === null ? null : v;
}
function rollPick(t, seat, rc, cands, lays, visible, playedBy, M, prior = null, E0 = null) {
  const play = t.play, c = t.contract, hands = t.hands, onDecl = sameSide(seat, c.declarer);
  const left = remainingHand(hands, play, seat).length, tr0 = currentTrick(play), pos = tr0 ? tr0.cards.length : 0;
  const wu = !!globalThis.ROLL_WARMUP; // (src/warm.js: not counted)
  if (!wu) botRollStats.calls++;
  const tm0 = bpNow();
  const ri = cands.indexOf(rc);
  const val = cands.map(() => 0);
  const E = E0 != null ? E0 : rollE(onDecl), ENODES = (!onDecl && +globalThis.ROLL_DDND) || +globalThis.ROLL_DDN || ROLL_DDN, dside = SEATS.indexOf(c.declarer) & 1, tts = {}, ETOT = E === 6 ? (+globalThis.ROLL_DDT6 || ROLL_DDT6) : ((!onDecl && +globalThis.ROLL_DDTD) || +globalThis.ROLL_DDT || ROLL_DDT);
  let nd = 0, guess = -1; // (nodes so far; previous layout's rc DD tricks)
  const resL = !wu && !onDecl && !pos && rollDdb() && +(globalThis.ROLL_DDBR || 0) ? [] : null; // (ROLL_DDBR: each layout's scores)
  for (const h of lays) {
    const H = {}; for (const s of SEATS) H[s] = visible.has(s) ? hands[s] : [...(playedBy[s] || []), ...h[s]];
    let baseD = -1;
    const res = cands.map((x, ci) => {
      const p2 = { tricks: play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) };
      const t2 = { hands: H, auction: t.auction, contract: c, vul: t.vul, play: p2 };
      applyPlay(p2, c, seat, x);
      let j = 4 * left - 1 - pos, d = -1;
      if (E > 0 && E < left && ETOT - nd >= 200) {
        for (let q = 4 * (left - E) - 1 - pos; q > 0; q--, j--) { const s2 = playTurn(p2, c); applyPlay(p2, c, s2, botPlayH(t2, s2)); }
        const rh = {}; for (const s of SEATS) rh[s] = remainingHand(H, p2, s);
        const got = bpTricksWon(p2, c).decl;
        const S = claimSolver(claimPos({ play: p2, contract: c }, rh), dside, Math.min(ENODES, ETOT - nd), tts);
        let v;
        if (ci === ri) { v = guess >= 0 ? rollStepVal(S, guess, E) : S.value(); if (v !== null) guess = v; }
        else if (baseD >= 0) v = rollStepVal(S, Math.max(0, Math.min(E, baseD - got)), E);
        else v = S.value();
        nd += S.nodes();
        if (!wu) { botRollStats.nodes = (botRollStats.nodes || 0) + S.nodes(); botRollStats.solves = (botRollStats.solves || 0) + 1; }
        if (v !== null) d = got + v; else if (!wu) botRollStats.fails = (botRollStats.fails || 0) + 1;
      }
      if (d < 0) { for (; j > 0; j--) { const s2 = playTurn(p2, c); applyPlay(p2, c, s2, botPlayH(t2, s2)); } d = bpTricksWon(p2, c).decl; }
      if (ci === ri) baseD = d;
      if (!wu) botRollStats.cards += 4 * left - 1 - pos - j;
      return (onDecl ? 1 : -1) * scoreContract(c, d, t.vul);
    });
    for (let i = 0; i < cands.length; i++) val[i] += toImps(res[i] - res[ri]);
    if (resL) resL.push(res);
  }
  if (prior) for (let i = 0; i < cands.length; i++) val[i] += (prior[i] || 0) * lays.length;
  if (globalThis.ROLL_CDBG && globalThis.ROLL_CLAST && !wu) { const cl = globalThis.ROLL_CLAST; cl.cands = cands.slice(); cl.val = val.map(v => v / lays.length); cl.prior = prior ? prior.slice() : null; cl.lays = lays; cl.M = M; cl.visible = visible; cl.playedBy = playedBy; } // (test: the rollout's values, tests/d4diag.js)
  let best = ri, bs = M * lays.length;
  for (let i = 0; i < cands.length; i++) if (val[i] > bs + 1e-9) { bs = val[i]; best = i; }
  if (!wu && !pos && left >= 9 && (onDecl ? left <= rollDdbD() && !OFF('ddbd') : left <= rollDdb() && !OFF('ddb'))) { const b2 = rollDdbPick(t, seat, cands, val, lays, visible, playedBy, left, onDecl ? null : resL, onDecl); if (b2 >= 0) best = b2; }
  else if (!wu && pos && left >= 9 && left <= rollDdbF(onDecl) && String(globalThis.ROLL_DDBFP || '12').includes(String(pos)) && !OFF(onDecl ? 'ddbfd' : 'ddbf')
    && (+(globalThis.ROLL_DDBFV || 0) || rc[0] === tr0.cards[0].card[0])) { const b2 = rollDdbPick(t, seat, cands, val, lays, visible, playedBy, left, null, onDecl, true); if (b2 >= 0) best = b2; }
  if (wu) return cands[best];
  if (best !== ri) botRollStats.changed++;
  { const dt = bpNow() - tm0; botRollStats.ms += dt; if (dt > botRollStats.max) botRollStats.max = dt; }
  return cands[best];
}
// (round 63 d4) ROLL_DDB n: a defender's switch with 9 to n cards left (0 off, BOT_OFF ddb) re-checks the rollout's best
// ROLL_DDBC (2) candidates double dummy on the rollout's own layouts (the best-fitting first), within ROLL_DDBT nodes a
// decision, and plays the best of (1 - w) * rollout value + w * mean double-dummy IMPs (w: ROLL_DDBW, 0.5). The rollouts play
// declarer by the robots' heuristic; this corrects their value against declarers who play better. ROLL_DDBK: most layouts.
// ROLL_DDBX 1: only ask whether the contract makes (one null-window search a candidate and layout), scored as made exactly
// or one down. ROLL_DDBR 1: instead, on each layout solved, w of the play-out's IMPs (best two against each other) is
// replaced by the double-dummy IMPs (the layouts not solved keep the play-out's value). ROLL_DDBM m: only when the
// rollout's best two are within m IMPs a layout. Fewer than 2 layouts (ROLL_DDBR: 1) solved within the budget: the
// rollout's choice stands.
// On since round 63 at ROLL_DDB 10, ROLL_DDBT 55000 (code after 62398ce): r32-stim def +0.024 +- 0.007 (20,000, r63m5);
// r19-vsdd def +0.026 +- 0.010 (6,000, r63m6). Earlier, on 9441e3d: +0.013 +- 0.011 (8,000), +0.016 +- 0.007 (20,000); vsdd
// +0.024 +- 0.011 (6,000). Server CPU (r32-alarmcpu ac3, idle): total +5%, p95 +1%, p99 5.4 -> 8.2 ms.
const ROLL_DDB = 10, ROLL_DDBT = 55000;
const rollDdb = () => globalThis.ROLL_DDB != null ? +globalThis.ROLL_DDB : ROLL_DDB;
// (round 63 e1) ROLL_DDBD n: the same check for declarer's leads with 9 to n cards left (0 off, BOT_OFF ddbd), scored for
// declarer, within ROLL_DDBTD nodes (55000), blend weight ROLL_DDBWD (default ROLL_DDBW), ROLL_DDBCD candidates.
// Measured (code 3e387b4) at ROLL_DDBD 10: r32-stim decl +0.048 +- 0.015 (8,000, r63e1a), +0.056 +- 0.009 (20,000, r63e1x);
// r19-vsdd decl +0.038 +- 0.016 (6,000, r63e1v), -0.011 +- 0.018 (4,000, r63e1w), +0.064 +- 0.019 (4,000, r63e1y). On r63e1a:
// ROLL_DDBD 9 +0.026 +- 0.011; ROLL_DDBTD 30000 +0.005 +- 0.012, 100000 +0.053 +- 0.017; ROLL_DDBWD 0.75 +0.045 +- 0.016.
// Server CPU (r32-alarmcpu ac3, load 6-7): total about +10%, p95 +6-10%, max about the same.
// On since round 63 at ROLL_DDBD 10: r32-stim decl +0.048 +- 0.015 (8,000, r63e1a), +0.056 +- 0.009 (20,000, r63e1x);
// r19-vsdd decl +0.038 +- 0.016 (6,000, r63e1v), -0.011 +- 0.018 (4,000, r63e1w). ROLL_DDBD 9: +0.026; ROLL_DDBTD 30000: +0.005,
// 100000: +0.053 (8,000, r63e1a). Server CPU (r32-alarmcpu ac3, load ~7, alternated): total +11%, p95 +6%, p99 12.2 -> 13.4 ms.
const ROLL_DDBD = 10, ROLL_DDBTD = 55000;
const rollDdbD = () => globalThis.ROLL_DDBD != null ? +globalThis.ROLL_DDBD : ROLL_DDBD;
// (round 64 f3) ROLL_DDBF n / ROLL_DDBFD n: the same check for the defenders' / declarer's follows (2nd and 3rd hand, the
// positions in ROLL_DDBFP, '12') with 9 to n cards left (0 off, BOT_OFF ddbf / ddbfd), within ROLL_DDBTF nodes (30000),
// blend weight ROLL_DDBWF (default ROLL_DDBW). ROLL_DDBFV 1: declarer's discards and ruffs too.
// Defenders' on since round 67 (52ad51e): 30000 nodes +0.021 +- 0.006 IMPs/board vs robots (20,000, r67a), +0.009 +- 0.009 vs
// DD-sampling declarers (5,000, r67w); 55000 nodes +0.026 +- 0.007 on the same boards, -0.011 +- 0.013 (5,000, r67v). Server
// CPU (r32-alarmcpu ac1/ac3, 12 runs each, idle): 30000 +4.2% total, p95 +1%; 55000 +6.6%, p95 +12%. Declarer's: flat (r64f3b).
const ROLL_DDBF = 10, ROLL_DDBFD = 0, ROLL_DDBTF = 30000;
const rollDdbF = onDecl => onDecl ? (globalThis.ROLL_DDBFD != null ? +globalThis.ROLL_DDBFD : ROLL_DDBFD) : (globalThis.ROLL_DDBF != null ? +globalThis.ROLL_DDBF : ROLL_DDBF);
function rollDdbPick(t, seat, cands, val, lays, visible, playedBy, left, resL, onDecl = false, fol = false) {
  const play = t.play, c = t.contract, hands = t.hands, n = Math.min(cands.length, (onDecl && +globalThis.ROLL_DDBCD) || +globalThis.ROLL_DDBC || 2);
  const T = cands.map((x, i) => i).sort((a, b) => val[b] - val[a]).slice(0, n);
  if (T.length < 2 || val[T[0]] - val[T[1]] > (+globalThis.ROLL_DDBM || 99) * lays.length) return -1;
  const tot = fol ? (+globalThis.ROLL_DDBTF || ROLL_DDBTF) : onDecl ? (+globalThis.ROLL_DDBTD || ROLL_DDBTD) : (+globalThis.ROLL_DDBT || ROLL_DDBT), w = fol && globalThis.ROLL_DDBWF != null ? +globalThis.ROLL_DDBWF : onDecl && globalThis.ROLL_DDBWD != null ? +globalThis.ROLL_DDBWD : globalThis.ROLL_DDBW != null ? +globalThis.ROLL_DDBW : 0.5, wonly = !!+(globalThis.ROLL_DDBX || 0), K = +globalThis.ROLL_DDBK || 99;
  const dside = SEATS.indexOf(c.declarer) & 1, got0 = bpTricksWon(play, c).decl, need = c.level + 6 - got0, tts = {};
  if (wonly && (need < 1 || need > left)) return -1;
  const sc = d => (onDecl ? 1 : -1) * scoreContract(c, got0 + d, t.vul);
  let nd = 0, L = 0, guess = -1; const sum = T.map(() => 0);
  for (let li = 0; li < lays.length && li < K; li++) {
    const h = lays[li], H = {}; for (const s of SEATS) H[s] = visible.has(s) ? hands[s] : [...(playedBy[s] || []), ...h[s]];
    const dv = []; let ok = true;
    for (let k = 0; k < T.length && ok; k++) {
      const p2 = { tricks: play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) };
      applyPlay(p2, c, seat, cands[T[k]]);
      const rh = {}; for (const s of SEATS) rh[s] = remainingHand(H, p2, s);
      const S = claimSolver(claimPos({ play: p2, contract: c }, rh), dside, tot - nd, tts);
      let v;
      if (wonly) { const r = S.win(need); v = r === null ? null : r ? need : need - 1; }
      else v = rollStepVal(S, Math.max(0, Math.min(left, k ? dv[0] : guess >= 0 ? guess : need)), left);
      nd += S.nodes();
      if (v === null) ok = false; else { dv.push(v); if (!k) guess = v; }
    }
    if (!ok) break;
    L++; for (let k = 0; k < T.length; k++) sum[k] += toImps(sc(dv[k]) - sc(dv[0])) - (resL ? toImps(resL[li][T[k]] - resL[li][T[0]]) : 0);
    if (tot - nd < 200) break;
  }
  const px = (fol ? 'ddbf' : 'ddb') + (onDecl ? 'd' : ''); botRollStats[px + 'Nodes'] = (botRollStats[px + 'Nodes'] || 0) + nd; botRollStats[px + 'Calls'] = (botRollStats[px + 'Calls'] || 0) + 1; botRollStats[px + 'L'] = (botRollStats[px + 'L'] || 0) + L;
  if (L < (resL ? 1 : 2)) { botRollStats[px + 'Fb'] = (botRollStats[px + 'Fb'] || 0) + 1; return -1; }
  let best = -1, bs = -1e9;
  for (let k = 0; k < T.length; k++) { const v = resL ? val[T[k]] + w * sum[k] : (1 - w) * val[T[k]] / lays.length + w * sum[k] / L; if (v > bs + 1e-9) { bs = v; best = T[k]; } }
  return best;
}
// (round 19) Opening-lead rollouts lost (def -0.10 to -0.17 IMPs): not used.
// The endgame (round 10): with END_TRICKS or fewer cards left, deal the unseen cards (the layouts that fit the auction
// best first, from a pool of END_POOL), solve each layout double dummy after each candidate card, and play the best
// total score (the heuristic's card unless another scores higher); up to END_LAYOUTS layouts within END_NODES search
// nodes (round 39: 35000; round 50: 45000 / 64), fewer than END_MINL (round 36: 2) solved: the heuristic's card. The page has its own limits
// (globals END_PT, END_PN, END_PL: harness knobs). END_ROLLFB 1: the rollouts choose when the search gives up (off: CPU).
const END_TRICKS = 7, END_TRICKSC = 8, END_TRICKSD = 8, END_LAYOUTS = 64, END_NODES = 45000, END_NODES_PAGE = 30000, END_POOL = 1024;
const END_TRICKS_PAGE = 7, END_LAYOUTS_PAGE = 24;
let botEndStats = { calls: 0, over: 0, nodes: 0, lays: 0 };
const END_MINL = 2, END_ROLLFB = 0, END_LAZY = 1;
let endGave = false; // the last botEndgame call gave up on the node budget
// What a hidden hand's calls showed, as limits for the endgame's layouts: js/ddplay.js ddAuctionLimits (shown() from
// js/bidding.js, plus the ranges of opening bids and a passed hand), with a 2C opener's minimum never lowered.
const endLimCache = new Map();
const ROLL_LIMX = 0, ROLL_PMIN = 512;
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
// (round 66) The opening lead read (ROLL_LPEN / ROLL_ELPEN) assumes the robots' own card (leadCardOf). People lead by
// other methods (3rd and 5th best, low from three small, K from AK, top of nothing ...), so for a leader who is not a
// robot seat (robotSeat: a person, a robot sitting in for one, or any seat in the page or at a friends-mode table) the
// read is ROLL_LHUM: 2 the robots' card, 1 bpLeadAny (any card a common method leads), 0 none. Robot leaders: always 2.
// Measured (tests/h1lead.js HLEAD=var: a person leads a random one of botLead's two best suits, K from AK, 3rd / 5th best,
// low from three small; 12,000 boards, r66h1a 8000 + r66h1b 4000), IMPs/board against 2: the robot declarer 1 +0.045
// +- 0.024, 0 +0.033 +- 0.028; the person's robot partner 1 +0.056 +- 0.017, 0 +0.036 +- 0.021.
const ROLL_LHUM = 1;
function bpLeadHum(t, w) { return robotSeat(t, w) ? 2 : globalThis.ROLL_LHUM != null ? +globalThis.ROLL_LHUM : ROLL_LHUM; }
// Is card a lead that some common method makes from the suit's cards m (a rank mask, as bpLeadOk)? The top of a
// doubleton; against a suit from the ace only the A (or K from AK); else the robots' card, the top of touching honours
// (K from AK too), the top of nothing, the 3rd, 4th, 5th best or lowest (but from three cards headed by touching honours
// only the top). Kept per mask as a rank mask (speed).
const BP_LEADA = new Int16Array(16384).fill(-1);
function bpLeadAny(m, strain, card) {
  if (!m) return false;
  const k = (strain === 'N' ? 8192 : 0) | m;
  let a = BP_LEADA[k];
  if (a < 0) {
    const r = []; for (let q = 12; q >= 0; q--) if (m & (1 << q)) r.push(q);
    const n = r.length, nt = strain === 'N', h = r.map(q => 'S' + RANKS[q]);
    a = 0;
    if (n <= 2) a = 1 << r[0];
    else {
      const touch = r[0] >= 8 && r[0] - r[1] === 1;
      if (r[0] === 12 && r[1] === 11) a |= 1 << r[1];
      if (!nt && r[0] === 12) a |= 1 << r[0];
      else {
        a |= 1 << rankOf(leadCardOf(h, strain));
        if (touch || r[0] < 8) a |= 1 << r[0];
        if (!touch || n > 3) { a |= 1 << r[2] | 1 << r[n - 1]; if (n > 3) a |= 1 << r[3]; if (n > 4) a |= 1 << r[4]; }
      }
    }
    BP_LEADA[k] = a;
  }
  return !!(a & (1 << rankOf(card)));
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
// (test knob ROLL_SWPEN, 0: off) the switch-lead check: a hidden defender's lead after trick 1 made with 9+ cards left
// (the heuristic's or the rollouts' card: botPlayH0's leadCardIn, a master: the highest; the top of two touching honours
// J+ ; the top of a doubleton; else the lowest) that the layout's holding would not lead costs ROLL_SWPEN misfit points.
// ROLL_SWSEEN: 'p' the defenders' partner only (default), 'o' declarer's side reading the defenders too. BOT_OFF swchk: off.
// Robot partners lead this way in 100% of 638 checked switches. Defenders, ROLL_SWPEN 3: +0.007 +- 0.019 IMPs, +0.009 +- 0.005
// tricks a board (r32-stim 6,000 boards, seed a1s1): flat.
const ROLL_SWPEN = 0;
function bpSwConv(H, G) { // the card (rank) leadCardIn leads from rank mask H, the suit's cards gone before mask G
  if (!H) return -1;
  let r0 = 12; while (!(H & (1 << r0))) r0--;
  let m = true; for (let r = r0 + 1; r < 13; r++) if (!(G & (1 << r))) { m = false; break; }
  if (m) return r0;
  let r1 = r0 - 1; while (r1 >= 0 && !(H & (1 << r1))) r1--;
  if (r1 < 0) return r0; // a singleton
  if (r0 - r1 === 1 && r0 >= 9) return r0;
  let n = 0, lo = -1; for (let r = 0; r < 13; r++) if (H & (1 << r)) { n++; if (lo < 0) lo = r; }
  return n === 2 ? r0 : lo;
}
function bpSwLx(play, hidden, pool, seat, decl, t) {
  const pen = globalThis.ROLL_SWPEN != null ? +globalThis.ROLL_SWPEN : ROLL_SWPEN;
  if (!pen || OFF('swchk') || !bpOwnPlay(t)) return null; // (round 65: robots' own play only, as bpEqChecks)
  const mode = String(globalThis.ROLL_SWSEEN || 'p'), onDecl = sameSide(seat, decl);
  const who = (onDecl ? (mode.includes('o') ? SEATS.filter(s => !sameSide(s, decl)) : []) : (mode.includes('p') ? [partnerOf(seat)] : [])).filter(w => robotSeat(t, w));
  return who.length ? bpSwChecks(play, hidden, pool, who, pen) : null;
}
function bpLx(play, hidden, pool, seat, c, t) {
  const a = bpSwLx(play, hidden, pool, seat, c.declarer, t), e = bpEqChecks(play, hidden, pool, seat, c, t);
  return a && e ? a.concat(e) : a || e;
}
function bpSwChecks(play, hidden, pool, who, pen) { // who: the seats whose leads are read
  const out = [];
  for (let ti = 1; ti < play.tricks.length && ti <= 4; ti++) {
    const tr = play.tricks[ti]; if (!tr.cards.length) continue;
    const ld = tr.cards[0], j = hidden.indexOf(ld.seat);
    if (j < 0 || !who.includes(ld.seat)) continue;
    const su = ld.card[0], si = CL_SUIT[su];
    let G = 0, hm = 0, poolS = 0;
    for (let q = 0; q < play.tricks.length; q++) for (const pc of play.tricks[q].cards) if (pc.card[0] === su) { if (q < ti) G |= 1 << rankOf(pc.card); else if (pc.seat === ld.seat) hm |= 1 << rankOf(pc.card); }
    for (const x of pool) if (x[0] === su) poolS |= 1 << rankOf(x);
    out.push({ t: 0, j, s: si, hm, G, poolS, r: rankOf(ld.card), pen, D: 0 });
  }
  return out.length ? out : null;
}
// (ROLL_EQPEN 3 since round 63; 0: off) a hidden hand that beat the trick's winning card following suit with card x held no
// card just below x that would also have won (robots play the lower of equals: 100% in robot play), and in fourth seat
// no card between the winner and x (the cheapest winner). ROLL_EQSEEN: 'p' partner, 'd' declarer (defenders' view), 'o'
// the defenders (declarer's view); default 'pdo' since round 63 (was 'pd'). BOT_OFF eqchk: off. Defenders, ROLL_EQPEN 3 (r32-stim, SIDE=def): 'pd' +0.053 +- 0.024
// (6,000 boards, seed a1s1), +0.035 +- 0.019 (8,000, a1s2), +0.063 +- 0.012 (20,000, a1c1), +0.024 +- 0.012 (20,000, a1c2); 'p' +0.040 +- 0.016 (a1s1),
// +0.029 +- 0.012 (a1s2), +0.018 +- 0.009 (20,000, a1c1). Against double-dummy-sampling
// declarers (r19-vsdd): 'pd' +0.007 +- 0.031 IMPs, +0.007 +- 0.007 tricks (2,500 boards, a1v1); 'p' -0.018 +- 0.024,
// +0.003 +- 0.005 (2,100 boards, a1v2). Human declarers may win with
// the higher of equals (a falsecard); 'p' reads only partner.
// Round 63 (solver 9441e3d): defenders 'pd' +0.062 +- 0.012 (20,000, r63d1a); vs DD-sampling declarers +0.031 +- 0.020 (4,000,
// r63d1v). Declarer 'o' +0.019, +0.015, +0.035 +- 0.010 (20,000 each, r63d2a/b/e); vs DD-sampling defenders +0.049 +- 0.021,
// +0.033 +- 0.018 (4,000 + 6,000, r63d2v/w). Declarer playing a random card among exact equals: +0.003 +- 0.017; the
// higher of equals half the time: +0.004 +- 0.016 (12,000 each, r63d7ba; same boards with robot equals +0.013 +- 0.018).
// Server CPU unchanged (r32-alarmcpu, 40 boards x 3, idle).
// Reading only robot seats (robotSeat): declarer against one human defender picking at random among equals +0.006 +- 0.013
// (10,000, r63d7ca), against -0.069 +- 0.026 (5,500, r63d7bc) when every hidden seat was read.
const ROLL_EQPEN = 3;
// only a robot's cards are read: robots win with the lowest of equals, people need not (round 63: declarer reading
// defenders who pick at random among equals lost -0.073 +- 0.027 IMPs/board, r63d7bc). A table without seats (tests) is all
// robots; a seat whose earlier cards this board a person may have played is not read: a robot sitting in for an away
// player (t.subs), an empty seat (its player just left) and a robot put in during this board (since: the board, js/table.js
// robotIn); and only where robots play by botPlay (bpOwnPlay).
function robotSeat(t, w) {
  if (!bpOwnPlay(t)) return false;
  if (!t || !t.seats) return true;
  const o = t.seats[w];
  return !!o && o.kind === 'robot' && !(t.subs && t.subs[w]) && !(o.since != null && o.since === t.board);
}
// (round 65) Are the robots' cards at this table their own play (botPlay, here on the server)? Not in the page (t.local:
// practice robots play by the browser's double-dummy sampler, or BEN; and the table js/analysis.js robotDDCardStd hands
// the solver worker has no seats, so it would read as all robots, the player's seat too), nor at a friends-mode table
// (js/table.js friendsMode: a player's browser works out the robots' cards, js/net.js 'think'; this server's botPlay
// plays only when no answer comes in time). The checks that read robots' cards (bpEqChecks, bpHxDecs, bpSwLx) run only
// where this holds.
function bpOwnPlay(t) { return !t || !(t.local || (t.private && (t.friends ?? true))); }
function bpEqChecks(play, hidden, pool, seat, c, t) {
  const pen = globalThis.ROLL_EQPEN != null ? +globalThis.ROLL_EQPEN : ROLL_EQPEN;
  if (!pen || OFF('eqchk') || !bpOwnPlay(t)) return null;
  const mode = String(globalThis.ROLL_EQSEEN || 'pdo'), onDecl = sameSide(seat, c.declarer), trump = c.strain === 'N' ? null : c.strain, out = [];
  const ok = w => robotSeat(t, w) && (onDecl ? mode.includes('o') : (w === partnerOf(seat) ? mode.includes('p') : mode.includes('d')));
  for (let ti = 0; ti < play.tricks.length; ti++) {
    const cs = play.tricks[ti].cards, su = cs.length ? cs[0].card[0] : '';
    let w = cs[0];
    for (let q = 1; q < cs.length; q++) {
      const pc = cs[q], j = hidden.indexOf(pc.seat);
      if (j >= 0 && pc.card[0] === su && w.card[0] === su && rankOf(pc.card) > rankOf(w.card) && ok(pc.seat)) {
        const pr = rankOf(pc.card), wr = rankOf(w.card);
        let D = pr - 1 > wr ? 1 << (pr - 1) : 0;
        if (q === 3) for (let r = wr + 1; r < pr; r++) D |= 1 << r;
        if (D) {
          let hm = 0, poolS = 0;
          for (let k = ti; k < play.tricks.length; k++) for (const x of play.tricks[k].cards) if (x.seat === pc.seat && x.card[0] === su) hm |= 1 << rankOf(x.card);
          for (const x of pool) if (x[0] === su) poolS |= 1 << rankOf(x);
          out.push({ t: 2, j, s: CL_SUIT[su], hm, G: 0, poolS, r: 0, pen, D });
        }
      }
      if (pc.card[0] === w.card[0] ? rankOf(pc.card) > rankOf(w.card) : (trump && pc.card[0] === trump)) w = pc;
    }
  }
  return out.length ? out : null;
}
// (round 64 f2; on since round 65: ROLL_HXPEN 1, BOT_OFF hxchk or ROLL_HXPEN 0: off) the heuristic replay check: a hidden robot's earlier cards are played again by
// botPlayH on each layout (its whole hand there: the cards it played plus the layout's); a card the heuristic would not
// have played costs ROLL_HXPEN misfit points times the decision's weight (HX_W). Rollouts and the endgame make a robot's
// real card differ from its heuristic's (tests/f2diag.js: 0% at the opening lead and fourth-hand follows, 2-8% at most
// follows and discards, 12-44% at leads after trick 1), so the weights come from how often the real layout's replay
// misses against the pool's (tests/f2dbg.js). Only seats robots play are read (robotSeat), and not in the page or at a
// friends-mode table (bpOwnPlay: robot cards there come from a browser's double-dummy sampler). Dummy's cards are declarer's
// decisions (botPlayH(t, dummy) reads declarer's hand). The opening lead (botLeadWith = botLead, fast) is read by
// declarer only (ROLL_HXLEAD 'd'; defenders reading partner's lead: flat). Lazy: the pool's layouts in their order (best
// fit first) until `need` of them beat the next one's fit with their replay penalty, at most ROLL_HXLAYS layouts and
// ROLL_HXCAP botPlayH calls a decision (the rest keep their fit plus the mean replay penalty so far); replays cached
// by decision and the decider's hand (HX_CACHE). ROLL_HXSEEN as ROLL_EQSEEN; ROLL_HXT: only the last tricks (and the
// lead); ROLL_HXWHERE 'er': endgame / rollouts; BOT_OFF hxchk: off, hxlead: no lead read.
// Measured (round 64, r32-stim, ROLL_HXPEN 1): def +0.095 +- 0.018 IMPs, +0.025 +- 0.004 tricks (20,000, r64f2c); decl
// +0.131 +- 0.023, +0.041 +- 0.005 (20,000, r64f2d). Cost: botPlay CPU x1.3-1.4 on the same positions (tests/f2cpu.js);
// cheaper versions lose most of it (only the last 2 tricks, 24 layouts: def +0.016 +- 0.046; 24 layouts, END_HXN 4: +0.038 +-
// 0.034; rollouts only, x1.08 CPU: +0.048 +- 0.031, against +0.100 +- 0.036 on the same 4,000 boards, r64f2a).
// Round 65 (current code, with g1's faster replay): def +0.058 +- 0.017, decl +0.088 +- 0.023 (20,000 each, r65g1b);
// 8,000 r65g1a: def +0.074 +- 0.027, decl +0.046 +- 0.037. Server CPU on a quiet machine (r32-alarmcpu ac1/ac3, 8 runs each,
// ABBA): total 2540 vs 2549 ms off, p95 5.32 vs 5.39: no measurable cost.
// ROLL_HXPEN 2 against 1 (12,000 each, round 67): def -0.007 +- 0.009, decl -0.015 +- 0.005.
const ROLL_HXPEN = 1, ROLL_HXCAP = 400, ROLL_HXLAYS = 64, END_HXN = 16;
// (round 65 g1) ROLL_HXRED 1: a replayed follow (the decider, or declarer for dummy, follows suit) is cached by the
// decider's cards of the led suit then, not its whole hand: botPlayH's follows read the hand almost only there
// (tests/g1red.js: 0 of ~150,000 replays differ for third- and fourth-hand follows, 0.02-0.05% for second hand, where
// the defenders' sure tricks in other suits count); most follow replays then come from the cache. BOT_OFF hxred: off.
const ROLL_HXRED = 1;
// weights by the decider's side, cards left > 8 or not, and the kind (lead0 = opening lead, lead, fol1-3, disc1-3)
// (round 64) about ln[(1 - e) m / (e (1 - m))]: e how often the real layout's replay misses (rollouts, endgame), m how often
// the pool's best-fit layouts' does (tests/f2dbg.js, 40 boards; e at least 1%); 0 (not replayed) under about 0.5
const HX_W = {
  decl: { hi: { lead: 0, fol1: 0, fol2: 0, fol3: 1.3, disc1: 0, disc2: 0, disc3: 1 }, lo: { lead: 0.55, fol1: 0.6, fol2: 0, fol3: 0.9, disc1: 0, disc2: 0.75, disc3: 0 } },
  def: { hi: { lead0: 3.3, lead: 0, fol1: 1.5, fol2: 1.2, fol3: 1.8, disc1: 1.25, disc2: 2, disc3: 0 }, lo: { lead: 0, fol1: 1.1, fol2: 1.3, fol3: 1.5, disc1: 0.9, disc2: 0.8, disc3: 0.9 } } };
let botHxStats = { calls: 0, h: 0, lays: 0, ms: 0, hit: 0 };
const HX_DEAL = new Map(); // per decision (its key: what botPlayH reads but the decider's hand), botPlayH's card by the decider's whole hand (the replay is deterministic)
function bpHxDecs(t, seat, hidden) {
  const pen = OFF('hxchk') ? 0 : globalThis.ROLL_HXPEN != null ? +globalThis.ROLL_HXPEN : ROLL_HXPEN;
  const cpen = OFF('cxchk') ? 0 : globalThis.ROLL_CXPEN != null ? +globalThis.ROLL_CXPEN : ROLL_CXPEN;
  // (bpOwnPlay: not in the page, t.local, nor at a friends-mode table: there the robots' cards come from the double-dummy sampler)
  if (!(pen || cpen) || !bpOwnPlay(t)) return null;
  const play = t.play, c = t.contract, decl = c.declarer, dummy = partnerOf(decl), onDecl = sameSide(seat, decl);
  const mode = String(globalThis.ROLL_HXSEEN || 'pdo'), T = globalThis.ROLL_HXT != null ? +globalThis.ROLL_HXT : 13, T0 = !OFF('hxlead') && String(globalThis.ROLL_HXLEAD != null ? globalThis.ROLL_HXLEAD : 'd').includes(sameSide(seat, t.contract.declarer) ? 'd' : 'f');
  const wmin = +globalThis.ROLL_HXMIN || 0, red = !OFF('hxred') && !!(globalThis.ROLL_HXRED != null ? +globalThis.ROLL_HXRED : ROLL_HXRED);
  const WX = globalThis.ROLL_HXWX ? JSON.parse(globalThis.ROLL_HXWX) : null; // (test: weights to change, e.g. {"def.hi.lead":0.5})
  const ok = w => robotSeat(t, w) && (onDecl ? mode.includes('o') : (w === partnerOf(seat) ? mode.includes('p') : mode.includes('d')));
  const out = [], nT = play.tricks.length;
  // (the cache key: what botPlayH reads besides the decider's hand: the contract, auction, dummy, the play, the knobs)
  const hk = c.level + c.strain + decl + (c.doubled || '') + ':' + t.vul + ':' + (t.auction || []).map(a => a.call).join(',') + ':' + t.hands[dummy].join('') + ':' + String(globalThis.BOT_OFF || '') + ':';
  // (round 65 g1, speed) the cards gone before trick ti as suit masks (G), dummy's suit masks (DM), the play so far as a
  // string grown trick by trick (pre); each decision's play is made only when its replay calls botPlayH (hxPlay)
  const G = [0, 0, 0, 0], DM = [0, 0, 0, 0]; for (const x of t.hands[dummy]) DM[CL_SUIT[x[0]]] |= 1 << rankOf(x);
  let pre = '';
  for (let ti = 0; ti < nT; ti++) {
    const cs = play.tricks[ti].cards;
    if (pen && !(ti && ti < nT - T)) { // (ROLL_HXT: the last T tricks, and the opening lead)
      let pq = '';
      for (let q = 0; q < cs.length; q++) {
        if (q) pq += cs[q - 1].card;
        if (!q && ti === 0) { if (!T0) continue; } else if (ti < nT - T) continue;
        const pc = cs[q], dec = pc.seat === dummy ? decl : pc.seat, j = hidden.indexOf(dec);
        if (j < 0 || !ok(dec)) continue;
        const led = q ? cs[0].card[0] : '', ls = q ? CL_SUIT[led] : -1;
        if (pc.seat === dummy && q) { const m = DM[ls] & ~G[ls]; if (m && !(m & (m - 1))) continue; } // dummy's forced card
        const side = sameSide(dec, decl) ? 'decl' : 'def', hi = 13 - ti > 8 ? 'hi' : 'lo';
        const kind = !q ? (ti === 0 ? 'lead0' : 'lead') : (pc.card[0] === led ? 'fol' : 'disc') + q;
        const key = side + '.' + hi + '.' + kind;
        const w = WX && WX[key] != null ? +WX[key] : (HX_W[side][hi][kind] || 0);
        if (!w || w < wmin) continue;
        out.push({ gl: q ? G[ls] : 0, ls, fol: red && !!q && pc.card[0] === led, pl: null, ti, q, actor: pc.seat, dec, j, card: pc.card, led, w: w * pen, lead0: ti === 0 && q === 0 && typeof botLeadWith === 'function', kk: key, ix: 4 * ti + q });
      }
    }
    for (const pc of cs) { G[CL_SUIT[pc.card[0]]] |= 1 << rankOf(pc.card); pre += pc.card; }
  }
  out.cx = cpen ? cxSeats(t, hidden, ok, cpen) : null;
  if (!out.length && !out.cx) return null;
  out.hk = hk; out.cur = pre; // (the deal's key and the play so far: bpHx's replay cache, HX_DEAL)
  return out;
}
// (round 68; ROLL_CXPEN 1: on, 0 or BOT_OFF cxchk: off) the auction replay check: a hidden robot's calls are made
// again by its bidder (js/bidding.js botCallOn = botCall) with its whole hand in each layout; a call it would not have
// made costs ROLL_CXPEN times the call's weight (CX_W) in misfit points. A robot's call depends only on its hand and the
// auction, so the real layout always reproduces them (tests/i1probe.js, 300 boards: 0 misses), but the pool's best-fit
// layouts missed at least one call 40-70% of the time at 8-13 cards left (endLimits is looser than the calls). Read in
// bpHx, before the cards (the same lazy order and bound). Only robotSeat seats; as the cards, not at friends-mode tables
// or in the page (the robots' calls there are botCall's too, but this botPlay is not what plays there). With it, bpHx
// evaluates up to ROLL_CXLAYS layouts (ROLL_HXLAYS 64) and orders the endgame's first END_CXN (END_HXN 16): most layouts
// fail a call and cost little. Hidden honours placed wrong in the layouts used (tests/i1cost.js): rollouts 38% -> 36%,
// endgame 29% -> 24% (the card replay check: 41 -> 38, 33 -> 28).
// On since round 69 (951b573): r32-stim 20,000 boards a side (r69s), def +0.112 +- 0.021 IMPs/board, +0.037 +- 0.005 tricks, decl
// +0.095 +- 0.021, +0.023 +- 0.005; r19-vsdd 5,000 a side (r69v), vs DD-sampling declarers +0.039 +- 0.038, +0.022 +- 0.010 tricks,
// vs DD-sampling defenders +0.047 +- 0.042, +0.026 +- 0.010. Server CPU (r32-alarmcpu ac1/ac3, 16 runs each, idle): total +1.6%,
// p95 5.04 -> 5.27; with ROLL_DDBF, against both off: total +6.3%, p95 +6.1%.
const ROLL_CXPEN = 1, ROLL_CXCAP = 1e9, ROLL_CXLAYS = 256, END_CXN = 24;
// weights: ln[(1 - e) m / (e (1 - m))] with e (the real layout's miss rate, 0) taken as 1% and m the pool's (bids and
// doubles 15-28%, a first pass 7-9%, passes after a bid 5%); pass3: a silent seat's later passes, 2-4%, not read (nearly
// half the calls for 6% of the misses). Doubling them changed nothing.
const CX_W = { open: 4, bid: 4, rebid: 4, X: 4, pass0: 3, pass1: 3, pass2: 2, pass3: 0 };
// the hidden robots whose calls are read: per seat its calls (i: place in the auction, w: misfit points), heaviest first
function cxSeats(t, hidden, ok, cpen) {
  const a = t.auction || [], W = globalThis.ROLL_CXW ? JSON.parse(globalThis.ROLL_CXW) : CX_W, L = [[], []];
  let opened = false; const bid = {}, sil = {};
  for (let i = 0; i < a.length; i++) {
    const w = a[i].by, c = a[i].call, j = hidden.indexOf(w), k = c === 'P' ? (bid[w] ? 'pass2' : opened ? (sil[w] ? 'pass3' : 'pass1') : 'pass0') : c === 'X' || c === 'XX' ? 'X' : bid[w] ? 'rebid' : opened ? 'bid' : 'open';
    if (c !== 'P') { bid[w] = true; opened = true; } else if (opened) sil[w] = true;
    if (j >= 0 && W[k] && i < 60 && ok(w)) L[j].push({ i, w: W[k] * cpen, call: c, n: 0, K: null });
  }
  const out = [];
  for (let j = 0; j < 2; j++) if (L[j].length) { L[j].sort((x, y) => y.w - x.w || x.i - y.i); out.push({ j, seat: hidden[j], calls: L[j], memo: null }); }
  return out.length ? out : null;
}
// seat s's misfit for its calls with the whole hand W (suit masks); stops once over bound. s.memo: per hand as the calls
// read it (evKey), which calls were worked out (bit n) and which it would not have made (bit n + 15)
let cxCalls = 0;
const CX_H = [0, 0, 0, 0];
function cxMiss(t, s, W, bound) {
  for (let i = 0; i < 4; i++) CX_H[i] = EV_C[W[i]];
  const key = evKey(CX_H), v0 = s.memo.get(key) || 0, cs = s.calls;
  let v = v0, x = 0, h = null;
  for (let q = 0; q < cs.length; q++) {
    const c = cs[q], b = 1 << c.n;
    if (!(v & b)) {
      cxCalls++;
      if (!h) h = evalMasks(CX_H);
      const C = c.K[c.n] || (c.K[c.n] = botCallCtx(s.seat, t.auction[0].by, t.auction.slice(0, c.i), t.vul));
      v |= botCallOn(C, h) === c.call ? b : b | b << 15;
    }
    if (v & b << 15) { x += c.w; if (q) { cs[q] = cs[q - 1]; cs[q - 1] = c; } if (x > bound) break; } // (a miss moves its call forward)
  }
  if (v !== v0) { if (s.memo.size >= 8192) s.memo.clear(); s.memo.set(key, v); }
  return x;
}
// a replayed decision's play (the tricks before it and its trick's cards before it), made once
function hxPlay(t, d) {
  if (d.pl) return d.pl;
  const tr = t.play.tricks, cs = tr[d.ti].cards;
  return (d.pl = { tricks: d.q ? tr.slice(0, d.ti).concat([{ leader: tr[d.ti].leader, cards: cs.slice(0, d.q) }]) : tr.slice(0, d.ti) });
}
// re-sorts r.lays (endPool's order) by fit plus the replay penalty; remOf(k): layout k's hidden hands (cards left; only
// for the test HX_DBG: the hands come from r.LM, the first hidden hand's suit masks a layout)
// (round 65 g1, speed: the same cards, calls and order as round 64's) a layout's hidden hands as suit masks (whole
// hands: played | held); the replay cache keyed by the decider's whole hand as one number (its 52-bit mask); a forced
// follow found by the mask; the hands as card arrays only when a replay calls botPlayH
const HX_P13 = [1, 8192, 67108864, 549755813888], HX_MERGE = 128;
function bpHx(t, seat, hidden, r, remOf, need) { // need 0: the endgame's (END_HXN, or END_CXN when calls are read)
  const decs = bpHxDecs(t, seat, hidden);
  if (!decs) return;
  if (!need) need = +globalThis.END_HXN || (decs.cx ? END_CXN : END_HXN);
  if (globalThis.HX_SEEN) for (const d of decs) globalThis.HX_SEEN.push([seat, d.dec, t.seats ? t.seats[d.dec].kind : '']); // (test: tests/f2human.js)
  if (globalThis.HX_SEEN && decs.cx) for (const s of decs.cx) globalThis.HX_SEEN.push([seat, s.seat, 'calls', t.seats ? t.seats[s.seat].kind : '']); // (test: tests/cxcalltest.js, f2human.js)
  // (round 65 g1) the replay caches by deal (HX_DEAL: what botPlayH reads but the hands and the play) and by the
  // decision's place in the play; a deal's caches past the first card where this play differs from its last are dropped
  let D = HX_DEAL.get(decs.hk);
  if (!D) { if (HX_DEAL.size >= 64) HX_DEAL.clear(); HX_DEAL.set(decs.hk, D = { pre: '', maps: [], cx: {} }); }
  const cur = decs.cur;
  if (!cur.startsWith(D.pre)) { if (!D.pre.startsWith(cur)) { let n = 0; while (n < cur.length && cur.charCodeAt(n) === D.pre.charCodeAt(n)) n++; if (D.maps.length > n >> 1) D.maps.length = n >> 1; D.pre = cur; } }
  else D.pre = cur;
  for (const d of decs) d.cache = D.maps[d.ix] || (D.maps[d.ix] = new Map());
  const cx = decs.cx;
  if (cx) for (const s of cx) { const m = D.cx[s.seat] || (D.cx[s.seat] = { memo: new Map(), C: [] }); s.memo = m.memo; s.calls.forEach(c => { c.n = c.i >> 2; c.K = m.C; }); }
  const tm0 = bpNow(), why0 = botWhy, lays = r.lays, pens = r.pens, LM = r.LM, P = lays.length, cap = +globalThis.ROLL_HXCAP || ROLL_HXCAP, nlay = +globalThis.ROLL_HXLAYS || (decs.cx ? ROLL_CXLAYS : ROLL_HXLAYS), ccap = +globalThis.ROLL_CXCAP || ROLL_CXCAP;
  botHxStats.calls++; cxCalls = 0;
  const playedBy = {}; for (const w of hidden) playedBy[w] = [];
  for (const tr of t.play.tricks) for (const pc of tr.cards) if (playedBy[pc.seat]) playedBy[pc.seat].push(pc.card);
  // played (P0, P1) and pool (PL: the hidden hands' cards left) suit masks
  const P0 = [0, 0, 0, 0], P1 = [0, 0, 0, 0], PL = [0, 0, 0, 0], W0 = [0, 0, 0, 0], W1 = [0, 0, 0, 0];
  for (const x of playedBy[hidden[0]]) P0[CL_SUIT[x[0]]] |= 1 << rankOf(x);
  for (const x of playedBy[hidden[1]]) P1[CL_SUIT[x[0]]] |= 1 << rankOf(x);
  for (const w of hidden) for (const x of remainingHand(t.hands, t.play, w)) PL[CL_SUIT[x[0]]] |= 1 << rankOf(x);
  const H = {}; for (const s of SEATS) H[s] = t.hands[s];
  const tt = { contract: t.contract, auction: t.auction, vul: t.vul, hands: H, play: null };
  // the hidden hands botPlayH reads: the deciders' (a defender's replay reads no other hidden hand; declarer's and
  // dummy's read declarer's and dummy's)
  let need0 = false, need1 = false; for (const d of decs) { if (d.j) need1 = true; else need0 = true; }
  const nomtf = OFF('hxmtf'), ev = []; let calls = 0, sumX = 0, i = 0, LA = null; // (LA: the opening lead's auction context, botLeadCtx)
  const top = []; // the `need` lowest new penalties so far (sorted)
  const cards = W => { const a = []; for (let su = 0; su < 4; su++) { const m = W[su]; for (let q = 12; q >= 0; q--) if (m & (1 << q)) a.push(BP_CARD[su * 13 + q]); } return a; }; // (= sortHand of the cards)
  // (round 68) a layout that fails a call is put off (dq) at its first miss, and worked out only if too few layouts
  // pass all the calls (most of the time enough do)
  const dq = []; let di = -1;
  for (;;) {
    let o, x0 = 0;
    if (di < 0) {
      if (i >= P || (top.length >= need && top[need - 1] <= pens[lays[i]]) || calls >= cap || cxCalls >= ccap || ev.length + dq.length >= nlay) { di = 0; continue; }
      o = i++;
    } else {
      if (di >= dq.length) break;
      o = dq[di][0]; x0 = dq[di++][1];
      if (calls >= cap || (top.length >= need && pens[lays[o]] + x0 >= top[need - 1])) { sumX += x0; ev.push([pens[lays[o]] + x0, o, lays[o]]); continue; }
    }
    const k = lays[o], b = 4 * k;
    let hs0 = 0, hs1 = 0, built = false;
    for (let su = 0; su < 4; su++) { const m = LM[b + su]; W0[su] = P0[su] | m; W1[su] = P1[su] | (PL[su] ^ m); }
    if (need0) hs0 = W0[0] + W0[1] * HX_P13[1] + W0[2] * HX_P13[2] + W0[3] * HX_P13[3];
    if (need1) hs1 = W1[0] + W1[1] * HX_P13[1] + W1[2] * HX_P13[2] + W1[3] * HX_P13[3];
    let x = 0; const bound = top.length >= need ? top[need - 1] - pens[k] : Infinity;
    if (cx) {
      const cb = di < 0 ? 0 : bound;
      for (let q = 0; q < cx.length && x <= cb; q++) x += cxMiss(t, cx[q], cx[q].j ? W1 : W0, cb - x);
      if (di < 0 && x > 0) { dq.push([o, x]); continue; }
    }
    if (x <= bound) for (let q = 0; q < decs.length; q++) {
      const d = decs[q];
      let hs;
      if (d.fol) { const m = (d.j ? W1 : W0)[d.ls] & ~d.gl; if (d.actor === d.dec && !(m & (m - 1))) continue; hs = -1 - m; } // (ROLL_HXRED) a follow: keyed by the led suit's cards then (one: forced, no botPlayH call)
      else { if (d.actor === d.dec && d.led) { const m = (d.j ? W1 : W0)[d.ls] & ~d.gl; if (!(m & (m - 1))) continue; } // a forced follow: no botPlayH call
        hs = d.j ? hs1 : hs0; }
      let h = d.cache.get(hs);
      if (h === undefined) {
        if (!built && !d.lead0) { built = true; if (need0) H[hidden[0]] = cards(W0); if (need1) H[hidden[1]] = cards(W1); }
        tt.play = hxPlay(t, d); calls++;
        try { h = d.lead0 ? botLeadWithM(d.j ? W1 : W0, LA || (LA = d.cache.LA || (d.cache.LA = botLeadCtx(t.auction || [], t.contract, d.dec, t.vul))), t.auction || [], t.contract, d.dec) : botPlayH(tt, d.actor); } catch (e) { h = d.card; }
        if (d.cache.size >= 4096) d.cache.clear();
        d.cache.set(hs, h);
      } else botHxStats.hit++;
      if (h !== d.card) { x += d.w; if (q && !nomtf) { const z = decs[q - 1]; decs[q - 1] = d; decs[q] = z; } if (x > bound) break; } // (a miss moves its decision forward: the next layouts' likely misses come first, so the bound stops them sooner)
    }
    sumX += x; ev.push([pens[k] + x, o, k]);
    const v = pens[k] + x; let a = top.length; top.push(v); while (a > 0 && top[a - 1] > v) { top[a] = top[a - 1]; a--; } top[a] = v; if (top.length > need) top.length = need;
  }
  for (const s of SEATS) H[s] = t.hands[s];
  if (globalThis.HX_DBG) { // (test) the replay penalty of the real layout and of the first 16 layouts
    const g = globalThis.HX_DBG; let x = 0;
    const K = g.K || (g.K = {}), A = k => K[k] || (K[k] = [0, 0, 0, 0]);
    for (const d of decs) { tt.play = hxPlay(t, d); const h = botPlayH(tt, d.actor); A(d.kk)[0]++; if (h !== d.card) { x += d.w; A(d.kk)[1]++; } }
    for (const e of ev.slice().sort((a, b) => a[1] - b[1]).slice(0, 16)) { const rm = remOf(e[2]); for (const w of hidden) H[w] = sortHand(playedBy[w].concat(rm[w]));
      for (const d of decs) { tt.play = hxPlay(t, d); const h = botPlayH(tt, d.actor); A(d.kk)[2]++; if (h !== d.card) A(d.kk)[3]++; } }
    for (const s of SEATS) H[s] = t.hands[s];
    g.n = (g.n || 0) + 1; g.trueX = (g.trueX || 0) + x; g.true0 = (g.true0 || 0) + (x ? 0 : 1);
    let n = 0, s0 = 0; for (const e of ev.slice().sort((a, b) => a[1] - b[1]).slice(0, 16)) { n++; s0 += e[0] - pens[e[2]]; } g.layX = (g.layX || 0) + (n ? s0 / n : 0);
    g.ev = (g.ev || 0) + ev.length; g.decs = (g.decs || 0) + decs.length;
  }
  const mx = ev.length ? sumX / ev.length : 0;
  // the evaluated layouts by their new penalty (stable), merged with the rest (in their order, penalty + mx)
  ev.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const nl = lays instanceof Int32Array ? new Int32Array(P) : new Array(P);
  let a = 0, b = i, o = 0;
  // (round 65 g1, speed) only the first HX_MERGE (at least END_LAYOUTS) are merged in order: the endgame reads at most
  // END_LAYOUTS layouts and the rollouts their K; the rest follow in any order
  const M = Math.max(HX_MERGE, +globalThis.END_LAYOUTS || 0, need);
  while (a < ev.length && b < P && o < M) {
    if (ev[a][0] < pens[lays[b]] + mx || (ev[a][0] === pens[lays[b]] + mx && ev[a][1] < b)) nl[o++] = ev[a++][2];
    else nl[o++] = lays[b++];
  }
  while (a < ev.length) nl[o++] = ev[a++][2];
  if (b < P) { if (nl instanceof Int32Array) nl.set(lays.subarray(b), o); else for (; b < P; b++) nl[o++] = lays[b]; } // (the rest in their order: one copy, speed)
  r.lays = nl;
  botWhy = why0;
  botHxStats.h += calls; botHxStats.cx = (botHxStats.cx || 0) + cxCalls; botHxStats.lays += ev.length; botHxStats.ms += bpNow() - tm0;
}
function endPool(pool, out, hidden, n0, n1, rand, P, base, lims, ld, keep = false, lx = null) { // ld: the opening lead check (botEndgame, ROLL_ELPEN); keep (botRollout): also each layout's shuffle, to deal its hands
  const HV = { A: 4, K: 3, Q: 2, J: 1 }, SI = CL_SUIT;
  // (a hand's penalty: js/ddplay.js ddSeatPen's terms in the same order; the limits copied into arrays first, for speed)
  // (round 44 cold44) one top-level endPen over Float64Arrays, not per-call closures (V8 deoptimised those)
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
      if (!(ld.any ? bpLeadAny(m, ld.strain, ld.card) : bpLeadOk(m, ld.strain, ld.card))) pens[k] += ld.pen; // (= !leadCards(the cards of mask m, ld.strain).includes(ld.card); ld.any: a person's lead, bpLeadAny)
    }
    if (lx) for (let q = 0; q < lx.length; q++) { const e = lx[q], H = e.hm | (e.j === 0 ? LM[4 * k + e.s] : e.poolS ^ LM[4 * k + e.s]); if (e.t === 2) { if (H & e.D) pens[k] += e.pen; } else if (bpSwConv(H, e.G) !== e.r) pens[k] += e.pen; }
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
  return { lays, LM, hands, pens };
}
function botEndgame(t, seat, rc) {
  endGave = false;
  const play = t.play, c = t.contract, hands = t.hands;
  const my = remainingHand(hands, play, seat);
  const left = my.length;
  // (round 60) the search starts at 8 cards (was 7; END_TRICKS 7 still bounds the rollouts): defenders END_TRICKSD
  // +0.019, +0.025, +0.030 IMPs a board on three 20,000-board seeds (less server CPU: the search is cheaper than the
  // rollouts it replaces); declarer END_TRICKSC +0.011, +0.025, +0.050, and +0.029 against double-dummy-sampling
  // defenders. Test knobs: ROLL_ENDD the defenders' depth; BOT_OFF endd8 / endc8: back to 7.
  const endT = t.local ? +globalThis.END_PT || END_TRICKS_PAGE : sameSide(seat, c.declarer) ? +globalThis.END_TRICKS || (OFF('endc8') ? END_TRICKS : END_TRICKSC) : +globalThis.ROLL_ENDD || +globalThis.END_TRICKS || (OFF('endd8') ? END_TRICKS : END_TRICKSD);
  if (left > endT || left < 2) return null;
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
    const lhm = olj >= 0 ? bpLeadHum(t, ol.seat) : 0; // (round 66) a person's lead: ROLL_LHUM
    if (lpen && olj >= 0 && lhm) {
      const su = ol.card[0], si = SI[su];
      let pm = 0, poolS = 0;
      for (const tr of play.tricks) for (const pc of tr.cards) if (pc.seat === ol.seat && pc.card[0] === su) pm |= 1 << rankOf(pc.card);
      for (const x of pool) if (x[0] === su) poolS |= 1 << rankOf(x);
      ld = { j: olj, s: si, su, pm, poolS, card: ol.card, strain: c.strain, pen: lpen, any: lhm === 1 };
    }
    const r = endPool(pool, out, hidden, n0, n1, rand, P, base, lims, ld, false, bpLx(play, hidden, pool, seat, c, t));
    if (!r) return null;
    if (String(globalThis.ROLL_HXWHERE || 'er').includes('e')) bpHx(t, seat, hidden, r, k => { const o = {}; for (let j = 0; j < 2; j++) { const a = []; for (let su = 0; su < 4; su++) { const m = j ? poolM[su] ^ r.LM[4 * k + su] : r.LM[4 * k + su]; for (let q = 12; q >= 0; q--) if (m & (1 << q)) a.push(BP_CARD[su * 13 + q]); } o[hidden[j]] = a; } return o; }, 0);
    if (globalThis.CX_PROBE) globalThis.CX_PROBE('e', t, seat, hidden, r, +globalThis.END_HXN || END_HXN);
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
  // (round 63) END_LAZY 1: a card the heuristic's did not beat on a layout keeps the heuristic card's count there as an
  // upper bound (one null-window solve instead of stepping down to its exact count); a bound is made exact only when its
  // card's total with bounds is the best (after each layout) or when the stop at 8 layouts needs exact counts. The same
  // card as without it on the same layouts, with fewer nodes a layout: more layouts in the budget. BOT_OFF elazy: off
  // (on since round 63, solver 9441e3d: decisions at an unlimited budget identical, nodes -40%; decisions at the budget
  // 16 -> 29 layouts. r32-stim def +0.005 +- 0.006, decl +0.023 +- 0.007 (20,000 each, r63d3j/l); r19-vsdd def +0.049 +- 0.013
  // (4,000, r63d3k). On the solver before: def +0.027 +- 0.007, decl +0.017 +- 0.009 (20,000), vsdd def +0.016 +- 0.014,
  // decl +0.050 +- 0.020 (4,000).)
  const lz = !OFF('elazy') && !!(globalThis.END_LAZY != null ? +globalThis.END_LAZY : END_LAZY), LV = [];
  const scOf = v => { const s = scoreContract(c, onDecl ? v : 13 - v, t.vul); return onDecl ? s : -s; };
  const refine = (Lw, i) => { // card i's exact count on layout Lw, down from its bound (false: out of nodes)
    const P = pre[i], got = P.got, h2 = Lw.hl.slice();
    h2[P.i] &= ~P.bit;
    const S = claimSolver({ h: h2, trump: P.trump, leader: P.leader, cur: P.cur }, side, Math.max(1, budget - nodes), ttShare);
    let v = Lw.val[i], r = S.win(v - got);
    while (r === false && v > got) { v--; r = S.win(v - got); }
    nodes += S.nodes();
    if (r === null) return false;
    sc[i] += scOf(v) - scOf(Lw.val[i]); Lw.val[i] = v; Lw.ex[i] = 1; Lw.nx--;
    return true;
  };
  const pickLz = () => { // the best total (bounds included), the heuristic's card on a tie (as the pick below)
    let best = cands.indexOf(rc), bs = best >= 0 ? sc[best] : -1e18;
    for (let i = 0; i < cands.length; i++) if (sc[i] > bs + 1e-9) { bs = sc[i]; best = i; }
    return best;
  };
  const exactLz = () => { // make the best card's bounds exact until the best card has only exact counts (false: out of nodes)
    for (;;) {
      const b = pickLz();
      if (b < 0 || b === ri) return true;
      const Lw = LV.find(x => !x.ex[b]);
      if (!Lw) return true;
      if (!refine(Lw, b)) return false;
    }
  };
  let lzOut = false;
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
    let ok = true, base = 0, nx = 0;
    const ex = lz ? new Uint8Array(cands.length).fill(1) : null;
    for (const i of order) {
      const P = pre[i], got = P.got, h2 = hl.slice();
      h2[P.i] &= ~P.bit;
      const S = claimSolver({ h: h2, trump: P.trump, leader: P.leader, cur: P.cur }, side, Math.max(1, budget - nodes), ttShare);
      let v;
      if (i === ri) { if (guess >= got) v = stepVal(S, Math.min(guess, got + left), got); else { v = S.value(); if (v !== null) v += got; } if (v !== null) guess = v; }
      else if (lz) { // (END_LAZY) only whether it beats the heuristic's card; if not, at most the same count (a bound)
        let r = S.win(base + 1 - got);
        if (r === false) { v = base; if (base > got) { ex[i] = 0; nx++; } }
        else if (r === null) v = null;
        else { v = base + 1; while (v - got < left) { r = S.win(v + 1 - got); if (r === null) { v = null; break; } if (!r) break; v++; } }
      } else v = stepVal(S, base, got); // up or down from the heuristic card's count, one trick at a time
      nodes += S.nodes();
      if (v === null) { ok = false; break; }
      val[i] = v;
      if (i === ri) base = v;
    }
    if (!ok) break;
    for (let i = 0; i < cands.length; i++) { const dT = onDecl ? val[i] : 13 - val[i]; const s = scoreContract(c, dT, t.vul); sc[i] += onDecl ? s : -s; }
    n++;
    if (lz) {
      const Lw = { hl, val, ex, nx };
      LV.push(Lw);
      if (!exactLz()) { // out of nodes: this layout dropped (its refinements too), the counts so far kept
        for (let i = 0; i < cands.length; i++) sc[i] -= scOf(val[i]);
        LV.pop(); n--; lzOut = true; break;
      }
      // the stop below needs every total exactly equal: bounds that equal totals hide are made exact first
      // (a refinement only lowers a card's total, so the heuristic's card stays the best)
      if (n >= 8 && sc.every(x => x === sc[0]) && LV.some(x => x.nx)) {
        let eq = true, out = false;
        for (const x of LV) for (let i = 0; eq && !out && x.nx && i < cands.length; i++) if (!x.ex[i]) {
          if (!refine(x, i)) out = true; else eq = sc.every(y => y === sc[0]);
        }
        if (out) break;
        if (!eq) continue;
      }
    }
    if (n >= 8 && sc.every(x => x === sc[0])) break; // no difference so far: the heuristic's card
  }
  botEndStats.nodes += nodes; botEndStats.lays += n;
  if (nodes >= budget) botEndStats.over++;
  if (n < (+globalThis.END_MINL || END_MINL)) { endGave = nodes >= budget; return null; }
  if (lz && lzOut && !exactLz()) { // (END_LAZY, a layout dropped) the best card with only exact counts
    let best = ri, bs = sc[ri];
    for (let i = 0; i < cands.length; i++) if (sc[i] > bs + 1e-9 && LV.every(x => x.ex[i])) { bs = sc[i]; best = i; }
    return cands[best];
  }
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
      // the suit. Notrump, and suit contracts once the opponents have no trumps (declarer +0.016 to +0.030 IMPs/board).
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
    // BOT_OFF 'eqBeat': off. (round 37) eqBeatDecl: the same for declarer and dummy in every seat (+0.010 +- 0.002 IMPs/board).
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
    const W = BOT_FOLLOW_W[group];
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
    // In third hand, ruff above dummy with the cheapest trump that can win.
    // Spend a master trump this way only to take the setting trick.
    if (ruffs.length > 1 && pos === 2 && !onDeclSide && nextSeat(seat) === dummy && !ofN(dummyCards, led)) {
      const dummyTrumps = of(dummyCards, trump);
      if (dummyTrumps.length) {
        const dummyTop = rankOf(high(dummyTrumps));
        const over = ruffs.filter(x => rankOf(x) > dummyTop);
        if (over.length && over.length < ruffs.length) {
          const cheapest = low(over);
          if (!isMaster(cheapest) || bpTricksWon(play, c).def === 13 - (c.level + 6)) return R('ruffOver', cheapest);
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
  if (!trump && onDeclSide && pool.length > 1) { const dk = discKeepM(); if (dk) { // (round 41) keep running suits (DISC_KEEP)
    const rk = (arr, s) => { const o = []; for (let i = 0; i < arr.length; i++) if (arr[i][0] === s) o.push(rankOf(arr[i])); return o.sort((a, b) => b - a); };
    const p2 = pool.filter(s => { const un = []; for (let r = 12, b = BP_SUIT_IX[s] * 13; r >= 0; r--) if (!(mk[b + r] & 4)) un.push(r);
      return !bpKeepSuit(dk, rk(my, s), rk(pCards, s), un); });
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
// of equals, a transposition table at the start of each trick (round 62: partition search, an entry standing for
// every position that agrees on the cards that mattered), a quick count of top winners for the side on lead, and the
// last two tricks worked out directly. Up to 7 tricks left it always finishes within the server budget
// (p99 about 2 ms), 8 tricks 90% (p99 5 ms; tests/claimtest.js); past its node budget it answers null and the
// callers fall back to claimTopTricks (the server first goes on searching over several requests: claimHoldsStep).
const CL_SUIT = { S: 0, H: 1, D: 2, C: 3 }, CL_BUDGET = { budget: true };
// Node budgets (about 0.1 microseconds a node in Node since round 21; round 62: a node is a card tried, a table look,
// a bounds() call, or 3 for the last two tricks, about the same CPU each): answering a claim, and a robot deciding whether to claim (tried at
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
const CL_WAYS = 16; // entries in a set of the transposition table (round 62: 4 thrash, 32 no better)
const clNewTT = () => { const n = 1 << 16; return { E: new Int32Array(n * 8), mask: n - 1, gen: 0 }; };
function clTT() { // 2^16 entries, made once (see claimSolver: the layout of an entry, round 62)
  if (!clTable) clTable = clNewTT();
  return clTable;
}
// A guess of the tricks `side` takes (claimSolver value() steps win() from it, round 63): in each plain suit its cards above
// all the other side's (at most its longer holding), in trumps its extra trumps plus those winners
function clGuess(pos, side) {
  const h = pos.h, O = (side + 1) & 3, Q = (side + 3) & 3;
  const g = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 16; i++) g[i] = h[i];
  for (let k = 0; k < pos.cur.length; k++) { const q = pos.cur[k]; g[q[0] * 4 + q[1]] |= 1 << q[2]; }
  let e = 0;
  for (let su = 0; su < 4; su++) {
    const a = g[side * 4 + su], b = g[(side ^ 2) * 4 + su], S = a | b, Op = g[O * 4 + su] | g[Q * 4 + su];
    const w = clBits(S >>> (clTop(Op) + 1)), l = Math.max(clBits(a), clBits(b)), x = Math.min(w, l);
    e += su === pos.trump ? Math.max(0, clBits(S) - clBits(Op)) + x : x;
  }
  return e;
}
function claimSolver(pos, side, maxNodes = CLAIM_NODES, share = null) { // share: {} kept by the caller (the same side and trumps), so its solves share the transposition table
  const h = new Int32Array(16), trump = pos.trump, k0 = pos.cur.length;
  // the cards of every trick on the search path (index: 4 * trick + place in the trick), the moves tried there and
  // the keys kept for the search after the card that ends a trick: scratch tables shared by all solvers (a search
  // runs to its end before another starts; win() puts back the cards of the trick in progress)
  if (!clBufs) clBufs = { tSeat: new Int8Array(56), tSuit: new Int8Array(56), tRank: new Int8Array(56), mvBuf: new Int32Array(56 * 14), kBuf: new Int32Array(56 * 14 * 4), kW: new Int8Array(56 * 14), kH: new Int32Array(56 * 14), kS0: new Int32Array(56 * 14), kS1: new Int32Array(56 * 14), tSg: new Int32Array(56), tWin: new Int8Array(56), tM: new Int32Array(56), tK: new Int32Array(56), tKA: new Int32Array(56 * 4), bqT: new Int8Array(4), W: new Int8Array(4), qL: new Int8Array(4), qP: new Int8Array(4), rL: new Int8Array(4), rP: new Int8Array(4), qT: new Int8Array(4), c2S: new Int8Array(8), c2R: new Int8Array(8), c2P: new Int8Array(4), kLead: new Int8Array(56), kDisc: new Int8Array(224), kLeadE: new Int8Array(56) };
  // tWin[b + k]: the place (index) of the card winning the trick so far after card k; tM[b + su]: the trick's cards
  // in suit su so far (b, the trick's first index, is a multiple of 4); tK[b + su]: suit su's key (suitKey) at the
  // start of the trick (speed)
  const { tSeat, tSuit, tRank, mvBuf, kBuf, kW, kH, kS0, kS1, tSg, tWin, tM, tK, tKA } = clBufs;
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
  // Round 62 (partition search, see the table below): with the lowest rank each bound read, for a cut-off: bqT[su] the
  // lowest rank quick() compared in suit su (16: none), bThS / bThO the lowest trump rank topTrumps read for this side /
  // the other side; most() reads only the suits' lengths.
  // Round 63 (39% fewer nodes with the other round 63 changes, the same values): quick() also counts the leader's and
  // partner's side-suit winners while the opponents have trumps (as many rounds as each opponent with trumps follows
  // suit), as many of the leader's winners before crossing to partner as partner has spare cards to throw, the leader
  // cashing its own top cards of a suit before crossing to partner in it, and an overtaken singleton; topTrumps counts a
  // hand's trumps less those the other side can beat; and every bound reads only the cards its count used (the line
  // counted, down to the last card it needs to hold: e.g. 2 winners read down to the second of them, not down to the
  // opponents' top card), so its cut-off stands for more positions.
  let bHi = 0, bTS = 0, bTO = 0, bMS = 0, bMO = 0, bThS = 16, bThO = 16;
  const { bqT, W, qL, qP, rL, rP, qT } = clBufs;
  function trTricks(X, O) { // X's trumps less the most of them O's trumps can beat (one higher card each)
    let n = 0, av = 0;
    for (let m = X | O; m;) { const r = 31 - Math.clz32(m); m ^= 1 << r; if ((O >>> r) & 1) av++; else if (av) av--; else n++; }
    return n;
  }
  function bounds() {
    const L = leader, P = L ^ 2, A = (L + 1) & 3, B = (L + 3) & 3, mine = (L & 1) === side;
    let q = -1, oppTr = 0, rT = 16; // (rT: in a trump contract, the trumps read for the leader to draw the opponents')
    bqT[0] = 16; bqT[1] = 16; bqT[2] = 16; bqT[3] = 16;
    let tS = 0, tO = 0, thS = 16, thO = 16; // topTrumps(side), topTrumps(side ^ 1)
    if (trump >= 0) {
      const tL = h[L * 4 + trump], tP = h[P * 4 + trump], tA = h[A * 4 + trump], tB = h[B * 4 + trump];
      oppTr = Math.max(clPC[tA], clPC[tB]);
      if (oppTr) {
        let tops = 0;
        if (tL) tops = clPC[tL >>> (clTop(tP | tA | tB) + 1)];
        if (tops < oppTr) {
          // (round 63) and side-suit winners, as many rounds as every opponent with trumps follows suit: the leader's,
          // or as many of the leader's as partner has cards that aren't winners to throw, then a low card to partner's
          // winners in one suit and partner's winners elsewhere
          let lc = 0, pc = 0;
          for (let su = 0; su < 4; su++) {
            qL[su] = 0; qP[su] = 0; rL[su] = 16; rP[su] = 16;
            if (su === trump) continue;
            const mL = h[L * 4 + su], mP = h[P * 4 + su], mA = h[A * 4 + su], mB = h[B * 4 + su], cA = clPC[mA], cB = clPC[mB];
            const lim = tA ? (tB && cB < cA ? cB : cA) : cB;
            if (!lim) continue;
            if (mL) { const w = clPC[mL >>> (clTop(mP | mA | mB) + 1)], x = w < lim ? w : lim; if (x) { qL[su] = x; lc += x; rL[su] = thrJ(mL, x); } }
            if (mP) { const w = clPC[mP >>> (clTop(mL | mA | mB) + 1)], x = w < lim ? w : lim; if (x) { qP[su] = x; pc += x; rP[su] = thrJ(mP, x); } }
          }
          let best = tops + lc, bs = -1, bu = 0;
          if (pc) for (let su = 0; su < 4; su++) {
            const mL = h[L * 4 + su]; if (!qP[su] || !mL || clTop(mL) > clTop(h[P * 4 + su])) continue;
            const k = tops + lc - qL[su], u = k < left - pc ? k : left - pc;
            if (pc + u > best) { best = pc + u; bs = su; bu = u; }
          }
          q = best;
          // the ranks read: the line counted only (the top cards of each suit held as counted)
          if (bs < 0 || bu) { if (tops) bqT[trump] = thrJ(tL, tops); for (let su = 0; su < 4; su++) if (su !== trump && su !== bs) bqT[su] = rL[su]; }
          if (bs >= 0) { for (let su = 0; su < 4; su++) if (rP[su] < bqT[su]) bqT[su] = rP[su]; const a = clTop(h[L * 4 + bs]); if (a < bqT[bs]) bqT[bs] = a; }
        } else rT = thrJ(tL, oppTr);
      }
      // topTrumps (round 63: more than trumps above all the other side's): one hand's trumps less those the other side's
      // trumps can beat, one higher trump each (each of the hand's trumps is played in a trick of its own, which only a
      // higher trump of the other side takes); the ranks read: down to the hand's lowest trump
      const nL = trTricks(tL, tA | tB), nP = trTricks(tP, tA | tB), nA = trTricks(tA, tL | tP), nB = trTricks(tB, tL | tP);
      const tMine = nL > nP ? nL : nP, tOpp = nA > nB ? nA : nB;
      let thMine = 16, thOpp = 16;
      if (tMine && (tA | tB)) { const x = nL === tMine ? clLow(tL) : 0, y = nP === tMine ? clLow(tP) : 0; thMine = x > y ? x : y; }
      if (tOpp && (tL | tP)) { const x = nA === tOpp ? clLow(tA) : 0, y = nB === tOpp ? clLow(tB) : 0; thOpp = x > y ? x : y; }
      if (mine) { tS = tMine; tO = tOpp; thS = thMine; thO = thOpp; } else { tS = tOpp; tO = tMine; thS = thOpp; thO = thMine; }
    }
    let nM = 0, nO = 0; // most(): the leader's side, the other side (before the cap at left)
    let lc = 0, pc = 0;
    for (let su = 0; su < 4; su++) {
      const mL = h[L * 4 + su], mP = h[P * 4 + su], mA = h[A * 4 + su], mB = h[B * 4 + su];
      const cL = clPC[mL], cP = clPC[mP], cA = clPC[mA], cB = clPC[mB];
      if (su === trump) { nM += cL + cP; nO += cA + cB; } else { nM += cL > cP ? cL : cP; nO += cA > cB ? cA : cB; }
      if (q < 0) {
        // a hand's winners while it keeps the lead: its cards above all the others (read: down to the last of them), all
        // its cards once those exhaust the opponents and partner can't be made to overtake (read: down to its lowest card)
        const ab = cA > cB ? cA : cB;
        let lw = 0, pw = 0, rl = 16, rp = 16, tl = 0;
        if (mL) {
          const tops = clPC[mL >>> (clTop(mP | mA | mB) + 1)];
          tl = tops;
          if (tops >= ab && (!mP || clTop(mP) < clLow(mL))) { lw = cL; rl = mP ? clLow(mL) : ab ? thrJ(mL, ab) : 16; }
          else if (tops) { lw = tops; rl = thrJ(mL, tops); }
        }
        if (mP) {
          const tops = clPC[mP >>> (clTop(mL | mA | mB) + 1)];
          if (tops >= ab && (!mL || clTop(mL) < clLow(mP))) { pw = cP; rp = mL ? clLow(mP) : ab ? thrJ(mP, ab) : 16; }
          else if (tops) { pw = tops; rp = thrJ(mP, tops); }
        }
        qL[su] = lw; qP[su] = pw; rL[su] = rl; rP[su] = rp; qT[su] = tl;
        lc += lw; pc += pw;
      }
    }
    if (q < 0) {
      let best = lc, bs = -1, bu = 0, br = 16;
      for (let s = 0; s < 4; s++) {
        const pw = qP[s], mL = h[L * 4 + s];
        if (!mL) continue;
        const a = clTop(mL), c = clTop(h[P * 4 + s]);
        if (a > c) { // (round 63) the leader's winners here first, then a low card to partner's cards above the opponents'
          const x = qT[s], mP = h[P * 4 + s], cP = clPC[mP];
          if (!x || !mP || clPC[mL] <= x || (oppTr && s === trump)) continue;
          const l2 = thrJ(mL, x + 1); if (l2 > c) continue;
          const pa = clPC[mP >>> (clTop(h[A * 4 + s] | h[B * 4 + s]) + 1)], p2 = pa < cP - x ? pa : cP - x;
          if (p2 <= 0) continue;
          const pcs = pc - pw + p2, lcs = lc - qL[s], f = left - pcs - x, u = lcs < f ? lcs : f;
          if (u >= oppTr && x + pcs + u > best) { best = x + pcs + u; bs = s; bu = u; const rp = thrJ(mP, p2); br = l2 < rp ? l2 : rp; }
          continue;
        }
        if (!pw) continue;
        const lcs = lc - qL[s];
        let pcs = pc, ro = qP[s] ? rP[s] : 16; // (ro: the ranks read for partner's winners here)
        if (clPC[mL] === 1) { // (round 63) the leader's only card of the suit, overtaken: partner's cards above the opponents' win
          const mP = h[P * 4 + s], mA = h[A * 4 + s], mB = h[B * 4 + s], t = clPC[mP >>> (clTop(mA | mB) + 1)], ab = Math.max(clPC[mA], clPC[mB]);
          const d = (t >= ab ? clPC[mP] : t) - pw;
          if (d > 0) { pcs += d; ro = t >= ab ? (ab ? thrJ(mP, ab) : 16) : thrJ(mP, t); }
        }
        // (round 63) as many of the leader's winners first as partner has cards that aren't winners to throw (before: all
        // of them or none), but the opponents' trumps drawn first (oppTr of them)
        const u = lcs < left - pcs ? lcs : left - pcs;
        if (u >= oppTr && pcs + u > best) { best = pcs + u; bs = s; bu = u; br = ro < a ? ro : a; }
      }
      q = Math.min(best, left);
      // the ranks read: the line counted only
      if (q > 0) {
        if (trump >= 0 && rT < bqT[trump]) bqT[trump] = rT;
        if (bs < 0 || bu) for (let su = 0; su < 4; su++) if (su !== bs && rL[su] < bqT[su]) bqT[su] = rL[su];
        if (bs >= 0) {
          for (let su = 0; su < 4; su++) if (su !== bs && rP[su] < bqT[su]) bqT[su] = rP[su];
          if (br < bqT[bs]) bqT[bs] = br;
        }
      }
    }
    if (nM > left) nM = left;
    if (nO > left) nO = left;
    const mostS = mine ? nM : nO, mostO = mine ? nO : nM;
    bTS = tS; bTO = tO; bThS = thS; bThO = thO; bMS = mostS; bMO = mostO;
    bHi = Math.min(mine ? left : left - q, left - tO, mostS);
    return Math.max(mine ? q : 0, tS, left - mostO);
  }

  // The transposition table (shared by all solvers, one at a time: entries of another solve count as empty), round
  // 62: partition search (as in Bo Haglund's DDS, after Ginsberg): an entry holds bounds on the tricks this side takes
  // from a trick's start that hold for every position with the same leader, the same suit lengths in each hand and
  // the same holders of each suit's top j cards (j per suit, often few): the search finds the lowest rank each result
  // read (the trick winners' comparisons, the bounds, the entries it used) and keeps only the cards from there up.
  // The table is in sets of CL_WAYS entries chosen by the lengths and leader (a new entry takes a slot of an older
  // solve, else a random one); entry i is E[8i ... 8i + 7]: the lengths (2 words, a nibble a hand and suit), gen * 4 +
  // leader, each suit's top-j key (suitKey shortened to its top j cards), lo | hi << 4 | (best + 1) << 8; G[i] a hash
  // of the lengths, leader and gen (scanned first), GN[i] the gen. On 1,136 positions of 7-8 tricks (r61 nodebench.js)
  // the search tried 49% fewer cards than with exact keys, in 15% less time.
  const T = share && share.T || clTT(); // (share.T: a table of the caller's own, claimHoldsStep)
  const G = T.G || (T.G = new Int32Array(T.mask + 1)), GN = T.GN || (T.GN = new Int32Array(T.mask + 1)); // each entry's tag (lengths, leader, gen hashed), scanned first, and gen (speed)
  const SG = T.SG || (T.SG = new Int32Array((T.mask + 1) / CL_WAYS)); // (round 63, speed) each set's gen at its last store: a set without one of this solve's entries isn't scanned
  let gen = T.gen;
  if (!(share && share.gen === gen && share.trump === trump && share.side === side)) {
    gen = T.gen = (gen + 1) | 0;
    if (gen === 1) { G.fill(0); GN.fill(0); SG.fill(0); } // (a table its owner emptied, E zeroed and gen 0 (js/daily.js serverTakes), as a new one: the same answers as the server's)
  }
  if (share) { share.gen = gen; share.trump = trump; share.side = side; }
  const ES = T.E, tmask = T.mask & ~(CL_WAYS - 1), gen4 = gen << 2, genX = Math.imul(gen, 0x2545F491);
  let key0 = 0, key1 = 0, key2 = 0, key3 = 0, sg0 = 0, sg1 = 0, vic = 0;
  function suitKey(su) { // (the holder's 2 bits, 0-3, are bit r of h[4 + su] | h[12 + su] and of h[8 + su] | h[12 + su])
    const b = h[4 + su], c = h[8 + su], d = h[12 + su], B = b | d, C = c | d;
    let v = 1;
    for (let m = h[su] | B | c; m;) { const r = 31 - Math.clz32(m); m ^= 1 << r; v = (v << 2) | ((B >>> r) & 1) | (((C >>> r) & 1) << 1); }
    return v;
  }
  function keyOf() { key0 = suitKey(0) | (leader << 28); key1 = suitKey(1); key2 = suitKey(2); key3 = suitKey(3); }
  function sigOf() { // the suits' lengths: suit su's at bit 16 * (su & 1) of sg(su >> 1), hand s's at 4 * s from there
    sg0 = clPC[h[0]] | clPC[h[4]] << 4 | clPC[h[8]] << 8 | clPC[h[12]] << 12 | clPC[h[1]] << 16 | clPC[h[5]] << 20 | clPC[h[9]] << 24 | clPC[h[13]] << 28;
    sg1 = clPC[h[2]] | clPC[h[6]] << 4 | clPC[h[10]] << 8 | clPC[h[14]] << 12 | clPC[h[3]] << 16 | clPC[h[7]] << 20 | clPC[h[11]] << 24 | clPC[h[15]] << 28;
  }
  function sigHash(s0, s1, ld) { // the hash of these lengths and leader: its bits in tmask pick the set
    const x = Math.imul(s0 ^ Math.imul(s1, 0x9E3779B1) ^ Math.imul(ld + 1, 0x85EBCA77), 0x27D4EB2F);
    return x ^ (x >>> 15);
  }
  // the rank of the j-th highest card of mask M (16 if j is 0)
  function thrJ(M, j) { if (!j) return 16; for (; j > 1; j--) M ^= 1 << (31 - Math.clz32(M)); return 31 - Math.clz32(M); }
  // W (the lowest rank read in each suit) from entry j's top-j keys, the suits' cards being M0 ... M3
  function wOf(j, M0, M1, M2, M3) {
    W[0] = thrJ(M0, (31 - Math.clz32(ES[j + 3])) >> 1); W[1] = thrJ(M1, (31 - Math.clz32(ES[j + 4])) >> 1);
    W[2] = thrJ(M2, (31 - Math.clz32(ES[j + 5])) >> 1); W[3] = thrJ(M3, (31 - Math.clz32(ES[j + 6])) >> 1);
  }
  // A card played stands for its run of equals below it (moves(), trick()): if the result read a rank within the run, it
  // reads the whole run (the positions after the other cards of the run are the same ones in relative ranks)
  function runAdj(su, r, mine, others) {
    const t = W[su]; if (t > r) return;
    let rl = r; const all = mine | others;
    for (;;) { const below = all & ((1 << rl) - 1); if (!below) break; const nx = 31 - Math.clz32(below); if (!((mine >>> nx) & 1)) break; rl = nx; }
    if (rl < t) W[su] = rl;
  }
  let lastBest = -1; // the lead that settled the last trick searched from its start
  // the suit of the last lead that settled a trick, by tricks left and seat (a killer move, round 62: 6% fewer nodes)
  // (round 63) and the suit of the last discard that settled a position, by tricks left, seat and suit led: tried first among
  // discards (7% fewer nodes)
  // (round 64) and the last lead that settled a trick's start, by tricks left and seat (as lastBest: suit, cards above it)
  const { kLead, kDisc, kLeadE } = clBufs; kLead.fill(-1); kDisc.fill(-1); kLeadE.fill(-1); // (round 64, speed: kept in clBufs, reset by each solver: solvers run one at a time)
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
        // (round 62) in a trump contract, a suit partner can ruff (void, with trumps) early, one an opponent can ruff
        // last, its winners too: 20% fewer nodes on r61 nodebench.js
        // (round 64, same values, nodes -29% on rollDdbPick's 9-11 card positions, -15% at 7-8 cards, -13% at 5-6: weights
        // tuned on the 9-11 card bench, ~/Projects/bridge-r64-work/f1/bench) early: a suit whose second-highest card is
        // partner's (above mine) with the top card on my left (a finesse, +70; on my right +20), the last lead that settled
        // a trick here (kLeadE: tricks left and seat, +120; its suit +50, was 150); late: trumps (-60; -140 when the
        // opponents have none; their winners another -40), at no trumps a suit an opponent is out of (-40, its winners
        // -200 as those of a suit an opponent can ruff, was -120). Winners 120 + length (was 100), partner's ruff 60 (was
        // 120), partner's top card +80 (was 50), others +3 a card partner holds in the suit.
        const mA = h[((seat + 1) & 3) * 4 + su], mP = h[(seat ^ 2) * 4 + su], mB = h[((seat + 3) & 3) * 4 + su];
        let rf = 0;
        if (top >= 0 && pTop > clTop(m) && pTop === clTop(all ^ (1 << top))) rf = clTop(mA) === top ? 70 : clTop(mB) === top ? 20 : 0;
        if (trump < 0) { if (!mA || !mB) rf -= 40; }
        else if (su !== trump) {
          if (!mP && h[(seat ^ 2) * 4 + trump]) rf = 60;
          if ((!mA && h[((seat + 1) & 3) * 4 + trump]) || (!mB && h[((seat + 3) & 3) * 4 + trump])) rf -= 150;
        }
        const tl = su !== trump ? 0 : (mA | mB) ? -60 : -140, kE = kLeadE[left * 4 + seat], pl = 3 * clPC[mP] + (pTop === top && top >= 0 ? 80 : 0) + rf;
        for (let x = m; x;) {
          const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
          if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue; // equal to my next card up, which stands for both
          const up = clPC[all >>> (r + 1)];
          const s = best >= 0 && best >> 4 === su && up === (best & 15) ? 1000 : (r > top ? 120 + clPC[m] - (rf < 0 ? 200 : 0) + (tl ? tl - 40 : 0) : pl - r + tl) + (kLead[left * 4 + seat] === su ? 50 : 0) + (kE === ((su << 4) | up) ? 120 : 0);
          // (one word per move: score, then 15 - its place in the generation order, so equal scores keep that order, then the move)
          const pk = ((s + 256) << 12) | ((15 - n) << 8) | (su << 4) | r;
          let i = n++;
          while (i > 0 && mvBuf[o0 + i - 1] < pk) { mvBuf[o0 + i] = mvBuf[o0 + i - 1]; i--; }
          mvBuf[o0 + i] = pk;
        }
      }
      return n;
    }
    // Out of the led suit (trick() calls this only then, so su !== led): a card that wins the trick so far scores
    // 60 - r, others -r, less 30 for a trump (round 63: the suit's length no longer counts, 3 * length before: 2.5%
    // fewer nodes), plus 40 in the killer discard suit (kDisc); here as s + 128 with each suit's parts worked out once
    // (round 32, speed)
    const wS = tSuit[w], wR = tRank[w];
    for (let su = 0; su < 4; su++) {
      const m = h[seat * 4 + su]; if (!m) continue;
      const others = h[((seat + 1) & 3) * 4 + su] | h[((seat + 2) & 3) * 4 + su] | h[((seat + 3) & 3) * 4 + su] | tM[b + su];
      const c1 = 128 - (su === trump ? 30 : 0) + (kDisc[(left * 4 + seat) * 4 + tSuit[b]] === su ? 40 : 0), thr = partnerWins ? 13 : su === wS ? wR : su === trump ? -1 : 13, sb = su << 4; // (a card above thr wins the trick so far)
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
      // (round 63) second hand: low first when fourth hand (partner) holds the suit's top card over the trick so far and
      // third hand (third hand following suit or unable to ruff). Second hand otherwise, and third hand: first the lowest
      // card that beats the trick so far and every card the later hands hold in the suit (the top of its run of
      // equals), when it isn't the lowest card that beats the trick so far anyway (8% fewer nodes)
      let lowFirst = false, rs = -1;
      if (thr < 13 && k < 3) {
        const t3 = (seat + 1) & 3, m3 = h[t3 * 4 + led], m4 = k === 1 ? h[((seat + 2) & 3) * 4 + led] : 0;
        if (k === 1) lowFirst = clTop(m4) > thr && clTop(m4) > clTop(m3) && (m3 !== 0 || trump < 0 || led === trump || !h[t3 * 4 + trump]);
        const hiM = m ^ lowM;
        if (!lowFirst && hiM) {
          const sure = hiM & ~((2 << Math.max(thr, clTop(m3 | m4))) - 1);
          if (sure && (sure & -sure) !== (hiM & -hiM)) {
            rs = 31 - Math.clz32(sure & -sure);
            for (;;) { const up = m & ~((2 << rs) - 1); if (!up) break; const nx = 31 - Math.clz32(up & -up); if (others & ((1 << nx) - (2 << rs))) break; rs = nx; }
            mvBuf[o0 + n++] = (led << 4) | rs;
          }
        }
      } else if (k === 2) { // partner winning
        const t3 = (seat + 1) & 3, m3 = h[t3 * 4 + led], pr = tRank[tWin[b + 1]];
        if (clTop(m3) > pr) { const sure = m & ~((2 << clTop(m3)) - 1); if (sure) { rs = 31 - Math.clz32(sure & -sure); for (;;) { const up = m & ~((2 << rs) - 1); if (!up) break; const nx = 31 - Math.clz32(up & -up); if (others & ((1 << nx) - (2 << rs))) break; rs = nx; } mvBuf[o0 + n++] = (led << 4) | rs; } }
      }
      if (lowFirst) for (let x = lowM; x;) {
        const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
        if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue;
        mvBuf[o0 + n++] = (led << 4) | r;
      }
      for (let x = m ^ lowM; x;) {
        const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
        if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue;
        if (r !== rs) mvBuf[o0 + n++] = (led << 4) | r;
      }
      if (!lowFirst) for (let x = lowM; x;) {
        const r = 31 - Math.clz32(x & -x); x ^= 1 << r;
        if (x && (others & ((x & -x) - (1 << (r + 1)))) === 0) continue;
        if (r !== rs) mvBuf[o0 + n++] = (led << 4) | r;
      }
    } else n = moves(seat, k, b, k ? -1 : best);
    let a0 = 16, a1 = 16, a2 = 16, a3 = 16; // the union of the results' read ranks, when no card succeeds
    if (k === 3) { // the trick's last card. First a card whose trick alone settles it (round 62: no table looks here, dearer now)
      const w2 = tWin[b + 2], wS = tSuit[w2], wR = tRank[w2], wSeat = tSeat[w2], left1 = left - 1;
      for (let i = 0; i < n; i++) {
        const mv = mvBuf[o0 + i] & 255, su = mv >> 4, r = mv & 15;
        const me = su === wS ? r > wR : su === trump, w = me ? seat : wSeat, nd = need - ((w & 1) === side ? 1 : 0);
        kW[o0 + i] = w; // (kept for the search below)
        if (isMax ? nd <= 0 : nd > left1) {
          W[0] = 16; W[1] = 16; W[2] = 16; W[3] = 16;
          const ws = me ? su : wS, wr = me ? r : wR; // the winner's comparisons
          if (clPC[tM[b + ws]] + (su === ws ? 1 : 0) >= 2 && wr < W[ws]) W[ws] = wr;
          if (W[su] <= r) runAdj(su, r, h[seat * 4 + su], h[((seat + 1) & 3) * 4 + su] | h[((seat + 2) & 3) * 4 + su] | h[((seat + 3) & 3) * 4 + su] | tM[b + su]);
          return isMax;
        }
      }
      // the position after each card: its keys from the suits' keys after the first three cards (tKA, round 22) and its
      // lengths from the trick's first (tSg) (speed). (round 32: the card stays in h and leader / left as they are;
      // clKeyDel counts only the cards below it)
      let s0 = 0, s1 = 0;
      const q3 = 4 * (b + 2), sk0 = tKA[q3], sk1 = tKA[q3 + 1], sk2 = tKA[q3 + 2], sk3 = tKA[q3 + 3];
      if (left1 > 2) {
        if (b || !k0) { s0 = tSg[b]; s1 = tSg[b + 1]; for (let c = b; c < b + 3; c++) { const cs = tSuit[c], sh = 16 * (cs & 1) + 4 * tSeat[c]; if (cs < 2) s0 = (s0 - (1 << sh)) | 0; else s1 = (s1 - (1 << sh)) | 0; } }
        else { sigOf(); s0 = sg0; s1 = sg1; }
      }
      for (let i = 0; i < n; i++) {
        const mv = mvBuf[o0 + i] & 255, su = mv >> 4, r = mv & 15, bit = 1 << r;
        const w = kW[o0 + i], nd = need - ((w & 1) === side ? 1 : 0);
        let kq = -1;
        if (left1 > 2 && nd > 0 && nd <= left1) {
          const M = h[su] | h[4 + su] | h[8 + su] | h[12 + su];
          if (su === 0) { key0 = clKeyDel(sk0, r, M); key1 = sk1; key2 = sk2; key3 = sk3; }
          else if (su === 1) { key0 = sk0; key1 = clKeyDel(sk1, r, M); key2 = sk2; key3 = sk3; }
          else if (su === 2) { key0 = sk0; key1 = sk1; key2 = clKeyDel(sk2, r, M); key3 = sk3; }
          else { key0 = sk0; key1 = sk1; key2 = sk2; key3 = clKeyDel(sk3, r, M); }
          const sh = 16 * (su & 1) + 4 * seat, c0 = su < 2 ? (s0 - (1 << sh)) | 0 : s0, c1 = su < 2 ? s1 : (s1 - (1 << sh)) | 0;
          kq = (o0 + i) * 4; kBuf[kq] = key0; kBuf[kq + 1] = key1; kBuf[kq + 2] = key2; kBuf[kq + 3] = key3; kH[o0 + i] = sigHash(c0, c1, w); kS0[o0 + i] = c0; kS1[o0 + i] = c1;
        }
        h[seat * 4 + su] ^= bit;
        const old = leader;
        leader = w; left--;
        const res = search(nd, kq);
        leader = old; left++;
        h[seat * 4 + su] ^= bit;
        const me = w === seat, ws = me ? su : wS, wr = me ? r : wR;
        if (clPC[tM[b + ws]] + (su === ws ? 1 : 0) >= 2 && wr < W[ws]) W[ws] = wr;
        if (W[su] <= r) runAdj(su, r, h[seat * 4 + su], h[((seat + 1) & 3) * 4 + su] | h[((seat + 2) & 3) * 4 + su] | h[((seat + 3) & 3) * 4 + su] | tM[b + su]);
        if (res === isMax) { if (su !== tSuit[b] && !h[seat * 4 + tSuit[b]]) kDisc[(left * 4 + seat) * 4 + tSuit[b]] = su; return res; }
        if (W[0] < a0) a0 = W[0]; if (W[1] < a1) a1 = W[1]; if (W[2] < a2) a2 = W[2]; if (W[3] < a3) a3 = W[3];
      }
      W[0] = a0; W[1] = a1; W[2] = a2; W[3] = a3;
      return !isMax;
    }
    tSeat[b + k] = seat;
    for (let i = 0; i < n; i++) {
      const mv = mvBuf[o0 + i] & 255, su = mv >> 4, r = mv & 15, bit = 1 << r;
      h[seat * 4 + su] ^= bit; tSuit[b + k] = su; tRank[b + k] = r;
      if (k < 3 && left > 3) { // the suits' keys after this card (only its own suit's changes; the 4th card's table look needs them with 3+ tricks left after it: with 2 search() needs no keys)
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
      if (W[su] <= r) runAdj(su, r, h[seat * 4 + su], h[((seat + 1) & 3) * 4 + su] | h[((seat + 2) & 3) * 4 + su] | h[((seat + 3) & 3) * 4 + su] | tM[b + su]);
      if (res === isMax) {
        if (k && su !== tSuit[b] && !h[seat * 4 + tSuit[b]]) kDisc[(left * 4 + seat) * 4 + tSuit[b]] = su;
        if (!k) { lastBest = (su << 4) | clPC[(h[su] | h[4 + su] | h[8 + su] | h[12 + su]) >>> (r + 1)]; kLead[left * 4 + seat] = su; kLeadE[left * 4 + seat] = lastBest; }
        return res;
      }
      if (W[0] < a0) a0 = W[0]; if (W[1] < a1) a1 = W[1]; if (W[2] < a2) a2 = W[2]; if (W[3] < a3) a3 = W[3];
    }
    if (!k) lastBest = -1;
    W[0] = a0; W[1] = a1; W[2] = a2; W[3] = a3;
    return !isMax;
  }
  // The last two tricks (2 cards each) worked out directly, with the ranks read (round 62, speed: no table, bounds or
  // nodes): every card is tried (no runs), so W is the cut-off card's or the union of all.
  const { c2S, c2R, c2P } = clBufs;
  function l2Leaf(need) { // both tricks with the cards picked (c2P[s]: the first trick's card of seat s)
    let w = leader, tr = 0;
    for (let t = 0; t < 2; t++) {
      const l = w, o = t;
      let j = l * 2 + (c2P[l] ^ o), ws = c2S[j], wr = c2R[j], n = 1;
      for (let i = 1; i < 4; i++) { const s = (l + i) & 3, q = s * 2 + (c2P[s] ^ o), qs = c2S[q]; if (qs === ws) { n++; if (c2R[q] > wr) { w = s; wr = c2R[q]; } } else if (qs === trump) { w = s; ws = qs; wr = c2R[q]; n = 1; } }
      // (n: the cards of the winning suit; a trump played after the led suit's cards resets it, a later trump counts)
      if (n >= 2 && wr < W[ws]) W[ws] = wr;
      if ((w & 1) === side) tr++;
    }
    return tr >= need;
  }
  function l2Rec(k, ls, need) {
    const s = (leader + k) & 3, isMax = (s & 1) === side;
    let a0 = 16, a1 = 16, a2 = 16, a3 = 16;
    for (let a = 0; a < 2; a++) {
      if (k && c2S[s * 2 + a] !== ls && (c2S[s * 2] === ls || c2S[s * 2 + 1] === ls)) continue;
      c2P[s] = a;
      let res;
      if (k === 3) { W[0] = 16; W[1] = 16; W[2] = 16; W[3] = 16; res = l2Leaf(need); }
      else res = l2Rec(k + 1, k ? ls : c2S[s * 2 + a], need);
      if (res === isMax) return res;
      if (W[0] < a0) a0 = W[0]; if (W[1] < a1) a1 = W[1]; if (W[2] < a2) a2 = W[2]; if (W[3] < a3) a3 = W[3];
    }
    W[0] = a0; W[1] = a1; W[2] = a2; W[3] = a3;
    return !isMax;
  }
  function last2(need) {
    for (let s = 0; s < 4; s++) { let n = s * 2; for (let su = 0; su < 4; su++) for (let m = h[s * 4 + su]; m; m &= m - 1) { c2S[n] = su; c2R[n++] = 31 - Math.clz32(m & -m); } }
    return l2Rec(0, -1, need);
  }
  // (round 63) Does the side not on lead win this trick whatever the leader leads (each suit the leader holds: the
  // suit's top card is an opponent's and partner can't ruff, or an opponent ruffs and partner follows or can't
  // overruff its top trump)? So the leader's side doesn't take every trick left. Sets W (the ranks read) when it does.
  function oppWin1() {
    const L = leader, P = L ^ 2, A = (L + 1) & 3, B = (L + 3) & 3;
    const tP = trump >= 0 ? h[P * 4 + trump] : 0, tA = trump >= 0 ? h[A * 4 + trump] : 0, tB = trump >= 0 ? h[B * 4 + trump] : 0;
    let w0 = 16, w1 = 16, w2 = 16, w3 = 16, wt = 16;
    for (let X = 0; X < 4; X++) {
      if (!h[L * 4 + X]) continue;
      const mP = h[P * 4 + X], mA = h[A * 4 + X], mB = h[B * 4 + X], top = clTop(h[L * 4 + X] | mP | mA | mB);
      if ((((mA | mB) >>> top) & 1) && (trump < 0 || X === trump || mP || !tP)) { if (X === 0) w0 = top; else if (X === 1) w1 = top; else if (X === 2) w2 = top; else w3 = top; continue; }
      if (trump < 0 || X === trump) return false;
      if (!mA && tA && (mP || clTop(tA) > clTop(tP))) { if (!mP && clTop(tA) < wt) wt = clTop(tA); continue; }
      if (!mB && tB && (mP || clTop(tB) > clTop(tP))) { if (!mP && clTop(tB) < wt) wt = clTop(tB); continue; }
      return false;
    }
    W[0] = w0; W[1] = w1; W[2] = w2; W[3] = w3;
    if (wt < W[trump]) W[trump] = wt;
    return true;
  }
  function search(need, kq = -1) { // at the start of a trick; kq: where kBuf holds this position's key, if it does. Sets W.
    if (need <= 0 || need > left) { W[0] = 16; W[1] = 16; W[2] = 16; W[3] = 16; return need <= 0; }
    if (left === 1) { // the last trick: one card each
      let w = -1, ws = 0, wr = 0, nws = 0;
      for (let i = 0; i < 4; i++) {
        const s = (leader + i) & 3; let su = 0; while (su < 3 && !h[s * 4 + su]) su++; // (never past this seat's suits)
        const r = clTop(h[s * 4 + su]);
        if (w < 0 || (su === ws ? r > wr : su === trump)) { w = s; ws = su; wr = r; }
      }
      for (let s = 0; s < 4; s++) if (h[s * 4 + ws]) nws++; // (the winner's comparisons: other cards of its suit)
      W[0] = 16; W[1] = 16; W[2] = 16; W[3] = 16;
      if (nws >= 2) W[ws] = wr;
      return (w & 1) === side;
    }
    if (left === 2) { nodes += 3; return last2(need); } // (3: about its CPU in nodes)
    nodes++; // (round 62: a table look, and below bounds(), cost about as much as a node each: the budgets count them, to keep their CPU)
    let hx, s0, s1;
    if (kq >= 0) { key0 = kBuf[kq]; key1 = kBuf[kq + 1]; key2 = kBuf[kq + 2]; key3 = kBuf[kq + 3]; hx = kH[kq >> 2]; s0 = kS0[kq >> 2]; s1 = kS1[kq >> 2]; }
    else { keyOf(); sigOf(); s0 = sg0; s1 = sg1; hx = sigHash(s0, s1, leader); }
    const v0 = key0 & 0x0FFFFFFF, v1 = key1, v2 = key2, v3 = key3, gl = gen4 | leader;
    const M0 = h[0] | h[4] | h[8] | h[12], M1 = h[1] | h[5] | h[9] | h[13], M2 = h[2] | h[6] | h[10] | h[14], M3 = h[3] | h[7] | h[11] | h[15];
    let best = -1;
    const st = hx & tmask, tg = hx ^ genX, sgOld = SG[st >> 4] !== gen;
    if (!sgOld) for (let e = st; e < st + CL_WAYS; e++) {
      if (G[e] !== tg) continue;
      const j = e << 3;
      if (ES[j] !== s0 || ES[j + 1] !== s1 || ES[j + 2] !== gl) continue;
      const p0 = ES[j + 3], p1 = ES[j + 4], p2 = ES[j + 5], p3 = ES[j + 6];
      if ((v0 >>> (Math.clz32(p0) - Math.clz32(v0))) !== p0 || (v1 >>> (Math.clz32(p1) - Math.clz32(v1))) !== p1 || (v2 >>> (Math.clz32(p2) - Math.clz32(v2))) !== p2 || (v3 >>> (Math.clz32(p3) - Math.clz32(v3))) !== p3) continue;
      const x = ES[j + 7], lo = x & 15, hi = (x >> 4) & 15;
      if (lo >= need || hi < need) { wOf(j, M0, M1, M2, M3); return lo >= need; }
      if (best < 0) best = (x >> 8) - 1;
    }
    const lo = bounds(); nodes++;
    if (lo >= need) {
      W[0] = 16; W[1] = 16; W[2] = 16; W[3] = 16;
      if (left - bMO < need) { if (bTS >= need) W[trump] = bThS; else { W[0] = bqT[0]; W[1] = bqT[1]; W[2] = bqT[2]; W[3] = bqT[3]; } }
      return true;
    }
    if (bHi < need) {
      W[0] = 16; W[1] = 16; W[2] = 16; W[3] = 16;
      if (bMS >= need) { if (left - bTO < need) W[trump] = bThO; else { W[0] = bqT[0]; W[1] = bqT[1]; W[2] = bqT[2]; W[3] = bqT[3]; } }
      return false;
    }
    if (((leader & 1) === side ? need === left : need === 1) && oppWin1()) return (leader & 1) !== side; // (W set there)
    const b = (L0 - left) * 4;
    tK[b] = v0; tK[b + 1] = key1; tK[b + 2] = key2; tK[b + 3] = key3; tSg[b] = s0; tSg[b + 1] = s1;
    lastBest = -1;
    const res = trick(0, need, best);
    if (lastBest >= 0) best = lastBest;
    // keep the result for every position that agrees on the cards from the lowest rank read up
    const j0 = clPC[M0 >>> W[0]], j1 = clPC[M1 >>> W[1]], j2 = clPC[M2 >>> W[2]], j3 = clPC[M3 >>> W[3]];
    const p0 = v0 >>> ((31 - Math.clz32(v0)) - 2 * j0), p1 = v1 >>> ((31 - Math.clz32(v1)) - 2 * j1), p2 = v2 >>> ((31 - Math.clz32(v2)) - 2 * j2), p3 = v3 >>> ((31 - Math.clz32(v3)) - 2 * j3);
    let lo2 = res ? need : 0, hi2 = res ? left : need - 1, js = -1;
    // (a set without this solve's entries: its last slot, the one the scan below takes then)
    if (sgOld && SG[st >> 4] !== gen) { js = (st + CL_WAYS - 1) << 3; SG[st >> 4] = gen; } else for (let e = st; e < st + CL_WAYS; e++) {
      const j = e << 3;
      if (G[e] === tg && ES[j] === s0 && ES[j + 1] === s1 && ES[j + 2] === gl && ES[j + 3] === p0 && ES[j + 4] === p1 && ES[j + 5] === p2 && ES[j + 6] === p3) {
        const x = ES[j + 7]; if ((x & 15) > lo2) lo2 = x & 15; if (((x >> 4) & 15) < hi2) hi2 = (x >> 4) & 15; js = j; break;
      }
      if (js < 0 && GN[e] !== gen) js = -2 - j;
    }
    if (js === -1) js = (st + (vic++ & (CL_WAYS - 1))) << 3; else if (js < -1) js = -2 - js;
    G[js >> 3] = tg; GN[js >> 3] = gen; ES[js] = s0; ES[js + 1] = s1; ES[js + 2] = gl; ES[js + 3] = p0; ES[js + 4] = p1; ES[js + 5] = p2; ES[js + 6] = p3; ES[js + 7] = lo2 | hi2 << 4 | (best + 1) << 8;
    return res;
  }
  function win(n) {
    setCur();
    if (k0) for (let su = 0; su < 4; su++) tKA[4 * (k0 - 1) + su] = suitKey(su); // the keys after the trick in progress's cards so far
    try { return n <= 0 ? true : n > L0 ? false : k0 ? trick(k0, n) : search(n); } catch (e) { if (e === CL_BUDGET) return null; throw e; }
  }
  return {
    win,
    value() { // (round 63) win() stepping from a guess (clGuess) instead of a binary search: 10% fewer nodes
      let v = Math.max(1, Math.min(L0, clGuess(pos, side))), r = win(v);
      if (r === null) return null;
      if (r) { while (v < L0) { r = win(v + 1); if (r === null) return null; if (!r) break; v++; } return v; }
      while (--v > 0) { r = win(v); if (r === null) return null; if (r) return v; }
      return 0;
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
if (typeof module !== 'undefined') module.exports = { simulateBoard, botCall, botPlay, bpEqChecks, bpOwnPlay, bpLeadAny, bpLeadHum, botWhyLast: () => botWhy, botEndStats: () => botEndStats, botRollStats: () => botRollStats, botHxStats: () => botHxStats, hxReset: () => HX_DEAL.clear(), botFeatures, botFeatureNames: k => k === "switch" ? BOT_SWITCH_NAMES : k === "lead" ? BOT_DLEAD_NAMES : k === "follow" ? BOT_FOLLOW_NAMES : BOT_DISCARD_NAMES, sureTricks, exactTricks, shown, claimSolver, claimPos, claimHolds, claimHoldsStep, CLAIM_STEPS, claimAccept, claimTopTricks, robotClaimCount, robotClaimKey };
