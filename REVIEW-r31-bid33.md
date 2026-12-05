# Review: r31-bid33 (from 916f1e8)

**Verdict: MERGE WITH FIXES.** The fixes are the merge-time chores the handoff already lists. The code itself needs no change.

## Must do at merge
1. **DR.BV 17 -> 18** (`bridge/js/drills.js:20`). The robots' calls change (j3hr, r2l), so the bidding check must re-run. Then rebuild `js/min/drills.js`.
2. **CACHE bridge-v160 -> v161** (`bridge/sw.js:8` on main). The branch does not bump it.
3. Resolve the generated-file conflicts (see "Merge test" below): take main's `sw.js` and `js/min/bidding.js`, then run `node build.mjs`.

## Checks run (all on fresh seeds of my own)
| Check | Result |
|---|---|
| Restoring main: branch with `k:j3hr=0,k:r2l=12` vs 916f1e8 `bidding.js`, all four seats bid by robots, every call's alert and `describeCall` text compared | 55,000 deals (seeds ident-rev33a 5k, rev33b 50k): **0 changed auctions, 0 changed explanations**. The r21s=0 code paths are also identical by reading (`bidding.js:766-772`: 2N `<=14`, 3N `>=18`, no extra row, 2M `mn 5`). |
| Branch default vs main, same 50k | 44 changed auctions; 418 more deals change only an explanation (the new 2H / 3M ranges) |
| DD bidslam19, whole branch vs main, 200k, seed rv33q | test side = main: -304 ± 83 over 179 changed auctions, so **branch +304 ± 83**. This matches the claimed +295 ± 87 (b33d7). |
| bidhuman 20000, seed rv33h (not hm29) | main (`--k=j3hr:0,r2l:12`) sum 3011, branch 3004. **-7, which is noise**: every type is within ±0.004 IMPs a deviation, and lightOpen and open4M move by 1 board. 0 illegal calls, 0 forcing passes. |
| Merge with main (scratch worktree) | `build.mjs --check` up to date. `npm test -- 2`: no FAILED. syscardtest: 312 claims, 0 mismatches, with polish31's suit-symbol pins and the branch's 4 new claims both present. bidknobs: 216 knobs, 0 mismatches. Worktree removed. |

## Readings vs the robots' calls (100k robot deals, seed read-a)
- **1S-1NT-2H** (`bidding.js:659`): robots' 2H hands hold 10-16 HCP (the 10s are light third-seat openings). 3H hands hold 17-21. Explanation: "11-16 points, 4+ hearts". This matches. The 17+ hands are always caught earlier by 3H, or by 4S/3S/2NT, which come first in the table.
- **1m-1M-2M-3M** (`bidding.js:863`): robots bid 3M only with exactly 12 support points (312/312), because `supPts >= r2i` and 4M starts at 13. The explanation reads "Invites game: 11-12 points". This is deliberately wider than the robots' 12, so that a human's 11-point invitation is read correctly. Opener's next call: with 13+ HCP always game; with 12 HCP game 23 of 96 times (length points); with 11 HCP 5 of 38. "Opener goes on with 13+" is accurate in total points.
- 4M is read 13-18. Robots bid it with 13-20 support points (a few 19-20). This cap was already on main and is not part of this branch.

## Minor findings (no action needed to merge)
- `bidding.js:117`: the registry row gives r2l's default as `r2i`, but the real default is `r2i - 1` (the comment on the same row says so). bidknobs passes. The default column alone is misleading.
- `bidding.js:863`: the 3M explanation says "11-12 points" while the card says "11-12 support points". This is cosmetic.
- `card.js:44`: the wording is accurate. "(4 trumps, 11-15)" for opener's raise is the reading (`MM(11, 15)`). The robots also raise with 16 support points (3M starts at o2i=17) and with 10 HCP in third seat. This is a small looseness that was already in the system.
- `bidding.js:114` / `bidding.js:766`: r21s is dead code at default 0. It is kept as a knob, which is acceptable. Its registry text is long but accurate.
- `tests/syscardtest.js:347-348`: the robot claims (3M 11-12, 4M 13+) pass, but the 3M claim only ever sees 12 because the robots bid 3M only on 12. This is fine as a check, but it cannot catch a robot that bids 3M on 11.

## Merge test detail
`git merge main` on r31-bid33 has conflicts only in generated files: `bridge/sw.js` (HASH line) and `bridge/js/min/bidding.js`. `bridge/js/bidding.js` and `bridge/tests/syscardtest.js` merge automatically (polish31's pins at lines ~189-197 do not touch the branch's lines 79-80 and 347-348). After taking main's two files, `node build.mjs` regenerates `min/bidding.js` and the sw.js HASH. Everything passes.
