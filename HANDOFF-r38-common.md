# Round 35 rules for every agent

- Main at start: d470883. Your worktree: /Users/admin/Documents/sundogx.github.io/.claude/worktrees/r38-<name>, branch r38-<name>.
- Deadline: commit final work by 02:15 PST (Dec 8). Commit WIP every 15-20 min.
- Do NOT push, merge, deploy, bump CACHE in sw.js, or use git stash. Commit only on your branch.
- No AI/Claude mentions in commit messages or code comments.
- Build and test: `cd bridge && node build.mjs && npm test -- 2`, `node tests/sim.js | tail -1` (errors 0, long 0).
- Playwright: `NODE_PATH=/Users/admin/Documents/sundogx.github.io/.claude/worktrees/r23-regress23/.claude/w/node_modules node tests/<x>.pw.mjs`.
- Local server for online tests: `ulimit -n 65536; npx wrangler dev --port <free port 89xx>` (stab tests need `--var TEST_TIME_SCALE:0.0167 --var TEST_STALE_MS:3000`), then `BRIDGE_URL=http://localhost:<port> node tests/online*.test.mjs`. Use your own scratch folder; do not share another agent's.
- If robot calls change, bump DR.BV in js/drills.js (now 21). Judge slam bidding by double dummy.
- Owner UI preferences: minimal, red hearts/diamonds, no redundant labels, no pulsing, thin outlines. Read HANDOFF.md (repo root) for the full list.
- Write a short HANDOFF-r38-<name>.md in your worktree root with what you did and open findings.
- bridge/node_modules is symlinked into your worktree (so build.mjs minifies). CACHE is v204; do not bump it.
- The machine is shared by 8 agents: keep heavy runs to 2-3 parallel processes, and prefer longer single runs to many parallel ones.
