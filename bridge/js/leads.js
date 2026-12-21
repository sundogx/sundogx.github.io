// ===== Robot opening leads =====
// One decision per board, made with the least information, so it gets its own code:
//  - leadCardOf: the conventional card in a suit (top of a sequence, interior sequences, ace against suits,
//    fourth best from an honour, top of a doubleton, middle from three small).
//  - leadPrior: how good leading each suit tends to be, from the leader's holding and the auction. A linear
//    score on lead "features" (sequences, length, partner's and the opponents' suits, unsupported honours,
//    singletons, trumps…), fitted to double-dummy results of thousands of robot auctions, the way Bird and
//    Anthias's "Winning Notrump Leads" / "Winning Suit Contract Leads" rate leads by simulation.
//  - botLead: the heuristic robot's lead, the suit with the best prior.
//  - leadChoose: the double-dummy robot's lead. Deals the unseen cards many times, consistent with the
//    auction (leadLimits: shown() ranges and lengths, both the minimum and the maximum), solves each layout,
//    and leads the suit whose conventional card has the best average IMP result against the other leads,
//    plus the prior. The prior steadies the choice when only ~20 layouts fit in the time budget.
// Pure functions over plain data, no DOM: used by js/bots.js, js/ddplay.js (in the page's worker) and tests.
if (typeof require !== 'undefined' && typeof SEATS === 'undefined') Object.assign(globalThis, require('./engine.js'));


// ---- The card in a suit ----
// cards: the leader's cards in one suit. strain: the contract's strain.
function leadCardOf(cards, strain) {
  const h = cards.slice().sort((a, b) => rankOf(b) - rankOf(a));
  if (h.length <= 2) return h[0];
  const r = h.map(rankOf), nt = strain === 'N';
  if (r[0] >= 8 && r[0] - r[1] === 1) { // top two touching (AK, KQ, QJ, JT, T9)
    if (h.length < 4 || !nt) return h[0];
    if (r[1] - r[2] <= 2) return h[0]; // KQJ, KQT: top of a (near) sequence; KQxx vs NT: fourth best
    if (r[0] === 12) return h[0]; // AKxx
  }
  if (r[1] >= 7 && r[1] - r[2] === 1 && r[0] - r[1] >= 2 && (nt || r[0] !== 12)) return h[1]; // interior: KJT, QT9, AJT (NT)
  if (!nt && h[0][1] === 'A') return h[0]; // no underleading aces against a suit
  if (h.length === 3) return r[0] >= 8 ? h[2] : h[1]; // low from an honour, middle from three small
  return r[0] >= 8 ? h[3] : h[1]; // fourth best from an honour, second highest from four small (MUD-ish)
}
function leadCards(hand, strain) { return SUITS.filter(s => hand.some(c => c[0] === s)).map(s => leadCardOf(hand.filter(c => c[0] === s), strain)); }

// ---- What the auction showed, tightened for the lead ----
function leadShown(auction, seat, vul) {
  try { if (typeof shown === 'function') return shown(auction, seat, vul); } catch (e) { }
  return null;
}
// X (test knob, off; ddView's opts.limx through leadView): js/ddplay.js's DD_LIMX limits for the lead too. Measured flat
// (round 13 ddlim2, tests/ddacc-lim.js TO=1 on boards where X changes a limit: 6,000 held-out boards, 712 leads,
// -0.031 +- 0.033 IMPs, +0.006 +- 0.007 tricks), so the lead keeps the plain limits.
function leadLimits(auction, seat, vul, X) {
  const k = leadDD().ddAuctionLimits(auction, seat, vul, true, false, X || {});
  const info = leadShown(auction, seat, vul);
  if (info) {
    if (info.ptsMax < 37) k.hcpMax = Math.min(k.hcpMax, info.ptsMax + (info.nt ? 0 : 1));
    if (info.maxLen) for (const s of SUITS) if (info.maxLen[s] < 13) k.lenMax[s] = Math.min(k.lenMax[s], info.maxLen[s]);
  }
  // 1NT-3NT / 2NT-3NT: responder went straight to game without Stayman or a transfer
  const mine = auction.filter(a => a.by === seat && a.call !== 'P');
  if (mine.length === 1 && mine[0].call === '3N') {
    const i = auction.indexOf(mine[0]), p = auction.slice(0, i).filter(a => a.call !== 'P');
    if (p.length === 1 && sameSide(p[0].by, seat) && /^[12]N$/.test(p[0].call)) { k.lenMax.S = Math.min(k.lenMax.S, 4); k.lenMax.H = Math.min(k.lenMax.H, 4); }
  }
  if (k.hcpMax < k.hcpMin) k.hcpMax = k.hcpMin;
  for (const s of SUITS) if (k.lenMax[s] < k.lenMin[s]) k.lenMax[s] = k.lenMin[s];
  return k;
}

