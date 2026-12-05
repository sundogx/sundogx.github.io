# Review: r30-comp30 (5 competitive-bidding changes)

**Verdict: MERGE WITH FIXES.** The fixes are small: card wording, DR.BV and the cache bump at merge. The gains are real. I re-measured all five changes together against all five off on fresh seeds, and card play and double dummy agree. The merge with main is clean apart from sw.js, and the full test suite passes after the merge.

## Independent re-measure (all five on vs all off, 200k deals each)

The harness cannot switch all five off for one side in a single run. bidsim's `k:` knob applies only to the side with the feature, so pxm3 needs a knob on the side without it. I used a scratch copy of tests/bidsim.js with an `OFFK` env var that sets BID_K for that side, here `{"pxm3":3.5}`. bidslam19 handles it natively: spec `-xpull,-pxbg,-sacn,-sacm,k:pxm3=3.5`, result negated.

| Run | Seed | Changed | IMPs for "new" |
|---|---|---|---|
| bidsim END=1 (branch) | rv30a | 8008 | **+6824 ± 700** |
| bidsim, plain heuristic (no END) | rv30a | 8008 | +5195 ± 665 |
| bidsim END=1 on the **merged** tree (main's play30 bots.js) | rv30c | 8042 | **+7178 ± 714** |
| bidslam19 DD | rv30a | 8070 | **+6983 ± 629** |
| bidslam19 DD | rv30b | 8046 | **+7079 ± 625** |
| bidhuman 20,000 hm29 (DD) | hm29 (not fresh) | – | on +0.194 (sum 2507) vs off +0.188 (2432): flat |

The handoff's separate card-play gains add up to about +6250 per 200k. The combined result matches that, so the five changes do not overlap much.

## Harness skepticism

- **Pairing.** bidsim and bidslam19 are paired within the same deals. Each deal is bid with one side "new" and the other side baseline (N-S then E-W), against an all-baseline auction. The SE is clustered by deal. Each call is read with its own side's knobs (BID_SIDES). This is sound.
- **Where the gain comes from.** I split the changed trials by whether the final contract was doubled (rv30a, END=1):
  - doubled → undoubled: 6677 trials, +5844 IMPs
  - doubled → doubled: 1147 trials, +969
  - undoubled → undoubled: 169 trials, -3

  So almost all the gain is from contracts that are no longer doubled, about 0.9 IMPs per changed trial. Heuristic play could bias this, because robots defending doubled contracts is the remeasure29 worry.
- **Is double-dummy independent confirmation?** For this question, yes. DD scores the same changed auctions with perfect play on both sides, so weak robot defence cannot explain the DD gain. DD gives about the same size (+7000/200k on two seeds) as card play. It is not independent on the bidding side, because both use the same robot opponents and the same auctions. pxm3 = 4.5 was chosen by card play on r30k1, but the fresh seeds remove that selection bias.
- **What remains uncertain.** Against humans, the robots' 3+-level doubles are judged against human declarers, and a human declarer's skill will differ from the robot's. Over-doubling probably costs at least as much there, so the direction of the change holds.

## Correctness

1. **xpull** (`bridge/js/bidding.js:1652-1657`) is correct. `h.sh[0]` is the longest suit, and it cannot be their suit when `L[st] <= 1`. NT is always left in. The return uses the `{ nat: true }` fall-through, the same pattern as xpass2 at `:1659-1661`.
   - **Pull targets.** natural() chooses the pull, not "bid your long suit". I checked hands with the xpull shape that are consistent with the puller's own earlier calls:
     - `2C 3D X P`: 3S 70, 3N 29, 3H 13, 4S 15 … of 150. The handoff case (void diamonds, six clubs, four hearts → 3H) is the strong-2C opener in a game-forcing auction. 3H is cheap, natural and forcing, so it is sensible, not a bug.
     - `1N 2S 3H 3S X P`: 85 of 89 hands pull to **3NT**, including 1-5-6-1 hands after responder showed five hearts. 4H looks more natural with a singleton in their suit.
     - `1H 2D 2H 3D X P`: pulls go to 3H/4H, the agreed fit. Sensible.

     These strain choices are suboptimal at worst. The total is measured, so there is no blocker. The handoff's open item (pull to the long suit) is worth a follow-up.
   - **Human partner.** A human's 3-level penalty double is read through the same dblMeaning (`xpen`), so the robot pulls it with the xpull shape. For example, in `1H 2D 2H 3D X P` the robot pulled 97 of 150 shape hands. This is disclosed by the new card row at `bridge/js/card.js:63`. There is no alert on the pull itself. The pass explanation "Leaves partner's penalty double in" (`bidding.js:~2798`) is still accurate.
2. **pxm3** (`bidding.js:2539-2541`) has one wording mismatch. The code uses 3.5 for every suit contract below the 3 level, so 1-level penalty doubles also use 3.5. The card (`card.js:64`) says "3.5 IMPs at the two level". Fix: "at the one and two level", or "below the three level".
   - **How doubles are read.** Doubles are read by `dblMeaning` as 8+ HCP "Penalty: expects to beat the contract" (`bidding.js:402,439`). That reading never used the IMP bar, and `ddplay.js:119-126` uses only the tag. So no reading goes stale with the new bar. The doubles are now just tighter than what is shown.
3. **pxbg** (`bidding.js:2653`) blocks the double instead of any bid ≥ 4H. That includes 4H/4S sacrifices and 4NT, not only "our own game". The card wording "(not instead of bidding our own game)" is close enough.
4. **sacn/sacm** (`bidding.js:2343`):
   - The sacm condition `!MIN(their) || lv >= 5` is correct.
   - sacn has a wording mismatch. The code blocks a sacrifice against **any** notrump contract, including 4NT, 6NT and 7NT, but the card (`card.js:65`) says "(not 3NT)". Fix the card to "not against notrump", or limit the code to 3NT. Slam cases are rare and the measured total covers them.
5. **System card and syscardtest.**
   - `tests/syscardtest.js:381-382` pins the xpull pass with `own:false` and random hands. It does not check what the robot pulls to (acceptable).
   - syscardtest: 306 claims, 0 mismatches on the merged tree.

## Merge test (temporary worktree, now moved to ~/.Trash/rv30-review)

- `git merge main`: the only conflict was `bridge/sw.js`. I took main's version (main's drills.js merged cleanly).
- `node build.mjs`: rebuilt the HASH entries for bidding/card.
- `node build.mjs --check`: up to date.
- `npm test -- 2`: **EXIT 0**, 0 errors in 3000 games.

## Fixes at merge

- **Bump DR.BV** 15 → 16 (`bridge/js/drills.js:20`). Robot calls change, and the handoff flags this too.
- **Bump CACHE** to v151 (`bridge/sw.js:8`, main is at v150), then re-run `node build.mjs`.
- **Card wording:** `card.js:64` "two level" → "one and two level" (or "below the three level"); `card.js:65` "(not 3NT)" → "(not notrump)".
- **Optional follow-up:** xpull pull strain. The 3NT pulls with a singleton in their suit and a known major fit look odd; worth a measured try.
