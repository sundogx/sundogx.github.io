// Round 32 (chal35): daily-deal claim checks (src/daily.js dailyClaimQuick, dailyClaimStep, src/lobby.js dailyClaim;
// the page's copy js/daily.js serverTakes). On the server bundle (run `node build.mjs` first), for 7-11 tricks left,
// N-S (South declarer) claim the double-dummy count, one more (false) and one less. Checks that no false claim is
// accepted, that the stepped answer matches the page's copy, and that a claim the one search (before) accepted still
// is; reports true claims turned down before (one search of 20,000 nodes, then the sure winners) and now (up to
// DAILY_CLAIM_STEPS steps), and the CPU of the quick check and of one step (the replay of the posted board not
// included; after a warm-up).
// Usage: node tests/dailyclaim35.js [positions per tricks-left]   (default 60)
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const fs = require('fs'), path = require('path'), os = require('os');
const N = +process.argv[2] || 60;
const rand = seededRand('dailyclaim35');
let fails = 0;
const bad = (...m) => { fails++; if (fails < 10) console.log('FAIL', ...m); };
function position(left, extra) {
  const hands = deal(rand);
  const contract = { level: 1, strain: STRAINS[Math.floor(rand() * 5)], doubled: 0, declarer: 'S' };
  const t = { hands, contract, play: { tricks: [] }, auction: [] };
  for (let i = 0; i < (13 - left) * 4 + extra; i++) { const s = playTurn(t.play, contract); applyPlay(t.play, contract, s, B.botPlay(t, s)); }
  return t;
}
(async () => {
  // the server's modules as ES modules in a scratch folder (src/*.js have no package.json "type": "module" here)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dailyclaim35-'));
  for (const f of ['game', 'util', 'daily']) fs.writeFileSync(path.join(dir, f + '.mjs'), fs.readFileSync(path.join(__dirname, '..', 'src', f + '.js'), 'utf8').replace(/from '\.\/(\w+)\.js'/g, "from './$1.mjs'"));
  const G = await import(path.join(dir, 'game.mjs')), D = await import(path.join(dir, 'daily.mjs'));
  fs.rmSync(dir, { recursive: true });
  const cpu = f => { const c0 = process.cpuUsage(); const r = f(); const c = process.cpuUsage(c0); return [r, (c.user + c.system) / 1000]; };
  // the page's copy (js/daily.js serverTakes), on js/bots.js
  const tt = { E: new Int32Array((1 << 16) * 8), mask: (1 << 16) - 1, gen: 0 };
  const page = (t, ns) => {
    const left = 13 - completedTricks(t.play).length;
    if (ns <= 0) return true; if (ns > left) return false;
    if (B.claimAccept(t, 'N', ns, 0)) return true;
    tt.E.fill(0); tt.gen = 0; const st = { T: tt }, pos = B.claimPos(t);
    let ok = null;
    for (let i = 0; i < D.DAILY_CLAIM_STEPS && ok === null; i++) { ok = B.claimSolver(pos, 0, D.DAILY_CLAIM_NODES, st).win(ns); B.claimHolds(position(9, 0), 'S', 5); } // (another search in between, as at a busy server)
    return !!ok;
  };
  for (let i = 0; i < 40; i++) { const p = position(9, 0); G.claimHolds(p, 'S', 5); } // warm-up
  const steps = [], quick = [];
  for (const left of [7, 8, 9, 10, 11]) {
    let tru = 0, rejOld = 0, rejNew = 0, falseN = 0, nSteps = 0, multi = 0;
    for (let i = 0; i < N; i++) {
      const t = position(left, i % 2 ? Math.floor(rand() * 4) : 0);
      const dv = B.claimSolver(B.claimPos(t), 0, Infinity).value();
      for (const ns of [dv - 1, dv, dv + 1]) {
        if (ns < 1 || ns > left) continue;
        const old = G.claimAccept(t, 'N', ns, 20000); // before: one search, then the conservative count
        let [ok, ms] = cpu(() => D.dailyClaimQuick(t, ns)); quick.push(ms);
        if (ok === undefined) {
          const st = {}; let k = 0;
          while (ok === undefined || ok === null) {
            [ok, ms] = cpu(() => D.dailyClaimStep(t, ns, st)); steps.push(ms); nSteps++;
            if (ok === null && ++k >= D.DAILY_CLAIM_STEPS) ok = false;
            G.claimHolds(position(8, 0), 'S', 4); // another search in between
          }
          if (k > 0) multi++;
        }
        if (page(t, ns) !== ok) bad('page and server differ', left, ns, dv, ok);
        if (ok && ns > dv) bad('false claim accepted', left, ns, dv);
        if (old && !ok) bad('accepted before, not now', left, ns, dv);
        if (ns > dv) falseN++; else { tru++; if (!old) rejOld++; if (!ok) rejNew++; }
      }
    }
    console.log(`${left} tricks left: true claims turned down ${rejOld}/${tru} (${(100 * rejOld / tru).toFixed(1)}%) before, ${rejNew}/${tru} (${(100 * rejNew / tru).toFixed(1)}%) now; ${falseN} false claims, none accepted; ${nSteps} search steps, ${multi} claims needing more than one request`);
  }
  const show = (what, a) => { a.sort((x, y) => x - y); const q = f => a[Math.min(a.length - 1, Math.floor(f * a.length))].toFixed(2); console.log(`${what}: ${a.length}, median ${q(0.5)} ms, p95 ${q(0.95)}, p99 ${q(0.99)}, max ${a[a.length - 1].toFixed(2)}`); };
  // the replay of a posted board (src/daily.js dailyCheck), which the Lobby does again for each step
  const replay = [];
  for (let d = 1; d <= 20; d++) for (let board = 1; board <= 4; board++) {
    const t = G.newTable({ name: 'daily', local: false }); t.seed = 'daily:2026-01-' + String(d).padStart(2, '0'); t.board = board - 1;
    t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } };
    G.startBoard(t);
    for (let i = 0; i < 400 && t.phase !== 'done' && !(t.phase === 'play' && G.completedTricks(t.play).length === 3 && t.play.tricks.at(-1).cards.length === 4); i++) G.A.robotStep(t);
    if (t.phase !== 'play') continue;
    const b = { auction: t.auction.map(a => a.call), play: t.play.tricks.flatMap(tr => tr.cards.map(pc => pc.card)), claim: 5 };
    const [v, ms] = cpu(() => D.dailyCheck(t.seed.slice(6), board, b)); replay.push(ms);
    if (!v.claim) bad('replay', v.error);
  }
  show('replay of a posted board (10 tricks left) CPU', replay);
  show('quick check CPU', quick); show('search step CPU', steps);
  console.log(fails ? `dailyclaim35: ${fails} FAILED` : 'dailyclaim35: ok');
  process.exit(fails ? 1 : 0);
})();
