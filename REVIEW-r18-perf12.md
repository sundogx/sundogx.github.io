# Review r18-perf12 — 2026-12-01, independent reviewer
Verdict: MERGE WITH FIXES. npm test/build --check ok; sim errors 0 long 0; ltdeal/drills/drillbid pw pass. Outputs identical
(lead practice calls/alerts/explanations; Your mistakes problem + HTML vs d9734f2). Gains hold: lead practice 0 tasks >50 ms
at 4x/6x (main 3 / 9); drNext 96->12 ms (4x), 170->18 (6x); at 6x Your mistakes still 8 tasks >50 ms (shorter: 523 vs 1297 ms).

Fixes:
1. MUST: leadtrainer.js:108-110 + ltDealDrop :141 — stale worker error handler (Leave/re-enter within ~20 ms) sets dwFail and
   kills the new worker for the session. Fix: local `const w`; in both handlers `if (LT.dw !== w) return;`; in ltDealDrop null
   onmessage/onerror before terminate().
2. Follow-up (main): same stale-handler pattern drills.js:158 and :522 (drDropWorker / DR.bwFail).
3. Suggested: ltdeal-worker.js:8 descsOf + leadtrainer.js:127 ltDescKey duplicate app.js:266-277 callDescriptions; share one
   function in bidding.js, or at least a comment at app.js:266.
4. Merge: take main's style.min.css (2a564b6) and rebuild.
5. HANDOFF: correct 6x tasks>50 ms (8, 523 ms).
Merge step: CORE.push('js/ltdeal-worker.js'); // feature: perf12  after sw.js:118.
