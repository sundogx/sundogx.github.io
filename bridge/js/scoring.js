/* feature: scoring */
// ===== Scoring practice: contract scores, IMPs, matchpoints, and hand evaluation (points and losing tricks) =====
// Teaching apps and club courses drill scoring (ACBL's Learn to Play Bridge, the scoring lessons of Funbridge and
// BBO's beginner pages, scoring calculators on Bridgetastic/BridgeDummy), and the losing trick count is the hand
// evaluation method the bidding aids don't teach. None of the app's practice screens asks you to work out a score.
// Five kinds of question, or a mix:
//  - Contract scores: a contract, the vulnerability and the tricks taken; what does declarer's side score?
//  - Doubled contracts: the same with doubled and redoubled contracts (insult, doubled overtricks and undertricks).
//  - IMPs: a board at both tables of a team match; how many IMPs does your team win or lose?
//  - Matchpoints: a traveller of N-S scores; how many matchpoints does your N-S pair get (1 a pair beaten, ½ a tie)?
//  - Hand evaluation: a hand's high-card points and losing tricks, and with partner's hand the tricks LTC expects.
// Each answer is explained step by step; a scoring table and the IMP scale are on the screen. A second tab is a
// score pad for rubber or Chicago at a real table (sheet drawn by js/rubber.js). Score and streak in
// localStorage (bridge-sq). Own screen, built on first use; reads engine.js scoring (scoreContract, toImps) at run time.
// Loaded before app.js; uses app.js / explorer.js helpers (contractHTML, rowsHTML, bxOpenScreen) at run time.
const SQ = { on: false, kind: 'mixed', tab: 'practice', p: null, qi: 0, phase: 'idle', fromTable: false }; // phase 'ask' | 'done'
const SQ_KINDS = [['mixed', 'Mixed'], ['score', 'Contract scores'], ['dbl', 'Doubled contracts'], ['imps', 'IMPs'], ['mp', 'Matchpoints'], ['hand', 'Points and losers']];
const SQ_STRAINS = ['C', 'D', 'H', 'S', 'N'];
const SQ_WORD = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades', N: 'notrump' };
const SQ_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const sqPick = (rand, w) => { // w: [[value, weight], ...]
  let t = 0; for (const x of w) t += x[1];
  let r = rand() * t; for (const x of w) { r -= x[1]; if (r < 0) return x[0]; }
  return w[w.length - 1][0];
};
const sqInt = (rand, a, b) => a + Math.floor(rand() * (b - a + 1));
const sqSuit = s => s === 'N' ? 'NT' : `<span class="${s === 'H' || s === 'D' ? 'rs ' : ''}s-${s}">${SYM[s]}</span>`;
const sqSigned = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);
const sqHalf = v => { const w = Math.floor(v); return v === w ? String(v) : (w ? w : '') + '½'; };
const sqC = (level, strain, declarer, doubled = 0) => ({ level, strain, declarer, doubled });
// "4♥X by North" without the page (tests): js/render.js's contractHTML when there
const sqContract = c => (typeof contractHTML === 'function' ? contractHTML(c) : `${c.level}${sqSuit(c.strain)}${c.doubled === 2 ? 'XX' : c.doubled ? 'X' : ''} by ${SEAT_NAME[c.declarer]}`);
const sqResult = (c, tricks) => { const d = tricks - c.level - 6; return d === 0 ? 'made exactly' : d > 0 ? `made with ${d} overtrick${d > 1 ? 's' : ''}` : `down ${-d}`; };
const sqVulWord = v => v === 'None' ? 'Nobody vulnerable' : v === 'Both' ? 'Both vulnerable' : v === 'NS' ? 'N-S vulnerable' : 'E-W vulnerable';
const sqDeclVul = (c, vul) => vul === 'Both' || (vul === 'NS' && (c.declarer === 'N' || c.declarer === 'S')) || (vul === 'EW' && (c.declarer === 'E' || c.declarer === 'W'));

// ---- The score, step by step (pure; tests/scoringtest.js checks the total against engine.js scoreContract) ----
// [{ text, pts }] for declarer's side (undertricks negative), and the total.
function sqParts(c, tricks, vul) {
  const v = sqDeclVul(c, vul), need = c.level + 6, dbl = c.doubled || 0, vw = v ? 'vulnerable' : 'not vulnerable';
  const mult = dbl === 2 ? 4 : dbl === 1 ? 2 : 1, xw = dbl === 2 ? 'redoubled' : 'doubled', parts = [];
  if (tricks >= need) {
    const per = c.strain === 'C' || c.strain === 'D' ? 20 : 30;
    const base = c.level * per + (c.strain === 'N' ? 10 : 0), ts = base * mult;
    const bid = c.strain === 'N' ? (c.level > 1 ? `40 + ${c.level - 1} × 30` : '40') : `${c.level} × ${per}`;
    parts.push({ text: `Tricks bid: ${bid}${mult > 1 ? ` = ${base}, × ${mult} ${xw}` : ''}`, pts: ts });
    parts.push(ts >= 100 ? { text: `Game bonus (${vw})`, pts: v ? 500 : 300 } : { text: 'Part-score bonus', pts: 50 });
    if (c.level === 6) parts.push({ text: `Small slam bonus (${vw})`, pts: v ? 750 : 500 });
    if (c.level === 7) parts.push({ text: `Grand slam bonus (${vw})`, pts: v ? 1500 : 1000 });
    if (dbl) parts.push({ text: `For the insult (${xw})`, pts: dbl === 2 ? 100 : 50 });
    const over = tricks - need;
    if (over) {
      const each = dbl ? (v ? 200 : 100) * dbl : per;
      parts.push({ text: `${over} overtrick${over > 1 ? 's' : ''} × ${each}${dbl ? ` (${xw}, ${vw})` : ''}`, pts: over * each });
    }
  } else {
    const down = need - tricks, each = [];
    for (let i = 1; i <= down; i++) each.push(!dbl ? (v ? 100 : 50) : (v ? (i === 1 ? 200 : 300) : (i === 1 ? 100 : i <= 3 ? 200 : 300)) * dbl);
    const sum = each.reduce((a, b) => a + b, 0);
    parts.push({ text: `Down ${down}${dbl ? ` ${xw}` : ''}, ${vw}: ${each.join(' + ')}`, pts: -sum });
  }
  return { parts, total: parts.reduce((a, p) => a + p.pts, 0) };
}
const sqPartsHTML = (P, who = "Declarer's side") => `<table class="bp-cmp sq-parts">${P.parts.map(p => `<tr><td>${p.text}</td><td class="sq-num">${p.pts < 0 ? '−' + -p.pts : p.pts}</td></tr>`).join('')}<tr class="sq-tot"><td>${who}</td><td class="sq-num">${sqSigned(P.total)}</td></tr></table>`;

