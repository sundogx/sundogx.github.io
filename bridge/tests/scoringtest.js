// Scoring practice (js/scoring.js): the step-by-step scores, IMPs, matchpoints and losing trick counts, checked against
// hand-worked values and independent recomputation. node tests/scoringtest.js [n]
const E = require('../js/engine.js');
Object.assign(globalThis, E);
globalThis.Rubber = require('../js/rubber.js').Rubber;
const S = require('../js/scoring.js');
let fails = 0;
const ok = (c, m) => { if (!c) { if (fails < 20) console.log('FAIL', m); fails++; process.exitCode = 1; } };
const N = +process.argv[2] || 3000;
const rand = E.seededRand('scoringtest');
const C = (level, strain, declarer, doubled = 0) => ({ level, strain, declarer, doubled });

// 1. Hand-worked scores (from the ACBL scoring table), declarer's side
const known = [
  [C(1, 'N', 'S'), 7, 'None', 90], [C(1, 'N', 'S'), 8, 'None', 120], [C(3, 'N', 'N'), 9, 'None', 400], [C(3, 'N', 'N'), 9, 'NS', 600],
  [C(4, 'S', 'E'), 10, 'EW', 620], [C(4, 'S', 'E'), 11, 'None', 450], [C(5, 'C', 'W'), 11, 'None', 400], [C(4, 'D', 'S'), 10, 'Both', 130],
  [C(2, 'H', 'N', 1), 8, 'None', 470], [C(2, 'H', 'N', 1), 8, 'NS', 670], [C(1, 'C', 'S', 2), 7, 'None', 230], [C(1, 'C', 'S', 2), 8, 'NS', 630],
  [C(6, 'S', 'S'), 12, 'NS', 1430], [C(6, 'N', 'S'), 12, 'None', 990], [C(7, 'N', 'E'), 13, 'EW', 2220], [C(7, 'C', 'E'), 13, 'None', 1440],
  [C(4, 'S', 'S', 1), 7, 'None', -500], [C(4, 'S', 'S', 1), 7, 'NS', -800], [C(4, 'S', 'S', 1), 6, 'None', -800], [C(4, 'S', 'S', 2), 9, 'NS', -400],
  [C(3, 'N', 'W'), 6, 'EW', -300], [C(3, 'N', 'W'), 6, 'None', -150], [C(2, 'D', 'N', 1), 9, 'None', 280], [C(2, 'D', 'N', 1), 10, 'NS', 580],
  [C(3, 'H', 'S', 1), 10, 'None', 630], [C(1, 'N', 'S', 1), 8, 'NS', 380], [C(7, 'N', 'S', 2), 0, 'NS', -7600], [C(5, 'D', 'E', 1), 9, 'None', -300],
];
for (const [c, t, v, want] of known) {
  const P = S.sqParts(c, t, v);
  ok(P.total === want, `${E.contractText(c)} ${t} tricks ${v}: ${P.total} want ${want}`);
}
// 2. The step-by-step total equals engine.js scoreContract for every contract, doubling, vulnerability and trick count
let combos = 0;
for (let level = 1; level <= 7; level++) for (const strain of ['C', 'D', 'H', 'S', 'N']) for (const doubled of [0, 1, 2])
  for (const vul of ['None', 'NS', 'EW', 'Both']) for (const declarer of ['N', 'E']) for (let t = 0; t <= 13; t++) {
    const c = C(level, strain, declarer, doubled), P = S.sqParts(c, t, vul);
    ok(P.total === E.scoreContract(c, t, vul), `parts ${E.contractText(c)} ${t} ${vul}`);
    ok(P.parts.every(p => p.text && Number.isInteger(p.pts) && !/undefined|NaN/.test(p.text)), 'part text');
    combos++;
  }
