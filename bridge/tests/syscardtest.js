// The system card (js/card.js SYSCARD) and the Convention practice notes (js/conventions.js CONVS) are written by hand.
// This checks each mechanically checkable claim on them against the robots' system in js/bidding.js:
// - meaning checks: the auction's last call as the system reads it (auctionMetas: points lo-hi, suit lengths, forcing,
//   alert text), via describeCall too;
// - robot checks: random hands for the seat to call (its own earlier calls must be its robot calls); every hand on which
//   the robot makes the call must fit what the card says (points, lengths, or a custom test).
// Each claim names the card / note text it backs (an exact substring): edit that text and the test asks you to re-check.
// Claims marked `known` are where the robots' system itself looks wrong (bidding.js); they print and do not fail.
//   node tests/syscardtest.js [hands per robot check]   (default 4000; in npm test)
Object.assign(globalThis, require('../js/engine.js'));
const { loadPage } = require('./lib/vmload.js');
loadPage('bidding.js'); loadPage('conventions.js');
globalThis.document = globalThis.document || { addEventListener() { } }; // card.js adds a click listener at load
loadPage('card.js');
const N = +process.argv[2] || 4000;
const rand = seededRand('syscardtest');
const SEATS4 = ['N', 'E', 'S', 'W'];
const mk = spec => spec ? spec.split(' ').map((c, i) => ({ by: SEATS4[i % 4], call: c })) : [];
const CARD = [], NOTES = {};
for (const [, items] of SYSCARD) for (const it of items) CARD.push(it[0]);
for (const c of CONVS) NOTES[c[0]] = c[5];
let bad = 0, checks = 0, known = 0;
const fail = (...a) => { bad++; console.log('MISMATCH:', ...a); };
// the claim's text must be on the card (src 'card') or in convention src's note
function onCard(src, text) {
  const ok = src === 'card' ? CARD.some(t => t.includes(text)) : (NOTES[src] || '').includes(text);
  if (!ok) fail(`[${src}] text not found (card edited? re-check the claim): "${text}"`);
  return ok;
}

