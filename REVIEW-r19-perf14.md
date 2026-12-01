# Review r19-perf14 — MERGE
No blocking issues. build --check clean, npm test ok, counting/defence/declarer/ownexpl pw pass.
Explanations: worker descs identical to callDescriptions; key = calls+vul; ltDescsIn never overwrites. Deferred focus guarded by gen/on. setHTML skip safe.
Nits: (1) pw "calls explained by worker" check can pass with descs null — assert ltDescsIn got an array; (2) drop r.contains(a) in deferred focus (counting.js:192, defence.js:512, declarer.js:544); (3) five copies of the explanation body — shared auctionDescs helper in bidding.js.
