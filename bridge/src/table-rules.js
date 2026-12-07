// The rules of an online table on top of the shared game rules (game.js): who may take a seat, the actions a
// person may send (ACTIONS), presence (away players, robot stand-ins, the host's job passing on), the board's time
// limit and the team match's held-back result lines. Plain functions of the table state t, used by TableRoom.
import * as G from './game.js';

const { SEATS, A } = G;
export const IDLE_DELETE_MS = 3 * 24 * 3600e3; // tables nobody has touched for 3 days are deleted
const HOST_AWAY_MS = 120e3;              // a host away this long hands the host's job to a seated player who is here
const AWAY_SUB_MS = 60e3;                // a player away this long, when the table is waiting for them, gets a robot stand-in
const FREE_AWAY_MS = 600e3;              // public table: a player away this long gives up the seat when the board ends (freeAway)
const IDLE_UNSTARTED_MS = 24 * 3600e3;   // a public table where no board was ever dealt is deleted after a day
const STALE_SOCKET_MS = 150e3;           // a connection with no ping (every 25 s) for this long is probably dead: no think requests

// Server-side checks on top of the shared rules. The acting person's seat always comes from
// their identity, never from the message, so nobody can bid or play for someone else.
export const live = t => t.phase === 'auction' || t.phase === 'play';
// Once a board is under way nobody may take a different seat, or they could look at more than one hand.
// Returns why someone may not take a seat right now, or null if they may.
const seatBlock = (t, uid, seat) => {
  if (!live(t)) return null;
  const mine = SEATS.find(s => t.seats[s] && t.seats[s].kind === 'human' && t.seats[s].id === uid);
  if (mine && mine !== seat) return 'A board is in progress. You can only sit in your own seat until it ends.';
  const prev = t.left && Object.hasOwn(t.left, uid) ? t.left[uid] : null;
  if (prev) return prev === seat ? null : 'A board is in progress. You can only sit in your own seat until it ends.';
  // never seated this board: anyone who could watch all four hands waits for the next board
  // (kibSeen: onlookers saw hands this board anyway: the host turned that off mid-board, or in friends mode a
  // robot's cards went to an onlooker's browser)
  if (!mine && (t.kibSee !== false || t.kibSeen === t.board)) return 'Onlookers can see every hand, so you can sit down when this board ends.';
  return null;
};
const markLeft = (t, uid, seat) => { if (live(t) && uid) t.left = { ...(t.left || {}), [uid]: seat }; };
const MAX_REQUESTS = 20;
const TIME_UP = "Time's up for this board, so the robots are finishing it.";
// TEST_TIME_SCALE (only set for automated tests) shortens the time limits and the host's away time, e.g. 0.0167 makes a minute one second.
export let timeScale = 1;
// How long a connection may go without a ping or a message before the table counts it as gone (TEST_STALE_MS for tests).
export let staleMs = STALE_SOCKET_MS;
// Read once per TableRoom (its constructor): the test settings above, when the server was started with them.
export function setTestKnobs(env) {
  { const v = Number(env.TEST_TIME_SCALE); if (v > 0) timeScale = v; }
  { const v = Number(env.TEST_STALE_MS); if (v > 0) staleMs = v; }
}
export const idleLimit = t => !t.private && !t.board ? IDLE_UNSTARTED_MS : IDLE_DELETE_MS;
export const deadline = t => (t.boardLimit && t.boardStart && live(t) && !t.timeUp) ? t.boardStart + t.boardLimit * 60e3 * timeScale : null;
export const ACTIONS = {
  sit: (t, u, seat) => {
    if (!SEATS.includes(seat)) return false;
    const why = seatBlock(t, u.uid, seat); if (why) return G.fail(why);
    const o = t.seats[seat];
    // Locked table: ask the host instead of sitting straight down.
    if (t.locked && t.host !== u.uid && !(o && o.kind === 'human')) {
      if (G.mySeat(t)) return false;
      if (Object.keys(t.requests || {}).length >= MAX_REQUESTS) return false;
      t.requests = { ...(t.requests || {}), [u.uid]: { name: u.name, seat, at: Date.now() } };
      return 'requested';
    }
    return A.sit(t, seat);
  },
  grant: (t, u, uid) => {
    const r = typeof uid === 'string' && t.requests && Object.hasOwn(t.requests, uid) ? t.requests[uid] : null;
    if (t.host !== u.uid || !r) return false;
    if (seatBlock(t, uid, r.seat)) return G.fail('A board is in progress. That player can sit down when it ends.');
    const o = t.seats[r.seat];
    if (o && o.kind === 'human') return false;
    for (const s of SEATS) { const x = t.seats[s]; if (x && x.kind === 'human' && x.id === uid) t.seats[s] = null; }
    t.seats[r.seat] = { kind: 'human', id: uid, name: r.name };
    delete t.requests[uid];
    G.sysMsg(t, `The host seated ${r.name} ${G.SEAT_NAME[r.seat]}`);
    if (SEATS.every(s => t.seats[s]) && t.board === 0) G.startBoard(t);
  },
  decline: (t, u, uid) => {
    if (t.host !== u.uid || typeof uid !== 'string' || !t.requests || !Object.hasOwn(t.requests, uid)) return false;
    delete t.requests[uid];
  },
  robot: (t, u, seat) => SEATS.includes(seat) && (G.mySeat(t) || t.host === u.uid) ? A.robot(t, seat) : false,
  standUp: (t, u) => { const s = G.mySeat(t), r = A.standUp(t); if (r !== false) markLeft(t, u.uid, s); return r; },
  kick: (t, u, seat) => {
    if (!SEATS.includes(seat)) return false;
    const o = t.seats[seat], r = A.kick(t, seat);
    if (r !== false && o && o.kind === 'human') {
      markLeft(t, o.id, seat);
      // mid-board a robot takes over the seat: nobody new could sit there before the board ends (onlookers may have seen every hand)
      if (live(t)) { t.seats[seat] = { kind: 'robot' }; G.sysMsg(t, `A robot takes ${G.SEAT_NAME[seat]}`); }
    }
    return r;
  },
  settings: (t, u, patch) => {
    if (!patch || typeof patch !== 'object') return false;
    const p = {};
    for (const k of ['locked', 'allowUndo', 'kibSee', 'undoAsk', 'friends']) if (k in patch) p[k] = !!patch[k];
    if (t.match && p.kibSee) delete p.kibSee; // onlookers could pass on hands the other room is about to play
    if ('boardLimit' in patch) { const v = +patch.boardLimit; if ([0, 5, 7, 10, 15].includes(v)) p.boardLimit = v; }
    // friends mode hands the robots' cards to a player's browser: never at a public table, where that could be a stranger's
    if (!t.private && 'friends' in p) { delete p.friends; if (!Object.keys(p).length) return G.fail('Friends mode is only for private tables'); }
    if (!Object.keys(p).length) return false;
    if (live(t) && t.kibSee !== false && p.kibSee === false) t.kibSeen = t.board;
    const r = A.settings(t, p);
    if (r !== false && 'undoAsk' in p) G.sysMsg(t, p.undoAsk ? 'Undo now needs the opponents\' agreement' : 'Undo no longer needs the opponents\' agreement');
    return r;
  },
  // A redeal is only for a board nobody has bid on, and never in a team match (its deals are fixed).
  redeal: (t, u) => t.host !== u.uid ? G.fail('Only the host can redeal') : (t.seed || t.auction.length) ? false : A.redeal(t),
  call: (t, u, call, alert) => {
    if (t.timeUp) return G.fail(TIME_UP);
    const s = G.mySeat(t); if (!s || typeof call !== 'string') return false;
    return A.call(t, s, call, alert ? String(alert).slice(0, 60) : null);
  },
  card: (t, u, seat, card) => {
    if (t.timeUp) return G.fail(TIME_UP);
    const s = G.mySeat(t);
    if (!s || !SEATS.includes(seat) || typeof card !== 'string' || G.controllerOf(t, seat) !== s) return false;
    return A.card(t, seat, card);
  },
  claim: (t, u, n, left) => { // left (optional): the tricks left when the claimer chose n
    if (t.timeUp) return G.fail(TIME_UP); const s = G.mySeat(t); return s && Number.isInteger(n) ? A.claim(t, s, n, Number.isInteger(left) ? left : null) : false; },
  respond: (t, u, accept) => { const s = G.mySeat(t); return s ? A.respond(t, s, !!accept) : false; },
  cancelClaim: t => { const s = G.mySeat(t); return s ? A.cancelClaim(t, s) : false; },
  chat: (t, u, text) => {
    const v = String(text ?? '').trim().slice(0, 200);
    if (!v) return false;
    const r = A.chat(t, v);
    // Spectators can't pass information to the players during a board: their messages go to other spectators.
    if (r !== false && !G.mySeat(t) && (t.phase === 'auction' || t.phase === 'play')) t.chat[t.chat.length - 1].kib = true;
    return r;
  },
  // opt.replay (host only): deal that finished board again, with its dealer and vulnerability (not in a team match)
  next: (t, u, opt) => {
    if (!(G.mySeat(t) || t.host === u.uid)) return false;
    if (opt && typeof opt === 'object' && 'replay' in opt) {
      if (t.host !== u.uid) return G.fail('Only the host can deal a board again');
      if (t.seed) return G.fail('A team match plays its own fixed deals');
      const rec = t.history.find(h => h.board === opt.replay);
      if (!SEATS.every(s => t.seats[s])) return G.fail('Fill the empty seat first (a player or a robot)');
      return rec ? A.next(t, rec) : G.fail('That board is no longer in the record');
    }
    // a seat that is freed now (freeAway) has to be filled first: keep that change and deal nothing
    if (!opt && t.phase === 'done' && freeAway(t)) return;
    // a board with an empty seat could never finish: a newcomer can't sit down mid-board when onlookers see every hand
    if (t.phase === 'done' && !SEATS.every(s => t.seats[s])) return G.fail('Fill the empty seat first (a player or a robot)');
    return A.next(t);
  },
  // Between boards the host can swap two seats (people or robots, or a seat and an empty one), or move
  // everyone one seat clockwise (swap('rotate')), e.g. to play a deal again from the other side.
  swap: (t, u, a, b) => {
    if (t.host !== u.uid) return G.fail('Only the host can move players');
    if (live(t)) return G.fail('Players can change seats when this board ends');
    let to; // new seat -> old seat
    if (a === 'rotate') to = Object.fromEntries(SEATS.map((s, i) => [SEATS[(i + 1) % 4], s]));
    else if (SEATS.includes(a) && SEATS.includes(b) && a !== b && (t.seats[a] || t.seats[b])) to = Object.fromEntries(SEATS.map(s => [s, s === a ? b : s === b ? a : s]));
    else return false;
    const seats = t.seats, away = t.away || {}, subs = t.subs || {};
    t.seats = {}; t.away = {}; t.subs = {};
    for (const s of SEATS) {
      const f = to[s]; t.seats[s] = seats[f];
      if (away[f]) t.away[s] = away[f];
      if (subs[f]) t.subs[s] = subs[f];
    }
    G.sysMsg(t, a === 'rotate' ? 'The host moved everyone one seat clockwise' : `The host swapped ${G.SEAT_NAME[a]} and ${G.SEAT_NAME[b]}`);
    if (SEATS.every(s => t.seats[s]) && t.board === 0) G.startBoard(t);
  },
  // The host hands the job to another seated player.
  makeHost: (t, u, seat) => {
    const o = SEATS.includes(seat) ? t.seats[seat] : null;
    if (t.host !== u.uid || !o || o.kind !== 'human' || o.id === u.uid) return false;
    t.host = o.id; G.sysMsg(t, `${o.name} is now the host`);
  },
  undo: t => {
    if (t.timeUp) return G.fail(TIME_UP);
    const s = G.mySeat(t); if (!s) return false;
    if (t.undoReq) return false;
    // Taking back the opening lead (after seeing dummy), or a call or card the robots have answered since,
    // always needs the human opponents' agreement; other undos only when the host asks for it.
    const reveals = G.undoReveals(t, s);
    if (!t.undoAsk && !reveals) return A.undo(t, s);
    // check the undo is possible, then ask the human opponents
    const probe = structuredClone(t);
    if (A.undo(probe, s) === false) return false;
    const opp = SEATS.filter(x => !sameSideSeat(x, s) && t.seats[x] && t.seats[x].kind === 'human');
    const humans = opp.filter(x => !(t.subs && t.subs[x]));
    if (reveals && humans.length < opp.length) return G.fail('An opponent is away, and this undo needs their agreement.');
    if (!humans.length) return A.undo(t, s);
    t.undoReq = { by: s, need: humans, mark: progressMark(t) };
    G.sysMsg(t, `${G.SEAT_NAME[s]} asks to undo`);
  },
  undoReply: (t, u, accept) => {
    const s = G.mySeat(t), r = t.undoReq;
    if (!s || !r || !r.need.includes(s)) return false;
    if (!accept) { t.undoReq = null; G.sysMsg(t, `${G.SEAT_NAME[s]} declined the undo`); return; }
    r.need = r.need.filter(x => x !== s);
    if (r.need.length) return;
    t.undoReq = null;
    if (A.undo(t, r.by) === false) { G.takeError(); G.sysMsg(t, 'The undo is no longer possible, so play continues'); }
  },
  undoCancel: t => { const s = G.mySeat(t); if (!t.undoReq || t.undoReq.by !== s) return false; t.undoReq = null; G.sysMsg(t, `${G.SEAT_NAME[s]} withdrew the undo request`); },
  // Let a robot play for a player who lost their connection, until they come back.
  sub: (t, u, seat) => {
    const mine = G.mySeat(t), o = t.seats[seat];
    if (!mine || !SEATS.includes(seat) || seat === mine || !o || o.kind !== 'human' || !(t.away && t.away[seat])) return false;
    // an opponent has to wait a little in case the page was only refreshed
    if (!sameSideSeat(seat, mine) && t.host !== u.uid && Date.now() - t.away[seat] < 30e3) return G.fail('Give them half a minute to come back first.');
    if (t.subs && t.subs[seat]) return false;
    t.subs = { ...(t.subs || {}), [seat]: true };
    G.sysMsg(t, `A robot is playing for ${G.SEAT_NAME[seat]} until ${o.name} comes back`);
  },
};

