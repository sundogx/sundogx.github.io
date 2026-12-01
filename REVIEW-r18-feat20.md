# Review r18-feat20 (Scoring practice + Score pad) — 2026-11-30, independent reviewer
Verdict: MERGE WITH FIXES. All scoring rules correct (trick values, X/XX, bonuses, insult, overtricks, undertricks,
IMP scale, matchpoints, LTC); npm test ok; sim errors 0 long 0; js/min clean; 390/1280 light/dark ok; home rows same as main.

Fixes:
1. scoring.js:209 sqParse: "1,100" read as 1.1. Treat comma before exactly 3 digits as thousands separator; reject fractions other than .5.
2. scoring.js:404/:383: at NT offer only 150 "Four aces" honours; clear PADD.hon if strain changes to NT with a 100 option.
3. style.css:733-734 dark-mode verdict colours fail AA: in dark block (~:775) add `.sq-ans li.ct-no b{color:#ff7a70} .sq-ans li.ct-ok b{color:#6fd08c}` (or on .ct-ans to fix counting too).
4. scoring.js:216/:289 sqStats: validate localStorage (s.k plain object; entries need numeric n, good; coerce streak/best).
5. scoring.js:388 padState: filter bad log entries (object with numeric board and valid contract or null) or try/catch + reset.
6. scoring.js:429-434: after Undo / New score sheet, restore focus ([data-padundo] else [data-padlevel]).
7. scoring.js:130: IMP push text: "no IMPs change hands (a push)".
8. Merge: CORE.push('js/min/scoring.js') in sw.js + bump CACHE; ['scoringtest.js'] in tests/all.js; expect index.html:23 home-row conflict.
