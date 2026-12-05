# Review: r30-load30

**Verdict: MERGE** (optional comment fix below; it does not block the merge).

The branch ships two changes. `keep_names: false` removes all 475 `__name()` wrappers. The Durable Object classes are still exported under the right names. Nothing in the server code reads a function's name. Robot decisions are the same on new seeds. All tests pass.

## Checks

**(a) Function names and DO exports: OK**
- I searched src/*.js and every js/ file in the bundle (engine, bidding, leads, bots, ddplay, table) for `.name`, `constructor.name`, `.callee`, `instanceof`, `Function.prototype` and `toString()`. Every `.name` hit is player or record data (seat names, `att.name`, `rec.name`). The only `constructor` hits are class constructors. No error check uses a type name.
- I built both bundles with `npx wrangler deploy --dry-run --outdir`:
  - main: 475 `__name(` calls, 394.80 KiB.
  - branch: 0 calls, 379.59 KiB (gzip 98.56 -> 95.31 KiB).
- In both bundles the tail is `export { Lobby, TableRoom, router_default as default }`, which matches wrangler.jsonc:16-17 `class_name`. The classes are emitted as `var Lobby = class extends DurableObject` and `var TableRoom = class extends DurableObject2`, so they keep their names by inference anyway. The dry run lists the `env.TABLE (TableRoom)` and `env.LOBBY (Lobby)` bindings.

**(b) The warm-up budget parameter: restored on every path. Doc nit below.**
- src/warm.js:28-30 saves `ROLL_CARDS` and `ROLL_CARDSD` together with the other knobs. src/warm.js:49 restores them in `finally`. I tested this in Node:
  - throw in `newTable`: a preset `ROLL_CARDS=7` came back as 7, and the knobs that were absent before stayed absent.
  - throw from inside `botPlay` on its 3rd call: restored.
  - `cards=null`: the caller's `ROLL_CARDS` was left alone during the warm-up and after it.
  - normal run: no globals left behind.
- Setting the globals before `try` (line 30) cannot throw.
- The only caller is src/worker.js:14, which uses the defaults.
- The budgets cannot change a later decision. The bots.js caches (`shownCache`, `endLimCache`, the solver TT) do not depend on the budget.
- **Nit (comment accuracy), src/warm.js:16-17 and README.md:230.** "2 layouts ... same code, fewer layouts" is not fully true. js/bots.js:278-283 returns null when K < 2. With 3 candidates and the DD finish, `per` is 99/87/75/63/51 at 12/11/10/9/8 cards left. The result:
  - Declarer's leads at 150 cards: rollouts only at 8-9 cards left. Leads at 10-12 skip the rollout.
  - Defenders' leads at 200 cards: the 12-card lead is skipped.
  - Measured (one `performance.now` per `rollPick`, which returns early under `ROLL_WARMUP`): **11 rollPick calls in the warm-up at 150/200 against 20 at 300/500.**
  
  The code paths are the same: pool, penalties, play-outs, DD finish and rollPick all still run. But about half as many rollouts run, not just fewer layouts per rollout. The handoff's first-request measurements already include this effect (first-30 p95 4.96 against 4.36 ms at 300/500 with keep_names off, still better than main's 5.81), so the change is fine. Suggested wording: "fewer layouts, and no rollout at declarer's 10-12-card leads or the defenders' 12-card leads".

**(c) Robot decisions: identical**
- perfsim with my own seeds, 30 boards each:
  - seed `rv7`: main's esbuild keepNames bundle with main's warm.js (WARM=1) gave `d265a2a3f2f2`. The branch's no-keepNames bundle gave `d265a2a3f2f2` with WARM=1 and without it.
  - seed `zz3`: main src WARM=1, the branch's no-keepNames bundle WARM=1, and branch src without warm-up all gave `d73fc906ce08`.
- src/game.js is byte-identical between main and the branch.
- Side note: in that run (with `npm test` running in parallel, so the timings are noisy), the branch's step total was 1119 against 1309 ms, allocation 551 against 744 kB a step, and warm-up 194 against 312 ms. This matches the handoff's direction.

**(d) `node build.mjs --check && npm test -- 2`: pass.** It exits 0. sim shows errors 0 and long 0, scoringtest shows fails 0, syscardtest shows 0 mismatches, and the worker builds.

**(e) wrangler dev + online.test.mjs: pass.** I started `npx wrangler dev` on a free port with `--persist-to <scratch>` and the vars `TEST_TIME_SCALE:0.0167` and `TEST_STALE_MS:30000`. `tests/online.test.mjs` printed "all checks passed". The dev log also shows `spawn EBADF` rejections, but they come from wrangler's own esbuild service under a background shell, not from the Worker. No Worker exceptions and no warm-up `console.error` appeared.

## Other notes
- tests/r22-rollcpu.mjs:22: the new `WARMC` knob is passed correctly.
- tests/perfsim.mjs and tests/robotsplit.mjs load src/game.js unbundled, so they cannot see the keep_names effect. The handoff already notes this.
- At deploy, check the reported startup time. The handoff expects about 350-400 ms, down from 639.
