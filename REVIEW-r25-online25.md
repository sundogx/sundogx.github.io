# Review r25-online25 — MERGE WITH FIXES (fixed 97ee6bb)
Resend limited to card/call/next; any other move clears it; server ignores card/call/next whose pm != current progress mark (older pages unchecked); Slow down keeps resend. Tests: online-client (partial rerun after fix), online-dupmark, online, online-multi, online-sleep, daily, robotsplit, serverbench pass.
