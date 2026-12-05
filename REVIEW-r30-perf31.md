# Review: r30-perf31 (botPlayH speed-ups), vs 137fd3d / main 0775296

## Verdict: MERGE

No behaviour change found. Every edit in js/bots.js gives the same result as the old code. My own identity runs all match. Tests pass. The merge into main has one trivial conflict in source code (see Merge), not only generated files.

## What I checked

Diff: `git diff 137fd3d r30-perf31` (main 0775296 has the same bots.js as 137fd3d; only sw.js differs).

### Reentrancy and shared state
- bots.js:670 `BP_SCA/SCB/SCO` (module-level scratch arrays): used only inside suitCount's per-suit loop (bots.js:800-815). That loop calls nothing (only arithmetic and `push`). A nested botPlayH cannot run while the arrays are live. Safe.
- `mk`: botPlayH (bots.js:632-636) already gives nested calls a fresh array (`bpDepth`). Not changed by the branch.
- The new lazy per-call caches (`mtop` bots.js:~722, `voidT` :754, `dmRun` :1057, `flI` group :~1174) are closure locals, so each call has its own. The bpStash `make()` closures (bots.js:1004, 1102) can fill `mtop`/`voidT`/`dmRun` after the call returns. botRollout uses them only when `st.id === bpCalls && st.t === t` (bots.js:292), so the marks and tricks are the same as in the call. The old code also read `mk` and `play.tricks` live, so the result is the same.
- `mk` is not written after the marking block (bots.js:~700-711; checked by grep over botPlayH0), so building `mtop` lazily from it is valid.
- Workers: the new module-level values are constants or scratch arrays. Each isolate/Worker has its own module instance and nothing goes into shared memory, so they share no state.

### Edit by edit
- bpRem with marks (bots.js:691, 702-719): bpRem reads only bit 1. The marks 22/12/38 never set bit 1, so the order of marking cannot change any list. When seat is dummy, or declarer's partner is dummy, both marks still go on the same cards, as before. In the `!onDeclSide` case, 36 is still applied.
- legal: `bpOf(my, led[0])` = `filter(suitOf === …)`, because suitOf is `c[0]`.
- isMaster (bots.js:727): "no rank above r without mark 1|2" is the same as "top such rank <= r", and top=-1 when there is none. A non-master card at its own rank (for example an opponent's winCard) also gives true, as before. The undefined-suit path keeps the NaN loop.
- voidIn (bots.js:755, bpVoids :679): the bit table is the same as the old `some/some` scan. The leader's own card never sets a bit. `BP_SB[null]|0` gives false for no trump, as before. A trick with no cards goes back to the old scan, so it throws in the same way (applyPlay never makes one).
- suitCount (bots.js:800-815): the head/tail indexes with the `<=` guards behave like `shift`/`pop`, and both are no-ops on an empty list. `oTop = o[0]` is read before any change. mast is counted the same way. No off-by-one.
- bpTricksWon (bots.js:649) vs engine.js:211 tricksWon/trickWinner: same 4-card filter, same lead-suit/trump rule, same strict `>`. Neither one counts claims. Incomplete tricks are skipped in both. It is the same in all cases, including rollout play-outs (bots.js:388, 390).
- bpHcp/BP_HV = engine hcp (`v[c[1]]||0`).
- Counts in place of lists: unseenAboveN, nMaster, canBeat (bots.js:1165: returns true early, false only when it has the led suit, else the trump test), dsF (bots.js:1329: mineN/hc/mineM/top/mateN/mateM/dmN/unA/unN), swF flags (bots.js:1066: hA/hK/hQ are exclusive per card; `every` on an empty list gives true; `dm.length` guard kept). All give the same values. isMaster is now called eagerly on every card, but it is pure.
- flF cached values: all are the same for the whole call (lowF/highF on non-empty `follow`; bpLow/bpHigh do not mutate it).
- Finesse loop: `bpSortDesc` gives the same order as the stable sort (no equal ranks within a suit).
- Weight keys (bots.js:1273, BP_FG): index map checked for decl/def, pos 1-3 and s/n. Other values of pos fall back to the old concatenation.

## Runs (mine)
- perfsim, 120 boards, main 0775296 vs branch: seed rv1 hash 2a629bdd9380 on both; WARM=1 seed rv2 hash 24b1408afce8 on both. The full trace files are byte-identical (cmp).
- heurab main vs branch: seeds k1,k2 (40 boards): 136,370 answers identical. Seeds m7,m8 (30 boards): 71,260 answers identical.
- claimtest (branch): claim solver ok, 655/2000 robot claims, 0 wrong, 0 mismatches.
- `node build.mjs --check && npm test -- 2` in the worktree: passes (EXIT 0; sim errors 0, long 0).
- Speed (load average 10-12, so noisy): perfsim total 3764 -> 3511 ms (rv1) and 3717 -> 3445 ms (WARM rv2), about -7%. kbPerStep 496 -> 483. heurab median 4.35 -> 4.04 µs (-7%) on one run. Another run, made while claimtest was running, showed no gain. I could not confirm the handoff's -15..-23% for botPlayH alone, but the direction agrees and nothing is slower in a reliable way.

## Merge
- `git merge main` into a scratch clone gives conflicts in bridge/js/bots.js (one line, ~390), js/min/bots.js and sw.js. The bots.js conflict comes from the squash merge: both sides changed the rollout play-out line. Take the branch side (`bpTricksWon`). The result is then byte-identical to the branch's bots.js. After `node build.mjs`, the tree differs from the branch only in sw.js (main's `bridge-v150` plus the new bots HASH), and `build --check` passes.
- Suggestion: bump CACHE to v151 in the merge commit, as the repo does for each released change.

## Minor (no action needed)
- bots.js:~729 the undefined-suit branch of isMaster is dead code in practice. It is kept only for strict identity.
- tests/heurab.mjs prints timings with no spread. Use more rounds on a quiet machine before quoting percentages.
