// ======================= Double-dummy analysis, par and hand-record export =======================
// The solver runs in background workers (js/dds-worker.js); results are cached by deal.
// Loaded before js/render.js and js/app.js; uses their helpers at run time.

const DD = { cache: new Map(), queue: [], workers: [], failed: false };
const handsKey = h => SEATS.map(s => h[s].join('')).join('|');
function ddEntry(h) { return DD.cache.get(handsKey(h)); }

// Prepare the ordinary practice result during play. The synchronous comparison still covers a board
// that ends early, an unavailable worker, or an action running with simulation overrides.
let practiceComparison = null;
function practiceComparisonId(t) {
  return [t.id, t.board, t.boardStart, t.dealer, t.vul].join('|');
}
function comparisonOverrides() {
  return globalThis.BID_OFF || globalThis.BID_K || globalThis.BID_SIDES || globalThis.BID_PENLOG || globalThis.BID_DEBUG ||
    globalThis.BOT_OFF || globalThis.BOT_EXP;
}
function clearPracticeComparison() {
  practiceComparison?.stop?.();
  practiceComparison = null;
}
function preparePracticeComparison(t) {
  // Start after the opening trick so the comparison cannot compete with lead sampling.
  if (!isPractice(t) || t.phase !== 'play' || t.play.tricks[0]?.cards.length !== 4 || t.mini || comparisonOverrides()) return;
  const id = practiceComparisonId(t);
  if (practiceComparison?.id === id) return;
  clearPracticeComparison();
  const entry = practiceComparison = { id, hands: handsKey(t.hands), result: null };
  try {
    const w = new Worker('js/compare-worker.js');
    const timer = setTimeout(() => entry.stop?.(), 5000);
    entry.stop = () => { clearTimeout(timer); w.terminate(); entry.stop = null; };
    w.onmessage = e => {
      if (practiceComparison === entry) entry.result = e.data;
      entry.stop?.();
    };
    w.addEventListener('error', e => { e.preventDefault(); entry.stop?.(); });
    w.postMessage({ hands: t.hands, dealer: t.dealer, vul: t.vul });
  } catch (err) { entry.stop?.(); }
}
function readyPracticeComparison(t) {
  if (!practiceComparison?.result || practiceComparison.id !== practiceComparisonId(t) || comparisonOverrides() ||
      practiceComparison.hands !== handsKey(t.hands)) return null;
  return practiceComparison.result;
}

