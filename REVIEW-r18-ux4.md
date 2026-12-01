# Review r18-ux4 — 2026-12-01, independent reviewer
Verdict: MERGE WITH FIXES (none blocking). Tests ok (stab.pw storage-off fails on main too). One table height kept;
1280x800 bar 66->29 px, felt 383->420, bidding box bottom 792; More menu works by mouse/touch/keyboard; online/onlookers
fine (also 1-row bar); home CLS 0; owner's choices kept. Discoverability: slight loss, acceptable with fix 1.
Fixes:
1. index.html:71: More needs a menu cue on wide screens ("More ▾" or ::after arrow in style.css:397 block); aria-controls points at moreBox, desktop menu is #toolsBox.
2. ux.js:16-31: close menu on focusout outside #toolsBox/#moreBtn; optional: desktop Tab order (More after Leave).
3. Optional style.css:396-405: @media (pointer: coarse) --feltH clamp(320px, calc(var(--vh) - 391px), 530px) (10 px auction scroll on touch).
4. Cosmetic style.css:873: blank gap from invisible Join button while list empty (accepted).
