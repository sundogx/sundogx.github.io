# Round 63 card play: faster solver, equal-card check on, lazy endgame, double-dummy checks at 9-10 cards (19-20 Dec)

**What ships (5 commits after f4a55ce, cache bridge-v246):** the final code (f94d616) against f4a55ce, r32-stim 20,000-board seeds: defence **+0.078 ± 0.017** IMPs/board (+0.025 tricks, r63m7), declarer **+0.131 ± 0.016** (+0.040 tricks, r63m8). At 62398ce: defence +0.080 ± 0.016 (r63m3), declarer +0.116 ± 0.015 (r63m4). Server CPU (r32-alarmcpu ac3 40 3, idle, alternated): total 2,365-2,583 ms → 2,031-2,113 (before 3e387b4), 2,119-2,164 with it; p95 4.40-4.92 → 4.45-4.63; p99 6.7-7.3 → 8.2 (switch check).

| Commit | Change | Measured |
|---|---|---|
| 9441e3d | claimSolver 47% fewer nodes, same values | def +0.034 ± 0.013, decl +0.033 ± 0.010 (20k each, r63m1/m2) |
| 61eca83 | equal-card check on (`ROLL_EQPEN` 3, 'pdo'), robot seats only | def +0.062 ± 0.012 (20k); decl pooled +0.023 ± 0.006 (60k) |
| 62398ce | `END_LAZY` 1: endgame bounds cards that can't beat the heuristic's | decl +0.023 ± 0.007, def +0.005 ± 0.006 (20k each) |
| 3e387b4 | defenders' switch at 9-10 cards checked double dummy (`ROLL_DDB` 10, `ROLL_DDBT` 55000) | def +0.024 ± 0.007 (20k) |
| f94d616 | declarer's lead at 9-10 cards checked the same way (`ROLL_DDBD` 10, `ROLL_DDBTD` 55000) | decl +0.056 ± 0.009 (20k), +0.048 ± 0.015 (8k) |

Against double-dummy-sampling opponents (r19-vsdd, K=12): equal-card defence +0.031 ± 0.020, +0.035 ± 0.022 (4k each); declarer +0.049 ± 0.021, +0.033 ± 0.018, +0.035 ± 0.018 (4-6k); END_LAZY def +0.049 ± 0.013, decl +0.050 ± 0.020 (4k each); switch check +0.026 ± 0.010, +0.024 ± 0.011 (6k each); declarer lead check +0.038 ± 0.016 (6k), −0.011 ± 0.018, +0.064 ± 0.019 (4k each; pooled +0.030 ± 0.010). Lead check variants (8k, r63e1a, same boards as +0.048): 9 cards only +0.026, 30k nodes +0.005, 100k +0.053, weight 0.25 / 0.75 / 1: +0.034 / +0.045 / +0.044.

Server CPU of f94d616 (r32-alarmcpu ac3, load ~7, alternated): total +11% and p95 +6% over 3e387b4; 3e387b4 was 15% below f4a55ce on an idle machine, so the total stays about 5% below the pushed code.

## Solver (9441e3d)

Quick-trick and sure-trump bounds, 2nd/3rd-hand follow order, discard killer by tricks left/seat/suit, `value()` steps from a guess instead of binary search, table probes skip empty sets. Bench (1,000 real 7-8 card positions): nodes 2.08M → 1.11M, CPU 0.55x; held-out hash 86e85ef99b56 unchanged; 0 differences on 40k random positions (verify.js). Budget-bound endgame decisions solve 1.56x the layouts. Bench and checkers: `~/Projects/bridge-r63-work/bench` (clbench.js, verify.js, wchk.js). Gate solver changes on verify.js and wchk.js, not only the bench hash: one early bug kept the hash.

## Equal-card check (61eca83)

A robot that won a trick following suit held no lower card that would also have won (robots play the lowest of equals). Only seats played by robots are read (`robotSeat`: `t.seats` kind 'robot', not `t.subs`; no seats = tests = all robots).

| Opponent's equal cards | Side, seed | IMPs/board |
|---|---|---|
| robot (control) | def, r63d7ba 12k | +0.031 ± 0.014 |
| declarer picks at random | def, r63d7ba 12k | +0.003 ± 0.017 |
| declarer plays higher half the time | def, r63d7ba 12k | +0.004 ± 0.016 |
| both defenders at random, every seat read | decl, r63d7bc 5.5k | **−0.069 ± 0.026** |
| one human defender at random, robot seats only | decl, r63d7ca 12k | +0.019 ± 0.011 |
| same, higher half the time | decl, r63d7cc 12k | +0.023 ± 0.010 |
| human declarer at random, robot seats only | def, r63d7cb 12k | +0.017 ± 0.010 |

