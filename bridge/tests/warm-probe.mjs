// Pair cold TableRoom alarms and legal decisions on the same seeded boards in fresh Node processes.
// Build each Bridge tree with node build.mjs before running. The probe itself writes no build output.
// Usage: node tests/warm-probe.mjs <baseline-bridge-root> [seeds=24] [runs=3] [seed-prefix=warm-probe] [auction|resume]
// In resume mode the first measured alarm follows a reload of storage at dummy's first turn.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = fileURLToPath(import.meta.url);
const candidate = resolve(dirname(script), '..');

function cpuMs() {
  const { user, system } = process.threadCpuUsage();
  return (user + system) / 1000;
}

async function sample(root, seed, mode) {
  const { bundleWorker, game, MockStorage } = await import(pathToFileURL(resolve(root, 'tests/lib/worker.mjs')));
  const G = await game(); // Separate copy for setup and legality checks, so those checks never prime the Worker.
  const source = readFileSync(resolve(root, 'src/worker.js'), 'utf8');
  const warmCall = 'try { warmRobots(G); } catch (e) { console.error(e); }';
  assert(source.includes(warmCall), 'could not locate the Worker startup warm-up');
  const { TableRoom, warmMs } = await bundleWorker(source.replace(warmCall, `
    const probeCpuMs = ${cpuMs.toString()};
    const warmStart = probeCpuMs();
    warmRobots(G);
    export const warmMs = probeCpuMs() - warmStart;
  `));

  let now = 1_770_000_000_000;
  Date.now = () => now;
  const host = 'u' + '0'.repeat(16);
  const sockets = Array.from({ length: 3 }, (_, i) => ({
    readyState: 1,
    attachment: { uid: 'u' + String(i).repeat(16), name: 'Observer ' + i, sid: 's' + i, ip: 'probe', at: now, helloAt: now },
    deserializeAttachment() { return structuredClone(this.attachment); },
    serializeAttachment(value) { this.attachment = structuredClone(value); },
    send() {},
    close() { this.readyState = 3; },
  }));
  const storage = new MockStorage();
  const ctx = {
    storage,
    getWebSockets: () => sockets,
    getWebSocketAutoResponseTimestamp: () => new Date(now),
    setWebSocketAutoResponse() {},
    blockConcurrencyWhile: fn => (ctx.ready = fn()),
  };
  const env = { LOBBY: { idFromName: id => id, get: () => ({ update: async () => {} }) } };
  let room = new TableRoom(ctx, env);
  await ctx.ready;
  const table = G.newTable({ name: 'warm probe', priv: false, local: false });
  Object.assign(table, { id: 'WARM', seed, host, createdBy: host });
  for (const seat of G.SEATS) table.seats[seat] = { kind: 'robot' };
  G.startBoard(table);
  if (mode === 'resume') {
    for (let i = 0; table.phase === 'auction' && i < 60; i++) {
      const seat = G.turnSeat(table);
      const { call, alert } = G.botCall(table.hands[seat], seat, table.dealer, table.auction, table.vul);
      assert.notEqual(G.A.call(table, seat, call, alert), false);
    }
    if (table.phase === 'play') {
      const seat = G.turnSeat(table);
      assert.notEqual(G.A.card(table, seat, G.botPlay(table, seat)), false);
      assert.equal(G.turnSeat(table), G.dummySeat(table));
    }
  }
  assert.equal(await room.init(table), true);
  await room.scheduleRobot();
  if (mode === 'resume') {
    room = new TableRoom(ctx, env);
    await ctx.ready;
  }

  let dummy = null;
  const decisions = [];
  const cards = t => t.play.tricks.flatMap(trick => trick.cards);
  for (let i = 0; room.t.phase !== 'done' && i < 200; i++) {
    const t = room.t;
    const seat = G.turnSeat(t);
    const inAuction = t.phase === 'auction';
    const callCount = t.auction.length;
    const cardCount = cards(t).length;
    const legal = inAuction ? G.legalCalls(t.dealer, t.auction) : G.legalPlays(t.hands, t.play, t.contract, seat);
    const firstDummy = !inAuction && cardCount === 1 && seat === G.dummySeat(t);

    assert.notEqual(storage.alarm, null, 'active table has no alarm');
    now = Math.max(now, storage.alarm);
    for (const socket of sockets) socket.attachment.seen = now;
    await storage.deleteAlarm(); // Workers remove the scheduled alarm when it fires.
    const start = cpuMs();
    await room.alarm();
    const elapsed = cpuMs() - start;

    const next = room.t;
    assert(!room.botFails, 'robot move was rejected');
    const call = next.auction[callCount];
    const card = cards(next)[cardCount];
    if (call) {
      assert.equal(call.by, seat);
      assert(legal.includes(call.call), `illegal call ${call.call} by ${seat}`);
      decisions.push({ legal, call });
    }
    if (card) {
      assert.equal(card.seat, seat);
      assert(legal.includes(card.card), `illegal card ${card.card} by ${seat}`);
      decisions.push({ legal, card });
      if (firstDummy) {
        assert.equal(dummy, null, 'dummy alarm was already measured');
        dummy = { ms: elapsed, legalCount: legal.length };
      }
    }
    if (next.claim && next.claim !== t.claim) decisions.push({ claim: next.claim });
  }
  assert.equal(room.t.phase, 'done', 'the board did not finish');
  const result = room.t.history.at(-1);
  assert.equal(dummy !== null, !!result.contract, 'expected exactly one measured first dummy card per contract');
  // A claim can be proposed and answered in one alarm without appearing in the next table state.
  const messages = room.t.chat.map(entry => entry.text);
  return { warmMs, dummy, decisions, result, messages };
}

