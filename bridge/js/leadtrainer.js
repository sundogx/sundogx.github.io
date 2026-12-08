// ===== Opening-lead practice (feature: leadtrainer) =====
// Like BridgeTricks' Lead Trainer: a deal where the opponents declare and you, South, are on lead. The robots bid all
// four hands (botCall), the auction is shown with every call explained, and you pick a card. Then every card in your
// hand (equal cards together) is rated on ~100-200 layouts of the unseen hands consistent with the auction, the way
// the robots' own lead is chosen (js/leads.js leadSample: ddView/leadView limits, solved by DDS in js/dds-worker.js):
// the defenders' average tricks, how often it sets the contract, and its cost against the best card. "Play it out"
// carries on from your lead as a normal practice board. A streak and accuracy counter is kept in localStorage.
// Self-contained: its own screen, built on first use. Loaded before app.js; uses app.js / analysis.js helpers at run time.
const LT = {
  on: false, board: 0, hands: null, dealer: 'N', vul: 'None', auction: [], contract: null, pick: null,
  phase: 'idle', // 'dealing', 'lead' (your choice), 'eval' (solving), 'done'
  res: null, actual: null, t0: 0, ms: 0, err: null, scored: false, gen: 0,
  ws: [], n: 0, wait: new Map(), timer: null, prog: null,
  dw: null, dwFail: false, dwait: new Map(), pre: null, want: null, // the dealing worker (perf12)
  // layouts wanted, soft time budget (each worker stops before a solve that would end past it) and hard stop.
  // A lead solve (13 cards each) is slow: ~70-680 ms per layout on a desktop core, heavy tail, so on a slow phone
  // the budget, not K, decides how many layouts are used (see README).
  K: 200, BUDGET_MS: 11000, HARD_MS: 14500, MIN: 12,
  kind: 'any',
};
try { LT.kind = localStorage.getItem('bridge-lt-kind') || 'any'; } catch (e) { }
const LT_KINDS = [['any', 'Any contract'], ['game', 'Games and slams'], ['nt', 'Notrump'], ['suit', 'Suit contracts']];
const ltEl = id => document.getElementById(id);
const ltStats = () => { // numbers only: a damaged entry must not turn the counter into NaN
  const v = (typeof Local !== 'undefined' && Local.get('bridge-lt')) || {}, st = {};
  for (const k of ['n', 'good', 'streak', 'bestStreak', 'cost']) st[k] = Number.isFinite(+v[k]) ? +v[k] : 0;
  return st;
};

