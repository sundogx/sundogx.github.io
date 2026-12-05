// Challenge a friend (js/challenge.js): boards in link form, the link, merging and the IMP scores. Run: node tests/challengetest.js [n]
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const { Chal } = require('../js/challenge.js');
let fails = 0;
const eq = (x, y, m) => { const a = JSON.stringify(x), b = JSON.stringify(y); if (a !== b) { console.log('FAIL', m, a, '!=', b); fails++; } };
const N = +process.argv[2] || 40;

// a board played by four robots from the challenge's seed, as the page would (calls, then cards; some end in a claim)
function playBoard(id, board, claimAt) {
  const dealer = boardDealer(board), vul = boardVul(board), hands = deal(seededRand(Chal.seed(id) + ':' + board));
  const t = { hands, dealer, vul, auction: [], play: { tricks: [] }, contract: null, board, phase: 'auction' };
  while (!auctionOver(t.auction)) { const by = auctionTurn(dealer, t.auction); t.auction.push({ call: B.botCall(hands[by], by, dealer, t.auction, vul).call, by }); }
  t.contract = finalContract(t.auction);
  if (!t.contract) return { board, auction: t.auction, contract: null, tricks: [], declTricks: null, scoreNS: 0 };
  t.phase = 'play';
  let n = 0;
  while (n < 52 && !(claimAt && n === claimAt)) {
    const seat = playTurn(t.play, t.contract), card = B.botPlay(t, seat);
    applyPlay(t.play, t.contract, seat, card); n++;
  }
  const won = tricksWon(t.play, t.contract), left = 13 - won.decl - won.def;
  const declTricks = n === 52 ? won.decl : won.decl + Math.floor(left / 2);
  return { board, auction: t.auction, contract: t.contract, tricks: t.play.tricks, declTricks, scoreNS: scoreNS(t.contract, declTricks, vul) };
}

// boards: link form and back gives the same contract, tricks and score
let n = 0;
for (let i = 0; i < N; i++) {
  const id = 'TEST' + String(i).padStart(4, '0'), board = 1 + (i % 8);
  const h = playBoard(id, board, i % 3 === 0 ? 4 * (2 + (i % 7)) : 0);
  const b = Chal.encBoard(h), d = Chal.decBoard(id, board, b);
  if (!d) { console.log('FAIL decode', id, board, JSON.stringify(b)); fails++; continue; }
  eq([d.contract, d.declTricks, d.scoreNS, d.auction.map(a => a.call + a.by).join()], [h.contract, h.declTricks, h.scoreNS, h.auction.map(a => a.call + a.by).join()], 'round trip ' + id);
  n++;
}
// another seed or board: the same calls and cards don't fit the deal (or a call is no longer legal for the dealer)
const h1 = playBoard('ABCDEF', 3, 0), b1 = Chal.encBoard(h1);
eq(Chal.decBoard('ABCDEG', 3, b1), null, 'other seed refused');
// damage: an illegal call, a card not held, a claim out of range, junk
eq(Chal.decBoard('ABCDEF', 3, ['1S1C' + b1[0].slice(4), b1[1]]), null, 'illegal call refused');
eq(Chal.decBoard('ABCDEF', 3, [b1[0], b1[1].slice(0, 100) + 'ZZ']), null, 'bad card refused');
if (h1.contract) {
  eq(Chal.decBoard('ABCDEF', 3, [b1[0], b1[1].slice(0, 32), 14]), null, 'claim too many refused');
  const w = tricksWon({ tricks: h1.tricks.slice(0, 4) }, h1.contract).decl; // after 4 tricks: from w to w + 9
  eq([w, w + 9].map(k => (Chal.decBoard('ABCDEF', 3, [b1[0], b1[1].slice(0, 32), k]) || {}).declTricks), [w, w + 9], 'claims in range');
  eq(Chal.decBoard('ABCDEF', 3, [b1[0], b1[1].slice(0, 32), w + 10]), null, 'claim past what was left refused');
}
eq(Chal.decBoard('ABCDEF', 3, 'x'), null, 'junk');
eq(Chal.decBoard('ABCDEF', 3, ['PPP', '']), null, 'auction not over');
const po = Chal.decBoard('ABCDEF', 3, ['PPPP', '']);
eq([po && po.contract, po && po.scoreNS], [null, 0], 'passed out');