const sameSideSeat = (a, b) => ((SEATS.indexOf(a) - SEATS.indexOf(b)) & 1) === 0;
export const progressMark = t => t.board + ':' + t.auction.length + ':' + t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0);

// Team match: the result line of a board ("Board 1: 3NT +1 ...") is held back from onlookers until both rooms
// have played it; then a copy that only onlookers get is added. Returns how many lines were added.
export function announceBoth(t, other) {
  if (!t.match) return 0;
  const both = new Set(other.map(h => h.board));
  let n = 0;
  for (const h of t.history) {
    if (h.board <= (t.announced || 0) || !both.has(h.board)) continue;
    t.announced = h.board;
    const line = t.chat.find(m => m.res === h.board && !m.kib);
    if (line) { t.chat.push({ sys: true, text: line.text, ts: Date.now(), kib: true }); n++; }
  }
  if (t.chat.length > 120) t.chat.splice(0, t.chat.length - 120);
  return n;
}

// Seat a human who's back, mark one who left, and keep stand-in robots tidy.
export function tidyPresence(t) {
  // an undo request lapses as soon as anyone bids or plays
  if (t.undoReq && t.undoReq.mark !== progressMark(t)) t.undoReq = null;
  t.away = t.away || {}; t.subs = t.subs || {};
  if (!live(t) && t.left) t.left = {};
  for (const s of SEATS) {
    const o = t.seats[s];
    if (!o || o.kind !== 'human') { delete t.away[s]; delete t.subs[s]; }
  }
  const human = s => { const o = t.seats[s]; return !!(o && o.kind === 'human'); };
  // An undo request lapses if the person who asked, or one who has to agree, is no longer seated.
  if (t.undoReq && (!human(t.undoReq.by) || t.undoReq.need.some(s => !human(s)))) {
    t.undoReq = null; G.sysMsg(t, 'The undo request lapsed because a seat changed');
  }
  // ... or when a robot stands in for someone who has to agree (a robot doesn't agree to undos)
  if (t.undoReq && t.undoReq.need.some(s => t.subs[s])) { t.undoReq = null; G.sysMsg(t, 'The undo request lapsed because a robot is playing for an opponent'); }
  // A claim lapses if the claimer's seat is empty; a robot (table robot or stand-in) answers for its seat, with the
  // exact double-dummy check (G.claimVerdict; one the first search can't settle is worked out in later alarms,
  // src/table-room.js claimThink). Robots claim themselves in A.robotStep (js/table.js robotClaim).
  if (t.claim && !t.seats[G.controllerOf(t, t.claim.by)]) { t.claim = null; G.sysMsg(t, 'The claim lapsed because the claimer left. Play continues.'); }
  const c = t.claim;
  if (c) for (const s of c.need) {
    // as in resolveRobotClaim (js/table.js): the claimer's partner answers for themself, even as dummy
    // (a robot declarer must not accept its own claim for a human dummy)
    const ctrl = sameSideSeat(s, c.by) ? s : G.controllerOf(t, s), o = t.seats[ctrl];
    if ((t.subs[ctrl] || (o && o.kind === 'robot')) && !c.acc[s] && t.claim) {
      const ok = G.claimVerdict(t);
      if (ok === null) break; // still being worked out (src/table-room.js claimThink)
      G.setMe({ id: '' });
      A.respond(t, s, ok);
      if (!ok) t.chat[t.chat.length - 1].text = `The robot ${t.subs[ctrl] ? 'playing for' : 'at'} ${G.SEAT_NAME[s]} rejected the claim. Play continues.`;
    }
  }
  // last: a robot's answer above may have ended the board
  freeAway(t);
}

