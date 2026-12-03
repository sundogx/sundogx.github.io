// Hand evaluation practice's pure helpers (js/handeval.js): the counts against the robots' own (js/bidding.js evalHand,
// ltc), hand-checked examples, the explanations, the dealt hands and the robots' opening as dealer.
//   node tests/handevaltest.js [n]   (n random hands, default 3000)
Object.assign(globalThis, require('../js/engine.js'));
const { loadPage: load } = require('./lib/vmload.js');
load('bidding.js'); load('handeval.js');
const assert = require('assert');
const N = +process.argv[2] || 3000;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
const H = (sp, he, di, cl) => [...sp].map(r => 'S' + r).concat([...he].map(r => 'H' + r), [...di].map(r => 'D' + r), [...cl].map(r => 'C' + r));

// hand-checked examples
let f = heFacts(H('AK5', 'Q4', '8', 'J975432'));
ok(f.hcp === 10 && f.losers === 1 + 2 + 1 + 3 && f.pattern === '7-3-2-1' && f.cls === 'unbal' && f.lp === 3 && f.start === 13, 'AK5 Q4 8 J975432');
ok(heWhy('hcp', f) === '♠ A K: 7 + ♥ Q: 2 + ♣ J: 1 = 10 (A 4, K 3, Q 2, J 1).', 'hcp why: ' + heWhy('hcp', f));
ok(/^♠ A K 5: 1, ♥ Q 4: 2, ♦ 8: 1, ♣ J 9 7: 3, so 7 losers\./.test(heWhy('ltc', f)), 'ltc why: ' + heWhy('ltc', f));
ok(/^7-3-2-1 \(♣7 ♠3 ♥2 ♦1\): a singleton\./.test(heWhy('shape', f)), 'shape why: ' + heWhy('shape', f));
ok(/^10 HCP \+ 3 for the fifth to seventh club = 13\./.test(heWhy('start', f)), 'start why: ' + heWhy('start', f));
f = heFacts(H('AKQJ', 'AKQ', 'AKQ', 'AKQ'));
ok(f.hcp === 37 && f.losers === 0 && f.cls === 'bal' && f.pattern === '4-3-3-3' && f.start === 37, 'the biggest hand');
f = heFacts(H('KQ532', 'A4', 'J3', 'Q842'));
ok(f.cls === 'semi' && f.pattern === '5-4-2-2' && f.losers === 1 + 1 + 2 + 2 && f.hcp === 12 && f.start === 13 && /two doubletons beside a five-card suit/.test(heWhy('shape', f)), '5-4-2-2 is semi-balanced');
f = heFacts(H('KQ5', 'A42', 'J53', 'Q842'));
ok(f.cls === 'bal' && f.pattern === '4-3-3-3' && /no void, no singleton/.test(heWhy('shape', f)) && /no suit longer than four/.test(heWhy('start', f)), '4-3-3-3 is balanced');
f = heFacts(H('', 'AKQJT98', '5432', '32'));
ok(f.cls === 'unbal' && f.losers === 0 + 0 + 3 + 2 && /a void/.test(heWhy('shape', f)) && /3 for the fifth to seventh heart/.test(heWhy('start', f)), 'a void, seven hearts: ' + heWhy('start', f));
f = heFacts(H('A', 'K', 'Q2', 'AKQJT9876'.slice(0, 9)));
ok(f.suits[1].losers === 1 && f.suits[0].losers === 0 && f.suits[2].losers === 2, 'singleton K is a loser, singleton A is not, Qx is two losers (only A, K count)');

// random hands: the counts are the robots' own
let semi = 0, unbal = 0;
for (let i = 0; i < N; i++) {
  const c = deal().S, e = evalHand(c), g = heFacts(c);
  ok(g.hcp === e.H && g.losers === ltc(e) && g.lp === e.lp && (g.cls === 'bal') === e.bal && (g.cls !== 'unbal') === e.semi, 'robots agree ' + c.join(' '));
  ok(g.suits.reduce((a, x) => a + x.len, 0) === 13 && g.suits.every(x => x.rk.length === x.len), 'lengths');
  for (const k of ['hcp', 'ltc', 'shape', 'start']) ok(heWhy(k, g).length > 10, 'why ' + k);
  if (g.cls === 'semi') semi++; if (g.cls === 'unbal') unbal++;
}
ok(semi > N * 0.08 && unbal > N * 0.3, `class mix (${semi} semi, ${unbal} unbalanced of ${N})`);

// dealt hands: start within the pad, mostly 8-22 HCP; the opening is botCall's, explained, at level 4 or lower mostly
let mid = 0, explained = 0, opened = 0; const t0 = Date.now();
const M = Math.min(N, 1000);
for (let i = 0; i < M; i++) {
  const c = heDeal(), g = heFacts(c);
  ok(c.length === 13 && new Set(c).size === 13 && g.start <= 30, 'dealt hand');
  if (g.hcp >= 8 && g.hcp <= 22) mid++;
  const vul = ['None', 'NS', 'EW', 'Both'][i % 4], o = heOpening(c, vul);
  ok(o.call === botCall(c, 'S', 'S', [], vul).call && heAnswer('open', g, o) === o.call, 'the robots\' opening');
  if (o.call !== 'P') { opened++; if (o.why) explained++; }
}
ok(mid > M * 0.8, `mostly 8-22 HCP (${mid} of ${M})`);
ok(opened > M * 0.4 && explained === opened, `openings explained (${explained} of ${opened})`);
console.log(`handevaltest: ${n} checks ok (${N} hands; ${M} dealt with openings in ${Date.now() - t0} ms)`);
