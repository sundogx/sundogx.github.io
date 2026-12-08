// Your progress (js/progress.js and the log in js/stats.js): progLog counts answers per day and skill, the day's
// count adds History boards, the toast fires once when the goal is reached, the streak and best streak, the calendar,
// the weekly buckets (practice answers and History boards judged double dummy), the trend against the weeks before,
// and the 400-day cap.   node tests/progresstest.js  (in npm test)
const { loadPage, pageContext } = require('./lib/vmload.js');
let bad = 0, n = 0; const ok = (c, m) => { n++; if (!c) { bad++; console.log('problem:', m); } };
const store = {}, toasts = [];
const ctx = pageContext({
  localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
  document: { addEventListener() { }, getElementById: () => null, querySelectorAll: () => [] },
  toast: m => toasts.push(m),
  sgn: v => (v > 0 ? '+' : '') + v, // js/analysis.js
});
ctx.Local = { get(k) { try { return JSON.parse(ctx.localStorage.getItem(k)); } catch (e) { return null; } }, set(k, v) { ctx.localStorage.setItem(k, JSON.stringify(v)); return true; } };
loadPage('stats.js', ctx);
ctx.Leaks = { V: 1, bid: r => (r.lost ? { cat: 'missedGame', imps: r.lost } : null) }; // stand-in: the contract part of leaks.js
loadPage('progress.js', ctx);
const run = code => require('vm').runInContext(code, ctx);
const P = run('Progress'), S = run('Stats');

// the log: per day and skill, [right, answered]
run("progLog('lead', true); progLog('lead', false); progLog('fc', true); progLog('conv', true)");
const d0 = run('progData()'), today = run('progDay()');
ok(JSON.stringify(d0.days[today]) === JSON.stringify({ lead: [1, 2], fc: [1, 1], conv: [1, 1] }), 'log per skill ' + JSON.stringify(d0.days[today]));
ok(d0.goal === 10, 'default goal 10');
ok(run('progCount(progDay())') === 3, 'conventions not counted again towards the goal (Bidding practice counts the deal)');
// boards finished today count too; the toast fires once, when the count reaches the goal
const now = Date.now();
S.list.push(...Array.from({ length: 6 }, (_, i) => ({ date: now - i * 1000, role: 'passed', h: {} })));
ok(run('progCount(progDay())') === 9, 'boards count towards the goal');
ok(toasts.length === 0, 'no toast below the goal');
run("progLog('count', true)");
ok(toasts.length === 1 && /Daily goal reached: 10/.test(toasts[0]), 'toast at the goal: ' + toasts[0]);
run("progLog('count', false)");
ok(toasts.length === 1, 'no second toast the same day');
S.list.length = 0;

// compute(): streak, best, calendar, weekly buckets, from a made-up log and boards
const D = 864e5, NOW = run('progNum(Date.now())'), key = k => run(`progNumKey(${k})`);
const days = {};
for (const back of [0, 1, 2, 4, 5, 6, 7, 8, 30]) days[key(NOW - back)] = { lead: [back < 7 ? 4 : 1, 5] }; // 5 answers a day
days[key(NOW - 3)] = { lead: [1, 2] }; // short of the goal: breaks the run
const at = back => new Date((NOW - back) * D + 12 * 36e5 + new Date().getTimezoneOffset() * 6e4).getTime(); // local noon of that day
const boards = [
  { date: at(0), role: 'declarer', seat: 'S', par: {}, rv: { v: 1, decl: 0, def: 0, lead: 0 }, h: { contract: { declarer: 'S' } } },
  { date: at(1), role: 'declarer', seat: 'S', par: {}, lost: 6, rv: { v: 1, decl: 1, def: 0, lead: 0 }, h: { contract: { declarer: 'S' } } },
  { date: at(2), role: 'defender', seat: 'W', par: {}, rv: { v: 1, decl: 0, def: 0, lead: 1 }, h: { contract: { declarer: 'N' }, tricks: [{ cards: [{ seat: 'E' }] }] } },
  { date: at(9), role: 'defender', seat: 'E', par: {}, rv: { v: 1, decl: 0, def: 2, lead: 1 }, h: { contract: { declarer: 'N' }, tricks: [{ cards: [{ seat: 'E' }] }] } },
  { date: at(10), role: 'declarer', seat: 'S', rv: { v: 0, decl: 3 }, h: { contract: { declarer: 'S' } } }, // old review, no DD table: not judged
];
const p = P.compute({ goal: 5, days }, boards, NOW);
ok(p.today === 6, 'today: 5 answers + 1 board, got ' + p.today);
ok(p.streak === 3, 'streak: today, yesterday, two days ago (three days ago was short), got ' + p.streak);
ok(p.best === 5, 'best streak: 4 to 8 days ago, got ' + p.best);
ok(p.cal.length === 28 && p.cal[27].n === NOW && p.cal[27].c === 6 && p.cal[24].c === 2, 'calendar: 28 days ending today');
ok(JSON.stringify(p.skills.lead[0]) === JSON.stringify([4 * 6 + 1, 5 * 6 + 2]), 'lead this week ' + JSON.stringify(p.skills.lead[0]));
ok(JSON.stringify(p.skills.lead[1]) === JSON.stringify([2, 10]), 'lead last week ' + JSON.stringify(p.skills.lead[1]));
ok(JSON.stringify(p.skills.lead[4]) === JSON.stringify([1, 5]), 'lead 4 weeks ago (30 days) ' + JSON.stringify(p.skills.lead[4]));
ok(JSON.stringify(p.skills.contract[0]) === '[2,3]' && JSON.stringify(p.skills.contract[1]) === '[1,1]', 'contracts: judged with a DD table only ' + JSON.stringify(p.skills.contract));
ok(JSON.stringify(p.skills.pdecl[0]) === '[1,2]' && !p.skills.pdecl[1][1], 'declarer play: right when no trick given away; an old review not judged');
ok(JSON.stringify(p.skills.pdef[0]) === '[1,1]' && JSON.stringify(p.skills.pdef[1]) === '[0,1]', 'defence ' + JSON.stringify(p.skills.pdef));
ok(!p.skills.plead[0][1] && JSON.stringify(p.skills.plead[1]) === '[0,1]', 'opening lead only on boards where you led ' + JSON.stringify(p.skills.plead));

