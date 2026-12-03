/* feature: counting */
// ===== Counting practice: count the hand as declarer =====
// Counting the opponents' cards is the skill the practice aids can't teach (Bridge Master, Bridge Trainer's Declarer
// Room and rfrick's counting lessons drill it; none of BBO, Funbridge, NeuralPlay or Shark has a quick drill). The robots
// bid a random deal until your side declares (turned so you are South), then play the first few tricks for all four
// hands with the heuristic robot (botPlay, no endgame search). You watch the tricks one at a time; by default only
// the current trick is on the table, as at the real table. Then you answer two or three questions: how many trumps
// the defenders still hold, how many cards of a suit a defender started with (asked only once a defender has shown
// out, so the answer is known), how many cards of a suit are still out, and the high-card points a defender has shown.
// Each answer is explained with the count. Score and streak in localStorage (bridge-ct). Own screen, built on first use;
// read-only use of bidding.js / bots.js / engine.js. Loaded before app.js; uses app.js / explorer.js helpers at run time.
const CT = {
  on: false, gen: 0, d: null, shown: 0, phase: 'idle', // 'dealing', 'watch', 'ask', 'done'
  qs: [], qi: 0, fromTable: false, timer: null,
  len: 'mid', kind: 'any', open: false, // tricks before the questions; contracts; earlier tricks visible
};
const CT_LENS = [['short', '3-5 tricks', 3, 5], ['mid', '5-8 tricks', 5, 8], ['long', '8-11 tricks', 8, 11]];
const CT_KINDS = [['any', 'Any contract'], ['suit', 'Suit contracts'], ['nt', 'Notrump']];
const CT_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const ctRank = r => (r === 'T' ? '10' : r);
const ctCount = (cards, s) => cards.filter(c => c[0] === s).length;
const ctPts = cards => cards.reduce((n, c) => n + (CT_HCP[c[1]] || 0), 0);

