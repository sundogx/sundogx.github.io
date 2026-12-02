# Review r20-load20 — MERGE WITH FIXES
Merged tree passes npm test, build --check, swhash/swupdate/practicesave/stab/lazyload/drills/declarer/defence/counting pw. Required: CACHE bump every deploy (same-CACHE reinstall only fills missing files). Recommended: metaP = null at top of activate (sw.js ~86); optional: verify downloaded bytes against HASH. Version-skew note: old page continuing new-format save can drop earlier boards (rare). Stale comments build.mjs:39-41, sw.js:4.
Coordinator: metaP=null in activate broke swhash (old tab pin pruned); not applied.
