// Lobby: one Durable Object class with two jobs. The instance 'lobby' keeps the list of public tables and the
// hourly limit on new tables from one address; each instance 'daily:<date>' keeps that day's daily-deal results
// (stored in chunks, see dailyRows) and deletes itself with an alarm.
import { DurableObject } from 'cloudflare:workers';
import { idFromSecret } from './util.js';
import { dailyEntry, dailyOrder, dailyIndex, dailyChunkKey, dailyChunk, DAILY_BOARDS, DAILY_KEEP_MS, DAILY_IP_PER_HOUR, DAILY_MAX_PER_BOARD, DAILY_CHUNK, dailyCheck, dailyClaimStep, DAILY_CLAIM_STEPS } from './daily.js';

const LOBBY_MAX_AGE_MS = 12 * 3600e3;   // the lobby lists tables active in the last 12 hours
export const CREATE_PER_HOUR = 20; // new tables an hour from one address (Lobby.allowCreate)
const LOBBY_EMPTY_MS = 30 * 60e3;        // the lobby hides a table with nobody at it once it has been idle this long

export class Lobby extends DurableObject {
  // At most 20 new tables an hour from one address. Kept in storage (under a hash of the address): the lobby
  // sleeps between requests, and a count kept only in memory would start again from zero each time.
  // Returns 0 if allowed (and counts it), else the seconds until the oldest of the 20 is an hour old.
  async allowCreate(ip) {
    if (ip === 'local' || ip === '127.0.0.1' || ip === '::1') return 0; // local test server
    const key = 'ip:' + (await idFromSecret('ip:' + ip)), now = Date.now();
    const recent = ((await this.ctx.storage.get(key)) || []).filter(x => now - x < 3600e3);
    if (recent.length >= CREATE_PER_HOUR) return Math.max(1, Math.ceil((Math.min(...recent) + 3600e3 - now) / 1000));
    recent.push(now);
    await this.ctx.storage.put(key, recent);
    if (Math.random() < 0.05) { // now and then, forget addresses that made nothing in the last hour
      const all = await this.ctx.storage.list({ prefix: 'ip:', limit: 500 });
      const old = [...all].filter(([, v]) => !v.some(x => now - x < 3600e3)).map(([k]) => k).slice(0, 128);
      if (old.length) await this.ctx.storage.delete(old);
    }
    return 0;
  }
  /* feature: daily (see dailyRoute in daily.js) */
  // Storage (round 22): each board's results are kept in chunks of up to DAILY_CHUNK rows, one storage row per
  // chunk ('k:<board>:<000>'), column by column ({ n, u: uids, m: names, s: scores, c: contracts as JSON, t: tricks,
  // a: times }), each chunk sorted like the leaderboard (score high first, then uid). A post rewrites only its
  // board's last chunk, which also holds the board's count n: a post writes 2 rows (the address list and the chunk),
  // where the one-row-per-result layout before wrote 3 (the result, the address list and the count). A wake reads
  // the chunks (at most 40 rows at 20,000 results, not 20,000) and merges them in memory. Days stored the old way
  // ('r:' rows and 'n:' counts) are copied into chunks on their first read or post after this change.
  // The 'daily' mark and the address lists are read once and then written through (only this object writes them;
  // the day's alarm forgets them with the rows).
  // One more step of the search for a posted claim (src/daily.js, round 32): true or false once settled (kept for
  // the board's next post), null while not. The work of a few claims at a time is kept in memory (about 2 MB each);
  // a claim pushed out, or a restart, starts its search again.
  dailyClaim(date, board, b) {
    const m = this.dclaim ??= { memo: new Map(), work: new Map() };
    const key = [board, b.auction.join(''), (b.play || []).join(''), b.claim].join('|');
    if (m.memo.has(key)) return m.memo.get(key);
    const v = dailyCheck(date, board, b);
    if (!v.claim) return !v.error;
    let w = m.work.get(key);
    if (!w) { if (m.work.size >= 4) m.work.delete(m.work.keys().next().value); m.work.set(key, w = { st: {}, n: 0 }); }
    let ok = dailyClaimStep(v.claim.t, v.claim.ns, w.st);
    if (ok === null && ++w.n >= DAILY_CLAIM_STEPS) ok = false;
    if (ok !== null) { m.work.delete(key); if (m.memo.size >= 64) m.memo.delete(m.memo.keys().next().value); m.memo.set(key, ok); }
    return ok;
  }
  async dailyPost(rec, ipKey) {
    const now = Date.now(), st = this.ctx.storage, m = this.dmem ??= { started: false, ip: new Map() };
    if (!m.started) { if (!(await st.get('daily'))) { await st.put('daily', now); await st.setAlarm(now + DAILY_KEEP_MS); } m.started = true; }
    const d = await this.dailyRows(), B = d.boards[rec.board], ik = 'i:' + ipKey;
    const played = () => { const p = d.people.get(rec.uid); return !!(p && p.e[rec.board]); };
    if (played()) return { error: 'already played', status: 409 };
    if (!m.ip.has(ik)) { const v = (await st.get(ik)) || []; if (!m.ip.has(ik)) { if (m.ip.size >= 5000) m.ip.clear(); m.ip.set(ik, v); } }
    // (no await from here to the put: the checks and the change to memory are one step)
    if (played()) return { error: 'already played', status: 409 };
    const recent = m.ip.get(ik).filter(x => now - x < 3600e3);
    if (recent.length >= DAILY_IP_PER_HOUR) return { error: 'too many results, try again later', status: 429 };
    if (B.n >= DAILY_MAX_PER_BOARD) return { error: 'board full', status: 503 };
    recent.push(now);
    const e = dailyEntry(d, rec.board, rec.uid, rec.name, rec.score, rec.contract == null ? null : JSON.stringify(rec.contract), rec.declTricks, now);
    let last = B.chunks[B.chunks.length - 1];
    if (!last || last.length >= DAILY_CHUNK) B.chunks.push(last = []);
    last.splice(dailyIndex(last, e), 0, e);
    B.rs.splice(dailyIndex(B.rs, e), 0, e);
    B.n++; d.table = null; m.ip.set(ik, recent);
    const pending = d.pending; d.pending = null;
    await st.put({ ...pending, [ik]: recent, [dailyChunkKey(rec.board, B.chunks.length - 1)]: dailyChunk(last, B.n, B.o) });
    return { ok: true };
  }
  // The day's results, read from storage once per wake and then kept in memory: per board, the rows sorted by score
  // (high first) and, for equal scores, by uid (the order of the one-row-per-result keys, as before); each person's
  // rows are linked from people (for the duplicate check, the caller's own rows and the overall ranking).
  // write false (a past day, read only): a day stored the old way is built in memory and not copied into chunks; any
  // rows that would have been written wait in d.pending (written with the next post, if one ever comes).
  // Rollback: if code from before the chunks posted after they were made, its 'r:' rows and 'n:' counts are folded in:
  // each board's chunk keeps o, the 'n:' count already folded; every wake reads the 4 counts (reads only) and lists the
  // 'r:' rows of a board whose count grew.
  async dailyRows(write = true) {
    return this.daily ??= (async () => {
      const st = this.ctx.storage, d = { boards: {}, people: new Map(), order: [], table: null, stamp: 0, pending: null };
      for (let b = 1; b <= DAILY_BOARDS; b++) d.boards[b] = { rs: [], chunks: [], n: 0, o: 0 };
      const ks = await st.list({ prefix: 'k:' }), ns = await st.get(Array.from({ length: DAILY_BOARDS }, (_, i) => 'n:' + (i + 1)));
      const puts = {};
      if (ks.size) {
        for (const [k, c] of ks) { // key order: by board, then chunk
          const b = +k.split(':')[1], B = d.boards[b]; if (!B) continue;
          const es = new Array(c.u.length);
          for (let i = 0; i < es.length; i++) es[i] = dailyEntry(d, b, c.u[i], c.m[i], c.s[i], c.c[i], c.t[i], c.a[i]);
          B.chunks.push(es); B.n = c.n; B.o = c.o || 0;
        }
        // each chunk is sorted already: the merge sort finds those runs
        for (const B of Object.values(d.boards)) B.rs = B.chunks.length === 1 ? B.chunks[0].slice() : [].concat(...B.chunks).sort(dailyOrder);
        for (let b = 1; b <= DAILY_BOARDS; b++) {
          const B = d.boards[b], n = ns.get('n:' + b);
          if (typeof n !== 'number' || n <= B.o) continue;
          const add = [];
          for (const [, r] of await st.list({ prefix: 'r:' + b + ':' })) {
            const p = d.people.get(r.uid);
            if (r.board === b && !(p && p.e[b])) add.push(dailyEntry(d, b, r.uid, r.name, r.score, r.contract == null ? null : JSON.stringify(r.contract), r.declTricks, r.at));
          }
          B.o = n; B.n += add.length;
          let j = Math.max(0, B.chunks.length - 1);
          const tail = (B.chunks[j] || []).concat(add).sort(dailyOrder);
          B.chunks.length = j;
          for (let i = 0; i < tail.length || i === 0; i += DAILY_CHUNK) B.chunks.push(tail.slice(i, i + DAILY_CHUNK));
          for (; j < B.chunks.length; j++) puts[dailyChunkKey(b, j)] = dailyChunk(B.chunks[j], B.n, B.o);
          if (add.length) B.rs = B.rs.concat(add).sort(dailyOrder);
        }
      } else { // a day stored the old way (or nothing yet): copied into chunks once
        const rows = await st.list({ prefix: 'r:' });
        if (!rows.size && !ns.size) return d;
        for (const [, r] of rows) if (d.boards[r.board]) d.boards[r.board].rs.push(dailyEntry(d, r.board, r.uid, r.name, r.score, r.contract == null ? null : JSON.stringify(r.contract), r.declTricks, r.at));
        for (let b = 1; b <= DAILY_BOARDS; b++) {
          const B = d.boards[b], n = ns.get('n:' + b);
          B.rs.sort(dailyOrder); B.n = typeof n === 'number' ? n : B.rs.length; B.o = typeof n === 'number' ? n : 0;
          for (let i = 0; i < B.rs.length || (i === 0 && B.n); i += DAILY_CHUNK) B.chunks.push(B.rs.slice(i, i + DAILY_CHUNK));
          B.chunks.forEach((es, j) => { puts[dailyChunkKey(b, j)] = dailyChunk(es, B.n, B.o); });
        }
      }
      if (Object.keys(puts).length) { if (write) await st.put(puts); else d.pending = puts; }
      return d;
    })().catch(e => { this.daily = null; throw e; });
  }
  async dailyGet(uid, write = true) {
    // everyone gets the same table (the "you" flag is added per caller); worked out again only after a post
    const d = await this.dailyRows(write);
    const v = d.table ??= this.dailyTable(d);
    // the first 100 rows, and the caller's own row further down (each uid has at most one row a board)
    const boards = {}, me = uid && d.people.get(uid);
    for (let b = 1; b <= DAILY_BOARDS; b++) {
      const { rs, pcts } = v.boards[b], e = me && me.e[b], i = e ? dailyIndex(rs, e) : -1;
      const row = j => { const x = rs[j]; return { name: x.n, contract: x.co === undefined ? (x.co = x.c == null ? null : JSON.parse(x.c)) : x.co, declTricks: x.t, score: x.s, pct: pcts[j], you: x.u === uid }; };
      const rows = []; for (let j = 0; j < rs.length && j < 100; j++) rows.push(row(j));
      if (i >= 100) rows.push(row(i));
      boards[b] = { count: rs.length, rows };
    }
    const all = v.overall, p = me;
    const person = q => ({ name: q.name, boards: q.boards, pct: q.pct, rank: q.rank, you: q.uid === uid });
    const overall = all.slice(0, 100).map(person);
    if (p && p.stamp === v.stamp && p.idx >= 100) overall.push(person(p));
    return { boards, overall, players: all.length };
  }
  // Matchpoints over the sorted rows, and the overall ranking. Only the rows a reader is sent are turned into objects
  // (dailyGet); the people are kept from one rebuild to the next, so the ranking is re-sorted from the last order
  // (nearly sorted already), with the order of first appearance as the last key: the same order as a stable sort
  // of a fresh list.
  dailyTable(d) {
    const stamp = ++d.stamp, boards = {};
    let first = 0;
    for (let b = 1; b <= DAILY_BOARDS; b++) {
      const rs = d.boards[b].rs, n = rs.length, pcts = new Array(n);
      // matchpoints: 2 for each result beaten, 1 for each tie (N-S scores; everyone sits South); each run of equal
      // scores is one group: counted, not O(n^2)
      for (let i = 0; i < n;) {
        const score = rs[i].s;
        let j = i; while (j < n && rs[j].s === score) j++;
        const mp = 2 * (n - j) + (j - i) - 1;
        const pct = n > 1 ? Math.round(1000 * mp / (2 * (n - 1))) / 10 : 100;
        for (; i < j; i++) {
          const e = rs[i], p = e.p;
          if (!p.listed) { p.listed = true; d.order.push(p); }
          if (p.stamp !== stamp) { p.stamp = stamp; p.name = e.n; p.boards = 0; p.sum = 0; p.first = first++; }
          p.boards++; p.sum += pct; pcts[i] = pct;
        }
      }
      boards[b] = { rs, pcts };
    }
    // overall: average matchpoint percentage over the boards played; more boards breaks a tie
    const ranked = d.order.filter(p => p.stamp === stamp);
    for (const p of ranked) p.pct = Math.round(10 * p.sum / p.boards) / 10;
    ranked.sort((x, y) => y.pct - x.pct || y.boards - x.boards || x.first - y.first);
    ranked.forEach((p, i) => { p.idx = i; p.rank = i && ranked[i - 1].pct === p.pct && ranked[i - 1].boards === p.boards ? ranked[i - 1].rank : i + 1; });
    d.order = ranked;
    return { boards, overall: ranked, stamp };
  }
  async alarm() { if (await this.ctx.storage.get('daily')) { await this.ctx.storage.deleteAll(); this.daily = null; this.dmem = null; } }
  // The public tables: listed from storage once per wake, then kept in memory; every change is written through.
  async tables() {
    return this.tmap ??= (async () => new Map(await this.ctx.storage.list({ prefix: 't:' })))().catch(e => { this.tmap = null; throw e; });
  }
  async update(summary) {
    const m = await this.tables(), k = 't:' + summary.code;
    if (summary.people === 0) { const old = m.get(k); summary.emptyAt = old && old.people === 0 ? old.emptyAt || Date.now() : Date.now(); }
    await this.ctx.storage.put(k, summary);
    m.set(k, summary);
  }
  async remove(code) { const m = await this.tables(); await this.ctx.storage.delete('t:' + code); m.delete('t:' + code); }
  async clear() { // delete() takes at most 128 keys at a time
    this.tmap = null;
    const keys = [...(await this.ctx.storage.list({ prefix: 't:' })).keys()];
    for (let i = 0; i < keys.length; i += 128) await this.ctx.storage.delete(keys.slice(i, i + 128));
    this.tmap = null;
  }
  // (no cache here: the list is worked out from memory, and the Worker keeps each answer for a few seconds)
  async list() {
    const m = await this.tables();
    const now = Date.now(), out = [], stale = [];
    const emptyMs = LOBBY_EMPTY_MS * (Number(this.env.TEST_TIME_SCALE) > 0 ? Number(this.env.TEST_TIME_SCALE) : 1);
    for (const [k, v] of m) {
      if (now - v.updatedAt >= LOBBY_MAX_AGE_MS) stale.push(k);
      // nobody there and nothing happening: not worth listing (it comes back as soon as someone opens it)
      else if (!(v.people === 0 && now - Math.max(v.updatedAt, v.emptyAt || 0) >= emptyMs)) out.push([k, v]);
    }
    if (stale.length) { const ks = stale.slice(0, 128); await this.ctx.storage.delete(ks); for (const k of ks) m.delete(k); }
    // newest first; equal times in key order (the order storage lists them in)
    return out.sort((a, b) => b[1].updatedAt - a[1].updatedAt || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).slice(0, 40).map(e => e[1]);
  }
}
// One result in memory (see dailyRows): u uid, n name, s score, c contract as JSON (parsed into co when first sent),
