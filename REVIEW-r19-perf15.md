# Review r19-perf15 — MERGE WITH FIXES
No early/synchronous references to the six late modules (only guarded explorer.js:133/278). Key/click/bxHideScreens order unchanged in effect. Files in sw.js CORE. build.mjs:47 finds same 39 files. Tests pass on merged tree (stab, lazyload, missed, counting, ownexpl).
Fix: bump CACHE (index.html changed). Nits: early tap opens screen later even after other action (index.html:183); memsoak 30-board phase broken (memsoak.pw.mjs:46-58); lazyload doesn't cover card.js.
