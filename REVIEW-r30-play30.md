# Review: r30-play30 (second-hand follow rollouts + opening-lead check in layouts)

**Verdict: MERGE WITH FIXES.** I found no blocker. Both fixes are small and optional, so the branch can merge as it is. The gain is real and the CPU stays safe. The two fixes below improve correctness, but neither showed a measurable IMP effect.

Reviewed: `git diff main...r30-play30` at 44f39b0 (base 9867d2a = main HEAD), mostly `bridge/js/bots.js`.

## Measurements (mine, this machine, at most 3 processes)
r19-stim (`NEWEXP=end OLDEXP=end BASE=<main bots.js copy>`, 3 workers), branch vs main, IMPs a board:
| seed | boards | declarer | defenders |
|---|---|---|---|
| rvw30a | 3,000 | +0.203 +- 0.053 | -0.034 +- 0.045 |
| rvw30b | 8,000 | +0.141 +- 0.036 | +0.038 +- 0.027 |
| rvw30d (SIDE=def) | 8,000 | | +0.064 +- 0.027 |
| **pooled** | 11k / 19k | **+0.158 +- 0.030** | **+0.038 +- 0.018** |

The declarer result confirms the claim (+0.11). The defenders gain looks smaller than the claimed +0.08, but it is still positive at about 2 SE.

perfsim (`WARM=1 CPU=thread`, 30 boards). "main" is a bundle that is the same as the branch except for main's bots.js:
| seed | main p95 / p99 / max (ms) | branch p95 / p99 / max | over 10 ms | total CPU |
|---|---|---|---|---|
| rv1 | 2.38 / 3.63 / 4.7 | 2.47 / 4.11 / 4.8 | 0 / 0 | +20% |
| rv2 | 2.38 / 3.27 / 4.9 | 2.45 / 3.19 / 4.7 | 0 / 0 | +27% |
| rv3 | 2.45 / 3.11 / 3.8 | 2.44 / 3.11 / 4.3 | 0 / 0 | +21% |

- Memory allocated per step rose by about 30-45% (577 -> 849 KB on rv1). This is not a CPU problem, but it means more GC work.
- Determinism: a second run of branch rv1 gave the same decision hash (2e2373acacfa).

Cold isolate (r23-warmcmp, seeds c1-c3, REP 3, GAME = each bundle):
- All cards (ORD=all, with the warm-up): main max 5.4 ms (1 card over 5 ms), branch max 4.49 ms (0 over 5 ms); 0 over 10 ms in both.
- Rollout leads, first 30: main p99 / max 5.0 / 5.0, branch 4.44 / 4.44.
- Without the warm-up (WARM=0), both have 2 cards over 10 ms (about 14 ms). This was there before the branch: the warm-up handles it.
- Warm-up time is about +3 ms (45 -> 48 ms).
- src/warm.js plays only leads, so the follow path is not warmed separately. It shares rollPick and the play-outs with the leads, and the cold numbers show no problem.

Other checks:
- `node build.mjs --check`: clean.
- `npm test -- 2`: exit 0, no failures.

## Findings

1. **(Fix, medium) The lead check uses the wrong convention table.** See `js/bots.js:347` and `js/bots.js:569`.
   - The check uses `ddplay.js ddLeadCards`, but the robots lead with `leads.js leadCardOf` / `leadCards`. Those rules count the ten as an honour and include interior sequences (KJT, AJT vs NT).
   - I ran 1,396 server-robot opening leads (src/game.js, 4 robots). In 9-10% of them, the card the robot really led is not in `ddLeadCards(its hand)`. Examples: CT83 -> C3; AJT53 vs NT -> HJ; KT985 -> ST. `leads.js leadCards` gave 0 mismatches.
   - So on about 10% of boards with a hidden robot leader, layouts that match the real hand get the 3-point penalty.
   - Fix: use `leadCards` (always loaded with bots.js, because bots.js:4 requires leads.js). I tested a copy with only that swap against the branch (rvw30c, 8,000 boards): declarer -0.006 +- 0.018, defenders +0.012 +- 0.012. The result is flat, so this is a correctness fix and not a gain.
   - The comment at `bots.js:228-230` ("the robots' lead convention (js/ddplay.js ddLeadCards)") is also wrong.
   - The same mismatch exists in the page sampler (`ddplay.js:342,348`). That is outside the scope of this branch.