// ---- Contract scores ----
function sqContractQ(rand, doubled) {
  const level = doubled ? sqPick(rand, [[1, 6], [2, 16], [3, 18], [4, 22], [5, 18], [6, 8], [7, 3]]) : sqPick(rand, [[1, 12], [2, 16], [3, 18], [4, 24], [5, 10], [6, 8], [7, 3]]);
  const strain = SQ_STRAINS[sqInt(rand, 0, 4)], declarer = SEATS[sqInt(rand, 0, 3)], vul = ['None', 'NS', 'EW', 'Both'][sqInt(rand, 0, 3)];
  const dbl = doubled ? (rand() < 0.75 ? 1 : 2) : (rand() < 0.1 ? 1 : 0);
  const offs = doubled ? [[-4, 3], [-3, 8], [-2, 18], [-1, 25], [0, 22], [1, 16], [2, 6]] : [[-3, 2], [-2, 5], [-1, 12], [0, 30], [1, 22], [2, 10], [3, 4]];
  let tricks;
  do tricks = level + 6 + sqPick(rand, offs); while (tricks < 0 || tricks > 13);
  const c = sqC(level, strain, declarer, dbl), P = sqParts(c, tricks, vul);
  const side = declarer === 'N' || declarer === 'S' ? 'N-S' : 'E-W';
  return {
    kind: doubled ? 'dbl' : 'score', ans: P.total,
    text: `${sqContract(c)}, ${sqVulWord(vul)}. Declarer takes ${tricks} trick${tricks === 1 ? '' : 's'}. <b>What do ${side} score?</b> (minus when the contract fails)`,
    why: `${sqContract(c)} ${sqResult(c, tricks)}, declarer ${sqDeclVul(c, vul) ? 'vulnerable' : 'not vulnerable'}:` + sqPartsHTML(P, side),
    data: { c, tricks, vul },
  };
}

// ---- A board's results at several tables (IMPs and matchpoints) ----
// One deal: N-S's best strain and their tricks there; each table bids its own contract (N-S at about their level,
// sometimes higher or lower, or E-W compete/sacrifice) and takes a trick more or less now and then.
function sqBoard(rand) {
  const vul = ['None', 'NS', 'EW', 'Both'][sqInt(rand, 0, 3)];
  const sNS = SQ_STRAINS[sqInt(rand, 0, 4)], sEW = ['C', 'D', 'H', 'S'].filter(s => s !== sNS)[sqInt(rand, 0, 2)];
  const tNS = sqPick(rand, [[7, 2], [8, 4], [9, 6], [10, 7], [11, 4], [12, 2]]), dNS = rand() < 0.5 ? 'S' : 'N';
  const hi = sqPick(rand, [[0, 4], [1, 3], [-1, 1]]); // how high the field tends to bid compared with the tricks there
  return { vul, sNS, sEW, tNS, dNS, hi };
}
function sqTable(rand, b) {
  const t = Math.max(0, Math.min(13, b.tNS + sqPick(rand, [[0, 6], [1, 1], [-1, 2]])));
  const lNS = Math.max(1, Math.min(7, b.tNS - 6 + b.hi + sqPick(rand, [[0, 5], [-1, 2], [-2, 1], [1, 1]])));
  // E-W compete or sacrifice over N-S's contract (outbidding it) now and then, but never more than 3 down
  const lEW = Math.min(7, lNS + (SQ_STRAINS.indexOf(b.sEW) > SQ_STRAINS.indexOf(b.sNS) ? 0 : 1)), tEW = 13 - t;
  if (b.tNS <= 10 && lEW + 6 - tEW <= 3 && rand() < 0.2) {
    const c = sqC(lEW, b.sEW, rand() < 0.5 ? 'E' : 'W', tEW < lEW + 6 && rand() < 0.7 ? 1 : 0);
    return { c, tricks: tEW, ns: -scoreContract(c, tEW, b.vul) };
  }
  const c = sqC(lNS, b.sNS, b.dNS, t < lNS + 6 && rand() < 0.3 ? 1 : 0);
  return { c, tricks: t, ns: scoreContract(c, t, b.vul) };
}
const sqTabHTML = (r, i) => `<tr><td>${i}</td><td>${sqContract(r.c)}</td><td>${r.tricks}</td><td class="sq-num">${sqSigned(r.ns)}</td></tr>`;
// The IMP scale as bands [lo, hi, imps] (hi null for the last), read off engine.js toImps (scores go in tens).
function sqImpBands() {
  const b = [];
  for (let d = 0; d <= 5000; d += 10) { const i = toImps(d); if (!b.length || b[b.length - 1][2] !== i) b.push([d, d, i]); else b[b.length - 1][1] = d; }
  b[b.length - 1][1] = null;
  return b;
}
// IMP scale row for a difference: "430 to 490 is 10 IMPs"
function sqImpRange(diff) {
  const i = toImps(Math.abs(diff)), [lo, hi] = sqImpBands().find(x => x[2] === i);
  return `${lo}${hi == null ? ' or more' : ` to ${hi}`} is ${i} IMP${i === 1 ? '' : 's'}`;
}
function sqImpsQ(rand) {
  const b = sqBoard(rand);
  let A, Bt, n = 0;
  do { A = sqTable(rand, b); Bt = sqTable(rand, b); } while (A.ns === Bt.ns && rand() < 0.85 && ++n < 20); // a few pushes
  const diff = A.ns - Bt.ns, ans = toImps(diff);
  return {
    kind: 'imps', ans,
    text: `A team match, ${sqVulWord(b.vul)}. Your team's pair sits N-S at table 1; your teammates sit E-W at table 2.
      <table class="bp-cmp sq-trav"><tr><th>Table</th><th>Contract</th><th>Tricks</th><th class="sq-num">N-S</th></tr>${sqTabHTML(A, 1)}${sqTabHTML(Bt, 2)}</table>
      <b>How many IMPs does your team win on the board?</b> (minus if you lose)`,
    why: `Your team gets ${sqSigned(A.ns)} at table 1 (your N-S) and ${sqSigned(-Bt.ns)} at table 2 (your E-W teammates: N-S there scored ${sqSigned(Bt.ns)}).
      Together ${sqSigned(A.ns)} ${-Bt.ns < 0 ? '−' : '+'} ${Math.abs(Bt.ns)} = <b>${sqSigned(diff)}</b>. On the IMP scale ${sqImpRange(diff)}, ${ans === 0 ? 'so no IMPs change hands (a push)' : `so ${ans < 0 ? 'you lose' : 'you win'} <b>${Math.abs(ans)}</b>`}.`,
    data: { A, B: Bt, vul: b.vul },
  };
}