// The suits each call bids: nat[i] for auction[i], a string of suit letters ('' for none). A call the system reads as artificial (its meaning has art:
// Stayman, transfers, cue bids, splinters, key-card asks and answers, control bids, the round-27 slam try 1NT 2C 2H 3S)
// bids its own suit only when the meaning shows length there (3+), and bids any other suit it shows 4+ in (a transfer
// 2D bids hearts, Michaels bids the suits it shows). Before round 28 every suit bid counted
// as bidding the suit (BOT_OFF 'artrd', test knob: that reading), for the lead's "unbid suit" and partner's suits, and
// for js/bots.js's switch features. Only botLead (leadPrior's art) and js/bots.js read it: the double-dummy lead's prior
// (leadView, LEAD_W, fitted on the old reading) is unchanged.
function leadNatural(auction, vul) {
  const suit = auction.map(a => /^[1-7][CDHS]$/.test(a.call) ? a.call[1] : '');
  if ((globalThis.BOT_OFF || []).includes('artrd') || !suit.some(x => x)) return suit;
  let metas = null;
  try { const f = typeof auctionMetas === 'function' ? auctionMetas : typeof _metas === 'function' ? _metas : null; if (f) metas = f(auction, vul); } catch (e) { metas = null; }
  if (!metas) return suit;
  return suit.map((x, i) => { if (!x) return ''; const m = metas[i], s = auction[i].call[1]; if (!m || !m.art) return s; let r = m.mn && m.mn[s] >= 3 ? s : ''; if (m.mn) for (const t of SUITS) if (t !== s && m.mn[t] >= 4) r += t; return r; });
}

// ---- The prior: features of leading each suit ----
const LEAD_FEATURES = ['len4', 'len5', 'single', 'dbl', 'xxx', 'seq3', 'seq2', 'AK', 'inter', 'Kunsup', 'Aunsup', 'Qunsup', 'honDbl', 'singHon',
  'pSuit', 'pSuitA', 'oSuit', 'oSuit5', 'unbid', 'major', 'trump', 'trumpDummyPref', 'trumpPenPass', 'singleTrumpCtl', 'hcpOther',
  // round 24: the contract's level and doubling with the holding (weights 0 in LEAD_W, used by LEAD_WB)
  'AunsupSlam', 'AunsupPart', 'trumpPart', 'honSlam', 'xxxSlam', 'singleHigh', 'seqX', 'trumpX', 'len4Game', 'long4Tr', 'single4Tr', 'pSuitX', 'AKslam', 'honDblGame', 'oSuitGame'];