2. **(Fix, low-medium) The run-of-equals merge treats the card on the table as gone, so the cheapest winner can be lost.** See `js/bots.js:276-281`.
   - `gone = playedCards(play)` includes the trick in progress. If the led card lies between two of my cards (for example, the 9 led while I hold T and 8), the merge treats T and 8 as one card. The kept card is usually the lower one.
   - Result: `beat` misses the T, and the "highest" candidate can be a card that loses to the lead.
   - Frequency: 35 of 1,259 second-hand follows at 8-12 cards (2.8%; scratch script over 400 deals).
   - The candidate stays legal, and the rollout scores the card it really plays, so this only makes the candidate set worse.
   - Fix: build `gone` from completed tricks only, for this dedupe.
   - The same pattern exists before this branch in `botEndgame`'s candidate dedupe (`bots.js:520-526`), where it can hide the winning card from the search. Worth a separate look.

3. **(Note) Human opening leaders.** At online tables, a human leader is held to the robots' convention. The penalty is soft (3 points, about 1.5 suit-length units) and the page sampler does the same, so this is acceptable. A possible later change: apply the check only when `t.seats[ol.seat].kind === 'robot'`. That information is public: everyone knows which seats are robots.

4. **(Checked, OK) Information use.**
   - The rollout check uses only:
     - the opening lead card
     - the leader's played cards plus the sampled layout's cards (`playedBy[ol.seat].concat(h[ol.seat])`, bots.js:354)
   - The endgame check uses the same: `ld.pm` (played cards in the suit) with the layout mask, or `poolS ^ LM` for the second hidden hand (bots.js:484-488, 562-569). I checked the mask semantics against endPool: correct.
   - No real hidden hand is read.
   - When the robot made the opening lead, `olj = -1`, so there is no penalty. This is correct, because its own hand is visible.
   - When the robot is the leader's partner, or the declarer side, the leader is hidden and the check applies. This is correct.
   - `play.tricks[0].cards[0]` always exists: botEndgame needs exactly 2 hidden hands, which is only possible after the opening lead, and botRollout returns at bots.js:260 before any lead.

5. **(Checked, OK) Candidates and edge cases.**
   - Follow candidates come only from `fs` (cards in the led suit), so they are legal. botPlay also checks `legalPlays` (bots.js:174).
   - Voids: the discard/ruff branch is off by default (`ROLL_FDISC 'none'`). If it is turned on, it picks cards of other suits while void, which is legal.
   - The trick-winner loop in `beat` handles trumps and NT correctly. A ruffed trick gives no winner by following.
   - Partner-winning cases (3rd/4th hand) are not reached: only second hand is shipped (ROLL_FPOS '1').
   - The play-out counts `4*left-1-pos` (bots.js:325, 380-390) are correct for a trick in progress, and the DD finish starts on a trick boundary.
   - The `ROLL_NF` cap of 3 means the "4 candidates" in the description are at most 3: rc + 2 of {lowest, cheapest winner, highest}. When rc is distinct from all of them, the highest card is dropped. This matches the handoff ("4 candidates: 0 changed").

6. **(Checked, OK) Safety.**
   - botRollout, including the new ddLeadCards calls, runs inside botPlay's try/catch (bots.js:173).
   - The endgame lead check is not inside a try. It cannot throw: `h` always holds the lead card, `ld.f` is resolved, and the `require` fallback is the same pattern endLimits0 already uses. All bundles that run botEndgame load ddplay.js. counting.js's worker does not, but it never reaches botEndgame, as before.
   - Budget: the follow rollouts use the same card budget (ROLL_CARDSF 300, K <= 5, DD node cap). The lead check adds up to ROLL_POOL(D) calls to ddLeadCards per decision, which the card budget does not count. This is small: p99 is unchanged and max <= 4.8 ms.
   - Determinism: seeded from what the seat sees, plus the play including the current trick, with stable sorts. The hash repeated.

7. **(Nit)**
   - The comment at `bots.js:101-104` should say that BOT_OFF rolldecl / rolldef now also stop follow rollouts (the handoff lists this).
   - `rollFolOn` (bots.js:236) is hard to read as one expression.
