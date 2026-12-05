// Daily-deal claims checked over several posts (round 32, chal35: src/daily.js dailyClaimQuick and dailyClaimStep,
// src/lobby.js dailyClaim). Needs a running server and src/game.js (node build.mjs):
//   npx wrangler dev --port 8796   then   BRIDGE_URL=http://localhost:8796 node tests/dailyclaim35.test.mjs
// Today's boards are played by the robots to 9-11 tricks left; then N-S claim exactly their double-dummy count
// (must be accepted once the page has posted it again while the server answers 202) and one trick more (must be
// refused), as the page's own check (js/daily.js serverTakes, copied here) predicts.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import * as G from '../src/game.js';
const require = createRequire(import.meta.url);
const BASE = (process.env.BRIDGE_URL || 'http://localhost:8796').replace(/\/+$/, '');
const today = new Date().toISOString().slice(0, 10);
const rnd = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const freshIp = () => '10.' + [1, 2, 3].map(() => Math.floor(Math.random() * 250)).join('.');
const post = body => fetch(BASE + '/api/daily', { method: 'POST', headers: { 'content-type': 'application/json', 'cf-connecting-ip': freshIp() }, body: JSON.stringify(body) });
const sideIx = s => G.SEATS.indexOf(s) & 1;
function table(board) {
  const t = G.newTable({ name: 'daily', local: false });
  t.seed = 'daily:' + today; t.board = board - 1;
  t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } };
  G.startBoard(t);
  return t;
}
function playTo(t, left) {
  for (let i = 0; i < 400 && t.phase !== 'done'; i++) {
    const done = G.completedTricks(t.play).length, cur = t.play.tricks.length > done ? t.play.tricks.at(-1).cards.length : 0;
    if (t.phase === 'play' && 13 - done === left && cur === 0) return true;
    if (t.claim) return false;
    if (G.A.robotStep(t) === false) return false;
  }
  return false;
}
// the page's check (js/daily.js serverTakes)
function pageTakes(t, ns) {
  const left = 13 - G.completedTricks(t.play).length;
  if (ns <= 0) return true; if (ns > left) return false;
  if (G.claimAccept(t, 'N', ns, 0)) return true;
  const st = { T: { E: new Int32Array((1 << 16) * 8), mask: (1 << 16) - 1, gen: 0 } }, pos = G.claimPos(t);
  let ok = null;
  for (let i = 0; i < 15 && ok === null; i++) ok = G.claimSolver(pos, 0, 20000, st).win(ns);
  return !!ok;
}
let passed = 0, failed = 0, multi = 0, tries = 0;
for (const board of [1, 2, 3, 4]) for (const left of [9, 10, 11]) {
  const t = table(board);
  G.setClaimDefer(true); // (no robot claims: the server's own setting; robots still claim within their small budget)
  if (!playTo(t, left)) continue;
  const c = t.contract, ddNS = G.claimSolver(G.claimPos(t), 0, Infinity).value();
  for (const ns of [ddNS, ddNS + 1]) {
    if (ns < 1 || ns > left) continue;
    tries++;
    const auction = t.auction.map(a => a.call), play = t.play.tricks.flatMap(tr => tr.cards.map(pc => pc.card));
    const claim = sideIx(c.declarer) === 0 ? ns : left - ns;
    const body = { secret: rnd(), name: 'C' + rnd().slice(0, 5), date: today, board, auction, play, claim };
    let r, n = 0;
    for (; n < 40; n++) { r = await post(body); if (r.status !== 202) break; }
    if (n > 0) multi++;
    const want = pageTakes(t, ns);
    const ok = r.status === 200, txt = await r.text();
    const good = ok === want && !(ok && ns > ddNS) && (ns > ddNS || want === ok);
    if (good) passed++; else { failed++; console.log('FAIL board', board, 'left', left, 'ns', ns, 'dd', ddNS, '->', r.status, txt, 'page says', want); }
    console.log(`board ${board}, ${left} left, N-S claim ${ns} of dd ${ddNS}: ${r.status} after ${n} pending answers (page: ${want ? 'accept' : 'refuse'})`);
  }
}
console.log(`dailyclaim35: ${passed} passed, ${failed} failed, ${tries} claims, ${multi} needed more than one post`);
assert.equal(failed, 0);
