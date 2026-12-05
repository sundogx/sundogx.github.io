# Review: r30-feat30 (double-dummy solver), branch head d038bb7

**Verdict: MERGE WITH FIXES.** One real correctness bug: typed hands in dot form with a void put cards in the wrong suits, with no error shown. The fix is small. The rest of the branch is solid. Worker lifecycle, stale results, the late-load hook, offline use and the home layout all held up when tested.

## Checks run (worktree at d038bb7, branch not edited)
- `node build.mjs --check && npm test -- 2`: pass (EXIT 0; sim errors 0, long 0).
- `tests/solver.pw.mjs`: all 126 checks pass (390 light/dark, 1280, offline pass, axe on the play screen).
- `node tests/solvertest.js`: 1208 checks pass. **Not run by `npm test`** (see F2).
- Own probe (scratchpad, 390 and 1280; solver.js held back 3 s by the server): 14/14 pass.
  - A tap on Solver before solver.js arrives opens the screen when it loads.
  - A hand record opened before solver.js ran still gets "Play it out in the solver": `svRecordButton()` runs at load (solver.js:481).
  - 40 fast random card/Back/Forward moves with no waits: the numbers shown afterwards match a fresh re-solve of that position, so no stale results.
  - Leave/reopen 15 times while solving: `SV.w` and `SV.cur` are null after Leave, and no extra worker is left.
  - The URL does not change. No page errors. No sideways scroll.
- Home: groups 4/2/6. Card play's first row stays at y 776 at 390x844 (the fold, as on main), the new button is as tall as its row, home CLS 0. Screenshots at 390 and 1280 of the edit and play screens look right. Red suits are red everywhere in the solver (diagram, trick, card buttons, table header, tricks list, par). No owner UI choice is affected.

## Findings

**F1 (bug, fix before merge): dot-form voids shift suits.** In `js/solver.js:35`, `split(/[\s.,/|]+/).filter(Boolean)` collapses repeated separators, so an empty suit between dots disappears:
- `svParse('AKQ2..T92.832')` gives S AKQ2, **H T92, D 832**, C empty (should be S AKQ2, H void, D T92, C 832).
- `'.J54.T92.832'` gives the hearts as spades.
- `'AKQJ..T98765.432'` has 13 cards and reads as a valid hand with the hearts and diamonds wrong. In the browser it showed "♥10 is in North's and East's hands" only by chance. Without a clash, it is a silently wrong deal, and "Deal the rest at random" builds on it.

Dot form is the PBN hand format, and README:548 says "dots ... also work". Fix: when the text has dots (and no S/H/D/C letters), split on `.` alone, without `filter(Boolean)`, so empty groups stay. Add these three cases to tests/solvertest.js. A similar but smaller issue: `'AKQ2—J54'` (em dash as a separator) merges into spades, because the dash is stripped inside a group (line 40).

**F2 (merge step): add `['solvertest.js']` to `bridge/tests/all.js` TESTS, and add rows for both new tests to tests/README.md.** The note already lists this.

**F3 (merge step):** bump `CACHE` in sw.js at deploy (`CORE.push('js/min/solver.js')` is there and HASH has been regenerated). This is the usual rule.

**F4 (minor): `SV.failed` never resets** (solver.js:430). One worker error or one failed solve (any `m.error`, line 417) turns off the card numbers for the rest of the session, even after Leave and reopen. Suggestion: clear `failed` in `startSolver`, or only set it on worker creation or load errors.

**F5 (minor): the table poll never stops.** solver.js:269 polls `svSide` every 250 ms while the DD entry is not done. If the analysis workers never finish without setting `DD.failed`, it polls for as long as the screen is open. Suggestion: cap it, for example at about 2 minutes, then show "not available".

**F6 (minor): a blob URL per worker is never revoked** (solver.js:411). A new one is made after every Leave or 60 s idle. Each is about 1 kB, and learn.js:101 does the same. Suggestion: `URL.revokeObjectURL` after `new Worker`.

**F7 (minor, a11y):**
- Trick cells (`div.sv-tc`, solver.js:338) and suit symbols (`span.s`, solver.js:327) carry `aria-label` with no role. Screen readers mostly ignore that, so a trick cell reads as "black spade suit 4" and an empty one as "W". axe lists these as needs-review, not violations, which is why the test passes. Suggestion: `role="img"`, or `.sr` text.
- Playable ranks in the hand diagrams are 12x24 px on a 390 px phone (15x25 at 1280), below the 24x24 target. The 44x52 buttons in the move panel are an equivalent control, so this is acceptable, but noted.
- The level `<select>` is small on phones (font 13px).

**F8 (nits):**
- Enter in a hand box moves N→E→S→W (solver.js:490). Tab and the on-screen grid go N, E, W, S.
- Escape inside the paste textarea leaves the screen and loses the pasted text (solver.js:488 runs before the input check).
- The "lowest best card" goes by SUITS order (spades first, line 316), not the UI order the hand shows.
- The input `value` escapes only `"` (line 225; `&` is not escaped). This is harmless, since the text is your own.

## Areas checked with no problem found
- **Stale results:** they are keyed by the full position (hands, strain, declarer, play). The level is not part of the key, which is correct because the stored tricks do not depend on it. A result renders only if it is for the current position, and only one solve runs at a time, with the latest request queued. The worker is terminated in `svStop` (Leave, `bxHideScreens` via `svHide`, a #deal link opening a table), and the robot-busy wait timer is cleared.
- **Repeated open/close:** `svBuild` runs once, the global listeners are registered once at load, and the result cache is capped at 400.
- **Hand-record hook:** it works for both kinds of record:
  - live table records: `openRecord` is set synchronously before the MutationObserver microtask runs;
  - History records: `recordTable` is set synchronously.
  `#ddBox` redraws (stats.js interval) replace only that box's own content, so the button after it stays. Records with hidden hands get no button (`svFull`). A new `modal()` replaces the content and the observer adds the button again for the new board.
- **Back/forward:** the solver adds no history entries, and the URL does not change. This is the same as every other practice screen.
- **Offline:** solver.js is in CORE and HASH. The offline pass in solver.pw.mjs (SW installed, offline reload, table and card numbers) passes.
