// The Double-dummy solver's pure helpers (js/solver.js): hand parsing, reading four hands, dealing the rest,
// the solver job of a position, declarer's tricks from a solve, the best cards, replaying a play.
//   node tests/solvertest.js [n]   (n random deals for the fill and replay checks, default 300)
const path = require('path'), assert = require('assert');
const J = f => path.join(__dirname, '..', 'js', f);
// the page's scripts share globals: run engine.js, ddplay.js and solver.js in one context
const vm = require('vm'), fs = require('fs');
const ctx = vm.createContext({ console });
for (const f of ['engine.js', 'ddplay.js']) vm.runInContext(fs.readFileSync(J(f), 'utf8'), ctx, { filename: f });
vm.runInContext('const handsKey = h => SEATS.map(s => h[s].join("")).join("|");', ctx);
vm.runInContext(fs.readFileSync(J('solver.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '\n'), ctx, { filename: 'solver.js' });
const E = f => vm.runInContext(f, ctx);
const N = +process.argv[2] || 300;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// parsing
const P = E('svParse');
ok(JSON.stringify(P('AKQ2 J54 T92 832').cards) === JSON.stringify(['SA', 'SK', 'SQ', 'S2', 'HJ', 'H5', 'H4', 'DT', 'D9', 'D2', 'C8', 'C3', 'C2']), 'spaces');
ok(P('AKQ2.J54.T92.832').cards.length === 13 && P('S AKQ2 H J54 D T92 C 832').cards.length === 13 && P('♠AKQ2 ♥J54 ♦1092 ♣832').cards.length === 13, 'dots, letters, symbols, 10');
ok(JSON.stringify(P('- AKQJT98765432').cards) === JSON.stringify(E("SUITS").slice(1, 2).flatMap(() => [...'AKQJT98765432'].map(r => 'H' + r))), 'a void and a 13-card suit');
ok(P('AK').cards.length === 2 && P('').cards.length === 0 && P('- - - A').cards[0] === 'CA', 'part hands');
ok(/rank/.test(P('AKX').error) && /twice/.test(P('AA').error) && /Four suits/.test(P('A K Q J T').error) && /13/.test(P('AKQJT98765432 A').error), 'errors');
ok(/suit letter/.test(P('A S K').error), 'a rank before any suit letter');
// dot form keeps empty suits as voids (review r30 F1); a dash between suits separates them
const C = t => JSON.stringify(P(t).cards), H = (sp, he, di, cl) => JSON.stringify(E('sortHand')([...sp].map(r => 'S' + r).concat([...he].map(r => 'H' + r), [...di].map(r => 'D' + r), [...cl].map(r => 'C' + r))));
ok(C('AKQ2..T92.832') === H('AKQ2', '', 'T92', '832'), 'dots: a heart void');
ok(C('.J54.T92.832') === H('', 'J54', 'T92', '832'), 'dots: a spade void');
ok(C('AKQJ..T98765.432') === H('AKQJ', '', 'T98765', '432') && P('AKQJ..T98765.432').cards.length === 13, 'dots: a 13-card hand with a void');
ok(C('AKQ2.J54.T92.') === H('AKQ2', 'J54', 'T92', '') && C('AKQ2. J54 . T92.832') === H('AKQ2', 'J54', 'T92', '832'), 'dots: a club void, spaces around dots');
ok(C('AKQ2—J54') === H('AKQ2', 'J54', '', '') && C('AKQ2 — J54 T9') === H('AKQ2', '', 'J54', 'T9') && C('AKQ2-J54-T92-832') === H('AKQ2', 'J54', 'T92', '832'), 'dashes: between suits a separator, alone a void');
ok(/Four suits/.test(P('A.K.Q.J.T').error), 'dots: five groups');

// four hands, fill, text round trip
const rand = E("seededRand")('solvertest');
for (let i = 0; i < N; i++) {
  const h = E('deal')(rand), txt = {};
  for (const s of ['N', 'E', 'S', 'W']) txt[s] = E('svText')(h[s]);
  ctx.__t = txt; const r = E('svRead(__t)');
  ok(r.full && ['N', 'E', 'S', 'W'].every(s => JSON.stringify(r.hands[s]) === JSON.stringify(h[s])), 'svText -> svRead round trip');
  // keep a random part of each hand, deal the rest
  const part = {}; for (const s of ['N', 'E', 'S', 'W']) part[s] = h[s].filter(() => rand() < 0.4);
  ctx.__p = part; ctx.__r = rand; const f = E('svFill(__p, __r)');
  ok(f && ['N', 'E', 'S', 'W'].every(s => f[s].length === 13 && part[s].every(c => f[s].includes(c))) && new Set(['N', 'E', 'S', 'W'].flatMap(s => f[s])).size === 52, 'svFill keeps the given cards and completes 52');
}
ctx.__t = { N: 'A', E: '', S: 'A', W: '' };
ok(E('svRead(__t)').dup.card === 'SA', 'a card given twice');
ok(E('svFill({ N: ["SA"], E: ["SA"], S: [], W: [] })') === null, 'svFill refuses a duplicate');

// the job, declarer's tricks, best cards, replay
for (let i = 0; i < Math.min(N, 100); i++) {
  const h = E('deal')(rand); ctx.__h = h;
  const c = { level: 1 + Math.floor(rand() * 7), strain: 'SHDCN'[Math.floor(rand() * 5)], declarer: 'NESW'[Math.floor(rand() * 4)], doubled: 0 }; ctx.__c = c;
  const play = { tricks: [] }, cards = [];
  const k = Math.floor(rand() * 52);
  for (let j = 0; j < k; j++) { ctx.__pl = play; const s = E('playTurn(__pl, __c)'); const L = E(`legalPlays(__h, __pl, __c, ${JSON.stringify(s)})`); const card = L[Math.floor(rand() * L.length)]; E(`applyPlay(__pl, __c, ${JSON.stringify(s)}, ${JSON.stringify(card)})`); cards.push(card); }
  ctx.__cards = cards.concat(['ZZ']);
  const re = E('svReplay(__h, __c, __cards)'); ctx.__re = re;
  ok(JSON.stringify(E('svCards(__re)')) === JSON.stringify(cards), 'svReplay stops at the first illegal card and rebuilds the play');
  if (k < 52) {
    const job = E('svJob(__h, __c, __re)'); ctx.__job = job;
    const mover = E('playTurn(__re, __c)');
    ok(job.mover === mover && job.hands[mover].length === E(`remainingHand(__h, __re, ${JSON.stringify(mover)})`).length, 'job: the mover and its cards left');
    ok(job.trick.length === k % 4 && job.pbn.split(' ').length === 4, 'job: the cards of the current trick');
    ok(job.first === ['N', 'E', 'S', 'W'].indexOf(job.trick.length ? re.tricks[re.tricks.length - 1].leader : mover), 'job: the trick\'s leader');
    // a made-up solve: the mover's side takes x of the left tricks with each card
    const left = 13 - Math.floor(k / 4), r = {}; for (const card of job.hands[mover]) r[card] = Math.floor(rand() * (left + 1));
    ctx.__r2 = r; const d = E(`svDeclTricks(__r2, __c, __re, ${JSON.stringify(mover)})`);
    const won = E('tricksWon(__re, __c)'), onDecl = E(`sameSide(${JSON.stringify(mover)}, __c.declarer)`);
    ok(Object.keys(r).every(card => d[card] === won.decl + (onDecl ? r[card] : left - r[card])), 'declarer\'s tricks from the mover\'s');
    ctx.__d = d; const best = E(`svBest(__d, ${JSON.stringify(mover)}, __c)`), v = Object.values(d);
    ok(best.length && best.every(card => d[card] === (onDecl ? Math.max(...v) : Math.min(...v))), 'best cards: most for declarer, fewest for the defence');
  }
}
console.log(`solvertest: ${n} checks passed`);