So reading people's cards could lose; reading only robots is safe. Harness: `~/Projects/bridge-r63-work/d7c/bridge/tests/eqrand.js`, `r32-stim-eq.js` (EQRAND=rand|false, EQSEAT=lho).

## END_LAZY (62398ce)

A non-heuristic candidate gets one null-window test against the heuristic card's count + 1; if it can't beat it, the count stays as a bound, made exact only when that card leads or the 8-layout stop needs it. At an unlimited budget the decisions are identical (endbench 25 boards) with 40% fewer nodes; budget-bound decisions go from 16 to 29 layouts.

## Switch check (3e387b4)

At a defender's switch with 9-10 cards, the rollout's best two candidates are solved double dummy on the rollout's own layouts (best-fitting first) within 55,000 nodes; the card with the best 50/50 blend of rollout and DD IMPs is played. Fewer than 2 layouts solved: the rollout stands. The rollouts model declarer by the robots' heuristic; this corrects them toward better declarers. Offline (old solver): unlimited top-2 +0.094 DD IMPs/board; switch decision mean 4.0 → ~15 ms.

## Measured, not shipped

- **Bigger switch check (e2 variant A: `ROLL_DDB` 11, `ROLL_DDBT` 100000, `ROLL_DDBW` 0.7):** vs robots +0.014 ± 0.012 (8k), +0.007 ± 0.008, +0.014 ± 0.008 (20k each; pooled +0.011 ± 0.005); vs DD declarers +0.042 ± 0.013 (6k), +0.017 ± 0.017 (3k). CPU on top of f94d616: total +6%, p99 13.4 → 19.4 ms. Not shipped for the worst-case time; constants patch `~/Projects/bridge-r63-work/e2/patch.diff`. Offline (e2diag/e2sim): unlimited, 3 candidates, to 11 cards +0.104 DD IMPs/board, so a faster solver would pay here.

- **lnt5 NT lead model:** vs robots +0.006, +0.013; vs DD-sampling declarers 9 runs x 12k pooled −0.003 ± 0.004. The robot gain comes from the robots' own declarer play.
- **Suit-contract leads (offline, l61 data):** side-suit length, own trumps and card choice all flat on validation. The hidden value is the led suit's honours (oracle partner HCP +0.118), which the auction explains only 30-41%.
- **Declarer leads (d5):** 0.49 of declarer's 0.898 DD-trick loss/board. The DD-best card is in the rollout's candidates 98.7% of the time; the play-outs are the error. Vetoing DD-bad rollout changes loses (the changes create guesses). cf6 (2nd-hand follow rollouts 600 cards / 8 layouts): vs robots +0.017 ± 0.0065 (48k), vs DD defenders −0.010 ± 0.016 (8k). Patch: `~/Projects/bridge-r63-work/d5/patch.diff`.

## Files

`~/Projects/bridge-r63-work/` (outside the repo; survives reboots): BRIEF.md, bench/, per-agent folders with NOTES.md, patches and logs. Seeds are named r63<agent><letter>.

## Round 64 (Dec 20, 15:50-22:00)
Base 1c9da74. Work folders: ~/Projects/bridge-r64-work/{f1..f4}, status in STATUS.md there.
- Shipped d431667: solver lead ordering, 24-29% fewer nodes at 9-11 cards, same values. Def +0.015 ± 0.008, decl +0.001 ± 0.007 (20k each).
- Added, default off: `ROLL_HXPEN` heuristic replay check (f2). Hidden robots' earlier cards are replayed by botPlayH on each layout; misfits cost misfit points. With `ROLL_HXPEN=1`: def +0.095 ± 0.018, decl +0.131 ± 0.023 (20k each); vs DD opponents +0.047 ± 0.052, +0.067 ± 0.044 (def), +0.129 ± 0.071 (decl), all 1.5-2k boards. Cost about +20% server CPU total, p95 about +17% (botPlay x1.3-1.4). Off by default only for CPU. Merged by hand onto d431667 (the patch as made reverts the solver change); default play hash unchanged (487473ea27cb). An 80-board smoke test after the merge read -0.43 ± 0.24, which is noise at that size, but rerun a 20k r32-stim on the merged code before turning it on.
- Not shipped:
  - `ROLL_DEL` 11 (f4): vs robots +0.032 ± 0.010 (48k), but vs DD defenders -0.035 ± 0.027 (6.2k). Needs about 6k more vsdd boards. Patch at f4/patch.diff.
  - DD check for defenders' 2nd/3rd hand follows (f3): +0.017 ± 0.006, vsdd +0.011 ± 0.011, CPU p95 +16%. Patch with default-off knobs at f3/patch.diff.
  - Exact finishes from 7 cards, `ROLL_DDT6` 10k/24k, `ROLL_DEL` 13: flat or worse.
