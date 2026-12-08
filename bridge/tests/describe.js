// describeCall (js/bidding.js): every call in robot auctions gets a sensible explanation, and it never throws.
//   node tests/describe.js [boards] [auctions to print]   (also checks fixed auctions: illegal calls, calls after a key-card answer)
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
// load bidding.js as the page does (its functions as globals): describeCall is not exported for the server
require('./lib/vmload.js').loadPage('bidding.js');
// the workers' explanations (trainer.js trDescs, leadtrainer.js ltCallDescs) go into callDescriptions' cache (js/render.js),
// so they must be its readings: by the calls alone, not a robot's own alert (round 39: a judgement double's reason differed)
const { trDescs } = require('../js/trainer.js');
Object.defineProperty(globalThis, 'localStorage', { value: undefined, configurable: true, writable: true }); // leadtrainer.js reads it (try/catch); Node's own warns
require('./lib/vmload.js').loadPage('leadtrainer.js');
const pageDescs = (auction, vul) => { const c = auction.map(({ by, call }) => ({ by, call })), ms = auctionMetas(c, vul); return JSON.stringify(c.map((a, i) => ({ text: describeCall(c, i, vul, ms), alert: (ms[i] && ms[i].alert) || null }))); };
let judged = 0;
const N = +process.argv[2] || 1000, SHOW = +process.argv[3] || 0;
let calls = 0, problems = 0;
const bad = (...a) => { problems++; if (problems <= 20) console.log('problem:', ...a); };
const shown = [], seen = new Set();
for (let g = 0; g < N; g++) {
  const n = g + 1, dealer = boardDealer(n), vul = boardVul(n), hands = deal(), auction = [];
  while (!auctionOver(auction) && auction.length < 40) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push({ call: r.call, by: s, alert: r.alert }); }
  const line = auction.map(x => x.call).join(' ');
  if (auction.some(x => x.alert && /^Penalty: expects to beat \d/.test(x.alert))) judged++;
  const pd = pageDescs(auction, vul);
  if (JSON.stringify(trDescs(auction, vul)) !== pd) bad('trDescs differs from callDescriptions', line);
  if (JSON.stringify(ltCallDescs(auction, vul)) !== pd) bad('ltCallDescs differs from callDescriptions', line);
  let d;
  try { d = describeAuction(auction, vul); } catch (e) { bad('throws', line, e.message); continue; }
  auction.forEach((a, i) => {
    if (describeCall(auction, i, vul) !== d[i]) bad('describeCall differs from describeAuction', line, i);
    if (a.call === 'P') return;
    calls++;
    if (!d[i]) bad('no explanation', line, i);
    else if (/undefined|NaN|null|\b0-37\b|37\+/.test(d[i])) bad('garbled', line, i, d[i]);
    if (a.alert && d[i] && !d[i].startsWith(a.alert)) bad('does not start with the alert', line, i, d[i]);
  });
  const key = auction.filter(x => x.call !== 'P').map(x => x.call).join(' ');
  if (shown.length < SHOW && !seen.has(key) && g % 5 === 0) { seen.add(key); shown.push(`#${n} dealer ${dealer}, ${vul}\n` + auction.map((a, i) => `  ${a.by} ${a.call.padEnd(3)} ${d[i] || ''}`).join('\n')); }
}
for (const x of [null, undefined, [], [{}], [{ call: '1S' }], [{ call: 'ZZ', by: 'N' }], [{ call: 'P', by: 'N' }]]) {
  try { describeCall(x, 0, 'None'); describeAuction(x || [], 'None'); } catch (e) { bad('throws on bad input', JSON.stringify(x), e.message); }
}
// Fixed auctions (dealer North). Round 34 (above34): illegal calls say so. Round 34 (kb6x): a human's call above five
// of the trump suit after a key-card answer (RKCB or Kickback) is a specific king ask or to play.
const SEAT4 = ['N', 'E', 'S', 'W'];
const FIXED = [
  ['1S P 1H', /^Illegal call: not higher than 1♠$/],
  ['1S P 1S', /^Illegal call: not higher than 1♠$/],
  ['1S P X', /^Illegal call$/], // a double of partner's bid
  ['1S X X', /^Illegal call$/], // a double of a double
  ['1S P 2S X', /^Takeout double/], // (legal: doubles the opponents)
  ['1S P P XX', /^Illegal call$/], // a redouble with no double
  ['1S X P XX', /^Illegal call$/], // a redouble of our own side's double
  ['1S X XX', /^Redouble/], // (legal)
  ['X', /^Illegal call$/], ['XX', /^Illegal call$/],
  // RKCB, hearts: 5C answer
  ['1H P 4N P 5C P 5S', /^Asks for the spades king .*7♥ with it, else 6♥$/],
  ['1H P 4N P 5C P 6C', /^To play: slam in clubs or hearts; partner passes with 3\+ clubs, else bids 6♥$/],
  ['1H P 4N P 5C P 6S', /^To play: small slam in spades$/],
  ['1H P 4N P 5C P 6N', /^To play: small slam in notrump/],
  ['1H P 4N P 5C P 7N', /^To play: grand slam in notrump/],
  ['1H P 4N P 5C P 7S', /^To play: grand slam in spades$/],
  ['1S P 4N P 5C P 6H', /^To play: slam in hearts or spades; partner passes with 3\+ hearts, else bids 6♠$/],
  // Kickback for diamonds (4H asks): answers 4S, 4NT
  ['1D P 2D P 4H P 4N P 5H', /^Asks for the hearts king .*7♦ with it, else 6♦$/],
  ['1D P 2D P 4H P 4S P 5H', /^Asks for the hearts king/],
  ['1D P 2D P 4H P 4N P 6C', /^To play: slam in clubs or diamonds; partner passes with 3\+ clubs, else bids 6♦$/],
  ['1D P 2D P 4H P 4N P 6H', /^To play: small slam in hearts$/],
  ['1D P 2D P 4H P 4N P 6N', /^To play: small slam in notrump/],
];
for (const [line, re] of FIXED) {
  const auc = line.split(' ').map((c, k) => ({ call: c, by: SEAT4[k % 4] })), i = auc.length - 1;
  let d; try { d = describeCall(auc, i, 'None'); } catch (e) { d = 'throws ' + e.message; }
  if (!re.test(d || '')) bad('fixed auction', line, JSON.stringify(d), 'wanted', String(re));
}
if (shown.length) console.log(shown.join('\n'));
console.log(`describe: ${N} auctions (${judged} with a judgement double), ${calls} robot calls, ${FIXED.length} fixed auctions, ${problems} problems`);
if (problems) process.exit(1);
