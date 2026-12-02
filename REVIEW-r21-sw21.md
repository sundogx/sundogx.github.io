# Review r21-sw21 — MERGE WITH FIXES (fixed 601b051)
Found and fixed: old worker prune() deleted the installing cache (pre-existing; tests/swprune.pw.js); re-read pins get grace (pinsAtInstall); HTML saved as-is unless it equals the previous stale copy; style.css merged with contain:strict. Stale HASH line now breaks installs: build --check before every push.