// Feature vector for leading suit s. hand: the leader's 13 cards; seat: the leader.
function leadFeatures(hand, s, auction, contract, seat, ctx) {
  ctx = ctx || leadContext(hand, auction, contract, seat);
  const cs = hand.filter(c => c[0] === s).sort((a, b) => rankOf(b) - rankOf(a)), r = cs.map(rankOf), L = cs.length;
  const has = x => cs.some(c => c[1] === x), trump = contract.strain === 'N' ? null : contract.strain;
  const f = {};
  f.len4 = L >= 4 ? 1 : 0; f.len5 = Math.max(0, L - 4);
  f.single = L === 1 && s !== trump ? 1 : 0;
  f.dbl = L === 2 && r[0] < 9 ? 1 : 0; // two small
  f.xxx = L >= 3 && r[0] < 8 ? 1 : 0; // no honour (ten or better)
  f.seq3 = L >= 3 && r[0] >= 9 && r[0] - r[1] === 1 && r[1] - r[2] === 1 ? 1 : 0;
  f.seq2 = !f.seq3 && L >= 2 && r[0] >= 9 && r[0] - r[1] === 1 && r[0] < 12 ? 1 : 0; // KQ, QJ (not AK)
  f.AK = has('A') && has('K') ? 1 : 0;
  f.inter = L >= 3 && r[1] >= 7 && r[1] - r[2] === 1 && r[0] - r[1] >= 2 && r[0] >= 9 ? 1 : 0;
  f.Kunsup = has('K') && !has('A') && !has('Q') && L >= 2 ? 1 : 0;
  f.Aunsup = has('A') && !has('K') ? 1 : 0;
  f.Qunsup = has('Q') && !has('K') && !has('J') && L >= 2 ? 1 : 0;
  f.honDbl = L === 2 && r[0] >= 9 && !(r[0] - r[1] === 1) && r[0] !== 12 ? 1 : 0; // Kx, Qx, Jx
  f.singHon = L === 1 && r[0] >= 9 ? 1 : 0;
  f.pSuit = ctx.pLen[s] >= 4 ? 1 : 0;
  f.pSuitA = f.pSuit && has('A') ? 1 : 0;
  f.oSuit = ctx.oLen[s] >= 4 ? 1 : 0;
  f.oSuit5 = ctx.oLen[s] >= 5 ? 1 : 0;
  f.unbid = !ctx.bidSuits.has(s) ? 1 : 0;
  f.major = s === 'S' || s === 'H' ? 1 : 0;
  f.trump = s === trump ? 1 : 0;
  f.trumpDummyPref = f.trump && ctx.dummyPref ? 1 : 0;
  f.trumpPenPass = f.trump && ctx.penPass ? 1 : 0;
  f.singleTrumpCtl = f.single && ctx.trumpCtl ? 1 : 0;
  f.hcpOther = (ctx.hcp - leadHcp(cs)) / 10; // outside entries
  const lv = contract.level, slam = lv >= 6, part = !ctx.game && !slam, X = !!contract.doubled;
  const hon = !f.seq3 && !f.seq2 && !f.AK && (has('K') || has('Q') || has('J')) && L >= 2 && !has('A'); // an unsupported K/Q/J
  f.AunsupSlam = f.Aunsup && slam ? 1 : 0;
  f.AunsupPart = f.Aunsup && part ? 1 : 0;
  f.trumpPart = f.trump && part ? 1 : 0;
  f.honSlam = hon && slam ? 1 : 0;
  f.xxxSlam = (f.xxx || f.dbl) && slam ? 1 : 0;
  f.singleHigh = f.single && lv >= 5 ? 1 : 0;
  f.seqX = (f.seq3 || f.seq2) && X ? 1 : 0;
  f.trumpX = f.trump && X ? 1 : 0;
  f.len4Game = f.len4 && r[0] >= 9 && !part ? 1 : 0;
  f.long4Tr = L >= 4 && !f.trump && ctx.myTr >= 4 ? 1 : 0;
  f.single4Tr = f.single && ctx.myTr >= 4 ? 1 : 0;
  f.pSuitX = f.pSuit && X ? 1 : 0;
  f.AKslam = f.AK && slam ? 1 : 0;
  f.honDblGame = f.honDbl && !part ? 1 : 0;
  f.oSuitGame = f.oSuit && !part ? 1 : 0;
  return LEAD_FEATURES.map(n => f[n] || 0);
}
function leadHcp(cs) { return cs.reduce((a, c) => a + Math.max(0, rankOf(c) - 8), 0); }
// vul: the board's vulnerability, passed on to shown() (left out before round 14; no effect yet: shown() reads each call
// from its table's ranges, and vulnerability only enters the hand tests; identical on 48,000 seat readings).
function leadContext(hand, auction, contract, seat, vul, art) {
  const decl = contract.declarer, dummy = partnerOf(decl), partner = partnerOf(seat);
  const pInfo = leadShown(auction, partner, vul), dInfo = leadShown(auction, decl, vul), mInfo = leadShown(auction, dummy, vul);
  const pLen = {}, oLen = {}, bidSuits = new Set();
  for (const s of SUITS) {
    pLen[s] = pInfo && pInfo.len ? pInfo.len[s] || 0 : 0;
    oLen[s] = Math.max(dInfo && dInfo.len ? dInfo.len[s] || 0 : 0, mInfo && mInfo.len ? mInfo.len[s] || 0 : 0);
  }
  const nat = art ? leadNatural(auction, vul) : auction.map(a => /^[1-7][CDHS]$/.test(a.call) ? a.call[1] : '');
  auction.forEach((a, i) => { for (const t of nat[i]) bidSuits.add(t); });
  // natural suit bids by partner that shown() didn't record as length (e.g. overcalls read loosely)
  auction.forEach((a, i) => { if (a.by === partner) for (const t of nat[i]) if (pLen[t] < 4) pLen[t] = Math.max(pLen[t], 3); });
  const trump = contract.strain === 'N' ? null : contract.strain;
  // dummy only gave preference / raised to a part score with a short side suit likely: their side bid two suits and
  // dummy's last bid was trumps at a low level
  const theirSuits = new Set(); auction.forEach((a, i) => { if (sameSide(a.by, decl)) for (const t of nat[i]) theirSuits.add(t); });
  const dBids = auction.filter(a => a.by === dummy && a.call !== 'P');
  const dummyPref = !!trump && theirSuits.size >= 2 && dBids.length > 0 && dBids[dBids.length - 1].call[1] === trump && +dBids[dBids.length - 1].call[0] <= 3;
  // partner passed our takeout double, or doubled a low contract: penalty
  const penPass = !!trump && contract.doubled && contract.level <= 2;
  const myTr = trump ? hand.filter(c => c[0] === trump) : [];
  const trumpCtl = !!trump && myTr.length >= 1 && myTr.length <= 3 && myTr.some(c => c[1] === 'A' || (c[1] === 'K' && myTr.length >= 2));
  const lv = contract.level, game = lv >= 6 ? false : (lv >= 3 && !trump) || (lv >= 4 && (trump === 'H' || trump === 'S')) || lv >= 5;
  return { pLen, oLen, bidSuits, dummyPref, penPass, trumpCtl, hcp: leadHcp(hand), myTr: myTr.length, game };
}