- Possible bug found by f2: the equal-card check (61eca83) reads robots at friends-mode tables, where robots' cards come from the browser's DD sampler, not the heuristic. HXPEN skips those tables; the equal-card check should probably skip them too.

## Rounds 65-66 (Dec 21)
Work folders: ~/Projects/bridge-r65-work/{g1..g4}, ~/Projects/bridge-r66-work/{h1,h2,lead}; status log in bridge-r65-work/STATUS.md.
Shipped (perfsim p 20 hash at the end: 3c08f1d44c18):
- f3e5f85 bpOwnPlay: robots' play is read only where it comes from the robots' own rules (server tables). Fixes the page worker reading the player's own cards (the worker table has no seats) and stops reads at friends-mode tables (DD sampler; it keeps low-of-equals 99.8%, so mostly a precaution). tests/eqowntest.js.
- bd6051c ROLL_DEL 11: declarer vs robots +0.032 +- 0.010 (48k, older base), +0.018 +- 0.016 (20k current); vs DD defenders -0.009 +- 0.018 pooled (14k). CPU +0.6%.
- 238c162 faster replay check (g1): mask-based replay, ROLL_HXRED, botLeadWithM. botPlay CPU with HXPEN x1.36 -> x1.10; 30/69 of 19,873 boards differ from the slower version.
- 6906092 ROLL_HXPEN 1 (on): def +0.058 +- 0.017, decl +0.088 +- 0.023 (20k each, r65g1b); def +0.074, decl +0.046 (8k, r65g1a). vs DD declarers +0.065 +- 0.033 (4k, r66La), vs DD defenders +0.034 +- 0.050 (4k, r66Lb). Server CPU on a quiet machine: 2540 vs 2549 ms total, p95 5.32 vs 5.39 (r32-alarmcpu ac1/ac3, 8 runs each ABBA).
- 4921d88 ROLL_LHUM 1: a person's opening lead is read leniently (bpLeadAny). With a person leading by another method: robot declarer +0.045 +- 0.024, robot partner +0.056 +- 0.017 (12k each) vs the exact-card read. Robot leaders at server tables unchanged; at the page and friends tables robot leaders now also get the lenient read.
Not shipped (patches in the work folders):
- g2: no CPU saving within -0.01 IMPs (END_RCSTOP 8/12, ROLL_ESTOP 3, END_NODES 30000 all lose 0.01-0.045). Profile: rollouts 39%, endgame 28%, DD checks 11%, server overhead ~15% (structuredClone/broadcast ~9%, untried).
- h2: replaying hidden robots' own discards (ROLL_HXDISC; they were skipped by the forced-follow test) def +0.005, decl +0.016; defenders reading partner's lead -0.022; HX_W refit +0.007. All flat.
Open: robotSeat treats empty seats and robots put in mid-board as robots for earlier cards (g4 audit item 6); botPlayH0 signals read people as robots (item 2).

## Rounds 67-68 (Dec 22)

Committed after 52ad51e (deployed Dec 21), not pushed or deployed when this was written:

