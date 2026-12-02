# Review r22-endgame22 — MERGE WITH FIXES
Penalty*1024+index sort exact with full fallback; following-suit order 37M moves() calls 0 mismatches; tKA keys 49M checks 0 mismatches; claim count-first 14,400 calls identical incl. boundaries. solverbench/endbench/perfsim (p,q,rv7)/perfab/claimsim/claimtest identical. Fix: END_POOL negative -> Math.max(0, ...) (bots.js:364).