// The host's job passes to a seated player who is here when the host has been away for HOST_AWAY_MS,
// or isn't at the table at all (not seated and no open connection, e.g. the Closed room of a match they opened).
// here: the people with an open connection. Checked on every change, so it happens with the next action.
export function passHost(t, here) {
  const seated = SEATS.filter(s => t.seats[s] && t.seats[s].kind === 'human');
  const hs = seated.find(s => t.seats[s].id === t.host);
  const gone = hs ? !!(t.away && t.away[hs] && Date.now() - t.away[hs] >= HOST_AWAY_MS * timeScale) : !here.has(t.host);
  if (!gone) return;
  const to = seated.find(s => t.seats[s].id !== t.host && here.has(t.seats[s].id) && !(t.away && t.away[s]));
  if (!to) return;
  t.host = t.seats[to].id;
  G.sysMsg(t, `${t.seats[to].name} is now the host, as the host ${hs ? 'is away' : 'isn\'t at the table'}`);
}

// When the host's job should pass (see passHost): the host is seated and away, and another seated player is here.
export function hostDue(t, here) {
  const hs = SEATS.find(s => t.seats[s] && t.seats[s].kind === 'human' && t.seats[s].id === t.host);
  if (!hs || !(t.away && t.away[hs])) return null;
  if (!SEATS.some(s => s !== hs && t.seats[s] && t.seats[s].kind === 'human' && here.has(t.seats[s].id) && !t.away[s])) return null;
  return t.away[hs] + HOST_AWAY_MS * timeScale;
}

