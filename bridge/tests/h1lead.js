// (round 66 h1) copy of tests/r32-stim-eq.js: a human opening leader. HLEAD=var: the opening leader is a person
// (t.seats[leader].kind 'human', the other seats robots) who leads by another common method (hLead below: a random one of
// botLead's two best-scored suits, K from AK, 3rd best from an even number of cards, lowest / 5th best from an odd number,
// low from three small); HLEAD=bot: a person who leads botLead's card; HLEAD=robot (or unset): all robots, botLead.
// The rest of the person's play is the robots' (botPlay). BDUMP=file: per-board IMPs and tricks.
// (round 32 dec32) copy of tests/r19-stim.js; the leak report also splits the declaring side by cards left and by rule within each kind of decision.
// OLDOFF=a,b: BOT_OFF for the old heuristic (with BASE=js/bots.js: OLDOFF=roll is the shipped code without
// the rollouts). (round 19 copy of tests/r18-stim.js: env ROLL_*=x set globalThis.ROLL_* (js/bots.js botRollout knobs); reports
// the rollout's calls, cards played and decisions changed per board, and its time per call)
// (round 18 copy of tests/heurstim.js: SIDE=decl|def plays only the base and that side's playout, half the time)
// Heuristic card play (js/bots.js botPlay) against the previous heuristic (tests/fixtures/basebots5.js), paired:
// the same deals, the same robot auctions and contracts; only one side's card play changes.
// Usage: node tests/heurstim.js [boards=2000] [mode=cmp] [seed=heurstim] [workers=cores-2]
//   cmp   decl: declarer and dummy play the new heuristic, defenders the old one
//         def:  the defenders play the new heuristic (opening lead included), declarer the old one
//         Reports IMPs and tricks per board for the side that changed (mean ± standard error), and for the old
//         and new heuristic (all four seats) the declarer's tricks against the double-dummy result of the deal.
//   leak  plays every board with one heuristic in all four seats (LEAK=new or old, default new) and solves the
//         real position double-dummy at every decision with more than one distinct card: the tricks the chosen card
//         costs against the best card, totalled by category (side, strain, position in the trick, and the
//         rule in botPlay that chose the card, from botWhyLast() in js/bots.js).
// OLDEXP=a,b: experiments on for the old heuristic (BASE=js/bots.js NEWEXP=a,b OLDEXP=a measures b on top of a).
// NEWOFF=a,b sets globalThis.BOT_OFF (the features switched off) for the new heuristic only, e.g. NEWOFF=fin,hold.
// XONLY=1: only boards whose contract was doubled (the rest are bid but not played or counted).
// LOCAL=1: the tables are the page's (t.local: js/bots.js uses its page budgets).
// OVER=k: every contract is doubled and its level set so declarer needs k tricks more than double dummy (an overbid
// doubled; the auction stays the robots' own).
// BASE=path compares against another copy of bots.js instead of the frozen fixture; NEW=path replaces js/bots.js.
// Double-dummy solves of real positions are cached on disk (tests/simcache.js cachedSolve, keyed by the position; valid
// while only the robots' code changes), so a rerun on the same seed mostly skips the solver. NOCACHE=1 switches it off.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const os = require('os'), path = require('path'), fs = require('fs');