// ---- Matchpoints (ACBL style: 1 for each pair beaten, ½ for each tie; top = tables − 1) ----
function sqMP(scores, i) {
  let beat = 0, tie = 0;
  scores.forEach((s, k) => { if (k !== i) { if (scores[i] > s) beat++; else if (scores[i] === s) tie++; } });
  return { beat, tie, mp: beat + tie / 2, top: scores.length - 1 };
}
function sqMpQ(rand) {
  const b = sqBoard(rand), n = sqInt(rand, 5, 9), rows = [];
  for (let k = 0; k < n; k++) rows.push(sqTable(rand, b));
  const me = sqInt(rand, 0, n - 1), scores = rows.map(r => r.ns), M = sqMP(scores, me);
  const pct = Math.round(100 * M.mp / M.top);
  return {
    kind: 'mp', ans: M.mp,
    text: `A pairs game, ${sqVulWord(b.vul)}. The board was played at ${n} tables; you are N-S at table ${me + 1}.
      <table class="bp-cmp sq-trav"><tr><th>Table</th><th>Contract</th><th>Tricks</th><th class="sq-num">N-S</th></tr>${rows.map((r, k) => sqTabHTML(r, k + 1).replace('<tr>', k === me ? '<tr class="sq-me">' : '<tr>')).join('')}</table>
      <b>How many matchpoints does your N-S pair get?</b> 1 for each N-S score you beat, ½ for each one you tie (type 3.5 or 3½).`,
    why: `Your ${sqSigned(scores[me])} beats ${M.beat} score${M.beat === 1 ? '' : 's'} (${M.beat} × 1) and ties ${M.tie} (${M.tie} × ½): <b>${sqHalf(M.mp)}</b> of a top of ${M.top}, ${pct}%.`,
    data: { scores, me },
  };
}

