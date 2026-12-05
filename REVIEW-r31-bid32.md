# REVIEW r31-bid32 (constructive bidding thresholds)

**Verdict: MERGE** (with the merge-time items below; no code fix required).

What: independent check of branch r31-bid32 (9ceabe3, from 9532597) against main 7b0b23c.
Why: the branch changes uncontested bidding thresholds (ntg, acc, acc2, j3h, w2m/w2mh, r2g/r2i/o2i/r2m).
How: whole-branch measurement on fresh seeds of my own, reading/describe probes, bidfuzz, bidhuman, syscardtest,
and a trial merge with main.

## 1. Independent measurement (fresh seeds rv31q / rv31qd, not used by the branch)

Spec for the "main" side (one side gets main's values as knobs; result negated):
`k:ntg=25,k:acc=0,k:acc2=0,k:j3h=0,k:w2m=0,k:w2mh=14,k:r2g=12,k:r2i=10,k:o2i=16,k:r2m=0`

First I checked that this spec reproduces main exactly: 4000 deals bid by 9532597 with no knobs and by the branch with
the spec gave 0 different auctions (the branch with defaults changed 162 of 4000).

| test | seed | result (branch vs main) | branch's claim |
|---|---|---|---|
| card play `END=1 bidsim.js 200000` | rv31q | **+6884 ± 530** IMPs (8001 changed auctions) | +6036 ± 529 (s8) |
| DD `bidslam19.js 200000` | rv31qd | **+3849 ± 484** IMPs (7898 changed auctions) | +3972 ± 484 (d31d) |
| bidhuman 20000 hm29 (sum) | hm29 | main 2507, branch 2718; 0 illegal, 0 forcing passes | same numbers |

Both confirm the claim. Seed hygiene in the handoff: s1/s4 were screens, s7 and d31b chose acc2 = -1 over -2
(so they are selection runs), s2/s3/s5/s6 confirmed sets A and B (set A's s2/s3 used acc2 -2, not the shipped -1).
Only the whole-branch runs s8 and d31d are fresh for the shipped configuration; they and my rv31q/rv31qd agree.

## 2. Readings, describe and system card

Checked with a probe (robot's reading via `_metas`, `describeCall`, and the next robot's call distribution):

- 1NT-2NT: read 8 exactly, "Natural: 8 points, invitational" (bidding.js:973). Opener accepts with 16+ as in main
  (nta = 1 = main's lo+1), so a human's 2NT with 9 gets exactly the same opener action as on main; only the reading
  (and inference later) moves from 8-9 to 8. The card says "8 (3NT with 9+)" (card.js:30). Fine. Same for
  1NT-2C-2x-2NT and 1NT-2H-2S-2NT. 1NT-3NT read 9-15.
- 1S-1NT-3H (bidding.js:654-655): read 17-21, 4+ hearts, f:2, alert "Jump shift: 4+ hearts, game forcing"; described
  "Jump shift: 4+ hearts, game forcing, 17-21 points". Main already read a human's 3H here as a jump shift, 18+, GF,
  so the human reading changes only from 18+ to 17-21. Responder never passes (6-12 hands: 3NT, 4H, 4S, 3S, 4NT RKCB,
  5m); bidfuzz and bidhuman report no forcing passes. Card line card.js:38 matches.
- 4M over a weak two / 3-level preempt (bidding.js:1258-1260, 1287): read "12+ points, 6+ spades", f:0; the opener
  passed in 1499 of 1500 sampled hands after 2D-4S, 2H-4S, 2S-4H, 3C-4H, 3D-4S, 3H-4S. To play. Card (card.js:21)
  and conventions.js:32 match.
- bidfuzz 3000: 0 problems. describe 3000: 0 problems. syscardtest: 308 claims, 0 mismatches.

## 3. Findings (none blocking)

1. Low. bidding.js:656: 1S-1NT-2H is still read 11-18, but with j3h on the robots bid 3H with 17-18 and four
   hearts (unless an earlier row fires: 3S/4S with six spades, 2NT balanced, 3m with 18+), so 2H is really 11-16. Suggest `MM(11, j3h ? j3h - 1 : 18, ...)`
   behind a knob and measure; harmless as is.
2. Low/medium (human partner). bidding.js:856-859 with r2m = 1: 1m-1M-2M-3M is read as exactly 12 support points.
   The opener's acceptance here is not acceptInv (3M carries no `agree`, so line 2233 does not fire) but the
   natural() game test on combined points: on the branch the opener goes to game with 12+ (passes only with 11),
   on main he passed with 11-13. A human who invites with the textbook 10-11 is now raised to game on 22-23
   combined. Robots are consistent with themselves (measured), but the system card has no line for 1m-1M-2M
   continuations, so a human cannot know. Suggest a card line, e.g. "1{D}-1{S}-2{S}: 3{S} invites with 12 support
   points, 4{S} 13+" (and a syscardtest claim).
3. Low. The registry note for acc (bidding.js:51) says it covers "1M-2M-3M, 1m-1M-3M, ..."; it does not cover
   1x-1M-2M-3M (see 2). With acc = +2 and o2i 17 the responder now passes 1m-1M-3M with 6-9 HCP (supPts < 11)
   opposite 16-17: 25-26 combined passed out in some cases. acc was screened on set A (o2i 16) and not re-tuned
   after set B; the whole branch still measures well. Worth a re-screen of acc 1 on top of B in a later round.
4. Info. ntg also changes 2NT openings (2NT-3NT from 4), Stayman/transfer game routes and the 2NT overcall of a
   weak two (o2n path); covered by the whole-branch numbers.
5. Info. 3H jump shift is alerted, as main's jso reading already was; 3C/3D jump shifts in the same table are not.
   Consistent with existing practice, no change needed.

## 4. Trial merge with current main

`git merge main` in a scratch worktree: bidding.js, conventions.js, card.js, syscardtest.js, convtest.js merged
cleanly (qa31's Kickback text in bidding.js and conventions.js rkcb regexp do not touch the branch's lines). Conflicts
only in generated files: sw.js, js/min/bidding.js, js/min/conventions.js. Took main's sw.js (and drills.js is
unconflicted), rebuilt: `node build.mjs --check` up to date; `npm test -- 2` exit 0 (syscardtest 0 mismatches,
convtest all good, knob test 213 knobs 0 mismatches). Worktree removed.

## 5. Merge-time items

- Bump DR.BV in js/drills.js:20 (16 -> 17): robot calls change (as the handoff says).
- Bump CACHE in sw.js (main is bridge-v156) and regenerate the HASH line with build.mjs.
- Resolve sw.js / js/min conflicts by taking main's and rebuilding.