function quantile(sorted, p) {
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
}

function median(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2;
}

function stats(values) {
  const sorted = values.toSorted((a, b) => a - b);
  const round = ms => +ms.toFixed(3);
  return {
    median: round(median(sorted)),
    p95: round(quantile(sorted, 0.95)),
    max: round(sorted.at(-1)),
  };
}

function compare(baseline, seeds, runs, prefix, mode) {
  const warm = [[], []];
  const dummy = [[], []];
  const rawDummy = [[], []];
  const warmDelta = [], dummyDelta = [];
  let played = 0, notrump = 0, dummyWithChoice = 0, calls = 0, cards = 0, claimed = 0;
  for (let i = 1; i <= seeds; i++) {
    const seed = `${prefix}:${i}`;
    const samples = [[], []];
    let reference;
    for (let run = 0; run < runs; run++) {
      // Alternate launch order within and across seeds to reduce drift.
      const order = (i + run) % 2 ? [0, 1] : [1, 0];
      for (const side of order) {
        const root = [baseline, candidate][side];
        const data = JSON.parse(execFileSync(process.execPath,
          ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', script, '--sample', root, seed, mode], { encoding: 'utf8' }));
        reference ??= data;
        assert.deepEqual(data.decisions, reference.decisions, `${seed}: legal moves or decisions differ in ${root}`);
        assert.deepEqual(data.result, reference.result, `${seed}: final board differs in ${root}`);
        assert.deepEqual(data.messages, reference.messages, `${seed}: table messages differ in ${root}`);
        samples[side].push(data);
      }
    }
    const warmPair = samples.map(side => side.map(data => data.warmMs));
    warmPair.forEach((times, side) => warm[side].push(median(times)));
    warmDelta.push(median(warmPair[1].map((ms, j) => ms - warmPair[0][j])));
    if (reference.result.contract) {
      played++;
      if (reference.result.contract.strain === 'N') notrump++;
      if (reference.result.tricks.length < 13) claimed++;
      if (reference.dummy.legalCount > 1) dummyWithChoice++;
      const dummyPair = samples.map(side => side.map(data => data.dummy.ms));
      dummyPair.forEach((times, side) => {
        dummy[side].push(median(times));
        rawDummy[side].push(...times);
      });
      dummyDelta.push(median(dummyPair[1].map((ms, j) => ms - dummyPair[0][j])));
    }
    for (const decision of reference.decisions) {
      if (decision.call) calls++;
      if (decision.card) cards++;
    }
  }
  assert(played, 'no contracts played; choose more seeds');
  console.log(JSON.stringify({
    seeds, runs, prefix, mode, played, notrump, dummyWithChoice, calls, cards, claimed,
    // Distributions of the per-seed medians, with deltas paired within each repetition.
    warmCpuMs: { baseline: stats(warm[0]), candidate: stats(warm[1]), difference: stats(warmDelta) },
    dummyAlarmCpuMs: {
      baseline: stats(dummy[0]), candidate: stats(dummy[1]), difference: stats(dummyDelta),
      rawMax: rawDummy.map(times => stats(times).max),
      rawOver10: rawDummy.map(times => times.filter(ms => ms > 10).length),
    },
  }, null, 2));
}

const [, , root, seeds = '24', runs = '3', prefix = 'warm-probe', mode = 'auction'] = process.argv;
if (root === '--sample') {
  console.log(JSON.stringify(await sample(seeds, runs, prefix)));
} else {
  assert(root && ['auction', 'resume'].includes(mode) &&
    [seeds, runs].every(value => Number.isSafeInteger(Number(value)) && Number(value) > 0),
  'usage: node tests/warm-probe.mjs <baseline-bridge-root> [seeds=24] [runs=3] [seed-prefix=warm-probe] [auction|resume]');
  compare(resolve(root), Number(seeds), Number(runs), prefix, mode);
}
