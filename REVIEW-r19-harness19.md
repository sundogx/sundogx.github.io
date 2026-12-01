# Review r19-harness19 — MERGE WITH FIXES
Tests only. Clustered SE formulas correct; changed-auction shortcut exact; LCG=1/OLD=1 reproduce old harnesses. merge-tree clean.
Fixes: defsim.js:16 DEF_OFF lacks 'rolldef' (play19); bidsim.js:30 BOTOFF lists lack rolldef (END=1 turns defender rollouts on); heurstim END=1 also runs declarer rollouts — say so in header.
