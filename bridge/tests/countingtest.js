// Counting practice (js/counting.js): deals, the robots' tricks, and every question's answer checked independently
// against the hands. node tests/countingtest.js [n]
const E = require('../js/engine.js');
Object.assign(globalThis, E);
Object.assign(globalThis, require('../js/leads.js'));
const B = require('../js/bots.js');
globalThis.botCall = B.botCall; globalThis.botPlay = B.botPlay;
const C = require('../js/counting.js');
let fails = 0;
const ok = (c, m) => { if (!c) { if (fails < 20) console.log('FAIL', m); fails++; process.exitCode = 1; } };
const N = +process.argv[2] || 150;
const rand = E.seededRand('countingtest');
const PTS = { A: 4, K: 3, Q: 2, J: 1 };

let made = 0, qn = 0, worst = 0, totalMs = 0;
const kinds = { trumps: 0, start: 0, out: 0, hcp: 0 };
for (let i = 0; i < N; i++) {
  const kind = ['any', 'suit', 'nt'][i % 3], len = C.CT_LENS[i % 3][0];
  const t0 = performance.now(), d = C.ctMake(kind, len, rand, 40), ms = performance.now() - t0;
  if (!d) continue;
  made++; totalMs += ms;
  const L = C.CT_LENS[i % 3];
  ok(d.contract.declarer === 'S', 'South declares');
  ok(kind === 'any' || (kind === 'nt') === (d.contract.strain === 'N'), 'contract kind');
  ok(d.tricks.length >= L[2] && d.tricks.length <= L[3], 'trick count in range ' + d.tricks.length);
  // the turned auction is the robots' auction for the turned hands' seats (a half turn: same deal, seats renamed)
  ok(E.finalContract(d.auction).declarer === 'S', 'auction ends with South declaring');
  // replay: every card legal, winners right
  const play = { tricks: [] };
  for (const t of d.tricks) for (const { seat, card } of t.cards) {
    ok(E.playTurn(play, d.contract) === seat, 'turn order');
    ok(E.legalPlays(d.hands, play, d.contract, seat).includes(card), 'legal card ' + card);
    E.applyPlay(play, d.contract, seat, card);
  }
  d.tricks.forEach((t, k) => ok(E.trickWinner(play.tricks[k], d.contract.strain) === t.win, 'winner'));
  // independent answers
  const rem = s => E.remainingHand(d.hands, play, s);
  const playedBy = s => d.hands[s].filter(c => !rem(s).includes(c));
  ok(d.qs.length >= 2 && d.qs.length <= 3, 'two or three questions');
  ok(new Set(d.qs.map(q => q.text)).size === d.qs.length, 'no repeated question');
  for (const q of d.qs) {
    qn++; kinds[q.id]++;
    let want;
    if (q.id === 'trumps') want = [...rem('E'), ...rem('W')].filter(c => c[0] === d.contract.strain).length;
    else if (q.id === 'out') want = [...rem('E'), ...rem('W')].filter(c => c[0] === q.suit).length;
    else if (q.id === 'start') {
      want = d.hands[q.seat].filter(c => c[0] === q.suit).length;
      const oth = q.seat === 'E' ? 'W' : 'E'; // the partner must have shown out of the suit: all its cards there are played
      ok(d.hands[oth].filter(c => c[0] === q.suit).every(c => playedBy(oth).includes(c)), 'partner showed out');
      ok(d.tricks.some(t => t.cards[0].card[0] === q.suit && t.cards.some(x => x.seat === oth && x.card[0] !== q.suit)), 'a show-out happened');
    } else if (q.id === 'hcp') want = playedBy(q.seat).reduce((n, c) => n + (PTS[c[1]] || 0), 0);
    ok(q.ans === want, `${q.id} answer ${q.ans} vs ${want}`);
    ok(q.ans >= 0 && q.ans <= Math.max(q.max, 9), `${q.id} answer within the pad`);
    if (d.contract.strain === 'N') ok(q.id !== 'trumps', 'no trumps question at notrump');
  }
}
// a single try (one deal, auction and play): the page deals in a worker, since a try has a tail past 100 ms (the
// robots' auction and heuristic play); the fallback on the page runs tries in 30 ms slices.
let maxTry = 0;
for (let i = 0; i < 300; i++) { const t0 = performance.now(); C.ctMake('any', 'long', rand, 1); maxTry = Math.max(maxTry, performance.now() - t0); }
ok(made >= N * 0.9, `made ${made} of ${N}`);
ok(kinds.trumps > 0 && kinds.start > 0 && kinds.out > 0 && kinds.hcp > 0, 'every kind of question: ' + JSON.stringify(kinds));
ok(maxTry < 2000, 'one try takes ' + maxTry.toFixed(1) + ' ms');
console.log(`countingtest: ${made} problems, ${qn} questions ${JSON.stringify(kinds)}, avg ${(totalMs / made).toFixed(1)} ms a problem (up to 40 tries), one try max ${maxTry.toFixed(1)} ms; ${fails ? fails + ' FAILED' : 'ok'}`);