// The away player the table is waiting for (their turn, or a claim or undo request that needs their answer) and
// when a robot should stand in for them (AWAY_SUB_MS after they left), or null. A stranger who closed the page
// mid-board would otherwise hold up the other three until someone thought of the 'sub' action.
export function awayBlocking(t) {
  if (!live(t) || t.timeUp || !t.away) return null;
  let need;
  if (t.claim) need = t.claim.need.filter(s => !t.claim.acc[s]).map(s => sameSideSeat(s, t.claim.by) ? s : G.controllerOf(t, s));
  else if (t.undoReq) need = t.undoReq.need;
  else { const ts = G.turnSeat(t); need = ts ? [G.controllerOf(t, ts)] : []; }
  let best = null;
  for (const s of need) {
    const o = t.seats[s];
    if (!o || o.kind !== 'human' || !t.away[s] || (t.subs && t.subs[s])) continue;
    const at = t.away[s] + AWAY_SUB_MS * timeScale;
    if (!best || at < best.at) best = { seat: s, id: o.id, at };
  }
  return best;
}

// Public table: a person away for FREE_AWAY_MS gives up the seat between boards (a stand-in may play it to the end
// of the board), so someone else can sit there; otherwise a stranger who never comes back holds it for good.
// A private table keeps the seat for its person. When a seat is freed (now or later): freeDue / freeAway.
const freeSeats = t => t.private || live(t) || !t.away ? [] : SEATS.filter(s => {
  const o = t.seats[s]; return o && o.kind === 'human' && t.away[s];
});
export function freeDue(t) {
  let at = null;
  for (const s of freeSeats(t)) { const x = t.away[s] + FREE_AWAY_MS * timeScale; if (at == null || x < at) at = x; }
  return at;
}
// Frees every seat that is due; returns how many.
export function freeAway(t) {
  const now = Date.now();
  let n = 0;
  for (const s of freeSeats(t)) {
    if (now - t.away[s] < FREE_AWAY_MS * timeScale) continue;
    const o = t.seats[s];
    t.seats[s] = null; delete t.away[s]; if (t.subs) delete t.subs[s];
    if (t.requests) delete t.requests[o.id];
    G.sysMsg(t, `${G.SEAT_NAME[s]}'s seat is free: ${o.name} left`);
    n++;
  }
  return n;
}