// ---- Hand evaluation: high-card points and the losing trick count ----
// LTC: in each suit only the top three cards count. Void 0; singleton 0 if the ace, else 1; doubleton AK 0, Ax or Kx
// (also AQ, KQ) 1, else 2; three or more cards: one loser for each of A, K and Q missing.
function sqSuitLosers(ranks) { // ranks of one suit, highest first ('AKT3' etc.)
  const n = ranks.length, top = ranks.slice(0, 3);
  if (n === 0) return 0;
  if (n === 1) return top[0] === 'A' ? 0 : 1;
  if (n === 2) return 2 - (top.includes('A') ? 1 : 0) - (top.includes('K') ? 1 : 0); // AK 0; Ax, Kx, AQ, KQ 1; Qx, xx 2
  return 3 - ['A', 'K', 'Q'].filter(r => top.includes(r)).length;
}
const SQ_ORDER = 'AKQJT98765432';
function sqSuitRanks(cards, s) { return cards.filter(c => c[0] === s).map(c => c[1]).sort((a, b) => SQ_ORDER.indexOf(a) - SQ_ORDER.indexOf(b)).join(''); }
function sqLosers(cards) { return ['S', 'H', 'D', 'C'].reduce((n, s) => n + sqSuitLosers(sqSuitRanks(cards, s)), 0); }
const sqPts = cards => cards.reduce((n, c) => n + (SQ_HCP[c[1]] || 0), 0);
const sqRk = r => r === 'T' ? '10' : r;
function sqLoserWhy(cards) {
  return ['S', 'H', 'D', 'C'].map(s => {
    const r = sqSuitRanks(cards, s), l = sqSuitLosers(r);
    return `${sqSuit(s)} ${r ? [...r].map(sqRk).join('') : '–'}: ${l}`;
  }).join(', ');
}
function sqHandQ(rand) {
  let hands, fit = null;
  const two = rand() < 0.5;
  for (let k = 0; k < 200; k++) {
    hands = deal(rand);
    if (!two) break;
    const S = hands.S, N = hands.N, len = s => S.filter(c => c[0] === s).length + N.filter(c => c[0] === s).length;
    const best = ['S', 'H', 'D', 'C'].map(s => [s, len(s)]).sort((a, b) => b[1] - a[1] || 'SHDC'.indexOf(a[0]) - 'SHDC'.indexOf(b[0]))[0];
    const ex = 24 - sqLosers(S) - sqLosers(N);
    if (best[1] >= 8 && ex >= 6 && ex <= 13 && sqPts(S) + sqPts(N) >= 18) { fit = best[0]; break; }
  }
  const S = hands.S, LS = sqLosers(S), qs = [
    { kind: 'hand', ans: sqPts(S), max: 37, text: '<b>How many high-card points do you hold?</b> (A 4, K 3, Q 2, J 1)', why: `${['A', 'K', 'Q', 'J'].map(r => [r, S.filter(c => c[1] === r).length]).filter(x => x[1]).map(([r, n]) => `${n} × ${r} = ${n * SQ_HCP[r]}`).join(', ') || 'no honours'}: <b>${sqPts(S)}</b>.` },
    { kind: 'hand', ans: LS, max: 12, text: `<b>How many losers does your hand have by the losing trick count?</b> Count only each suit's top three cards: each missing ace, king or queen is a loser, but a singleton has at most 1 and a doubleton at most 2.`, why: `${sqLoserWhy(S)}: <b>${LS}</b>.` },
  ];
  if (fit) {
    const LN = sqLosers(hands.N), ex = 24 - LS - LN;
    qs.push({ kind: 'hand', ans: ex, max: 13, text: `Partner (North) has the hand above yours; you have ${sqSuit(fit)} as trumps. <b>How many tricks does the losing trick count expect N-S to take?</b> (24 − your losers − partner's losers)`,
      why: `North's losers: ${sqLoserWhy(hands.N)} = ${LN}. 24 − ${LS} − ${LN} = <b>${ex}</b> tricks${ex >= 12 ? ' (slam values)' : ex >= 11 ? ' (game)' : ex >= 10 && (fit === 'S' || fit === 'H') ? ' (game in a major)' : ''}.` });
  }
  return { kind: 'hand', hands: fit ? { S, N: hands.N } : { S }, fit, qs };
}

// A problem: { kind, qs: [{ kind, text, ans, why }], hands? }
function sqMake(kind, rand = Math.random) {
  const k = kind === 'mixed' ? sqPick(rand, [['score', 3], ['dbl', 2], ['imps', 2], ['mp', 2], ['hand', 2]]) : kind;
  if (k === 'hand') return sqHandQ(rand);
  const q = k === 'score' ? sqContractQ(rand, false) : k === 'dbl' ? sqContractQ(rand, true) : k === 'imps' ? sqImpsQ(rand) : sqMpQ(rand);
  return { kind: k, qs: [q] };
}
// "−200", "+620", "3½", "3,5", "−3 ½" -> number; NaN when it isn't one
function sqParse(s) {
  let t = String(s).trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
  if (/^[+-]?\d{1,2},\d{3}$/.test(t)) t = t.replace(',', ''); // "1,100": a thousands separator
  else t = t.replace(',', '.'); // "3,5": a decimal comma
  t = t.replace(/^([+-]?)(\d*)½$/, (m, sg, d) => `${sg}${d || '0'}.5`);
  if (!/^[+-]?(\d+(\.\d+)?|\.\d+)$/.test(t)) return NaN;
  const v = +t;
  return v * 2 === Math.round(v * 2) ? v : NaN; // only whole numbers and halves are answers
}

// ---- The screen ----
const sqEl = id => document.getElementById(id);
// Saved stats made safe: anything malformed in localStorage is dropped, not trusted (pure; tests/scoringtest.js)
function sqCleanStats(s) {
  const num = v => (Number.isFinite(+v) && +v >= 0 ? Math.floor(+v) : 0), out = { k: {}, streak: 0, best: 0 };
  if (!s || typeof s !== 'object' || Array.isArray(s)) return out;
  if (s.k && typeof s.k === 'object' && !Array.isArray(s.k)) for (const [k] of SQ_KINDS) {
    const e = s.k[k];
    if (e && typeof e === 'object' && Number.isFinite(e.n) && Number.isFinite(e.good)) { const n = num(e.n); out.k[k] = { n, good: Math.min(n, num(e.good)) }; }
  }
  out.streak = num(s.streak); out.best = Math.max(out.streak, num(s.best));
  return out;
}
function sqStats() { return sqCleanStats(typeof Local !== 'undefined' && Local.get('bridge-sq')); }
try { const k = localStorage.getItem('bridge-sq-kind'); if (SQ_KINDS.some(x => x[0] === k)) SQ.kind = k; SQ.tab = localStorage.getItem('bridge-sq-tab') === 'pad' ? 'pad' : 'practice'; } catch (e) { }

