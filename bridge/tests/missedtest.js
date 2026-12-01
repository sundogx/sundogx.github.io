// Missed problems come back (js/defence.js dfMiss*, js/declarer.js dcMiss*): the saved problem survives a JSON round trip
// with every field the screen reads, tampered or broken saves are dropped entry by entry, the list is capped and has
// no repeats, and the schedule (1, 3, 7 days or 5, 15, 40 other problems; learned after three right in a row; wrong
// back to box 0) and the choice of the next problem (due only, never the same one twice in a row, the menu's group).
// node tests/missedtest.js
const E = require('../js/engine.js');
Object.assign(globalThis, E);
Object.assign(globalThis, require('../js/leads.js'));
const B = require('../js/bots.js');
globalThis.botCall = B.botCall; globalThis.botPlay = B.botPlay;
const D = require('../js/ddplay.js');
Object.assign(globalThis, D); globalThis.DD_TRUMP = { S: 0, H: 1, D: 2, C: 3, N: 4 };
const F = require('../js/defence.js'), C = require('../js/declarer.js');
const fs = require('fs'), path = require('path');
const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
let fails = 0;
const ok = (c, m) => { if (!c) { if (fails < 30) console.log('FAIL', m); fails++; process.exitCode = 1; } };
const clone = x => JSON.parse(JSON.stringify(x));