// Weights (tricks per feature, against the average lead from the same hand), fitted by ridge regression on the
// double-dummy result of every lead on 1,500 robot auctions (node tests/leadsim.js fit). LEAD_W.N for notrump, .S for suits.
// Read as Bird and Anthias would: sequences, AK and partner's suit are good leads; unsupported kings and queens and the
// opponents' suits are bad ones; against suits short suits (singletons, doubletons) are good and a trump lead slightly bad;
// against notrump length and the majors help.
const LEAD_W = {
  N: [0.06, 0.01, -0.01, 0.09, -0.01, 0.18, 0.01, 0.13, 0, -0.09, -0.03, -0.14, -0.03, -0.02, 0.16, 0.01, -0.11, 0, 0.07, 0.07, 0, 0, 0, 0, -0.01],
  S: [-0.01, 0.04, 0.1, 0.09, -0.06, 0.12, 0.02, 0.12, 0.01, -0.17, -0.03, -0.08, -0.03, 0.04, 0.13, -0.05, -0.07, -0.03, 0.02, -0.01, -0.05, 0, 0.04, 0.07, 0],
};
// Prior per suit in tricks (higher is a better lead). Returns { suit: value } for the suits the leader holds.
function leadPrior(hand, auction, contract, seat, W, vul, art) {
  W = W || LEAD_W[contract.strain === 'N' ? 'N' : 'S'];
  const ctx = leadContext(hand, auction, contract, seat, vul, art), out = {};
  for (const s of SUITS) {
    if (!hand.some(c => c[0] === s)) continue;
    const f = leadFeatures(hand, s, auction, contract, seat, ctx);
    let v = 0; for (let i = 0; i < f.length; i++) v += f[i] * (W[i] || 0);
    if (W === LEAD_WB.N && ctx.pLen[s] === 3) v += 0.8;
    out[s] = v;
  }
  return out;
}
// The heuristic robot's lead against notrump uses its own weights (round 16): LEAD_W's features refitted to the IMPs of each
// lead against the average lead from the same hand (ridge, lambda 300) on 30,000 robot auctions (seed p16a). Held out on
// 30,000 fresh boards (seed p16b): +0.059 +- 0.022 IMPs a board against notrump (+0.018 +- 0.0065 over all boards), 31% of
// notrump leads changed. Refits for suit contracts measured worse than LEAD_W.S, so those stay. The double-dummy lead's prior
// keeps LEAD_W (in tricks; a refit gained nothing there, round 10).
const LEAD_WB = {
  N: [0.119, 0.45, -0.006, 0.084, 0.029, 0.409, -0.076, 0.735, 0.006, -0.418, -0.466, -0.261, -0.131, 0.15, 1.071, -0.045, -0.275, -0.364, 0.179, 0.217, 0, 0, 0, 0, -0.288],
  // Against suit contracts (round 24): LEAD_FEATURES (incl. the round-24 level/doubling ones) fitted to the choice itself, the
  // expected DD IMPs of a softmax(5 x score) lead against botLead's (Adam, ridge 0.03 toward LEAD_W.S), on 80,000 robot
  // auctions (seeds r24la, r24lb; tests/r24-leadfit.js soft). Fit on r24la alone and held out on r24lb (27,800 suit boards):
  // +0.018 +- 0.007 IMPs a suit board; on fresh r24lc: see HANDOFF-r24-leads24.md. Mostly: fewer unsupported A/K/Q and
  // trump leads, more AK, sequences, singletons, doubletons and partner's suit. Notrump refits measured flat (+0.010 +- 0.011),
  // so N keeps the round-16 weights. BOT_OFF 'lw24' (test knob): the round-16 weights (LEAD_W.S against suits).
  S: [-0.066, 0.047, 0.466, 0.192, -0.148, 0.277, 0.056, 0.576, -0.103, -0.581, -0.282, -0.299, -0.001, 0.166, 0.395, -0.033, -0.254, -0.206, -0.038, -0.025, -0.278, -0.02, 0.058, 0.123, -0.114,
    0.032, -0.169, -0.092, -0.06, -0.003, 0.033, 0.031, -0.037, 0.018, -0.007, 0.086, 0.059, 0.015, -0.023, -0.133],
};
const LEAD_WB_NO_RUFF = LEAD_WB.S.map((w, i) => ['single', 'singleHigh'].includes(LEAD_FEATURES[i]) ? 0 : w);
// The heuristic robot's opening lead.
function botLead(hand, auction, contract, seat, vul) {
  const OFF = globalThis.BOT_OFF || [];
  let W = contract.strain === 'N' ? LEAD_WB.N : OFF.includes('lw24') ? null : LEAD_WB.S;
  // The singleton bonuses reward the chance to ruff a return of the suit.
  if (W === LEAD_WB.S && !OFF.includes('lruffvoid') && !hand.some(c => c[0] === contract.strain)) W = LEAD_WB_NO_RUFF;
  const p = leadPrior(hand, auction, contract, seat, W, vul, true);
  let best = null;
  for (const s in p) if (best === null || p[s] > p[best]) best = s;
  return leadCardOf(hand.filter(c => c[0] === best), contract.strain);
}

