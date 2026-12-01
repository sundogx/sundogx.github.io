# Review r18-feat22 (Declarer play practice) — 2026-12-01, independent reviewer
Verdict: MERGE WITH FIXES. Tests ok; feat21 failure modes avoided; no-peek sampling from declarer's view correct; merges clean.
Fixes:
1. MUST declarer.js:123-124: finesse/rise labels when the trick is already won by our unbeatable card; only if an unseen defender card outranks top.card; add test.
2. MUST declarer.js:150: finesse text "honour on your left" wrong when dummy led; say "with second hand (the defender who has just played)" or pick side from who led.
3. minor :116 fourth-hand unblock missing rankOf(c) < rankOf(top.card).
4. minor :490 "you need 0/-1 more": Math.max(0,...) or "already made".
5. minor :250 N/S cards in the current trick not counted as gone -> top winners undercounted.
Merge: sw.js CORE.push('js/min/declarer.js'); tests/all.js ['declarertest.js','15']; CACHE v80; defence.pw.mjs:45 allow #declarerBtn after; rebuild.
