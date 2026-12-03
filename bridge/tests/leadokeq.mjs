// bpLeadOk (js/bots.js, round 31 perf33: the opening-lead check of the rollouts' and the endgame's layout pools, kept
// per rank mask) against what it replaces, leadCards(h, strain).includes(card) (js/leads.js): every strain, suit, rank
// mask and card, the hand's cards in a random order with another suit's card mixed in. Prints the count of differences (0).
// usage: node tests/leadokeq.mjs [game.mjs=src/game.js]
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const out = join(mkdtempSync(join(tmpdir(), 'leadok-')), 'g.mjs');
writeFileSync(out, readFileSync(resolve(process.argv[2] || 'src/game.js'), 'utf8') + '\nexport const __t = { bpLeadOk, leadCards, RANKS };\n');
const { __t: { bpLeadOk, leadCards, RANKS } } = await import(pathToFileURL(out).href);
let n = 0, bad = 0;
for (const strain of ['N', 'S', 'H', 'D', 'C']) for (const su of 'SHDC') for (let m = 0; m < 8192; m++) {
  const h = []; for (let r = 0; r < 13; r++) if (m & (1 << r)) h.push(su + RANKS[r]);
  const hh = h.slice().sort(() => Math.random() - 0.5); if (m & 1) hh.push((su === 'S' ? 'H' : 'S') + 'A');
  for (let r = 0; r < 13; r++) { const card = su + RANKS[r]; n++; if (bpLeadOk(m, strain, card) !== leadCards(hh, strain).includes(card)) bad++; }
}
console.log(JSON.stringify({ checks: n, diffs: bad }));
process.exit(bad ? 1 : 0);
