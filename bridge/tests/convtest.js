// Convention practice (js/conventions.js): for every convention, deals are found quickly, on each the robots' own
// auction (re-bid here independently) uses the convention for North or South, South has a key call, East and West pass
// when uncontested is asked for (except for competitive conventions), and the judging of your auction is right.
//   node tests/convtest.js [deals per convention]   (default 12; in npm test)
Object.assign(globalThis, require('../js/engine.js'));
const { loadPage } = require('./lib/vmload.js');
loadPage('bidding.js'); loadPage('conventions.js');
const { robotAuction } = require('./lib/deal.js');
const N = +process.argv[2] || 12;
let bad = 0; const fail = (...a) => { bad++; if (bad <= 20) console.log('problem:', ...a); };
const rand = seededRand('convtest');
const times = []; let slow = 0;
for (const [id, name, re, comp] of CONVS) {
  let found = 0, tries = 0, ms = 0;
  for (let k = 0; k < N; k++) {
    const board = 1 + Math.floor(rand() * 16), dealer = boardDealer(board), vul = boardVul(board), unc = k % 3 === 2;
    const t0 = process.hrtime.bigint();
    let r = Conv.find(id, dealer, vul, { unc, ms: 2000, rand });
    const dt = Number(process.hrtime.bigint() - t0) / 1e6; ms += dt; times.push(dt);
    // 2 s is a wall-clock budget: on a busy machine a rare convention (Lebensohl) can run out. Then it gets 15 s more and
    // only nothing at all is a problem; the times above still show a slow search (round 39)
    if (!r) { r = Conv.find(id, dealer, vul, { unc, ms: 15000, rand }); slow++; if (r) console.log(`note: ${id} took over 2 s (busy machine?)`); }
    if (!r) { fail(id, 'nothing found in 17 s'); continue; }
    found++; tries += r.tries;
    if (SEATS.map(s => r.hands[s].length).join() !== '13,13,13,13' || new Set(SEATS.flatMap(s => r.hands[s])).size !== 52) fail(id, 'bad deal');
    // the auction is the robots' (East and West pass when uncontested)
    const au = unc && !comp ? (() => { const a = []; while (!auctionOver(a)) { const s = auctionTurn(dealer, a); if (s === 'E' || s === 'W') a.push({ by: s, call: 'P' }); else { const b = botCall(r.hands[s], s, dealer, a, vul); a.push(b.alert ? { by: s, call: b.call, alert: b.alert } : { by: s, call: b.call }); } } return a; })()
      : robotAuction(r.hands, dealer, vul);
    const flat = x => x.map(c => [c.by, c.call, c.alert || ''].join(':')).join(' ');
    if (flat(au) !== flat(r.auction)) fail(id, 'auction differs from the robots\'');
    if (r.unc !== (unc && !comp)) fail(id, 'uncontested flag', r.unc, unc, comp);
    if (r.unc && r.auction.some(a => (a.by === 'E' || a.by === 'W') && a.call !== 'P')) fail(id, 'E-W bid when uncontested');
    const a = r.auction[r.at];
    if (!a || (a.by !== 'N' && a.by !== 'S') || !re.test(a.alert || '')) fail(id, 'convention call', a);
    if (r.auction.slice(0, r.at).some(x => (x.by === 'N' || x.by === 'S') && re.test(x.alert || ''))) fail(id, 'not the first such call');
    const key = Conv.key(r.auction, r.at);
    if (key < 0 || r.auction[key].by !== 'S' || key < r.at) fail(id, 'key call', key);
    // judging: the robots' own auction is right; a different call at the key is wrong; an earlier difference is "another way"
    const j = Conv.judge(r.auction, r.auction, key);
    if (!j.right || !j.reached) fail(id, 'robots judged wrong');
    const other = legalCalls(dealer, r.auction.slice(0, key)).find(c => c !== r.auction[key].call);
    const mine = r.auction.slice(0, key).concat({ by: 'S', call: other });
    const j2 = Conv.judge(mine, r.auction, key);
    if (j2.right || !j2.reached) fail(id, 'different call judged', j2);
    const firstS = r.auction.findIndex(x => x.by === 'S');
    if (firstS < key) {
      const alt = r.auction.slice(0, firstS).concat({ by: 'S', call: legalCalls(dealer, r.auction.slice(0, firstS)).find(c => c !== r.auction[firstS].call) });
      const j3 = Conv.judge(alt, r.auction, key); if (j3.reached || j3.right) fail(id, 'earlier difference judged', j3);
    }
    if (Conv.judge(r.auction.slice(0, key), r.auction, key).reached) fail(id, 'unfinished auction reached');
  }
  console.log(`${id.padEnd(9)} ${name.padEnd(26)} ${found}/${N} found, ${(tries / Math.max(1, found)).toFixed(0)} deals tried, ${(ms / N).toFixed(1)} ms average`);
}
times.sort((a, b) => a - b);
const med = times[times.length >> 1], p90 = times[Math.floor(times.length * 0.9)];
console.log(`find: median ${med.toFixed(1)} ms, 90th percentile ${p90.toFixed(1)} ms, max ${times[times.length - 1].toFixed(1)} ms${slow ? `, ${slow} over 2 s` : ''}`);
// cvInfo
const i = cvInfo(['SA', 'SK', 'SQ', 'S2', 'HJ', 'H5', 'H4', 'DT', 'D9', 'D2', 'C8', 'C3', 'C2']);
if (i.hcp !== 10 || i.L.S !== 4 || !i.bal || i.long !== 4 || i.short !== 3 || i.two5) fail('cvInfo', JSON.stringify(i));
const j = cvInfo(['SA', 'SK', 'SQ', 'S2', 'S3', 'HJ', 'H5', 'H4', 'H7', 'H8', 'D9', 'D2', 'C8']);
if (!j.two5 || j.bal || j.short !== 1) fail('cvInfo two-suiter', JSON.stringify(j));
if (Conv.find('nonsense', 'N', 'None')) fail('unknown id found a deal');
// r31 qa31: the key-card practice's note explains Kickback (4D/4H for a minor, about a fifth of the robots' key-card
// asks since round 30), so its deals include Kickback auctions too (it matched only "Roman Key Card": never one)
{ const kr = seededRand('kb31'); let kb = 0; for (let k = 0; k < 40 && !kb; k++) { const r = Conv.find('rkcb', 'N', 'None', { ms: 3000, rand: kr }); if (r && /^Kickback/.test(r.auction[r.at].alert || '')) kb++; } if (!kb) fail('rkcb: no Kickback auction in 40 key-card deals'); }
console.log(bad ? `${bad} problems` : 'convtest: all good');
process.exitCode = bad ? 1 : 0;