- **e51a67b** (v253): a robot put in a seat mid-board carries `since`; its earlier cards (a person's) are not read as a robot's.
- **951b573** (v254): `ROLL_DDBF 10`, `ROLL_DDBTF 30000`, defenders' follows in 2nd and 3rd hand checked double dummy at 9-10 cards. def +0.021 +- 0.006 (20,000, r67a); against DD-sampling declarers +0.009 +- 0.009 (5,000, r67w). Server CPU +4.2%, p95 +1% (idle machine). perfsim p 20 hash 6d3bd4624c04.

The auction replay check (`ROLL_CXPEN`) was built in this round and shipped in round 69, below.

Tried, no change made:
- `ROLL_HXPEN 2` against 1: def -0.007 +- 0.009, decl -0.015 +- 0.005 (12,000 each).
- `ROLL_HXLAYS 160`, `ROLL_HXCAP 1000` against 64, 400: def +0.006 +- 0.009, decl +0.018 +- 0.015 (12,000 each).
- Reading a person's small cards as signals, or not: all within +-0.012 (12,130 boards for each of four habits, and with a robot partner). Harness and patch in `~/Projects/bridge-r68-work/i2`.

## Round 69 (Dec 22-23)

Committed, not pushed or deployed when this was written:

- **c0a74a9** (v255): `ROLL_CXPEN 1`, the auction replay check. A hidden robot's calls are made again with its whole hand in each layout; a call it would not have made costs misfit points. The real layout always reproduces the calls; the pool's best-fit layouts missed at least one 40-73% of the time at 8-13 cards. People's calls are not read. On top of 951b573:

| test | boards a side | def IMPs/board | decl IMPs/board |
|---|---|---|---|
| against robots (r69s) | 20,000 | +0.112 +- 0.021 | +0.095 +- 0.021 |
| against DD-sampling opponents (r69v) | 5,000 | +0.039 +- 0.038 | +0.047 +- 0.042 |

  Server CPU on an idle machine (16 runs each): +1.6% total, p95 5.04 -> 5.27 ms; together with `ROLL_DDBF`, against both off, +6.3% and +6.1%. perfsim p 20 hash e77bd1847c11. `tests/f2human.js` now counts the seats whose calls are read too (0 of them people's).
- **ab9f452** (v256): the browser's robots (practice, friends tables). `RobotDD` pool 96 -> 192 and `wAU 0.5`: the hidden robots' calls are read in undoubled contracts too, not people's (`view.people`) and not with BEN robots. `tests/ddacc.js`, IMPs a decision:

| seed (boards) | declarer | defenders |
|---|---|---|
| r69p (1,500) | +0.0088 +- 0.0044 | +0.0061 +- 0.0050 |
| r69q (3,500) | +0.0073 +- 0.0034 | +0.0021 +- 0.0027 |
| r69r (4,000) | | +0.0087 +- 0.0026 |
| pool 192 alone (r69q; r69r) | +0.0013 +- 0.0023 | +0.0047 +- 0.0020; +0.0063 +- 0.0019 |

  Those runs play every card by botPlay, which the play check assumes exactly, so they flatter a larger pool. With every card chosen by the page's own engine (`PLAYDD=1 LEADDD=1`, every=1; 900 boards r69x and 250 of r69y), old settings against new, undoubled contracts, a decision: declarer -0.0001 +- 0.0042 IMPs, +0.0020 +- 0.0009 tricks; defenders +0.0046 +- 0.0038 IMPs, +0.0042 +- 0.0010 tricks. So more tricks on both sides, no measurable change in IMPs. Doubled contracts, too few to read: 75 of 3,069 choices changed in r69x, about -0.025 +- 0.010 IMPs, opposite in sign to r69q (+0.011 +- 0.008). Next: a longer `PLAYDD=1` run.

Tried, no change made:
- Retunes with the calls read (12,000 a side, r69k; def / decl): `ROLL_PMIN 1024` with 512 layouts +0.017 +- 0.019 / -0.007 +- 0.017; `ROLL_EQPEN 1.5` -0.004 +- 0.007 / -0.007 +- 0.005; `ROLL_LPEN`, `ROLL_ELPEN` 1.5 -0.002 +- 0.008 / +0.003 +- 0.006; reading a silent seat's later passes +0.004 +- 0.005 / +0.010 +- 0.009.
- Page: `wAU 0.25` or `0.3`, pool 288: no better.
- Page opening leads from the layouts that fit the robots' calls (only 10% of the lead sampler's do): -0.012 +- 0.019 IMPs/board (3,000 boards, r69l). Harness: `~/Projects/bridge-r69-work/lead/bridge/tests/leadcalls.js`.

Open: a stronger reading of the cards played on the page (`wOpp`, `wPart` 0.4 against 0.8): declarer +0.0023 +- 0.0018, defenders +0.0051 +- 0.0020 (3,000 boards, r69u). Not shipped: that test plays every card by botPlay, which is exactly what the reading assumes, so it flatters the change. Measure it with `PLAYDD=1` first.