// ---- The deal (pure; tests/countingtest.js) ----
const CT_ROT = { N: 'S', S: 'N', E: 'W', W: 'E' };
// The robots' auction for all four hands.
function ctAuction(hands, dealer, vul) {
  const a = [];
  while (!auctionOver(a)) {
    const s = auctionTurn(dealer, a), r = botCall(hands[s], s, dealer, a, vul);
    a.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
  }
  return a;
}
// A deal N-S declare, turned 180 degrees when North declares (vulnerability is unchanged by a half turn).
function ctTurn(d) {
  if (d.contract.declarer !== 'N') return d;
  const hands = {}; for (const s of SEATS) hands[CT_ROT[s]] = d.hands[s];
  const auction = d.auction.map(a => ({ ...a, by: CT_ROT[a.by] }));
  return { ...d, hands, dealer: CT_ROT[d.dealer], auction, contract: finalContract(auction) };
}
const ctWanted = (c, kind) => !!c && (c.declarer === 'S' || c.declarer === 'N') && (kind === 'any' || (kind === 'nt') === (c.strain === 'N'));
// One try: a random deal; null unless N-S declare a contract of the kind.
function ctTry(kind, rand = Math.random) {
  const board = 1 + Math.floor(rand() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal(rand);
  const auction = ctAuction(hands, dealer, vul), contract = finalContract(auction);
  if (!ctWanted(contract, kind)) return null;
  return ctTurn({ dealer, vul, hands, auction, contract });
}
// The robots play n tricks for all four hands (heuristic: no 'play' phase, so no endgame search).
function ctPlay(d, n) {
  const p = { hands: d.hands, auction: d.auction, contract: d.contract, vul: d.vul, dealer: d.dealer, play: { tricks: [] } };
  while (completedTricks(p.play).length < n) { const s = playTurn(p.play, p.contract); applyPlay(p.play, p.contract, s, botPlay(p, s)); }
  return p.play.tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ ...x })), win: trickWinner(t, d.contract.strain) }));
}
// Cards each seat played in the tricks, and the trick where each defender first showed out of each suit.
function ctFacts(d, tricks) {
  const played = { N: [], E: [], S: [], W: [] }, out = { E: {}, W: {} };
  tricks.forEach((t, i) => {
    const led = t.cards[0].card[0];
    for (const { seat, card } of t.cards) {
      played[seat].push(card);
      if ((seat === 'E' || seat === 'W') && card[0] !== led && !(led in out[seat])) out[seat][led] = i + 1;
    }
  });
  return { played, out };
}
// Questions: [{ id, text (HTML), ans, max, why (HTML) }]; rand picks among the optional ones.
function ctQuestions(d, tricks, rand = Math.random) {
  const { played, out } = ctFacts(d, tricks), H = d.hands, tr = d.contract.strain, qs = [];
  const sy = s => (typeof ctSuit === 'function' ? ctSuit(s) : SYM[s]);
  const ns = s => ctCount(H.S, s) + ctCount(H.N, s);
  const defPlayed = s => ctCount(played.E, s) + ctCount(played.W, s);
  if (tr !== 'N') {
    const a = 13 - ns(tr) - defPlayed(tr);
    qs.push({ id: 'trumps', text: `How many trumps (${sy(tr)}) do the defenders still hold?`, ans: a, max: 13 - ns(tr),
      why: `13 ${sy(tr)} − ${ctCount(H.S, tr)} in your hand − ${ctCount(H.N, tr)} in dummy − ${defPlayed(tr)} the defenders have played = <b>${a}</b>.` });
  }
  // a suit one defender showed out of: how many the other started with (not trumps when trumps were asked)
  const shows = [];
  for (const def of ['E', 'W']) for (const s in out[def]) if (s !== tr || tr === 'N') shows.push({ def, s, at: out[def][s] });
  if (shows.length) {
    const { def, s, at } = shows[Math.floor(rand() * shows.length)], oth = def === 'E' ? 'W' : 'E';
    const hadDef = ctCount(H[def], s), a = 13 - ns(s) - hadDef;
    qs.push({ id: 'start', seat: oth, suit: s, text: `How many ${sy(s)} did ${SEAT_NAME[oth]} start with?`, ans: a, max: 13 - ns(s),
      why: `${SEAT_NAME[def]} showed out of ${sy(s)} at trick ${at}, having played ${hadDef}. 13 − ${ctCount(H.S, s)} in your hand − ${ctCount(H.N, s)} in dummy − ${hadDef} = <b>${a}</b> for ${SEAT_NAME[oth]}.` });
  }
  const extra = [];
  for (const s of SUITS) {
    if (s === tr || !defPlayed(s) || qs.some(q => q.suit === s)) continue;
    const a = 13 - ns(s) - defPlayed(s);
    extra.push({ id: 'out', suit: s, text: `How many ${sy(s)} do the defenders still hold?`, ans: a, max: 13 - ns(s),
      why: `13 ${sy(s)} − ${ctCount(H.S, s)} in your hand − ${ctCount(H.N, s)} in dummy − ${defPlayed(s)} the defenders have played = <b>${a}</b>.` });
  }
  for (const def of ['E', 'W']) {
    const hc = played[def].filter(c => CT_HCP[c[1]]);
    if (!hc.length) continue;
    const a = ctPts(hc);
    extra.push({ id: 'hcp', seat: def, text: `How many high-card points has ${SEAT_NAME[def]} shown in the play?`, ans: a, max: Math.min(37, 40 - ctPts(H.S) - ctPts(H.N)),
      why: `${SEAT_NAME[def]} has played ${hc.map(c => sy(c[0]) + ctRank(c[1])).join(' ')}: <b>${a}</b> point${a === 1 ? '' : 's'}.` });
  }
  while (qs.length < 3 && extra.length) qs.push(extra.splice(Math.floor(rand() * extra.length), 1)[0]);
  return qs;
}
// A whole problem: a wanted deal (or null after tries), tricks, questions. n tricks within the length's range,
// fewer if the deal's play would leave nothing to ask.
function ctMake(kind, len, rand = Math.random, tries = 1) {
  for (let i = 0; i < tries; i++) {
    const d = ctTry(kind, rand); if (!d) continue;
    const L = CT_LENS.find(x => x[0] === len) || CT_LENS[1], n = L[2] + Math.floor(rand() * (L[3] - L[2] + 1));
    const tricks = ctPlay(d, n), qs = ctQuestions(d, tricks, rand);
    if (qs.length >= 2) return { ...d, tricks, qs };
  }
  return null;
}