function ltBuild() {
  if (ltEl('leadTrainer')) return;
  const s = document.createElement('section');
  s.id = 'leadTrainer'; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt">Lead practice</span><span class="code" id="ltScore"></span>
    <select id="ltKind" aria-label="Contracts">${LT_KINDS.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select>
    <button class="btn small" id="ltLeave">Leave</button></div>
    <div class="bp-wrap"><div class="bp-main"><div id="ltInfo" class="note"></div><div id="ltHand" class="lt-hand"></div>
    <div id="ltResult" aria-live="polite"></div></div><div class="bp-side" id="ltAuction"></div></div>`;
  ltEl('tableView').after(s);
  s.addEventListener('click', ltClick);
  ltEl('ltKind').addEventListener('change', e => {
    LT.kind = e.target.value; try { localStorage.setItem('bridge-lt-kind', LT.kind); } catch (er) { }
    if (LT.phase === 'lead') ltNext(); // not chosen yet: deal one of the new kind
  });
}
function startLeadTrainer() {
  if (typeof T !== 'undefined' && T) { if (T.local) flushPractice(); goHome(); } // from a practice table's More menu
  if (typeof BP !== 'undefined' && BP.on) leaveBidPractice();
  ltBuild();
  LT.on = true;
  if (typeof leaveModals === 'function') leaveModals();
  ltEl('home').classList.add('hidden'); ltEl('tableView').classList.add('hidden'); ltEl('leadTrainer').classList.remove('hidden');
  ltEl('ltKind').value = LT.kind;
  clearInterval(lobbyTimer);
  for (const w of ltWorkers()) try { w.postMessage({ warm: true }); } catch (e) { } // solver ready by the time you lead
  ltNext();
}
// toHome false: another screen (the practice table) takes over
function leaveLeadTrainer(toHome = true) {
  LT.on = false; LT.gen++; ltStop(); ltClose(); ltDealDrop();
  const s = ltEl('leadTrainer'); if (s) s.classList.add('hidden');
  if (!toHome) return;
  ltEl('home').classList.remove('hidden');
  { const b = ltEl('leadTrainerBtn'); if (b) b.focus({ preventScroll: true }); }
  if (typeof loadLobby === 'function') { loadLobby(); clearInterval(lobbyTimer); lobbyTimer = setInterval(() => { if (!document.hidden) loadLobby(); }, 30000); }
}

// ---- The deal: robots bid all four hands until East declares (South on lead) a contract of the chosen kind ----
function ltAuction(hands, dealer, vul) {
  const a = [];
  while (!auctionOver(a)) {
    const s = auctionTurn(dealer, a), r = botCall(hands[s], s, dealer, a, vul);
    a.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
  }
  return a;
}
function ltWanted(c, kind) {
  if (!c || c.declarer !== 'E') return false;
  if (kind === 'game') return c.strain === 'N' ? c.level >= 3 : (c.strain === 'S' || c.strain === 'H') ? c.level >= 4 : c.level >= 5;
  if (kind === 'nt') return c.strain === 'N';
  if (kind === 'suit') return c.strain !== 'N';
  return true;
}
// One deal of the kind wanted, or null when none turned up before `end` (Date.now()). Also run by js/ltdeal-worker.js.
// A rare kind (notrump games...) that doesn't turn up within 3 s of t0: take any contract East declares.
function ltSearch(kind, t0, end) {
  while (Date.now() < end) {
    const board = 1 + Math.floor(Math.random() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal();
    const auction = ltAuction(hands, dealer, vul), c = finalContract(auction);
    if (ltWanted(c, kind) || (Date.now() - t0 > 3000 && ltWanted(c, 'any'))) return { board, dealer, vul, hands, auction, contract: c };
  }
  return null;
}
// Without the worker: deals here in slices of ~40 ms so the page stays responsive (about 1 deal in 4 has East declaring).
function ltFind(kind, gen, done) {
  const t0 = Date.now(), slice = () => {
    if (gen !== LT.gen) return;
    const d = ltSearch(kind, t0, Date.now() + 40);
    if (d) done(d); else setTimeout(slice, 0);
  };
  slice();
}
// The deals come from a worker of its own (js/ltdeal-worker.js, the same ltSearch), one ahead: while you think about
// your lead the next deal of the same kind is found, so Next shows it at once. Without workers (or after a worker
// error) ltFind deals here as before. /* feature: perf12 */
function ltDealWorker() {
  if (LT.dw || LT.dwFail || typeof Worker === 'undefined') return LT.dw;
  let w;
  try { w = LT.dw = new Worker('js/ltdeal-worker.js'); } catch (e) { LT.dwFail = true; return null; }
  // a worker already dropped (Leave, then back within a moment) must not touch the new one
  w.onmessage = e => { if (LT.dw !== w) return; const f = LT.dwait.get(e.data.k); if (f) { LT.dwait.delete(e.data.k); f(e.data.d); } };
  w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (LT.dw !== w) return; LT.dwFail = true; ltDealDrop(true); };
  return w;
}
// a deal asked of the worker: { kind, d (once found), cb (wants it now), gen } or null without the worker
function ltAsk(kind) {
  const w = ltDealWorker(); if (!w) return null;
  const p = { kind, d: null, cb: null, gen: 0 }, k = ++LT.n;
  LT.dwait.set(k, d => {
    if (LT.want === p) LT.want = null;
    if (!d) { if (p.cb) ltFind(kind, p.gen, p.cb); return; } // the worker failed: deal here
    if (p.cb) p.cb(d); else p.d = d;
  });
  try { w.postMessage({ k, kind }); } catch (e) { LT.dwait.delete(k); LT.dwFail = true; return null; }
  return p;
}
// The worker also explains the auction's calls and the page puts them in callDescriptions' cache (js/render.js) under the
// same key, so the auction box is drawn without working them out here (~50 ms at 6x CPU the first time on the page).
// ltDescKey and ltCallDescs are callDescriptions' key and body (js/render.js; keep the two the same, or have render.js call
// these). tests/ltdeal.pw.mjs checks the worker's explanations equal callDescriptions'.
const ltDescKey = (auction, vul) => (vul || '') + '|' + auction.map(a => a.by + a.call).join(' ');
function ltCallDescs(auction, vul) {
  let r = auction.map(() => ({ text: null, alert: null }));
  try {
    auction = auction.map(({ by, call }) => ({ by, call })); // system readings only, as callDescriptions: not a robot's own alert (a judgement double)
    const metas = auctionMetas(auction, vul);
    r = auction.map((a, i) => ({ text: describeCall(auction, i, vul, metas), alert: (metas[i] && metas[i].alert) || null }));
  } catch (e) { /* no explanations rather than no auction */ }
  return r;
}
function ltDescsIn(auction, vul, descs) {
  if (!Array.isArray(descs) || descs.length !== auction.length || typeof callDescCache === 'undefined') return;
  const key = ltDescKey(auction, vul);
  if (callDescCache.has(key)) return;
  if (callDescCache.size > 40) callDescCache.delete(callDescCache.keys().next().value);
  callDescCache.set(key, descs);
}
// focus once the deal is painted (focusing at once forces the layout inside this task: 20-40 ms at 4-6x CPU, first time)
function ltFocusSoon() {
  const gen = LT.gen, go = () => { const a = document.activeElement; if (gen === LT.gen && LT.phase === 'lead' && (!a || a === document.body || ltEl('leadTrainer').contains(a))) ltFocus(); };
  if (typeof requestAnimationFrame === 'function' && !document.hidden) requestAnimationFrame(() => setTimeout(go, 0)); else go();
}
// the worker goes when the screen closes (or fails: what it still owed is dealt here)
function ltDealDrop(failed) {
  const fs = [...LT.dwait.values()]; LT.dwait.clear(); LT.pre = LT.want = null;
  if (LT.dw) { const w = LT.dw; LT.dw = null; w.onmessage = null; w.onerror = e => e.preventDefault(); /* a load error after the drop (importScripts cut off by terminate) is not an uncaught page error (round 25) */ try { w.terminate(); } catch (e) { } }
  if (failed) for (const f of fs) f(null);
}
function ltNext() {
  ltStop();
  const gen = ++LT.gen, kind = LT.kind;
  Object.assign(LT, { phase: 'dealing', pick: null, res: null, actual: null, err: null, scored: false });
  const show = ({ descs, ...d }) => {
    if (gen !== LT.gen) return;
    ltDescsIn(d.auction, d.vul, descs);
    Object.assign(LT, d, { phase: 'lead' }); ltRender(); ltFocusSoon();
    if (!LT.pre && LT.on) LT.pre = ltAsk(kind); // the next one, found while you choose
  };
  // the deal found ahead, or the one still being looked for, if of this kind; else ask for one
  let p = LT.pre && LT.pre.kind === kind ? LT.pre : LT.want && LT.want.kind === kind ? LT.want : null;
  LT.pre = LT.want = null;
  if (p && p.d) { show(p.d); return; }
  ltRender();
  p = p || ltAsk(kind);
  if (!p) { ltFind(kind, gen, show); return; }
  p.cb = show; p.gen = gen; LT.want = p;
}

// ---- Workers: the page's DDS worker (js/dds-worker.js leadSamples), kept while this screen is open ----
function ltWorkers() {
  const want = Math.max(1, Math.min(4, ddCores() - 1));
  while (LT.ws.length < want) {
    const w = ddNewWorker();
    w.onmessage = e => { const f = LT.wait.get(e.data.k); if (f) f(e.data); };
    w.onerror = () => { LT.ws = LT.ws.filter(x => x !== w); try { w.terminate(); } catch (e) { } for (const f of w.ltJobs || []) f({ error: 'worker failed' }); };
    LT.ws.push(w);
  }
  return LT.ws;
}
function ltClose() { for (const w of LT.ws) try { w.terminate(); } catch (e) { } LT.ws = []; LT.wait.clear(); }
function ltStop() { clearTimeout(LT.timer); clearInterval(LT.prog); LT.timer = LT.prog = null; if (LT.wait.size) ltClose(); }

// The robots' view of the lead (ddView + leadView: auction limits for the sampler) from South's seat.
function ltTable() { return { hands: LT.hands, auction: LT.auction, contract: LT.contract, vul: LT.vul, play: { tricks: [] } }; }
// Solves the layouts in all workers at once; resolves { results: [{card: defenders' tricks}], actual: {card: tricks} | null }.
function ltEvaluate(gen) {
  let ws;
  try { ws = ltWorkers(); } catch (e) { return Promise.reject(e); }
  if (!ws.length) return Promise.reject(new Error('no workers'));
  const view = ddView(ltTable(), 'S');
  const full = { ...view, known: structuredClone(LT.hands) }; // the real deal, every hand known: one layout
  const per = Math.ceil(LT.K / ws.length), got = [];
  let actual = null;
  const job = (w, msg, onResult) => new Promise(res => {
    const k = ++LT.n;
    const end = () => { LT.wait.delete(k); w.ltJobs = (w.ltJobs || []).filter(f => f !== fin); res(); };
    const fin = m => { if (m.result) onResult(m.result); else if (m.results || m.error) end(); };
    w.ltJobs = (w.ltJobs || []).concat(fin);
    LT.wait.set(k, fin);
    try { w.postMessage({ k, ...msg }); } catch (e) { end(); }
  });
  const parts = ws.map(w => job(w, { leadSamples: view, opts: { k: per, minK: 2, ms: LT.BUDGET_MS } }, r => { got.push(r); }));
  parts.push(job(ws[0], { leadSamples: full, opts: { k: 1, minK: 1 } }, r => { actual = r; }));
  LT.got = got;
  const all = Promise.all(parts);
  // a solve that runs far past the budget (the slowest layouts take seconds): keep what has arrived
  const hard = new Promise(res => { LT.timer = setTimeout(res, LT.HARD_MS); });
  return Promise.race([all, hard]).then(() => {
    clearTimeout(LT.timer);
    if (LT.wait.size) ltClose(); // late workers are still solving: drop them (made afresh for the next board)
    return { results: got.slice(), actual };
  });
}
function ltChoose(card) {
  if (LT.phase !== 'lead' || !LT.hands.S.includes(card)) return;
  LT.pick = card; LT.phase = 'eval'; LT.t0 = performance.now();
  const gen = LT.gen;
  ltRender();
  LT.prog = setInterval(ltProgress, 200);
  ltEvaluate(gen).then(r => {
    if (gen !== LT.gen) return;
    LT.ms = performance.now() - LT.t0;
    LT.res = r.results; LT.actual = r.actual;
    if (LT.res.length < LT.MIN) LT.err = 'Too few layouts could be solved in time.';
  }, e => { if (gen === LT.gen) LT.err = 'The double-dummy solver isn\'t available in this browser.'; })
    .then(() => { if (gen !== LT.gen) return; clearInterval(LT.prog); LT.prog = null; LT.phase = 'done'; ltRender(); ltFocus(); });
}
function ltProgress() {
  const bar = ltEl('ltBar'); if (!bar || LT.phase !== 'eval') return;
  const n = LT.got ? LT.got.length : 0, t = performance.now() - LT.t0;
  const f = Math.min(1, Math.max(n / LT.K, t / LT.BUDGET_MS));
  bar.style.transform = `scaleX(${Math.round(f * 100) / 100})`;
  const tx = ltEl('ltBarText'); if (tx) tx.textContent = `${n} layout${n === 1 ? '' : 's'} solved`;
}

// ---- Scoring the leads ----
// Groups of South's cards that are equal whatever the layout: a run of adjacent ranks in one suit.
function ltGroups(hand) {
  const out = [];
  for (const s of UI_SUITS) {
    const cs = hand.filter(c => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));
    let cur = null;
    for (const c of cs) {
      if (cur && rankOf(cur[cur.length - 1]) - rankOf(c) === 1) cur.push(c);
      else out.push(cur = [c]);
    }
  }
  return out;
}
// One row per group: average defenders' tricks, how often the contract goes down, cost against the best group.
function ltRows(results, hand, contract, actual) {
  const need = 8 - contract.level; // defenders' tricks that set it
  const ok = results.filter(r => r && hand.every(c => c in r));
  const rows = ltGroups(hand).map(g => {
    const c = g[0];
    let tk = 0, set = 0;
    for (const r of ok) { tk += r[c]; if (r[c] >= need) set++; }
    return { cards: g, tricks: ok.length ? tk / ok.length : 0, set: ok.length ? set / ok.length : 0, actual: actual && c in actual ? actual[c] : null };
  });
  const best = Math.max(...rows.map(r => r.tricks));
  rows.forEach(r => { r.cost = best - r.tricks; r.best = r.cost < 0.005; });
  rows.sort((a, b) => b.tricks - a.tricks || b.set - a.set);
  return { rows, n: ok.length, need };
}
const LT_GOOD = 0.05; // within this many tricks of the best card counts as the best lead (sampling noise)
function ltScore(rows) {
  if (LT.scored) return;
  LT.scored = true;
  const mine = rows.find(r => r.cards.includes(LT.pick));
  const st = ltStats(), good = mine.cost < LT_GOOD;
  st.n++; st.cost += mine.cost;
  if (good) { st.good++; st.streak++; st.bestStreak = Math.max(st.bestStreak, st.streak); } else st.streak = 0;
  Local.set('bridge-lt', st);
  if (typeof progLog === 'function') progLog('lead', good); // feature: progress
}

// ---- Drawing ----
const ltGroupHTML = g => `<span class="${isRed(suitOf(g[0])) ? 'red ' : ''}s-${suitOf(g[0])}">${SYM[suitOf(g[0])]}</span>${g.map(c => rankLabel(c[1])).join('')}`;
const ltCardHTML = c => ltGroupHTML([c]);
function ltRenderScore() {
  const st = ltStats(), el = ltEl('ltScore'); if (!el) return;
  el.textContent = st.n ? `Streak ${st.streak} · best lead ${st.good} of ${st.n} (${Math.round(100 * st.good / st.n)}%) · ${(st.cost / st.n).toFixed(2)} tricks lost a lead` : '';
}
function ltRender() {
  ltRenderScore();
  const info = ltEl('ltInfo'), hand = ltEl('ltHand'), box = ltEl('ltResult'), auc = ltEl('ltAuction');
  // while dealing, keep the old auction's space: phones show it above the hand, which jumped up and back down (round 25, as defence ux6)
  if (LT.phase === 'dealing' || !LT.hands) { info.textContent = 'Dealing…'; hand.innerHTML = ''; box.innerHTML = ''; const aucH = auc.firstChild || auc.style.minHeight ? auc.offsetHeight : 0; /* perf28: an empty auction box with no height held is 0 px high (phone and desktop): no forced layout on a screen's first open */ auc.style.minHeight = aucH ? auc.getBoundingClientRect().height + 'px' : ''; /* exact: offsetHeight rounds, a 1 px jump (round 25) */ auc.innerHTML = ''; return; }
  auc.style.minHeight = '';
  info.innerHTML = `Board ${LT.board}. Dealer ${SEAT_NAME[LT.dealer]}, ${vulText(LT.vul)}. You are South, on lead against ${contractHTML(LT.contract)}.`;
  const can = LT.phase === 'lead';
  hand.innerHTML = rowsHTML(LT.hands.S, can ? LT.hands.S : [], 'S') + `<div class="note">${hcp(LT.hands.S)} HCP${can ? ' · choose your lead' : ''}</div>`;
  if (!can && LT.pick) { // outline the card you led
    const row = hand.querySelector(`.r .s.s-${suitOf(LT.pick)}`), rk = row && [...row.closest('.r').querySelectorAll('.rk')].find(x => x.textContent === rankLabel(LT.pick[1]));
    if (rk) rk.classList.add('lt-pick');
  }
  const view = { seats: { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } }, auction: LT.auction, phase: 'done' };
  auc.innerHTML = auctionGridHTML(view, LT.auction.slice(), LT.dealer, LT.vul, 'S'); // a copy: every call explained
  if (LT.phase === 'lead') box.innerHTML = '';
  else if (LT.phase === 'eval') box.innerHTML = `<p>You lead ${ltCardHTML(LT.pick)}. Solving layouts that fit the auction…</p>
    <div class="lt-prog" role="progressbar" aria-label="Analysis"><div id="ltBar"></div></div><p class="note" id="ltBarText"></p>`;
  else box.innerHTML = ltResultHTML();
  if (LT.phase === 'eval') ltProgress();
}
function ltResultHTML() {
  const btns = `<div class="row"><button class="btn primary" data-ltnext="1">Next</button><button class="btn" data-ltplay="1">Play it out</button></div>`;
  if (LT.err && !(LT.res && LT.res.length)) return `<p class="note">${esc(LT.err)}</p>${btns}`;
  const { rows, n, need } = ltRows(LT.res, LT.hands.S, LT.contract, LT.actual);
  if (!n) return `<p class="note">${esc(LT.err || 'No layouts were solved.')}</p>${btns}`;
  ltScore(rows);
  ltRenderScore();
  const mine = rows.find(r => r.cards.includes(LT.pick)), best = rows.filter(r => r.best);
  const pct = v => Math.round(v * 100) + '%';
  const head = mine.best
    ? `<p><b>${ltCardHTML(LT.pick)} is the best lead</b>: ${mine.tricks.toFixed(2)} tricks on average, sets the contract ${pct(mine.set)} of the time.</p>`
    : `<p>${ltCardHTML(LT.pick)}: ${mine.tricks.toFixed(2)} tricks, sets ${pct(mine.set)}. Best: ${best.map(r => ltGroupHTML(r.cards)).join(', ')}, ${best[0].tricks.toFixed(2)} tricks, sets ${pct(best[0].set)}. <b>Cost ${mine.cost.toFixed(2)} tricks</b>${mine.cost < LT_GOOD ? ' (about the same)' : ''}.</p>`;
  const act = LT.actual ? `<th title="Double dummy, on the real deal">This deal</th>` : '';
  const body = rows.map(r => `<tr class="${r.cards.includes(LT.pick) ? 'lt-you' : ''} ${r.best ? 'lt-best' : ''}"><td>${ltGroupHTML(r.cards)}</td><td>${r.tricks.toFixed(2)}</td><td>${pct(r.set)}</td><td>${r.best ? '' : '−' + r.cost.toFixed(2)}</td>${LT.actual ? `<td>${r.actual == null ? '' : r.actual + (r.actual >= need ? ' ✓' : '')}</td>` : ''}</tr>`).join('');
  return `<div class="bp-res">${head}
    <table class="bp-cmp lt-tab"><tr><th>Lead</th><th>Tricks</th><th>Sets</th><th>Cost</th>${act}</tr>${body}</table>
    <p class="note">Defenders' tricks double dummy, on ${n} layouts of the other hands that fit the auction (${(LT.ms / 1000).toFixed(1)} s). Your lead is outlined, the best in bold. ${need} trick${need === 1 ? '' : 's'} set${need === 1 ? 's' : ''} ${contractHTML(LT.contract)}${LT.actual ? '; ✓ marks the leads that set it on the real deal' : ''}.</p>
    <details class="lt-deal"><summary>The deal</summary>${ltDiagramHTML()}</details>
    ${btns}</div>`;
}
function ltDiagramHTML() {
  const h = s => `<div><div class="lbl">${SEAT_NAME[s]}</div>${rowsHTML(LT.hands[s])}</div>`;
  return `<div class="diagram"><div></div>${h('N')}<div></div>${h('W')}<div class="lbl">${contractHTML(LT.contract)}</div>${h('E')}<div></div>${h('S')}<div></div></div>`;
}
function ltFocus() {
  const b = ltEl('leadTrainer') && ltEl('leadTrainer').querySelector(LT.phase === 'done' ? '[data-ltnext]' : '#ltHand .rk.play');
  if (b) b.focus({ preventScroll: true });
}

// ---- Play it out: a practice board from your lead ----
function ltPlayOut() {
  if (LT.phase !== 'done' || !LT.pick) return;
  const t = newTable({ name: 'Practice', local: true });
  t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'human', id: me.id, name: me.name || 'You' }, W: { kind: 'robot' } };
  t.board = LT.board - 1;
  startBoard(t, { dealer: LT.dealer, vul: LT.vul, hands: structuredClone(LT.hands) });
  t.replayOf = null; t.oneOff = true; // a table of its own: never saved over your practice table
  t.auction = LT.auction.map(a => ({ ...a }));
  t.contract = finalContract(t.auction); t.phase = 'play';
  A.card(t, 'S', LT.pick);
  leaveLeadTrainer(false);
  openTable(t);
}

function ltClick(e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'ltLeave') leaveLeadTrainer();
  else if (d.play) ltChoose(d.play);
  else if (d.ltnext) { ltNext(); }
  else if (d.ltplay) ltPlayOut();
  else if (d.alert) { if (ltEl('explainPop')) hideExplain(); else showExplain(b, d.alert); }
  else return;
  e.stopPropagation();
}
if (typeof document !== 'undefined') { // not in js/ltdeal-worker.js
document.addEventListener('keydown', e => { // N for the next deal once the analysis is shown; Escape leaves (as the other practice screens, round 25)
  if (LT.on && e.key === 'Escape' && !(ltEl('modalRoot') && ltEl('modalRoot').firstChild)) { if (ltEl('explainPop')) hideExplain(); else leaveLeadTrainer(); return; }
  if (!LT.on || LT.phase !== 'done' || e.ctrlKey || e.metaKey || e.altKey || /input|textarea|select/i.test(e.target.tagName || '')) return;
  if (e.key === 'n' || e.key === 'N') { e.preventDefault(); ltNext(); }
}, true); // capture: this file now loads after app.js (perf15 loader), and its Escape must still see an open window before app.js closes it
document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-leadtrainer]')) startLeadTrainer(); });
}
// the practice table's More menu offers it at practice tables only
const LeadTrainer = { render(t) { const b = ltEl('ltMoreBtn'); if (b) b.classList.toggle('hidden', !(t && t.local)); } };
if (typeof document !== 'undefined' && typeof T !== 'undefined') LeadTrainer.render(T); // loaded after the first render: show the More menu's button at a practice table already open
