// ===== Daily deals (feature: daily) =====
// Everyone gets the same 4 boards each UTC day, dealt in the page from the seed 'daily:<date>', played against
// the robots like practice. After each board the result goes to the server (POST /api/daily), which shows the
// matchpoints against everyone else who played it. Without the server (offline) the boards still play.
// Uses the app's globals (T, me, newTable, startBoard, openTable, modal, closeModal, esc, Local, API_BASE...).
const Daily = {
  BOARDS: 4,
  today: () => new Date().toISOString().slice(0, 10),
  saved() {
    const t = Local.get('bt:daily');
    return t && t.daily && t.local && t.seats && t.hands && Array.isArray(t.history) && Array.isArray(t.chat) && t.play ? t : null;
  },
  start() {
    const typed = $('nameInput').value.trim().slice(0, 20);
    if (typed && typed !== me.name) { me.name = typed; saveMe(); }
    const nm = me.name || 'You';
    const s = Daily.saved();
    if (s && s.daily === Daily.today()) {
      s.seats.S = { kind: 'human', id: me.id, name: nm };
      try { openTable(s); return; } catch (e) { console.error(e); }
    }
    const date = Daily.today();
    const t = newTable({ name: 'Daily deals', local: true });
    t.daily = date; t.seed = 'daily:' + date; t.dailyPosted = {};
    t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'human', id: me.id, name: nm }, W: { kind: 'robot' } };
    startBoard(t);
    openTable(t);
  },
  title: t => `Daily deals, board ${Math.min(t.board, Daily.BOARDS)} of ${Daily.BOARDS}`,
  // the result panel: no Next after the last board, and a Leaderboard button
  resultButtons(t, go) {
    const lb = '<button class="btn" data-daily-lb="1">Leaderboard</button>';
    if (t.board >= Daily.BOARDS) return `<p class="note" style="margin:4px 0 0">That's today's ${Daily.BOARDS} boards. New ones at midnight UTC.</p><div class="row">${lb}</div>`;
    return go.replace('</div>', lb + '</div>');
  },
  // Post finished boards that the server hasn't got yet, one after another (retrying now and then while offline).
  // Called on every render of a daily table, on the home screen, and when the browser comes back online: a board
  // finished offline used to wait until the daily table was drawn again with a board finished.
  lastTry: 0, busy: false, pend: {},
  onRender(t) { Daily.flush(t); },
  flush(t) {
    if (!t) t = T && T.daily ? T : Daily.saved();
    if (!t || !t.daily || !Array.isArray(t.history) || Daily.busy || Date.now() - Daily.lastTry < 20000 || navigator.onLine === false) return;
    t.dailyPosted = t.dailyPosted || {};
    const h = t.history.find(x => x.board <= Daily.BOARDS && !x.replayOf && !t.dailyPosted[x.board]);
    if (!h) return;
    Daily.busy = true; Daily.lastTry = Date.now();
    fetch(API_BASE + '/api/daily', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ date: t.daily, board: h.board, secret: me.secret, name: me.name || 'Player', ...Daily.record(h) }),
    }).then(async r => {
      // a claim the server is still checking (one search a request, src/daily.js): post it again at once, a while
      if (r.status === 202) { const k = t.daily + ':' + h.board, n = (Daily.pend[k] || 0) + 1; Daily.pend[k] = n; if (n <= 3 * Daily.CLAIM_STEPS) Daily.lastTry = 0; return; }
      // posted, already there, or refused for good (an old date, a result the server's replay doesn't accept): don't send it again
      // (also on the table on screen: a move made while the post was on its way copied the table without the mark,
      // and the board was posted again; round 27)
      if (r.ok || (r.status >= 400 && r.status < 500 && r.status !== 429)) { for (const x of [t, T]) if (x && x.daily === t.daily && x.id === t.id) (x.dailyPosted = x.dailyPosted || {})[h.board] = true; Daily.lastTry = 0; Daily.keep(t); }
      if (!r.ok && r.status !== 409 && r.status !== 429 && r.status < 500) {
        const e = await r.json().catch(() => ({}));
        toast(`Board ${h.board} was not added to the leaderboard${e.error ? ': ' + e.error : ''}`, 5000);
      }
    }).catch(() => {}).finally(() => { Daily.busy = false; if (!Daily.lastTry) Daily.flush(); }); // then the next unposted board
  },
  // remember what was posted in the saved daily table (savePractice skips a table whose version it has saved)
  keep(t) {
    const s = Local.get('bt:daily');
    if (s && s.id === t.id) { s.dailyPosted = { ...(s.dailyPosted || {}), ...t.dailyPosted }; Local.set('bt:daily', s); }
  },
  // What the server replays (src/worker.js dailyCheck): the calls from the dealer, the cards in order, and for a
  // board that ended in a claim the tricks it gave declarer's side of those left. The server deals the board itself
  // and works out the contract, tricks and score.
  record(h) {
    const rec = { auction: h.auction.map(a => a.call), play: (h.tricks || []).flatMap(tr => tr.cards.map(pc => pc.card)) };
    if (h.contract && rec.play.length < 52) rec.claim = h.declTricks - tricksWon({ tricks: h.tricks || [] }, h.contract).decl;
    return rec;
  },
  // The server's claim check (src/daily.js dailyClaimQuick, dailyClaimStep): N-S may get no more of the remaining
  // tricks than they take double dummy, settled at once or by up to CLAIM_STEPS searches of CLAIM_NODES nodes, one a
  // request, each going on from the one before through a transposition table started empty. The same steps here give
  // the same answer, so at a daily table the robots turn down (and don't make) a claim the server couldn't confirm,
  // and play goes on, instead of the board being refused for the leaderboard afterwards. (Up to 300,000 nodes, as a
  // practice table's claim answer; remembered per position.)
  CLAIM_NODES: 20000, CLAIM_STEPS: 15,
  takesMemo: new Map(), tt: null,
  serverTakes(t, by, n) {
    const left = 13 - completedTricks(t.play).length, ns = sideOf(by) === 'NS' ? n : left - n;
    if (ns <= 0) return true;
    if (ns > left) return false;
    if (claimAccept(t, 'N', ns, 0)) return true;
    const key = [t.daily, t.board, playKey(t), ns].join('|');
    if (Daily.takesMemo.has(key)) return Daily.takesMemo.get(key);
    const T0 = Daily.tt || (Daily.tt = { E: new Int32Array((1 << 16) * 8), mask: (1 << 16) - 1, gen: 0 }); // (js/bots.js clNewTT)
    T0.E.fill(0); T0.gen = 0; // as the server's, started empty
    const st = { T: T0 }, pos = claimPos(t);
    let ok = null;
    for (let i = 0; i < Daily.CLAIM_STEPS && ok === null; i++) ok = claimSolver(pos, 0, Daily.CLAIM_NODES, st).win(ns);
    if (Daily.takesMemo.size >= 32) Daily.takesMemo.clear();
    Daily.takesMemo.set(key, !!ok);
    return !!ok;
  },
  async showLeaderboard(board) {
    const t = T; if (!t || !t.daily) return;
    board = board || Math.min(t.board, Daily.BOARDS);
    let d = null;
    try {
      const r = await fetch(`${API_BASE}/api/daily/${t.daily}?u=${encodeURIComponent(me.id)}`);
      if (r.ok) d = await r.json();
    } catch (e) { /* offline */ }
    if (T !== t) return; // left the table meanwhile
    if (!d) { modal('<h3>Daily deals</h3><p class="note">The leaderboard needs a connection. Your boards still count on this device; results are sent when you\'re back online.</p>'); return; }
    const you = d.overall.find(p => p.you);
    const res = r => r.contract ? `${contractHTML(r.contract)} ${resultText(r.contract, r.declTricks)}` : 'Passed out';
    const b = d.boards[board] || { rows: [], count: 0 };
    const tabs = Array.from({ length: Daily.BOARDS }, (_, i) => `<button class="btn small" data-daily-b="${i + 1}" aria-pressed="${i + 1 === board}">Board ${i + 1}</button>`).join('');
    const m = modal(`<h3>Daily deals, ${esc(t.daily)}</h3>
      <p>${you ? `Your rank: <b>${you.rank}</b> of ${d.players}, ${you.pct}% over ${you.boards} board${you.boards === 1 ? '' : 's'}` : 'Finish a board to get a rank.'}</p>
      <div class="row daily-tabs">${tabs}</div>
      <table class="daily-lb"><thead><tr><th>Name</th><th>Result</th><th>N-S</th><th>MP</th></tr></thead><tbody>
      ${b.rows.map(r => `<tr class="${r.you ? 'you' : ''}"><td>${esc(r.name)}</td><td>${res(r)}</td><td>${sgn(r.score)}</td><td>${r.pct}%</td></tr>`).join('') || '<tr><td colspan="4" class="note">Nobody has played this board yet.</td></tr>'}
      </tbody></table>
      <p class="note">${b.count} played board ${board}. Matchpoints: 2 for each score beaten, 1 for each tie, as a percentage.</p>
      <h3 style="margin-top:12px">Overall</h3>
      <table class="daily-lb"><thead><tr><th>#</th><th>Name</th><th>Boards</th><th>%</th></tr></thead><tbody>
      ${d.overall.slice(0, 20).concat(you && you.rank > 20 ? [you] : []).map(p => `<tr class="${p.you ? 'you' : ''}"><td>${p.rank}</td><td>${esc(p.name)}</td><td>${p.boards}</td><td>${p.pct}%</td></tr>`).join('')}
      </tbody></table>`);
    m.querySelectorAll('[data-daily-b]').forEach(x => x.addEventListener('click', () => { Daily.showLeaderboard(+x.dataset.dailyB); }));
    { const p = m.querySelector('[data-daily-b][aria-pressed="true"]'); if (p) p.focus({ preventScroll: true }); } /* feature: a11y */
  },
  renderHome() {
    Daily.flush();
    const s = Daily.saved(), btn = $('dailyBtn');
    if (!btn) return;
    const cur = s && s.daily === Daily.today() ? s : null;
    btn.textContent = !cur ? 'Daily deals' : cur.phase === 'done' && cur.board >= Daily.BOARDS ? 'Daily deals (done)' : `Daily deals, ${cur.board}\u00a0of\u00a0${Daily.BOARDS}`; // one line on a 375 px phone (with "board" it took two); at 320 px it breaks before the count
  },
};
// robots' claim answers and their own claims (js/table.js resolveRobotClaim and robotClaim call these globals)
if (typeof claimAnswer === 'function') {
  const answer = claimAnswer;
  claimAnswer = (t, by, n, ...a) => answer(t, by, n, ...a) && (!t.daily || Daily.serverTakes(t, by, n));
}
if (typeof robotClaimCount === 'function') {
  const count = robotClaimCount;
  robotClaimCount = (t, seat, ...a) => { const n = count(t, seat, ...a); return n != null && t.daily && !Daily.serverTakes(t, seat, n) ? null : n; };
}
window.addEventListener('online', () => { Daily.lastTry = 0; Daily.flush(); });
document.addEventListener('click', e => {
  if (e.target.closest('#dailyBtn')) Daily.start();
  else if (e.target.closest('[data-daily-lb]')) Daily.showLeaderboard();
});
