// Bridge online: Cloudflare Worker + Durable Objects (the entry module named in wrangler.jsonc).
// Each table is one Durable Object (TableRoom, table-room.js). It holds the full deal, checks every move with the
// same rules code as the website (game.js), plays the robots, and sends each person only the cards they are allowed
// to see. A Lobby object (lobby.js) keeps the list of public tables, and one Lobby instance a day keeps the daily
// deals' results (daily.js). The HTTP routes are in router.js; shared helpers in util.js.
// The Durable Object classes must be exported from this module.
import * as G from './game.js';
import { warmRobots } from './warm.js';
export { default } from './router.js';
export { TableRoom } from './table-room.js';
export { Lobby } from './lobby.js';

// (round 19) compile the robots' search code while the isolate starts (global scope), not in the first robot's request
try { warmRobots(G); } catch (e) { console.error(e); }
