# Review r18-feat21 (Defence practice) — 2026-12-01, independent reviewer
Verdict: MERGE WITH FIXES. Generation, DD grading, sampled no-peek check, rotation/vul sound; npm test, sim (0/0), js/min ok;
home row ok; owner's choices kept.
Fixes:
1. MUST defence.js:361-366: stale worker onerror kills feature until reload (fast open/Escape or #dfGroup changes). Guard `if (DF.w !== w) return;`; null handlers in dfDrop before terminate(); reset DF.fails=0 in dfGot.
2. defence.js:101 "unblock" kind mislabels third-hand-high over a spot card: require your honours lower than partner's winning card.
3. Merge: CORE.push('js/min/defence.js'); TESTS ['defencetest.js','15']; bump CACHE; home row keeps Scoring + Defence once each.
4. minor defence.js:382: set idle timer when spare search returns empty after 20 s cap.
5. minor defence.js:364: misleading "no solver" text; optional Try again for m.error at :382.
6. minor a11y: aria-live on #dfResult (or focus verdict first); card buttons named by rank only (app.js:138, pre-existing).
7. nit :178/:519: "best on N" unweighted vs weighted averages.
ddplay.js:163 ddClasses bug confirmed: ddWorthIt wrongly false on 1.9% of choices; <= ~0.015 tricks/board; fix gone=completed tricks only, measure first.
counting.js:175 same stale-onerror pattern (falls back, less harm).
