// Your bidding against the robots' (js/bidreview.js): on robot-bid boards where one seat sometimes makes another legal
// call, every call of that seat gets a row, the robots' call is botCall's at that point, rows are "same" exactly when
// the calls agree, the robots' continuation starts from the real auction plus their call and is the robots' to the
// end, and the double-dummy score is from that seat's side.   node tests/bidreviewtest.js [boards]  (in npm test)
Object.assign(globalThis, require('../js/engine.js'));
const { loadPage } = require('./lib/vmload.js');
loadPage('bidding.js'); loadPage('bidreview.js');
const N = +process.argv[2] || 300;
let bad = 0; const fail = (...a) => { bad++; if (bad <= 20) console.log('problem:', ...a); };
const rand = seededRand('bidreviewtest');
let rows = 0, diffs = 0, ms = 0;
for (let g = 0; g < N; g++) {
  const board = g % 16 + 1, dealer = boardDealer(board), vul = boardVul(board), hands = deal(rand), seat = SEATS[g % 4];
  const au = [];
  while (!auctionOver(au) && au.length < 60) { // the seat makes another legal call a fifth of the time
    const s = auctionTurn(dealer, au), r = botCall(hands[s], s, dealer, au, vul);
    let call = r.call;
    if (s === seat && rand() < 0.2) { const l = legalCalls(dealer, au).filter(c => c !== 'XX' && !/^[67]/.test(c)); call = l[Math.floor(rand() * l.length)]; }
    au.push({ by: s, call });
  }
  const h = { hands, dealer, vul, auction: au, contract: finalContract(au) };
  const t0 = Date.now(), rs = BidReview.rows(h, seat); ms += Date.now() - t0;
  const mine = au.map((a, i) => [a, i]).filter(([a]) => a.by === seat);
  if (rs.length !== mine.length) fail(g, 'rows', rs.length, mine.length);
  rs.forEach(r => {
    rows++;
    const before = au.slice(0, r.i), b = botCall(hands[seat], seat, dealer, before, vul);
    if (r.robot !== b.call) fail(g, 'robot call', r.robot, b.call);
    if (r.call !== au[r.i].call || au[r.i].by !== seat) fail(g, 'your call');
    if (r.same !== (r.call === r.robot)) fail(g, 'same flag');
    if (r.same) { if (r.alt) fail(g, 'continuation for a same call'); return; }
    diffs++;
    if (!r.alt) { fail(g, 'no continuation'); return; }
    if (!auctionOver(r.alt)) fail(g, 'continuation unfinished');
    if (r.alt.slice(0, r.i).map(a => a.call).join() !== before.map(a => a.call).join() || r.alt[r.i].call !== r.robot) fail(g, 'continuation prefix');
    for (let k = r.i + 1; k < r.alt.length; k++) { const c = botCall(hands[r.alt[k].by], r.alt[k].by, dealer, r.alt.slice(0, k), vul).call; if (c !== r.alt[k].call) { fail(g, 'continuation not the robots\''); break; } }
    if (typeof r.means !== 'string') fail(g, 'means');
  });
}
// double-dummy score from the seat's side
const table = { N: { S: 10 }, S: { S: 10 } }, c = { level: 4, strain: 'S', declarer: 'N', doubled: 0 };
if (BidReview.ddScore(c, table, 'None', 'S') !== 420 || BidReview.ddScore(c, table, 'None', 'E') !== -420) fail('ddScore side');
if (BidReview.ddScore(null, table, 'None', 'W') !== 0 || BidReview.ddScore(c, null, 'None', 'S') !== null) fail('ddScore edge');
if (BidReview.rows({ hands: deal(rand), dealer: 'N', vul: 'None', auction: [] }, 'S').length || BidReview.rows(null, 'S').length) fail('empty');
console.log(`bidreview: ${N} boards, ${rows} calls reviewed, ${diffs} unlike the robots' with a continuation, ${(ms / N).toFixed(2)} ms a board${bad ? `, ${bad} problems` : ', ok'}`);
process.exitCode = bad ? 1 : 0;
