# Review: r30-perf30 (bots.js perf, identical decisions)

**Verdict: MERGE.** The robot decisions are identical: I read every hunk and ran my own comparisons on seeds and sizes the author did not use. The tests and the generated-file check pass. I found no blocking issues. There is one optional cleanup (dead code) and one note on the timing claim.

Branch 1b45b46, base = main 5db7e3d (merge-base = main, so it merges cleanly). Files: bridge/js/bots.js, js/min/bots.js, sw.js, HANDOFF-r30-perf30.md.

## 1. Behaviour, hunk by hunk (line numbers are in the branch's bridge/js/bots.js)
- **bpLow/bpHigh (577-578):** They give the same result as `reduce((a,b)=> rankOf(b)<rankOf(a)?b:a)`: the first of equal ranks, because the compare is strict. An empty array throws a TypeError with the same message. Reading `arr[0]` before the throw is harmless. The only difference is on sparse arrays (reduce skips holes), but none reach these functions: every caller passes an array made by push, filter or a literal. I found no catch that depends on the error message.
- **bpOf/bpOfN (579, 584):** The bodies are byte-for-byte the old closures. Neither the old nor the new versions used any per-call state.
- **Module-level state, reentrancy:** The new module-level items are pure functions plus a constant table that nothing writes to (`BP_CARD`, 157; only read at 610, 676, 1168). Its entries are immutable strings. botPlayH is reentrant (bpDepth), and the helpers hold no state, so nothing is shared unsafely between the server Worker, page workers or nested calls. `const low = bpLow, ...` (607) only gives the old names to the new functions.
- **BP_CARD (157):** `'SHDC'[i/13] + RANKS[i%13]`. This matches BP_SUIT_IX, the `si*13` layout of mk, and `SUITS = ['S','H','D','C']` (engine.js:4). So `BP_CARD[b+r] === s + RANKS[r]` at 610 and 1168, and `BP_CARD[si*13+r] === SUITS[si] + RANKS[r]` at 676.
- **suitCount (675-676):** `a/b/o` get the same values as before (`rankOf(BP_CARD[si*13+r]) === r`), in the same descending order, and are still fresh arrays. Moving the declaration earlier hides no outer name: no line between the old and new positions uses `a`, `b` or `o`.
- **bpSortDesc in declCardIn (583, 811):** It sorts only if some adjacent pair is strictly increasing (a `<` test, so equal ranks pass). Otherwise the array is already non-increasing under the comparator. A stable sort leaves such an array unchanged and returns the same object, so skipping the sort is exact. `.sort` sorts in place, and both versions return the same array object.
- **claimSolver trick(), inline follow-suit move list (1404-1420):** I checked it token by token against the follow branch of moves() (1365-1381). The guard is the same: `k && h[seat*4+tSuit[b]]` equals `k>0 && h[seat*4+led]!==0`. So are `w`, `others`, `thr` (partnerWins is inlined as `(tSeat[w]&1)===(seat&1)`), `lowM`, both loops and the run-skip. Every other case still calls moves() with the same arguments.
- **claimSolver trick(), 4th-card loop (1447-1459):** In the old k===3 path, the only writes I could not find a reader for are `tSeat/tSuit/tRank/tWin[b+3]`, and `tM[b+su]`, which was XORed on and back off around `search()`. tKA was not written there before either (k<3 guard).
  - The next trick uses indices b+4 and up.
  - moves() and the inline code read `tSuit[b]`, `tWin[b+k-1]` (at most b+2) and `tSeat/tRank/tSuit[w]` (w ≤ b+2).
  - The k===3 pre-filter reads `tWin[b+2]`.
  - setCur() writes indices 0..k0-1 before it reads them.
  - Stale values at b+3 (also left behind by a CL_BUDGET throw) are never read, and setCur's `tM.fill(0)` resets tM.
  - The control flow is unchanged: the old code also returned on `res === isMax` and fell through to `return !isMax`, and at k=3 lastBest is not touched.

## 2. Identity, checked independently (these seeds and sizes were not used by the author)
- tests/perfsim.mjs, 250 boards each, seeds `zeta7` and `k9x`, main vs branch: hashes 5c6b2fc1e679 and c290b293364a on both sides. `cmp` of the full trace files: identical.
- tests/endbench.mjs, seed changed to `rev-k3`, 80 boards (2560 positions, 4 modes): dumps identical, 10,240 lines, same botEndStats (30,367,238 nodes).
- tests/solverbench.mjs, seed changed to `rev-q8`, 1500 positions: dumps identical (26,365,473 nodes). The built-in A/B run (600 positions, 6 rounds) also reports "dumps identical".
- tests/sim.js with my own seeded Math.random (seed 424242, 3000 boards): output identical, errors 0, long 0.
- `npm test -- 2` in the worktree: rc=0. The worktree is still clean afterwards.

For these runs I extracted main and the branch with `git archive` into a scratch folder and changed the seeds in copies of the scripts. The branch was not edited.

## 3. Generated files
- `node build.mjs --check` in the worktree says "js/min/ and style.min.css up to date" (rc 0). The same check covers the sw.js HASH, so js/min/bots.js and sw.js are current.

## Findings (none block the merge)
1. **Dead code (bots.js:1365-1381, optional):** The follow branch of moves() can no longer run. trick() is the only caller of moves() (1420), and it now handles every follow-suit node inline. The logic exists twice, and future edits to the follow-suit move order must change both copies. Suggestion: add a comment at 1365 that says the branch is kept for reference and points to 1405, or remove it. Removing it does not change any decision.
2. **Timing claim:** My solverbench A/B (load about 13-15) gave a min of 0.1536 → 0.1472 µs/node (-4%) and a median of 0.1624 → 0.1603. This matches the handoff's "small and positive, about -4%". I did not measure the server per-step numbers again.
3. The handoff's note about seatShown's cache (bots.js:132) is outside this diff and was already known.