function sqRefHTML() {
  const imp = sqImpBands().map(([lo, hi, i]) => `<tr><td>${hi == null ? lo + '+' : lo + '–' + hi}</td><td>${i}</td></tr>`).join('');
  return `<details class="lt-deal sq-ref"><summary>Scoring table</summary><div class="sq-refs">
    <table class="bp-cmp"><tr><th colspan="2">Tricks bid and made (each)</th></tr><tr><td>${sqSuit('C')} ${sqSuit('D')}</td><td>20</td></tr><tr><td>${sqSuit('H')} ${sqSuit('S')}</td><td>30</td></tr><tr><td>NT</td><td>40 first, 30 after</td></tr><tr><td>Doubled / redoubled</td><td>× 2 / × 4</td></tr>
    <tr><th colspan="2">Bonuses (not vul / vul)</th></tr><tr><td>Part-score (under 100)</td><td>50</td></tr><tr><td>Game (100 or more)</td><td>300 / 500</td></tr><tr><td>Small slam</td><td>500 / 750</td></tr><tr><td>Grand slam</td><td>1000 / 1500</td></tr><tr><td>Insult: X / XX made</td><td>50 / 100</td></tr>
    <tr><th colspan="2">Overtricks (each)</th></tr><tr><td>Undoubled</td><td>trick value</td></tr><tr><td>Doubled</td><td>100 / 200</td></tr><tr><td>Redoubled</td><td>200 / 400</td></tr>
    <tr><th colspan="2">Undertricks (each)</th></tr><tr><td>Undoubled</td><td>50 / 100</td></tr><tr><td>Doubled, not vul</td><td>100, 200, 200, then 300</td></tr><tr><td>Doubled, vul</td><td>200, then 300</td></tr><tr><td>Redoubled</td><td>twice doubled</td></tr></table>
    <table class="bp-cmp sq-imp"><tr><th>Difference</th><th>IMPs</th></tr>${imp}</table></div></details>`;
}
function sqBuild() {
  if (sqEl('scoring')) return;
  const s = document.createElement('section');
  s.id = 'scoring'; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt">Scoring</span>
    <span class="sq-tabs" role="group" aria-label="Scoring"><button class="btn small" data-sqtab="practice">Practice</button><button class="btn small" data-sqtab="pad">Score pad</button></span>
    <span class="code sq-pr" id="sqScore"></span>
    <select id="sqKind" class="sq-pr" aria-label="Questions">${SQ_KINDS.map(o => `<option value="${o[0]}"${o[0] === SQ.kind ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>
    <button class="btn small" id="sqLeave">Leave</button></div>
    <div id="sqPractice"><div id="sqBody"></div>${sqRefHTML()}</div><div id="sqPad" class="hidden"></div>`;
  sqEl('tableView').after(s);
  s.addEventListener('click', sqClick);
  s.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'padForm') padAdd(); else sqSubmit(); });
  s.addEventListener('change', e => {
    const id = e.target.id;
    if (id === 'sqKind') {
      SQ.kind = e.target.value; try { localStorage.setItem('bridge-sq-kind', SQ.kind); } catch (er) { }
      if (SQ.phase !== 'ask' || SQ.qi === 0) sqNext(); // nothing answered yet: a question of the new kind
    } else if (id === 'padMode' || id === 'padHon') {
      const P = padState();
      if (id === 'padMode' && P.log.length && !confirm('Start a new score sheet for ' + (e.target.value === 'chicago' ? 'Chicago' : 'rubber bridge') + '? The deals entered so far are cleared.')) { e.target.value = P.mode; return; }
      if (id === 'padMode') { P.mode = e.target.value; P.log = []; } else P.honours = e.target.checked;
      padSave(P); padRender();
    } else if (id === 'padRes') PADD.res = +e.target.value;
    else if (id === 'padHonSel') PADD.hon = e.target.value;
  });
}
function startScoring() {
  sqBuild();
  SQ.fromTable = bxOpenScreen('scoring');
  SQ.on = true;
  sqTab(SQ.tab, true);
}
function sqTab(tab, opening) {
  SQ.tab = tab === 'pad' ? 'pad' : 'practice';
  try { localStorage.setItem('bridge-sq-tab', SQ.tab); } catch (e) { }
  const pad = SQ.tab === 'pad', r = sqEl('scoring');
  r.classList.toggle('sq-onpad', pad);
  sqEl('sqPractice').classList.toggle('hidden', pad); sqEl('sqPad').classList.toggle('hidden', !pad);
  r.querySelectorAll('[data-sqtab]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.sqtab === SQ.tab)));
  if (pad) { padRender(); const f = r.querySelector('#padForm [data-padlevel]'); if (opening && f) f.focus({ preventScroll: true }); }
  else if (opening || !SQ.p) sqNext();
  else { sqRender(); sqFocus(); }
}
function sqHide() { // another screen takes over
  const el = typeof document !== 'undefined' && sqEl('scoring');
  SQ.on = false;
  if (el && !el.classList.contains('hidden')) el.classList.add('hidden');
}
function sqLeave() { SQ.on = false; bxCloseScreen('scoring', SQ.fromTable, 'scoringBtn'); }
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); sqHide(); }; // eslint-disable-line no-func-assign
}
function sqNext() {
  SQ.p = sqMake(SQ.kind); SQ.qi = 0; SQ.phase = 'ask';
  SQ.p.qs.forEach(q => { q.got = null; });
  sqRender(); sqFocus();
}
function sqRenderScore() {
  const st = sqStats(), el = sqEl('sqScore'); if (!el) return;
  let n = 0, g = 0; for (const k in st.k) { n += st.k[k].n; g += st.k[k].good; }
  el.textContent = n ? `Right ${g} of ${n} (${Math.round(100 * g / n)}%) · streak ${st.streak}${st.best > st.streak ? ` (best ${st.best})` : ''}` : '';
}
function sqRender() {
  const body = sqEl('sqBody'); if (!body) return;
  sqRenderScore();
  const p = SQ.p, done = SQ.phase === 'done';
  let h = '';
  if (p.hands) {
    const hand = (s, lab) => `<div class="ct-hand"><div class="lbl">${lab}</div>${rowsHTML(p.hands[s])}</div>`;
    h += `<div class="sq-hands">${p.hands.N ? hand('N', 'Partner (North)') : ''}${hand('S', 'You (South)')}</div>`;
  }
  const rows = p.qs.map((q, i) => {
    if (q.got == null) return '';
    const ok = Math.abs(q.got - q.ans) < 1e-9;
    const sign = !ok && q.ans && Math.abs(Math.abs(q.got) - Math.abs(q.ans)) < 1e-9 ? ' (right number, wrong sign)' : '';
    return `<li class="${ok ? 'ct-ok' : 'ct-no'}"><div class="sq-qt">${q.text}</div> You said ${q.kind === 'mp' ? sqHalf(q.got) : q.kind === 'hand' ? q.got : sqSigned(q.got)}: <b>${ok ? 'right' : 'the answer is ' + (q.kind === 'mp' ? sqHalf(q.ans) : q.kind === 'hand' ? q.ans : sqSigned(q.ans)) + sign}</b>.<div class="sq-why">${q.why}</div></li>`;
  }).join('');
  let cur = '';
  if (!done) {
    const q = p.qs[SQ.qi], signed = q.kind !== 'mp' && q.kind !== 'hand';
    cur = `<form class="sq-q" autocomplete="off"><div class="sq-qt">${p.qs.length > 1 ? `<b>Question ${SQ.qi + 1} of ${p.qs.length}.</b> ` : ''}${q.text}</div>
      <div class="row sq-in">${signed ? '<button type="button" class="btn" data-sqsign="1" aria-label="Plus or minus">±</button>' : ''}<input type="text" id="sqAns" inputmode="${q.kind === 'mp' ? 'decimal' : 'numeric'}" aria-label="Your answer" placeholder="${signed ? 'e.g. 620 or −100' : q.kind === 'mp' ? 'e.g. 3.5' : 'number'}" enterkeyhint="done">
      <button type="submit" class="btn primary">Check</button></div><p class="note sq-err" id="sqErr" aria-live="polite"></p></form>`;
  } else {
    const right = p.qs.filter(q => Math.abs(q.got - q.ans) < 1e-9).length;
    cur = `${p.qs.length > 1 ? `<p><b>${right} of ${p.qs.length} right.</b></p>` : ''}<div class="row"><button class="btn primary" data-sqnext="1">Next question</button><span class="note">or N</span></div>`;
  }
  body.innerHTML = `${h}<div class="bp-res">${rows ? `<ol class="ct-ans sq-ans">${rows}</ol>` : ''}${cur}</div>`;
}
function sqFocus() {
  const r = sqEl('scoring'); if (!r || r.classList.contains('hidden')) return;
  const b = r.querySelector(SQ.phase === 'done' ? '[data-sqnext]' : '#sqAns');
  if (!b) return;
  b.focus({ preventScroll: true });
  if (b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); // phones: the answer box / Next below the question
}
function sqSubmit() {
  if (SQ.phase !== 'ask') return;
  const inp = sqEl('sqAns'), v = sqParse(inp ? inp.value : '');
  if (Number.isNaN(v)) { const er = sqEl('sqErr'); if (er) er.textContent = 'Type a number.'; if (inp) inp.focus(); return; }
  const q = SQ.p.qs[SQ.qi]; q.got = v;
  const st = sqStats(), ok = Math.abs(v - q.ans) < 1e-9, k = st.k[q.kind] || (st.k[q.kind] = { n: 0, good: 0 });
  k.n++; if (ok) { k.good++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
  if (typeof Local !== 'undefined') Local.set('bridge-sq', st);
  if (typeof progLog === 'function') progLog('score', ok); // feature: progress
  if (++SQ.qi >= SQ.p.qs.length) SQ.phase = 'done';
  sqRender(); sqFocus();
}
function sqClick(e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.id === 'sqLeave') sqLeave();
  else if (b.dataset.sqtab) sqTab(b.dataset.sqtab);
  else if (b.closest('#sqPad')) { if (!padClick(b)) return; }
  else if (b.dataset.sqnext) sqNext();
  else if (b.dataset.sqsign) {
    const inp = sqEl('sqAns'); if (!inp) return;
    const t = inp.value.trim();
    inp.value = /^[-−]/.test(t) ? t.replace(/^[-−]\s*/, '') : '−' + t.replace(/^\+/, '');
    inp.focus();
  } else return;
  e.stopPropagation();
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-scoring]')) startScoring(); });
  // while the screen is open the table's keys must not reach a table left open under it; Escape leaves
  window.addEventListener('keydown', e => {
    const el = sqEl('scoring');
    if (!el || el.classList.contains('hidden') || (sqEl('modalRoot') && sqEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { sqLeave(); return; }
    if (e.repeat && e.key === 'Enter') { e.preventDefault(); return; } // a held Enter must not answer and skip on
    if (/input|select|textarea/i.test(e.target.tagName || '')) return;
    if (SQ.tab === 'practice' && SQ.phase === 'done' && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); sqNext(); }
  }, true);
}

