// The Double-dummy solver's pure helpers (js/solver.js): hand parsing, reading four hands, dealing the rest,
// the solver job of a position, declarer's tricks from a solve, the best cards, replaying a play.
//   node tests/solvertest.js [n]   (n random deals for the fill and replay checks, default 300)
const path = require('path'), assert = require('assert');
const J = f => path.join(__dirname, '..', 'js', f);
// the page's scripts share globals: run engine.js, ddplay.js and solver.js in one context
const vm = require('vm'), fs = require('fs');
const ctx = vm.createContext({ console });
for (const f of ['engine.js', 'ddplay.js']) vm.runInContext(fs.readFileSync(J(f), 'utf8'), ctx, { filename: f });
vm.runInContext('const handsKey = h => SEATS.map(s => h[s].join("")).join("|");', ctx);
vm.runInContext(fs.readFileSync(J('solver.js'), 'utf8').replace(/\nif \(typeof module[^\n]*\n?$/, '\n'), ctx, { filename: 'solver.js' });
const E = f => vm.runInContext(f, ctx);
const N = +process.argv[2] || 300;
let n = 0; const ok = (c, m) => { assert.ok(c, m); n++; };

// parsing
const P = E('svParse');
ok(JSON.stringify(P('AKQ2 J54 T92 832').cards) === JSON.stringify(['SA', 'SK', 'SQ', 'S2', 'HJ', 'H5', 'H4', 'DT', 'D9', 'D2', 'C8', 'C3', 'C2']), 'spaces');
ok(P('AKQ2.J54.T92.832').cards.length === 13 && P('S AKQ2 H J54 D T92 C 832').cards.length === 13 && P('♠AKQ2 ♥J54 ♦1092 ♣832').cards.length === 13, 'dots, letters, symbols, 10');
ok(JSON.stringify(P('- AKQJT98765432').cards) === JSON.stringify(E("SUITS").slice(1, 2).flatMap(() => [...'AKQJT98765432'].map(r => 'H' + r))), 'a void and a 13-card suit');
ok(P('AK').cards.length === 2 && P('').cards.length === 0 && P('- - - A').cards[0] === 'CA', 'part hands');
ok(/rank/.test(P('AKX').error) && /twice/.test(P('AA').error) && /Four suits/.test(P('A K Q J T').error) && /13/.test(P('AKQJT98765432 A').error), 'errors');
ok(/suit letter/.test(P('A S K').error), 'a rank before any suit letter');
// dot form keeps empty suits as voids (review r30 F1); a dash between suits separates them
const C = t => JSON.stringify(P(t).cards), H = (sp, he, di, cl) => JSON.stringify(E('sortHand')([...sp].map(r => 'S' + r).concat([...he].map(r => 'H' + r), [...di].map(r => 'D' + r), [...cl].map(r => 'C' + r))));
ok(C('AKQ2..T92.832') === H('AKQ2', '', 'T92', '832'), 'dots: a heart void');
ok(C('.J54.T92.832') === H('', 'J54', 'T92', '832'), 'dots: a spade void');
ok(C('AKQJ..T98765.432') === H('AKQJ', '', 'T98765', '432') && P('AKQJ..T98765.432').cards.length === 13, 'dots: a 13-card hand with a void');
ok(C('AKQ2.J54.T92.') === H('AKQ2', 'J54', 'T92', '') && C('AKQ2. J54 . T92.832') === H('AKQ2', 'J54', 'T92', '832'), 'dots: a club void, spaces around dots');
ok(C('AKQ2—J54') === H('AKQ2', 'J54', '', '') && C('AKQ2 — J54 T9') === H('AKQ2', '', 'J54', 'T9') && C('AKQ2-J54-T92-832') === H('AKQ2', 'J54', 'T92', '832'), 'dashes: between suits a separator, alone a void');
ok(/Four suits/.test(P('A.K.Q.J.T').error), 'dots: five groups');

// four hands, fill, text round trip
const rand = E("seededRand")('solvertest');
for (let i = 0; i < N; i++) {
  const h = E('deal')(rand), txt = {};
  for (const s of ['N', 'E', 'S', 'W']) txt[s] = E('svText')(h[s]);
  ctx.__t = txt; const r = E('svRead(__t)');
  ok(r.full && ['N', 'E', 'S', 'W'].every(s => JSON.stringify(r.hands[s]) === JSON.stringify(h[s])), 'svText -> svRead round trip');
  // keep a random part of each hand, deal the rest
  const part = {}; for (const s of ['N', 'E', 'S', 'W']) part[s] = h[s].filter(() => rand() < 0.4);
  ctx.__p = part; ctx.__r = rand; const f = E('svFill(__p, __r)');
  ok(f && ['N', 'E', 'S', 'W'].every(s => f[s].length === 13 && part[s].every(c => f[s].includes(c))) && new Set(['N', 'E', 'S', 'W'].flatMap(s => f[s])).size === 52, 'svFill keeps the given cards and completes 52');
}
ctx.__t = { N: 'A', E: '', S: 'A', W: '' };
ok(E('svRead(__t)').dup.card === 'SA', 'a card given twice');
ok(E('svFill({ N: ["SA"], E: ["SA"], S: [], W: [] })') === null, 'svFill refuses a duplicate');

// the job, declarer's tricks, best cards, replay
for (let i = 0; i < Math.min(N, 100); i++) {
  const h = E('deal')(rand); ctx.__h = h;
  const c = { level: 1 + Math.floor(rand() * 7), strain: 'SHDCN'[Math.floor(rand() * 5)], declarer: 'NESW'[Math.floor(rand() * 4)], doubled: 0 }; ctx.__c = c;
  const play = { tricks: [] }, cards = [];
  const k = Math.floor(rand() * 52);
  for (let j = 0; j < k; j++) { ctx.__pl = play; const s = E('playTurn(__pl, __c)'); const L = E(`legalPlays(__h, __pl, __c, ${JSON.stringify(s)})`); const card = L[Math.floor(rand() * L.length)]; E(`applyPlay(__pl, __c, ${JSON.stringify(s)}, ${JSON.stringify(card)})`); cards.push(card); }
  ctx.__cards = cards.concat(['ZZ']);
  const re = E('svReplay(__h, __c, __cards)'); ctx.__re = re;
  ok(JSON.stringify(E('svCards(__re)')) === JSON.stringify(cards), 'svReplay stops at the first illegal card and rebuilds the play');
  if (k < 52) {
    const job = E('svJob(__h, __c, __re)'); ctx.__job = job;
    const mover = E('playTurn(__re, __c)');
    ok(job.mover === mover && job.hands[mover].length === E(`remainingHand(__h, __re, ${JSON.stringify(mover)})`).length, 'job: the mover and its cards left');
    ok(job.trick.length === k % 4 && job.pbn.split(' ').length === 4, 'job: the cards of the current trick');
    ok(job.first === ['N', 'E', 'S', 'W'].indexOf(job.trick.length ? re.tricks[re.tricks.length - 1].leader : mover), 'job: the trick\'s leader');
    // a made-up solve: the mover's side takes x of the left tricks with each card
    const left = 13 - Math.floor(k / 4), r = {}; for (const card of job.hands[mover]) r[card] = Math.floor(rand() * (left + 1));
    ctx.__r2 = r; const d = E(`svDeclTricks(__r2, __c, __re, ${JSON.stringify(mover)})`);
    const won = E('tricksWon(__re, __c)'), onDecl = E(`sameSide(${JSON.stringify(mover)}, __c.declarer)`);
    ok(Object.keys(r).every(card => d[card] === won.decl + (onDecl ? r[card] : left - r[card])), 'declarer\'s tricks from the mover\'s');
    ctx.__d = d; const best = E(`svBest(__d, ${JSON.stringify(mover)}, __c)`), v = Object.values(d);
    ok(best.length && best.every(card => d[card] === (onDecl ? Math.max(...v) : Math.min(...v))), 'best cards: most for declarer, fewest for the defence');
  }
}
// polish31: positions DDS can't do (each hand one suit, no suit in two hands) worked out directly; others left to DDS
{
  const R = [...'AKQJT98765432'], F = { N: R.map(r => 'S' + r), E: R.map(r => 'H' + r), S: R.map(r => 'D' + r), W: R.map(r => 'C' + r) };
  ctx.__F = F;
  for (const decl of ['N', 'E', 'S', 'W']) for (const st of ['S', 'H', 'D', 'C', 'N']) {
    // the full-deal table (js/dds-worker.js): 13 with the trumps on declarer's side, else 0 (notrump 0)
    const want = st !== 'N' && E(`sameSide(SEATS[['S','H','D','C'].indexOf(${JSON.stringify(st)})], ${JSON.stringify(decl)})`) ? 13 : 0;
    ctx.__c = { level: 1, strain: st, declarer: decl, doubled: 0 }; ctx.__re = { tricks: [] };
    for (let k = 0; k < 52; k++) {
      const mover = E('playTurn(__re, __c)');
      ctx.__dr = E('svDirect(svJob(__F, __c, __re))');
      const d = ctx.__dr && E(`svDeclTricks(__dr, __c, __re, ${JSON.stringify(mover)})`);
      ok(d && Object.values(d).length === E(`legalPlays(__F, __re, __c, ${JSON.stringify(mover)})`).length && Object.values(d).every(x => x === want), `four whole suits ${decl} ${st} card ${k}: every card ${want} for declarer`);
      E(`applyPlay(__re, __c, ${JSON.stringify(mover)}, legalPlays(__F, __re, __c, ${JSON.stringify(mover)}).slice(-1)[0])`);
    }
    ok(E('tricksWon(__re, __c).decl') === want, 'played out: declarer took ' + want);
  }
  // a two-card ending: N leads spades, E's hearts are trumps, so E ruffs and cashes: N-S take 0; at notrump N cashes 2
  const job = (h, tr) => ({ trump: tr, first: 0, trick: [], hands: h, mover: 'N' });
  const two = { N: ['SA', 'SK'], E: ['H3', 'H2'], S: ['DA', 'DK'], W: ['C3', 'C2'] };
  ctx.__j = job(two, 1); ok(JSON.stringify(E('svDirect(__j)')) === '{"SA":0,"SK":0}', 'two cards, E ruffs');
  ctx.__j = job(two, 4); ok(JSON.stringify(E('svDirect(__j)')) === '{"SA":2,"SK":2}', 'two cards, notrump: the leader cashes');
  ctx.__j = job({ ...two, S: ['DA', 'SQ'] }, 4); ok(E('svDirect(__j)') === null, 'a suit in two hands: left to DDS');
  ctx.__j = job({ ...two, S: ['DA', 'CQ'] }, 4); ok(E('svDirect(__j)') === null, 'a hand of two suits: left to DDS');
  // review r31 F1: the last trick with two cards of a suit on the table goes by rank (and an overruff)
  ctx.__j = { trump: 4, first: 0, trick: ['S2', 'SK'], hands: { N: [], E: [], S: ['HA'], W: ['CA'] }, mover: 'S' }; ok(JSON.stringify(E('svDirect(__j)')) === '{"HA":0}', 'last trick: E\'s SK beats N\'s S2');
  ctx.__j = { trump: 1, first: 0, trick: ['SA', 'H2', 'HA'], hands: { N: [], E: [], S: [], W: ['CA'] }, mover: 'W' }; ok(JSON.stringify(E('svDirect(__j)')) === '{"CA":0}', 'last trick: S overruffs E');
  // random 1-3 card endings, 0-3 cards of the trick played, against a brute-force search (the reviewer's svrand.js)
  {
    const SE = ['N', 'E', 'S', 'W'], RK = '23456789TJQKA', side = x => SE.indexOf(x) & 1, rnd = E("seededRand('polish31-svdirect')"), ri = k => Math.floor(rnd() * k);
    const legalOf = (hand, tk) => { const f = tk.length ? hand.filter(c => c[0] === tk[0][0]) : []; return f.length ? f : hand; };
    const bf = (h, tk, ld, tr) => { // tricks for N-S from here, both sides playing their best
      if (tk.length === 4) { let w = 0; for (let i = 1; i < 4; i++) { const a = tk[w], b = tk[i]; if (b[0] === a[0] ? RK.indexOf(b[1]) > RK.indexOf(a[1]) : b[0] === tr) w = i; } const wi = (ld + w) & 3, ns = side(SE[wi]) ? 0 : 1; return SE.every(x => !h[x].length) ? ns : ns + bf(h, [], wi, tr); }
      const p = SE[(ld + tk.length) & 3]; let best = null;
      for (const c of legalOf(h[p], tk)) { const v = bf({ ...h, [p]: h[p].filter(x => x !== c) }, [...tk, c], ld, tr); if (best === null || (side(p) ? v < best : v > best)) best = v; }
      return best;
    };
    let seen = 0;
    for (let it = 0; it < 60000; it++) {
      const k = 1 + ri(3), deck = []; for (const x of 'SHDC') for (const r of RK) deck.push(x + r);
      const hands = {};
      if (rnd() < 0.6) { // mostly one or two suits a hand, so svDirect has something to answer
        const perm = ['S', 'H', 'D', 'C'].sort(() => rnd() - 0.5), pools = {}; SE.forEach((x, i) => { pools[x] = rnd() < 0.5 ? [perm[i]] : [perm[i], perm[ri(4)]]; });
        const used = new Set(); let good = true;
        for (const x of SE) { hands[x] = []; for (let j = 0; j < k; j++) { const cand = deck.filter(c => !used.has(c) && pools[x].includes(c[0])); if (!cand.length) { good = false; break; } const c = cand[ri(cand.length)]; used.add(c); hands[x].push(c); } if (!good) break; }
        if (!good) continue;
      } else { deck.sort(() => rnd() - 0.5); SE.forEach((x, i) => { hands[x] = deck.slice(i * k, i * k + k); }); }
      const ti = ri(5), tr = 'SHDC'[ti] || null, ld = ri(4), np = ri(4), tk = [], h = { ...hands };
      for (let i = 0; i < np; i++) { const p = SE[(ld + i) & 3], lg = legalOf(h[p], tk), c = lg[ri(lg.length)]; tk.push(c); h[p] = h[p].filter(x => x !== c); }
      const mover = SE[(ld + np) & 3];
      ctx.__j = { trump: ti, first: ld, trick: tk, hands: h, mover }; const d = E('svDirect(__j)'); if (!d) continue;
      seen++; const left = Math.max(...SE.map(x => hands[x].length));
      for (const c of Object.keys(d)) {
        const ns = bf({ ...h, [mover]: h[mover].filter(x => x !== c) }, [...tk, c], ld, tr), mine = side(mover) ? left - ns : ns;
        ok(legalOf(h[mover], tk).includes(c) && d[c] === mine, `svDirect ${JSON.stringify(ctx.__j)} ${c}: ${d[c]}, brute force ${mine}`);
      }
    }
    ok(seen > 5000, `svDirect answered ${seen} random endings`);
  }
  for (let i = 0; i < 50; i++) { ctx.__h = E('deal()'); ok(E("svDirect(svJob(__h, { level: 1, strain: 'N', declarer: 'S' }, { tricks: [] }))") === null, 'a random deal: left to DDS'); }
}
console.log(`solvertest: ${n} checks passed`);
