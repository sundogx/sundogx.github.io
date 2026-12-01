# Review r19-bidding19 — MERGE WITH FIXES
p2c reading/text correct (human call read bal 22-27; gf after 2C). Cue-raise text ok. bidslam19 scoring correct, clustered per deal; fixture = bed5741.
Reviewer confirmation DD: rv19z (MINHCP=24) 80k +1026±288; rv19y 60k +475±239; total +1501±374/140k (4.0 SE).
bidfuzz 3000: 2 throws at 7C X P P 7D X ... XX (tablesFor bidding.js:1742, pl null) — pre-existing on bed5741.
Fixes: DR.BV 4->5; CACHE bump; bidding.js:906 text "22-27"; card.js:20 2C line add cheapest NT after positive = bal 22-27.
Pre-existing: three-level cue raise text 13+ but read 8+.
