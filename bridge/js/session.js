/* feature: session */
// ===== The last practice session, summed up on the home page =====
// A session is the boards finished at the practice table between opening it (Practice with robots, Continue practice,
// New practice) and going home. Back home after two or more boards, a box under the practice buttons says how many
// boards, the IMPs against the robot table (the Results pane's comparison, h.other), and the best and the worst board
// (a deal played again counts once, at its last play), each a link to its hand record (the practice table opens with that record). ✕ dismisses it. A later session of
// two or more boards replaces it; one of a single board clears it; opening the table only to look at a record keeps it.
// Kept in localStorage (bridge-sess), so it is still there after a reload. MiniBridge boards are left out (their
// comparison is the best double-dummy contract, not the robots).
const Sess = {
  KEY: 'bridge-sess',
  cur: null, // { id, from }: this session's table and the first board number it can count
  get() {
    let s = null; try { s = JSON.parse(localStorage.getItem(Sess.KEY) || 'null'); } catch (e) { s = null; }
    const int = v => Number.isInteger(v), line = x => x && int(x.board) && int(x.imps) ? x : null;
    if (!s || s.v !== 1 || !int(s.boards) || !int(s.n) || !int(s.imps)) return null;
    s.best = line(s.best); s.worst = line(s.worst);
    return s;
  },
  put(s) { try { if (s) localStorage.setItem(Sess.KEY, JSON.stringify(s)); else localStorage.removeItem(Sess.KEY); } catch (e) { } },
  // called by openTable (js/app.js) for every table: a practice table not already being counted starts a session
  open(t) {
    if (typeof isPractice !== 'function' || !isPractice(t)) return;
    if (Sess.cur && Sess.cur.id === t.id) return;
    Sess.cur = { id: t.id, from: t.phase === 'done' ? t.board + 1 : t.board };
  },
  // the summary of boards (a table's history entries): null when there is nothing to say
  summary(id, boards) {
    // a deal played again (h.replayOf, feature: resultplus) counts once, at its last play: it was in Best and Worst twice
    const last = new Map(); for (const h of boards) if (!h.mini) { const k = h.replayOf || h.board; last.delete(k); last.set(k, h); }
    boards = [...last.values()];
    if (!boards.length) return null;
    let imps = 0, n = 0, best = null, worst = null;
    for (const h of boards) {
      if (!h.other || typeof h.other.scoreNS !== 'number') continue;
      const im = toImps(h.scoreNS - h.other.scoreNS); imps += im; n++;
      const x = { board: h.board, imps: im, contract: h.contract || null, declTricks: h.declTricks, ...(h.replayOf ? { again: h.replayOf } : {}) };
      if (im > 0 && (!best || im > best.imps)) best = x;
      if (im < 0 && (!worst || im < worst.imps)) worst = x;
    }
    return { v: 1, id, at: Date.now(), boards: boards.length, n, imps, best, worst };
  },
  // called by goHome (js/app.js) before the table is dropped
  leave(t) {
    const c = Sess.cur; Sess.cur = null;
    if (!c) return;
    let src = t && t.id === c.id ? t : null;
    if (!src && typeof savedPractice === 'function') { const s = savedPractice(); if (s && s.id === c.id) src = s; } // e.g. leaving a what-if table opened from practice
    if (!src || !Array.isArray(src.history)) return;
    const boards = src.history.filter(h => h.board >= c.from);
    if (boards.length >= 2) Sess.put(Sess.summary(c.id, boards));
    else if (boards.length === 1) Sess.put(null); // the box would be about an older session
    Sess.render();
  },
  lineHTML(label, x) {
    if (!x) return '';
    const ag = Number.isInteger(x.again) ? ` (board ${x.again} again)` : '';
    const link = Sess.canOpen() ? `<button class="linkbtn" type="button" data-sessrec="${x.board}" aria-label="Board ${x.board}${ag}: hand record">Board ${x.board}${ag}</button>` : `Board ${x.board}${ag}`;
    const c = x.contract, ok = !c || (/^[1-7]$/.test(c.level) && 'SHDCN'.includes(c.strain) && SEATS.includes(c.declarer) && [0, 1, 2].includes(c.doubled || 0) && Number.isInteger(x.declTricks)); // (kept in localStorage: drawn only when well formed)
    return `<li><span class="sess-k">${label}:</span> ${link}${ok ? ` <span class="sess-r">${resShort({ contract: c, declTricks: x.declTricks })}</span>` : ''}, ${sgn(x.imps)} IMP${Math.abs(x.imps) === 1 ? '' : 's'}</li>`;
  },
  canOpen() { const s = Sess.get(), t = typeof savedPracticeLive === 'function' ? savedPracticeLive() : null; return !!(s && t && t.id === s.id); },
  html(s) {
    const head = `${s.boards} board${s.boards === 1 ? '' : 's'}${s.n ? `, ${sgn(s.imps)} IMP${Math.abs(s.imps) === 1 ? '' : 's'} against the robots` : ''}`;
    const list = Sess.lineHTML('Best', s.best) + Sess.lineHTML('Worst', s.worst);
    return redSym(`<div class="sess-h"><p><b>Last session:</b> ${head}.</p><button class="btn small mclose" type="button" data-sessx="1" aria-label="Dismiss the last session's summary">✕</button></div>${list ? `<ul>${list}</ul>` : ''}`);
  },
  render() {
    const box = document.getElementById('sessBox'); if (!box) return;
    const s = Sess.get();
    box.classList.toggle('hidden', !s);
    box.innerHTML = s ? Sess.html(s) : '';
  },
  openRecord(board) {
    if (!Sess.canOpen()) { Sess.render(); return; }
    startPractice(false);
    const i = T && T.history ? T.history.findIndex(h => h.board === board) : -1;
    if (i >= 0) showRecord(i); else toast('That board is no longer kept at the practice table.');
  },
};
document.addEventListener('click', e => {
  const r = e.target.closest('[data-sessrec]'); if (r) { Sess.openRecord(+r.dataset.sessrec); return; }
  if (e.target.closest('[data-sessx]')) { Sess.put(null); Sess.render(); const b = document.getElementById('practiceBtn'); if (b) b.focus(); }
});
Sess.render();