// the link: base64url of JSON, names cleaned, boards that don't replay dropped
globalThis.btoa = s => Buffer.from(s, 'binary').toString('base64');
globalThis.atob = s => Buffer.from(s, 'base64').toString('binary');
const id = 'K7PQ3XZA2B';
const mine = [1, 2, 3, 4].map(k => playBoard(id, k, 0)), theirs = [1, 2, 3, 4].map(k => playBoard(id, k, k === 2 ? 20 : 0));
const c = { s: id, n: 4, p: [{ i: 'me', m: 'Zoë ♥', b: mine.map(Chal.encBoard) }, { i: 'fr', m: 'Al\u0007ice', b: theirs.map(Chal.encBoard).map((b, k) => k === 3 ? ['1S', ''] : b) }] };
const str = Chal.encode(c);
eq(/^[A-Za-z0-9_-]+$/.test(str), true, 'link characters');
const d = Chal.decode(str);
eq([d.s, d.n, d.p.map(p => p.m), d.p[1].b[3]], [id, 4, ['Zoë ♥', 'Alice'], null], 'decode');
let bad = 0; for (const x of ['', 'eyJ2IjoxfQ', Chal.b64e('{"v":1,"s":"ab","n":4,"p":[]}'), Chal.b64e('{"v":1,"s":"ABCDEF","n":5,"p":[]}')]) { try { Chal.decode(x); } catch (e) { bad++; } }
eq(bad, 4, 'bad links throw');

// merging: a new player is added; your own boards are never taken from a link; a known player's new boards are
const local = { s: id, n: 4, p: [{ i: 'me', m: 'Zoë', b: mine.map(Chal.encBoard) }] };
const inc = { s: id, n: 4, p: [{ i: 'me', m: 'X', b: [null, null, null, null] }, { i: 'fr', m: 'Alice', b: [Chal.encBoard(theirs[0]), null, null, null] }] };
Chal.merge(local, inc, 'me');
eq([local.p.length, local.p[0].m, local.p[0].b.filter(Boolean).length, local.p[1].b.filter(Boolean).length], [2, 'Zoë', 4, 1], 'merge new player');
Chal.merge(local, { s: id, n: 4, p: [{ i: 'fr', m: 'Alice B', b: theirs.map(Chal.encBoard) }] }, 'me');
eq([local.p.length, local.p[1].m, local.p[1].b.filter(Boolean).length], [2, 'Alice B', 4], 'merge more boards');

// scores: two players = IMPs between them, opposite signs; three = the average over the others who played
const s2 = Chal.score(local);
const want = mine.map((h, k) => toImps(h.scoreNS - theirs[k].scoreNS));
eq(s2.imps[0], want, 'two players: IMPs per board');
eq(s2.imps[1], want.map(v => -v || 0), 'two players: the other side');
eq([s2.total[0], s2.total[1]], [want.reduce((a, x) => a + x, 0), -want.reduce((a, x) => a + x, 0) || 0], 'two players: totals');
eq(s2.played, [4, 4], 'played');
// a synthetic three-way check on fixed scores
const fake = { s: 'FAKEFAKE', n: 1, p: [{}, {}, {}] };
const orig = Chal.decBoard;
const sc = [620, 170, -100];
Chal.decBoard = (s, k, b) => b ? { scoreNS: sc[b - 1] } : null;
fake.p = sc.map((_, i) => ({ i: 'p' + i, m: 'P' + i, b: [i + 1] }));
const s3 = Chal.score(fake);
eq(s3.imps.map(r => r[0]), [(10 + 12) / 2, (-10 + 7) / 2, (-12 - 7) / 2], 'three players: averages');
fake.p[2].b = [null];
eq(Chal.score(fake).imps.map(r => r[0]), [10, -10, null], 'a player who has not played it');
Chal.decBoard = orig;

console.log(fails ? `challengetest: ${fails} failures` : `challengetest ok (${n} boards round trip)`);
process.exit(fails ? 1 : 0);
