# Review r18-feat23 (missed problems come back) — 2026-12-01, independent reviewer
Verdict: MERGE WITH FIXES. No XSS (640 tampered entries fuzzed), no regressions; blocked/full storage ok; cap ok.
Fixes:
1. defence.js:674 / declarer.js:694: Review missed lets you "learn" a problem in seconds — move up a box only when due (dfMissDue); consider excluding practice repeats from Right x of y and streak.
2. defence.js:339 / declarer.js:372: kind.id must be own key of DF_LESSON / DC_LESSON (else "function Object()..." junk).
3. defence.js:343-347 / declarer.js:376-381: "clean copy" keeps unknown keys by reference; rebuild objects from checked fields; typeof c.strain === 'string'.
4. :527 / :559: "missed n" ambiguous -> "to review n".
5. Merge: tests/all.js ['missedtest.js']; bump CACHE.
Minor: reset group to stored value on startDefence/startDeclarer; aria-live for empty-state message and focus after New problems; "Saved in Review missed" when storage failed.
