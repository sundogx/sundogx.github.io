# Review: branch r31-roll31 (bigger declarer rollouts, END_NODES 25000)

## Verdict: MERGE WITH FIXES

The fixes are merge mechanics only. No code changes are needed. The CPU budget is safe as shipped, so there is no need to drop to END_NODES 20000 or to smaller rollouts. Keep END_NODES 20000 / ROLL_K 5 in reserve in case production shows CPU-limit errors (1102).

Fixes at merge:
1. `bridge/sw.js` conflicts with main (main is at qa31, cache v156). Take main's sw.js, run `node build.mjs` to write HASH again, and bump CACHE to `bridge-v157`. The branch changes `js/min/bots.js`, and the branch itself never bumped CACHE (it stayed at v154).
2. There are no other conflicts. Main has not touched `js/bots.js` or `src/warm.js` since 3a088ee (`git log 3a088ee..main` is empty for both), so the end30/perf32 code is the branch's base and nothing needs merging there. `git merge-tree` reports only sw.js.

## What one Durable Object invocation does (the key question)

The author's claim holds: each robot action (one call or one card) runs in its own alarm invocation, and the claim check runs in a separate alarm before it.
- `src/table-room.js:544-591` `alarm()`: one `apply()`, which runs one `A.robotStep` (`src/game.js:6207`, from `js/table.js:185`). That is one call or one card, and then it returns.
- `apply()` ends with `scheduleRobot()` (`src/table-room.js:358-380`). This sets the next robot's alarm at least 650 ms later (auction), 1000 ms (card) or 1800 ms (after a full trick). So robots in consecutive seats never chain in one invocation. A human's move (`webSocketMessage` -> `apply`) only schedules the alarm and never plays a robot card.
- `claimFirst()` (`src/table-room.js:389-410`, called at :576) does the robot's claim check (ROBOT_CLAIM_NODES 6000) at trick starts with 2-8 tricks left. It notes the answer (`robotClaimNote`) and sets the alarm for now. The card comes in the next invocation, where `robotClaim` reads the note (`src/game.js:6278-6281`). With more than 8 tricks left, the check stays in the card's invocation, but capped at 500 nodes (rollout leads at 8-12 cards include it). My measurements below include it.
- The other extra work in a card's invocation:
  - The apply overhead: structuredClone of the table, the storage put, and one view per connection.
  - In friends mode, `askThink` -> `botPlayH` for the next robot. This is heuristic only and does not change on this branch.
  - A robot claim (`A.claim` -> `resolveRobotClaim` -> `claimAnswer` at CLAIM_NODES 20000) runs in the alarm after the check, with no card. This does not change on this branch.
- Minor, low risk: `robotClaimPre` (`js/table.js:241`) is a module-level map. It is cleared when it reaches 16 entries, so it is shared by every table in one isolate. If 15 or more other tables note claim checks between a table's check alarm and its card alarm (which fires at once), the note is lost. The card's invocation then runs the check (~1 ms) plus the card. This needs heavy traffic in one isolate and should not block the merge.

I measured per-invocation CPU as the server runs it. My harness (scratchpad `alarmcpu.mjs`, built on `tests/robotsplit.mjs`) bundles each side's `src/worker.js` with esbuild, so `warmRobots` runs at import, as when a new isolate starts. It uses a mock DO ctx: a four-robot table with 3 connections. It fires each alarm and times `process.threadCpuUsage` around each `alarm()` call. Results:
- The longest chain of immediate alarms is 2: the check alarm, then the card alarm.
- After every move, the shortest gap to the next alarm is 650 ms.

## Measurements (main = 3a088ee-equivalent bots, built from `git archive main`; branch = worktree)

Per invocation, `alarmcpu`, 40 boards, ms of main-thread CPU:
| seed | main p99 / max | branch p99 / max | over 10 ms |
|---|---|---|---|
| rv1 | 2.46 / 3.70 | 3.37 / 3.97 | 0 / 0 |
| rv2 | 2.48 / 3.25 | 3.29 / 4.60 | 0 / 0 |
| rv3, quiet machine, min of 4 runs | 2.17 / 4.10 | 2.97 / 3.97 | 0 / 0 |
| rv3, quiet, each of 4 runs, max | 4.3-4.6 | 4.2-4.3 | 0 |
| rv3, single runs under load (~8, plus stim) | 3.55 / 6.96 | 4.6-4.7 / 6.6, 14.2, 18.1 | 0 / 0-2 |

