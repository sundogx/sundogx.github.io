# Review: branch r30-bid30 (ctlBidMeaning legality, Kickback for minors)

**Verdict: MERGE WITH FIXES.** The Kickback logic is correct and legal for the asker and the responder. Describe matches what the robots do, and a fresh DD seed confirms the gain. The fixes are merge chores: the sw.js conflict, DR.BV and CACHE. I also recommend a clearer system card line, because the convention applies in more auctions than the card makes clear to a human.

## What I ran (worktree, files not changed)
- `node build.mjs --check && npm test -- 2`: all pass (syscardtest 299 claims, 0 mismatches, 5 known issues; convtest, bidreview and worker all ok).
- `node tests/bidfuzz.js 3000`: 3000 auctions, 16832 robot calls, 0 problems.
- Fresh DD seed: `MINHCP=22 node tests/bidslam19.js 200000 +kback rv30x 2 1` gave **+164 ± 128 IMPs** (938 auctions changed). This agrees with the handoff (+1097 ± 293 per 1.0M, about +220 per 200k).
- My own probes (scratchpad scripts, not committed):
  - Robot Kickback auctions over 40k deals: 206 Kickback calls. With kback off, 197 of these hands bid 4NT. The other 9 bid the same 4D/4H as a kcask control ask or a control bid. No robot natural 4D/4H became Kickback.
  - Answer sequences: the steps, the queen ask, the 5NT grand try, and the five-level signoffs with two key cards missing (`4D P 4N P 5C P P`, `4H P 5C P 5D P P`) all work as intended.
  - Describe on/off for 30 hand-written auctions.
  - Forced doubles of the Kickback ask.

## Findings

### Correct (checked)
- bidding.js:1806-1812 (rkcbTable, kback). The four steps come from `nextCall` of the ask: clubs 4H/4S/4NT/5C, diamonds 4S/4NT/5C/5D. All steps are legal and at or below five of the minor. The gate at :1795 (`rhoCall === 'P'`, last bid is partner's) ensures the steps are only made over a pass.
- bidding.js:1848 and rkcbPlace. With two key cards missing, the asker bids five of the minor, or passes over 5C (clubs) or 5D (diamonds, step 4). With one missing and the queen known absent, the asker bids five.
- bidding.js:1897 (qaskCall). The four-level queen ask is the next step, which can be 4NT. It never lands on the trump suit: after the clubs 4NT answer, the next call is 5C, and the code returns null. The queen answers use the existing qask rows (6m with the queen, else 5m). This line applies to any four-level rkr answer with a minor as trumps. Today only Kickback produces those (kcdir is hearts only). If that changes later, the line needs a tag check.
- bidding.js:1990-1999 (kbMeaning) is read only where no table defines the call. Texas (`1N P 4D`), Gerber and its answers (`1N P 4C P 4D`, `2N P 4C P 4H`), splinters, transfers and humanMean (which runs first) are all unchanged. It also does not take over control bids: ctlBidMeaning runs first and handles majors only.
- It takes over kcask 4H with diamonds trumps (intended; the syscardtest check moved to 4S). It also takes over kcask 4D with clubs trumps (`1C P 3C P 4D`, `1N P 3C P 4D` were control asks on main). The handoff does not say this, but it is consistent: kcAsk then returns null, and kbAsk turns 4NT into 4D.
- bidding.js:2002-2009 (kbAsk) turns only 4NT RKCB for a minor into the ask. It checks that the call is legal and that the table does not use it, after kcAsk. Robots never reach Kickback through natural().
- Opponents and BID_SIDES. Each call is read with the knobs of the side that made it (explainBySide). kbMeaning, rkcbTable and qaskCall all read BID_OFF for the same side, so a no-kback side reads our 4D/4H as Kickback (full disclosure). A no-kback asker never gets step answers.
- bidding.js:1925 (ctlBidMeaning `!ctx.ok(call)`). This only affects calls that cannot occur in a legal auction. I agree it is describe-only. The new syscardtest checks cover it.
- Human partner. A human's 4D/4H in these auctions is read as Kickback, and the robot answers in steps. describeCall shows the same Kickback alert, so reading and explanation agree. When the robot asks, its alert spells out each step ("4H 1/4, 4S 0/3/5, ..."), so a human responder can answer it. A human's 4NT in the same auctions is still RKCB, with 5-level answers.

### Should fix at merge
1. **bridge/sw.js:193: merge conflict with main** (the generated HASH; main's bots.js and solver commits changed it). Resolve by rebuilding (`node build.mjs`), not by hand.
2. **bridge/js/drills.js:20: `BV: 13` not bumped.** Robot calls change. The handoff says so, but the branch does not bump it. Bump BV, and CACHE in sw.js, when merging.

### Recommended (human partner disclosure; not blocking under the DD rule)
3. **The trigger is broader than the card makes clear** (bidding.js:1993-1996, card.js:68). With kbf=4, a minor bid naturally by one hand is enough, and the call is Kickback wherever fourNTMeaning would make 4NT RKCB for that minor. Off-readings from main that a human would likely mean differently:
   - `1C P 1D P 4H` (opener's jump; usually a splinter): now Kickback for diamonds (main: natural 4+ hearts).
   - `1D P 2C P 4D` (opener's jump rebid in his own suit): Kickback for clubs (main: 6+ diamonds).
   - `1D P 1H P 2C P 4D` (jump preference to opener's diamonds): Kickback for clubs (main: "Raise: 5+ diamonds"). This is because kbn blocks only hearts (:1995).
   - `1C P 1D P 3C P 4D` (responder rebids his own diamonds): Kickback for clubs.
   - `2C P 2D P 3D P 4H` (responder's first natural suit): Kickback for diamonds (main: 4+ hearts).

   The robots read these the same way they explain them, so the human is never misled about what the robot thinks. But "where 4NT would be key-card Blackwood for clubs (diamonds)" does not tell a human when that is. Suggestion: say on the card that no raise is needed (a natural bid of the minor by either hand is enough), and that 4D is Kickback even over our own natural diamonds. Or measure a version that blocks 4D when diamonds is our natural suit. kbn=2 does this, but it measured worse DD: +426 vs +707.

### Minor
4. **A doubled Kickback ask has no DOPI-style handling.** rkcbTable needs `rhoCall === 'P'` (:1795). After `4D X` the responder bids naturally, and the asker can pass a four-level call. In my forced-double probe (opponents always double the ask, 127 boards), I saw `4D X 4H P P P` 4 times, e.g. `1H P 1S P 2C P 4D X 4H(natural 6+ hearts) P P P`. RKCB 4NT has the same gap. Robot opponents never doubled the ask in 40k normal deals, so this is low priority.
5. The opponents read a double of our artificial 4D as "Takeout double" 13+ (dblMeaning), not lead-directing. This was already true and only matters in the forced-double probe.
6. A human's 4NT after a Kickback answer (`1D P 2C P 3C P 4D P 4H P 4N`) is read as a new RKCB for clubs, not the queen ask. The queen ask there is 4S, and the alert says so. This is acceptable.
