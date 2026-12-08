# Round 43 card play: shared brief

- At server strength, robots pick almost every card with rollouts (8-13 cards left) or the endgame search (7 or fewer). Always measure with tests/r32-stim.js NEWEXP=end OLDEXP=end (BASE=main's js/bots.js copy) and tests/r19-vsdd.js (DD-sampling defenders, K=12).
- Round 39 leak map (tests/r39-leakmap.js, HANDOFF-r39-leak39.md on branch r39-leak39 and in main's tests): 2.03 tricks/board lost vs DD; 85% in the rollout zone. Declarer leads in the rollout zone lose most (0.48, 0.19 single-dummy fixable). When a rollout replaces the heuristic card it is wrong 22% of the time vs DD (0.10 tricks/board for declarer), yet it gains vs the robot defenders: it exploits their misdefence. Endgame search and opening leads: hindsight, don't work on them.
- Put each change behind a knob in js/bots.js; keep edits local (other agents edit the same file). fold39 removed many dead knobs: don't re-add them.
- Keep a change only if clearly positive (thousands of boards, ± SE) and not negative against the other defender type. CPU (tests/r32-alarmcpu.mjs p95/max) must not get meaningfully worse.
- Round 40 merged: NT discard rollout for declarer (ROLL_VOID, dsr40); roll39 budgets END_NODES 35000, ROLL_KD 7/ROLL_CARDSD 700, ROLL_CARDS 800. Alarm CPU is now p95 ~3-5 ms (busy machine): stay within +10%.
- Round 41 merged: DISC_KEEP 'lr' (NT discards keep running suits), cpu41 pool speedup (-5.5% CPU). tests/r39-leakmap.js has AUC=1 (auction-aware SD).
- Round 42 merged: ROLL_KD 9 / ROLL_CARDSD 900; ROLL_CX 'hs' (declarer leads at 8-9 cards: other end of the suit + fourth suit). Findings (sw42, cand42): most fixable loss is the rollout choosing wrongly among candidates it already has (noise), not missing candidates.
