// Decision and node-count dump of the robots' endgame (botEndgame in js/bots.js, through botPlay) for before/after
// checks of speed changes that must not change any decision (round 22): positions at every card of tricks 6-13 of
// robot-bid, heuristic-played boards (as tests/perfend.mjs), each solved at the server's limits, the page's limits
// (t.local), with a pool smaller than the layouts tried (END_POOL 10, END_LAYOUTS 30) and without the pool (BOT_OFF
// eauc: layouts dealt one at a time). Prints a hash of every card and of botEndStats after each call.
// usage: node tests/endbench.mjs [bots.js=js/bots.js] [boards=60] [dump-file]   (TIME=1: ms per mode)
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
const require = createRequire(import.meta.url);
const [, , file = 'js/bots.js', N = '60', out] = process.argv;
const here = dirname(fileURLToPath(import.meta.url));
const G = await import(pathToFileURL(resolve(here, '../src/game.js')).href);
G.setMe({ id: 'h', name: 'H' });
const pos = [];
const t0 = G.newTable({ name: 'endbench', priv: false, local: false });
for (const s of G.SEATS) t0.seats[s] = { kind: 'robot' };
t0.seed = 'endbench';
for (let b = 0; b < +N; b++) {
  G.startBoard(t0);
  while (t0.phase === 'auction') { const s = G.turnSeat(t0); const r = G.botCall(t0.hands[s], s, t0.dealer, t0.auction, t0.vul); G.A.call(t0, s, r.call, r.alert); }
  if (t0.phase !== 'play') continue;
  for (let i = 0; i < 52 && t0.phase === 'play'; i++) {
    const s = G.turnSeat(t0);
    if (i >= 20) pos.push(JSON.parse(JSON.stringify({ hands: t0.hands, contract: t0.contract, auction: t0.auction, vul: t0.vul, dealer: t0.dealer, play: t0.play, seat: s })));
    G.A.card(t0, s, G.botPlayH(t0, s));
  }
}
Object.assign(globalThis, require(resolve(here, '../js/engine.js')));
const B = require(resolve(file));
globalThis.shown = B.shown;
const modes = [['server', {}, false], ['page', {}, true], ['pool10', { END_POOL: 10, END_LAYOUTS: 30 }, false], ['noeauc', { BOT_OFF: ['trlead', 'holdup', 'rolldef', 'eauc'] }, false]];
const lines = [], ms = {};
for (const [name, knobs, local] of modes) {
  Object.assign(globalThis, knobs);
  const a = performance.now();
  for (let i = 0; i < pos.length; i++) {
    const p = pos[i], t = { ...p, phase: 'play', local, play: { tricks: p.play.tricks.map(tr => ({ leader: tr.leader, cards: tr.cards.slice() })) } };
    const c = B.botPlay(t, p.seat);
    lines.push(`${name} ${i} ${c} ${JSON.stringify(B.botEndStats())}`);
  }
  ms[name] = +(performance.now() - a).toFixed(0);
  for (const k in knobs) delete globalThis[k];
}
const txt = lines.join('\n') + '\n';
if (out) writeFileSync(out, txt);
console.log(`endbench ${file} boards ${N} positions ${pos.length} hash ${createHash('sha256').update(txt).digest('hex').slice(0, 12)} stats ${JSON.stringify(B.botEndStats())}` + (process.env.TIME ? ' ms ' + JSON.stringify(ms) : ''));
