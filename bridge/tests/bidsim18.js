// Round 18's bidsim copy, now folded into tests/bidsim.js (round 19): the same deals (seededRand('bidsim18-' + seed))
// and card play (the old BOT_OFF list, 'fin'/'second' off; round 18 also had 'holdup' on, a rule js/bots.js dropped in round 39).
// The printed SE is bidsim.js's (clustered by deal). For new measurements use tests/bidsim.js (shipped card play).
// Usage: node tests/bidsim18.js [boards=2000] feature[,feature|k:name=value] [seed=99] [workers=cores-2]
process.env.BIDSIM_PREFIX = process.env.BIDSIM_PREFIX || 'bidsim18-';
process.env.BOTOFF = process.env.BOTOFF || 'old';
process.env.OLDREAD = process.env.OLDREAD || '1'; // round 18 read every call with the caller's knobs (round 29 BID_SIDES off)
require('./bidsim.js');