// (round 64) = botLead for many hands of one leader (js/bots.js's replay check, bpHx): leadContext's auction part (all but
// myTr, trumpCtl and hcp, which read the hand) made once by botLeadCtx, then botLeadWith(hand, that): the same card (speed)
const LEAD_HCPI = LEAD_FEATURES.indexOf('hcpOther');
function botLeadCtx(auction, contract, seat, vul) { return leadContext([], auction, contract, seat, vul, true); }
function botLeadWith(hand, A, auction, contract, seat) {
  const OFF = globalThis.BOT_OFF || [];
  let W = contract.strain === 'N' ? LEAD_WB.N : OFF.includes('lw24') ? null : LEAD_WB.S;
  if (W === LEAD_WB.S && !OFF.includes('lruffvoid') && !hand.some(c => c[0] === contract.strain)) W = LEAD_WB_NO_RUFF;
  W = W || LEAD_W[contract.strain === 'N' ? 'N' : 'S'];
  const trump = contract.strain === 'N' ? null : contract.strain, myTr = trump ? hand.filter(c => c[0] === trump) : [];
  const trumpCtl = !!trump && myTr.length >= 1 && myTr.length <= 3 && myTr.some(c => c[1] === 'A' || (c[1] === 'K' && myTr.length >= 2));
  const ctx = { pLen: A.pLen, oLen: A.oLen, bidSuits: A.bidSuits, dummyPref: A.dummyPref, penPass: A.penPass, trumpCtl, hcp: leadHcp(hand), myTr: myTr.length, game: A.game };
  // (round 65 g1) a suit's features read the hand only through the suit's cards, trumpCtl, myTr >= 4 and hcpOther (the
  // hand's points less the suit's): the rest is kept on A by suit, holding and those two flags, and hcpOther made per
  // hand (the same sum in the same order: the same card)
  const fc = A._fc || (A._fc = new Map()), fl = (trumpCtl ? 4 : 0) | (myTr.length >= 4 ? 2 : 0);
  let best = null, bv = 0;
  for (let si = 0; si < 4; si++) {
    const s = SUITS[si];
    let hm = 0; for (let i = 0; i < hand.length; i++) if (hand[i][0] === s) hm |= 1 << rankOf(hand[i]);
    if (!hm) continue;
    const key = (si << 16) | (hm << 3) | fl;
    let f = fc.get(key);
    if (!f) { f = leadFeatures(hand, s, auction, contract, seat, ctx); f.hs = leadHcp(hand.filter(c => c[0] === s)); fc.set(key, f); }
    let v = 0; for (let i = 0; i < f.length; i++) v += (i === LEAD_HCPI ? (ctx.hcp - f.hs) / 10 : f[i]) * (W[i] || 0);
    if (W === LEAD_WB.N && ctx.pLen[s] === 3) v += 0.8;
    if (best === null || v > bv) { best = s; bv = v; }
  }
  return leadCardOf(hand.filter(c => c[0] === best), contract.strain);
}

