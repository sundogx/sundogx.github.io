// A robot put in during a board (the host removes a player, or a player leaves and the host adds a robot) is marked with
// the board (since), so the other robots do not read the seat's earlier cards as a robot's (js/bots.js robotSeat, tested
// in tests/eqowntest.js). Run: node tests/seatsincetest.mjs
import assert from 'node:assert/strict';
import * as G from '../src/game.js';
import { ACTIONS } from '../src/table-rules.js';
const user = (id, name) => ({ id, uid: id, name });
const host = user('h', 'Host'), guest = user('g', 'Guest');
const as = (t, u, k, ...a) => { G.setMe(u); return ACTIONS[k](t, u, ...a); };
function table() {
  G.setMe(host);
  const t = G.newTable({ name: 'x', priv: false });
  t.host = host.uid;
  as(t, host, 'sit', 'S'); as(t, guest, 'sit', 'E');
  as(t, host, 'robot', 'N'); as(t, host, 'robot', 'W');
  assert.equal(t.phase, 'auction'); assert.equal(t.board, 1);
  return t;
}
let t = table();
assert.deepEqual(t.seats.N, { kind: 'robot' }, 'a robot seated before the first board: no mark');
as(t, host, 'kick', 'E');
assert.deepEqual(t.seats.E, { kind: 'robot', since: 1 }, 'the host removed a player mid-board: the robot is marked');
t = table();
as(t, guest, 'standUp');
assert.equal(t.seats.E, null);
as(t, host, 'robot', 'E');
assert.deepEqual(t.seats.E, { kind: 'robot', since: 1 }, 'a player left mid-board and the host added a robot: marked');
t = table();
t.phase = 'done'; as(t, guest, 'standUp'); as(t, host, 'robot', 'E');
assert.deepEqual(t.seats.E, { kind: 'robot' }, 'between boards: no mark');
console.log('seatsincetest: all passed');
