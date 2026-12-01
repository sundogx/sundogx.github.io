# Review r18-play18 — 2026-12-01, independent reviewer
Verdict: MERGE. Weights refit reproduces on fresh seed rv18p-s1 (12k): declarer +0.117 ± 0.024, defenders +0.067 ± 0.021 IMPs/board;
page Beginner: declarer +0.058 ± 0.026, defenders +0.003. ddClasses fix played-out (3k, solver robots): declarer +0.016 ± 0.006
tricks (+0.08 IMPs), defenders +0.008 ± 0.005; ~0.8 extra solver decisions/board, page budget 1.5 s; Worker: only gates askThink.
Follow-ups: correct HANDOFF ddClasses figures; skip solver when the current trick is already won above all our cards; common
rules should say `node tests/sim.js | tail -1`.
