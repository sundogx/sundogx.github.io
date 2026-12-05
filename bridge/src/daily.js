// Daily deals: the route /api/daily (post a result, read a day's leaderboard), the server's replay check of a posted
// board (dailyCheck), and the helpers for the results kept in memory and in storage chunks by the Lobby's
// 'daily:<date>' instances (lobby.js).
import * as G from './game.js';
import { json, readJson, cleanName, idFromSecret, ipGroup } from './util.js';

// t tricks, a time, p the person (people: the rows of each board by uid, and the overall totals).
export function dailyEntry(d, b, u, n, s, c, t, a) {
  let p = d.people.get(u);
  if (!p) d.people.set(u, p = { uid: u, e: [null, null, null, null, null], stamp: 0, listed: false });
  return (p.e[b] = { u, n, s, c, t, a, p, co: undefined });
}
// The leaderboard order: higher score first, then uid.
export const dailyOrder = (x, y) => y.s - x.s || (x.u < y.u ? -1 : x.u > y.u ? 1 : 0);
// Where row e goes (or is) in sorted rows rs: binary search.
export function dailyIndex(rs, e) {
  let lo = 0, hi = rs.length;
  while (lo < hi) { const mid = (lo + hi) >> 1, x = rs[mid]; if (x.s > e.s || (x.s === e.s && x.u < e.u)) lo = mid + 1; else hi = mid; }
  return lo;
}
export const dailyChunkKey = (b, j) => 'k:' + b + ':' + String(j).padStart(3, '0');
// A chunk as stored: columns, the board's count n, and o, the old 'n:' count folded in (see dailyRows).
export const dailyChunk = (es, n, o) => ({ n, o, u: es.map(e => e.u), m: es.map(e => e.n), s: es.map(e => e.s), c: es.map(e => e.c), t: es.map(e => e.t), a: es.map(e => e.a) });

// ---------------- feature: daily deals ----------------
// Everyone plays the same 4 boards each UTC day (dealt in the browser from the seed 'daily:<date>'). After each
// board the page posts its result here. Each day's results live in their own instance of the Lobby class
// (named 'daily:<date>', no new binding), which deletes itself 31 days later with an alarm.
export const DAILY_BOARDS = 4;
export const DAILY_KEEP_MS = 31 * 24 * 3600e3;
export const DAILY_IP_PER_HOUR = 40;            // results one address may post in an hour
export const DAILY_MAX_PER_BOARD = 5000;
export const DAILY_CHUNK = 500;              // results a stored chunk holds (Lobby.dailyRows; at most 10 a board, each well under 128 KB)
const DAILY_MAX_BODY = 4000;             // bytes in a posted result (a full auction is well under this)
const utcDate = ms => new Date(ms).toISOString().slice(0, 10);
const dailyStub = (env, date) => env.LOBBY.get(env.LOBBY.idFromName('daily:' + date));

