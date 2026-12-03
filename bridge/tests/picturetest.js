// The hand-record image's pure helpers (js/picture.js): which records get one, what it shows (hands, HCP, result,
// lead, auction with the dealer's offset and colours, double-dummy table and par, names), and the layout: every card
// once, everything inside the image, no two texts overlapping, the hands kept off the board box, long suits fitted.
//   node tests/picturetest.js [n]   (n random boards, default 400)
Object.assign(globalThis, require('../js/engine.js'));
Object.assign(globalThis, require('../js/par.js'));
const { loadPage: load } = require('./lib/vmload.js');
load('picture.js');
const assert = require('assert');
const N = +process.argv[2] || 400;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };
// a stand-in for canvas measureText: wide enough for system-ui at that size (digits and capitals ~0.68 em, symbols 0.8)
const measure = (s, f) => { const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(f)[1]), bold = /^(600|700)/.test(f) ? 1.06 : 1; return [...s].reduce((a, ch) => a + (/[♠-♧]/.test(ch) ? 0.8 : ch === ' ' ? 0.28 : /[a-z\-.,()']/.test(ch) ? 0.52 : 0.68), 0) * px * bold; };
const RED = '#d32f2f';
const cardsOf = L => L.ops.filter(o => o.t === 'text').map(o => o.runs.map(r => r.s).join(''));

// a fixed board: 4♠ by South made 11, lead ♥K, East dealer, N-S vulnerable
const H = (sp, he, di, cl) => [...sp].map(r => 'S' + r).concat([...he].map(r => 'H' + r), [...di].map(r => 'D' + r), [...cl].map(r => 'C' + r));
const hands = { N: H('KQ4', 'A72', 'KJ53', '962'), E: H('83', 'KQJ6', 'Q982', 'KT4'), S: H('AJT952', '84', 'A6', 'AQ5'), W: H('76', 'T953', 'T74', 'J873') };
const auction = ['P', '1S', 'P', '2D', 'P', '2S', 'P', '4S', 'P', 'P', 'P'].map((call, i) => ({ call, by: SEATS[(1 + i) % 4] }));
const h = { board: 6, dealer: 'E', vul: 'EW', hands, auction, contract: { level: 4, strain: 'S', declarer: 'S', doubled: 0 }, declTricks: 11, scoreNS: 450, tricks: [{ leader: 'W', cards: [{ seat: 'W', card: 'H3' }] }] };
h.vul = 'NS'; h.scoreNS = 650;
ok(picFull(h), 'a full deal');
ok(!picFull({ ...h, hands: { ...hands, E: [...hands.E.slice(0, 12), '??'] } }) && !picFull({ ...h, hands: { ...hands, E: [...hands.E.slice(0, 12), hands.N[0]] } }) && !picFull(null), 'hidden or doubled cards: no image');
let m = picModel(h, {}, null);
const txt = runs => runs.map(r => r.s).join('');
ok(m.title === 'Board 6' && m.sub === 'Dealer East · N-S vulnerable', 'title and dealer/vulnerability: ' + m.sub);
ok(txt(m.result) === '4♠ by South, made +1 (11 tricks) · N-S +650 · Lead ♥3', 'the result line: ' + txt(m.result));
ok(m.result.find(r => r.s === '♥3').c === RED, 'a red lead is red');
ok(m.hands.N.hcp === 13 && m.hands.E.hcp === 11 && m.hands.S.hcp === 15 && m.hands.W.hcp === 1 && m.hands.S.label === 'South (declarer)', 'HCP and declarer');
ok(m.hands.S.rows[0].ranks.join(' ') === 'A J 10 9 5 2' && m.hands.E.rows[3].ranks.join(' ') === 'K 10 4', 'ranks high first, 10 for T');
ok(m.auction.skip === 2 && m.auction.calls.length === 11 && m.auction.head.map(x => x.s + (x.vul ? '!' : '')).join(' ') === 'W N! E S!', 'auction: dealer offset, vulnerable headers');
ok(m.auction.calls[0][0].s === 'Pass' && m.auction.calls[0][0].c === '#2e7d4f' && m.auction.calls[3][1].s === '♦' && m.auction.calls[3][1].c === RED && m.auction.calls[3][0].c === '#1b1b1b', 'Pass green, a level black, a red suit red');
ok(picCallRuns('X')[0].c === RED && picCallRuns('XX')[0].s === 'XX' && txt(picCallRuns('3N')) === '3NT', 'X, XX and NT');
ok(txt(picContractRuns({ level: 3, strain: 'N', declarer: 'W', doubled: 2 })) === '3NTXX by West' && txt(picContractRuns(null)) === 'Passed out', 'contracts');
ok(picModel(h, { auction: false }).auction === null && picModel({ ...h, mini: true }).auction === null, 'auction off, and none for MiniBridge');
// a passed-out board and a set contract
ok(txt(picModel({ ...h, contract: null, declTricks: null, scoreNS: 0, tricks: [] }).result) === 'Passed out · N-S 0', 'passed out');
ok(/, down 2 \(8 tricks\) · N-S −200/.test(txt(picModel({ ...h, declTricks: 8, scoreNS: -200 }).result)), 'down two, a minus score');
// the double-dummy table and par
const table = { N: { N: 9, S: 10, H: 7, D: 9, C: 8 }, S: { N: 9, S: 11, H: 7, D: 9, C: 8 }, E: { N: 4, S: 2, H: 6, D: 4, C: 5 }, W: { N: 4, S: 2, H: 6, D: 4, C: 5 } };
const par = parScore(table, 'NS');
m = picModel(h, {}, { table, par });
ok(m.dd.rows[1].v.join(' ') === '3 5 1 3 2' && m.dd.rows[2].v.join(' ') === '– – – – –' && m.dd.cols.map(c => c.s).join('') === 'NT♠♥♦♣', 'the table as levels, dashes below one');
ok(txt(m.dd.par) === 'Par: 4\u2660 by South +1, N-S +650', 'par line: ' + txt(m.dd.par));
ok(picModel(h, { dd: false }, { table, par }).dd === null, 'table off');
// names: human players only, and only when ticked
const ho = { ...h, players: { N: { kind: 'human', name: 'Ann' }, E: { kind: 'robot' }, S: { kind: 'human', name: 'Bob' }, W: null } };
ok(picModel(ho).hands.N.name === 'Ann' && picModel(ho).hands.E.name === '' && picModel(ho, { names: false }).hands.S.name === '', 'names');
ok(/^Image of board 6: 4♠ by South.*; all four hands with their points, the auction, the double-dummy table and par\.$/.test(picAlt(m)), 'alt text: ' + picAlt(m));

// the layout
function checkLayout(L, label, m) {
  const texts = L.ops.filter(o => o.t === 'text');
  for (const o of texts) {
    const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(o.font)[1]);
    ok(o.x >= 0 && o.x + o.w <= L.w + 0.5 && o.y - px * 0.8 >= 0 && o.y + px * 0.25 <= L.h, `${label}: "${txt(o.runs)}" inside the image (${o.x.toFixed(1)}+${o.w.toFixed(1)} of ${L.w}, y ${o.y} of ${L.h})`);
  }
  const box = (o) => { const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(o.font)[1]); return { l: o.x, r: o.x + o.w, t: o.y - px * 0.78, b: o.y + px * 0.22 }; };
  const hit = (a, b) => a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5;
  for (let i = 0; i < texts.length; i++) for (let j = i + 1; j < texts.length; j++) ok(!hit(box(texts[i]), box(texts[j])), `${label}: "${txt(texts[i].runs)}" and "${txt(texts[j].runs)}" don't overlap`);
  const bd = L.ops.find(o => o.t === 'board'), bb = { l: bd.x, r: bd.x + bd.s, t: bd.y, b: bd.y + bd.s };
  for (const o of texts) ok(!hit(box(o), bb), `${label}: "${txt(o.runs)}" clear of the board box`);
  // every card exactly once in the hand lines
  const lines = cardsOf(L).filter(s => /^[♠♥♦♣] /.test(s));
  ok(lines.length === 16, `${label}: 16 suit lines`);
  const got = [];
  lines.forEach(s => { const su = { '♠': 'S', '♥': 'H', '♦': 'D', '♣': 'C' }[s[0]]; s.slice(2).split(' ').filter(x => x && x !== '–').forEach(r => got.push(su + (r === '10' ? 'T' : r))); });
  ok(got.length === 52 && new Set(got).size === 52, `${label}: all 52 cards once`);
  if (m.auction) ok(texts.filter(o => /^(Pass|X|XX|[1-7](♠|♥|♦|♣|NT))$/.test(txt(o.runs)) && o.x > 400).length === m.auction.calls.length, `${label}: every call drawn`);
}
let L = picLayout(picModel(h, {}, { table, par }), measure);
checkLayout(L, 'fixed board', picModel(h, {}, { table, par }));
ok(L.w === 720 && L.h >= 440 && L.h < 520, 'size 720 x ' + L.h);
const L2 = picLayout(picModel(h, { auction: false, dd: false }), measure);
ok(L2.w === 470 && !L2.ops.some(o => o.t === 'text' && o.x > 470), 'hands only: 470 wide');
// a 13-card suit and a void: the hand's font shrinks to fit its place
const long = { ...h, hands: { N: H('AKQJT98765432', '', '', ''), E: H('', 'AKQJT98765432', '', ''), S: H('', '', 'AKQJT98765432', ''), W: H('', '', '', 'AKQJT98765432') }, players: { N: { kind: 'human', name: 'A very long name here' }, S: { kind: 'human', name: 'Someone' } } };
L = picLayout(picModel(long, {}, { table, par }), measure);
checkLayout(L, 'thirteen-card suits', picModel(long, {}, { table, par }));
ok(L.ops.some(o => o.t === 'text' && /^♣ A K Q J 10/.test(txt(o.runs)) && parseFloat(/(\d+(?:\.\d+)?)px/.exec(o.font)[1]) < 18), 'a long suit drawn smaller');
// a long competitive auction
const many = ['1C', 'X', '1H', '1S', '2H', '2S', '3H', '3S', '4H', '4S', '5H', 'X', 'P', 'P', '5S', 'X', 'P', 'P', 'P'].map((call, i) => ({ call, by: SEATS[(3 + i) % 4] }));
const hm = { ...h, dealer: 'W', auction: many, contract: { level: 5, strain: 'S', declarer: 'N', doubled: 1 }, declTricks: 10, scoreNS: -200 };
L = picLayout(picModel(hm, {}, { table, par }), measure);
checkLayout(L, 'long auction', picModel(hm, {}, { table, par }));
// review r31 F1: all four players named, each declarer, long names and long suits (the name line pushes the bands down)
const four = { N: { kind: 'human', name: 'Northerner Longname' }, E: { kind: 'human', name: 'East player name 20c' }, S: { kind: 'human', name: 'Southern Belle Smith' }, W: { kind: 'human', name: 'WWWWWWWWWWWWWWWWWWWWWW' } };
for (const decl of SEATS) for (const base of [h, long]) {
  const hd = { ...base, players: four, contract: { level: 4, strain: 'C', declarer: decl, doubled: 2 }, declTricks: 10, scoreNS: 1080 };
  const mm = picModel(hd, {}, { table, par });
  ok(SEATS.every(s => mm.hands[s].name.length > 0) && mm.hands[decl].label.endsWith('(declarer)'), 'four names, declarer ' + decl);
  checkLayout(picLayout(mm, measure), `four names, ${base === long ? 'long suits, ' : ''}declarer ${decl}`, mm);
}
// a name is cut at 20 characters, never inside one (review r31 F4)
ok(Array.from(picModel({ ...h, players: { ...four, N: { kind: 'human', name: '\u{1F600}'.repeat(30) } } }).hands.N.name).length === 20, 'names cut by characters');
// random boards
for (let i = 0; i < N; i++) {
  const rnd = seededRand('pic' + i), hs = deal(rnd), board = 1 + i % 16, d = boardDealer(board);
  const auc = []; let s = d; const k = Math.floor(rnd() * 14);
  for (let j = 0; j < k; j++) { auc.push({ call: j === k - 4 ? '4H' : j < k - 4 && rnd() < 0.4 ? (1 + Math.floor(j / 4)) + 'CDHSN'[Math.floor(rnd() * 5)] : 'P', by: s }); s = nextSeat(s); }
  const hr = { board, dealer: d, vul: boardVul(board), hands: hs, auction: auc, contract: k >= 4 ? { level: 4, strain: 'H', declarer: SEATS[i % 4], doubled: i % 3 === 0 ? 1 : 0 } : null, declTricks: k >= 4 ? Math.floor(rnd() * 14) : null, scoreNS: Math.round(rnd() * 2000 - 1000) };
  if (i % 3 === 1) hr.players = Object.fromEntries(SEATS.filter(() => rnd() < 0.7).map(s => [s, { kind: 'human', name: 'Player ' + s + ' ' + 'x'.repeat(Math.floor(rnd() * 14)) }]));
  const mm = picModel(hr, { auction: i % 5 !== 0, dd: i % 2 === 0 }, { table, par });
  const LL = picLayout(mm, measure);
  checkLayout(LL, 'board ' + i, mm);
}
console.log(`picturetest: ${n} checks passed`);
