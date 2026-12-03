// js/engine.js before/after check (round 30 perf32): loads two copies of engine.js and compares every exported
// helper on random and odd inputs (real cards and auctions, plus bad cards, bad seats, short strings, holes), then
// times the hot helpers in alternating rounds (main-thread CPU).
// usage: node tests/engineab.js old-engine.js [new-engine.js=js/engine.js] [cases=200000] [rounds=6]
// (old-engine.js e.g. from `git show <rev>:bridge/js/engine.js > /tmp/engine-old.js`)
const path = require('path');
const [, , fa, fb = path.join(__dirname, '../js/engine.js'), NC = '200000', R = '6'] = process.argv;
const load = f => { const p = path.resolve(f); delete require.cache[p]; return require(p); };
const A = load(fa), B = load(fb);
const rnd = A.seededRand('engineab');
const pick = a => a[Math.floor(rnd() * a.length)];
const SEATS = ['N', 'E', 'S', 'W'], ODD_SEATS = ['N', 'E', 'S', 'W', 'X', '', undefined, null, 'n', 'NS'];
const CARDS = []; for (const s of 'SHDC') for (const r of '23456789TJQKA') CARDS.push(s + r);
const ODD_CARDS = ['S', 'H1', 'X5', 'SA ', '♠A', 'sA', 'SÁ', 'A', '', 'Hk', 'DJ'];
const CALLS = ['P', 'X', 'XX']; for (let l = 1; l <= 7; l++) for (const s of 'CDHSN') CALLS.push(l + s);
const ODD_CALLS = ['8C', '0N', '1X', '1', '1CC', 'pass', '', '1n'];
const card = () => rnd() < 0.05 ? pick(ODD_CARDS) : pick(CARDS);
const hand = () => { const n = Math.floor(rnd() * 16), h = []; for (let i = 0; i < n; i++) h.push(card()); if (rnd() < 0.02 && n) delete h[0]; return h; };
const auction = () => { const n = Math.floor(rnd() * 12), a = []; let by = pick(SEATS); for (let i = 0; i < n; i++) { const call = rnd() < 0.03 ? pick(ODD_CALLS) : rnd() < 0.5 ? 'P' : pick(CALLS); a.push({ call, by }); by = A.nextSeat(by); } return a; };
const trick = () => { const n = 1 + Math.floor(rnd() * 4), cards = []; let s = pick(SEATS); for (let i = 0; i < n; i++) { cards.push({ seat: s, card: card() }); s = A.nextSeat(s); } return { leader: cards[0].seat, cards }; };
const run = (f, args) => { try { return JSON.stringify(f(...args)); } catch (e) { return 'throw ' + e.constructor.name; } };
let bad = 0, n = 0;
const check = (name, args) => {
  n++;
  const x = run(A[name], args), y = run(B[name], args);
  if (x !== y && bad++ < 10) console.log('DIFF', name, JSON.stringify(args), x, y);
};
for (let i = 0; i < +NC; i++) {
  const h = hand(), au = auction(), s = pick(ODD_SEATS), tr = trick(), st = pick(['C', 'D', 'H', 'S', 'N', 'X']);
  check('hcp', [h]); check('suitLengths', [h]); check('sortHand', [h]);
  check('nextSeat', [s]); check('partnerOf', [s]);
  check('bidValue', [rnd() < 0.1 ? pick(ODD_CALLS) : pick(CALLS)]);
  check('auctionTurn', [s, au]); check('auctionOver', [au]);
  check('legalCalls', [pick(SEATS), au]); check('isLegalCall', [pick(SEATS), au, pick(CALLS)]);
  check('lastBid', [au]); check('lastNonPass', [au]); check('finalContract', [au]);
  check('trickWinner', [tr, st]);
}
console.log(JSON.stringify({ checks: n, diffs: bad }));
// timing: the hot helpers on real hands and tricks, alternating rounds
const hands = [], tricks = [], aucs = [];
for (let i = 0; i < 2000; i++) { const d = A.deal(rnd); hands.push(d.N); const t = trick(); t.cards.forEach(pc => { pc.card = pick(CARDS); }); tricks.push(t); aucs.push(auction().filter(a => CALLS.includes(a.call))); }
const cpu = () => { const u = process.threadCpuUsage(); return (u.user + u.system) / 1e3; };
const bench = (E, name, f) => { const a = cpu(); let k = 0; for (let r = 0; r < 100; r++) for (let i = 0; i < 2000; i++) k += f(E, i) ? 1 : 0; return cpu() - a; };
const jobs = {
  hcp: (E, i) => E.hcp(hands[i]),
  sortHand: (E, i) => E.sortHand(hands[i]).length,
  trickWinner: (E, i) => E.trickWinner(tricks[i], 'H'),
  auctionTurn: (E, i) => E.auctionTurn('E', aucs[i]),
  legalCalls: (E, i) => E.legalCalls('E', aucs[i]).length,
  partnerOf: (E, i) => E.partnerOf(SEATS[i & 3]),
  nextSeat: (E, i) => E.nextSeat(SEATS[i & 3]),
  suitLengths: (E, i) => E.suitLengths(hands[i]).S,
  auctionOver: (E, i) => E.auctionOver(aucs[i]),
  bidValue: (E, i) => E.bidValue(CALLS[i % 38]),
};
for (const [name, f] of Object.entries(jobs)) {
  const t = [[], []];
  for (let r = 0; r < +R; r++) for (const j of r & 1 ? [1, 0] : [0, 1]) t[j].push(bench([A, B][j], name, f));
  const min = a => Math.min(...a);
  console.log(`${name}: ns a call old ${(min(t[0]) * 1e6 / 2e5).toFixed(1)} new ${(min(t[1]) * 1e6 / 2e5).toFixed(1)}`);
}
if (bad) process.exitCode = 1;
