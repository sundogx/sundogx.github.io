# Common rules for round-22 agents (local file, not in git)

- Set up your own worktree from current main:
  `cd /Users/admin/Documents/sundogx.github.io && git worktree add .claude/worktrees/r22-<name> -b r22-<name> main`.
  Work only there. Code is in bridge/. First read bridge/README.md, the "Owner's UI choices" section of
  /Users/admin/Documents/sundogx.github.io/HANDOFF.md (keep every one of them), and your area's earlier
  handoff notes (the top of HANDOFF.md for rounds 10-12, plus the r10-r12 notes in .claude/worktrees/r1*/HANDOFF-*.md, HANDOFF-audit-*.md in the main
  folder) for what has been tried and what failed.
- Ship only measured improvements:
  - Robot logic: use the area's harnesses (tests/bidsim.js, bidloss.js, bidhuman.js, bidpar.js,
    playsim.js, defsim.js, leadsim.js, ddacc.js, heurfit.js). Report before/after numbers with enough
    boards to beat the noise, and keep changes that measure flat or negative out of the branch.
  - UI and stability: reproduce each bug first (Playwright or a Node test), fix it with the smallest
    change, then show it fixed.
- Playwright: playwright-core with `channel: 'chrome'`, installed in your own scratch folder (npm i playwright-core),
  serving bridge/ by request interception or a local static server; tests/stab.pw.mjs and tests/soak.pw.mjs show the pattern.
- Own only your listed files. Others are editing the rest. Put bugs you find elsewhere in your note.
  Do not touch bridge/ben/. Do not bump CACHE in sw.js.
- Before each commit: `cd bridge && node build.mjs && npm test` passes, and `node tests/sim.js | head -1`
  shows "errors":0 and "long":0. For server changes also run `npx wrangler dev --port <free port> &` and
  `BRIDGE_URL=http://localhost:<port> node tests/online.test.mjs` (plus online-multi).
- Never push, never merge to main, never deploy. Commit on your branch. Commit messages must not mention AI or Claude (no Co-Authored-By trailer). Don't commit .claude/.
- Write HANDOFF-r22-<name>.md at your worktree root and commit it. Include each change with its
  measurement or repro, what you tried that did not help, and open findings with file:line.
- HARD time limit: commit and report by 20:00 CST on 2026-12-01 (machine clock is now US Central: run `date`). Commit working increments as you go.
- bridge/js/min/ is generated and committed: after ANY edit to js/*.js run `node build.mjs` and commit js/min/ (tests/all.js fails when stale).
- Read the top of HANDOFF.md (rounds 17-19), the round-21 reviews REVIEW-r21-*.md in the main folder, and the r16/r17 notes in .claude/worktrees/r16-*/HANDOFF-r16-*.md and .claude/worktrees/r17-*/HANDOFF-r17-*.md for the latest open findings in your area.
- If the Playwright helper path above is missing, use playwright-core from bridge/node_modules or install it in a scratchpad folder.
- SAVE PROGRESS CONSTANTLY (Alec may run out of usage at any moment): commit to your branch at every working
  milestone and at least every 30 minutes, and keep a "## Resume here" section at the TOP of your
  HANDOFF-r22-<name>.md (what you are doing now, what is half done, next 3 steps, key numbers so far), committed
  with each milestone. A fresh agent must be able to continue from your branch and that note alone.
- Main is at b3326f2 (cache v103): rounds 20-21 merged (bidding ~3x faster, solver -29%/node, server claim split, sw.js HASH-verified installs). sw.js ends with a generated HASH line and js/min is generated: when you merge main, resolve conflicts in js/min/* and the HASH line by running node build.mjs, but take care to keep real sw.js code changes. A stale HASH line now breaks installs: node build.mjs --check must pass. Reviews: REVIEW-r20-*.md, REVIEW-r21-*.md in the main folder; audits .claude/audits-r19/.
- The machine is shared with other long jobs: keep at most 4 parallel processes for simulations.
- Send exactly ONE final report when done (or at the deadline) and end.
- NEVER use `git stash`: stashes are shared by all worktrees and the main folder (a round-22 stash swapped files between trees). Commit WIP to your branch instead.
