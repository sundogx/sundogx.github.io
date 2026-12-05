// js/table.js robotClaimNote: the noted robot-claim answers are shared by every table in a server isolate (review
// r31-roll31). Noting a 17th answer used to clear all 16, so a table's note made just before was lost (its card's
// alarm then searched again). Now only the oldest note goes: a note survives the next 15 notes of other tables.
const vm = require('vm');
const { loadPage, pageContext } = require('./lib/vmload.js');
const ctx = pageContext(); loadPage('table.js', ctx);
const note = (k, a) => ctx.robotClaimNote({ key: k, n: 3, akey: a, ans: true });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
for (let i = 0; i < 15; i++) note('other' + i, 'oa' + i);
note('mine', 'ma');
for (let i = 15; i < 30; i++) note('other' + i, 'oa' + i);
const pre = vm.runInContext('robotClaimPre', ctx), ans = vm.runInContext('claimAnswerPre', ctx);
check(pre.get('mine') === 3, 'a robot-claim note survives 15 later notes of other tables');
check(ans.get('ma') === true, 'a claim-answer note survives 15 later notes');
check(pre.size <= 16 && ans.size <= 16, `the maps stay at 16 or fewer (${pre.size}, ${ans.size})`);
note('other29', 'oa29'); check(pre.size <= 16 && pre.get('other29') === 3, 'noting a key again keeps one entry');
console.log(fails ? `claimnote32: ${fails} FAILED` : 'claimnote32: all passed'); process.exitCode = fails ? 1 : 0;