// ---- meaning checks: [src, text, auction, expected] ----
// expected: lo, hi (points), mn / mx (suit lengths), f (0, 1 forcing, 2 game forcing), bal, inv, alert (regex), desc (regex on describeCall)
const M = (src, text, spec, exp, k) => ({ src, text, spec, exp, known: k });
const MEAN = [
  // Openings
  M('card', '1{H} / 1{S}: five cards', '1S', { mn: { S: 5 }, hi: 21 }),
  M('card', '1{H} / 1{S}: five cards', '1H', { mn: { H: 5 }, hi: 21 }),
  M('card', '1{H} / 1{S}: five cards, 12-21, or 10-11 by the rule of 20', '1S', { lo: 10 }, 'the opening reads 11+ (bidding.js openingTable MM(11, 21)) but 10-point rule-of-20 hands open in first and second seat; kept: reading them 10+ measured -1809 ± 571 IMPs / 300,000 deals DD (r29 sysfix29 op10)'),
  M('card', '1{H} / 1{S}: five cards, 12-21, or 10-11 by the rule of 20 (third seat: 11, or 10 by the rule of 19; fourth seat: 11+', 'P P P 1H', { lo: 11 }),
  M('card', '1{D}: 4+ (3 only with 4-4-3-2)', '1D', { mn: { D: 3 }, mx: { H: 4, S: 4 } }),
  M('card', '1{C}: 3+', '1C', { mn: { C: 3 } }),
  M('card', '1NT: 15-17 balanced', '1N', { lo: 15, hi: 17, bal: true }),
  M('card', '2NT: 20-21 balanced', '2N', { lo: 20, hi: 21, bal: true }),
  M('card', '2{C}: strong, artificial, 22+ or 9+ tricks', '2C', { f: 1, lo: 19, alert: /22\+ points or 9\+ playing tricks/ }),
  M('card', '2{D} waiting', '2C P 2D', { alert: /Waiting/ }),
  M('card', '2NT rebid 22-24', '2C P 2D P 2N', { lo: 22, hi: 24 }),
  M('card', '3NT 25-27', '2C P 2D P 3N', { lo: 25, hi: 27 }),
  M('card', 'the cheapest NT: balanced 22-27', '2C P 2S P 2N', { lo: 22, hi: 27 }),
  M('card', '3{C} second negative over a major rebid', '2C P 2D P 2H P 3C', { alert: /Second negative/ }),
  M('card', '2{D} / 2{H} / 2{S}: weak, 6 cards, 5-10', '2D', { lo: 5, hi: 10, mn: { D: 6 }, alert: /^Weak two/ }),
  M('card', '2{D} / 2{H} / 2{S}: weak, 6 cards, 5-10', '2H', { lo: 5, hi: 10, mn: { H: 6 } }),
  M('card', '2{D} / 2{H} / 2{S}: weak, 6 cards, 5-10', '2S', { lo: 5, hi: 10, mn: { S: 6 } }),
  M('card', '2NT asks for a feature', '2H P 2N', { f: 1, alert: /^Feature ask/ }),
  M('card', '3-level: 7 cards (3{C} also a good six', '3D', { mn: { D: 7 } }),
  M('card', '3-level: 7 cards (3{C} also a good six', '3C', { mn: { C: 6 } }),
  M('card', '4{H} / 4{S}: 8 cards', '4H', { mn: { H: 8 } }),
  M('card', '4{H} / 4{S}: 8 cards', '4S', { mn: { S: 8 } }),
  // 1NT and 2NT
  M('card', '2{C} Stayman', '1N P 2C', { alert: /^Stayman/ }),
  M('card', '2{H} may hold four spades too', '1N P 2C P 2H', { mn: { H: 4 } }),
  M('card', '2{S} denies four hearts', '1N P 2C P 2S', { mn: { S: 4 }, mx: { H: 3 } }),
  M('card', '2{H} / 2{S} over 2{D} = 5-4 invitational', '1N P 2C P 2D P 2H', { mn: { H: 5 }, inv: true }),
  M('card', '2{H} / 2{S} over 2{D} = 5-4 invitational', '1N P 2C P 2D P 2S', { mn: { S: 5 }, inv: true }),
  M('card', 'Smolen: 1NT-2{C}-2{D}-3{H} / 3{S} shows four there and five in the other major, game forcing', '1N P 2C P 2D P 3H', { mn: { H: 4, S: 5 }, f: 2, alert: /^Smolen/ }),
  M('card', 'Smolen: 1NT-2{C}-2{D}-3{H} / 3{S} shows four there and five in the other major, game forcing', '1N P 2C P 2D P 3S', { mn: { S: 4, H: 5 }, f: 2 }),
  M('card', '4NT without a fit is quantitative (16)', '1N P 2C P 2H P 4N', { lo: 16, hi: 16, mx: { H: 3 }, alert: /^Quantitative/ }),
  M('card', '4NT without a fit is quantitative (16)', '1N P 2C P 2S P 4N', { lo: 16, hi: 16, mx: { S: 3 }, alert: /^Quantitative/ }),
  M('card', 'the other major at the three level is a slam try with a fit', '1N P 2C P 2H P 3S', { mn: { H: 4 }, f: 1, alert: /^Slam try/ }),
  M('card', 'the other major at the three level is a slam try with a fit', '1N P 2C P 2S P 3H', { mn: { S: 4 }, f: 1, alert: /^Slam try/ }),
  M('card', 'opener bids four of the agreed major, then 4NT asks for key cards', '1N P 2C P 2H P 3S P 4H P 4N', { alert: /^Roman Key Card Blackwood \(1430\) for hearts/ }),
  M('card', '2{D} / 2{H}: Jacoby transfers', '1N P 2D', { mn: { H: 5 }, f: 1, alert: /^Transfer/ }),
  M('card', '2{D} / 2{H}: Jacoby transfers', '1N P 2H', { mn: { S: 5 }, f: 1, alert: /^Transfer/ }),
  M('card', 'with a super-accept (four trumps and a maximum)', '1N P 2H P 3S', { lo: 17, mn: { S: 4 }, alert: /^Super-accept/ }),
  M('card', '2{S}: transfer to clubs (weak minor; bid 3{D} next to play diamonds)', '1N P 2S', { hi: 6, alert: /^Transfer to 3♣/ }),
  M('card', '2{S}: transfer to clubs (weak minor; bid 3{D} next to play diamonds)', '1N P 2S P 3C P 3D', { mn: { D: 6 } }),
  M('card', '2NT: invitational, 8 (3NT with 9+)', '1N P 2N', { lo: 8, hi: 8, inv: true }),
  M('card', '1{S}-1NT-3{H}: 4+ hearts, 17+, game forcing', '1S P 1N P 3H', { lo: 17, f: 2, mn: { H: 4 } }),
  M('card', 'a new major at the four level is to play (six cards, 12+)', '2D P 4S', { lo: 12, mn: { S: 6 } }),
  M('card', 'three of the major invites with 11-12 support points', '1D P 1S P 2S P 3S', { lo: 11, hi: 12, inv: true }),
  M('card', 'four of the major 13+', '1C P 1H P 2H P 4H', { lo: 13 }),
  M('card', '4{D} / 4{H}: Texas transfers', '1N P 4D', { mn: { H: 6 }, alert: /^Texas/ }),
  M('card', '4{D} / 4{H}: Texas transfers', '1N P 4H', { mn: { S: 6 }, alert: /^Texas/ }),
  M('card', '4NT: quantitative, 16-17', '1N P 4N', { lo: 16, hi: 17, alert: /^Quantitative/ }),
  M('card', 'also after a transfer (1NT-2{D}-2{H}-4NT, a 5-card suit)', '1N P 2D P 2H P 4N', { mn: { H: 5 }, alert: /^Quantitative/ }),
  M('card', 'Texas, then 4NT: Roman Key Card Blackwood in the major', '1N P 4H P 4S P 4N', { alert: /^Roman Key Card Blackwood \(1430\) for spades/ }),
  M('card', 'The same over 2NT', '2N P 3C', { alert: /^Stayman/ }),
  M('card', 'The same over 2NT', '2N P 3D', { mn: { H: 5 }, alert: /^Transfer/ }),
  M('card', 'The same over 2NT', '2N P 3H', { mn: { S: 5 }, alert: /^Transfer/ }),
  M('card', 'The same over 2NT', '2N P 4H', { mn: { S: 6 }, alert: /^Texas/ }),
  M('card', 'The same over 2NT', '2N P 4N', { alert: /^Quantitative/ }),
  M('card', '(no minor transfer: 3{S} is natural)', '2N P 3S', { mn: { S: 5 } }),
  M('card', 'over 2{C}-2{D}-2NT one level higher', '2C P 2D P 2N P 3C', { alert: /^Stayman/ }),
  M('card', 'over 2{C}-2{D}-2NT one level higher', '2C P 2D P 2N P 3D', { mn: { H: 5 }, alert: /^Transfer/ }),
  M('card', 'over our 1NT overcall (15-18)', '1D 1N', { lo: 15, hi: 18 }),
  M('card', 'over our 1NT overcall (15-18)', '1D 1N P 2C', { alert: /^Stayman/ }),
  M('card', 'over our 1NT overcall (15-18)', '1D 1N P 2H', { mn: { S: 5 }, alert: /^Transfer/ }),
  M('card', 'over our 1NT overcall (15-18)', '1D 1N P 3H', { mn: { H: 5 }, f: 2, desc: /game forcing/ }),
  M('card', 'over our 1NT overcall (15-18)', '1D 1N P 3S', { mn: { S: 5 }, f: 2, desc: /game forcing/ }),
  M('card', 'over our 1NT overcall (15-18)', '1H 1N P 3H', { f: 1, alert: /^Cue bid/ }),
  M('card', 'They overcall our 1NT at the two level: lebensohl. 2-level suit to play', '1N 2S 3C', { f: 2, mn: { C: 5 } }),
  M('card', 'X penalty, 2NT relays to 3{C}', '1N 2S X', { alert: /^Penalty/ }),
  M('card', 'X penalty, 2NT relays to 3{C}', '1N 2S 2N', { f: 1, alert: /^Lebensohl: asks for 3♣/ }),
  M('card', 'cue bid and 3NT directly deny a stopper', '1N 2S 3S', { desc: /no spades stopper/ }),
  M('card', 'cue bid and 3NT directly deny a stopper', '1N 2S 3N', { desc: /no spades stopper/ }),
  // Responses
  M('card', '1{H} / 1{S}-1NT: forcing one round, 6-12', '1S P 1N', { lo: 6, hi: 12, f: 1 }),
  M('card', '1{H} / 1{S}-1NT: forcing one round, 6-12', '1H P 1N', { lo: 6, hi: 12, f: 1 }),
  M('card', '(not forcing by a passed hand)', 'P P 1S P 1N', { f: 0 }),
  M('card', 'New suit at the two level: game forcing, 12+', '1S P 2C', { lo: 12, f: 2, alert: /^Two over one/ }),
  M('card', 'New suit at the two level: game forcing, 12+', '1H P 2D', { lo: 12, f: 2 }),
  M('card', '1{S}-2{H} shows five', '1S P 2H', { lo: 12, f: 2, mn: { H: 5 } }),
  M('card', "Opener's notrump rebid after a 2/1: 2NT 11-14, 3NT 18-21", '1S P 2C P 2N', { lo: 11, hi: 14 }),
  M('card', "Opener's notrump rebid after a 2/1: 2NT 11-14, 3NT 18-21", '1S P 2C P 3N', { lo: 18, hi: 21 }),
  M('card', "Opener's notrump rebid after a 2/1: 2NT 11-14, 3NT 18-21", '1H P 2D P 3N', { lo: 18, hi: 21, desc: /18-21 points/ }),
  M('card', 'not by a passed hand: its new suit at the two level shows 9-11 and six cards, not forcing', 'P P 1S P 2C', { f: 0, lo: 9, hi: 11, mn: { C: 6 }, desc: /^(?!Two over one: game forcing)/ }),
  M('card', 'not by a passed hand: its new suit at the two level shows 9-11 and six cards, not forcing', 'P P 1H P 2D', { f: 0, lo: 9, hi: 11, mn: { D: 6 }, desc: /^(?!Two over one: game forcing)/ }),
  M('card', 'A jump shift is read as 17+, game forcing', '1S P 3H', { lo: 17, f: 2, mn: { H: 5 } }),
  M('card', 'three of the major: limit raise (8-12 HCP), 4 trumps', '1H P 3H', { lo: 8, hi: 12, mn: { H: 4 }, inv: true }),
  M('card', 'Jacoby 2NT: 4+ trumps, game forcing', '1S P 2N', { mn: { S: 4 }, f: 2, alert: /^Jacoby 2NT/ }),
  M('card', 'Opener: 3 of a new suit = singleton or void', '1S P 2N P 3C', { mx: { C: 1 } }),
  M('card', '3M 17+', '1S P 2N P 3S', { lo: 17 }),
  M('card', '3NT 14-16', '1S P 2N P 3N', { lo: 14, hi: 16 }),
  M('card', '4M minimum', '1S P 2N P 4S', { desc: /^Minimum/ }),
  ...[['1H', '3S', 'H', 'S'], ['1H', '4C', 'H', 'C'], ['1H', '4D', 'H', 'D'], ['1S', '4C', 'S', 'C'], ['1S', '4D', 'S', 'D'], ['1S', '4H', 'S', 'H']].map(([o, c, t, s]) =>
    M('card', 'Splinters: double jumps (1{H}-3{S} / 4{C} / 4{D}, 1{S}-4{C} / 4{D} / 4{H}): 4+ trumps, game values (11-15), a singleton or void', `${o} P ${c}`, { lo: 11, hi: 15, mn: { [t]: 4 }, mx: { [s]: 1 }, f: 2, alert: /^Splinter/ })),
  M('card', 'majors up the line', '1D P 1H', { mn: { H: 4 }, f: 1 }),
  M('card', '1{D}-2{C} game forcing', '1D P 2C', { f: 2 }),
  M('card', 'raises 6-10 and limit (10-12), five clubs over 1{C}', '1D P 2D', { lo: 6, hi: 10, mn: { D: 4 } }),
  M('card', 'raises 6-10 and limit (10-12), five clubs over 1{C}', '1D P 3D', { lo: 10, hi: 12, inv: true }),
  M('card', 'raises 6-10 and limit (10-12), five clubs over 1{C}', '1C P 2C', { lo: 6, hi: 10, mn: { C: 5 } }),
  M('card', 'raises 6-10 and limit (10-12), five clubs over 1{C}', '1C P 3C', { lo: 10, hi: 12, mn: { C: 5 } }),
  M('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1D P 1N', { lo: 6, hi: 10 }),
  M('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1D P 2N', { lo: 11, hi: 12 }),
  M('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1D P 3N', { lo: 13, hi: 15 }),
  M('card', 'Opener rebids: 1NT 11-14', '1D P 1S P 1N', { lo: 11, hi: 14 }),
  M('card', '2NT 18-19', '1D P 1S P 2N', { lo: 18, hi: 19 }),
  M('card', 'reverses 16+ forcing one round', '1D P 1S P 2H', { lo: 16, f: 1 }),
  M('card', 'jump shift game forcing', '1C P 1H P 2S', { f: 2 }),
  M('card', 'jump shift game forcing', '1C P 1H P 2S', { desc: /^Jump shift: 18\+/, lo: 18 }),
  M('card', 'New minor forcing after 1x-1y-1NT', '1C P 1H P 1N P 2D', { f: 1, alert: /^New minor forcing/ }),
  M('card', 'elsewhere the fourth suit is artificial and game forcing', '1C P 1H P 1S P 2D', { f: 2, alert: /^Fourth suit forcing/ }),
  // Competitive bidding
  M('card', 'Overcalls: 1-level 8-17, five cards', '1C 1S', { lo: 8, hi: 17, mn: { S: 5 } }),
  M('card', '2-level 10-17, a good suit', '1S 2C', { lo: 10, hi: 17, mn: { C: 5 } }),
  M('card', 'Weak jump overcalls: 5-10, six cards at the two level', '1C 2S', { lo: 5, hi: 10, mn: { S: 6 }, alert: /^Weak jump overcall/ }),
  M('card', 'seven at the three level (a good six-card minor when not vulnerable)', '1S 3C', { mn: { C: 6 }, alert: /^Weak jump overcall/ }),
  M('card', '1NT overcall: 15-18 (11-15 balancing)', '1D 1N', { lo: 15, hi: 18 }),
  M('card', '1NT overcall: 15-18 (11-15 balancing)', '1D P P 1N', { lo: 11, hi: 15 }),
  M('card', 'Michaels cue bid: both majors over a minor', '1C 2C', { mn: { H: 5, S: 5 }, lo: 7, alert: /^Michaels/ }),
  M('card', 'Michaels cue bid: both majors over a minor', '1D 2D', { mn: { H: 5, S: 5 }, alert: /^Michaels/ }),
  M('card', 'other major and a minor over a major (2NT asks)', '1H 2H', { mn: { S: 5 }, alert: /^Michaels: 5\+ spades and a 5\+ card minor/ }),
  M('card', 'other major and a minor over a major (2NT asks)', '1H 2H P 2N', { alert: /Asks for the Michaels bidder's minor/ }),
  M('card', 'Unusual 2NT: the two lowest unbid suits, 5-5', '1S 2N', { lo: 7, mn: { C: 5, D: 5 }, alert: /^Unusual 2NT/ }),
  M('card', 'Unusual 2NT: the two lowest unbid suits, 5-5', '1C 2N', { mn: { D: 5, H: 5 } }),
  M('card', 'Takeout doubles; advancer\'s cue bid 12+, jumps 9-12', '1D X', { alert: /^Takeout double/ }),
  M('card', 'Takeout doubles; advancer\'s cue bid 12+, jumps 9-12', '1D X P 2D', { lo: 12, f: 1 }),
  M('card', 'Takeout doubles; advancer\'s cue bid 12+, jumps 9-12', '1D X P 2S', { lo: 9, hi: 12 }),
  M('card', 'a limit raise or better (a major: 3+ trumps, 10+ counting shortness, 13+ at the three level; a minor: 4+, 11+)', '1H 1S 2S', { mn: { H: 3 }, f: 1, alert: /limit raise or better \(10\+ points counting shortness\)/ }),
  M('card', 'a limit raise or better (a major: 3+ trumps, 10+ counting shortness, 13+ at the three level; a minor: 4+, 11+)', '1H 2C 3C', { mn: { H: 3 }, alert: /limit raise or better \(13\+ points counting shortness\)/ }),
  M('card', 'a limit raise or better (a major: 3+ trumps, 10+ counting shortness, 13+ at the three level; a minor: 4+, 11+)', '1D 2C 3C', { lo: 11, mn: { D: 4 }, alert: /^Cue bid: diamonds support, limit raise/ }),
  M('card', 'Cue bid of their suit by partner of the opener or of the overcaller', '1C 1S P 2C', { mn: { S: 3 }, alert: /^Cue bid: 3\+ spades, limit raise/ }),
  M('card', 'Negative doubles through 3{S}', '1C 1S X', { mn: { H: 4 }, alert: /^Negative double/ }),
  M('card', 'Negative doubles through 3{S}', '1C 3S X', { alert: /^Negative double/ }),
  M('card', 'Negative doubles through 3{S}', '1S 4H X', { alert: /^Penalty/ }),
  M('card', 'with four of opener\'s minor and no four-card major, raise instead', '1C 1S 2C', { hi: 10, mn: { C: 4 } }),
  M('card', 'with four of opener\'s minor and no four-card major, raise instead', '1D 1H 2D', { hi: 10, mn: { D: 4 } }),
  M('card', 'Over their takeout double: XX 10+', '1H X XX', { lo: 10 }),
  M('card', 'Jordan 2NT limit raise or better', '1H X 2N', { mn: { H: 4 }, alert: /^Jordan 2NT/ }),
  M('card', 'jump raise preemptive', '1H X 3H', { hi: 9, desc: /^Preemptive/ }),
  M('card', 'opener\'s X / XX = exactly 3-card support', '1C P 1H 1S X', { mn: { H: 3 }, mx: { H: 3 }, alert: /^Support double/ }),
  M('card', 'opener\'s X / XX = exactly 3-card support', '1C P 1H X XX', { mn: { H: 3 }, mx: { H: 3 }, alert: /^Support redouble/ }),
  M('card', 'their call up to 2{H}', '1C P 1S 2H X', { mn: { S: 3 }, mx: { S: 3 }, alert: /^Support double/ }),
  M('card', 'Responsive doubles after partner\'s takeout double or overcall and their raise', '1H X 2H X', { alert: /^Responsive double/ }),
  M('card', 'Responsive doubles after partner\'s takeout double or overcall and their raise', '1H 2D 2H X', { alert: /^Responsive double/ }),
  M('card', 'Lebensohl after partner doubles their weak two: 2NT weak (0-5), relays to 3{C}; a three-level suit 6-11', '2S X P 2N', { lo: 0, hi: 5, f: 1, alert: /^Lebensohl/ }),
  M('card', 'Lebensohl after partner doubles their weak two: 2NT weak (0-5), relays to 3{C}; a three-level suit 6-11', '2S X P 3H', { lo: 6, hi: 11 }),
  M('card', 'Lebensohl after partner doubles their weak two: 2NT weak (0-5), relays to 3{C}; a three-level suit 6-11', '2S X P 3C', { lo: 6, hi: 11 }),
  M('card', 'Over their strong 2{C}: suit overcalls preemptive, double shows clubs', '2C X', { mn: { C: 5 } }),
  M('card', 'Over their strong 2{C}: suit overcalls preemptive, double shows clubs', '2C 2H', { alert: /preemptive/ }),
  M('card', 'Their 1NT doubled by partner: penalty', '1N X', { alert: /^Penalty/ }),
  // Slams
  M('card', 'Roman Key Card Blackwood 1430: 5{C} 1/4', '1S P 2N P 3N P 4N P 5C', { alert: /^1 or 4 key cards/ }),
  M('card', 'partner with 4 key cards bids six', '1S P 2N P 3N P 4N P 5C P 5S P 6S', { alert: /^4 key cards \(the 1-or-4 answer was 4\)/ }),
  M('card', 'partner with 4 key cards bids six', '1D P 2C P 3C P 4D P 4H P 5C P 6C', { alert: /^4 key cards \(the 1-or-4 answer was 4\)/ }),
  M('card', 'partner with 4 key cards bids six', '1H P 2N P 3N P 4N P 5C P 5H P 6H', { alert: /^4 key cards \(the 1-or-4 answer was 4\)/ }),
  M('card', '4NT, when it is not the queen ask, is to play', '1D P 2C P 3C P 4D P 4H P 4N', { alert: /^To play: two or more key cards are missing/ }), // r33 kick33 (kb4n): a human's 4NT, not a new key-card ask
  M('card', 'another suit bid below five of the trump suit is to play', '1C P 1D P 3D P 4H P 4S P 5C', { alert: /^To play: two or more key cards are missing; partner passes with 3\+ clubs, else bids 5♦ \(with 4 key cards/ }), // r34 kb34 (kb5x): a human's 5C over the diamond Kickback 1-or-4 step
  M('card', 'another suit bid below five of the trump suit is to play', '1S P 2N P 3S P 4N P 5C P 5H', { alert: /^To play: two or more key cards are missing; partner passes with 3\+ hearts/ }), // r34 kb34 (kb5x): spade RKCB, 5H is not the queen ask (5D is)
  M('card', 'five of a new suit asks for its king (partner bids seven of the trump suit with it, else six)', '1C P 1D P 3D P 4H P 4S P 5H', { f: 1, alert: /^Asks for the hearts king \(all key cards and the diamonds queen are held\): partner bids 7♦ with it, else 6♦/ }), // r34 above34 (kb6x): Kickback diamonds; before, read as natural hearts
  M('card', 'five of a new suit asks for its king', '1C P 1D P 3D P 4H P 4S P 5H P 7D', { alert: /^Has the hearts king/ }),
  M('card', 'six of a lower suit is to play (partner passes with 3+, else six of the trump suit)', '1S P 2N P 3S P 4N P 5C P 6C', { alert: /^To play: slam in clubs or spades; partner passes with 3\+ clubs, else bids 6♠/ }), // r34 above34 (kb6x)
  M('card', 'six of a lower suit is to play (partner passes with 3+, else six of the trump suit)', '1S P 2N P 3S P 4N P 5C P 6C P 6S', { mx: { C: 2 }, alert: /^Back to spades: at most two clubs/ }),
  M('card', '6NT, 7NT, six of a higher suit and seven of another suit are to play', '1S P 2N P 3S P 4N P 5C P 6N', { alert: /^To play: small slam in notrump/ }),
  M('card', '6NT, 7NT, six of a higher suit and seven of another suit are to play', '1D P 2C P 3C P 4D P 4H P 6D', { alert: /^To play: small slam in diamonds/ }), // Kickback clubs
  M('card', '6NT, 7NT, six of a higher suit and seven of another suit are to play', '1S P 2N P 3S P 4N P 5C P 7H', { alert: /^To play: grand slam in hearts/ }),
  M('card', '6NT, 7NT, six of a higher suit and seven of another suit are to play', '1H P 3H P 4N P 5D P 7N', { alert: /^To play: grand slam in notrump/ }),
  M('card', 'partner passes with 3+ cards in it, else bids five of the trump suit', '1C P 1D P 3D P 4H P 4S P 5C P 5D', { alert: /^Back to diamonds: at most two clubs/ }),
  M('card', 'six with 4 key cards over the 1-or-4 answer', '1S P 2N P 3S P 4N P 5C P 5H P 6S', { alert: /^4 key cards \(the 1-or-4 answer was 4\)/ }),
  M('card', 'partner with 4 key cards bids six', '1D P 2C P 3C P 4D P 4H P 4N P 6C', { alert: /^4 key cards \(the 1-or-4 answer was 4\)/ }),
  M('card', 'the next step asks for the queen', '1D P 2C P 3C P 4D P 4S P 4N', { alert: /^Asks for the clubs queen/ }),
  M('card', 'Kickback for a minor', '1D P 2C P 3C P 4D', { alert: /^Kickback \(1430\) for clubs/ }),
  M('card', 'the asker with one key card signs off in five of the trump suit', '1S P 2N P 3N P 4N P 5C P 5S', { alert: /^Signoff: two or more key cards are missing if partner has 1/ }),
  M('card', 'the asker with one key card signs off in five of the trump suit', '1D P 2C P 3C P 4D P 4H P 5C', { alert: /^Signoff: two or more key cards are missing if partner has 1/ }),
  M('card', 'the asker bids the slam only with all key cards, else defends', '1S P 2N P 3S P 4N 5D P P X', { alert: /^Penalty: a key card is missing/ }),
  M('card', 'the asker bids the slam only with all key cards, else defends', '1S P 2N P 3S P 4N 5D X P P', { alert: /^Leaves the double in: a key card is missing/ }),
  M('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1S P 2N P 3S P 4N 5D X', { alert: /^DEPO over their bid: 0, 2 or 4 key cards/ }),
  M('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1S P 2N P 3S P 4N 5D P', { alert: /^DEPO over their bid: 1, 3 or 5 key cards/ }),
  M('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1D P 2C P 3C P 4D 4S X', { alert: /^DEPO over their bid: 0, 2 or 4 key cards/ }), // r32 depo37: over Kickback too, below five
  M('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1D P 2C P 3C P 4D 4H P', { alert: /^DEPO over their bid: 1, 3 or 5 key cards/ }),
  M('card', 'over a double the answers are unchanged', '1H P 1S P 2C P 4D X 4H', { alert: /^1 or 4 key cards/ }),
  M('card', 'over a double the answers are unchanged', '1H P 2C P 3H P 4N X 5C', { alert: /^1 or 4 key cards/ }),
  M('card', 'For diamonds when 4{H} is not available, 4{S} is Kickback', '1H P 2D P 3D P 4S', { f: 1, alert: /^Kickback \(1430\) for diamonds: .*5♦ 2/ }),
  M('card', 'For diamonds when 4{H} is not available, 4{S} is Kickback', '1H P 2D P 3D P 4S P 5D', { alert: /^2 key cards/ }),
  M('card', 'With hearts as trumps, 5{H} shows 2 key cards with or without the queen', '1H P 3H P 4N P 5H', { alert: /^2 key cards \(the queen not shown\)/ }),
  M('card', 'holding all key cards, 5{S} then asks for the queen: 5NT with it, 6{H} without', '1H P 3H P 4N P 5H P 5S', { f: 1, alert: /asks for the hearts queen/ }),
  M('card', 'holding all key cards, 5{S} then asks for the queen: 5NT with it, 6{H} without', '1H P 3H P 4N P 5H P 5S P 5N', { alert: /^Has the hearts queen/ }),
  M('card', 'Kickback for a minor', '1S P 2D P 3D P 4H', { alert: /^Kickback \(1430\) for diamonds/ }),
  M('card', 'Answers by steps: 1/4, 0/3/5, 2 no queen, 2 with it', '1D P 2C P 3C P 4D P 4H', { alert: /^1 or 4 key cards/ }),
  M('card', 'Answers by steps: 1/4, 0/3/5, 2 no queen, 2 with it', '1D P 2C P 3C P 4D P 4N', { alert: /^2 key cards without the clubs queen/ }),
  M('card', 'the next step asks for the queen', '1D P 2C P 3C P 4D P 4S P 4N', { alert: /^Asks for the clubs queen/ }),
  M('card', '4{H} not when we have bid hearts', '1H P 2D P 3D P 4H', { alert: null }),
  M('card', '5{D} 0/3/5', '1S P 2N P 3N P 4N P 5D', { alert: /^0, 3 or 5 key cards/ }),
  M('card', '5{H} 2 no queen', '1S P 2N P 3N P 4N P 5H', { alert: /^2 key cards without/ }),
  M('card', '5{S} 2 with it', '1S P 2N P 3N P 4N P 5S', { alert: /^2 key cards with the/ }),
  M('card', 'With hearts trumps, 4{S} has no step: with the control partner shows key cards at once (4NT 1/4, 5{C} 0/3/5, 5{D} 2), without it 5{H}', '1N P 4D P 4H P 4S', { alert: /^Asks for a control in spades .*\(4NT 1\/4, 5♣ 0\/3\/5, 5♦ 2\), without one 5♥/ }),
  M('card', 'With hearts trumps, 4{S} has no step: with the control partner shows key cards at once (4NT 1/4, 5{C} 0/3/5, 5{D} 2), without it 5{H}', '1N P 4D P 4H P 4S P 4N', { alert: /^Control in spades .* and 1 or 4 key cards/ }),
  M('card', 'With hearts trumps, 4{S} has no step: with the control partner shows key cards at once (4NT 1/4, 5{C} 0/3/5, 5{D} 2), without it 5{H}', '1N P 4D P 4H P 4S P 5C', { alert: /^Control in spades .* and 0, 3 or 5 key cards/ }),
  M('card', 'With hearts trumps, 4{S} has no step: with the control partner shows key cards at once (4NT 1/4, 5{C} 0/3/5, 5{D} 2), without it 5{H}', '1N P 4D P 4H P 4S P 5D', { alert: /^Control in spades .* and 2 key cards/ }),
  M('card', 'With hearts trumps, 4{S} has no step: with the control partner shows key cards at once (4NT 1/4, 5{C} 0/3/5, 5{D} 2), without it 5{H}', '1N P 4D P 4H P 4S P 5H', { alert: /^No control in spades/ }),
  M('card', 'next step asks for the queen', '1S P 2N P 3N P 4N P 5C P 5D', { alert: /^Asks for the spades queen/ }),
  M('card', '5NT grand slam try', '1S P 2N P 3N P 4N P 5H P 5N', { alert: /^Grand slam try/ }),
  // (r32 text37) the answers to the grand try say so (they read 'Rebids hearts' / 'To play')
  M('card', '5NT grand slam try', '2C P 2D P 2H P 4N P 5D P 5N P 7H', { alert: /^Accepts the grand slam try: two side kings, or one side king and 5\+ trumps/, desc: /^Accepts the grand slam try/ }),
  M('card', '5NT grand slam try', '2C P 2D P 2H P 4N P 5D P 5N P 6H', { alert: /^Declines the grand slam try/, desc: /^Declines the grand slam try/ }),
  M('card', '5NT grand slam try', '1S P 3S P 4N P 5S P 5N P 7S', { desc: /^Accepts the grand slam try/ }),
  // (r32 slamtext37) the asker's placement after the key-card answer says what it means (it read 'To play' / 'Raise to slam')
  M('card', 'Roman Key Card Blackwood 1430: 5{C} 1/4', '1S P 3S P 4N P 5H P 6S', { desc: /^Small slam: at most one key card is missing/ }),
  M('card', 'Roman Key Card Blackwood 1430: 5{C} 1/4', '1S P 2C P 2H P 2S P 4N P 5H P 5S', { desc: /^Sign-off in 5♠: slam is off/ }),
  M('card', 'Roman Key Card Blackwood 1430: 5{C} 1/4', '1S P 3S P 4N P 5D P 5H P 6S P 7S', { desc: /^Grand slam: all key cards and the spades queen/ }),
  M('card', 'Kickback for a minor', '1H P 2C P 2D P 4S P 5D P 6D', { desc: /^Small slam: at most one key card is missing/ }),
  M('card', 'Quantitative 4NT when no suit is agreed and partner last bid notrump', '1C P 1S P 1N P 4N P 6N', { desc: /^Accepts the slam invitation/ }),
  // (r32 text37) their double of our artificial 4NT ask (or 5NT try) reads lead-directing, as over Kickback, not penalty
  M('card', 'When they interfere over our key-card ask (4NT or Kickback)', '2C P 2D P 2H P 4N X', { desc: /^Lead-directing: shows values/ }),
  M('card', 'When they interfere over our key-card ask (4NT or Kickback)', '1S 2D 3S P 4N X', { desc: /^Lead-directing: asks for a diamond lead/ }),
  M('card', 'When they interfere over our key-card ask (4NT or Kickback)', '1S P 3S P 4N P 5S P 5N X', { desc: /^Lead-directing/ }),
  M('card', 'When they interfere over our key-card ask (4NT or Kickback)', '1N P 4N X', { desc: /^Penalty/ }), // quantitative 4NT: natural, the double stays penalty
  M('card', 'Control ask before key cards: with slam values and one side suit with no ace or king, four of that suit asks partner for a control there', '1D P 2C P 2D P 3D P 4S', { f: 1, alert: /^Asks for a control in spades \(ace, king, singleton or void\) for a slam in diamonds: with one partner bids 4NT \(key cards\), without one 5♦ \(signoff\)/ }), // (r30: 4H there is Kickback)
  M('card', 'Also with spades as trumps where the call has no other meaning (not a control bid)', '1C P 1S P 1N P 3S P 4D', { f: 1, alert: /^Asks for a control in diamonds .* for a slam in spades: with one partner bids 4♥, without one 4♠ \(signoff\)/ }),
  M('card', 'Also with spades as trumps where the call has no other meaning (not a control bid)', '1S P 3S P 4D', { alert: /^Control bid/ }), // a control bid keeps its meaning
  M('card', 'it can take over a natural new suit at the four level', 'P 1C P 1H P 3H P 4S', { f: 1, alert: /^Asks for a control in spades .* for a slam in hearts/ }),
  M('card', 'Control bids (first or second round) cheapest first once a major is agreed', '1H P 2N P 3C P 3D', { alert: /^Control bid/ }),
  M('card', 'Gerber 4{C} over 1NT / 2NT is answered', '1N P 4C', { alert: /^Gerber/ }),
  M('card', 'Gerber 4{C} over 1NT / 2NT is answered', '2N P 4C', { alert: /^Gerber/ }),
  M('card', 'Quantitative 4NT when no suit is agreed and partner last bid notrump', '1N P 4N', { alert: /^Quantitative/ }),
  // Not played (natural instead)
  M('card', 'Inverted minors', '1C P 2C', { hi: 10 }),
  M('card', 'Bergen raises', '1S P 3C', { lo: 17, mn: { C: 5 } }),
  M('card', 'Leaping Michaels', '2S 4C', { mn: { C: 5 }, desc: /^(?!Michaels)/ }),
  M('card', 'DONT, Cappelletti', '1N 2C', { mn: { C: 5 } }),
  // Convention practice notes
  M('stayman', '2♦ none, 2♥ hearts (may also hold spades), 2♠ spades without four hearts', '1N P 2C P 2D', { mx: { H: 3, S: 3 } }),
  M('stayman', '2♦ none, 2♥ hearts (may also hold spades), 2♠ spades without four hearts', '1N P 2C P 2S', { mx: { H: 3 } }),
  M('stayman', '2♥/2♠ over 2♦ is 5-4 and invitational', '1N P 2C P 2D P 2S', { mn: { S: 5 }, inv: true }),
  M('stayman', 'after 2♦ jump in the four-card major (Smolen)', '1N P 2C P 2D P 3H', { mn: { H: 4, S: 5 } }),
  M('stayman', '4NT is quantitative (invites 6NT)', '1N P 2C P 2H P 4N', { alert: /^Quantitative/ }),
  M('stayman', 'the other major is an artificial slam try', '1N P 2C P 2H P 3S', { alert: /^Slam try/ }),
  M('transfer', '2♦ shows 5+ hearts and 2♥ 5+ spades, at any strength', '1N P 2D', { lo: 0, mn: { H: 5 } }),
  M('transfer', 'with four trumps and a maximum, a super-accept at the three level', '1N P 2D P 3H', { mn: { H: 4 }, lo: 17 }),
  M('transfer', '4♦/4♥ (Texas) transfer to game with a six-card major', '1N P 4D', { mn: { H: 6 } }),
  M('minor', '2♠ transfers to clubs with a weak hand', '1N P 2S', { hi: 6 }),
  M('j2nt', '2NT shows four or more trumps and game values (game forcing)', '1H P 2N', { mn: { H: 4 }, f: 2 }),
  M('j2nt', 'three of the major shows 17+, 3NT 14-16', '1H P 2N P 3H', { lo: 17 }),
  M('j2nt', 'three of the major shows 17+, 3NT 14-16', '1H P 2N P 3N', { lo: 14, hi: 16 }),
  M('splinter', '(1♥-3♠, 4♣, 4♦; 1♠-4♣, 4♦, 4♥)', '1H P 3S', { alert: /^Splinter/ }),
  M('rkcb', '1430: 5♣ 1 or 4, 5♦ 0, 3 or 5, 5♥ 2 without the trump queen, 5♠ 2 with it', '1S P 2N P 3N P 4N P 5D', { alert: /^0, 3 or 5/ }),
  M('rkcb', '1430: 5♣ 1 or 4, 5♦ 0, 3 or 5, 5♥ 2 without the trump queen, 5♠ 2 with it', '1S P 2N P 3N P 4N P 5C', { alert: /^1 or 4/ }),
  M('s2c', 'a good five-card suit with 8+ points', '2C P 2H', { lo: 8, mn: { H: 5 } }),
  M('s2c', '3♣ is the second negative; 2NT shows 22-24, 3NT 25-27', '2C P 2D P 3N', { lo: 25, hi: 27 }),
  M('s2c', '3♣ is the second negative; 2NT shows 22-24, 3NT 25-27', '2C P 2D P 2N', { lo: 22, hi: 24 }),
  M('weak2', 'shows a six-card suit (seven when it is too weak for the three level) and 5-10 points', '2S', { lo: 5, hi: 10, mn: { S: 6 } }),
  M('weak2', 'asks with 2NT for a feature (an outside ace or king with a maximum)', '2S P 2N P 3H', { desc: /^Maximum with an ace or king/ }),
  M('twoone', 'is game forcing (12+)', '1H P 2C', { lo: 12, f: 2 }),
  M('nmf', 'with invitational or better values', '1C P 1H P 1N P 2D', { lo: 11 }),
  M('fsf', 'the fourth is artificial and game forcing', '1D P 1H P 1S P 2C', { f: 2 }),
  M('tox', 'Partner bids, jumps with 9-12, and cue bids their suit with 12+', '1D X P 2D', { lo: 12 }),
  M('tox', 'Partner bids, jumps with 9-12, and cue bids their suit with 12+', '1D X P 2H', { lo: 9, hi: 12 }),
  M('negx', 'four cards in an unbid major', '1C 1S X', { mn: { H: 4 } }),
  M('supx', 'opener doubles (redoubles) to show exactly three-card support', '1D P 1S 2C X', { mn: { S: 3 }, mx: { S: 3 } }),
  M('wjo', 'A jump overcall is weak, 5-10 points: a six-card suit at the two level', '1D 2H', { lo: 5, hi: 10, mn: { H: 6 } }),
  M('twosuit', 'A cue bid of their minor shows both majors', '1D 2D', { mn: { H: 5, S: 5 } }),
  M('twosuit', 'A jump to 2NT shows the two lowest unbid suits, 5-5 or better', '1H 2N', { mn: { C: 5, D: 5 } }),
  M('cue', 'in a major: 3+ trumps and 10+ points counting shortness, 13+ at the three level', '1S 2H 3H', { alert: /13\+ points counting shortness/ }),
  M('cue', 'in a minor: 4+ trumps, 11+', '1C 1S 2S', { lo: 11, mn: { C: 4 } }),
  M('leb', 'double is penalty; 2NT asks opener for 3♣', '1N 2H 2N', { alert: /^Lebensohl: asks for 3♣/ }),
  M('leb', 'double is penalty; 2NT asks opener for 3♣', '1N 2H X', { alert: /^Penalty/ }),
  M('leb', '2NT is weak (0-5 points) and asks for 3♣; a three-level suit shows 6-11', '2H X P 2N', { hi: 5 }),
  M('leb', '2NT is weak (0-5 points) and asks for 3♣; a three-level suit shows 6-11', '2H X P 3D', { lo: 6, hi: 11 }),
];
for (const c of MEAN) {
  checks++;
  if (!onCard(c.src, c.text)) continue;
  const a = mk(c.spec), i = a.length - 1, m = auctionMetas(a, 'None')[i], d = describeCall(a, i, 'None') || '', e = c.exp, why = [];
  if (!m) { fail(c.spec, 'no meaning'); continue; }
  if (e.lo !== undefined && m.lo !== e.lo) why.push(`points from ${m.lo}, card ${e.lo}`);
  if (e.hi !== undefined && m.hi !== e.hi) why.push(`points up to ${m.hi}, card ${e.hi}`);
  for (const s in e.mn || {}) if ((m.mn[s] || 0) !== e.mn[s]) why.push(`${s} at least ${m.mn[s] || 0}, card ${e.mn[s]}`);
  for (const s in e.mx || {}) if ((m.mx[s] ?? 13) !== e.mx[s]) why.push(`${s} at most ${m.mx[s] ?? 13}, card ${e.mx[s]}`);
  if (e.f !== undefined && m.f !== e.f) why.push(`forcing ${m.f}, card ${e.f}`);
  if (e.bal !== undefined && m.bal !== e.bal) why.push(`balanced ${m.bal}`);
  if (e.inv !== undefined && m.inv !== e.inv) why.push(`invitational ${m.inv}`);
  if (e.alert && !e.alert.test(m.alert || '')) why.push(`alert "${m.alert}"`);
  if (e.desc && !e.desc.test(d)) why.push(`explained "${d}"`);
  if (!why.length) { if (c.known) console.log(`known issue now fixed? ${c.spec}: drop its "known" note`); continue; }
  const msg = `[${c.src}] "${c.text}" ${c.spec}: ${why.join('; ')} (system: ${d})`;
  if (c.known) { known++; console.log('system issue (known, not failing):', msg, '--', c.known); } else fail(msg);
}

// East responds to a human's natural 3H after East's 1NT overcall (human-nt-1 boards 13885 and 24756).
for (const [dealer, spec, holding, expected] of [
  ['N', '1D 1N P 3H P', 'AQT.A42.KT8.QJ52', '4H'],
  ['W', 'P 1C 1N P 3H P', 'KQ3.95.AK97.A872', '3N'],
]) {
  checks++;
  const auction = [];
  for (const call of spec.split(' ')) auction.push({ by: auctionTurn(dealer, auction), call });
  const hand = holding.split('.').flatMap((ranks, i) => [...ranks].map(rank => 'SHDC'[i] + rank));
  const call = botCall(hand, 'E', dealer, auction, 'Both').call;
  if (call !== expected) fail(`${spec}: 1NT overcaller bid ${call} with ${holding}, expected ${expected}`);
}

// ---- robot checks: random hands for the seat to call; its own earlier calls in the auction must be its robot calls ----
// test(e, hand) is true for every hand the card allows; min: the robot must make the call at least this often
function robot(src, text, spec, call, test, { n = N, min = 15, vul = 'None', known: k, own: ownOK = true } = {}) {
  checks++;
  if (!onCard(src, text)) return;
  const a = mk(spec), seat = SEATS4[a.length % 4];
  const own = []; if (ownOK) for (let i = a.length - 4; i >= 0; i -= 4) own.unshift(i);
  let hits = 0, off = 0, ex = null;
  for (let t = 0; t < n; t++) {
    const hand = deal(rand)[seat];
    if (own.some(i => { const r = botCall(hand, seat, 'N', a.slice(0, i), vul); return !r || r.call !== a[i].call; })) continue;
    const r = botCall(hand, seat, 'N', a, vul);
    if (r.call !== call) continue;
    hits++;
    const e = evalHand(hand);
    if (!test(e, hand)) { off++; if (!ex) ex = `${e.H} HCP ${'SHDC'.split('').map(s => e.L[s]).join('-')}`; }
  }
  const where = `[${src}] "${text}" ${spec ? spec + ' ' : ''}${call} (${vul})`;
  if (hits < min) { fail(`${where}: the robot made it only ${hits} times in ${n} hands`); return; }
  if (!off) { if (k) console.log(`known issue now fixed? ${where}: drop its "known" note`); return; }
  const msg = `${where}: ${off} of ${hits} robot hands do not fit (e.g. ${ex})`;
  if (k) { known++; console.log('system issue (known, not failing):', msg, '--', k); } else fail(msg);
}
const pts = (lo, hi = 37) => e => e.H >= lo && e.H <= hi;
const len = (s, lo, hi = 13) => e => e.L[s] >= lo && e.L[s] <= hi;
const all = (...f) => (e, h) => f.every(g => g(e, h));
const r20 = e => e.H + e.sh[0] + e.sh[1] >= 20, r19 = e => e.H + e.sh[0] + e.sh[1] >= 19;
const kc = (h, tr) => [...'SHDC'].filter(s => h.some(c => c === s + 'A')).length + (h.includes(tr + 'K') ? 1 : 0);
const hasQ = (h, tr) => h.includes(tr + 'Q');
// openings
for (const s of ['S', 'H']) {
  const T = '1{H} / 1{S}: five cards, 12-21, or 10-11 by the rule of 20 (third seat: 11, or 10 by the rule of 19; fourth seat: 11+ and the rule of 15)';
  robot('card', T, '', '1' + s, all(len(s, 5), pts(10, 21), e => e.H >= 12 || r20(e)));
  robot('card', T, 'P P', '1' + s, all(len(s, 5), pts(10, 21), e => e.H >= 11 || r19(e)));
  robot('card', T, 'P P P', '1' + s, all(len(s, 5), pts(11, 21), e => e.H + e.L.S >= 15));
}
robot('card', '1{D}: 4+ (3 only with 4-4-3-2)', '', '1D', (e) => e.L.D >= 4 || (e.L.D === 3 && e.L.S === 4 && e.L.H === 4));
robot('card', '1{C}: 3+', '', '1C', len('C', 3));
robot('card', '1NT: 15-17 balanced, may hold a five-card major', '', '1N', all(pts(15, 17), e => e.bal));
robot('card', '2NT: 20-21 balanced', '', '2N', all(pts(20, 21), e => e.bal), { n: 3 * N });
robot('card', '2{C}: strong, artificial, 22+ or 9+ tricks', '', '2C', e => e.H >= 22 || (!e.bal && ltc(e) <= 3), { n: 3 * N, min: 5 });
for (const s of ['D', 'H', 'S']) robot('card', '2{D} / 2{H} / 2{S}: weak, 6 cards, 5-10 (7 when too weak for the three level)', '', '2' + s, all(pts(5, 10), len(s, 6, 7)));
robot('card', '3-level: 7 cards (3{C} also a good six, not vulnerable)', '', '3D', len('D', 7));
robot('card', '3-level: 7 cards (3{C} also a good six, not vulnerable)', '', '3C', len('C', 6));
robot('card', '3-level: 7 cards (3{C} also a good six, not vulnerable)', '', '3C', len('C', 7), { vul: 'NS', min: 5 });
robot('card', '4{H} / 4{S}: 8 cards', '', '4H', len('H', 8), { n: 4 * N, min: 5 });
// 1NT and 2NT
robot('card', '2{H} may hold four spades too; 2{S} denies four hearts', '1N P 2C P', '2S', all(len('S', 4), len('H', 0, 3)), { n: 4 * N });
robot('card', 'also weak with both majors and short clubs', '1N P', '2C', (e) => e.H >= 8 || (e.L.H >= 4 && e.L.S >= 4 && e.L.C <= 1));
robot('card', '2NT: invitational, 8 (3NT with 9+)', '1N P', '2N', pts(8, 8));
robot('card', '2{S}: transfer to clubs (weak minor', '1N P', '2S', all(pts(0, 6), e => e.L.C >= 6 || e.L.D >= 6));
robot('card', '4NT: quantitative, 16-17', '1N P', '4N', pts(15, 17));
robot('card', '4{D} / 4{H}: Texas transfers', '1N P', '4H', len('S', 6));
robot('card', 'Smolen: 1NT-2{C}-2{D}-3{H} / 3{S} shows four there and five in the other major, game forcing', '1N P 2C P 2D P', '3H', all(len('H', 4, 4), len('S', 5, 5), pts(9)), { n: 6 * N, min: 3 });
robot('card', '4NT without a fit is quantitative (16)', '1N P 2C P 2H P', '4N', all(pts(16, 16), len('H', 0, 3)), { n: 8 * N, min: 3 });
robot('card', 'the other major at the three level is a slam try with a fit', '1N P 2C P 2H P', '3S', len('H', 4), { n: 8 * N, min: 3 });
robot('card', '(no minor transfer: 3{S} is natural)', '2N P', '3S', len('S', 5), { min: 0 }); // the robots transfer instead; the call is for people
// Gerber: never asked by the robots
for (const p of ['1N P', '2N P']) robot('card', 'Gerber 4{C} over 1NT / 2NT is answered from a human partner, never used by the robots', p, '4C', () => false, { min: 0 });
// Responses
robot('card', '1{H} / 1{S}-1NT: forcing one round, 6-12', '1S P', '1N', pts(6, 12));
robot('card', '1{H} / 1{S}-1NT: forcing one round, 6-12', '1S P', '1N', len('S', 0, 3));
robot('card', 'New suit at the two level: game forcing, 12+', '1S P', '2C', pts(12));
robot('card', 'not by a passed hand: its new suit at the two level shows 9-11 and six cards, not forcing', 'P P 1S P', '2C', all(pts(9, 11), len('C', 6)), { n: 4 * N, min: 5 });
// (a passed hand's 2D / 2H: those hands open a weak two first, so only the meaning checks above)
robot('card', '1{S}-2{H} shows five', '1S P', '2H', all(pts(12), len('H', 5)));
// a four-card raise with 4-7 HCP and more support points (a void or singleton) raises too: no limit raise below 8 HCP, and 1NT denies four
robot('card', 'Single raise: 6-10 support points (also with four trumps and under 8 HCP)', '1S P', '2S', all(len('S', 3), (e, h) => { const s = supPts(e, 'S'); return s >= 6 && (s <= 10 || (e.L.S >= 4 && e.H <= 7)); }));
robot('card', 'three of the major: limit raise (8-12 HCP), 4 trumps (3 by a passed hand)', '1H P', '3H', all(pts(8, 12), len('H', 4)));
robot('card', 'three of the major: limit raise (8-12 HCP), 4 trumps (3 by a passed hand)', 'P P 1H P', '3H', all(pts(8, 12), len('H', 3)));
robot('card', 'four of the major: preemptive, 5+ trumps', '1H P', '4H', all(pts(0, 9), len('H', 5)));
robot('card', 'Jacoby 2NT: 4+ trumps, game forcing', '1S P', '2N', all(pts(13), len('S', 4)));
robot('card', 'Splinters: double jumps', '1H P', '4C', all(pts(11, 15), len('H', 4), len('C', 0, 1)));
robot('card', 'Splinters: double jumps', '1S P', '4H', all(pts(11, 15), len('S', 4), len('H', 0, 1)));
robot('card', 'A jump shift is read as 17+, game forcing (the robots bid a 2/1 instead)', '1S P', '3H', () => false, { min: 0 });
robot('card', 'majors up the line', '1D P', '1S', e => e.L.S >= 4 && (e.L.S > e.L.H || e.L.H < 4 || (e.L.H >= 5 && e.L.S >= 5)));
robot('card', 'raises 6-10 and limit (10-12), five clubs over 1{C}', '1C P', '2C', all(pts(6, 10), len('C', 5)));
robot('card', 'raises 6-10 and limit (10-12), five clubs over 1{C}', '1C P', '3C', all(pts(10, 12), len('C', 5)));
robot('card', 'three of the major invites with 11-12 support points', '1D P 1S P 2S P', '3S', e => supPts(e, 'S') >= 11 && supPts(e, 'S') <= 12, { n: 8 * N, min: 3 });
robot('card', 'four of the major 13+', '1C P 1H P 2H P', '4H', e => supPts(e, 'H') >= 13, { n: 8 * N, min: 3 });
robot('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1D P', '1N', pts(6, 10));
robot('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1D P', '2N', pts(11, 12));
const M1 = 'the catch-all rows of bidding.js resp1m bid 3NT on 11-12 and 16+ (read 13-15) and 1D-2C on 11 (read 12+); bidding what they read as measured -18 ± 106 IMPs / 300,000 deals DD and -167 ± 169 / 600,000 card play (r29 sysfix29 m1ca), so kept';
robot('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1D P', '3N', pts(13, 15), { known: M1 });
robot('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1C P', '3N', pts(13, 15), { known: M1 });
robot('card', '1NT 6-10, 2NT 11-12, 3NT 13-15', '1C P', '2N', pts(11, 12));
robot('card', '1{D}-2{C} game forcing', '1D P', '2C', pts(12), { known: M1 });
const OR = 'Opener rebids: 1NT 11-14 (10 in third seat) and 2NT 18-19, balanced or 5-4-2-2';
robot('card', OR, '1D P 1S P', '1N', all(pts(11, 14), e => e.semi), { n: 3 * N });
robot('card', OR, 'P P 1D P 1S P', '1N', all(pts(10, 14), e => e.semi), { n: 3 * N });
robot('card', OR, '1D P 1S P', '2N', all(pts(18, 19), e => e.semi), { n: 6 * N, min: 5 });
robot('card', 'reverses 16+ forcing one round', '1D P 1S P', '2H', pts(16), { n: 8 * N, min: 5 });
// Competitive
robot('card', 'Overcalls: 1-level 8-17, five cards', '1C', '1S', all(pts(8, 17), len('S', 5)));
robot('card', '2-level 10-17, a good suit', '1S', '2C', all(pts(10, 17), len('C', 5)));
robot('card', 'Weak jump overcalls: 5-10, six cards at the two level, seven at the three level (a good six-card minor when not vulnerable)', '1C', '2S', all(pts(5, 10), len('S', 6)));
robot('card', 'Weak jump overcalls: 5-10, six cards at the two level, seven at the three level (a good six-card minor when not vulnerable)', '1S', '3H', all(pts(5, 10), len('H', 7)), { n: 3 * N });
robot('card', 'Weak jump overcalls: 5-10, six cards at the two level, seven at the three level (a good six-card minor when not vulnerable)', '1S', '3C', all(pts(5, 10), len('C', 6)));
robot('card', 'Weak jump overcalls: 5-10, six cards at the two level, seven at the three level (a good six-card minor when not vulnerable)', '1S', '3C', all(pts(5, 10), len('C', 7)), { vul: 'EW', min: 3 }); // East overcalls: vulnerable, no six-card minor
robot('card', '1NT overcall: 15-18 (11-15 balancing)', '1D', '1N', pts(15, 18));
robot('card', '1NT overcall: 15-18 (11-15 balancing)', '1D P P', '1N', pts(11, 15));
robot('card', 'Michaels cue bid: both majors over a minor; other major and a minor over a major (2NT asks); 5-5, 7-11 or 16+', '1C', '2C', all(len('H', 5), len('S', 5), e => (e.H >= 7 && e.H <= 11) || e.H >= 16), { n: 3 * N });
robot('card', 'Michaels cue bid: both majors over a minor; other major and a minor over a major (2NT asks); 5-5, 7-11 or 16+', '1H', '2H', all(len('S', 5), e => e.L.C >= 5 || e.L.D >= 5, e => (e.H >= 7 && e.H <= 11) || e.H >= 16), { n: 3 * N });
robot('card', 'Unusual 2NT: the two lowest unbid suits, 5-5, 7-11 or 16+', '1S', '2N', all(len('C', 5), len('D', 5), e => (e.H >= 7 && e.H <= 11) || e.H >= 16), { n: 3 * N });
robot('card', 'Takeout doubles; advancer\'s cue bid 12+, jumps 9-12', '1D X P', '2D', pts(12));
robot('card', 'Takeout doubles; advancer\'s cue bid 12+, jumps 9-12', '1D X P', '2S', all(pts(9, 12), len('S', 4)));
robot('card', 'Negative doubles through 3{S}', '1C 1S', 'X', len('H', 4), { known: 'about 1.5% of the robots\' negative doubles of 1C-1S still lack the four hearts it reads as (e.g. 2-3-5-3 with 9 points: no call fits; bidding.js respComp, last X row). Round 29 xneg4 raises clubs with four instead (+240 ± 75 IMPs / 300,000 DD); passing instead measured -197 ± 136' });
// xneg4: the raise of opener's minor after their overcall: four or more, at most 10, and four of it only without a four-card major
const XR = 'with four of opener\'s minor and no four-card major, raise instead';
robot('card', XR, '1C 1S', '2C', all(len('C', 4), pts(0, 10), e => e.L.C >= 5 || (e.L.H < 4 && e.L.S < 4)));
robot('card', XR, '1D 1H', '2D', all(len('D', 4), pts(0, 10), e => e.L.D >= 5 || (e.L.H < 4 && e.L.S < 4)));
robot('card', 'Over their takeout double: XX 10+', '1H X', 'XX', pts(10));
robot('card', 'jump raise preemptive', '1H X', '3H', all(pts(0, 9), len('H', 4)));
robot('card', 'opener\'s X / XX = exactly 3-card support', '1C P 1H 1S', 'X', len('H', 3, 3), { n: 3 * N });
robot('card', 'Lebensohl after partner doubles their weak two: 2NT weak (0-5), relays to 3{C}; a three-level suit 6-11', '2S X P', '2N', pts(0, 5));
robot('card', 'Lebensohl after partner doubles their weak two: 2NT weak (0-5), relays to 3{C}; a three-level suit 6-11', '2S X P', '3H', pts(6, 11));
robot('card', 'Over their strong 2{C}: suit overcalls preemptive, double shows clubs', '2C', 'X', len('C', 5));
// r30 xpull: partner's penalty double at the three level is left in unless short in their suit with a long suit
const XP = 'Partner\'s penalty double of their contract at the three level or higher is left in, except with 0-1 trumps and a 6+ card suit (or a void and a 5+ card suit)';
robot('card', XP, '2C 3D X P', 'P', e => !(e.L.D <= 1 && e.sh[0] >= 6) && !(e.L.D === 0 && e.sh[0] >= 5), { own: false, min: 50 });
// Slams: key-card answers by the cards held (any hand; the answer depends only on aces, the trump king and queen)
const T1430 = 'Roman Key Card Blackwood 1430: 5{C} 1/4, 5{D} 0/3/5, 5{H} 2 no queen, 5{S} 2 with it';
const RK = '1S P 2N P 3N P 4N P';
robot('card', T1430, RK, '5C', (e, h) => [1, 4].includes(kc(h, 'S')), { min: 50, own: false });
robot('card', T1430, RK, '5D', (e, h) => [0, 3, 5].includes(kc(h, 'S')), { min: 50, own: false });
robot('card', T1430, RK, '5H', (e, h) => kc(h, 'S') === 2 && !hasQ(h, 'S'), { min: 50, own: false });
robot('card', T1430, RK, '5S', (e, h) => kc(h, 'S') === 2 && hasQ(h, 'S'), { min: 20, own: false });
// r32 kci: interference over the key-card ask
robot('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1S P 2N P 3S P 4N 5D', 'X', (e, h) => kc(h, 'S') % 2 === 0, { min: 30, own: false });
robot('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1S P 2N P 3S P 4N 5D', 'P', (e, h) => kc(h, 'S') % 2 === 1, { min: 30, own: false });
robot('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1D P 2C P 3C P 4D 4S', 'X', (e, h) => kc(h, 'C') % 2 === 0, { min: 30, own: false });
robot('card', 'over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO)', '1D P 2C P 3C P 4D 4S', 'P', (e, h) => kc(h, 'C') % 2 === 1, { min: 30, own: false });
robot('card', 'over a double the answers are unchanged', '1H P 1S P 2C P 4D X', '4H', (e, h) => kc(h, 'C') === 1 || kc(h, 'C') === 4, { min: 20, own: false });
robot('card', 'partner with 4 key cards bids six', '1H P 2N P 3N P 4N P 5C P 5H P', '6H', (e, h) => kc(h, 'H') >= 4, { min: 5, own: false });
robot('card', 'With hearts as trumps, 5{H} shows 2 key cards with or without the queen', '1H P 2N P 3N P 4N P', '5H', (e, h) => kc(h, 'H') === 2, { min: 50, own: false });
robot('rkcb', '1430: 5♣ 1 or 4, 5♦ 0, 3 or 5, 5♥ 2 without the trump queen, 5♠ 2 with it', '1H P 2N P 3N P 4N P', '5D', (e, h) => [0, 3, 5].includes(kc(h, 'H')), { min: 50, own: false });
// Control ask: the asker holds two or more cards in the asked suit without the ace or king; with the ask switched off
// (BID_OFF kcask) the same call reads as a natural new suit, so the ask takes it over
robot('card', 'four of that suit asks partner for a control there', 'P 1C P 1H P 3H P', '4S', (e, h) => e.L.S >= 2 && !h.includes('SA') && !h.includes('SK'), { n: 8 * N, min: 3 });
for (const sp of ['P 1C P 1H P 3H P 4S', '1C P 1S P 1N P 3S P 4D']) {
  checks++;
  if (!onCard('card', 'it can take over a natural new suit at the four level')) break;
  const a = mk(sp), o0 = globalThis.BID_OFF; let d;
  try { globalThis.BID_OFF = ['kcask']; d = describeCall(a, a.length - 1, 'None') || ''; } finally { globalThis.BID_OFF = o0; }
  if (!/^\d+\+ points, 4\+ (spades|diamonds)$/.test(d)) fail(`[card] "it can take over a natural new suit at the four level" ${sp}: without the ask it reads "${d}", not a natural suit`);
}
// fixes29b: a four-level call below the last bid (an illegal test auction) is not read as the control ask
for (const sp of ['1N P 4D P 4H P 4C', '1N P 4D P 4H P 4D']) {
  checks++;
  const a = mk(sp), d = describeCall(a, a.length - 1, 'None') || '';
  if (/^Asks for a control/.test(d)) fail(`[card] control ask: ${sp} is below the last bid but reads "${d}"`);
}
// r30: the same for control bids (ctlBidMeaning): a call below the last bid is not read as a control bid
for (const sp of ['1S P 2N P 3S P 4H P 4C', '1S P 2N P 3S P 4H P 4D']) {
  checks++;
  const a = mk(sp), d = describeCall(a, a.length - 1, 'None') || '';
  if (/^Control bid/.test(d)) fail(`[card] control bid: ${sp} is below the last bid but reads "${d}"`);
}
// Convention notes: robot checks
robot('j2nt', 'otherwise three of the major shows 17+, 3NT 14-16 and four of the major a minimum', '1S P 2N P', '3N', pts(14, 16), { n: 3 * N });
robot('s2c', 'Partner bids 2♦ (waiting) with most hands, a good five-card suit with 8+ points', '2C P', '2H', all(pts(8), len('H', 5)));
robot('weak2', '2♦, 2♥ or 2♠ shows a six-card suit', '', '2S', all(pts(5, 10), len('S', 6, 7)));
robot('cue', 'in a major: 3+ trumps and 10+ points counting shortness, 13+ at the three level', '1H 1S', '2S', all(len('H', 3), e => supPts(e, 'H') >= 10));
robot('cue', 'in a major: 3+ trumps and 10+ points counting shortness, 13+ at the three level', '1S 2H', '3H', all(len('S', 3), e => supPts(e, 'S') >= 13), { n: 3 * N });
robot('leb', '2NT is weak (0-5 points) and asks for 3♣; a three-level suit shows 6-11', '2H X P', '3C', pts(6, 11));
robot('wjo', 'A jump overcall is weak, 5-10 points', '1D', '2H', all(pts(5, 10), len('H', 6)));

console.log(`syscardtest: ${checks} claims checked, ${known} known system issues (not failing), ${bad} mismatches`);
if (bad) process.exit(1);
