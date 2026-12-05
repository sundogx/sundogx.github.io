// ======================= An 8-board match against the robots (feature: match8) =======================
// Practice only, chosen in the New practice dialog (js/minibridge.js PracticeModes, Scoring: 8-board match).
// You (South, with a robot partner) play eight boards. Every practice board is already played at a robot table
// too: four robots bid and play the same deal (js/table.js finishBoard, simulateBoard in js/bots.js, h.other;
// in MiniBridge h.other is the best double-dummy choice). Each board scores N-S here against N-S there in
// IMPs, as the Results tab always does; the match adds them up over eight boards.
// State: t.m8 = { n: 8, done } on the practice table; each finished board that counts gets h.m8 = 1..8 (its
// place in the match). A deal played again (h.replayOf) and a skipped deal don't count.
// Page: a strip of eight cells and the total (the Auction tab under the trick counter, and Results), one
// line in each board's result panel, and after board 8 a summary (total, boards won/lost/tied, every board's
// hand record) with New match. Hooks: js/minibridge.js (dialog, apply, afterAct), js/render.js resultBanner
// (resultButtons), renderResultsPane (sheetHTML, no N boards/IMPs line) and the Auction pane (stripHTML).
// tests/match8test.js checks Match8.tally.

const Match8 = {
  N: 8,
  on: t => !!(t && t.local && t.m8 && !t.daily),
  // The score of a list of boards: rows [{ ns, other }] (N-S here, N-S at the robot table or null while it isn't
  // known yet). imps[i] is null for a board still waiting for the robot table; run[i] the running total after it.
  tally(rows) {
    let total = 0, won = 0, lost = 0, tied = 0, pending = 0;
    const imps = [], run = [];
    for (const r of rows) {
      const im = r.other == null ? null : toImps(r.ns - r.other);
      if (im === null) pending++;
      else { total += im; if (im > 0) won++; else if (im < 0) lost++; else tied++; }
      imps.push(im); run.push(total);
    }
    return { imps, run, total, won, lost, tied, pending, played: rows.length };
  },
  // the boards that count, in match order, with their places in t.history (for the hand records)
  boards(t) {
    return t.history.map((h, i) => ({ h, i })).filter(x => x.h.m8).sort((a, b) => a.h.m8 - b.h.m8).slice(0, Match8.N);
  },
  score(t) {
    const b = Match8.boards(t);
    return { b, s: Match8.tally(b.map(x => ({ ns: x.h.scoreNS, other: x.h.other ? x.h.other.scoreNS : null }))) };
  },
  done: t => Match8.on(t) && !!t.m8.done,
  // ---- the table (on the state copy act() hands over; PracticeModes.apply / afterAct call these) ----
  apply(t, p) {
    if (p.score !== 'match8') return;
    t.m8 = { n: Match8.N, done: false };
    t.name = p.mini ? 'MiniBridge match' : 'Match';
  },
  afterAct(t) {
    if (!Match8.on(t) || t.m8.done) return;
    const h = t.history[t.history.length - 1];
    if (t.phase !== 'done' || !h || h.board !== t.board || h.m8 || h.replayOf) return;
    const k = Match8.boards(t).length + 1;
    h.m8 = k;
    if (k >= Match8.N) {
      t.m8.done = true;
      const { s } = Match8.score(t);
      sysMsg(t, `Match over: ${Match8.imps(s.total)} against the robots`);
    }
  },
  // ---- the page ----
  sgn: v => v > 0 ? '+' + v : v < 0 ? '−' + -v : '0',
  imps: v => `${Match8.sgn(v)} IMP${Math.abs(v) === 1 ? '' : 's'}`,
  // eight cells (a finished board opens its hand record) and the total; the board being played is outlined
  stripHTML(t) {
    if (!Match8.on(t)) return '';
    const { b, s } = Match8.score(t);
    const cur = !t.m8.done && t.phase !== 'done' ? b.length : -1;
    const cells = [];
    for (let k = 0; k < Match8.N; k++) {
      const x = b[k], im = s.imps[k];
      // a11y37: the spoken name is the visible text plus hidden words (an aria-label hid "1 +3" from voice control)
      if (x) cells.push(`<button class="m8c" data-record="${x.i}"><i><span class="sr">Board </span>${k + 1}<span class="sr"> of ${Match8.N}:</span></i><b>${im === null ? '<span aria-hidden="true">…</span><span class="sr"> waiting for the robot table</span>' : `${Match8.sgn(im)}<span class="sr"> IMP${Math.abs(im) === 1 ? '' : 's'}</span>`}<span class="sr">. Hand record</span></b></button>`);
      else cells.push(`<span class="m8c${k === cur ? ' cur' : ''}"${k === cur ? ' aria-current="step"' : ''}><i>${k + 1}</i><b></b></span>`);
    }
    return `<div class="m8" role="group" aria-label="Match: ${Match8.imps(s.total)} after ${s.played} of ${Match8.N}">${cells.join('')}<span class="m8c tot"><i>Total</i><b>${Match8.sgn(s.total)}</b></span></div>`;
  },
  // a phone held sideways: the sidebar (and its strip) is a drawer there, so the strip also sits under the contract and
  // trick count in the room beside the table during the play (js/render.js renderPlayInfo)
  side: typeof matchMedia === 'function' ? matchMedia('(orientation: landscape) and (max-height: 520px)') : null,
  infoHTML: t => Match8.side && Match8.side.matches && t.phase === 'play' && t.contract ? Match8.stripHTML(t) : '',
  sheetHTML: t => Match8.on(t) ? Match8.stripHTML(t) : '',
  // the result panel: this board's swing and the running total; after board 8, Summary (which has New match) instead of Next board
  resultButtons(t, go) {
    if (!Match8.on(t)) return go;
    const h = t.history[t.history.length - 1];
    if (!h || !h.m8 || h.board !== t.board) return go;
    const { s } = Match8.score(t), im = s.imps[h.m8 - 1];
    const swing = im === null ? '' : im ? Match8.imps(im) : 'No swing';
    if (t.m8.done) return `<p class="m8l">${swing ? swing + '. ' : ''}Match ${Match8.sgn(s.total)}</p><div class="row"><button class="btn primary" data-m8sum="1">Summary</button></div>`;
    const run = `${Match8.sgn(s.total)} (${h.m8} of ${Match8.N})`;
    return `<p class="m8l">${swing ? `${swing}, <span>match ${run}</span>` : `<span>Match ${run}</span>`}</p>${go}`; // ux33: the running score wraps as one piece on a phone (was "… (1 of" / "8)")
  },
  summary() {
    if (!Match8.on(T)) return;
    const { b, s } = Match8.score(T);
    const res = c => c ? cShort(c.contract) + (c.contract ? ' ' + resultText(c.contract, c.declTricks) : '') : '…';
    const rows = b.map((x, k) => {
      const im = s.imps[k];
      return `<tr class="click" data-record="${x.i}" data-m8rec="1" tabindex="0" aria-label="Board ${k + 1}: hand record"><td>${k + 1}</td><td>${res(x.h)}</td><td>${res(x.h.other)}</td><td class="num"><b>${im === null ? '…' : Match8.sgn(im)}</b></td></tr>`;
    }).join('');
    modal(redSym(`<h3>Match over</h3>
      <p class="m8big">${Match8.imps(s.total)}</p>
      <p class="m8wlt">Boards won ${s.won}, lost ${s.lost}, tied ${s.tied}${s.pending ? `, ${s.pending} waiting` : ''}</p>
      <table class="reslist"><tr><th>Bd</th><th>You</th><th>Robots</th><th class="num">IMPs</th></tr>${rows}</table>
      <p class="note">Tap a board to see its hand record.</p>
      <div class="row"><button class="btn primary" data-m8new="1">New match</button></div>`));
  },
  restart() {
    const mini = !!(T && T.mini);
    if ($('modalRoot').firstChild) closeModal();
    PracticeModes.pending = { mini, score: 'match8', honours: !!Prefs.pmHon };
    try { startPractice(true); } finally { PracticeModes.pending = null; }
  },
};
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-m8sum], [data-m8new]'); if (!b || !T) return;
    if (b.dataset.m8sum) Match8.summary(); else Match8.restart();
  });
  // ux33: a board's hand record opened from the summary gets "‹ Match" back to it (like History's "‹ History"), so the
  // boards can be looked at one after another. Window capture: app.js opens the record in its own handlers.
  const back = e => {
    if (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ') return;
    if (!(e.target.closest && e.target.closest('#modalRoot [data-m8rec]'))) return;
    setTimeout(() => {
      const box = document.querySelector('#modalRoot .box');
      if (!box || !box.querySelector('#ddBox') || box.querySelector('.m8back')) return;
      const bar = document.createElement('div'); bar.className = 'histbar m8back';
      bar.innerHTML = '<button class="btn small" data-m8sum="1">‹ Match</button>';
      const top = box.querySelector('.mtop'); box.insertBefore(bar, top ? top.nextSibling : box.firstChild);
    }, 0);
  };
  window.addEventListener('click', back, true); window.addEventListener('keydown', back, true);
  // the styles live here, so the feature is one file
  const st = document.createElement('style');
  st.textContent = `.m8{display:flex;gap:3px;margin:10px 0 8px;font-variant-numeric:tabular-nums}
.m8c{flex:1 1 0;min-width:0;display:flex;flex-direction:column;align-items:center;padding:2px 0 3px;border:1px solid var(--line);border-radius:5px;background:var(--panel);color:var(--ink);font:inherit;line-height:1.15}
button.m8c{cursor:pointer}button.m8c:hover{border-color:var(--brass)}
.m8c i{font-style:normal;font-size:11px;color:var(--ink-soft)}.m8c b{font-size:13px;min-height:15px}
.m8c.cur{border-color:var(--brass)}.m8c.tot{flex:1.6 1 0;background:var(--panel-2)}
.m8l{margin:6px 0 2px;font-size:13px}.m8l span{white-space:nowrap}.banner.result .m8l + .row{margin-top:4px}
.m8big{font-size:28px;font-weight:700;margin:2px 0 0;font-variant-numeric:tabular-nums}.m8wlt{margin:2px 0 10px}`;
  document.head.appendChild(st);
}

if (typeof module !== 'undefined') module.exports = { Match8 };
