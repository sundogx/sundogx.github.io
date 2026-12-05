# Review: branch r30-perf32 (js/engine.js hot helpers)

**Verdict: MERGE.** On every input that callers pass, the rewritten helpers give the same results as main. The tests, the build check and the page tests pass, and the speed gains reproduce. I found two differences, but both need inputs that no code path makes (see Findings). Neither one blocks the merge.

Branch: 3 commits on main e795971. The code change is in bridge/js/engine.js only, plus the generated js/min/engine.js and sw.js HASH, tests/engineab.js (new) and the CPU=thread option in tests/perfsimab.mjs.

## Function by function (worktree bridge/js/engine.js)
- **sortHand (:24-51)**: Returns a new array and does not change the input, as before. Old: `slice().sort()`. No caller can depend on an in-place sort, because the old code never sorted in place. The key is (suit index+1, 13-rank, position). rankOf always returns an integer from -1 to 12 for a string, so each key is unique. The insertion sort therefore gives the same order as V8's stable sort with the old comparator. Holes, non-strings (String objects, undefined), empty strings and more than 64 cards all use the old code. The shared `sortKeys` buffer is safe: rankOf cannot re-enter sortHand, and the result is copied out before the function returns.
- **hcp (:82-94)**: Same result for '10' notation ('S10' scores 0), lowercase cards ('sa' scores 0), one-character strings, non-ASCII strings and holes (skipped, as reduce does). Non-arrays use reduce.
- **suitLengths (:95-108)**: Any card that is not S/H/D/C, any hole and any non-string uses the old forEach. Key order {S,H,D,C} is the same.
- **bidValue**: The char-code switch matches `STRAINS.indexOf` for C D H S N.
- **auctionTurn**: Matches the old nextSeat loop, including a non-seat dealer (it becomes 'N' after one step, then SEATS[(n-1)%4]), an empty auction and a string or array-like with a length.
- **auctionOver (:134-139)**: Same for short auctions (n<4), passed-out auctions, P P P X, and 1C X P P P / XX P P P.
- **legalCalls (:140-)**: Each call builds a new `calls` array. BID_NAME holds immutable strings and is not exported. So when a caller changes the returned array (I tested push, index writes and length=0), nothing leaks into later calls.
- **trickWinner**: Keeping bs/br in variables gives the same result as computing them again each time. Empty or holed tricks throw TypeError in both versions.
- New top-level consts (SORT_SUIT_CC, sortKeys, HCP_V, HCP_CC, BID_NAME): no other script in js/, src/, tests/ or ben/ declares these names, so no duplicate-`const` clash between classic scripts.

## Findings (none blocking)
1. bridge/js/engine.js:89 (hcp): the result can differ only after the running total has already become a string. This needs a non-string card whose `[1]` is, for example, 'toString'. The new code then skips the `+ 0` for one-character and non-ASCII strings, so the concatenated string is shorter. The input is nonsense and no caller passes it.
2. bridge/js/engine.js:138 (auctionOver): on a sparse auction array with a hole among the last three entries, the new code throws TypeError. The old code ignored the hole, because `every` skips holes. Every auction is built with push or slice, so the arrays are dense. The source comment "= auction.slice(-3).every(...)" is therefore accurate only for dense arrays.
3. Nit: tests/engineab.js is useful, but it uses seat-valid tricks only and never tests sortHand on more than 15 cards. My own test (below) also covers 60-80-card hands and duplicates.

## What I ran myself
- My own differential test, old engine.js (`git show main:`) against new, with my own xorshift seed. 2.71M checks of hcp, suitLengths, sortHand, auctionTurn, auctionOver, legalCalls, isLegalCall, bidValue and trickWinner. Inputs included '10' and lowercase cards, surrogates, String objects, null, NaN, holes, 60-80-card hands, duplicates, odd dealers and odd calls. I also compared fresh/mutated/key-order metadata. Result: **0 diffs**, apart from findings 1 and 2, which I found only by building those inputs on purpose. Script: /private/tmp/claude-501/-Users-admin/c95d256f-4c77-4778-9fcf-01deefc13883/scratchpad/rv32/diff.js (diff2.js leaves out those two inputs).
- Branch tests/engineab.js, 50k cases: 0 diffs. Speed-ups match the handoff: hcp 246->63 ns, sortHand 591->125, legalCalls 395->132, suitLengths 292->87, auctionTurn 45->19, auctionOver 37->17, trickWinner 62->41, bidValue 19->16.
- perfsim, src/game.js built from main (git archive) and from the branch:
  - seed zq7, 40 boards: hash 376e45bf7c82 for both; total CPU 1754 vs 1782 ms, which is flat.
  - seed k9, 25 boards, ROLL_WARM=1: hash 6d9026491def for both.
- `node build.mjs --check`: up to date. `npm test -- 2`: pass (rc 0, 46 s).
- Playwright: polish26.pw.mjs (bidding box labels, full board played): 21/21. drillbid.pw.mjs (bidding box, legal calls): all ok. stab.pw.mjs (hand display, sortHand of practice deals): all ok.
