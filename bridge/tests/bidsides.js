// Round 29: globalThis.BID_SIDES (js/bidding.js auctionMetas/botCall, harness only) reads every call with the knobs of
// the side that made it. Checks: the r27 fit route's artificial 3S is read as artificial by a defender whose own knobs
// have the route off (and as natural when its maker has it off); the hook leaves no knobs behind; with BID_SIDES unset
// the reading is the caller's as before. Identity with the hook unset: tests/bidbench.js cmp (see HANDOFF-r29-harness29.md).
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bidding.js');
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.error('FAIL ' + m); } };
const a = ['1N', 'P', '2C', 'P', '2H', 'P', '3S'].map((c, i) => ({ call: c, by: 'NESW'[i % 4] }));
const m3 = () => B._metas(a, 'None')[6];
ok(m3().art && m3().mn.H === 4, 'default: 3S artificial');
globalThis.BID_OFF = ['sq4r']; ok(!m3().art && m3().mn.S === 4, 'caller off: 3S natural');
globalThis.BID_SIDES = { NS: {}, EW: { off: ['sq4r'] } }; ok(m3().art && m3().mn.H === 4, 'sides NS on: artificial for an off caller');
ok(JSON.stringify(globalThis.BID_OFF) === '["sq4r"]', 'caller knobs restored');
globalThis.BID_OFF = undefined; globalThis.BID_SIDES = { NS: { off: ['sq4r'] }, EW: {} }; ok(!m3().art, 'sides NS off: natural for an on caller');
// botCall bids with its seat's side's knobs: N (opener) must answer the route's 3S with 4H only when NS play it
const hands = { N: ['SA','SK','S5','HA','HQ','H8','H3','DK','D9','D4','CK','C7','C2'], E: [], S: [], W: [] };
globalThis.BID_SIDES = { NS: {}, EW: { off: ['sq4r'] } }; globalThis.BID_OFF = ['sq4r'];
const c1 = B.botCall(hands.N, 'N', 'N', a, 'None').call;
globalThis.BID_SIDES = undefined; globalThis.BID_OFF = undefined;
const c0 = B.botCall(hands.N, 'N', 'N', a, 'None').call;
ok(c1 === c0 && c0 === '4H', `botCall with BID_SIDES uses the seat's side's knobs (${c1} vs ${c0})`);
ok(globalThis.BID_OFF === undefined && globalThis.BID_K === undefined, 'no knobs left behind');
console.log(bad ? `bidsides: ${bad} failures` : 'bidsides: ok');
process.exitCode = bad ? 1 : 0;
