// ===== Your bidding against the robots' (feature: bidreview) =====
// In the hand record of a board you bid (practice, online, daily, or a History board), a folded section compares each
// of your calls with the robots' call in your seat at that point of the real auction (botCall, read-only), with what
// the robots' call means (describeCall). Where they differ, the robots bid on from there for all four hands, and the
// contract they reach is scored double dummy against your board's contract (the record's own analysis, ddEntry): "they
// reach 4♠ by North, N-S +620, 7 IMPs more than your 3NT". Bidding practice has this for its own boards; this brings it
// to every board. Whether the section is open is kept in localStorage (bridge-brv-open).
// Loaded after the page's scripts (index.html's perf15 loader); app.js's showRecord calls BidReview.html and .wire.

const BidReview = {
  // the robots' auction from the given prefix to the end (all four seats by botCall); null if it goes wrong
  finish(hands, dealer, vul, au) {
    au = au.slice();
    try {
      while (!auctionOver(au)) {
        if (au.length > 60) return null;
        const s = auctionTurn(dealer, au), r = BidReview.call(hands[s], s, dealer, au, vul);
        au.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
      }
    } catch (e) { return null; }
    return au;
  },
  // one row per call by seat: { i, call, robot, alert, means, same, alt } (alt: the robots' auction after their call)
  rows(h, seat) {
    const out = [];
    if (!h || !seat || !h.hands || !h.hands[seat] || !Array.isArray(h.auction) || h.mini) return out;
    const key = BidReview.rowsKey(h, seat), done = key && BidReview.rowsMemo.get(key);
    if (done) return done;
    h.auction.forEach((a, i) => {
      if (a.by !== seat) return;
      const before = h.auction.slice(0, i);
      let r; try { r = BidReview.call(h.hands[seat], seat, h.dealer, before, h.vul); } catch (e) { r = null; }
      if (!r) return;
      const mine = before.concat(r.alert ? { by: seat, call: r.call, alert: r.alert } : { by: seat, call: r.call });
      let means = ''; try { means = describeCall(mine, i, h.vul) || ''; } catch (e) { }
      const same = r.call === a.call;
      out.push({ i, call: a.call, robot: r.call, means, same, alt: same ? null : BidReview.finish(h.hands, h.dealer, h.vul, mine) });
    });
    if (key) BidReview.keep(BidReview.rowsMemo, key, out);
    return out;
  },
  // (rev42) botCall is a pure function of its arguments in the page (the harness knobs BID_SIDES, BID_OFF and BID_K
  // aside), so its calls here are kept by their arguments: the idle-time warm-up below (prime) makes the robots' calls
  // while you play the cards, and the Review's comparison then only reads them. The calls are the same either way.
  memo: new Map(), rowsMemo: new Map(),
  knobs: () => typeof globalThis === 'undefined' || globalThis.BID_SIDES || globalThis.BID_OFF || globalThis.BID_K,
  keep(m, k, v) { if (m.size >= 400) m.delete(m.keys().next().value); m.set(k, v); },
  call(hand, seat, dealer, auction, vul) {
    if (BidReview.knobs() || !Array.isArray(hand)) return botCall(hand, seat, dealer, auction, vul);
    let k = seat + dealer + vul + hand.join('') + ':';
    for (const a of auction) k += a.call + ',';
    let r = BidReview.memo.get(k);
    if (!r) { r = botCall(hand, seat, dealer, auction, vul); BidReview.keep(BidReview.memo, k, r); }
    return r;
  },
  rowsKey(h, seat) {
    if (BidReview.knobs() || !['N', 'E', 'S', 'W'].every(s => Array.isArray(h.hands[s]))) return null;
    return seat + h.dealer + h.vul + ['N', 'E', 'S', 'W'].map(s => h.hands[s].join('')).join('/') + ':' + h.auction.map(a => a.by + a.call).join(',');
  },
  // the robots' calls the comparison will need for this auction, one per step (a generator, so idle time can stop anywhere)
  * warm(h, seat) {
    const au = h.auction, all = ['N', 'E', 'S', 'W'].every(s => h.hands[s] && h.hands[s].every(c => c[0] !== '?'));
    for (let i = 0; i < au.length; i++) {
      if (au[i].by !== seat) continue;
      const before = au.slice(0, i);
      let r; try { r = BidReview.call(h.hands[seat], seat, h.dealer, before, h.vul); } catch (e) { r = null; }
      yield;
      if (!r || r.call === au[i].call || !all) continue;
      const alt = before.concat({ by: seat, call: r.call });
      try {
        while (!auctionOver(alt) && alt.length <= 60) {
          const s = auctionTurn(h.dealer, alt); alt.push({ by: s, call: BidReview.call(h.hands[s], s, h.dealer, alt, h.vul).call }); yield;
        }
      } catch (e) { }
    }
    if (all) { BidReview.rows(h, seat); yield; }
  },
  // after the auction (in play), the comparison of your calls is worked out in idle time, a little at a time
  primed: null,
  prime(t) {
    if (typeof requestIdleCallback !== 'function' || !t || t.phase !== 'play' || t.mini || t.whatIf || !t.hands || !Array.isArray(t.auction) || typeof mySeat !== 'function') return;
    const qk = (t.id || '') + ':' + t.board + ':' + t.auction.length + ':' + (t.rotated || ''); // (each render in play: no key built)
    if (BidReview.primedQ === qk) return;
    BidReview.primedQ = qk;
    if (t.just && t.just.board === t.board) return;
    let seat = mySeat(t);
    if (t.rotated && t.rotated === t.board && (seat === 'S' || seat === 'N')) seat = seat === 'S' ? 'N' : 'S'; // (as html(): the turned-round seat)
    if (!seat || !Array.isArray(t.hands[seat]) || !t.auction.some(a => a.by === seat)) return;
    const h = { hands: t.hands, dealer: t.dealer, vul: t.vul, auction: t.auction };
    const id = BidReview.rowsKey(h, seat) || seat + t.board + ':' + t.auction.map(a => a.call).join(',');
    if (BidReview.primed === id) return;
    BidReview.primed = id;
    const job = BidReview.warm(h, seat);
    const step = dl => {
      if (BidReview.primed !== id) return;
      while (dl.timeRemaining() > 3) if (job.next().done) return;
      requestIdleCallback(step);
    };
    requestIdleCallback(step);
  },
  // your side's double-dummy score for a contract (passed out: 0), or null without the table
  ddScore(c, table, vul, seat) {
    if (!table) return null;
    const ns = c ? scoreNS(c, table[c.declarer][c.strain], vul) : 0;
    return seat === 'N' || seat === 'S' ? ns : -ns;
  },
};

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const brvEsc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const sym = s => typeof redSym === 'function' ? redSym(brvEsc(s)) : brvEsc(s);
  // a11y25: a suit bid is read as words ("1 heart"), not "1 black heart suit"
  const callH = c => bidValue(c) >= 0 ? (c[1] === 'N' ? `${c[0]}NT` : `<span aria-hidden="true">${c[0]}<span class="${isRed(c[1]) ? 'red ' : ''}s-${c[1]}">${SYM[c[1]]}</span></span><span class="sr">${typeof callWords === 'function' ? callWords(c) : c}</span>`) : brvEsc(callText(c));
  const conH = c => typeof contractHTML === 'function' ? contractHTML(c) : brvEsc(c ? contractText(c) : 'Passed out');
  const sign = v => (v > 0 ? '+' : '') + v;
  let cur = null; // { h, seat, rows } of the open record (Stats draws it with a stand-in table, so it is kept here)
  const isOpen = () => { try { return localStorage.getItem('bridge-brv-open') === '1'; } catch (e) { return false; } };

  BidReview.html = function (h) {
    cur = null;
    if (!h || h.mini || !h.auction || !h.auction.length || typeof mySeat !== 'function') return '';
    let seat = h.players ? SEATS.find(s => h.players[s] && h.players[s].id === me.id) : mySeat(T); // the record's players first, as stats.js does
    // this table's current board, played with Options' help: the robots bid your hand (Just declare / Just defend), or
    // the table turned round so you declare from South (your calls are North's in the record). Older records don't say.
    if (T && T.just && T.just.board === h.board) return '';
    if (T && T.rotated && T.rotated === h.board && (seat === 'S' || seat === 'N')) seat = seat === 'S' ? 'N' : 'S';
    if (!seat || !h.auction.some(a => a.by === seat)) return '';
    cur = { h, seat, rows: null };
    return `<details class="brv" id="brvBox" ${isOpen() ? 'open' : ''}><summary>Your bidding against the robots'</summary><div id="brvBody"></div></details>`;
  };
  // what the robots reach after their call, against your contract, double dummy
  const after = (row, h, seat, table) => {
    if (!row.alt) return '';
    const rc = finalContract(row.alt), yc = h.contract || null;
    const reach = rc ? `they reach ${conH(rc)}` : 'the board is passed out';
    if (!table) return `<div class="note">From there ${reach}.</div>`;
    const rs = BidReview.ddScore(rc, table, h.vul, seat), ys = BidReview.ddScore(yc, table, h.vul, seat);
    const imp = toImps(rs - ys);
    const cmp = imp > 0 ? `<b>${imp} IMP${imp === 1 ? '' : 's'} more</b> than` : imp < 0 ? `${-imp} IMP${imp === -1 ? '' : 's'} less than` : 'the same as';
    const side = seat === 'N' || seat === 'S' ? 'N-S' : 'E-W';
    return `<div class="note">From there ${reach}: ${side} ${sign(rs)} double dummy, ${cmp} your ${conH(yc)} (${sign(ys)}).</div>`;
  };
  BidReview.draw = function () {
    const body = document.getElementById('brvBody'), box = document.getElementById('brvBox');
    if (!body || !box || !cur) return;
    const { h, seat } = cur;
    if (!cur.rows) cur.rows = BidReview.rows(h, seat);
    const rows = cur.rows, diff = rows.filter(r => !r.same).length;
    const sum = box.querySelector('summary');
    if (sum) sum.innerHTML = `Your bidding against the robots' <span class="note">(${diff ? `${diff} of your ${rows.length} call${rows.length === 1 ? '' : 's'} differ${diff === 1 ? 's' : ''}` : `all ${rows.length} the robots' call${rows.length === 1 ? '' : 's'}`})</span>`;
    if (!box.open) return;
    const en = typeof ddEntry === 'function' ? ddEntry(h.hands) : null, table = en && en.done ? en.table : null;
    body.innerHTML = `<table class="bp-cmp brv-t"><tr><th>You</th><th>Robots</th><th>Robots' call means</th></tr>${rows.map(r => `<tr class="${r.same ? '' : 'bp-diff'}"><td>${callH(r.call)}</td><td>${callH(r.robot)}</td><td class="note">${sym(r.means)}${r.same ? '' : after(r, h, seat, table)}</td></tr>`).join('')}</table>
      ${diff && !table && !(typeof DD !== 'undefined' && DD.failed) ? '<p class="note">Analysing…</p>' : ''}<p class="note">Each robot call is the robots' choice in your seat at that point of the auction as it went.</p>`;
    // the analysis may still be running: draw again when it is in (while the record is open)
    if (diff && !table && !(typeof DD !== 'undefined' && DD.failed)) {
      clearTimeout(BidReview.timer);
      BidReview.timer = setTimeout(() => { if (box.isConnected && box.open) BidReview.draw(); }, 500);
    }
  };
  BidReview.wire = function () {
    const box = document.getElementById('brvBox'); if (!box || !cur) return;
    box.addEventListener('toggle', () => { try { localStorage.setItem('bridge-brv-open', box.open ? '1' : '0'); } catch (e) { } BidReview.draw(); });
    BidReview.draw();
  };
  // this file loads after the page's load event (round 29): a hand record opened before then gets its review now (qa29)
  // History's records (js/stats.js) set openRecord = null and keep their stand-in table on the box (fixes29b)
  const g = document.querySelector('#modalRoot .agrid'), hb = document.querySelector('#modalRoot [data-hist]');
  if (g && !document.getElementById('brvBox') && typeof T !== 'undefined') {
    const rt = hb && hb.recordTable, tb = rt || (typeof openRecord === 'number' ? T : null), h = tb && tb.history && tb.history[rt ? 0 : openRecord];
    if (h) { const T0 = T; T = tb; let x = ''; try { x = BidReview.html(h); } finally { T = T0; } if (x) { g.insertAdjacentHTML('afterend', x); BidReview.wire(); } }
  }
}

if (typeof module !== 'undefined') module.exports = { BidReview };
