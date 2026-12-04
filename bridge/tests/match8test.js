// The 8-board match's score (js/match8.js Match8.tally) and how its boards are marked. Run: node tests/match8test.js
Object.assign(globalThis, require('../js/engine.js'));
const { Match8 } = require('../js/match8.js');
let fails = 0;
const eq = (x, y, m) => { const a = JSON.stringify(x), b = JSON.stringify(y); if (a !== b) { console.log('FAIL', m, a, '!=', b); fails++; } };

// IMPs: N-S here minus N-S at the robot table
let s = Match8.tally([{ ns: 420, other: 170 }, { ns: -100, other: 620 }, { ns: 450, other: 420 }, { ns: 0, other: 0 }]);
eq(s.imps, [6, -12, 1, 0], 'IMPs per board');
eq(s.run, [6, -6, -5, -5], 'running total');
eq([s.total, s.won, s.lost, s.tied, s.pending, s.played], [-5, 2, 1, 1, 0, 4], 'totals');
// a board still waiting for the robot table (MiniBridge's double-dummy choice) counts nowhere yet
s = Match8.tally([{ ns: 1430, other: 680 }, { ns: -50, other: null }, { ns: -1100, other: 200 }]);
eq(s.imps, [13, null, -16], 'pending board');
eq([s.total, s.won, s.lost, s.tied, s.pending], [-3, 1, 1, 0, 1], 'pending totals');
eq(Match8.tally([]).total, 0, 'empty');
// a full 8 boards: imps sum to total, won+lost+tied = 8
const rows = Array.from({ length: 8 }, (_, i) => ({ ns: [620, -200, 110, -1430, 300, 50, -90, 980][i], other: [140, -200, 140, -650, -100, 100, -110, 450][i] }));
s = Match8.tally(rows);
eq(s.imps, [10, 0, -1, -13, 9, -2, 1, 11], '8 boards');
eq([s.total, s.won + s.lost + s.tied, s.won, s.lost, s.tied], [15, 8, 4, 3, 1], '8-board totals');

// marking boards: replays and boards after the eighth don't count
globalThis.sysMsg = (t, m) => t.chat.push({ sys: true, text: m });
const t = { local: true, m8: { n: 8, done: false }, history: [], chat: [], phase: 'done', board: 0 };
const finish = (o = {}) => { t.board++; t.history.push({ board: t.board, scoreNS: 100, other: { scoreNS: 0 }, ...o }); Match8.afterAct(t); Match8.afterAct(t); };
finish(); finish({ replayOf: 1 }); for (let i = 0; i < 9; i++) finish();
eq(t.history.map(h => h.m8 || 0), [1, 0, 2, 3, 4, 5, 6, 7, 8, 0, 0], 'board marks');
eq([t.m8.done, Match8.score(t).s.total, t.chat.length], [true, 24, 1], 'match over once');
eq(Match8.boards(t).map(x => x.i), [0, 2, 3, 4, 5, 6, 7, 8], 'hand-record indexes');
t.phase = 'play'; t.m8.done = false; t.history.length = 3; finish(); // the table isn't at 'done' (another board under way): not marked
eq(t.history[3].m8, undefined, 'only at the end of a board');
eq(Match8.on({ local: true, m8: {}, daily: { id: 1 } }), false, 'never at a daily table');

console.log(fails ? `match8test: ${fails} FAILED` : 'match8test: ok');
process.exit(fails ? 1 : 0);
