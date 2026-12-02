// BoardStore: a table's list of finished boards (its history, or a match room's copy of the other room's) kept in
// Durable Object storage as a ring of chunks, so a board end writes one row. Used by TableRoom (table-room.js).

// (round 22) A list of finished boards (a table's history 'h', a match room's copy of the other room's 'other') is
// stored in chunks of 10 boards, so a board end writes the one chunk it changed (one row, ~10x fewer bytes), not the
// whole list (up to ~170 KB at 100 boards). Each board has an absolute place (boards ever added); chunk c holds
// places 10c..10c+9 and goes in slot c % 11 ('<p>:<slot>'): at most MAX_BOARDS (100) boards span 11 chunks, so a
// slot is reused only once its chunk is out of the list, and nothing is ever deleted. A chunk records the first
// place still in the list (b) when it was written; the newest chunk's b is the current one. A list stored whole
// under the old key is read once and moved into chunks at its next change (then the old key is deleted).
// Boards in a list never change once added, so "what changed" is worked out from object identity: the last board
// saved is looked for in the new list, and the boards after it are the new ones.
const RING = 11, RING_SIZE = 10;
export class BoardStore {
  constructor(prefix, legacyKey) { this.p = prefix; this.legacy = legacyKey; this.total = 0; this.last = null; this.dropLegacy = false; }
  keys() { return Array.from({ length: RING }, (_, i) => this.p + ':' + i).concat(this.legacy); }
  // got: the Map from storage.get(keys()). Returns the list.
  load(got) {
    const cs = []; for (let i = 0; i < RING; i++) { const c = got.get(this.p + ':' + i); if (c) cs.push(c); }
    if (!cs.length) { const h = got.get(this.legacy) || []; this.total = 0; this.last = null; this.dropLegacy = got.has(this.legacy); return h; }
    const top = cs.reduce((a, c) => c.c > a.c ? c : a), b = top.b, out = [];
    for (let c = Math.floor(b / RING_SIZE); c <= top.c; c++) {
      const ch = cs.find(x => x.c === c); if (!ch) continue;
      for (let j = 0; j < ch.h.length; j++) if (c * RING_SIZE + j >= b) out.push(ch.h[j]);
    }
    this.total = top.c * RING_SIZE + top.h.length; this.last = out.length ? out[out.length - 1] : null; this.dropLegacy = got.has(this.legacy);
    // the old key next to chunks: code from before the chunks ran again (a rollback) and wrote it after they were
    // made; if it ends with a newer board it is the list (moved into chunks again at the next change)
    const old = got.get(this.legacy);
    if (Array.isArray(old) && old.length && (!out.length || old[old.length - 1].board > out[out.length - 1].board)) { this.last = null; return old; }
    return out;
  }
  // The chunk rows to write for list h (null: nothing changed); commit(plan) once they are written.
  plan(h) {
    const n = h.length, lastNow = n ? h[n - 1] : null;
    if (lastNow === this.last && !(n === 0 && this.dropLegacy)) return null; // (emptied while the old key still holds boards: write it)
    let i = this.last ? h.lastIndexOf(this.last) : -1, total, from;
    if (i >= 0) { total = this.total + (n - 1 - i); from = this.total; }
    else { total = this.total + n; from = this.total; } // not found (moved from the old key, or replaced): all of it, at new places
    const b = total - n, puts = {};
    for (let c = Math.floor(from / RING_SIZE); c * RING_SIZE < total; c++) {
      const ch = []; for (let a = c * RING_SIZE; a < Math.min(total, c * RING_SIZE + RING_SIZE); a++) ch.push(a >= b ? h[a - b] : null);
      puts[this.p + ':' + (c % RING)] = { c, b, h: ch };
    }
    if (!n) { const c = Math.floor(total / RING_SIZE); puts[this.p + ':' + (c % RING)] = { c, b, h: new Array(total - c * RING_SIZE).fill(null) }; } // emptied: a top chunk that holds nothing
    return { puts, total, last: lastNow };
  }
  commit(pl) { if (pl.total >= this.total) { this.total = pl.total; this.last = pl.last; } }
}
