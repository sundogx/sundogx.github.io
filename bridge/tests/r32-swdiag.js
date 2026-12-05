// (round 32 sw32) Why the defenders' switch rollouts miss: at every defender's lead after trick 1 with 8-12 cards left
// where the rollout runs, the real position is solved double dummy for each candidate and the DD tricks lost (against the
// best card of the whole hand) are totalled for: the heuristic's card (rc), the card played (rollouts on), the best
// candidate (oracle), the rollout's own values with margin 0 (m0), double-dummy solves of the rollout's own layouts
// instead of its heuristic play-outs (ddK, IMPs; ddKt: tricks), and the heuristic play-outs on the real layout only (trueH).
// usage: node tests/r32-swdiag.js [boards=1000] [seed=sd1] [workers=4]   env ROLL_*: knobs
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const path = require('path'), fs = require('fs');
if (isMainThread) {
  const N = +process.argv[2] || 1000, seed = process.argv[3] || 'sd1', W = +process.argv[4] || 4;
  const acc = {}; const add = (k, x) => { const a = acc[k] || (acc[k] = { n: 0, s: 0, s2: 0 }); a.n++; a.s += x; a.s2 += x * x; };
  let next = 0, live = W, boards = 0;
  const report = () => {
    console.log(`boards ${boards} seed ${seed}`);
    for (const k of Object.keys(acc).sort()) console.log(`  ${k.padEnd(22)} n ${String(acc[k].n).padStart(6)}  per decision ${(acc[k].s / acc[k].n).toFixed(3)}  per board ${(acc[k].s / boards).toFixed(4)}  se/bd ${(Math.sqrt(Math.max(0, acc[k].s2 / acc[k].n - (acc[k].s / acc[k].n) ** 2) * acc[k].n) / boards).toFixed(4)}`);
  };
  for (let w = 0; w < W; w++) {
    const wk = new Worker(__filename, { workerData: { seed } });
    const feed = () => wk.postMessage(next < N ? next++ : -1);
    wk.on('message', m => { if (m.ready) return feed(); boards++; for (const [k, x] of m.vals) add(k, x); feed(); });
    wk.on('error', e => { console.error(e); process.exitCode = 1; });
    wk.on('exit', () => { if (--live === 0) report(); });
  }
} else {
  Object.assign(globalThis, require('../js/engine.js'));
  for (const k of Object.keys(process.env)) if (/^(ROLL_|END_)/.test(k)) globalThis[k] = process.env[k];
  let src = fs.readFileSync(path.join(__dirname, '../js/bots.js'), 'utf8');
  const hookAt = '  let best = ri, bs = M * lays.length;';
  if (!src.includes(hookAt)) throw new Error('hook point not found');
  src = src.replace(hookAt, '  if (globalThis.ROLL_HOOK) globalThis.ROLL_HOOK({ cands, lays, visible, playedBy, val: val.slice() });\n' + hookAt) + '\nmodule.exports.rollPick = rollPick; module.exports.SW = BOT_SWITCH_W;\n';
  const tmp = path.join(__dirname, '../js/bots_sd' + process.pid + '_' + require('worker_threads').threadId + '.js'); fs.writeFileSync(tmp, src);
  const B = require(tmp); fs.unlinkSync(tmp);
  const D = require('../js/ddplay.js');
  const wasmDir = path.join(__dirname, '..', 'js', 'wasm'), create = require(path.join(wasmDir, 'compiled.js'));
  let solve, cap = null;
  globalThis.ROLL_HOOK = o => { cap = o; };
  const bp = (t, s, off) => { globalThis.BOT_EXP = ['end']; globalThis.BOT_OFF = off ? ['roll'] : undefined; const c = B.botPlay(t, s); globalThis.BOT_EXP = globalThis.BOT_OFF = undefined; return c; };
  parentPort.on('message', async g => {
    if (g < 0) return process.exit(0);
    const rand = seededRand(workerData.seed + ':' + g);
    const hands = deal(rand), dealer = boardDealer(g + 1), vul = boardVul(g + 1), auction = [];
    while (!auctionOver(auction)) { const s = auctionTurn(dealer, auction); const r = B.botCall(hands[s], s, dealer, auction, vul); auction.push(r.alert ? { call: r.call, by: s, alert: r.alert } : { call: r.call, by: s }); }
    const ct = finalContract(auction), vals = [];
    if (!ct) return parentPort.postMessage({ vals });
    const t = { hands, auction, contract: ct, vul, play: { tricks: [] } };
    for (let i = 0; i < 52; i++) {
      const s = playTurn(t.play, ct), left = 13 - t.play.tricks.filter(x => x.cards.length === 4).length;
      const lead = !currentTrick(t.play) && t.play.tricks.length > 0;
      if (lead && left >= 8 && left <= 12 && !sameSide(s, ct.declarer)) {
        const rc = bp(t, s, true);
        cap = null; const card = bp(t, s, false); const C = cap; cap = null;
        if (C && C.cands.length > 1) {
          const rem = {}; for (const x of SEATS) rem[x] = remainingHand(hands, t.play, x);
          const r = await solve(D.ddJob(D.ddView(t, s), rem));
          const mx = Math.max(...Object.values(r)), L = x => mx - r[x];
          const tw = tricksWon(t.play, ct), sc = dt => -scoreContract(ct, 13 - (tw.def + dt), vul);
          const ri = C.cands.indexOf(rc), pick = (v, m = 0) => { let b = ri, bs = m * C.lays.length; for (let k = 0; k < v.length; k++) if (v[k] > bs + 1e-9) { bs = v[k]; b = k; } return C.cands[b]; };
          // double-dummy values of the candidates in the rollout's layouts
          const vI = C.cands.map(() => 0), vT = C.cands.map(() => 0), vW = C.cands.map(() => 0), vI2 = C.cands.map(() => 0), vI3 = C.cands.map(() => 0); let li = 0;
          const needD = ct.level + 6 - tw.decl; // (declarer's tricks still needed; defenders' DD tricks q: declarer makes if left - q >= needD)
          for (const h of C.lays) {
            const H = {}; for (const x of SEATS) H[x] = C.visible.has(x) ? hands[x] : [...(C.playedBy[x] || []), ...h[x]];
            const rr = {}; for (const x of SEATS) rr[x] = remainingHand(H, t.play, x);
            const q = await solve(D.ddJob(D.ddView({ ...t, hands: H }, s), rr));
            C.cands.forEach((x, k) => { const d = toImps(sc(q[x]) - sc(q[rc])); vI[k] += d; vT[k] += q[x] - q[rc]; if (li < 2) vI2[k] += d; if (li < 3) vI3[k] += d; vW[k] += (left - q[x] < needD ? 1 : 0) - (left - q[rc] < needD ? 1 : 0); });
            li++;
          }
          if (process.env.COST) { // claimSolver's nodes for the candidates' positions in the rollout's layouts (value() / one win(need) test)
            const dside = SEATS.indexOf(ct.declarer) & 1, need = ct.level + 6 - tw.decl;
            let nv = 0, nw = 0, nvs = 0;
            for (const h of C.lays) {
              const H = {}; for (const x of SEATS) H[x] = C.visible.has(x) ? hands[x] : [...(C.playedBy[x] || []), ...h[x]];
              const tts = {}, tts2 = {};
              for (const x of C.cands) {
                const p2 = { tricks: t.play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) }; applyPlay(p2, ct, s, x);
                const rh = {}; for (const y of SEATS) rh[y] = remainingHand(H, p2, y);
                const S1 = B.claimSolver(B.claimPos({ play: p2, contract: ct }, rh), dside, 5e6, tts); S1.value(); nv += S1.nodes();
                const S2 = B.claimSolver(B.claimPos({ play: p2, contract: ct }, rh), dside, 5e6, tts2); S2.win(need); nw += S2.nodes();
                const S3 = B.claimSolver(B.claimPos({ play: p2, contract: ct }, rh), dside, 5e6, null); S3.value(); nvs += S3.nodes();
              }
            }
            const k = 'cost L' + left + ' ', n = C.lays.length * C.cands.length;
            vals.push([k + 'value/solve', nv / n], [k + 'win/solve', nw / n], [k + 'valueNoTT/solve', nvs / n]);
          }
          // heuristic play-outs on the real layout only
          const hid = SEATS.filter(x => !C.visible.has(x)), tl = {}; for (const x of hid) tl[x] = rem[x];
          B.rollPick(t, s, rc, C.cands, [tl], C.visible, C.playedBy, -1e9); const TV = cap; cap = null;
          const st = ct.strain === 'N' ? 'N' : 'S', cont = t.play.tricks.some(tr => tr.cards.length === 4 && sameSide(tr.cards[0].seat, s) && suitOf(tr.cards[0].card) === suitOf(rc)) ? 'cont' : 'new';
          globalThis.BOT_EXP = ['end']; const F = B.botFeatures(t, s, 'switch'); globalThis.BOT_EXP = undefined;
          const pr = C.cands.map(x => { const o = F && F.opts.find(o => suitOf(o.card) === suitOf(x)); let a = 0; if (o) { const Wt = B.SW[F.group]; for (let i = 0; i < o.f.length; i++) a += o.f[i] * Wt[i]; } return a; });
          const comb = lam => L(pick(C.val.map((v, k) => v + lam * C.lays.length * (pr[k] - pr[ri]))));
          const combD = lam => L(pick(vI.map((v, k) => v + lam * C.lays.length * (pr[k] - pr[ri]))));
          const row = { c05: comb(0.5), c1: comb(1), c2: comb(2), c4: comb(4), cd1: combD(1), rc: L(rc), played: L(card), oracle: Math.min(...C.cands.map(L)), m0: L(pick(C.val)), m05: L(pick(C.val, 0.5)), m1: L(pick(C.val, 1)), m3: L(pick(C.val, 3)), ddK1: L(pick(vI, 1)), ddK: L(pick(vI)), ddKt: L(pick(vT)), ddK2: L(pick(vI2)), ddK3: L(pick(vI3)), ddW: L(pick(vW)), trueH: L(pick(TV.val)), K: C.lays.length };
          for (const kk of ['def' + st, 'def' + st + ' ' + cont, 'def L' + left]) for (const [a, x] of Object.entries(row)) vals.push([kk + ' ' + a, x]);
        }
        applyPlay(t.play, ct, s, card); continue;
      }
      applyPlay(t.play, ct, s, bp(t, s, false));
    }
    parentPort.postMessage({ vals });
  });
  (async () => { const mod = await WebAssembly.compile(fs.readFileSync(path.join(wasmDir, 'compiled.wasm'))); solve = require('./simcache.js').cachedSolve(D.ddSolver(create, mod)); parentPort.postMessage({ ready: true }); })();
}