if (isMainThread) {
  const N = +process.argv[2] || 2000, mode = process.argv[3] || 'cmp', seed = process.argv[4] || 'heurstim';
  const W = Math.max(1, +process.argv[5] || Math.max(1, os.cpus().length - 2));
  const t0 = Date.now();
  const acc = {}; const add = (k, x) => { const a = acc[k] || (acc[k] = { n: 0, s: 0, s2: 0, nz: 0 }); a.n++; a.s += x; a.s2 += x * x; if (x) a.nz++; };
  const leak = {}; const addLeak = (k, loss) => { const a = leak[k] || (leak[k] = { n: 0, loss: 0, bad: 0 }); a.n++; a.loss += loss; if (loss) a.bad++; };
  let done = 0, next = 0, live = W, boards = 0;
  const fmt = (k, d = 3) => { const a = acc[k]; if (!a) return '-'; const m = a.s / a.n, se = Math.sqrt(Math.max(0, a.s2 / a.n - m * m) / a.n); return `${m >= 0 ? '+' : ''}${m.toFixed(d)} ± ${se.toFixed(d)}`; };
  const report = () => {
    console.log(`boards ${done} (${boards} played, mode ${mode}, seed ${seed}, ${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    if (mode === 'cmp') {
      for (const v of ['decl', 'def', 'both']) if (acc[v + 'Imp']) console.log(`  ${v.padEnd(5)} IMPs/board ${fmt(v + 'Imp')}   tricks/board ${fmt(v + 'Tr')}   changed ${acc[v + 'Tr'].nz}/${acc[v + 'Tr'].n}`);
      for (const k of ['rollCalls', 'rollChanged', 'rollMs', 'rollCards', 'rollMax', 'rollMsPerCall', 'newMsCard', 'newMaxMs']) if (acc[k]) console.log(`  ${k} per board ${fmt(k)}`);
      if (acc.oldDD) console.log(`  declarer tricks vs double dummy: old ${fmt('oldDD')}, new ${fmt('newDD')}  (suit: old ${fmt('oldDDs')}, new ${fmt('newDDs')}; NT: old ${fmt('oldDDn')}, new ${fmt('newDDn')})`);
    } else {
      const rows = Object.entries(leak).sort((a, b) => b[1].loss - a[1].loss);
      const tot = { decl: 0, def: 0 }; for (const [k, a] of rows) if (/^side /.test(k)) tot[k.slice(5)] = a.loss;
      console.log(`  tricks lost per board: declarer side ${(tot.decl / boards).toFixed(3)}, defenders ${(tot.def / boards).toFixed(3)}`);
      for (const [k, a] of rows) if (!/^side /.test(k) && (a.loss / boards >= 0.004 || /roll gain/.test(k))) console.log(`  ${k.padEnd(40)} lost/board ${(a.loss / boards).toFixed(3)}   decisions ${a.n}  wrong ${a.bad} (${(100 * a.bad / a.n).toFixed(1)}%)`);
    }
  };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { mode, seed } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => {
      if (m.ready) return feed();
      done++;
      if (m.played) boards++;
      for (const [k, x] of m.vals || []) { if (k.startsWith('_base:')) { if (process.env.BASECACHE) fs.appendFileSync(process.env.BASECACHE, JSON.stringify([k.slice(6), x]) + '\n'); continue; } add(k, x); }
      for (const [k, x] of m.leaks || []) addLeak(k, x);
      if (process.env.BDUMP && m.played) fs.appendFileSync(process.env.BDUMP, JSON.stringify([m.g, (m.vals || []).filter(v => /Imp$|Tr$/.test(v[0]))]) + '\n'); // per-board results
      if (done % 500 === 0) report();
      feed();
    });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  const NEWB = require(process.env.NEW ? path.resolve(process.env.NEW) : '../js/bots.js');
  const OLDB = require(process.env.BASE ? path.resolve(process.env.BASE) : './fixtures/basebots5.js');
  const D = require('../js/ddplay.js');
  for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k]; // (round 31: END_* too, botEndgame's knobs)
  const NEWOFF = process.env.NEWOFF != null ? process.env.NEWOFF.split(',').filter(Boolean) : undefined;
  const NEWEXP = (process.env.NEWEXP || '').split(',').filter(Boolean); // experiment switches (globalThis.BOT_EXP)
  let newMs = 0, newMax = 0, newN = 0;
  const newPlay = (t, s) => { globalThis.BOT_OFF = NEWOFF; globalThis.BOT_EXP = NEWEXP; const t0 = process.hrtime.bigint(); const c = NEWB.botPlay(t, s); const dt = Number(process.hrtime.bigint() - t0) / 1e6; newMs += dt; newN++; if (dt > newMax) newMax = dt; globalThis.BOT_OFF = undefined; globalThis.BOT_EXP = undefined; return c; };
  const OLDEXP = (process.env.OLDEXP || '').split(',').filter(Boolean); // experiments for the old heuristic (with BASE=js/bots.js)
  const OLDOFF = process.env.OLDOFF != null ? process.env.OLDOFF.split(',').filter(Boolean) : undefined; // BOT_OFF for the old heuristic
  // (round 22) OLDROLL_X=v: the old side's rollout knob ROLL_X (e.g. OLDROLL_CARDS=150 against ROLL_CARDS=200 for the new side)
  const OLDROLL = Object.keys(process.env).filter(k => /^OLD(ROLL|END)_/.test(k)).map(k => [k.slice(3), process.env[k]]); // (round 31: OLDEND_X too)
  const oldPlay = (t, s) => {
    globalThis.BOT_OFF = OLDOFF; globalThis.BOT_EXP = OLDEXP;
    const sv = OLDROLL.map(([k, v]) => { const o = [k, k in globalThis, globalThis[k]]; globalThis[k] = v; return o; });
    try { return OLDB.botPlay(t, s); } finally { for (const [k, had, o] of sv) { if (had) globalThis[k] = o; else delete globalThis[k]; } globalThis.BOT_EXP = undefined; }
  };
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm');
  const create = require(path.join(wasmDir, 'compiled.js'));
  const { mode, seed } = workerData;
  let solve = null;
  const baseMap = new Map();
  if (process.env.BASECACHE) try { for (const l of fs.readFileSync(process.env.BASECACHE, 'utf8').split('\n')) if (l) { const [k, v] = JSON.parse(l); baseMap.set(k, v); } } catch (e) { /* none yet */ }
  const EQ = require('./eqrand.js'), EQSIDE = process.env.SIDE || '';
  const L = require('../js/leads.js'), HLEAD = process.env.HLEAD || 'robot';
  const LWB_NR = L.LEAD_WB.S.map((w, i) => ['single', 'singleHigh'].includes(L.LEAD_FEATURES[i]) ? 0 : w);
  const hCard = (cards, strain) => { // the person's card in a suit
    const h = cards.slice().sort((a, b) => rankOf(b) - rankOf(a)), n = h.length, r = h.map(rankOf), nt = strain === 'N';
    if (n <= 2) return h[0];
    if (r[0] === 12 && r[1] === 11) return h[1]; // K from AK
    if (r[0] >= 8 && r[0] - r[1] === 1) return h[0]; // top of touching honours
    if (r[1] >= 7 && r[1] - r[2] === 1 && r[0] - r[1] >= 2 && (nt || r[0] !== 12)) return h[1]; // interior sequence
    if (!nt && r[0] === 12) return h[0];
    return n % 2 === 0 ? h[2] : h[Math.min(4, n - 1)]; // 3rd from even, lowest / 5th best from odd (low from xxx)
  };
  const hLead = (hand, auction, ct, seat, vul, u) => { // a random one of botLead's two best-scored suits
    let W = ct.strain === 'N' ? L.LEAD_WB.N : L.LEAD_WB.S;
    if (W === L.LEAD_WB.S && !hand.some(c => c[0] === ct.strain)) W = LWB_NR;
    const p = L.leadPrior(hand, auction, ct, seat, W, vul, true), ss = Object.keys(p).sort((a, b) => p[b] - p[a]);
    const su = ss.length > 1 && u < 0.5 ? ss[1] : ss[0];
    if (process.env.HCHECK && L.botLead(hand, auction, ct, seat, vul)[0] !== ss[0]) throw new Error('hLead: top suit differs from botLead');
    return hCard(hand.filter(c => c[0] === su), ct.strain);
  };
  const playOut = (hands, auction, ct, vul, pick, g) => {
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    if (process.env.EQRAND && !process.env.EQNOSEATS) t.seats = EQ.eqSeats(ct, EQSIDE); // (d7c) the randomized seats are people
    const ldr = nextSeat(ct.declarer);
    if (HLEAD !== 'robot') { t.seats = {}; for (const x of SEATS) t.seats[x] = { kind: x === ldr ? 'human' : 'robot' }; }
    if (process.env.LOCAL) t.local = true; // a table in the page (the robots' page budgets)
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct);
      let card = i === 0 && HLEAD === 'var' ? hLead(hands[s], auction, ct, s, vul, seededRand(seed + ':hl:' + g)()) : pick(s)(t, s);
      // (d7b) EQRAND: the side not tested (SIDE=def: declarer; SIDE=decl: the defenders) plays equals at random / falsecards
      if (g != null && EQ.eqHuman(ct, s, EQSIDE)) card = EQ.eqAdjust(hands, t.play, ct, s, card, seed + ':eq:' + g + ':' + i);
      if (!legalPlays(hands, t.play, ct, s).includes(card)) throw new Error('illegal play ' + card);
      applyPlay(t.play, ct, s, card);
    }
    return tricksWon(t.play, ct).decl;
  };
  const ddDecl = async (hands, ct) => { // declarer's double-dummy tricks
    const leader = nextSeat(ct.declarer);
    const view = { seat: leader, contract: ct, tricks: [] };
    const r = await solve(D.ddJob(view, hands));
    return 13 - Math.max(...Object.values(r));
  };
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = NEWB.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    let ct = finalContract(auction);
    if (!ct) return parentPort.postMessage({ g, played: false });
    if (process.env.XONLY && !ct.doubled) return parentPort.postMessage({ g, played: false }); // XONLY=1: only boards whose auction ended doubled
    if (process.env.OVER) { // an overbid, doubled: the level is set OVER tricks above the double-dummy result
      const dd0 = await ddDecl(hands, ct), lv = Math.min(7, Math.max(1, dd0 - 6 + +process.env.OVER));
      ct = { ...ct, level: lv, doubled: 1 };
    }
    const isDecl = s => sameSide(s, ct.declarer);
    const vals = [], leaks = [];
    if (mode === 'cmp') {
      // BASECACHE=file: the base playout's tricks by board, reused across runs with the same BASE, seed and OLDEXP
      const bkey = seed + ':' + g + ':' + (process.env.OLDEXP || '') + ':' + (process.env.LOCAL || '');
      let base = baseMap.get(bkey);
      if (base === undefined) { base = playOut(hands, auction, ct, vul, () => oldPlay, g); vals.push(['_base:' + bkey, base]); }
      const sc = d => scoreContract(ct, d, vul);
      const SIDE = process.env.SIDE || '';
      if (SIDE !== 'def') { const dv = playOut(hands, auction, ct, vul, s => isDecl(s) ? newPlay : oldPlay, g); vals.push(['declImp', toImps(sc(dv) - sc(base))], ['declTr', dv - base]); }
      if (SIDE !== 'decl') { const fv = playOut(hands, auction, ct, vul, s => isDecl(s) ? oldPlay : newPlay, g); vals.push(['defImp', -toImps(sc(fv) - sc(base))], ['defTr', base - fv]); }
      if (!SIDE) {
        const nv = playOut(hands, auction, ct, vul, () => newPlay, g);
        const dd = await ddDecl(hands, ct);
        const k = ct.strain === 'N' ? 'n' : 's';
        vals.push(['oldDD', base - dd], ['newDD', nv - dd], ['oldDD' + k, base - dd], ['newDD' + k, nv - dd]);
      }
    } else {
      const play = (process.env.LEAK || 'new') === 'old' ? oldPlay : newPlay;
      const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
      for (let i = 0; i < 52; i++) {
        const s = playTurn(t.play, ct);
        const card = play(t, s), why = play === newPlay && NEWB.botWhyLast ? NEWB.botWhyLast() : '?';
        const chooser = s === partnerOf(ct.declarer) ? ct.declarer : s;
        const view = D.ddView(t, s);
        const legal = D.ddLegal(view);
        if (legal.length > 1 && D.ddClasses(view, legal).length > 1) {
          const rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
          const r = await solve(D.ddJob(view, rem));
          const loss = Math.max(...Object.values(r)) - r[card];
          const tr = currentTrick(t.play), pos = tr ? tr.cards.length : 0;
          const side = isDecl(chooser) ? 'decl' : 'def', st = ct.strain === 'N' ? 'NT' : 'suit';
          const posName = i === 0 ? 'opening lead' : ['lead', '2nd', '3rd', '4th'][pos];
          const kind = pos === 0 ? '' : suitOf(card) === suitOf(tr.cards[0].card) ? ' follow' : ct.strain !== 'N' && suitOf(card) === ct.strain ? ' ruff' : ' discard';
          leaks.push(['side ' + side, loss], [`${side} ${st} ${posName}${kind}`, loss], [`${side} ${st} why=${why}`, loss]);
          if (why === 'roll') { // (round 32) the rollout's card against the heuristic's own (BOT_OFF roll), in double-dummy tricks
            globalThis.BOT_OFF = ['roll']; globalThis.BOT_EXP = NEWEXP; const rc = NEWB.botPlay(t, s); globalThis.BOT_OFF = undefined; globalThis.BOT_EXP = undefined;
            if (r[rc] != null) leaks.push([`${side} ${st} ${posName}${kind} roll gain over rc (loss = rc's minus roll's)`, r[card] - r[rc]]);
          }
          if (side === 'decl') { const lf = 13 - t.play.tricks.length; leaks.push([`${side} ${st} ${posName}${kind} left=${lf}`, loss], [`${side} ${st} ${posName}${kind} why=${why}`, loss]); } // (round 32)
          if (process.env.DUMP && loss >= 1 && new RegExp(process.env.DUMP).test(`${side} ${st} why=${why} | ${side} ${st} ${posName}${kind}`)) { // print the position
            const sh = h => SUITS.map(su => su + (h.filter(x => suitOf(x) === su).map(x => x[1]).join('') || '-')).join(' ');
            const tw = tricksWon(t.play, ct);
            console.log(`\n#${g} ${contractText(ct)} trick ${t.play.tricks.length + (pos ? 0 : 1)} (decl ${tw.decl}, def ${tw.def}) ${s} to play, why=${why}; auction ${auction.map(a => a.call).join(' ')}`);
            console.log('  played: ' + t.play.tricks.map(x => x.leader + ':' + x.cards.map(pc => pc.card).join(' ')).join(' | '));
            for (const x of SEATS) console.log(`  ${x}${x === ct.declarer ? '*' : x === partnerOf(ct.declarer) ? 'd' : ' '} ${sh(rem[x])}`);
            console.log(`  played ${card} (${r[card]}), best ${Object.entries(r).filter(([, v]) => v === Math.max(...Object.values(r))).map(([k]) => k).join(',')} (${Math.max(...Object.values(r))})`);
          }
        }
        applyPlay(t.play, ct, s, card);
      }
    }
    const rs = NEWB.botRollStats ? NEWB.botRollStats() : null;
    if (rs) { vals.push(['rollCalls', rs.calls - (globalThis._rs0 ? globalThis._rs0.calls : 0)], ['rollChanged', rs.changed - (globalThis._rs0 ? globalThis._rs0.changed : 0)], ['rollMs', rs.ms - (globalThis._rs0 ? globalThis._rs0.ms : 0)], ['rollCards', rs.cards - (globalThis._rs0 ? globalThis._rs0.cards : 0)], ['rollMax', rs.max]); rs.max = 0; vals.push(['rollMsPerCall', rs.calls - (globalThis._rs0 ? globalThis._rs0.calls : 0) ? (rs.ms - (globalThis._rs0 ? globalThis._rs0.ms : 0)) / (rs.calls - (globalThis._rs0 ? globalThis._rs0.calls : 0)) : 0]); globalThis._rs0 = { ...rs }; }
    vals.push(['newMsCard', newN ? newMs / newN : 0], ['newMaxMs', newMax]); newMs = 0; newN = 0; newMax = 0;
    parentPort.postMessage({ g, played: true, vals, leaks });
  });
  (async () => {
    const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm')));
    solve = require('./simcache.js').cachedSolve(D.ddSolver(create, mod)); // exact positions, cached on disk (NOCACHE=1: off)
    parentPort.postMessage({ ready: true });
  })();
}
