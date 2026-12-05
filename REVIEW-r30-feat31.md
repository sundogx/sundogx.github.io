# Review: r30-feat31 (Hand evaluation practice)

**Verdict: MERGE WITH FIXES.** One small key-handling bug to fix first (F1). The other findings are minor. Then rebuild sw.js when merging (F5).

## What I checked
- `node build.mjs --check && npm test -- 2` in the worktree: pass. handevaltest: 20,013 checks. sim errors 0, long 0.
- `tests/handeval.pw.mjs`: 86/86 pass. `tests/progress.pw.mjs`: 86/86 pass.
- My own Playwright run (temporary script, now deleted). Branch compared with main, at 390x844 light/dark and 1280x800 light/dark:
  - Home: the only geometry difference from main is the new `#handEvalBtn`. Every other button, heading and group has the same box. So Card play's first row is unchanged (y 776 is checked by handeval.pw). The chip overlaps no button. On a phone it sits right of the "Card play" text (text ends at x 99, chip at x 237). On desktop it is in the third slot of the second row, as intended.
  - Screen: axe (wcag2a/aa) finds nothing, before and after answering, in all 4 views. No sideways scroll. 1280 dark (the shipped test skips it) looks right.
- Correctness, in Node: on 100,000 `heDeal` hands, every robot opening is Pass or a 1-4 level bid, so it is always on the pad (no 5-level openings). Every non-pass opening has a `describeCall` meaning. The highest LTC is 12, which matches the pad. `heFacts` matches `evalHand`/`ltc` (HCP, losers, lp, bal/semi), per the test and my reading of js/bidding.js:238-273. The `start` <= 30 limit keeps HCP within the 0-30 pad. `botCall(cards,'S','S',[],vul)` matches the signature at js/bidding.js:2646.
- Lazy load: with handeval.js delayed 2.5 s, a phone tap before it loads opens the screen when the file arrives. No errors.
- Storage: corrupt JSON, wrong types and a throwing `setItem` (quota) cause no page errors (all access is in try/catch). Odd display in one case: see F2.
- Leaving: Escape during a buffered digit goes home, focus is on `#handEvalBtn`, and the pending digit is dropped (`heStop` clears the timer). The window capture listener does nothing while `#handEval` is hidden, so after leaving no keys are swallowed or leaked to the table. While the screen is open it stops propagation, the same as counting.js and solver.js.
- Offline: covered by handeval.pw (the service worker keeps js/min/handeval.js).

## Findings

**F1 (fix before merge): a held key answers questions.** bridge/js/handeval.js:300-308. The keydown handler has no `e.repeat` guard (counting.js:341 has one).
- Holding Enter on "Next hand" deals a new hand. Focus then moves to the "0" pad button (`heFocus`, :196-200), and each auto-repeat clicks it. Measured: 3 keydowns gave 2 wrong answers (HCP 0, losers 0).
- Holding "1" answers 11.
- Fix: add `if (e.repeat) { e.preventDefault(); return; }` after the Escape line, as counting.js does.

**F2 (minor): corrupt records show "NaN% (a of b)".** bridge/js/handeval.js:107 accepts any `s.rec` object. With `rec.hcp = "abc"`, the record row reads "NaN% (a of b)" for good. The same entry can never be updated: `r[1]++` on a string is a silent no-op. Under strict mode it would throw. Fix: keep only entries that are `[int, int]` arrays.

**F3 (minor): typed numbers above the maximum drop the second digit.** bridge/js/handeval.js:290.
- On HCP, "3" then "5" answers 3, and the 5 is lost.
- On losers, "1" then "3" answers 1 (13 is over the 12 limit).
- This is acceptable because those totals are impossible. Answering the first digit and passing the second to the next question would be kinder. Optional.

**F4 (minor): no sign that a level is pending for the opening bid.** bridge/js/handeval.js:281. After typing "1", nothing on screen shows that a level is waiting for a suit. A typed P is then ignored. Optional: show "1…" in the keys hint.

**F5 (merge mechanics): sw.js conflicts with current main.** Main is now 9d5edc2 (slam30, cache v148). `git merge-tree` reports a conflict only in bridge/sw.js: the generated HASH line and the CACHE line.
- Fix: merge, take main's CACHE, bump it, and run `node build.mjs` to regenerate HASH.
- The branch itself never bumped CACHE (HANDOFF says so). The content-hash HASH still makes clients fetch the new file, but by project habit CACHE should be bumped at merge.

**F6 (nit): loader comments are out of date.** bridge/index.html:189 and :193 still say "the last three" load after the load event. With LATER = 6 it is now five (conventions, bidreview, progress, solver, handeval).

**F7 (UX note, owner's call): explanations are below the fold on phones.** The question box has a fixed height (380 px; 360 px on touch) so the layout does not shift. At 390 px the "This hand" explanations sit below it, off screen. After each tap the user sees only the one-line "Right/Not quite: …" message. The hand table's columns fill in, which helps. This is acceptable, but the owner may want the explanation inside the box on phones.

## Owner's UI choices
None are touched. The branch changes no table, auction, plates or pace code. Home groups stay 4/2/6, and the home geometry matches main except for the added chip.