// 3. IMP bands (WBF scale) and the IMPs of a difference
ok(JSON.stringify(S.sqImpBands().slice(0, 4)) === '[[0,10,0],[20,40,1],[50,80,2],[90,120,3]]', 'first IMP bands');
ok(S.sqImpBands().length === 25 && S.sqImpBands()[24][0] === 4000 && S.sqImpBands()[24][1] == null, 'last IMP band');
for (const [d, i] of [[0, 0], [10, 0], [20, 1], [450, 10], [490, 10], [500, 11], [-620, -12], [1430 - 680, 13], [3990, 23], [7600, 24]]) ok(E.toImps(d) === i, 'imps ' + d);
ok(S.sqImpRange(450) === '430 to 490 is 10 IMPs' && S.sqImpRange(20) === '20 to 40 is 1 IMP' && S.sqImpRange(5000) === '4000 or more is 24 IMPs', 'IMP range text');
// 4. Matchpoints
const mp = (sc, i) => S.sqMP(sc, i).mp;
ok(mp([420, 420, 450, 400, -50], 0) === 2.5 && mp([420, 420, 450, 400, -50], 2) === 4 && mp([420, 420, 450, 400, -50], 4) === 0, 'matchpoints');
// 5. Losing trick count by suit (hand-worked)
const lt = { '': 0, A: 0, K: 1, '2': 1, AK: 0, AQ: 1, KQ: 1, A2: 1, K2: 1, Q2: 2, '32': 2, AKQ: 0, AKJ: 1, AK2: 1, AQJ: 1, KQJ: 1, A32: 2, K32: 2, Q32: 2, J32: 3, '432': 3, AKQ2: 0, QJ32: 2, '5432': 3, AJ1098: 2 };
for (const k in lt) ok(S.sqSuitLosers(k.replace('10', 'T')) === lt[k], 'LTC ' + (k || 'void'));
// 6. sqParse
for (const [s, v] of [['620', 620], ['+620', 620], ['-100', -100], ['−100', -100], [' 3.5 ', 3.5], ['3½', 3.5], ['½', 0.5], ['3,5', 3.5], ['−7 600', -7600]]) ok(S.sqParse(s) === v, 'parse ' + s);
for (const [s, v] of [['1,100', 1100], ['−1,100', -1100], ['+2,220', 2220], ['10,5', 10.5]]) ok(S.sqParse(s) === v, 'parse ' + s);
for (const s of ['', 'abc', '3..5', '-', '1e3', '12a', '3.25', '1.1', '1,1000']) ok(Number.isNaN(S.sqParse(s)), 'not a number: ' + JSON.stringify(s));