- The 14-18 ms spikes did not reproduce on a quiet machine, and they do not appear in the min of 4 runs. They come from contention, not from the code. They do show that heavy machine contention can push a single invocation over 10 ms. That risk exists on main too (6.96 ms under the same load), but the branch has less headroom.
- Total CPU of all invocations: +15% / +22% / +22%. The robot code alone is +30-34%, but the apply overhead and auctions do not change.

perfsim WARM=1 CPU=thread, 30 boards (per robotStep, claim check included):
- rv1: main p95 1.86, p99 2.47, max 3.7. Branch p95 2.61, p99 3.59, max 4.5.
- rv2: main 1.79 / 2.30 / 3.0. Branch 2.60 / 3.21 / 3.9.
- 0 steps over 10 ms. Total robot CPU +34% / +33%.

Cold isolate, `tests/r23-warmcmp.mjs` ORD=all CPU=thread REP=3 on rv1 and rv2, with WARMN at the server budget (15000 on main, 25000 on the branch):
- main: p99 1.88, max 3.0 (first 30 cards max 3.0); warm-up 57 ms.
- branch: p99 3.64, max 4.84 (first 30 cards p99 and max 4.84); warm-up 64-77 ms.
- 0 over 5 ms on both. Startup in my harness, including the bundle parse: 64-72 ms on main, 71-101 ms on the branch.

My numbers are lower than the handoff's (p99 4.6-5.3, max 5.8-7.2) because my machine was less loaded. The conclusion is the same: the worst invocation is about 4-5 ms of main-thread CPU, so there is about 2x headroom under the 10 ms limit. REVIEW-r30-end30.md reports main's per-step max at 6.58 ms before round 30's perf work. The branch spends the CPU that round 30 freed and stays at or below that earlier level.

Caveat: Node on this Mac is only a proxy for workerd on Cloudflare's hardware, and I could not measure the real ratio (no production CPU data here). If production is more than ~2x slower per ms, both main and the branch are at risk. Watch for 1102 errors after deploy.

## Strength (tests/r19-stim.js, seed rv31x, 3000 boards, BASE = main's bots.js, NEWEXP/OLDEXP=end, 2 workers)
- Declarer: **+0.168 ± 0.051** IMPs a board (tricks +0.065 ± 0.013). This agrees with the handoff (+0.13 to +0.16).
- Defenders: **+0.019 ± 0.019** (tricks +0.002 ± 0.005). This agrees with the low end of the handoff (+0.02 to +0.05).

## Checks
- `node build.mjs --check && npm test -- 2` in the worktree: pass (EXIT 0; sim errors 0, long 0; worker builds ok).
- The diff matches the description:
  - `js/bots.js:217`: ROLL_K / ROLL_CARDS / ROLL_POOL 6 / 600 / 64. The defenders' KD / CARDSD / POOLD at :225 do not change.
  - `js/bots.js:430`: END_NODES 25000. END_NODES_PAGE 30000 does not change.
  - `src/warm.js:21`: warm-up nodes 25000.
  - `tests/r19-stim.js`: END_* and OLDEND_* pass-through.
- The rollout budgets are count-based caps (`js/bots.js:328-332`: K = min(ROLL_K, budget / per-layout)), so the worst case is bounded by ROLL_CARDS and END_NODES. It does not depend on time.
- Side effect: ROLL_K/CARDS/POOL have no page-specific value, so practice-page robots also run the doubled declarer rollouts on the page's main thread. That is ~1 ms more per lead on desktop, and more on slow phones. There is no limit there, but it is worth knowing.
- Optional nit: the comment at `src/table-room.js:381-383` ("together up to ~10 ms") still describes the cost before the split. It could give the current numbers.