export async function dailyRoute(req, env, path) {
  const now = Date.now();
  if (req.method === 'GET') {
    const m = path.match(/^\/api\/daily\/(\d{4}-\d{2}-\d{2})$/);
    if (!m || isNaN(Date.parse(m[1])) || now - Date.parse(m[1]) > DAILY_KEEP_MS || Date.parse(m[1]) > now) return json({ error: 'bad date' }, 400);
    const u = new URL(req.url).searchParams.get('u') || '';
    const open = m[1] === utcDate(now) || m[1] === utcDate(now - 24 * 3600e3); // a day results can still be posted to
    return json(await dailyStub(env, m[1]).dailyGet(/^u[0-9a-f]{16}$/.test(u) ? u : '', open));
  }
  if (req.method !== 'POST' || path !== '/api/daily') return json({ error: 'not found' }, 404);
  if (Number(req.headers.get('content-length')) > DAILY_MAX_BODY) return json({ error: 'too large' }, 413);
  const b = await readJson(req, DAILY_MAX_BODY);
  if (!b || typeof b !== 'object' || Array.isArray(b)) return json({ error: 'bad request' }, 400);
  // today, or yesterday for a board started before midnight UTC
  const date = String(b.date || '');
  if (date !== utcDate(now) && date !== utcDate(now - 24 * 3600e3)) return json({ error: 'bad date' }, 400);
  const board = b.board;
  if (!Number.isInteger(board) || board < 1 || board > DAILY_BOARDS) return json({ error: 'bad board' }, 400);
  const secret = String(b.secret || '');
  if (secret.length < 16 || secret.length > 200) return json({ error: 'bad request' }, 400);
  const name = cleanName(b.name) || 'Player';
  // The page sends the whole board: the calls from the dealer, the cards in the order played, and for a board that
  // ended in a claim, how many of the remaining tricks the claim gave declarer's side. The board is dealt here from
  // the same seed and replayed with the shared rules; the contract, tricks and score all come from that replay,
  // never from the page. (Pages from before this sent only a contract and a trick count.)
  if (b.auction == null) return json({ error: 'This page is out of date: reload it to post daily results' }, 400);
  const v = dailyCheck(date, board, b);
  if (v.error) return json({ error: v.error }, 400);
  if (v.claim) { // a claim the quick check can't settle: one more search a request, in the day's Lobby (dailyClaim)
    let ok = dailyClaimQuick(v.claim.t, v.claim.ns);
    if (ok === undefined) ok = await dailyStub(env, date).dailyClaim(date, board, { auction: b.auction, play: b.play, claim: b.claim });
    if (ok === null) return json({ pending: true }, 202); // the page posts again at once (js/daily.js flush)
    if (!ok) return json({ error: 'claim refused: more than double dummy allows, or too complex to check' }, 400);
  }
  const { contract, tricks } = v;
  const score = contract ? G.scoreNS(contract, tricks, G.boardVul(board)) : 0;
  const ip = ipGroup(req.headers.get('cf-connecting-ip') || 'local');
  const r = await dailyStub(env, date).dailyPost({ uid: await idFromSecret(secret), name, board, contract, declTricks: tricks, score }, await idFromSecret('ip:' + ip));
  return json(r.error ? { error: r.error } : r, r.status || 200);
}
// Checking a claim (round 32, chal35). N-S may get no more of the remaining tricks than they take double dummy.
// dailyClaimQuick settles most claims at once (no search, the solver's bounds, or within the sure winners: claimAccept
// with no nodes). The rest are searched in steps of DAILY_CLAIM_NODES nodes (about 2 ms of CPU each, well within the
// free plan's 10 ms a request), one step a request: the server answers 202 (pending) and the page posts the board
// again at once, up to DAILY_CLAIM_STEPS times; the day's Lobby keeps the search between requests (dailyClaim:
// claimSolver going on through a transposition table of its own, as js/bots.js claimHoldsStep). A claim still
// unsettled after the last step is refused. Each search starts from a fresh table and is deterministic, so the page
// (js/daily.js serverTakes, the same steps) knows the server's answer beforehand. Before this, one search of 20,000
// nodes refused many true claims with 9 or more tricks left (tests/dailyclaim35.js).
export const DAILY_CLAIM_NODES = 20000, DAILY_CLAIM_STEPS = 15;
export function dailyClaimQuick(t, ns) { // true or false, or undefined: needs the search
  const left = 13 - G.completedTricks(t.play).length;
  if (ns <= 0) return true;
  if (ns > left) return false;
  if (G.claimAccept(t, 'N', ns, 0)) return true; // (claimAccept: the bounds, else the conservative count)
}
// One step of the search (st: {} kept by the caller): true or false once settled, else null
export function dailyClaimStep(t, ns, st) {
  if (!st.T) st.T = { E: new Int32Array((1 << 16) * 8), mask: (1 << 16) - 1, gen: 0 }; // (js/bots.js clNewTT)
  return G.claimSolver(G.claimPos(t), 0, DAILY_CLAIM_NODES, st).win(ns);
}
const DAILY_RANKS = '23456789TJQKA';
// Replays a posted daily board on the deal from its seed: { auction: ['1S', 'P', ...], play: ['HK', ...], claim }.
// Returns { contract, tricks } (both null when passed out) or { error }. Robots' calls and cards are checked like
// anyone's. A board the page turned round ("rotate so I'm declarer") replays unchanged: the calls and cards are
// the same in the same order, only the seat names moved, and N-S stays N-S.
// A claim to check comes back as claim: { t, ns } (the table at the claim, the tricks it gives N-S of those left).
export function dailyCheck(date, board, b) {
  const au = b.auction, cards = b.play == null ? [] : b.play;
  if (!Array.isArray(au) || au.length < 4 || au.length > 320 || !au.every(x => typeof x === 'string' && x.length <= 2)) return { error: 'bad auction' };
  if (!Array.isArray(cards) || cards.length > 52 || !cards.every(x => typeof x === 'string' && x.length === 2)) return { error: 'bad play' };
  const t = G.newTable({ name: 'daily', local: false }); // not local: finishing the board doesn't simulate the robots' own version
  t.seed = 'daily:' + date; t.board = board - 1; G.startBoard(t);
  for (const call of au) if (t.phase !== 'auction' || G.A.call(t, G.turnSeat(t), call) === false) return { error: 'illegal auction' };
  if (t.phase === 'auction') return { error: 'the auction is not over' };
  if (!t.contract) return cards.length || b.claim != null ? { error: 'a passed-out board has no play' } : { contract: null, tricks: null };
  for (const card of cards) if (t.phase !== 'play' || G.A.card(t, G.turnSeat(t), card) === false) return { error: 'illegal card' };
  const c = t.contract, contract = { level: c.level, strain: c.strain, declarer: c.declarer, doubled: c.doubled || 0 };
  if (t.phase === 'done') return b.claim != null ? { error: 'no claim after the last card' } : { contract, tricks: t.history[t.history.length - 1].declTricks };
  // ended in a claim: claim = the tricks declarer's side takes of the remaining ones (the trick in progress included)
  const done = G.completedTricks(t.play), left = 13 - done.length, n = b.claim;
  if (!Number.isInteger(n) || n < 0 || n > left) return { error: 'the play is not finished' };
  const side = s => G.SEATS.indexOf(s) & 1;
  const beats = (x, y) => x[0] === y[0] ? DAILY_RANKS.indexOf(x[1]) > DAILY_RANKS.indexOf(y[1]) : x[0] === c.strain;
  let won = 0;
  for (const tr of done) { let w = tr.cards[0]; for (const pc of tr.cards) if (beats(pc.card, w.card)) w = pc; if (side(w.seat) === side(c.declarer)) won++; }
  // The leaderboard ranks N-S scores, so the claim may give N-S no more of the remaining tricks than they take double
  // dummy, whoever claimed: a claim by N-S is checked as a robot opponent checks one, and an E-W "concession" can't
  // hand N-S tricks they couldn't win. Giving N-S fewer (a concession, an E-W claim that N-S accepted) only lowers
  // their own score, so it stands.
  const ns = side(c.declarer) === 0 ? n : left - n;
  return { contract, tricks: won + n, claim: { t, ns } };
}
