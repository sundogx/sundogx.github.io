// (round 39 leak39) Where the robots lose tricks against double dummy, at server strength (endgame search and rollouts on).
// Plays every board with js/bots.js in all four seats (BOT_EXP 'end' plus NEWEXP, server budgets: no t.local) and solves
// the real position double dummy at every decision with more than one distinct card. Each decision is one record: side,
// strain, cards left, zone (roll: 8-13 cards, end: 7 or fewer), decision (opening lead, lead, follow, discard, ruff), the
// position in the trick, the rule that chose the card (botWhyLast) and the engine (end: the endgame search ran and
// changed the card or kept the heuristic's; roll: a rollout ran, same; heur: neither ran), and the tricks it lost.
// For a decision that lost a trick it also asks whether a single-dummy player could have seen it: SD layouts of the cards
// the chooser cannot see (the shown voids kept, no auction inference), each solved double dummy; sdLoss = the chosen
// card's mean tricks below the best mean. sdLoss >= SDFIX (0.5) counts as fixable, else as DD hindsight.
// Usage: node tests/r39-leakmap.js [boards=1000] [seed=leak39] [workers=3]
// Env: NEWEXP=a,b (BOT_EXP, 'end' always added), NEWOFF=a,b (BOT_OFF), ROLL_*/END_* knobs, SD=layouts (12; 0: off),
// AUC=1 (also sdA: SD layouts that fit the auction, as the robots' endPool; AUCPOOL, AUCLPEN; SDSIDE=def: SD for that side only; SDF=sdA: report it), G=a,b (only these boards), DUMP=regex (print matching lost decisions; DUMPSD=x: sdLoss at least x), OUT=file.jsonl (every record), REPORT=file.jsonl (report from saved records, no play), BY=a,b (extra slice fields).
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os'), path = require('path'), fs = require('fs');

function report(recs, boards, extra) {
  if (process.env.SDF) for (const r of recs) { r.sd = r[process.env.SDF]; r.sdRc = r[process.env.SDF.replace('sd', 'sdRc')]; } // SDF=sdA: report the auction-aware SD measure
  const tot = { decl: 0, def: 0 };
  for (const r of recs) tot[r.side] += r.loss;
  console.log(`boards ${boards}, decisions ${recs.length}; tricks lost per board: declarer side ${(tot.decl / boards).toFixed(3)}, defenders ${(tot.def / boards).toFixed(3)}`);
  const slice = (title, keyf, min = 0.004) => {
    const m = {};
    for (const r of recs) { const k = keyf(r); if (k == null) continue; const a = m[k] || (m[k] = { n: 0, loss: 0, bad: 0, fix: 0, sdn: 0, sd: 0 }); a.n++; a.loss += r.loss; if (r.loss) a.bad++; if (r.sd != null) { a.sdn++; a.sd += r.sd; if (r.sd >= +(process.env.SDFIX || 0.5)) a.fix += r.loss; } }
    console.log(`\n== ${title}`);
    for (const [k, a] of Object.entries(m).sort((x, y) => y[1].loss - x[1].loss)) if (a.loss / boards >= min)
      console.log(`  ${k.padEnd(52)} lost/bd ${(a.loss / boards).toFixed(3)}  fixable/bd ${(a.fix / boards).toFixed(3)}  dec ${String(a.n).padStart(6)}  wrong ${(100 * a.bad / a.n).toFixed(1).padStart(4)}%${a.sdn ? `  mean sdLoss ${(a.sd / a.sdn).toFixed(2)}` : ''}`);
  };
  slice('side x strain x zone', r => `${r.side} ${r.st} ${r.zone}`);
  slice('side x zone x engine', r => `${r.side} ${r.zone} ${r.eng}`);
  slice('side x strain x decision', r => `${r.side} ${r.st} ${r.kind}`);
  slice('side x zone x decision x pos', r => `${r.side} ${r.zone} ${r.kind} ${r.pos}`);
  slice('side x cards left', r => `${r.side} left=${String(r.left).padStart(2)}`);
  slice('side x strain x decision x engine x rule (top)', r => `${r.side} ${r.st} ${r.kind} ${r.eng} ${r.why}`, 0.01);
  const rv = {}; for (const r of recs) if (r.rcLoss != null) { const k = `${r.side} ${r.st} ${r.kind}`; const a = rv[k] || (rv[k] = { n: 0, dd: 0, sd: 0, sdn: 0, better: 0, worse: 0 }); a.n++; a.dd += r.rcLoss - r.loss; if (r.rcLoss > r.loss) a.better++; if (r.rcLoss < r.loss) a.worse++; if (r.sdRc != null) { a.sdn++; a.sd += r.sdRc - r.sd; } }
  if (Object.keys(rv).length) { console.log('\n== rollout changes against the heuristic card (DD tricks gained per board; SD: mean gain over SD layouts per change)'); for (const [k, a] of Object.entries(rv).sort((x, y) => y[1].n - x[1].n)) console.log(`  ${k.padEnd(28)} changes ${String(a.n).padStart(5)}  DD gain/bd ${(a.dd / boards >= 0 ? '+' : '') + (a.dd / boards).toFixed(3)}  better ${a.better} worse ${a.worse}${a.sdn ? `  SD gain/change ${(a.sd / a.sdn).toFixed(3)}` : ''}`); }
  for (const f of extra) slice('by ' + f, r => `${r.side} ${r[f]}`);
}

