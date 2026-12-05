// ======================= Skip a deal in practice (feature: skip) =======================
// More > Skip deal ends the current practice board without a result and deals the next one, like
// Funbridge's "Next deal". Nothing is added to the history, so Results and History/stats (js/stats.js,
// which saves only boards that reach phase 'done') never see it. Loaded before js/render.js and js/app.js; uses their helpers at run time.

const Skip = {
  ok: t => !!(t && t.local && !t.daily && !t.challenge /* feature: challenge */ && !t.whatIf /* feature: playfrom */ && (t.phase === 'auction' || t.phase === 'play')
    && !(typeof Match8 !== 'undefined' && Match8.on(t) && !t.m8.done) /* feature: match8: every deal of a match counts, so its board numbers stay the match's */),
  render(t) { const b = document.getElementById('skipBtn'); if (b) b.classList.toggle('hidden', !Skip.ok(t)); },
  go() {
    if (!Skip.ok(T)) return;
    if (T.phase === 'play' && !confirm('Skip this deal? It will not be scored.')) return;
    const board = T.board;
    selCard = null;
    act(s => {
      if (!Skip.ok(s) || s.board !== board) return false;
      sysMsg(s, `Board ${s.board} skipped`);
      startBoard(s);
    });
  },
};
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('#skipBtn')) Skip.go(); });