// 7. Generated questions, each answer recomputed independently
// losers = cards counted (up to 3) − the honours among them that stop a loser: in a singleton only the ace,
// in a doubleton the ace and king, in a longer suit the ace, king and queen among its top three cards
const indepLosers = cards => ['S', 'H', 'D', 'C'].reduce((n, s) => {
  const r = cards.filter(c => c[0] === s).map(c => 'AKQJT98765432'.indexOf(c[1])).sort((a, b) => a - b), k = Math.min(r.length, 3);
  const stops = r.slice(0, k).filter(x => x < k).length; // index 0 = A, 1 = K, 2 = Q
  return n + k - stops;
}, 0);
const pts = cards => cards.reduce((n, c) => n + ({ A: 4, K: 3, Q: 2, J: 1 }[c[1]] || 0), 0);
const kinds = {};
let qn = 0;
for (let i = 0; i < N; i++) {
  const kind = S.SQ_KINDS[i % S.SQ_KINDS.length][0], p = S.sqMake(kind, rand);
  kinds[p.kind] = (kinds[p.kind] || 0) + 1;
  ok(kind === 'mixed' || p.kind === kind, 'kind');
  for (const q of p.qs) {
    qn++;
    ok(typeof q.ans === 'number' && Number.isFinite(q.ans), 'answer is a number');
    ok(!/undefined|NaN|null|\[object/.test(q.text + q.why), 'text ' + q.text.slice(0, 80));
    if (q.kind === 'score' || q.kind === 'dbl') {
      const { c, tricks, vul } = q.data;
      ok(tricks >= 0 && tricks <= 13 && c.level >= 1 && c.level <= 7, 'contract and tricks in range');
      ok(q.ans === E.scoreContract(c, tricks, vul), 'contract score');
      ok((q.kind === 'dbl') === (c.doubled > 0) || (q.kind === 'score' && c.doubled === 1), 'doubling of the kind');
    } else if (q.kind === 'imps') {
      const { A, B, vul } = q.data;
      for (const r of [A, B]) {
        ok(r.ns === E.scoreNS(r.c, r.tricks, vul), 'table N-S score');
        ok(r.tricks >= 0 && r.tricks <= 13 && r.c.level + 6 - r.tricks <= 3 || ['N', 'S'].includes(r.c.declarer), 'E-W never more than 3 down');
      }
      ok(q.ans === E.toImps(A.ns - B.ns), 'IMPs');
    } else if (q.kind === 'mp') {
      const { scores, me } = q.data;
      ok(scores.length >= 5 && scores.length <= 9, 'tables');
      let m = 0; scores.forEach((s, k) => { if (k !== me) m += s < scores[me] ? 1 : s === scores[me] ? 0.5 : 0; });
      ok(q.ans === m, 'matchpoints ' + q.ans + ' vs ' + m);
    }
  }
  if (p.kind === 'hand') {
    const H = p.hands;
    ok(H.S.length === 13 && (!H.N || H.N.length === 13), '13 cards');
    ok(p.qs[0].ans === pts(H.S), 'HCP');
    ok(p.qs[1].ans === indepLosers(H.S), 'losers ' + p.qs[1].ans + ' vs ' + indepLosers(H.S));
    ok(p.qs.length === (H.N ? 3 : 2), 'question count');
    if (H.N) {
      const fitLen = ['S', 'H', 'D', 'C'].map(s => H.S.concat(H.N).filter(c => c[0] === s).length);
      ok(Math.max(...fitLen) >= 8, '8-card fit');
      ok(p.qs[2].ans === 24 - indepLosers(H.S) - indepLosers(H.N), 'LTC tricks');
      ok(p.qs[2].ans >= 6 && p.qs[2].ans <= 13, 'LTC tricks in range');
    }
  }
}

// 8. Score pad: result menu, log entries, and a rubber and a Chicago entered deal by deal
{
  const R = S.padResults(4);
  ok(R.length === 3 + 1 + 10 && R[0][0] === 3 && R[3][0] === 0 && R[R.length - 1][0] === -10, 'pad results for a 4-level contract');
  ok(S.padResults(7).length === 1 + 13 && S.padResults(1).length === 6 + 1 + 7, 'pad results 7 and 1 level');
  const e = S.padEntry(5, 'E', { decl: 'W', level: 3, strain: 'N', dbl: 1, res: -2, hon: 'NS150' });
  ok(e.board === 5 && e.dealer === 'E' && e.contract.level === 3 && e.contract.strain === 'N' && e.contract.declarer === 'W' && e.contract.doubled === 1 && e.declTricks === 7, 'pad entry');
  ok(e.hon && e.hon.side === 'NS' && e.hon.pts === 150 && e.hon.what === 'Four aces', 'pad honours entry');
  ok(S.padEntry(2, 'E', { level: 0 }).contract === null, 'passed out entry');
  // rubber: 4S= by S (We game), 3NT-2 by E, 2HX+1 by N vul (game + rubber 700)
  const P = { mode: 'rubber', honours: false, log: [] };
  const go = d => { const n = S.padNext(P); P.log.push(S.padEntry(n.board, n.dealer, d)); return n; };
  let n = go({ decl: 'S', level: 4, strain: 'S', res: 0 });
  ok(n.board === 1 && n.dealer === 'N' && n.vul === 'None', 'rubber deal 1');
  n = go({ decl: 'E', level: 3, strain: 'N', res: -2 });
  ok(n.board === 2 && n.dealer === 'E' && n.vul === 'NS', 'rubber deal 2: N-S vulnerable');
  go({ decl: 'N', level: 2, strain: 'H', dbl: 1, res: 1 });
  const sh = Rubber.sheet(P.log, { mode: 'rubber' });
  ok(sh.sets.length === 1 && sh.sets[0].total.NS === 1290 && sh.sets[0].total.EW === 0, 'rubber total 1290 (' + JSON.stringify(sh.sets[0] && sh.sets[0].total) + ')');
  n = S.padNext(P);
  ok(n.board === 4 && n.dealer === 'W' && n.vul === 'None', 'new rubber: nobody vulnerable');
  // Chicago: a passed-out deal is dealt again by the same dealer
  const Q = { mode: 'chicago', honours: true, log: [] };
  const goQ = d => { const m = S.padNext(Q); Q.log.push(S.padEntry(m.board, m.dealer, d)); return m; };
  ok(goQ({ level: 0 }).dealer === 'N', 'chicago deal 1 North');
  const m2 = S.padNext(Q);
  ok(m2.dealer === 'N' && m2.vul === 'None', 'passed out: same dealer again');
  goQ({ decl: 'S', level: 4, strain: 'H', res: 0, hon: 'NS100' });
  const m3 = S.padNext(Q);
  ok(m3.dealer === 'E' && m3.vul === 'EW', 'chicago deal 2: East deals, E-W vulnerable');
  ok(Rubber.sheet(Q.log, { mode: 'chicago', honours: true }).cur.total.NS === 120 + 300 + 100, 'chicago game 300 + honours 100');
}

// 9. Review fixes: honours at notrump, saved stats and pad made safe, push text
{
  ok(S.padEntry(1, 'N', { decl: 'S', level: 3, strain: 'N', res: 0, hon: 'NS100' }).hon === null, 'no 100 honours at notrump');
  ok(S.padEntry(1, 'N', { decl: 'S', level: 3, strain: 'N', res: 0, hon: 'EW150' }).hon.what === 'Four aces', 'four aces at notrump');
  ok(S.padEntry(1, 'N', { decl: 'S', level: 4, strain: 'H', res: 0, hon: 'NS100' }).hon.pts === 100, '100 honours in a suit');
  const st = S.sqCleanStats({ k: { score: { n: 5, good: 9 }, imps: { n: 'x', good: 1 }, bogus: { n: 1, good: 1 } }, streak: -3, best: 'a' });
  ok(st.k.score.n === 5 && st.k.score.good === 5 && !st.k.imps && !st.k.bogus && st.streak === 0 && st.best === 0, 'stats cleaned ' + JSON.stringify(st));
  for (const bad of [null, 5, 'x', [], { k: [] }, { k: null }]) { const c = S.sqCleanStats(bad); ok(c && c.k && typeof c.k === 'object' && c.streak === 0, 'bad stats ' + JSON.stringify(bad)); }
  ok(S.padClean(null).log.length === 0 && S.padClean({ log: 'x' }).mode === 'rubber', 'bad pad reset');
  const good = { board: 1, dealer: 'N', contract: { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, declTricks: 10, hon: null };
  const P = S.padClean({ mode: 'chicago', honours: 1, log: [good, null, 7, { board: 2, contract: { level: 9, strain: 'S', declarer: 'S' }, declTricks: 10 }, { board: 3, contract: null, declTricks: 0 }, { board: 4, contract: { level: 1, strain: 'Z', declarer: 'S' }, declTricks: 7 }, { ...good, hon: { side: 'XX', pts: 1 } }, { ...good, declTricks: 14 }] });
  ok(P.mode === 'chicago' && P.honours === true && P.log.length === 2 && P.log[1].contract === null && P.log[1].board === 2, 'pad bad entries dropped ' + JSON.stringify(P.log));
  ok(Rubber.sheet(P.log, { mode: 'chicago' }).cur.total.NS === 420, 'cleaned pad still scores');
  let push = null;
  const rp = E.seededRand('push');
  for (let i = 0; i < 4000 && !push; i++) { const q = S.sqImpsQ(rp); if (q.ans === 0) push = q; }
  ok(push && /no IMPs change hands \(a push\)/.test(push.why) && !/you win/.test(push.why), 'push text');
}
for (const k of ['score', 'dbl', 'imps', 'mp', 'hand']) ok(kinds[k] > N / 12, 'every kind made: ' + k);
console.log(JSON.stringify({ scoringtest: fails ? 'FAILED' : 'ok', fails, known: known.length, combos, problems: N, questions: qn, kinds }));
