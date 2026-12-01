# Review r19-play19 — MERGE WITH FIXES
- State safety, RNG determinism, gating (server only, not t.local/Beginner), legality: OK.
- Declarer gain reproduced: +0.302±0.115 (800, seed rev-r19-xq7), +0.345±0.073 (2000, rev-r19-k2). Defenders +0.053±0.050 (2000, rev-r19-k3) — within noise.
- workerd (wrangler dev): 25 boards, 0 errors/stalls; total CPU ~209 ms/board vs main ~192.
- Cold-process CPU per botPlay at leads 9-12 cards: branch median 3.3 ms, p95 10-13 ms, max 21 ms; 5-11 of ~115 leads >10 ms (main: 0).
Issues:
1. bots.js:159 no try/catch around botRollout; a deterministic throw would freeze a server table (alarm retries same thing). Wrap; check r in legalPlays.
2. bots.js:171,206 budget counts heuristic cards only, not 32-layout pool scoring/endLimits; not a hard CPU cap. Free plan = ~10 ms CPU per invocation (README:154,437).
3. botWhy clobbered by simulated botPlayH; save/restore.
4. 32-layout pool even when K small; size from remaining budget.
