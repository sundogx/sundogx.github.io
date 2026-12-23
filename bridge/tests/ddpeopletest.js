// The page robots' auction check in undoubled contracts (js/ddplay.js ddXcheck, opts.wAU): a robot's calls are read, a person's
// are not. 1. ddView lists the hidden seats that may be a person's (view.people): people, empty seats, stand-ins, a robot put in
// during this board. 2. The real layout always keeps its weight, other layouts lose some for robots' calls, none for people's.
// Run: node tests/ddpeopletest.js [boards=40]
const assert = require('node:assert/strict');
Object.assign(globalThis, require('../js/engine.js'));
Object.assign(globalThis, require('../js/bidding.js'));
const B = require('../js/bots.js'); globalThis.botPlay = B.botPlay;
const D = require('../js/ddplay.js');
const N = +process.argv[2] || 40;
let boards = 0, lower = 0, layouts = 0;
for (let g = 0; g < N; g++) {
  const rand = seededRand('ddpeople:' + g), hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
  while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); auction.push({ call: botCall(hands[s], s, dealer, auction, vul).call, by: s }); }
  const ct = finalContract(auction); if (!ct || ct.doubled) continue;
  boards++;
  const lead = nextSeat(ct.declarer), play = { tricks: [] }, me = nextSeat(nextSeat(lead)), hid = SEATS.filter(s => s !== me && s !== partnerOf(ct.declarer));
  applyPlay(play, ct, lead, sortHand(hands[lead].slice())[0]);
  const table = kinds => { const seats = {}; for (const s of SEATS) seats[s] = { kind: 'robot', ...(kinds[s] || {}) }; return { hands, auction, contract: ct, vul, play, board: 7, seats }; };
  const people = (t, w = 'x') => D.ddView(t, me).people.slice().sort().join('');
  const [a, b] = hid, both = hid.slice().sort().join('');
  assert.equal(people({ ...table({}), seats: undefined }), '', 'no seats (tests): robots');
  assert.equal(people(table({})), '', 'robots');
  assert.equal(people(table({ [a]: { kind: 'human', id: 'x' } })), a, 'a person');
  assert.equal(people(table({ [a]: { since: 7 } })), a, 'a robot since this board');
  assert.equal(people(table({ [a]: { since: 6 } })), '', 'a robot since the board before');
  assert.equal(people({ ...table({}), subs: { [b]: 'x' } }), b, 'a stand-in');
  const e = table({}); e.seats[b] = null; assert.equal(people(e), b, 'an empty seat');
  const view = D.ddView(table({}), me), real = {}; for (const s of SEATS) real[s] = remainingHand(hands, play, s);
  const f = D.ddXcheck(view, { wAU: 0.5 });
  assert.ok(f, 'robots: read'); assert.equal(f(real), 1, 'the real layout fits every call');
  assert.equal(D.ddXcheck(view, {}), null, 'off without wAU');
  const all = table({ [a]: { kind: 'human' }, [b]: { kind: 'human' } });
  assert.equal(D.ddXcheck(D.ddView(all, me), { wAU: 0.5 }), null, 'both hidden players people: nothing read');
  for (const h of D.ddSample(view, 12, rand)) { layouts++; if (f(h) < 1) lower++; }
}
assert.ok(boards > 10 && lower > layouts * 0.1, 'some layouts weigh less');
console.log(`ddpeopletest: ${boards} boards, ${lower} of ${layouts} dealt layouts weigh less: ok`);