// Queue one job per strain; the contract's strain (if known) goes first.
function requestDD(h, urgent, firstStrain) {
  if (DD.failed && Date.now() - (DD.failedAt || 0) > 120e3) ddRetry();
  if (!h || DD.failed) return;
  const k = handsKey(h);
  let en = DD.cache.get(k);
  if (!en) {
    en = { table: { N: {}, E: {}, S: {}, W: {} }, done: false, strainsDone: 0, queued: true };
    DD.cache.set(k, en);
    const jobs = ['N', 'S', 'H', 'D', 'C'].map(st => ({ k, h, st }));
    if (urgent) DD.queue.unshift(...jobs); else DD.queue.push(...jobs);
  }
  if (firstStrain) {
    const i = DD.queue.findIndex(j => j.k === k && j.st === firstStrain);
    if (i > 0) DD.queue.unshift(DD.queue.splice(i, 1)[0]);
  }
  if (urgent) { // move this board's remaining jobs ahead of other boards
    const mine = DD.queue.filter(j => j.k === k), rest = DD.queue.filter(j => j.k !== k);
    DD.queue = mine.concat(rest);
  }
  pumpDD();
}
// Every solver worker gets the WebAssembly module compiled once by the page (it compiles its own if that fails).
let ddWasmP = null;
function ddWasm() {
  if (!ddWasmP) ddWasmP = (async () => {
    const r = await fetch('js/wasm/compiled.wasm'); if (!r.ok) throw new Error('solver not found');
    return WebAssembly.compileStreaming && /wasm/.test(r.headers.get('content-type') || '') ? WebAssembly.compileStreaming(r) : WebAssembly.compile(await r.arrayBuffer());
  })().catch(e => { ddWasmP = null; return null; });
  return ddWasmP;
}
/* feature: perf */ // Send the page's compiled solver first and hold the worker's other messages until it is ready
// (or has failed), so a warm-up or job that arrives early doesn't make the worker fetch and compile its own copy.
function ddGiveWasm(w) {
  const post = w.postMessage.bind(w);
  const ready = ddWasm().then(mod => { if (mod) try { post({ wasm: mod }); } catch (e) { } }, () => { });
  w.postMessage = (m, t) => { ready.then(() => { try { post(m, t); } catch (e) { if (w.onerror) w.onerror(e); } }); };
}
function ddNewWorker() {
  const w = new Worker('js/dds-worker.js');
  w.addEventListener('error', e => e.preventDefault()); // handled by each pool's onerror, not an uncaught page error /* feature: stab3 */
  ddGiveWasm(w);
  return w;
}
const ddKill = w => { try { w.terminate(); } catch (e) { } }; // (a worker already gone, or none)
const sgn = v => (v > 0 ? '+' : '') + v; // a score or IMPs with its sign
const ddCores = () => (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) || 2;
// Hand-record analysis waits while a robot is thinking (RobotDD, LeadDD below), so it doesn't slow the robot down.
const ddRobotBusy = () => RobotDD.wait.size > 0 || LeadDD.wait.size > 0;
function makeWorker() {
  const w = ddNewWorker();
  w.job = null;
  w.onmessage = e => {
    const m = e.data, en = DD.cache.get(m.k);
    if (m.done) { w.job = null; DD.badRun = 0; if (en) { en.strainsDone++; if (en.strainsDone === 5) { en.done = true; ddVersion++; } } pumpDD(); }
    else if (en) en.table[m.decl][m.st] = m.v;
    if (en) onDDUpdate(m.k);
  };
  w.onerror = () => { // drop this worker, retry its job once on a new one, and give up only if that fails too
    const j = w.job; w.job = null;
    ddKill(w);
    DD.workers = DD.workers.filter(x => x !== w);
    const jf = j && DD.cache.get(j.k);
    if (jf && jf.failed) pumpDD(); // its deal already failed on another worker: drop it, don't count it again
    else if (j && !j.retried) { j.retried = true; DD.queue.unshift(j); pumpDD(); } else if (j) ddDealFail(j.k); else ddFail();
  };
  return w;
}
// qa31: a job that fails twice fails its deal only (DDS can't do some deals), so other boards are still analysed; three
// deals failing in a row with nothing solved between them means the solver itself is broken: ddFail
function ddDealFail(k) {
  const en0 = DD.cache.get(k); if (en0 && en0.failed) { pumpDD(); return; } // one deal counts once (several workers)
  DD.badRun = (DD.badRun || 0) + 1;
  if (DD.badRun >= 3) { ddFail(); return; }
  if (en0) { en0.failed = true; ddVersion++; } // kept, so it isn't queued again
  DD.queue = DD.queue.filter(x => x.k !== k);
  onDDUpdate(k); pumpDD();
}
function ddFail() { // give up for now; try again when the connection returns or after two minutes
  DD.failed = true; DD.failedAt = Date.now();
  ddDropWorkers(); // don't leave idle solvers holding memory
  for (const [k, en] of DD.cache) if (!en.done) DD.cache.delete(k); // so they are queued afresh later
  DD.queue = [];
  onDDUpdate();
}
// stop the analysis workers, so one still solving can't report into an entry made afresh after a retry
function ddDropWorkers() { for (const w of DD.workers) { w.onmessage = w.onerror = null; ddKill(w); } DD.workers = []; }
function ddRetry() { if (DD.failed) { DD.failed = false; ddDropWorkers(); if (T) renderSide(true); } }
window.addEventListener('online', ddRetry);
/* feature: perf */ // Each solver worker holds 20-30 MB. When the analysis has nothing left to do for a while (most of a board, as
// the analysis runs when a board ends), its workers are closed; they are made again for the next job.
const DD_IDLE_MS = 30e3;
let ddIdleTimer = 0;
function ddIdleCheck() {
  clearTimeout(ddIdleTimer); ddIdleTimer = 0;
  if (!DD.workers.length || DD.queue.length || DD.workers.some(w => w.job)) return;
  ddIdleTimer = setTimeout(() => { ddIdleTimer = 0; if (!DD.queue.length && !DD.workers.some(w => w.job)) ddDropWorkers(); }, DD_IDLE_MS);
}
function pumpDD() {
  ddIdleCheck();
  if (DD.failed || !DD.queue.length) return; // workers are made when there is work
  if (!DD.workers.length) {
    try {
      const n = ddCores() <= 4 ? 1 : 2;
      for (let i = 0; i < n; i++) DD.workers.push(makeWorker());
    } catch (err) { ddFail(); return; }
  }
  if (ddRobotBusy()) return; // resumed by robotDDDone
  for (const w of DD.workers) {
    if (w.job || !DD.queue.length) continue;
    w.job = DD.queue.shift();
    w.postMessage(w.job);
  }
}
let openRecord = null; // index of hand record currently shown
let ddFrame = 0, ddKeys = new Set();
function onDDUpdate(k) { // many messages arrive per board; redraw at most once per frame
  ddKeys.add(k);
  if (ddFrame) return;
  ddFrame = requestAnimationFrame(() => { ddFrame = 0; const keys = ddKeys; ddKeys = new Set(); redrawDD(keys); });
}
function redrawDD(keys) {
  if (typeof bpAnalysisUpdated === 'function') for (const k of keys) bpAnalysisUpdated(k);
  if (!T) return;
  // feature: resultplus: the result panel's "Double dummy: 9" once the contract's cell is solved (a span, no redraw)
  const last = T.phase === 'done' && T.history[T.history.length - 1];
  if (last && last.contract && keys.has(handsKey(last.hands)) && typeof ddResText === 'function') {
    const txt = ddResText(last);
    document.querySelectorAll('#tableView [data-ddres]').forEach(el => { if (el.textContent !== txt) el.textContent = txt; });
  }
  const unavailable = keys.has(undefined);
  const record = openRecord === null ? null : T.history[openRecord];
  if (record && (unavailable || keys.has(handsKey(record.hands)))) {
    const el = $('ddBox'); if (el) el.innerHTML = ddHTML(record);
  }
  // A hand record shows each solved cell. Results only need a complete table or a failure notice.
  const finished = new Set([...keys].filter(k => { const en = DD.cache.get(k); return en?.done || en?.failed; }));
  let resultsChanged = unavailable, comparisonChanged = false;
  if (finished.size) for (const h of T.history) {
    if (!finished.has(handsKey(h.hands))) continue;
    resultsChanged = true;
    if (h.mini && !h.other && typeof Mini !== 'undefined' && Mini.fillOther(h)) comparisonChanged = true;
  }
  if (resultsChanged) renderSide();
  if (comparisonChanged) savePracticeHistory();
}
function parFor(h, en = ddEntry(h.hands)) {
  if (!en || !en.done) return null;
  return parScore(en.table, h.vul);
}
function ddHTML(h) {
  if (DD.failed) return '<p class="note">Double-dummy analysis isn\'t available in this browser.</p>';
  const en = ddEntry(h.hands);
  if (!en) { requestDD(h.hands, true); return '<p class="note">Starting analysis…</p>'; }
  if (en.failed) return '<p class="note">Double-dummy analysis isn\'t available for this deal.</p>';
  if (!en.done && openRecord !== null && T.history[openRecord] === h) requestDD(h.hands, true);
  const cols = ['N', 'S', 'H', 'D', 'C'];
  const rows = ['N', 'S', 'E', 'W'].map(d => `<tr><th scope="row">${d}</th>${cols.map(c => { const v = en.table[d][c]; return `<td class="${v >= 7 ? 'mk' : ''}">${v === undefined ? '…' : v >= 7 ? v - 6 : '–'}</td>`; }).join('')}</tr>`).join('');
  const par = en.done ? parScore(en.table, h.vul) : null;
  let played = '';
  if (en.done && h.contract) {
    const dt = en.table[h.contract.declarer][h.contract.strain];
    played = `<p class="note">Double dummy, ${typeof contractHTML === "function" ? contractHTML(h.contract) : contractText(h.contract)} takes ${dt} tricks (${resultText(h.contract, dt)}).${h.declTricks == null ? '' : ` At the table: ${h.declTricks}.`}</p>`;
  }
  let parLine = '';
  if (par) {
    const im = toImps(h.scoreNS - par.scoreNS);
    parLine = `<p><b>Par:</b> ${redSym(esc(par.text.replace(/(by \w+)([=+-])/, '$1 $2')))}, N-S ${sgn(par.scoreNS)}.${h.declTricks == null ? '' : ` At the table N-S ${sgn(h.scoreNS)}${im ? `, ${sgn(im)} IMP${Math.abs(im) === 1 ? '' : 's'} against par` : ', the par score'}.`}</p>`;
  }
  return `<table class="ddt"><tr><td></td>${cols.map(c => `<th scope="col" class="${isRed(c) ? 'red' : ''}">${SYM[c]}</th>`).join('')}</tr>${rows}</table>
    <p class="note">Numbers are the level each declarer makes with perfect play by everyone; a dash means not even one level.${en.done ? '' : ' Still analysing…'}</p>
    ${parLine}${played}`;
}

