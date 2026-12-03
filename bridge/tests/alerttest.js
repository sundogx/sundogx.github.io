// The auction box's alert marks (js/render.js alertKind, ACBL Alert Procedure, as on the system card js/card.js):
// Blackwood / RKCB and its replies are not alerted (gold outline, still explained); the system card marks Kickback and
// the hearts all-key-cards queen ask as alerts (red), and they are. Round 31: "0, 3 or 5 key cards" (the 5D reply,
// since round 27) had the red Alert outline while "1 or 4 key cards" did not. Also robot auctions: no key-card reply
// is alerted.
//   node tests/alerttest.js [deals]   (in npm test)
Object.assign(globalThis, require('../js/engine.js'));
const fs = require('fs'), path = require('path');
require('./lib/vmload.js').loadPage('bidding.js');
const B = require('../js/bots.js');
// alertKind and its tables from render.js (that file draws the page, so only these lines are taken)
const src = fs.readFileSync(path.join(__dirname, '..', 'js', 'render.js'), 'utf8');
const grab = (start, end) => { const i = src.indexOf(start); if (i < 0) throw new Error('render.js: ' + start + ' not found'); return src.slice(i, src.indexOf(end, i) + end.length); };
const alertKind = new Function([grab('const ALERT_RE', '\n'), grab('const ANNOUNCE', '\n'), grab('function alertKind', '\n}\n'), grab('function isRobotText', '\n')].join('\n') + 'return alertKind;')();
let bad = 0; const fail = (...a) => { bad++; if (bad <= 20) console.log('problem:', ...a); };
const au = line => { let s = 'N'; return line.split(' ').map(c => { const x = { call: c, by: s }; s = nextSeat(s); return x; }); };
const KC = /key cards|Kickback|Roman Key Card|queen/;
for (const [line, want] of [['1S P 2N P 3N P 4N', null], ['1S P 2N P 3N P 4N P 5C', null], ['1S P 2N P 3N P 4N P 5D', null], ['1S P 2N P 3N P 4N P 5H', null],
  ['1D P 2C P 3C P 4D', 'alert'], ['1D P 2C P 3C P 4D P 4S', null], ['1C P 1D P 3D P 4H', 'alert'], ['1H P 2D P 3D P 4S', 'alert'], ['1H P 2D P 3D P 4S P 5C', null],
  ['1H P 3H P 4N P 5H', null], ['1H P 3H P 4N P 5H P 5S', 'alert'], ['1S P 2N P 3N P 4N P 5C P 5D', null]]) {
  const a = au(line), i = a.length - 1, t = describeCall(a, i, 'None');
  if (!t || !KC.test(t)) { fail(line, 'not a key-card call:', t); continue; }
  const k = alertKind(t, a, i);
  if ((k && k.kind) !== want) fail(line, `"${t}" is marked ${k ? k.kind : 'not alerted'}, want ${want || 'not alerted'}`);
}
// Kickback's steps are written with suit symbols like the other key-card texts ("4♥ 1/4", not "4H 1/4")
for (const line of ['1D P 2C P 3C P 4D', '1C P 1D P 3D P 4H', '1H P 2D P 3D P 4S']) { const a = au(line), t = describeCall(a, a.length - 1, 'None'); if (/\b[1-7][CDHS]\b/.test(t)) fail(line, 'calls written with letters:', t); }
// robot auctions
const N = +process.argv[2] || 6000, rand = seededRand('alerttest');
let n = 0;
for (let g = 0; g < N; g++) {
  const b = 1 + g % 16, dealer = boardDealer(b), vul = boardVul(b), hands = deal(rand), a = [];
  while (!auctionOver(a) && a.length < 40) { const s = auctionTurn(dealer, a); const r = B.botCall(hands[s], s, dealer, a, vul); a.push({ call: r.call, by: s, alert: r.alert }); }
  a.forEach((x, i) => { if (x.alert && KC.test(x.alert) && /^(Roman Key Card|[0-9][^:]*key cards|Asks for the|Has the|No \w+ queen)/.test(x.alert)) { n++; const k = alertKind(x.alert, a, i); if (k) fail(a.map(y => y.call).join(' '), i, `"${x.alert}" is marked ${k.kind}`); } });
}
if (n < 50) fail('only', n, 'key-card calls in the robot auctions');
console.log(bad ? `${bad} problems` : `alerttest: ${n} key-card calls in ${N} robot auctions, none alerted; ok`);
process.exitCode = bad ? 1 : 0;
