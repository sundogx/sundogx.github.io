// Run locally with `node tests/table-reconnect-regression.mjs` using the existing src/game.js.
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { newTable, setMe } from '../src/game.js';
import { idFromSecret } from '../src/util.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const src = new URL('../src/', import.meta.url);
const dependencies = (await readdir(src)).filter(file => file.endsWith('.js') && file !== 'worker.js');
const options = {
  modulesRoot: root,
  modules: ['worker.js', ...dependencies].map(file => ({ type: 'ESModule', path: fileURLToPath(new URL(file, src)) })),
  compatibilityDate: '2025-10-01',
  durableObjects: { TABLE: { className: 'TableRoom', useSQLite: true }, LOBBY: { className: 'Lobby', useSQLite: true } },
};
const mf = new Miniflare(convertV4MiniflareOptions(options));
const secret = 'returning-player-secret';
const name = 'Returning player';
const openCode = 'OPENS', closedCode = 'CLOSE';
const result = 'Board 1: passed out, N-S +0';
const sockets = [];

async function connect(code, name, secret) {
  const response = await mf.dispatchFetch(`http://localhost/api/table/${code}/ws`, { headers: { Upgrade: 'websocket' } });
  assert.equal(response.status, 101);
  const ws = response.webSocket;
  sockets.push(ws);
  const states = [];
  ws.addEventListener('message', event => {
    const message = JSON.parse(event.data);
    if (message.type === 'state') states.push(message);
  });
  ws.accept();
  ws.send(JSON.stringify({ type: 'hello', secret, name }));
  return states;
}

async function waitFor(states, predicate, failure) {
  const deadline = Date.now() + 3000;
  do {
    const state = states.find(predicate);
    if (state) return state;
    await new Promise(resolve => setTimeout(resolve, 10));
  } while (Date.now() < deadline);
  assert.fail(failure);
}

try {
  const uid = await idFromSecret(secret);
  setMe({ id: uid, name });
  const open = newTable({ priv: true });
  const closed = newTable({ priv: true });
  for (const [room, table, code, otherCode] of [
    ['Open', open, openCode, closedCode],
    ['Closed', closed, closedCode, openCode],
  ]) {
    table.id = code;
    table.match = { id: openCode, room, otherCode };
    table.board = 1;
    table.phase = 'done';
    table.history = [{ board: 1, scoreNS: 0 }];
    table.chat = [{ sys: true, text: result, res: 1, ts: Date.now(), n: 1 }];
    table.chatN = 1;
  }
  open.seats.S = { kind: 'human', id: uid, name };
  open.away = { S: Date.now() - 1000 };

  // Both rooms finished the board, but Open missed Closed's notification. Persist Open with South away.
  const tables = await mf.getDurableObjectNamespace('TABLE');
  assert.equal(await tables.get(tables.idFromName(openCode)).init(open), true);
  assert.equal(await tables.get(tables.idFromName(closedCode)).init(closed), true);
  await mf.setOptions(convertV4MiniflareOptions({ ...options, bindings: { TEST_RESTART: 'yes' } }));

  const player = await connect(openCode, name, secret);
  const initial = await waitFor(player, () => true, 'South should receive a state on reconnect');
  assert.equal(initial.t.away.S, undefined, 'hello clears South’s persisted away status');
  await waitFor(player, message => message.other?.some(board => board.board === 1),
    'South’s reconnect should recover Closed’s missed board');

  // Remove the peer and restart. The watcher can only get Closed's result from Open's persisted copy.
  const liveTables = await mf.getDurableObjectNamespace('TABLE');
  assert.equal(await liveTables.get(liveTables.idFromName(closedCode)).purge('Test finished'), closedCode);
  await mf.setOptions(convertV4MiniflareOptions(options));
  const watcher = await connect(openCode, 'Watcher', 'watcher-secret-for-test');
  const recovered = await waitFor(watcher, () => true, 'the watcher should receive an initial state');
  assert.deepEqual(recovered.hist?.map(board => board.board), [1]);
  assert.deepEqual(recovered.other?.map(board => board.board), [1]);
  assert.equal(recovered.chat.filter(line => line.text === result && line.kib).length, 1);
  console.log('ok: South’s reconnect recovers the missed result and the next runtime loads it from storage');
} finally {
  for (const ws of sockets) ws.close();
  await mf.dispose();
}