// ---------- Play review: which cards played cost a trick, double dummy ----------
// Every card of a finished board is checked against the solver: the position just before it (the cards still
// held, the trick so far) is solved for the player to move, and a card that takes fewer tricks for its side than
// the best card there "cost" the difference. One worker of its own, made on first use, fed one position at a
// time and paused while a robot is thinking. Results are cached by deal and play.
const PlayDD = { w: null, cache: new Map(), queue: [], cur: null, failed: false };
function reviewKey(h) { return handsKey(h.hands) + '#' + h.tricks.map(tr => tr.cards.map(pc => pc.card).join('')).join('|'); }
function reviewFlat(h) { const f = []; h.tricks.forEach((tr, k) => tr.cards.forEach((pc, j) => f.push({ ...pc, trick: k, pos: j, leader: tr.leader }))); return f; }
// A worker from a few lines here, with the solver scripts the robots use (the page's minified copies of engine.js and
// ddplay.js, wasm/compiled.js, precached by sw.js): it solves one position a message ({ k, i, job }), answering { k, i, r }.
// Also the worker of Your mistakes (js/drills.js drWorker). Returns its blob URL.
function ddJobWorkerURL() {
  const u = p => JSON.stringify(new URL('js/' + p, location.href).href);
  const src = `importScripts(${u('wasm/compiled.js')}, ${u('min/engine.js')}, ${u('min/ddplay.js')});
let mod = null, solve = null;
self.onmessage = async e => {
  const m = e.data;
  if (m.wasm) { mod = mod || m.wasm; return; }
  try {
    if (!solve) { if (!mod) mod = await WebAssembly.compile(await (await fetch(${u('wasm/compiled.wasm')})).arrayBuffer()); solve = ddSolver(create_dds_module, mod); }
    self.postMessage({ k: m.k, i: m.i, r: await solve(m.job) });
  } catch (err) { self.postMessage({ k: m.k, i: m.i, error: String(err && err.message || err) }); }
};`;
  return URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
}
function reviewWorker() {
  if (PlayDD.w) return PlayDD.w;
  const w = PlayDD.w = new Worker(ddJobWorkerURL());
  w.addEventListener('error', e => e.preventDefault()); /* feature: stab3 */
  ddGiveWasm(w);
  w.onmessage = e => {
    const m = e.data, en = PlayDD.cache.get(m.k), j = PlayDD.cur; PlayDD.cur = null;
    if (m.error) { reviewFail(); return; }
    if (en && j) {
      const legal = j.legal, best = Math.max(...legal.map(c => m.r[c] ?? -1)), got = m.r[j.card];
      en.res[m.i] = got === undefined || best < 0 ? { loss: 0, best: [] } : { loss: Math.max(0, best - got), best: legal.filter(c => m.r[c] === best), legal, tricks: got };
      en.n++; if (en.n >= en.res.length) en.done = true;
      onReviewUpdate(m.k);
    }
    pumpReview();
  };
  w.onerror = () => reviewFail();
  return w;
}
function reviewFail() {
  PlayDD.failed = true; PlayDD.queue = []; PlayDD.cur = null;
  ddKill(PlayDD.w); PlayDD.w = null;
  for (const [k, en] of PlayDD.cache) if (!en.done) PlayDD.cache.delete(k);
  if (T && openRecord !== null) onReviewUpdate(null);
}
// The review of a board's play: { res: [per card: null (not yet) or { loss, best, tricks }], done }, started on first ask.
function playReview(h) {
  if (!h || !h.contract || !h.tricks || !h.tricks.length || PlayDD.failed || typeof Worker === 'undefined') return null;
  if (SEATS.some(s => !h.hands[s] || h.hands[s].some(c => c[0] === '?'))) return null;
  const k = reviewKey(h);
  let en = PlayDD.cache.get(k);
  if (en) return en;
  const flat = reviewFlat(h), strain = h.contract.strain;
  en = { res: flat.map(() => null), n: 0, done: false };
  const played = new Set();
  flat.forEach((pc, i) => {
    const hands = {}; SEATS.forEach(s => { hands[s] = h.hands[s].filter(c => !played.has(c)); });
    const trick = flat.slice(i - pc.pos, i).map(x => x.card);
    const led = trick.length ? suitOf(trick[0]) : null, hand = hands[pc.seat];
    const follow = led && hand.filter(c => suitOf(c) === led);
    const legal = follow && follow.length ? follow : hand;
    played.add(pc.card);
    if (legal.length < 2 || (legal.every(c => suitOf(c) === suitOf(legal[0])) && ddRunOf(legal, hands, trick))) { en.res[i] = { loss: 0, best: [] }; en.n++; return; }
    const job = { trump: DD_TRUMP[strain], first: SEATS.indexOf(pc.leader), trick, pbn: ddPBN(hands), hands, mover: pc.seat };
    PlayDD.queue.push({ k, i, job, legal, card: pc.card });
  });
  if (en.n >= en.res.length) en.done = true;
  if (PlayDD.cache.size > 30) PlayDD.cache.delete(PlayDD.cache.keys().next().value);
  PlayDD.cache.set(k, en);
  pumpReview();
  return en;
}
// all the legal cards are one run of equals in one suit (no card anyone holds or has played to this trick between them): no choice to check
function ddRunOf(legal, hands, trick) {
  const s = suitOf(legal[0]), rs = legal.map(rankOf).sort((a, b) => a - b), others = new Set(SEATS.flatMap(x => hands[x]).concat(trick));
  for (let r = rs[0]; r <= rs[rs.length - 1]; r++) if (others.has(s + RANKS[r]) && !legal.includes(s + RANKS[r])) return false;
  return true;
}
let reviewWait = 0, reviewIdle = 0;
function pumpReview() {
  clearTimeout(reviewIdle); reviewIdle = 0;
  if (!PlayDD.cur && !PlayDD.queue.length && PlayDD.w) reviewIdle = setTimeout(() => { // feature: perf: nothing to check: free its memory
    reviewIdle = 0; if (PlayDD.cur || PlayDD.queue.length || !PlayDD.w) return;
    ddKill(PlayDD.w); PlayDD.w = null;
  }, DD_IDLE_MS);
  if (PlayDD.cur || PlayDD.failed || !PlayDD.queue.length) return;
  if (ddRobotBusy()) { if (!reviewWait) reviewWait = setTimeout(() => { reviewWait = 0; pumpReview(); }, 300); return; } // a robot is thinking: it goes first (one poll at a time)
  // the board in the open hand record goes first
  const want = openRecord !== null && T && T.history[openRecord] && T.history[openRecord].tricks ? reviewKey(T.history[openRecord]) : null;
  let i = want ? PlayDD.queue.findIndex(j => j.k === want) : -1; if (i < 0) i = 0;
  const j = PlayDD.cur = PlayDD.queue.splice(i, 1)[0];
  if (!PlayDD.cache.has(j.k)) { PlayDD.cur = null; pumpReview(); return; }
  try { reviewWorker().postMessage({ k: j.k, i: j.i, job: j.job }); }
  catch (e) { reviewFail(); }
}
let reviewFrame = 0;
function onReviewUpdate() { // redraw the open hand record's play table (at most once per frame)
  if (reviewFrame) return;
  reviewFrame = requestAnimationFrame(() => { reviewFrame = 0; if (typeof redrawReview === 'function') redrawReview(); });
}