async function suite(name, X, pre, make, solve) {
  const P = k => X[pre + k];
  const MISS = X[pre.toUpperCase() + '_MISS'];
  const rand = E.seededRand('missed-' + name), probs = [];
  for (let i = 0; i < 40 && probs.length < 3; i++) { const p = await make(solve, rand, 1); if (p) probs.push(p); }
  ok(probs.length === 3, name + ': three problems found');
  const clean = P('ProbClean'), mclean = P('MissClean'), add = P('MissAdd'), grade = P('MissGrade'), pick = P('MissPick'), due = P('MissDue'), id = P('MissId'), text = P('MissText');
  // a JSON round trip keeps every field the screen reads (the count too)
  for (const p of probs) {
    const q = clean(clone(p));
    ok(q, name + ': real problem kept');
    if (!q) continue;
    for (const k of ['dealer', 'vul', 'hands', 'auction', 'contract', 'tricks', 'seat', 'legal', 'dd', 'best', 'robot', 'won', 'kind', 'samp', 'lines', 'count'])
      ok(k === 'hands' ? SEATS.every(s => q.hands[s].join() === p.hands[s].join()) : JSON.stringify(q[k]) === JSON.stringify(k === 'contract' ? { level: p[k].level, strain: p[k].strain, doubled: p[k].doubled || 0, declarer: p[k].declarer } : p[k]), name + ': field kept ' + k);
    ok(JSON.stringify(clone(p)).length < 12000, name + ': problem is small (' + JSON.stringify(p).length + ' bytes)');
  }
  // tampered problems are dropped (or lose only their count)
  const p0 = probs[0], bad = [
    q => { q.hands.N[0] = q.hands.S[0]; }, q => { q.hands.W.pop(); }, q => { q.seat = 'Q'; }, q => { q.legal = []; },
    q => { q.legal.push('ZZ'); }, q => { q.dd[q.legal[0]] = 'x'; }, q => { q.best = q.legal.slice(); }, q => { q.robot = 'S1'; },
    q => { q.kind.title = '<img src=x onerror=alert(1)>'; }, q => { q.samp = null; }, q => { q.lines[0].line[0].card = '<b>'; },
    q => { q.contract.level = 9; }, q => { q.auction[0].call = '<x>'; }, q => { q.tricks[0].cards[0].card = q.tricks[0].cards[0].seat === 'N' ? q.hands.S[0] : q.hands.N[0]; },
    q => { q.won = { def: -1, decl: 0 }; }, q => { q.kind.id = 'constructor'; }, q => { q.kind.id = 'toString'; }, q => { q.kind.id = '__proto__'; },
    q => { q.kind.id = 'nosuchkind'; }, q => { q.contract.strain = ['N']; }, q => { q.contract.strain = 'NT'; }, q => { q.vul = 'All'; }, q => { delete q.hands; }, q => { q.auction = 'P P P P'; },
  ];
  bad.forEach((f, i) => { const q = clone(p0); f(q); ok(clean(q) === null, name + ': tampered problem dropped #' + i); });
  // the clean copy is rebuilt: unknown keys dropped at every level, nothing shared with the saved object
  {
    const q = clone(p0); q.evil = 1; q.hands.evil = 2; q.contract.evil = 3; q.auction[0].evil = 4; q.tricks[0].evil = 5; q.tricks[0].cards[0].evil = 6;
    q.dd.ZZ = 7; q.won.evil = 8; q.kind.evil = 9; q.samp.evil = 10; q.samp.avg.ZZ = 11; q.lines[0].evil = 12; q.lines[0].line[0].evil = 13;
    if (q.count) { q.count.evil = 14; q.count.played.evil = 15; if (q.count.outs[0]) q.count.outs[0].evil = 16; }
    const r = clean(q);
    ok(r && !/evil|ZZ/.test(JSON.stringify(r)), name + ': unknown keys dropped everywhere');
    ok(r && r.hands.N !== q.hands.N && r.tricks[0] !== q.tricks[0] && r.lines[0].line !== q.lines[0].line && r.samp.avg !== q.samp.avg && (!r.count || r.count.played !== q.count.played), name + ': nothing shared with the saved object');
  }
  { const q = clone(p0); q.count = { you: 'many' }; const r = clean(q); ok(r && r.count === null, name + ': bad count dropped, problem kept'); }
  ok(clean(null) === null && clean('x') === null && clean([]) === null, name + ': junk dropped');
  // the list: junk entries dropped, repeats dropped, capped
  const now = 1e12;
  let list = [];
  list = add(list, probs[0], now, 10);
  ok(list.length === 1 && list[0].box === 0 && list[0].due === now + 864e5 && list[0].at === 15, name + ': missed -> box 0, back in a day or 5 problems');
  ok(text(list[0], true) === 'Saved in Review missed: it comes back tomorrow or after 5 other problems.', name + ': saved text');
  list = add(list, probs[1], now, 11); list = add(list, probs[0], now, 12);
  ok(list.length === 2 && list[0].id === id(probs[0]) && list[0].at === 17, name + ': missed again: first, no repeat');
  const saved = clone({ v: 1, items: list.concat([null, 5, { id: 'x', p: {}, box: 0, due: 1, at: 1 }, { ...clone(list[0]), box: 7 }, clone(list[1])]) });
  const back = mclean(saved);
  ok(back.length === 2 && back[0].id === list[0].id && back[1].id === list[1].id, name + ': clean drops junk and repeats');
  ok(mclean(null).length === 0 && mclean({ items: 'x' }).length === 0 && mclean([1]).length === 0, name + ': clean of junk is empty');
  let big = []; for (let i = 0; i < MISS.MAX + 5; i++) big = add(big, { ...probs[i % 3], hands: { ...probs[i % 3].hands, N: probs[i % 3].hands.N.slice(i % 13).concat(probs[i % 3].hands.N.slice(0, i % 13)) }, tricks: probs[i % 3].tricks.slice(0, 1 + (i % 2)) }, now, i);
  ok(big.length === MISS.MAX && new Set(big.map(x => x.id)).size === MISS.MAX, name + ': list capped at ' + MISS.MAX);
  { const many = []; for (let i = 0; i < MISS.MAX + 5; i++) many.push({ id: String(i), p: clone(probs[i % 3]), box: 0, due: now, at: 0 }); ok(mclean({ items: many }).length <= MISS.MAX, name + ': clean caps too'); }
  // the schedule: due by days or by problems answered, whichever first
  const it = list[0];
  ok(!due(it, now + 864e5 - 1, 16) && due(it, now + 864e5, 16) && due(it, now, 17), name + ': due after a day or 5 problems');
  ok(pick(list, now, 12, 'all', null, false) === null, name + ': nothing due at once');
  ok(pick([it], now, 17, 'all', null, false).id === it.id, name + ': due after 5 other problems');
  ok(pick([it], now, 17, 'all', it.id, false) === null, name + ': not the same one twice in a row');
  ok(pick(list, now, 17, 'all', null, false).id === list[1].id && pick(list, now, 17, 'all', list[1].id, false).id === it.id, name + ': the earliest due first');
  ok(pick(list, now, 12, 'all', it.id, true).id === list[1].id && pick([it], now, 12, 'all', it.id, true).id === it.id, name + ': review all: the other one, or the only one');
  const groups = X[pre.toUpperCase() + '_GROUPS'].map(g => g[0]).filter(g => g !== 'all');
  const gIn = groups.find(g => X[pre + 'GroupOf'](it.p.kind.id, g)), gOut = groups.find(g => !X[pre + 'GroupOf'](it.p.kind.id, g));
  ok(pick([it], now, 99, gIn, null, false).id === it.id && pick([it], now, 99, gOut, null, false) === null, name + ': due ones follow the menu group');
  // grading: right moves up a box (3 days, then 7), learned after three right; wrong back to box 0
  let g = grade(list, it.id, true, now, 20);
  ok(g.it.box === 1 && g.it.due === now + 3 * 864e5 && g.it.at === 35 && g.list.length === 2, name + ': right -> box 1 (3 days / 15)');
  ok(text(g.it, false) === 'It comes back in 3 days or after 15 other problems.', name + ': box 1 text');
  g = grade(g.list, it.id, true, now, 21);
  ok(g.it.box === 2 && g.it.due === now + 7 * 864e5 && g.it.at === 61, name + ': right -> box 2 (7 days / 40)');
  const w = grade(g.list, it.id, false, now, 22);
  ok(w.it.box === 0 && w.it.at === 27 && w.list.length === 2, name + ': wrong -> box 0');
  g = grade(g.list, it.id, true, now, 22);
  ok(g.list.length === 1 && g.list[0].id !== it.id && g.it.box === 3 && /learned/.test(text(g.it, false)), name + ': three right: learned, dropped');
  // a practice repeat before it is due: right leaves it as it was; wrong still sends it back to box 0
  {
    const b1 = grade(list, it.id, true, now, 20), e = grade(b1.list, it.id, true, now + 1000, 21, false);
    ok(e.early && e.list === b1.list && e.it.box === 1 && e.it.due === b1.it.due, name + ': right before due: no promotion');
    ok(/not counted in your score/.test(text(e.it, false, true)), name + ': practice text');
    const ew = grade(b1.list, it.id, false, now + 1000, 21, false);
    ok(!ew.early && ew.it.box === 0, name + ': wrong before due: box 0');
    let L = list; for (let i = 0; i < 5; i++) L = grade(L, it.id, true, now + i, 12, false).list;
    ok(L.find(x => x.id === it.id).box === 0, name + ': five quick right answers in Review missed do not learn it');
    ok(/Not saved/.test(text(list[0], true, false, false)), name + ': storage failed text');
  }
  ok(grade(g.list, 'nope', true, now, 1).it === null, name + ': unknown id ignored');
  // what is saved is what comes back
  const round = mclean(clone({ v: 1, items: w.list }));
  ok(round.length === 2 && round[0].box === w.list[0].box && round[0].due === w.list[0].due && round[0].at === w.list[0].at, name + ': schedule survives saving');
}

(async () => {
  const create = require(path.join(wasmDir, 'compiled.js'));
  const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
  const solve = D.ddSolver(create, mod);
  await suite('defence', F, 'df', F.dfMake, solve);
  await suite('declarer', C, 'dc', C.dcMake, solve);
  console.log(fails ? `missedtest: ${fails} failures` : 'missedtest: ok');
})();