if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'leak39', W = Math.max(1, +process.argv[4] || 3);
  const extra = (process.env.BY || '').split(',').filter(Boolean);
  if (process.env.REPORT) {
    const recs = [], bs = new Set();
    for (const l of fs.readFileSync(process.env.REPORT, 'utf8').split('\n')) if (l) { const r = JSON.parse(l); recs.push(r); bs.add(r.g); }
    report(recs, +process.env.BOARDS || bs.size, extra); return;
  }
  const t0 = Date.now(), recs = [];
  let done = 0, next = 0, live = W, boards = 0;
  const out = process.env.OUT ? fs.openSync(process.env.OUT, 'w') : null;
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const GL = process.env.G ? process.env.G.split(',').map(Number) : null; // G=a,b: only these boards (with DUMP)
    const feed = () => wk.postMessage(GL ? (next < GL.length ? GL[next++] : -1) : next < N ? next++ : -1);
    wk.on('message', m => {
      if (m.ready) return feed();
      done++; if (m.played) boards++;
      for (const r of m.recs || []) { recs.push(r); if (out) fs.writeSync(out, JSON.stringify(r) + '\n'); }
      if (done % 100 === 0) console.error(`.. ${done} boards, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
      feed();
    });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) { console.log(`seed ${seed}, ${done} boards dealt, ${((Date.now() - t0) / 1000).toFixed(0)} s`); report(recs, boards, extra); } });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const B = require('../js/bots.js'), D = require('../js/ddplay.js');
  for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k];
  const OFFS = process.env.NEWOFF != null ? process.env.NEWOFF.split(',').filter(Boolean) : undefined;
  const EXPS = ['end', ...(process.env.NEWEXP || '').split(',').filter(Boolean)];
  const SD = process.env.SD != null ? +process.env.SD : 12;
  const create = require(path.join(__dirname, '..', 'js', 'wasm', 'compiled.js'));
  const { seed } = workerData;
  let solve = null;
  const play = (t, s) => {
    globalThis.BOT_OFF = OFFS; globalThis.BOT_EXP = EXPS;
    const rs = B.botRollStats(), es = B.botEndStats(), rc0 = rs.calls, ec0 = es.calls;
    globalThis.ROLL_CLAST = null; if (process.env.CDBG) globalThis.ROLL_CDBG = 1;
    try { const card = B.botPlay(t, s); const cl = globalThis.ROLL_CLAST; if (cl) return { card, why: B.botWhyLast(), roll: rs.calls > rc0, end: es.calls > ec0, cl }; return { card, why: B.botWhyLast(), roll: rs.calls > rc0, end: es.calls > ec0 }; }
    finally { globalThis.BOT_OFF = undefined; globalThis.BOT_EXP = undefined; }
  };
  // SD layouts: deal the chooser's unseen cards at random to the hidden hands (their lengths kept, no card in a suit the hand showed out of)
  const sdLayouts = (rem, hidden, voids, rand, n) => {
    const pool = hidden.flatMap(s => rem[s]), lays = [];
    for (let k = 0, tries = 0; k < n && tries < 40 * n; tries++) {
      const cap = {}, h = {}; for (const s of hidden) { cap[s] = rem[s].length; h[s] = []; }
      const p = pool.slice(); for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [p[i], p[j]] = [p[j], p[i]]; }
      // most constrained cards first: suits fewer hands may hold
      p.sort((a, b) => hidden.filter(s => !voids[s].has(a[0])).length - hidden.filter(s => !voids[s].has(b[0])).length);
      let ok = true;
      for (const c of p) {
        const el = hidden.filter(s => cap[s] > 0 && !voids[s].has(c[0])); if (!el.length) { ok = false; break; }
        let x = rand() * el.reduce((a, s) => a + cap[s], 0), pick = el[0]; for (const s of el) { x -= cap[s]; if (x < 0) { pick = s; break; } }
        h[pick].push(c); cap[pick]--;
      }
      if (!ok) continue;
      lays.push(h); k++;
    }
    return lays;
  };
  // AUC=1 (round 41 auc41): the SD layouts fit the auction as the robots' own endgame search and rollouts read it (js/bots.js
  // endPool): a pool of AUCPOOL (256 = END_POOL) layouts, each hidden hand's whole 13 cards scored against endLimits (DD
  // auction limits, defenders' penalty double read as in ddEndXpen; ddSeatPen), plus AUCLPEN (3 = ROLL_ELPEN) when the
  // opening leader is hidden and would not have led that card from the layout's suit (leadCards); the best-fitting first.
  const AUC = +process.env.AUC || 0, SDSIDE = process.env.SDSIDE || '', AUCPOOL = +process.env.AUCPOOL || 256, AUCLPEN = process.env.AUCLPEN != null ? +process.env.AUCLPEN : 3;
  const aucLayouts = (t, rem, hidden, voids, rand, n) => {
    const lims = {}, played = {}; for (const s of hidden) { lims[s] = D.ddEndXpen(t.auction, s, t.vul, D.ddAuctionLimits(t.auction, s, t.vul, true, true, {})); played[s] = []; }
    for (const x of t.play.tricks) for (const pc of x.cards) if (played[pc.seat]) played[pc.seat].push(pc.card);
    const ol = t.play.tricks.length ? t.play.tricks[0].cards[0] : null, olh = ol && hidden.includes(ol.seat) ? ol : null;
    const pool = sdLayouts(rem, hidden, voids, rand, AUCPOOL).map(h => {
      let p = 0; for (const s of hidden) p += D.ddSeatPen(lims[s], h[s].concat(played[s]));
      if (olh && AUCLPEN) { const full = h[olh.seat].concat(played[olh.seat]); if (!leadCards(full.filter(c => c[0] === olh.card[0]), t.contract.strain).includes(olh.card)) p += AUCLPEN; }
      return { h, p };
    });
    pool.sort((a, b) => a.p - b.p); // (stable: random order within a penalty)
    return pool.slice(0, n).map(x => x.h);
  };
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g), srand = seededRand('sd:' + seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction);
    if (!ct) return parentPort.postMessage({ g, played: false });
    const recs = [], t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct);
      const { card, why, roll, end, cl } = play(t, s);
      const view = D.ddView(t, s), legal = D.ddLegal(view);
      if (legal.length > 1 && D.ddClasses(view, legal).length > 1) {
        const rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
        const r = await solve(D.ddJob(view, rem));
        const best = Math.max(...Object.values(r)), loss = best - r[card];
        const tr = currentTrick(t.play), pos = tr ? tr.cards.length : 0, left = rem[s].length;
        const chooser = s === partnerOf(ct.declarer) ? ct.declarer : s, side = sameSide(chooser, ct.declarer) ? 'decl' : 'def';
        const kind = i === 0 ? 'olead' : pos === 0 ? 'lead' : suitOf(card) === suitOf(tr.cards[0].card) ? 'follow' : ct.strain !== 'N' && suitOf(card) === ct.strain ? 'ruff' : 'discard';
        const eng = end ? (why === 'endSim' ? 'end*' : 'end=') : roll ? (why === 'roll' ? 'roll*' : 'roll=') : 'heur';
        const rec = { g, side, st: ct.strain === 'N' ? 'NT' : 'suit', ct: contractText(ct), left, zone: left <= 7 ? 'end' : 'roll', kind, pos, why, eng, loss, card, best: Object.keys(r).filter(k => r[k] === best).join(',') };
        if (cl) { rec.cands = cl.cands.join(','); rec.opts = cl.opts.join(','); rec.legal = legal.length; }
        let rc = null; // a rollout changed the card: the heuristic's own (BOT_OFF roll) and its loss
        if (eng === 'roll*') { globalThis.BOT_OFF = [...(OFFS || []), 'roll']; globalThis.BOT_EXP = EXPS; rc = B.botPlay(t, s); globalThis.BOT_OFF = undefined; globalThis.BOT_EXP = undefined; if (r[rc] != null) { rec.rc = rc; rec.rcLoss = best - r[rc]; } else rc = null; }
        if ((loss > 0 || rc) && SD > 0 && !(SDSIDE && AUC && side !== SDSIDE)) {
          const vis = new Set([chooser]); if (side === 'decl') { vis.add(ct.declarer); vis.add(partnerOf(ct.declarer)); } else if (i > 0) vis.add(partnerOf(ct.declarer));
          const hidden = SEATS.filter(x => !vis.has(x)), voids = {}; for (const x of hidden) voids[x] = new Set();
          for (const x of t.play.tricks) for (const pc of x.cards.slice(1)) if (voids[pc.seat] && pc.card[0] !== x.cards[0].card[0]) voids[pc.seat].add(x.cards[0].card[0]);
          for (const a of AUC ? [0, 1] : [0]) { // AUC: the plain SD measure (sd ...) and the auction-aware one (sdA ...), same decisions
            if (!a && SDSIDE && side !== SDSIDE) continue;
            const sum = {}; let n = 0;
            for (const lay of a ? aucLayouts(t, rem, hidden, voids, srand, SD) : sdLayouts(rem, hidden, voids, srand, SD)) {
              const hh = { ...rem, ...lay }, rr = await solve(D.ddJob(view, hh)); n++;
              for (const k of Object.keys(rr)) sum[k] = (sum[k] || 0) + rr[k];
            }
            const A = a ? 'A' : '';
            if (n) { const mb = Math.max(...Object.values(sum)) / n; rec['sd' + A] = +(mb - (sum[card] != null ? sum[card] / n : mb)).toFixed(3); rec['sdn' + A] = n; rec['sdBest' + A] = Object.keys(sum).filter(k => sum[k] / n === mb).join(','); if (rc && sum[rc] != null) rec['sdRc' + A] = +(mb - sum[rc] / n).toFixed(3); }
          }
        }
        recs.push(rec);
        if (process.env.DUMP && loss > 0 && ((AUC ? rec.sdA : rec.sd) || 0) >= +(process.env.DUMPSD || 0) && new RegExp(process.env.DUMP).test(`${side} ${rec.st} ${rec.zone} ${kind} ${pos} ${eng} ${why}`)) { // DUMP=regex: print the position
          const sh = h => SUITS.map(su => su + (h.filter(x => suitOf(x) === su).map(x => x[1]).join('') || '-')).join(' ');
          const tw = tricksWon(t.play, ct);
          console.log(`\n#${g} ${rec.ct} by ${ct.declarer}, trick ${t.play.tricks.length + (pos ? 0 : 1)} (decl ${tw.decl}, def ${tw.def}), ${s} to play: ${side} ${kind} ${eng} why=${why}; auction ${auction.map(a => a.call).join(' ')}`);
          console.log('  played: ' + t.play.tricks.map(x => x.leader + ':' + x.cards.map(pc => pc.card).join(' ')).join(' | '));
          for (const x of SEATS) console.log(`  ${x}${x === ct.declarer ? '*' : x === partnerOf(ct.declarer) ? 'd' : ' '} ${sh(rem[x])}`);
          console.log(`  played ${card} (${r[card]}), best ${rec.best} (${best}); sdLoss ${rec.sd}${AUC ? `, auction-aware ${rec.sdA} (best ${rec.sdBestA})` : ''}`);
        }
      }
      applyPlay(t.play, ct, s, card);
    }
    parentPort.postMessage({ g, played: true, recs });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(__dirname, '..', 'js', 'wasm', 'compiled.wasm')));
    solve = D.ddSolver(create, mod);
    parentPort.postMessage({ ready: true });
  })();
}