// trend: this week against the 7 weeks before, shown only with 3+ answers on both sides
const W8 = a => a.concat(Array.from({ length: 8 - a.length }, () => [0, 0]));
let t = P.trend(W8([[8, 10], [5, 10]]));
ok(t.pct === 80 && t.prevPct === 50 && t.change === 30, 'trend up 30 ' + JSON.stringify(t));
t = P.trend(W8([[1, 2], [5, 10]]));
ok(t.pct === 50 && t.change === null, 'too few this week: no change shown');
t = P.trend(W8([[0, 0], [5, 10]]));
ok(t.pct === null && t.change === null, 'nothing this week');
t = P.trend(W8([[2, 4], [0, 0], [3, 4]]));
ok(t.change === -25, 'down against older weeks ' + JSON.stringify(t));

// the cap: newest 400 days, and a broken store doesn't throw
const big = { v: 1, goal: 20, days: {} };
for (let i = 0; i < 405; i++) big.days[key(NOW - 1 - i)] = { fc: [1, 1] };
store['bridge-prog'] = JSON.stringify(big);
run("progLog('fc', true)");
const after = run('progData()');
ok(Object.keys(after.days).length === 400 && after.days[today] && !after.days[key(NOW - 405)] && after.goal === 20, 'keeps the newest 400 days and the goal');
store['bridge-prog'] = '{"days": 5}';
run("progLog('fc', false)");
ok(JSON.stringify(run('progData()').days[today]) === '{"fc":[0,1]}', 'a broken store starts again');
// the window's markup builds (no DOM needed) with empty data
store['bridge-prog'] = '';
run('Stats.list.length = 0');
ctx.redSym = s => s; ctx.esc = s => String(s);
const html = run('Progress.html()');
ok(/Your progress/.test(html) && /Today: 0 of 10/.test(html) && /from today on/.test(html), 'window markup with no data');

// A saved MiniBridge board can outlive the table that was waiting for the solver.
async function testMiniBridgeHistory() {
  let entry, html, requests = 0;
  const writes = [];
  const element = { addEventListener() { }, querySelector() { return element; }, querySelectorAll() { return []; } };
  ctx.modal = value => { html = value; return element; };
  ctx.$ = () => element;
  ctx.cShort = () => '1NT';
  ctx.Leaks = undefined;
  ctx.ddEntry = () => entry;
  ctx.requestDD = () => { requests++; };
  S.put = r => writes.push(structuredClone(r));
  loadPage('minibridge.js', ctx);
  const r = {
    id: 'mini', date: at(0), seat: 'S', mode: 'practice', role: 'declarer', score: 240,
    par: { ns: 200, c: null, ddT: 9 }, parImps: 1,
    h: { board: 1, mini: true, hands: {}, vul: 'None', contract: { level: 1, strain: 'N', doubled: 0, declarer: 'S' }, declTricks: 11, scoreNS: 240, other: null },
  };
  S.list.push(r);
  await S.show();
  ok(requests === 1, 'History asks for an outstanding MiniBridge comparison even when par is saved');
  ok(/<td class="num">240<\/td><td class="num"><\/td>/.test(html), 'pending MiniBridge comparison cell stays empty');
  entry = { done: true, table: { S: { N: 9, S: 10, H: 8, D: 7, C: 7 } } };
  await S.show();
  ok(r.h.other?.scoreNS === 420 && r.robotImps === -5 && r.parImps === 1, 'MiniBridge uses the 420-point comparison and keeps par separate');
  ok(/<td class="num">240<\/td><td class="num">-5<\/td>/.test(html), 'History displays -5 IMPs');
  await S.show();
  ok(writes.length === 1 && writes[0].h.other?.scoreNS === 420 && writes[0].robotImps === -5, 'the completed comparison persists once');
}

testMiniBridgeHistory().then(() => {
  console.log(JSON.stringify({ checks: n, bad }));
  if (bad) process.exitCode = 1;
}).catch(e => { console.error(e); process.exitCode = 1; });
