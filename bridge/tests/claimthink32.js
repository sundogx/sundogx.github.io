// Round 32 (claim32): the server's answer to a claim the robots can't settle in one search (js/table.js claimVerdict,
// claimThink, claimDecide; src/table-room.js claimThink runs one step an alarm). On the server bundle (src/game.js,
// run `node build.mjs` first), for 8-11 tricks left, a person (South, declarer) claims against two robots: the
// double-dummy count, one more (false) and one less. Checks that no false claim is accepted, that a settled answer is
// the double-dummy one, and reports true claims turned down with one search (as before: claimAccept) and with the
// steps, by tricks left, and the CPU time of one step (the claim's request, then each alarm; after a warm-up).
// Usage: node tests/claimthink32.js [positions per tricks-left]   (default 60)
Object.assign(globalThis, require('../js/engine.js'));
const B = require('../js/bots.js');
const fs = require('fs'), path = require('path'), os = require('os');
const N = +process.argv[2] || 60;
const rand = seededRand('claimthink32');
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
  const tmp = path.join(os.tmpdir(), `bridge-game-${process.pid}.mjs`);
  fs.writeFileSync(tmp, fs.readFileSync(path.join(__dirname, '..', 'src', 'game.js'), 'utf8'));
  const G = await import(tmp); fs.unlinkSync(tmp);
  const cpu = f => { const c0 = process.cpuUsage(); const r = f(); const c = process.cpuUsage(c0); return [r, (c.user + c.system) / 1000]; };
  for (let i = 0; i < 40; i++) { const p = position(9, 0); G.claimHolds(p, 'S', 5); } // warm-up (the solver's first runs are slow until compiled)
  const steps = [], olds = [];
  for (const left of [8, 9, 10, 11]) {
    let tru = 0, rejOld = 0, rejNew = 0, falseN = 0, alarms = 0;
    for (let i = 0; i < N; i++) {
      const p = position(left, i % 2 ? Math.floor(rand() * 4) : 0);
      const dv = B.claimSolver(B.claimPos(p), 0, Infinity).value();
      for (const n of [dv - 1, dv, dv + 1]) {
        if (n < 1 || n > left) continue;
        G.setMe({ id: 'host', name: 'Host' });
        const t = G.newTable({ name: 'test' });
        for (const s of SEATS) t.seats[s] = s === 'S' ? { kind: 'human', id: 'ann', name: 'ann' } : { kind: 'robot' };
        t.board = 1; t.phase = 'play'; t.hands = p.hands; t.play = structuredClone(p.play); t.contract = p.contract;
        const [old, msOld] = cpu(() => G.claimAccept(t, 'S', n)); // the answer before (one search, then the conservative count)
        olds.push(msOld);
        G.setClaimDefer(true); G.setMe({ id: 'ann', name: 'ann' });
        let [, ms] = cpu(() => G.A.claim(t, 'S', n, left)); steps.push(ms);
        let k = 1;
        while (t.claim && t.claim.think) {
          const [r, ms2] = cpu(() => G.claimThink(t)); steps.push(ms2); alarms++;
          if (r === null && ++k < G.CLAIM_STEPS) continue;
          G.claimDecide(t);
        }
        if (t.claim) bad('claim left open', left, n, dv);
        const acc = t.phase === 'done';
        if (acc && n > dv) bad('false claim accepted', left, n, dv);
        if (old && !acc) bad('accepted before, not now', left, n, dv);
        if (n > dv) falseN++; else { tru++; if (!old) rejOld++; if (!acc) rejNew++; }
      }
    }
    console.log(`${left} tricks left: true claims turned down ${rejOld}/${tru} (${(100 * rejOld / tru).toFixed(1)}%) with one search, ${rejNew}/${tru} (${(100 * rejNew / tru).toFixed(1)}%) with the steps; ${falseN} false claims, none accepted; ${alarms} alarm steps`);
  }
  const show = (what, a) => {
    a.sort((x, y) => x - y);
    const q = x => a[Math.min(a.length - 1, Math.floor(x * a.length))].toFixed(2);
    console.log(`CPU of ${what}: median ${q(0.5)} ms, p99 ${q(0.99)} ms, max ${q(1)} ms (${a.length})`);
  };
  show('one step (the claim\'s request or one alarm)', steps);
  show('one answer before (claimAccept)', olds);
  console.log(fails ? `FAILED: ${fails}` : 'claimthink32 ok');
  if (fails) process.exitCode = 1;
})();