// ---------- PBN export ----------
function pbnBoard(h, t) {
  const pbnHand = cards => SUITS.map(su => sortHand(cards).filter(c => c[0] === su).map(c => c[1]).join('')).join('.');
  const from = s => [0, 1, 2, 3].map(i => SEATS[(SEATS.indexOf(s) + i) % 4]), order = from(h.dealer);
  const vul = { None: 'None', NS: 'NS', EW: 'EW', Both: 'All' }[h.vul];
  const d = new Date();
  const name = s => { const o = t.seats[s]; return o ? (o.kind === 'robot' ? 'Robot' : o.name) : ''; };
  const L = [];
  L.push('[Event "' + (t.name || 'Bridge table').replace(/"/g, "'") + '"]', `[Date "${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}"]`, `[Board "${h.board}"]`);
  SEATS.forEach(s => L.push(`[${SEAT_NAME[s]} "${name(s).replace(/"/g, "'")}"]`));
  L.push(`[Dealer "${h.dealer}"]`, `[Vulnerable "${vul}"]`, `[Deal "${h.dealer}:${order.map(s => pbnHand(h.hands[s])).join(' ')}"]`);
  if (h.contract) {
    const c = h.contract;
    L.push(`[Declarer "${c.declarer}"]`, `[Contract "${c.level}${c.strain === 'N' ? 'NT' : c.strain}${c.doubled === 1 ? 'X' : c.doubled === 2 ? 'XX' : ''}"]`, `[Result "${h.declTricks ?? ''}"]`);
  } else L.push('[Declarer ""]', '[Contract "Pass"]', '[Result ""]');
  L.push(`[Auction "${h.dealer}"]`);
  const calls = h.auction.map(a => a.call === 'P' ? 'Pass' : a.call.replace('N', 'NT'));
  for (let i = 0; i < calls.length; i += 4) L.push(calls.slice(i, i + 4).join(' '));
  if (h.contract && h.tricks && h.tricks.length) {
    const lead = nextSeat(h.contract.declarer), cols = from(lead);
    L.push(`[Play "${lead}"]`);
    h.tricks.forEach(tr => L.push(cols.map(s => { const pc = tr.cards.find(x => x.seat === s); return pc ? pc.card : '-'; }).join(' ')));
    if (h.tricks.length < 13) L.push('*');
  }
  const en = ddEntry(h.hands);
  if (en && en.done) {
    const par = parScore(en.table, h.vul);
    L.push(`[OptimumScore "NS ${par.scoreNS}"]`);
  }
  return L.join('\n');
}
// ---------- hand record as a document (Word, or printed to PDF) ----------
function recordDocHTML(h, t) {
  const col = s => (s === 'H' || s === 'D') ? '#c62828' : '#000';
  const sym = s => `<span style="color:${col(s)}">${SYM[s]}</span>`;
  const handHTML = s => `<b>${SEAT_NAME[s]}</b><br>${SUITS.map(su => sym(su) + ' ' + (sortHand(h.hands[s]).filter(c => c[0] === su).map(c => rankLabel(c[1])).join(' ') || '–')).join('<br>')}`;
  const callHTML = c => c === 'P' ? 'Pass' : c === 'X' ? '<span style="color:#c62828">X</span>' : c === 'XX' ? '<span style="color:#1f5fae">XX</span>' : c[0] + sym(c[1]);
  const order = ['W', 'N', 'E', 'S'];
  const cells = []; for (let i = 0; i < order.indexOf(h.dealer); i++) cells.push('');
  (h.auction || []).forEach(a => cells.push(callHTML(a.call) + (a.alert ? '*' : '')));
  const rows = []; for (let i = 0; i < cells.length; i += 4) rows.push('<tr>' + [0, 1, 2, 3].map(j => `<td>${cells[i + j] ?? ''}</td>`).join('') + '</tr>');
  const alerts = (h.auction || []).filter(a => a.alert).map(a => `<li>${callHTML(a.call)} by ${SEAT_NAME[a.by]}: ${esc(a.alert)}</li>`).join('');
  const result = h.contract ? `${contractText(h.contract)}, ${resultText(h.contract, h.declTricks)} (${h.declTricks} tricks). N-S ${sgn(h.scoreNS)}` : 'Passed out';
  let dd = '';
  const en = ddEntry(h.hands);
  if (en && en.done) {
    const st = ['N', 'S', 'H', 'D', 'C'];
    dd = `<h3>Double-dummy analysis</h3><table class="grid"><tr><td></td>${st.map(s => `<th scope="col">${s === 'N' ? 'NT' : sym(s)}</th>`).join('')}</tr>${['N', 'S', 'E', 'W'].map(d => `<tr><th scope="row">${d}</th>${st.map(s => { const v = en.table[d][s]; return `<td>${v >= 7 ? v - 6 : '–'}</td>`; }).join('')}</tr>`).join('')}</table>`;
    const par = parScore(en.table, h.vul); if (par) dd += `<p>Par: ${esc(par.text)}, N-S ${sgn(par.scoreNS)}</p>`;
  }
  let play = '';
  if (h.tricks && h.tricks.length && h.contract) play = `<h3>Play</h3><table class="grid"><tr><th>Trick</th>${SEATS.map(s => `<th>${s}</th>`).join('')}</tr>${h.tricks.map((tr, k) => {
    const w = tr.cards.length === 4 ? trickWinner(tr, h.contract.strain) : null;
    return `<tr><td>${k + 1}</td>${SEATS.map(s => { const pc = tr.cards.find(x => x.seat === s); return `<td>${pc ? (s === w ? '<b><u>' : '') + sym(pc.card[0]) + rankLabel(pc.card[1]) + (s === w ? '</u></b>' : '') : ''}</td>`; }).join('')}</tr>`;
  }).join('')}</table><p style="font-size:10pt">The underlined card won each trick.</p>`;
  const title = `Board ${h.board}${t && t.name ? ' · ' + esc(t.name) : ''}`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${title}</title><style>
body{font-family:Arial,Helvetica,sans-serif;font-size:12pt;color:#000;margin:24px}
h2{margin:0 0 4px}h3{margin:18px 0 6px;font-size:13pt}
table{border-collapse:collapse}td,th{padding:3px 9px;text-align:center}
.grid td,.grid th{border:1px solid #999}.diag td{vertical-align:top;text-align:left;padding:6px 16px;line-height:1.5}
</style></head><body><h2>${title}</h2><p>Dealer ${SEAT_NAME[h.dealer]}. ${vulText(h.vul)}.</p>
<table class="diag"><tr><td></td><td>${handHTML('N')}</td><td></td></tr><tr><td>${handHTML('W')}</td><td></td><td>${handHTML('E')}</td></tr><tr><td></td><td>${handHTML('S')}</td><td></td></tr></table>
<h3>Auction</h3><table class="grid"><tr>${order.map(s => `<th>${SEAT_NAME[s]}</th>`).join('')}</tr>${rows.join('')}</table>${alerts ? `<ul style="font-size:10pt">${alerts}</ul>` : ''}
<h3>Result</h3><p>${result}</p>${dd}${play}</body></html>`;
}
function exportRecord(h, kind) {
  const base = `board-${h.board}`;
  if (kind === 'pbn') return downloadText(base + '.pbn', pbnBoard(h, T) + '\n');
  const html = recordDocHTML(h, T);
  if (kind === 'doc') return downloadText(base + '.doc', html, 'application/msword'); // Word opens HTML saved as .doc
  // PDF: open the record and the print dialog; choose "Save as PDF" there
  let w = null; try { w = window.open('', '_blank'); } catch (e) { }
  if (w) { w.document.open(); w.document.write(html); w.document.close(); setTimeout(() => { try { w.focus(); w.print(); } catch (e) { } }, 300); }
  else {
    const f = document.createElement('iframe'); f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0'; document.body.appendChild(f);
    f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 60000); }, 300);
  }
  toast('In the print window, choose "Save as PDF".', 4000);
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied to the clipboard'); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); toast('Copied to the clipboard'); } catch (e2) { toast('Copying is blocked here. Select the text and copy it yourself.'); }
    ta.remove();
  }
}
function downloadText(name, text, type = 'text/plain') {
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove();
  } catch (e) { copyText(text); }
}

// ---- Robot card play in practice games: double-dummy sampling (js/ddplay.js) in a worker of its own ----
// robotDDCard(t, seat) resolves to the card the solver picks, or null (no need, too slow, or no solver),
// in which case the robot plays its heuristic card. Only ddView(t, seat), what the robot may see, is sent.
// Opening leads go to robotDDLead below (js/leads.js), several workers at once.
// After the opening lead the robots also read the cards played so far (BEN-style play-consistency weighting,
// js/ddplay.js ddConsistency): 192 layouts are dealt and the K that best fit the play so far are solved, weighted by fit.
// relax/stop (ddSample): a player whose auction limits almost no layout meets (a human's odd bid) has them dropped, and
// dealing stops early when few layouts fit.
// wX/wA (declarer only, doubled contracts; js/ddplay.js ddXcheck, round 26): a layout in which a defender would not have
// made its calls by the robots' own bidding (botCall) weighs less: x0.1 for the double of the final contract, x0.5 for each other call.
// wAU (round 69, undoubled contracts; both sides): the same reading of the hidden robots' calls (x0.5 each), never a person's
// (view.people) and not with BEN robots, whose calls are not botCall's. Three in four of the sampler's layouts miss a call, so
// the pool grew from 96 to 192. IMPs a decision against pool 96 (tests/ddacc.js FROM=1): declarer +0.0088 +- 0.0044 (1,500 boards,
// r69p), +0.0073 +- 0.0034 (3,500, r69q); defenders +0.0061 +- 0.0050, +0.0021 +- 0.0027, +0.0087 +- 0.0026 (4,000, r69r). Pool 192
// alone: declarer +0.0013 +- 0.0023, defenders +0.0047 +- 0.0020, +0.0063 +- 0.0019. Pool 288 or x0.3: no better. On a 4x slower
// device (tests/r26-ddtime.js SLOW=4, 826 decisions): mean 176 -> 194 ms, p99 about the same.
// Those runs play each card by botPlay, as the play check assumes; with the page's own engine in all seats (PLAYDD=1, 1,150
// boards, r69x and r69y): declarer -0.0001 +- 0.0042 IMPs, +0.0020 +- 0.0009 tricks; defenders +0.0046 +- 0.0038 IMPs, +0.0042 +- 0.0010 tricks.
const RobotDD = { w: null, n: 0, wait: new Map(), fails: 0, K: 24, MIN_K: 8, BUDGET_MS: 1500, LEADS: true, LEAD_TOL: 30, SPLIT_TRICKS: 2,
  DECL: { pool: 192, weigh: 1, wOpp: 0.8, relax: 0.05, stop: 1, wX: 0.25, wA: 0.7, wAU: 0.5 }, DEF: { pool: 192, weigh: 1, wOpp: 0.8, wPart: 0.8, relax: 0.05, stop: 1, wAU: 0.5 } };
function robotDDWorker() {
  if (RobotDD.w) return RobotDD.w;
  const w = RobotDD.w = ddNewWorker();
  w.busy = new Map(); // requests the worker hasn't answered yet (also those the page stopped waiting for): k -> sent at
  w.onmessage = e => {
    const m = e.data, f = RobotDD.wait.get(m.k);
    if (m.claim && typeof robotClaimNote === 'function') robotClaimNote(m.claim); // the robot's claim, worked out there (js/table.js robotClaim)
    if (m.preMs != null) { if (f && f.pre) f.pre(m.preMs); return; } // the worker worked out prefer first (robotDDSolve)
    w.busy.delete(m.k);
    if (m.error) { RobotDD.fails++; console.warn('robot solver:', m.error); } else if (m.card) RobotDD.fails = 0;
    if (f) { RobotDD.wait.delete(m.k); f(m.card || m.prefer || null); }
    robotDDDone();
  };
  w.onerror = () => robotDDDrop(true);
  return w;
}
function robotDDDrop(failed) { // stop this worker; anything waiting gets the heuristic card
  ddKill(RobotDD.w);
  RobotDD.w = null; if (failed) RobotDD.fails++;
  for (const f of RobotDD.wait.values()) f(null);
  RobotDD.wait.clear();
  robotDDDone();
}
function robotDDDone() { robotDDIdle(); if (!ddRobotBusy()) setTimeout(pumpDD, 0); } // a robot decision ended: let the analysis go on
/* feature: perf */ // The robots' solver workers (each holds a solver's memory, 20-30 MB) are closed when no robot has used them for
// a minute: the player went back to the home screen, another page, or is thinking. They are made again (and warmed
// up during the next auction) when needed.
const ROBOT_IDLE_MS = 60e3;
let robotIdleTimer = 0;
function robotDDIdle() {
  clearTimeout(robotIdleTimer);
  robotIdleTimer = setTimeout(() => {
    robotIdleTimer = 0;
    if (ddRobotBusy()) { robotDDIdle(); return; }
    ddKill(RobotDD.w); RobotDD.w = null;
    leadWorkersClose();
  }, ROBOT_IDLE_MS);
}
function robotDDCard(t, seat) {
  // "Use BEN robots" (js/benbridge.js, practice only): BEN's card, else (no answer in time, error) the usual robot's
  const ben = typeof BenBridge !== 'undefined' ? BenBridge.card(t, seat) : null;
  if (ben) return ben.then(card => card || robotDDCardStd(t, seat));
  return robotDDCardStd(t, seat);
}
function robotDDCardStd(t, seat) {
  let view, lv;
  try {
    lv = typeof Learn !== 'undefined' ? Learn.robotLevel(t, seat) : null; /* feature: learn: practice robot strength */
    if (lv && lv.heuristic) return Promise.resolve(null); // Beginner: the heuristic card (botPlay, botLead)
    if (typeof ddView !== 'function') return Promise.resolve(null);
    view = ddView(t, seat);
    if (t.local && typeof BenBridge !== 'undefined' && BenBridge.on()) view.people = SEATS.slice(); // the calls may be BEN's: not read (wAU)
  } catch (e) { console.error(e); return Promise.resolve(null); }
  // prefer, the heuristic's card (it wins ties: sequence leads, signals), is worked out only where it is used, and
  // for the one-worker decisions (the endgame search makes it several milliseconds, more on a phone) in the worker;
  // when the solver gives no card, the decision resolves to prefer, so robotStep needn't work it out again
  // ans: a robot opponent would answer this robot's claim (js/table.js resolveRobotClaim), so the worker works out that answer too
  let ans = false;
  try { const side = sideOf(controllerOf(t, seat)); ans = SEATS.some(s => sideOf(s) !== side && (occupant(t, controllerOf(t, s)) || {}).kind === 'robot'); } catch (e) { }
  return robotDDSolve(view, null, lv, { hands: t.hands, play: t.play, contract: t.contract, auction: t.auction, vul: t.vul, local: t.local, phase: t.phase, ans });
}
// lv (feature: learn, the practice robot strength): overrides of K, MIN_K, BUDGET_MS, POOL (layouts dealt for the
// play check), LEAD_K and LEAD_MS (the opening lead's layouts and budget); none = the settings above and below.
const robotDDParams = lv => ({ K: RobotDD.K, MIN_K: RobotDD.MIN_K, BUDGET_MS: RobotDD.BUDGET_MS, POOL: null, LEAD_K: LeadDD.K, LEAD_MS: LeadDD.BUDGET_MS, ...(lv || {}) });
// The options of a robot's card decision (js/ddplay.js ddChoose).
function robotDDOpts(prefer, lv) {
  const p = robotDDParams(lv), side = o => p.POOL != null ? { ...o, pool: p.POOL } : o; // POOL 0: no play check
  return { k: p.K, minK: p.MIN_K, ms: p.BUDGET_MS, hardMs: p.BUDGET_MS + 400, prefer, lead: 'conv', leadTol: RobotDD.LEAD_TOL, declarer: side(RobotDD.DECL), defender: side(RobotDD.DEF) };
}
// Solve a robot's view (from ddView). Also used for online tables: the server sends a robot's view to a
// player's browser to work out, since the solver needs more CPU time than the server's free plan allows.
// table (practice robots, robotDDCardStd): what botPlay reads of the table, for prefer when it is needed (prefer null)
function robotDDSolve(view, prefer, lv, table) {
  if (RobotDD.fails >= 3 || typeof Worker === 'undefined' || typeof ddWorthIt !== 'function') return Promise.resolve(null);
  try {
    if (!ddWorthIt(view)) return Promise.resolve(null);
    if (!RobotDD.LEADS && !view.tricks.length) return Promise.resolve(null);
    if (!view.tricks.length && view.prior && typeof leadPick === 'function') return robotDDLead(view, lv);
    if (view.tricks.length <= RobotDD.SPLIT_TRICKS && LeadDD.ws.length > 1 && typeof ddDecide === 'function') {
      if (table) prefer = botPlay(table, view.seat); // (the first tricks: no endgame search, cheap)
      return robotDDSplit(view, prefer, lv).then(card => card || (table ? prefer : null));
    }
    leadWorkersClose(); // past the first tricks: the helper workers aren't needed until the next board
  } catch (e) { console.error(e); return Promise.resolve(null); }
  const k = ++RobotDD.n;
  return new Promise(res => {
    const late = () => { // too slow: play the heuristic card. The worker finishes the job and goes on;
      // it is restarted only if it seems stuck (an answer more than 10 seconds late)
      RobotDD.wait.delete(k); res(null);
      const w = RobotDD.w;
      if (w && [...w.busy.values()].some(t0 => Date.now() - t0 > 10e3)) robotDDDrop(false); else robotDDDone();
    };
    const due = Date.now() + robotDDParams(lv).BUDGET_MS + 500;
    let timer = setTimeout(late, due - Date.now());
    const f = card => { clearTimeout(timer); res(card); };
    // the worker's time on prefer doesn't count against the budget (it used to be spent here, before the timer started)
    f.pre = ms => { clearTimeout(timer); timer = setTimeout(late, Math.max(0, due + ms - Date.now())); };
    RobotDD.wait.set(k, f);
    try { const w = robotDDWorker(); w.busy.set(k, Date.now()); w.postMessage({ k, play: view, opts: robotDDOpts(prefer, lv), table: prefer == null && table ? table : undefined }); }
    catch (e) { RobotDD.wait.delete(k); clearTimeout(timer); robotDDDrop(true); res(null); }
  });
}

// Opening leads (js/leads.js): one decision per board, so it uses several workers at once (half the device's
// cores, 1 to 4), each dealing and solving its share of the layouts within the time budget. Results stream back
// one by one, so a worker that runs late still contributes what it has; the page pools them and picks the lead
// (leadPick: average tricks plus the lead-rule prior). The workers also share the decisions of the first tricks
// (robotDDSplit), are closed after that (each holds a solver's memory) and made again for the next board, warmed up during the auction (robotDDWarm).
const LeadDD = { ws: [], n: 0, wait: new Map(), K: 48, BUDGET_MS: 1700, MIN: 8 };
function leadWorkers() {
  const want = Math.max(1, Math.min(4, Math.floor(ddCores() / 2)));
  while (LeadDD.ws.length < want) {
    const w = ddNewWorker();
    w.onmessage = e => { const f = LeadDD.wait.get(e.data.k); if (f) f(e.data); };
    w.onerror = () => { LeadDD.ws = LeadDD.ws.filter(x => x !== w); ddKill(w); };
    LeadDD.ws.push(w);
  }
  return LeadDD.ws;
}
function leadWorkersClose() { if (LeadDD.wait.size) return; LeadDD.ws.forEach(ddKill); LeadDD.ws = []; }
function robotDDLead(view, lv) {
  let ws;
  try { ws = leadWorkers(); } catch (e) { return Promise.resolve(null); }
  const p = robotDDParams(lv), per = Math.ceil(p.LEAD_K / ws.length);
  const parts = ws.map(w => new Promise(res => {
    const k = ++LeadDD.n, got = [];
    const end = r => { clearTimeout(timer); LeadDD.wait.delete(k); res(r); };
    const timer = setTimeout(() => end(got), p.LEAD_MS + 500); // late: keep what has arrived
    LeadDD.wait.set(k, m => {
      if (m.result) got.push(m.result);
      else if (m.results || m.error) end(m.results || got);
    });
    try { w.postMessage({ k, leadSamples: view, opts: { k: per, minK: 2, ms: p.LEAD_MS } }); } catch (e) { end(got); }
  }));
  return Promise.all(parts).then(rs => {
    if (!RobotDD.SPLIT_TRICKS) leadWorkersClose(); // else kept for the first tricks (robotDDSplit)
    robotDDDone();
    const results = [].concat(...rs);
    if (results.length < LeadDD.MIN) return null;
    return leadPick(view, leadCards(view.known[view.seat], view.contract.strain), results).card;
  }).catch(() => { leadWorkersClose(); robotDDDone(); return null; });
}
// The first tricks: with most cards still out, each layout takes tens of milliseconds to solve (a few hundred on a
// phone), so these decisions are split between the lead's workers, kept open until then: each deals its share of the
// layouts (and of the pool for the play check), solves them and streams the results back with their weights. The page
// pools them and decides (ddDecide), the same way ddChoose does in one worker.
function robotDDSplit(view, prefer, lv) {
  const ws = LeadDD.ws.slice();
  const o = { ...ddOpts(view, robotDDOpts(prefer, lv)), declarer: null, defender: null };
  const per = Math.ceil(o.k / ws.length), pool = o.pool ? Math.ceil(o.pool * per / o.k) : 0;
  const parts = ws.map(w => new Promise(res => {
    const k = ++LeadDD.n, got = [], wts = [];
    const end = () => { clearTimeout(timer); LeadDD.wait.delete(k); res({ got, wts }); };
    const timer = setTimeout(end, robotDDParams(lv).BUDGET_MS + 500); // late: keep what has arrived
    LeadDD.wait.set(k, m => {
      if (m.result) { got.push(m.result); wts.push(m.weight); }
      else if (m.done || m.error) end();
    });
    try { w.postMessage({ k, playSamples: view, opts: { ...o, k: per, pool, minK: 1, hardMs: 0, prefer: null } }); } catch (e) { end(); }
  }));
  return Promise.all(parts).then(rs => {
    robotDDDone();
    const results = [].concat(...rs.map(r => r.got)), weights = [].concat(...rs.map(r => r.wts));
    const r = ddDecide(view, results, o.weigh ? weights : null, o);
    return r ? r.card : null;
  }).catch(() => { robotDDDone(); return null; });
}
// Warm up the solver workers during the auction of a practice game, so the opening lead and the first cards
// don't wait for workers to start (js/render.js calls this while robots bid). Cheap to call repeatedly.
function robotDDWarm() {
  if (RobotDD.fails >= 3 || typeof Worker === 'undefined') return;
  try {
    if (!RobotDD.w) robotDDWorker().postMessage({ warm: true });
    if (RobotDD.LEADS && !LeadDD.ws.length) for (const w of leadWorkers()) w.postMessage({ warm: true });
    robotDDIdle();
  } catch (e) { }
}