// ---- Score pad: rubber or Chicago score sheet for a game at a real table ----
// You enter each deal's contract and result; the sheet (We = N-S, They = E-W) is js/rubber.js's (Rubber.sheet and
// RubberUI.sheetHTML, read-only), with the next deal's dealer and vulnerability (Rubber.next). Kept in bridge-pad.
const PADD = { decl: 'S', level: 0, strain: '', dbl: 0, res: 0, hon: '' }; // the deal being entered
// Result menu for a contract: [relative result, label], best first ("+3", ..., "Made", "Down 1", ...).
function padResults(level) {
  const r = [];
  for (let k = 7 - level; k >= 1; k--) r.push([k, `Made +${k} (${level + 6 + k} tricks)`]);
  r.push([0, `Made exactly (${level + 6} tricks)`]);
  for (let k = 1; k <= level + 6; k++) r.push([-k, `Down ${k} (${level + 6 - k} tricks)`]);
  return r;
}
// The log entry for a deal (Rubber.sheet's format); hon 'NS100' etc. or ''.
function padEntry(board, dealer, d) {
  if (!d.level) return { board, dealer, contract: null, declTricks: 0, hon: null };
  const contract = { level: d.level, strain: d.strain, declarer: d.decl, doubled: d.dbl || 0 };
  const m = /^(NS|EW)(100|150)$/.exec(d.hon || '') || null;
  if (m && d.strain === 'N' && m[2] === '100') m.length = 0; // at notrump only four aces (150) count
  const hon = m && m.length ? { side: m[1], pts: +m[2], what: m[2] === '150' ? (d.strain === 'N' ? 'Four aces' : 'Five honours') : 'Four honours' } : null;
  return { board, dealer, contract, declTricks: Math.max(0, Math.min(13, d.level + 6 + (d.res || 0))), hon };
}
function padState() {
  return padClean(typeof Local !== 'undefined' && Local.get('bridge-pad'));
}
// The saved pad made safe: bad entries are dropped (pure; tests/scoringtest.js)
function padClean(P) {
  const okC = c => c === null || (c && typeof c === 'object' && Number.isInteger(c.level) && c.level >= 1 && c.level <= 7
    && SQ_STRAINS.includes(c.strain) && SEATS.includes(c.declarer) && [0, 1, 2, undefined].includes(c.doubled));
  const okH = h => h == null || (h && typeof h === 'object' && (h.side === 'NS' || h.side === 'EW') && (h.pts === 100 || h.pts === 150) && typeof h.what === 'string');
  if (!P || typeof P !== 'object' || !Array.isArray(P.log)) return { mode: 'rubber', honours: false, log: [] };
  const log = P.log.filter(e => e && typeof e === 'object' && Number.isFinite(e.board) && okC(e.contract) && okH(e.hon)
    && Number.isInteger(e.declTricks) && e.declTricks >= 0 && e.declTricks <= 13)
    .map((e, i) => ({ board: i + 1, dealer: SEATS.includes(e.dealer) ? e.dealer : 'N', contract: e.contract ? { ...e.contract, doubled: e.contract.doubled || 0 } : null, declTricks: e.declTricks, hon: e.hon || null }));
  return { mode: P.mode === 'chicago' ? 'chicago' : 'rubber', honours: !!P.honours, log };
}
function padSave(P) { if (typeof Local !== 'undefined') Local.set('bridge-pad', P); }
const padOpts = P => ({ mode: P.mode === 'chicago' ? 'chicago' : 'rubber', honours: !!P.honours });
function padNext(P) { const board = P.log.length + 1; return { board, ...Rubber.next(P.log, padOpts(P), board) }; }
function padDealText(e) {
  if (!e.contract) return 'Passed out';
  const res = e.declTricks - e.contract.level - 6, c = e.contract;
  return `${c.level}${sqSuit(c.strain)}${c.doubled === 2 ? 'XX' : c.doubled ? 'X' : ''} by ${SEAT_NAME[c.declarer]}, ${res === 0 ? 'made' : res > 0 ? 'made +' + res : 'down ' + -res}${e.hon ? `; ${e.hon.what} ${e.hon.pts} to ${e.hon.side === 'NS' ? 'We' : 'They'}` : ''}`;
}
function padRender() {
  const box = sqEl('sqPad'); if (!box) return;
  const P = padState(), n = padNext(P), chicago = P.mode === 'chicago', d = PADD;
  const set = Rubber.sheet(P.log, padOpts(P)).cur;
  const btn = (attr, v, lab, on, aria) => `<button type="button" class="btn${on ? ' sq-on' : ''}" ${attr}="${v}" aria-pressed="${on}"${aria ? ` aria-label="${aria}"` : ''}>${lab}</button>`;
  const res = d.level ? `<select id="padRes" aria-label="Result">${padResults(d.level).map(([v, l]) => `<option value="${v}"${v === d.res ? ' selected' : ''}>${l}</option>`).join('')}</select>` : '<span class="note">Pick the contract first.</span>';
  const hon = P.honours && d.level ? `<label class="row note sq-lab">Honours <select id="padHonSel"><option value="">None</option>${['NS', 'EW'].map(sd => (d.strain === 'N' ? [150] : [100, 150]).map(v => `<option value="${sd}${v}"${d.hon === sd + v ? ' selected' : ''}>${d.strain === 'N' ? 'Four aces ' : ''}${v} to ${sd === 'NS' ? 'We (N-S)' : 'They (E-W)'}</option>`).join('')).join('')}</select></label>` : '';
  const fake = { local: true, rubber: { mode: padOpts(P).mode, honours: !!P.honours, log: P.log } };
  box.innerHTML = `<div class="row sq-padset"><label class="row note sq-lab">Game <select id="padMode"><option value="rubber"${chicago ? '' : ' selected'}>Rubber bridge</option><option value="chicago"${chicago ? ' selected' : ''}>Chicago (four deals)</option></select></label>
      <label class="row note sq-lab"><input type="checkbox" id="padHon"${P.honours ? ' checked' : ''}> Honours</label></div>
    <div class="sq-padwrap"><form id="padForm" class="sq-padform" autocomplete="off">
      <p class="sq-dealer"><b>Deal ${n.board}${chicago ? ` (${set.pos + 1} of 4)` : ''}:</b> ${SEAT_NAME[n.dealer]} deals, ${sqVulWord(n.vul).toLowerCase().replace(/^n-s|^e-w/, m => m.toUpperCase())}.</p>
      <div class="sq-padrow"><span class="lbl">Declarer</span>${SEATS.map(x => btn('data-paddecl', x, x, d.decl === x, SEAT_NAME[x])).join('')}</div>
      <div class="sq-padrow"><span class="lbl">Level</span>${[1, 2, 3, 4, 5, 6, 7].map(l => btn('data-padlevel', l, l, d.level === l)).join('')}</div>
      <div class="sq-padrow"><span class="lbl">Strain</span>${SQ_STRAINS.map(x => btn('data-padstrain', x, sqSuit(x), d.strain === x, SQ_WORD[x])).join('')}</div>
      <div class="sq-padrow"><span class="lbl">Double</span>${btn('data-paddbl', 1, 'X', d.dbl === 1, 'Doubled')}${btn('data-paddbl', 2, 'XX', d.dbl === 2, 'Redoubled')}</div>
      <div class="sq-padrow"><span class="lbl">Result</span>${res}</div>${hon}
      <div class="row sq-padgo"><button type="submit" class="btn primary"${d.level && d.strain ? '' : ' disabled'}>Add deal</button><button type="button" class="btn" data-padpass="1">Passed out</button></div>
      <p class="note sq-err" id="padErr" aria-live="polite"></p></form>
    <div class="sq-sheet">${RubberUI.sheetHTML(fake) || ''}</div></div>
    ${P.log.length ? `<details class="lt-deal sq-deals"${P.log.length <= 8 ? ' open' : ''}><summary>Deals (${P.log.length})</summary><ol>${P.log.map(e => `<li>${padDealText(e)}</li>`).join('')}</ol></details>
    <div class="row"><button class="btn small" data-padundo="1">Undo last deal</button><button class="btn small" data-padclear="1">New score sheet</button></div>` : '<p class="note">Enter each deal as it is played: the sheet keeps the score below and above the line, games, vulnerability and the rubber bonus.</p>'}`;
}
// A tap in the score pad; true when handled
function padClick(b) {
  const x = b.dataset, d = PADD;
  if (x.paddecl) d.decl = x.paddecl;
  else if (x.padlevel) { d.level = +x.padlevel; d.res = Math.max(-(d.level + 6), Math.min(7 - d.level, d.res)); }
  else if (x.padstrain) { d.strain = x.padstrain; if (d.strain === 'N' && /100$/.test(d.hon)) d.hon = ''; } // no 100 honours at notrump
  else if (x.paddbl) d.dbl = d.dbl === +x.paddbl ? 0 : +x.paddbl;
  else if (x.padpass) { padAdd(true); return true; }
  else if (x.padundo) { const P = padState(); P.log.pop(); padSave(P); }
  else if (x.padclear) { if (!confirm('Start a new score sheet? The deals entered so far are cleared.')) return true; const P = padState(); P.log = []; padSave(P); }
  else return false;
  const sel = x.padundo || x.padclear ? (padState().log.length ? '[data-padundo]' : '[data-padlevel="1"]') : b.getAttribute('data-paddecl') != null ? `[data-paddecl="${x.paddecl}"]` : b.getAttribute('data-padlevel') != null ? `[data-padlevel="${x.padlevel}"]` : b.getAttribute('data-padstrain') != null ? `[data-padstrain="${x.padstrain}"]` : b.getAttribute('data-paddbl') != null ? `[data-paddbl="${x.paddbl}"]` : null;
  padRender();
  const f = sel && sqEl('sqPad').querySelector(sel); if (f) f.focus({ preventScroll: true }); // keep the keyboard place
  return true;
}
function padAdd(passed) {
  const d = PADD;
  if (!passed && !(d.level && d.strain)) { const er = sqEl('padErr'); if (er) er.textContent = 'Pick the level and the strain.'; return; }
  const P = padState(), n = padNext(P);
  P.log.push(padEntry(n.board, n.dealer, passed ? { level: 0 } : d));
  padSave(P);
  Object.assign(PADD, { level: 0, strain: '', dbl: 0, res: 0, hon: '' }); // the declarer stays: often the same pair
  padRender();
  const f = sqEl('sqPad').querySelector('[data-padlevel]'); if (f) f.focus({ preventScroll: true });
}

if (typeof module !== 'undefined') module.exports = { padResults, padEntry, padNext, padClean, sqCleanStats, sqParts, sqContractQ, sqBoard, sqTable, sqImpsQ, sqMP, sqMpQ, sqSuitLosers, sqLosers, sqHandQ, sqMake, sqParse, sqImpBands, sqImpRange, sqSuitRanks, SQ_KINDS };