// (round 65 g1) = botLeadWith(the hand's cards) for a hand given as suit masks M (S, H, D, C; bit r = rank r), without
// making the hand unless a suit's features are new (speed: bpHx's opening lead replays)
const LEAD_HV13 = [0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 2, 3, 4];
function botLeadWithM(M, A, auction, contract, seat) {
  const OFF = globalThis.BOT_OFF || [];
  const tsi = contract.strain === 'N' ? -1 : SUITS.indexOf(contract.strain), tm = tsi >= 0 ? M[tsi] : 0;
  let W = contract.strain === 'N' ? LEAD_WB.N : OFF.includes('lw24') ? null : LEAD_WB.S;
  if (W === LEAD_WB.S && !OFF.includes('lruffvoid') && !tm) W = LEAD_WB_NO_RUFF;
  W = W || LEAD_W[contract.strain === 'N' ? 'N' : 'S'];
  let nTr = 0; for (let m = tm; m; m &= m - 1) nTr++;
  const trumpCtl = tsi >= 0 && nTr >= 1 && nTr <= 3 && (!!(tm & 4096) || (!!(tm & 2048) && nTr >= 2));
  let hcp = 0; for (let su = 0; su < 4; su++) for (let r = 9; r < 13; r++) if (M[su] & (1 << r)) hcp += LEAD_HV13[r];
  const fc = A._fc || (A._fc = new Map()), fl = (trumpCtl ? 4 : 0) | (nTr >= 4 ? 2 : 0);
  const cardsOf = su => { const a = []; for (let r = 12; r >= 0; r--) if (M[su] & (1 << r)) a.push(SUITS[su] + RANKS[r]); return a; };
  let best = -1, bv = 0;
  for (let si = 0; si < 4; si++) {
    const hm = M[si];
    if (!hm) continue;
    const key = (si << 16) | (hm << 3) | fl;
    let f = fc.get(key);
    if (!f) { const hand = [0, 1, 2, 3].flatMap(cardsOf), ctx = { pLen: A.pLen, oLen: A.oLen, bidSuits: A.bidSuits, dummyPref: A.dummyPref, penPass: A.penPass, trumpCtl, hcp, myTr: nTr, game: A.game };
      f = leadFeatures(hand, SUITS[si], auction, contract, seat, ctx); f.hs = leadHcp(cardsOf(si)); fc.set(key, f); }
    let v = 0; for (let i = 0; i < f.length; i++) v += (i === LEAD_HCPI ? (hcp - f.hs) / 10 : f[i]) * (W[i] || 0);
    if (W === LEAD_WB.N && A.pLen[SUITS[si]] === 3) v += 0.8;
    if (best < 0 || v > bv) { best = si; bv = v; }
  }
  return leadCardOf(cardsOf(best), contract.strain);
}