// ---- Screen ----
const ctEl = id => document.getElementById(id);
const ctSuit = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${SYM[s]}</span>`;
const ctStats = () => {
  const v = (typeof Local !== 'undefined' && Local.get('bridge-ct')) || {}, st = {};
  for (const k of ['n', 'good', 'deals', 'perfect', 'streak', 'best']) st[k] = Number.isFinite(+v[k]) ? +v[k] : 0;
  return st;
};
try { CT.len = localStorage.getItem('bridge-ct-len') || 'mid'; CT.kind = localStorage.getItem('bridge-ct-kind') || 'any'; CT.open = localStorage.getItem('bridge-ct-open') === '1'; } catch (e) { }

function ctBuild() {
  if (ctEl('counting')) return;
  const s = document.createElement('section');
  s.id = 'counting'; s.className = 'hidden';
  const sel = (id, lab, opts, v) => `<select id="${id}" aria-label="${lab}">${opts.map(o => `<option value="${o[0]}"${o[0] === v ? ' selected' : ''}>${o[1]}</option>`).join('')}</select>`;
  s.innerHTML = `<div class="topbar"><span class="tt">Counting practice</span><span class="code" id="ctScore"></span>
    ${sel('ctLen', 'Tricks before the questions', CT_LENS, CT.len)}${sel('ctKind', 'Contracts', CT_KINDS, CT.kind)}
    <label class="ct-open"><input type="checkbox" id="ctOpen"${CT.open ? ' checked' : ''}> Earlier tricks</label>
    <button class="btn small" id="ctLeave">Leave</button></div>
    <div class="bp-wrap"><div class="bp-main"><div id="ctInfo" class="note"></div><div id="ctTable" class="ct-table"></div>
    <div id="ctAsk"></div></div><div class="bp-side" id="ctAuction"></div></div>`;
  ctEl('tableView').after(s);
  s.addEventListener('click', ctClick);
  s.addEventListener('change', e => {
    const k = e.target.id;
    if (k === 'ctLen') { CT.len = e.target.value; try { localStorage.setItem('bridge-ct-len', CT.len); } catch (er) { } }
    else if (k === 'ctKind') { CT.kind = e.target.value; try { localStorage.setItem('bridge-ct-kind', CT.kind); } catch (er) { } }
    else if (k === 'ctOpen') { CT.open = e.target.checked; try { localStorage.setItem('bridge-ct-open', CT.open ? '1' : '0'); } catch (er) { } ctRender(); return; }
    else return;
    if (CT.phase === 'watch' && CT.shown <= 1) ctNext(); // nothing seen yet: deal one of the new kind
  });
}
function startCounting() {
  ctBuild();
  CT.fromTable = bxOpenScreen('counting');
  CT.on = true;
  ctNext();
}
function ctHide() { // another screen takes over
  const el = typeof document !== 'undefined' && ctEl('counting');
  CT.on = false; CT.gen++; clearTimeout(CT.timer); ctDrop();
  if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); if (typeof hideExplain === 'function') hideExplain(); }
}
function ctLeave() { CT.on = false; CT.gen++; clearTimeout(CT.timer); ctDrop(); bxCloseScreen('counting', CT.fromTable, 'countingBtn'); }
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); ctHide(); }; // eslint-disable-line no-func-assign
}

// Dealing runs in a worker (this same file, js/min/counting.js, loading the robots' scripts): an auction is usually
// under 1 ms but has a tail past 100 ms, and so has the heuristic play of a few tricks. Without workers it falls back
// to slices of ~30 ms on the page.
const CT_IDLE_MS = 30000;
function ctWorker() {
  if (CT.w || CT.noW) return CT.w;
  try {
    const w = new Worker('js/min/counting.js');
    w.onmessage = e => { const m = e.data; if (CT.w === w && m && m.gen === CT.gen && CT.phase === 'dealing') { if (m.d) { if (typeof ltDescsIn === 'function') ltDescsIn(m.d.auction, m.d.vul, m.descs); ctShow(m.d); } else ctSlices(m.gen); } };
    // a late error from a worker already dropped (Leave and back) must not drop the new one (stab4)
    w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (CT.w !== w) return; ctDrop(); CT.noW = true; if (CT.phase === 'dealing') ctSlices(CT.gen); };
    CT.w = w;
  } catch (e) { CT.noW = true; }
  return CT.w;
}
function ctDrop() { clearTimeout(CT.idle); const w = CT.w; CT.w = null; if (w) { w.onmessage = null; w.onerror = e => e.preventDefault(); /* a load error after the drop (importScripts cut off by terminate) is not an uncaught page error (round 25) */ try { w.terminate(); } catch (e) { } } }
function ctShow(d) {
  Object.assign(CT, { d, shown: 1, phase: 'watch', qs: d.qs.map(q => ({ ...q, got: null })) });
  clearTimeout(CT.idle); CT.idle = setTimeout(ctDrop, CT_IDLE_MS);
  ctRender(); ctFocusSoon();
}
// The deal comes in a task of its own (worker message or slice). Focusing at once would force the new screen's layout
// inside it (~30-40 ms at 4x CPU the first time): focus once it is painted, unless the player has moved on. perf14
function ctFocusSoon() {
  const gen = CT.gen, ph = CT.phase, go = () => {
    const a = document.activeElement, r = ctEl('counting');
    if (gen === CT.gen && ph === CT.phase && CT.on && r && (!a || a === document.body || r.contains(a) || !a.getClientRects().length)) ctFocus();
  };
  if (typeof requestAnimationFrame === 'function' && !document.hidden) requestAnimationFrame(() => setTimeout(go, 0)); else go();
}
function ctNext() {
  clearTimeout(CT.timer);
  const gen = ++CT.gen;
  Object.assign(CT, { phase: 'dealing', d: null, shown: 0, qs: [], qi: 0 });
  ctRender();
  const w = ctWorker();
  if (w) { clearTimeout(CT.idle); w.postMessage({ ct: 1, gen, kind: CT.kind, len: CT.len }); }
  else ctSlices(gen);
}
function ctFindLoop(kind, len, t0, msSlice) { // one slice of tries: a problem, or null when the slice is used up
  const end = Date.now() + msSlice;
  while (Date.now() < end) {
    const d = ctMake(Date.now() - t0 > 3000 ? 'any' : kind, len); // a rare kind: after 3 s any contract N-S declare
    if (d) return d;
  }
  return null;
}
function ctSlices(gen) {
  const t0 = Date.now(), slice = () => {
    if (gen !== CT.gen) return;
    const d = ctFindLoop(CT.kind, CT.len, t0, 30);
    if (d) ctShow(d); else CT.timer = setTimeout(slice, 0);
  };
  CT.timer = setTimeout(slice, 0);
}
if (typeof document === 'undefined' && typeof importScripts === 'function') { // the dealing worker
  importScripts('engine.js', 'bidding.js', 'leads.js', 'bots.js');
  const descs = (a, v) => { try { const ms = auctionMetas(a, v); return a.map((x, i) => ({ text: describeCall(a, i, v, ms), alert: (ms[i] && ms[i].alert) || null })); } catch (er) { return null; } }; // = callDescriptions (js/render.js)
  self.onmessage = e => {
    const m = e.data; if (!m || !m.ct) return;
    const t0 = Date.now();
    let d = null;
    try { while (!d && Date.now() - t0 < 10000) d = ctFindLoop(m.kind, m.len, t0, 200); } catch (er) { d = null; }
    self.postMessage({ gen: m.gen, d, descs: d ? descs(d.auction, d.vul) : null }); // the calls explained here: ~20-40 ms less on the page at 4x (perf14)
  };
}

const CT_POS = { N: 'n', E: 'e', S: 's', W: 'w' };
function ctTrickHTML(t, n) {
  const cell = s => { const pc = t.cards.find(x => x.seat === s); return `<div class="ct-c ct-${CT_POS[s]}${t.leader === s ? ' ct-lead' : ''}${t.win === s ? ' ct-win' : ''}" aria-label="${SEAT_NAME[s]}${pc ? ' ' + ctRank(pc.card[1]) + ' of ' + ({ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' })[pc.card[0]] : ''}"><span class="ct-seat">${s}</span>${pc ? `<b>${ctSuit(pc.card[0])}${ctRank(pc.card[1])}</b>` : ''}</div>`; };
  return `<div class="ct-trick" role="group" aria-label="Trick ${n}">${cell('N')}${cell('W')}<div class="ct-mid">${n}</div>${cell('E')}${cell('S')}</div>`;
}
function ctRowHTML(t, n) {
  const order = [0, 1, 2, 3].map(i => t.cards[i]);
  return `<tr><td>${n}</td>${order.map(x => `<td class="${x.seat === t.win ? 'ct-won' : ''}">${x.seat} ${ctSuit(x.card[0])}${ctRank(x.card[1])}</td>`).join('')}</tr>`;
}
function ctRemaining(seat, upto) {
  const used = new Set(); CT.d.tricks.slice(0, upto).forEach(t => t.cards.forEach(x => used.add(x.card)));
  return CT.d.hands[seat].filter(c => !used.has(c));
}
function ctRenderScore() {
  const st = ctStats(), el = ctEl('ctScore'); if (!el) return;
  el.textContent = el.title = st.n ? `Right ${st.good} of ${st.n} (${Math.round(100 * st.good / st.n)}%) · all right ${st.perfect} of ${st.deals} deals · streak ${st.streak}` : ''; // title: phones show one line (style.css)
}
function ctRender() {
  if (!ctEl('counting')) return;
  ctRenderScore();
  const info = ctEl('ctInfo'), tab = ctEl('ctTable'), ask = ctEl('ctAsk'), auc = ctEl('ctAuction');
  if (CT.phase === 'dealing' || !CT.d) { info.textContent = 'Dealing…'; tab.innerHTML = ask.innerHTML = '';
    const aucH = auc.firstChild || auc.style.minHeight ? auc.offsetHeight : 0; /* perf28: an empty auction box with no height held is 0 px high (phone and desktop): no forced layout on a screen's first open */ auc.style.minHeight = aucH ? auc.getBoundingClientRect().height + 'px' : ''; /* exact: offsetHeight rounds, a 1 px jump (round 25) */ setHTML(auc, ''); // keep the old auction's space while waiting: phones show it above the table, which would jump up and back down (ux6)
    return; }
  const d = CT.d, n = d.tricks.length, done = CT.phase === 'done';
  info.innerHTML = `Dealer ${SEAT_NAME[d.dealer]}, ${vulText(d.vul)}. You are South, declaring ${contractHTML(d.contract)}. ${CT.phase === 'watch' ? `Count the cards: questions after trick ${n}.` : ''}`;
  const view = { seats: { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } }, auction: d.auction, phase: 'done' };
  auc.style.minHeight = '';
  setHTML(auc, auctionGridHTML(view, d.auction.slice(), d.dealer, d.vul, 'S')); // the same every trick: not rebuilt (perf14)
  const upto = CT.phase === 'watch' ? CT.shown : n; // hands as they are after the tricks shown so far
  const hand = (s, lab) => `<div class="ct-hand"><div class="lbl">${lab}</div>${rowsHTML(ctRemaining(s, upto))}</div>`;
  const rowsTab = k => `<table class="bp-cmp ct-rows" aria-label="Earlier tricks"><tr><th>#</th><th>Lead</th><th>2nd</th><th>3rd</th><th>4th</th></tr>${d.tricks.slice(0, k).map((x, i) => ctRowHTML(x, i + 1)).join('')}</table>`;
  let mid = '';
  if (CT.phase === 'watch') {
    const t = d.tricks[CT.shown - 1];
    mid = ctTrickHTML(t, CT.shown) + `<div class="row ct-go">${CT.shown < n ? `<button class="btn primary" data-ctstep="1">Next trick</button>` : `<button class="btn primary" data-ctask="1">Questions</button>`}<span class="note">Trick ${CT.shown} of ${n}${t.win ? `, won by ${SEAT_NAME[t.win]}` : ''}</span></div>`;
    if (CT.open && CT.shown > 1) mid += rowsTab(CT.shown - 1);
  } else if (CT.open && !done) mid = rowsTab(n);
  tab.innerHTML = hand('N', 'Dummy (North)') + mid + hand('S', 'You (South)');
  if (CT.phase === 'watch') { ask.innerHTML = ''; return; }
  ask.innerHTML = ctAskHTML();
}
function ctAskHTML() {
  const d = CT.d, rows = CT.qs.map((q, i) => {
    if (q.got == null) return '';
    const ok = q.got === q.ans;
    return `<li class="${ok ? 'ct-ok' : 'ct-no'}">${q.text} You said ${q.got}: <b>${ok ? 'right' : 'the answer is ' + q.ans}</b>. <span class="note">${q.why}</span></li>`;
  }).join('');
  let cur = '';
  if (CT.phase === 'ask') {
    const q = CT.qs[CT.qi], max = Math.max(q.max, q.ans, 9);
    cur = `<div class="ct-q"><p><b>Question ${CT.qi + 1} of ${CT.qs.length}.</b> ${q.text}</p><div class="ct-pad" role="group" tabindex="-1" aria-label="Your answer">${Array.from({ length: Math.min(max, 37) + 1 }, (_, v) => `<button class="btn" data-ctans="${v}">${v}</button>`).join('')}</div>
      <p class="note">Keys: type the number (two digits quickly for 10 and up).</p></div>`;
  } else {
    const right = CT.qs.filter(q => q.got === q.ans).length;
    cur = `<p><b>${right} of ${CT.qs.length} right.</b></p>
      <details class="lt-deal"><summary>The tricks</summary><table class="bp-cmp ct-rows"><tr><th>#</th><th>Lead</th><th>2nd</th><th>3rd</th><th>4th</th></tr>${d.tricks.map((x, i) => ctRowHTML(x, i + 1)).join('')}</table></details>
      <details class="lt-deal"><summary>The deal</summary>${ctDiagramHTML()}</details>
      <div class="row"><button class="btn primary" data-ctnext="1">Next deal</button></div>`;
  }
  return `<div class="bp-res">${rows ? `<ol class="ct-ans">${rows}</ol>` : ''}${cur}</div>`;
}
function ctDiagramHTML() {
  const H = CT.d.hands, h = s => `<div><div class="lbl">${SEAT_NAME[s]} · ${ctPts(H[s])} HCP</div>${rowsHTML(H[s])}</div>`;
  return `<div class="diagram"><div></div>${h('N')}<div></div>${h('W')}<div class="lbl">${contractHTML(CT.d.contract)}</div>${h('E')}<div></div>${h('S')}<div></div></div>`;
}
function ctFocus() {
  const r = ctEl('counting'); if (!r) return;
  // ask: the pad group itself (tabindex -1), not its 0 button, so a stray Enter can't answer 0
  const b = r.querySelector(CT.phase === 'done' ? '[data-ctnext]' : CT.phase === 'ask' ? '.ct-pad' : '[data-ctstep], [data-ctask]');
  if (!b) return;
  b.focus({ preventScroll: true });
  if (CT.phase !== 'watch' && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' }); // phones: the pad / Next deal below the hands
}
function ctAnswer(v) {
  if (CT.phase !== 'ask') return;
  const q = CT.qs[CT.qi]; q.got = v;
  const st = ctStats(); st.n++; if (v === q.ans) st.good++;
  if (typeof progLog === 'function') progLog('count', v === q.ans); // feature: progress
  if (++CT.qi >= CT.qs.length) {
    CT.phase = 'done'; st.deals++;
    if (CT.qs.every(x => x.got === x.ans)) { st.perfect++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
  }
  if (typeof Local !== 'undefined') Local.set('bridge-ct', st);
  ctRender(); ctFocus();
}
function ctClick(e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'ctLeave') ctLeave();
  else if (d.ctstep) { if (CT.phase === 'watch' && CT.shown < CT.d.tricks.length) { CT.shown++; ctRender(); ctFocus(); } }
  else if (d.ctask) { if (CT.phase === 'watch') { CT.phase = 'ask'; ctRender(); ctFocus(); } }
  else if (d.ctans != null) ctAnswer(+d.ctans);
  else if (d.ctnext) ctNext();
  else if (d.alert) { if (ctEl('explainPop')) hideExplain(); else showExplain(b, d.alert); }
  else return;
  e.stopPropagation();
}
const ctDig = { s: '', t: 0, timer: 0 }; // typed digits of an answer
if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-counting]')) startCounting(); });
  // while the screen is open the table's keys must not reach a table left open under it; Escape leaves
  window.addEventListener('keydown', e => {
    const el = ctEl('counting');
    if (!el || el.classList.contains('hidden') || (ctEl('modalRoot') && ctEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (ctEl('explainPop')) hideExplain(); else ctLeave(); return; }
    if (e.repeat) { e.preventDefault(); return; } // a held Enter or digit must not answer or deal again
    if (/select|textarea/i.test(e.target.tagName || '') || (/input/i.test(e.target.tagName || '') && e.target.type !== 'checkbox')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#counting .agrid [data-alert]')) { e.preventDefault(); if (ctEl('explainPop')) hideExplain(); else showExplain(e.target, e.target.dataset.alert); return; }
    if (CT.phase === 'watch' && (e.key === 'ArrowRight' || e.key === 'n' || e.key === 'N')) {
      e.preventDefault(); const b = el.querySelector('[data-ctstep], [data-ctask]'); if (b) b.click();
    } else if (CT.phase === 'done' && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); ctNext(); }
    else if (CT.phase === 'ask' && /^\d$/.test(e.key)) {
      e.preventDefault();
      const q = CT.qs[CT.qi], max = Math.max(q.max, q.ans, 9), now = Date.now();
      clearTimeout(ctDig.timer);
      const s = (now - ctDig.t < 900 ? ctDig.s : '') + e.key;
      Object.assign(ctDig, { s, t: now });
      const go = () => { ctDig.s = ''; ctDig.t = 0; if (CT.phase === 'ask') ctAnswer(+s); };
      if (s[0] === '0' || +(s + '0') > max || s.length >= 2) go(); // no longer number possible: answer now
      else ctDig.timer = setTimeout(go, 900);
    }
  }, true);
}

if (typeof module !== 'undefined') module.exports = { ctAuction, ctTurn, ctTry, ctPlay, ctFacts, ctQuestions, ctMake, CT_LENS };