// ---- The double-dummy lead ----
// results: one {card: defenders' tricks} per sampled layout; cands: candidate cards. Returns {card: average value} for
// the defenders: tricks, or IMPs / points against the average candidate on the same layout.
function leadValues(view, cands, results, metric = LEAD_METRIC) {
  const c = view.contract, val = {};
  for (const x of cands) val[x] = 0;
  let n = 0;
  for (const r of results) {
    if (!r || !cands.every(x => x in r)) continue; // a failed solve
    const sc = cands.map(x => -scoreContract(c, 13 - r[x], view.vul));
    const mean = sc.reduce((a, b) => a + b, 0) / sc.length;
    cands.forEach((x, i) => { val[x] += metric === 'score' ? (sc[i] - mean) / 100 : metric === 'tricks' ? r[x] : toImps(Math.round(sc[i] - mean)); });
    n++;
  }
  if (n) for (const x of cands) val[x] /= n;
  return { val, n };
}
// Adds what the lead needs to a robot's view (js/ddplay.js ddView calls it before the opening lead): the
// auction limits for the sampler, and the prior. Done where the view is made, where js/bidding.js is loaded.
function leadView(view, t, opts = {}) {
  const auction = t.auction || [];
  for (const s of SEATS) if (!view.known[s]) view.limits[s] = leadLimits(auction, s, t.vul, opts.limx);
  view.prior = leadPrior(view.known[view.seat], auction, t.contract, view.seat, null, opts.leadNoVul ? undefined : t.vul); // leadNoVul: test knob, the pre-round-14 reading
  return view;
}
// view: ddView (with leadView). solve(job) -> Promise<{card: tricks}>. Returns { card, stats, samples, ms } or null.
// opts: k (layouts), minK, ms (time budget), rand, w (weight of the prior).
async function leadChoose(view, solve, opts = {}) {
  const cands = leadCards(view.known[view.seat], view.contract.strain);
  if (cands.length < 2) return null;
  const t0 = leadNow(), results = await leadSample(view, solve, opts);
  if (results.length < Math.min(opts.k || 24, opts.minK || 6)) return null;
  return { ...leadPick(view, cands, results, opts), samples: results.length, ms: leadNow() - t0 };
}
// The solver's results ({card: defenders' tricks}) on up to opts.k layouts, as many as fit in opts.ms: it stops
// before a solve that would probably end past the budget (elapsed + the average solve so far), once it has opts.minK.
// opts.onResult(r) is called after each solve (the page's workers stream their results, js/dds-worker.js).
// The page runs this in several workers at once and pools the results (js/analysis.js robotDDLead).
async function leadSample(view, solve, opts = {}) {
  const t0 = leadNow(), k = opts.k || 24, minK = Math.min(k, opts.minK || 6), budget = opts.ms || Infinity;
  const results = [];
  const D = leadDD();
  let solving = 0;
  for (const h of D.ddSample(view, k, opts.rand || Math.random, 0, null, opts)) {
    const t = leadNow();
    if (results.length >= minK && t - t0 + (results.length ? solving / results.length : 0) > budget) break;
    const r = await solve(D.ddJob(view, h));
    solving += leadNow() - t;
    results.push(r);
    if (opts.onResult) opts.onResult(r);
  }
  return results;
}
// js/ddplay.js: page globals, or required in Node
// In Node tests ddplay.js may not be loaded yet; the page and the server bundle always have it. (The require is
// indirect so the server bundler doesn't try to resolve it: src/game.js already contains ddplay.js.)
function leadDD() { if (typeof ddSample === 'function') return { ddSample, ddJob, ddAuctionLimits }; const req = require; return req('./ddplay.js'); }
function leadNow() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
function leadPick(view, cands, results, opts = {}) {
  const { val } = leadValues(view, cands, results, opts.metric);
  const prior = view.prior || {}, w = opts.w != null ? opts.w : LEAD_PRIOR_W;
  const stats = cands.map(x => ({ card: x, dd: val[x], prior: prior[x[0]] || 0, v: val[x] + w * (prior[x[0]] || 0) }));
  stats.sort((a, b) => b.v - a.v);
  return { card: stats[0].card, stats };
}
// How the solver's results are averaged ('tricks': defenders' tricks; 'imp': IMPs against the average lead; 'score'),
// and the weight of the prior. Chosen by cross-validation in tests/leadsim.js (tricks with weight 2 was best, about
// level with IMPs; with no prior the solver's choice was noticeably noisier on ~24 layouts).
// Against doubled contracts too: averaging the doubled score (or IMPs), with any prior weight from 1 to 6, measured no
// better on 1,330 boards (DBL=1 node tests/leadsim.js tunex): ~48 layouts estimate tricks more steadily than the score.
const LEAD_METRIC = 'tricks', LEAD_PRIOR_W = 2;

if (typeof module !== 'undefined') module.exports = { leadNatural, leadCardOf, leadCards, leadLimits, leadFeatures, leadContext, leadPrior, botLead, botLeadCtx, botLeadWith, botLeadWithM, leadValues, leadView, leadChoose, leadSample, leadPick, LEAD_FEATURES, LEAD_W, LEAD_WB };
