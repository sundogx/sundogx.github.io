/* feature: solver */
// ===== Double-dummy solver: set up any deal and play it out with every card's tricks shown =====
// Like BBO's handviewer solver, Funbridge's deal analysis and Bridge Solver Online: type the four hands (or deal the
// rest at random, paste a PBN / LIN / handviewer link / deal link, or take the last board at the table), see the
// double-dummy table and par, tap a number to play that contract, and each legal card of the player to move shows the
// tricks declarer takes if it is played (best cards marked). Back / Forward step through the play (a loaded board's
// own play is the Forward line, so a played board can be replayed from any trick); Best card plays a best card.
// The table comes from the hand record's workers (requestDD in js/analysis.js); the card solves from a small worker of
// its own (the same few lines as js/learn.js's: wasm/compiled.js, engine.js, ddplay.js). Its styles are injected here,
// so the first page load carries none of this (loaded after the load event by index.html's perf15 loader).
// The pure helpers at the top run in Node (tests/solvertest.js).
const SV = {
  on: false, fromTable: false, phase: 'edit', // 'edit' or 'play'
  txt: { N: '', E: '', S: '', W: '' }, dealer: 'N', vul: 'None', msg: '',
  hands: null, contract: null, play: null, redo: [], res: new Map(), cur: null, want: null, w: null, failed: false, poll: 0, idle: 0, wait: 0,
};
const SV_STRAINS = ['N', 'S', 'H', 'D', 'C'];
const SV_VULS = [['None', 'Nobody'], ['NS', 'N-S'], ['EW', 'E-W'], ['Both', 'Both']];

// ---- Pure helpers ----
// a hand of 0-13 cards: "AKQ2 J54 T92 832" (spades first, a dash for a void), "S AKQ2 H J54 ...", "AKQ2.J54.T92.832", suit symbols
function svParse(str) {
  let s = String(str || '').toUpperCase().replace(/10/g, 'T').replace(/♠/g, ' S ').replace(/♥/g, ' H ').replace(/♦/g, ' D ').replace(/♣/g, ' C ');
  if (!s.trim()) return { cards: [] };
  let groups;
  if (/[SHDC]/.test(s)) {
    const m = {}; let cur = null;
    for (const ch of s.replace(/[:,.]/g, ' ')) {
      if ('SHDC'.includes(ch)) { cur = ch; m[cur] = m[cur] || ''; }
      else if (/[AKQJT2-9]/.test(ch)) { if (!cur) return { error: 'Put a suit letter before each suit' }; m[cur] += ch; }
      else if (!/[\s\-—]/.test(ch)) return { error: `"${ch}" isn't a card rank` };
    }
    groups = SUITS.map(x => m[x] || '');
  } else {
    // dots (PBN, AKQ2..T92.832): each dot ends a suit, so an empty group is a void; else spaces (a dash alone is a void)
    // and a dash between two suits (AKQ2—J54) also separates them
    groups = s.includes('.') ? s.split('.').map(g => g.replace(/[\s\-—]/g, ''))
      : s.trim().split(/[\s,/|]+/).filter(Boolean).flatMap(g => /^[-—]+$/.test(g) ? [''] : g.split(/[-—]+/));
    if (groups.length > 4) return { error: 'Four suits at most, spades first' };
    while (groups.length < 4) groups.push('');
  }
  const cards = [];
  for (let i = 0; i < 4; i++) for (const r of groups[i].replace(/[-—]/g, '')) {
    if (!RANKS.includes(r)) return { error: `"${r}" isn't a card rank` };
    const c = SUITS[i] + r;
    if (cards.includes(c)) return { error: `${SYM[SUITS[i]]}${rankLabel(r)} is there twice` };
    cards.push(c);
  }
  if (cards.length > 13) return { error: `${cards.length} cards; a hand has 13` };
  return { cards: sortHand(cards) };
}
const svText = cards => SUITS.map(s => cards.filter(c => c[0] === s).sort((a, b) => rankOf(b) - rankOf(a)).map(c => c[1]).join('') || '-').join(' ');
// the four texts -> { hands (partial), errs: { seat: text }, dup: card given twice, full: all 52 placed }
function svRead(txt) {
  const hands = {}, errs = {}, seen = {};
  let dup = null;
  for (const s of SEATS) {
    const r = svParse(txt[s]);
    if (r.error) { errs[s] = r.error; hands[s] = []; continue; }
    hands[s] = r.cards;
    for (const c of r.cards) { if (seen[c] && !dup) dup = { card: c, seats: [seen[c], s] }; seen[c] = s; }
  }
  const full = !dup && !Object.keys(errs).length && SEATS.every(s => hands[s].length === 13);
  return { hands, errs, dup, full };
}
// deal the cards nobody holds to the hands short of 13, at random
function svFill(hands, rand = Math.random) {
  const used = new Set(SEATS.flatMap(s => hands[s]));
  if (used.size !== SEATS.reduce((n, s) => n + hands[s].length, 0)) return null; // a card given twice
  const rest = [];
  for (const s of SUITS) for (const r of RANKS) if (!used.has(s + r)) rest.push(s + r);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  const out = {};
  for (const s of SEATS) { out[s] = hands[s].slice(); while (out[s].length < 13 && rest.length) out[s].push(rest.pop()); out[s] = sortHand(out[s]); }
  return SEATS.every(s => out[s].length === 13) ? out : null;
}
// the solver's job for the position after `play` (as js/learn.js builds it): every card the player to move may play
function svJob(hands, contract, play) {
  const mover = playTurn(play, contract), left = {};
  SEATS.forEach(s => { left[s] = remainingHand(hands, play, s); });
  const tr = currentTrick(play), trick = tr ? tr.cards.map(pc => pc.card) : [];
  return { trump: DD_TRUMP[contract.strain], first: SEATS.indexOf(tr ? tr.leader : mover), trick, pbn: ddPBN(left), hands: left, mover };
}
// a solve's result ({ card: tricks for the mover's side from here, the current trick included }) -> declarer's total tricks per card
function svDeclTricks(r, contract, play, mover) {
  const won = tricksWon(play, contract), left = 13 - completedTricks(play).length, out = {};
  const onDecl = sameSide(mover, contract.declarer);
  for (const c in r) out[c] = won.decl + (onDecl ? r[c] : left - r[c]);
  return out;
}
// polish31: DDS throws on positions where each hand holds one suit and no suit is in two hands (the deal of four whole
// suits, and every position of its play), so the Solver said "isn't available" there. Such a position has one line of
// play: nobody can follow the suit led, so the trump holder ruffs if he can, else the leader wins, and which card a
// hand plays doesn't matter. Its result, as the worker's ({ card: tricks for the mover's side, the current trick
// included }), or null for any other position.
function svDirect(job) {
  const suit = {}, used = new Set();
  for (const s of SEATS) { const ss = new Set(job.hands[s].map(c => c[0])); if (ss.size > 1) return null; const x = [...ss][0] || null; if (x && used.has(x)) return null; if (x) used.add(x); suit[s] = x; }
  if (job.trick.some((c, i) => SEATS.some(q => q !== SEATS[(job.first + i) & 3] && suit[q] === c[0]))) return null; // (nobody else could follow the trick's cards)
  const tr = 'SHDC'[job.trump] || null, n = {}; SEATS.forEach(s => { n[s] = job.hands[s].length; });
  let leader = SEATS[job.first], cards = job.trick.slice(), mine = 0;
  do {
    while (cards.length < 4) { const s = SEATS[(SEATS.indexOf(leader) + cards.length) & 3]; if (!n[s]) return null; n[s]--; cards.push(suit[s]); }
    // the trick's winner by rank and trumps: on the last trick two cards of a suit may already be on the table (review
    // r31 F1: E's ♠K over N's ♠2); a card added here is a bare suit letter (rank -1), and nobody else holds its suit
    let w = 0; for (let k = 1; k < 4; k++) { const a = cards[w], b = cards[k]; if (b[0] === a[0] ? rankOf(b) > rankOf(a) : b[0] === tr) w = k; }
    leader = SEATS[(SEATS.indexOf(leader) + w) & 3]; cards = [];
    if (sameSide(leader, job.mover)) mine++;
  } while (SEATS.some(s => n[s]));
  const r = {}; for (const c of job.hands[job.mover]) r[c] = mine;
  return r;
}
// the best cards for the player to move (most tricks for declarer's side, or fewest for the defence)
function svBest(decl, mover, contract) {
  const v = Object.values(decl); if (!v.length) return [];
  const best = sameSide(mover, contract.declarer) ? Math.max(...v) : Math.min(...v);
  return Object.keys(decl).filter(c => decl[c] === best);
}
const svKey = (hands, contract, play) => `${handsKey(hands)}/${contract.strain}${contract.declarer}/${play.tricks.map(t => t.cards.map(pc => pc.card).join('')).join('')}`;
const svCards = play => play.tricks.flatMap(t => t.cards.map(pc => pc.card));
// replay a list of cards from the start, stopping at the first that isn't legal
function svReplay(hands, contract, cards) {
  const play = { tricks: [] };
  for (const c of cards) {
    if (completedTricks(play).length === 13) break;
    const seat = playTurn(play, contract);
    if (!legalPlays(hands, play, contract, seat).includes(c)) break;
    applyPlay(play, contract, seat, c);
  }
  return play;
}

// ---- The screen ----
const svEl = id => document.getElementById(id);
const svSuit = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${SYM[s]}</span>`;
const svCardTxt = c => `${svSuit(c[0])}${rankLabel(c[1])}`;
function svSave() { try { localStorage.setItem('bridge-sv', JSON.stringify({ txt: SV.txt, dealer: SV.dealer, vul: SV.vul })); } catch (e) { } }
function svLoad() {
  try {
    const v = JSON.parse(localStorage.getItem('bridge-sv') || 'null');
    if (v && v.txt) { SEATS.forEach(s => { SV.txt[s] = String(v.txt[s] || '').slice(0, 60); }); }
    if (v && SEATS.includes(v.dealer)) SV.dealer = v.dealer;
    if (v && SV_VULS.some(x => x[0] === v.vul)) SV.vul = v.vul;
  } catch (e) { }
}
const SV_CSS = `#solver{max-width:980px;margin:0 auto;padding:12px}
#solver .topbar select{font:inherit;font-size:13px;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:3px 4px}
.sv-wrap{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}.sv-main{flex:1 1 360px;min-width:0}.sv-side{flex:0 0 270px;min-width:0}
.sv-hands{display:grid;grid-template-columns:1fr 1fr;gap:8px 12px;margin:6px 0}
.sv-hands label{display:block;font-size:13px;color:var(--ink-soft)}.sv-hands input{font-family:ui-monospace,monospace;font-size:15px;padding:6px 8px}
.sv-hands .sv-st{display:block;font-size:12px;min-height:1.45em;color:var(--ink-soft)}.sv-hands .sv-bad{color:var(--vul)}
.sv-opts{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;margin:6px 0;font-size:14px}
.sv-opts select{font:inherit;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:4px}
.sv-btns{display:flex;flex-wrap:wrap;gap:8px;margin:8px 0}
#solver textarea{width:100%;box-sizing:border-box;font:13px ui-monospace,monospace;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:6px;padding:6px}
.sv-msg{min-height:1.45em;margin:4px 0}
.sv-tab{border-collapse:collapse;margin:4px 0}.sv-tab th,.sv-tab td{padding:2px;text-align:center;border-bottom:1px solid var(--line)}.sv-tab th{font-weight:600;padding:2px 6px}
.sv-tab .red{color:var(--card-red)}
.sv-tab button{min-width:40px;min-height:34px;border:1px solid var(--line);border-radius:6px;background:var(--panel-2);font-weight:600}
.sv-tab button.mk{background:#d8efdf;color:#0b3d1d}.sv-tab button.on{outline:3px solid var(--brass);outline-offset:-1px}
.sv-par{margin:4px 0}
.sv-dia{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);grid-template-rows:auto auto auto;gap:6px;align-items:center;justify-items:center;margin:6px 0}
.sv-dia .sv-h{min-width:0;max-width:100%}.sv-dia .lbl{font-size:12px;color:var(--ink-soft);text-align:center}.sv-dia .lbl b{color:var(--ink)}
.sv-dia .rows{border:1px solid var(--line);font-size:16px;padding:2px 6px;min-width:0}.sv-dia .rows .rr{gap:0 1px}.sv-dia .rows .rk{padding:1px 2px;min-width:15px}
.sv-dia .rows .red{color:#d32f2f}
.sv-dia .rows .rk,.sv-dia .rows .rk.play{min-width:24px;min-height:24px;padding:0 2px;text-align:center;line-height:24px}
.sv-state select{font:inherit;font-size:16px;min-height:30px;padding:2px 6px;color:var(--ink);background:var(--panel);border:1px solid var(--line);border-radius:6px;vertical-align:middle}
.sv-n{grid-area:1/2}.sv-w{grid-area:2/1;justify-self:start}.sv-e{grid-area:2/3;justify-self:end}.sv-s{grid-area:3/2}
.sv-tr{grid-area:2/2;display:grid;grid-template-columns:repeat(3,40px);grid-template-rows:repeat(3,30px);gap:2px;align-items:center;justify-items:center}
.sv-tc{width:40px;height:30px;border:1px solid var(--line);border-radius:5px;background:#fff;color:#000;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:600}
.sv-tc .red{color:#d32f2f}.sv-tc.empty{background:none;border-style:dashed;color:var(--ink-soft);font-weight:400;font-size:11px}
.sv-tc.lead{box-shadow:inset 0 0 0 2px #1f5fae}
.sv-t1{grid-area:1/2}.sv-t4{grid-area:2/1}.sv-t2{grid-area:2/3}.sv-t3{grid-area:3/2}.sv-tm{grid-area:2/2;font-size:11px;color:var(--ink-soft);text-align:center;line-height:1.1}
.sv-ctl{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}
.sv-state{margin:4px 0;min-height:2.9em;line-height:1.45}
.sv-move{border:1px solid var(--line);border-radius:8px;padding:8px;background:var(--panel-2);min-height:210px}
.sv-move .note{min-height:1.45em;line-height:1.45}
.sv-move h3{font-size:14px;margin:0 0 6px}
.sv-cards{display:flex;flex-wrap:wrap;gap:6px}
.sv-cards button{display:flex;flex-direction:column;align-items:center;min-width:44px;min-height:52px;padding:3px 4px;border:1px solid var(--line);border-radius:6px;background:#fff;color:#000;font-weight:700;font-size:16px;line-height:1.2}
.sv-cards button .red{color:#d32f2f}.sv-cards button small{display:block;height:17px;line-height:17px;font-size:13px;font-weight:600;color:#444;min-width:1.2em}
.sv-cards button.best{border:2px solid #2e7d4f;background:#e6f4ea}.sv-cards button.best small{color:#0b5a2a}
.sv-cards button.next{box-shadow:0 0 0 3px var(--brass)}
.sv-tricks{font-size:13px}.sv-tricks td,.sv-tricks th{padding:1px 6px}.sv-tricks .w{font-weight:700}.sv-tricks .red{color:var(--card-red)}
@media (prefers-color-scheme:dark){.sv-tab button.mk{background:#1f4d30;color:#e4ebe6}.sv-tab .red,.sv-tricks .red{color:#ff7a70}.sv-tc.lead{box-shadow:inset 0 0 0 2px #7fb0f0}}
@media (hover:none){.sv-keys{display:none}}
@media (max-width:640px){#solver{padding:8px}.sv-state{min-height:4.35em}#solver .topbar{flex-wrap:wrap}.sv-side{flex:1 1 100%}.sv-dia{gap:4px}.sv-dia .rows{font-size:15px;padding:2px 3px}.sv-n,.sv-s{grid-column:1/-1}.sv-dia .rows .s{width:13px}.sv-tr{grid-template-columns:repeat(3,34px);grid-template-rows:repeat(3,28px)}.sv-tc{width:34px;height:28px;font-size:14px}}`;

function svBuild() {
  if (svEl('solver')) return;
  if (!svEl('svCss')) { const st = document.createElement('style'); st.id = 'svCss'; st.textContent = SV_CSS; document.head.appendChild(st); }
  svLoad();
  const s = document.createElement('section');
  s.id = 'solver'; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt"><h2 style="font-size:inherit;margin:0;display:inline">Double-dummy solver</h2></span>
    <button class="btn small hidden" id="svEdit">Edit deal</button><button class="btn small" id="svLeave">Leave</button></div>
    <div class="sv-wrap"><div class="sv-main" id="svMain"></div><div class="sv-side" id="svSide"></div></div>`;
  svEl('tableView').after(s);
  s.addEventListener('click', svClick);
  s.addEventListener('input', e => {
    const seat = e.target.dataset && e.target.dataset.svin; if (!seat) return;
    SV.txt[seat] = e.target.value; SV.msg = ''; svSave(); svStatus();
  });
  s.addEventListener('change', e => {
    if (e.target.id === 'svDealer') { SV.dealer = e.target.value; svSave(); svSide(); }
    else if (e.target.id === 'svVul') { SV.vul = e.target.value; svSave(); svSide(); }
    else if (e.target.id === 'svLevel' && SV.contract) { SV.contract = { ...SV.contract, level: +e.target.value }; svRenderPlay(); }
  });
}
function startSolver(h) {
  svBuild();
  SV.back = null; // ux33: set by "Play it out in the solver" (below) to reopen its hand record on Leave
  if (h && !svFull(h)) h = null;
  SV.failed = false; // a solver failure earlier is tried again
  SV.fromTable = bxOpenScreen('solver');
  SV.on = true;
  if (h && h.hands) svFrom(h); else { SV.phase = 'edit'; svRender(); }
  // on a touch phone the focus goes to a button, not the North box: a text box would bring up the keyboard over the screen
  const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse) and (hover: none)').matches;
  const f = SV.phase === 'edit' ? document.querySelector(touch ? '#solver [data-svrand]' : '#solver [data-svin="N"]') : null;
  if (f) f.focus({ preventScroll: true });
}
function svStop() { SV.on = false; clearTimeout(SV.poll); SV.pollKey = null; clearTimeout(SV.wait); SV.cur = SV.want = null; svDrop(); }
function svLeave() { const back = SV.back; SV.back = null; svStop(); bxCloseScreen('solver', SV.fromTable, 'solverBtn'); if (back) back(); }
function svHide() { const el = svEl('solver'); SV.back = null; svStop(); if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); if (typeof hideExplain === 'function') hideExplain(); } }
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); svHide(); }; // eslint-disable-line no-func-assign
}

// a board with all four hands known (an online table's record may hide some)
const svFull = h => !!(h && h.hands && SEATS.every(s => Array.isArray(h.hands[s]) && h.hands[s].length === 13 && h.hands[s].every(c => cardIx(c) >= 0)) && new Set(SEATS.flatMap(s => h.hands[s])).size === 52);
// a board (a hand record, a pasted deal): its hands, dealer and vulnerability; its contract and play, if any, to replay
function svFrom(h) {
  SEATS.forEach(s => { SV.txt[s] = svText(h.hands[s]); });
  if (SEATS.includes(h.dealer)) SV.dealer = h.dealer;
  if (SV_VULS.some(x => x[0] === h.vul)) SV.vul = h.vul;
  svSave();
  const hands = {}; SEATS.forEach(s => { hands[s] = sortHand(h.hands[s]); });
  SV.hands = hands; SV.msg = '';
  if (h.contract && h.contract.strain) {
    const c = { level: h.contract.level, strain: h.contract.strain, declarer: h.contract.declarer, doubled: h.contract.doubled || 0 };
    const cards = (h.tricks || []).flatMap(t => t.cards.map(pc => pc.card));
    svStartPlay(c, cards);
  } else { SV.phase = 'edit'; svRender(); }
}
function svRender() {
  if (!svEl('solver')) return;
  svEl('svEdit').classList.toggle('hidden', SV.phase !== 'play');
  if (SV.phase === 'play') svRenderPlay(); else svRenderEdit();
  svSide();
}
function svRenderEdit() {
  const opt = (v, cur, lab) => `<option value="${v}"${v === cur ? ' selected' : ''}>${lab}</option>`;
  const inp = s => `<div><label for="svIn${s}">${SEAT_NAME[s]}</label><input type="text" id="svIn${s}" data-svin="${s}" value="${(SV.txt[s] || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" placeholder="AKQ2 J54 T92 832" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-describedby="svSt${s}"><span class="sv-st" id="svSt${s}"></span></div>`;
  const last = typeof T !== 'undefined' && T && T.history && T.history.length && svFull(T.history[T.history.length - 1]);
  svEl('svMain').innerHTML = `<p class="note" style="margin:2px 0">Type each hand, spades first (<code>AKQ2 J54 T92 832</code>, a dash for a void), or only some cards and deal the rest at random. Then tap a number in the table to play that contract.</p>
    <div class="sv-hands">${inp('N')}${inp('E')}${inp('W')}${inp('S')}</div>
    <div class="sv-opts"><label>Dealer <select id="svDealer">${SEATS.map(s => opt(s, SV.dealer, SEAT_NAME[s])).join('')}</select></label>
      <label>Vulnerable <select id="svVul">${SV_VULS.map(([v, l]) => opt(v, SV.vul, l)).join('')}</select></label></div>
    <div class="sv-btns"><button class="btn" data-svfill="1">Deal the rest at random</button><button class="btn" data-svrand="1">New random deal</button><button class="btn" data-svclear="1">Clear</button>${last ? '<button class="btn" data-svlast="1">Last board at the table</button>' : ''}</div>
    <details id="svPaste"><summary>Paste a deal (PBN, LIN, BBO handviewer link or a deal link)</summary>
      <textarea id="svPasteIn" rows="4" aria-label="A deal in PBN or LIN, or a link" placeholder="[Deal &quot;N:…&quot;] or md|…| or https://…"></textarea>
      <div class="sv-btns"><button class="btn small" data-svpaste="1">Load the deal</button></div></details>
    <p class="sv-msg" id="svMsg" role="status"></p>`;
  svStatus();
}
// the line under each hand, the message, and the table when all 52 cards are placed
function svStatus() {
  const r = svRead(SV.txt);
  for (const s of SEATS) {
    const el = svEl('svSt' + s); if (!el) continue;
    const n = r.hands[s].length, err = r.errs[s] || (r.dup && r.dup.seats.includes(s) ? `${svCardTxt(r.dup.card)} is in ${SEAT_NAME[r.dup.seats[0]]}'s and ${SEAT_NAME[r.dup.seats[1]]}'s hands` : '');
    el.className = 'sv-st' + (err ? ' sv-bad' : '');
    el.innerHTML = err || (n === 13 ? `13 cards, ${hcp(r.hands[s])} HCP` : `${n} card${n === 1 ? '' : 's'}`);
  }
  const was = SV.hands && handsKey(SV.hands);
  SV.hands = r.full ? r.hands : null;
  if (SV.phase === 'edit') { const m = svEl('svMsg'); if (m) m.innerHTML = SV.msg; }
  if ((SV.hands && handsKey(SV.hands)) !== was) svSide();
}

// ---- The table and par (the hand record's analysis workers) ----
function svSide() {
  const el = svEl('svSide'); if (!el) return;
  clearTimeout(SV.poll);
  const h = SV.hands;
  const head = `<h3 style="margin:0 0 4px;font-size:15px">Tricks double dummy</h3>`;
  if (!h) { el.innerHTML = head + svTableHTML(null) + '<p class="note sv-par">The table shows when all four hands have 13 cards.</p>'; return; }
  if (typeof DD !== 'undefined' && DD.failed) { el.innerHTML = head + '<p class="note">Double-dummy analysis isn\'t available in this browser.</p>'; return; }
  let en = ddEntry(h);
  if (!en || !en.done) requestDD(h, true);
  en = ddEntry(h);
  if (en && en.failed) { el.innerHTML = head + '<p class="note">Double-dummy analysis isn\'t available for this deal.</p>'; return; } // (qa31: one deal the solver can't do, js/analysis.js ddDealFail)
  const par = en && en.done ? parScore(en.table, SV.vul) : null;
  const parHTML = !par ? 'Working out the table…' : !par.contract ? 'Par: passed out'
    : `Par: ${par.text.replace(/[♥♦]/, m => `<span class="red">${m}</span>`)}, N-S ${par.scoreNS > 0 ? '+' : ''}${par.scoreNS}`;
  el.innerHTML = head + svTableHTML(en) + `<p class="note sv-par">${parHTML}</p>
    <p class="note" style="margin:2px 0">${SV.phase === 'play' ? 'Tap another number to play that contract instead.' : 'Tap a number to play that contract from the opening lead.'}</p>`;
  if (!en || !en.done) {
    const k = handsKey(h);
    if (SV.pollKey !== k) { SV.pollKey = k; SV.pollT0 = Date.now(); }
    if (Date.now() - SV.pollT0 < 120e3) SV.poll = setTimeout(svSide, 250);
    else { const p = el.querySelector('.sv-par'); if (p) p.textContent = 'The table isn\'t available now: change the deal or open the solver again to retry.'; SV.pollKey = null; }
  }
}
function svTableHTML(en) {
  const c = SV.phase === 'play' && SV.contract;
  const rows = ['N', 'S', 'E', 'W'].map(d => `<tr><th scope="row">${d}</th>${SV_STRAINS.map(st => {
    const v = en && en.table[d][st];
    const lab = `${SEAT_NAME[d]} declares ${STRAIN_WORD[st]}`;
    if (v === undefined || v === null) return `<td><button disabled aria-label="${lab}">${en ? '…' : '–'}</button></td>`;
    return `<td><button class="${v >= 7 ? 'mk' : ''}${c && c.declarer === d && c.strain === st ? ' on' : ''}" data-svplay="${d}${st}" aria-label="${lab}: ${v} tricks. Play it">${v}</button></td>`;
  }).join('')}</tr>`).join('');
  return `<table class="sv-tab" aria-label="Tricks for each declarer and strain"><tr><td></td>${SV_STRAINS.map(st => `<th scope="col">${st === 'N' ? 'NT' : svSuit(st)}</th>`).join('')}</tr>${rows}</table>`;
}

// ---- Playing it out ----
function svStartPlay(contract, redoCards = []) {
  if (!SV.hands) return;
  if (!contract.level) {
    const en = ddEntry(SV.hands), t = en && en.table[contract.declarer][contract.strain];
    contract.level = Number.isInteger(t) ? Math.min(7, Math.max(1, t - 6)) : 1;
  }
  SV.contract = { doubled: 0, ...contract };
  SV.play = { tricks: [] };
  SV.redo = redoCards.slice().reverse(); // the Forward line: a loaded board's own play (the next card last)
  SV.phase = 'play';
  svRender();
}
function svMover() { return SV.play && completedTricks(SV.play).length < 13 ? playTurn(SV.play, SV.contract) : null; }
function svLegal() { const m = svMover(); return m ? legalPlays(SV.hands, SV.play, SV.contract, m) : []; }
function svPlayCard(card, keepRedo) {
  const m = svMover(); if (!m || !svLegal().includes(card)) return;
  if (!keepRedo) { if (SV.redo.length && SV.redo[SV.redo.length - 1] === card) SV.redo.pop(); else SV.redo = []; }
  applyPlay(SV.play, SV.contract, m, card);
  svRenderPlay(card);
}
function svBack(all) {
  const cards = svCards(SV.play); if (!cards.length) return;
  const keep = all ? 0 : cards.length - 1;
  for (let i = cards.length - 1; i >= keep; i--) SV.redo.push(cards[i]);
  SV.play = svReplay(SV.hands, SV.contract, cards.slice(0, keep));
  svRenderPlay();
}
function svForward() { if (SV.redo.length) { const c = SV.redo.pop(); if (svLegal().includes(c)) svPlayCard(c, true); else SV.redo = []; } }
function svBestCard() {
  const m = svMover(); if (!m) return;
  const r = SV.res.get(svKey(SV.hands, SV.contract, SV.play)); if (!r) return;
  const best = svBest(r, m, SV.contract); if (!best.length) return;
  // the lowest of the best cards (the usual choice among equals), in the order the hand shows them
  const pick = best.slice().sort((a, b) => UI_SUITS.indexOf(a[0]) - UI_SUITS.indexOf(b[0]) || rankOf(a) - rankOf(b))[0];
  const red = SV.redo.length && best.includes(SV.redo[SV.redo.length - 1]) ? SV.redo[SV.redo.length - 1] : pick;
  svPlayCard(red);
}
function svHandHTML(seat, legal) {
  const left = remainingHand(SV.hands, SV.play, seat);
  return `<div class="rows">${UI_SUITS.map(s => {
    const cs = left.filter(c => c[0] === s).sort((a, b) => rankOf(b) - rankOf(a));
    const ranks = cs.length ? cs.map(c => legal.includes(c)
      ? `<button class="rk play${c[1] === 'T' ? ' ten' : ''}" data-svc="${c}" aria-label="${rankLabel(c[1])} of ${STRAIN_WORD[s]}">${rankLabel(c[1])}</button>`
      : `<span class="rk${c[1] === 'T' ? ' ten' : ''}">${rankLabel(c[1])}</span>`).join('') : '<span class="void">–</span>';
    return `<div class="r"><span class="s ${isRed(s) ? 'red' : ''} s-${s}"><span aria-hidden="true">${SYM[s]}</span><span class="sr">${STRAIN_WORD[s]}</span></span><span class="rr">${ranks}</span></div>`;
  }).join('')}</div>`;
}
function svRenderPlay(justPlayed) {
  if (!svEl('solver') || !SV.play) return;
  const c = SV.contract, play = SV.play, mover = svMover(), legal = svLegal();
  const done = completedTricks(play).length, won = tricksWon(play, c);
  const tr = play.tricks[play.tricks.length - 1];
  const showTr = tr && (tr.cards.length < 4 || !mover || done) ? tr : null; // the last full trick stays until the next card
  const pos = { N: 1, E: 2, S: 3, W: 4 };
  const cell = s => { const pc = showTr && showTr.cards.find(x => x.seat === s);
    return `<div class="sv-tc sv-t${pos[s]}${pc ? '' : ' empty'}${showTr && showTr.leader === s ? ' lead' : ''}"><span class="sr">${SEAT_NAME[s]}${pc ? ' ' + cardWords(pc.card) : ', no card yet'}</span><span aria-hidden="true">${pc ? svCardTxt(pc.card) : s}</span></div>`; };
  const trickHTML = `<div class="sv-tr" role="group" aria-label="${showTr ? `Trick ${play.tricks.length}` : 'The trick'}">${cell('N')}${cell('W')}<div class="sv-tm">${showTr && showTr.cards.length === 4 ? 'won by<br>' + trickWinner(showTr, c.strain) : ''}</div>${cell('E')}${cell('S')}</div>`;
  const hand = s => `<div class="sv-h sv-${s.toLowerCase()}"><div class="lbl">${s === mover ? '<b>' : ''}${SEAT_NAME[s]}${s === c.declarer ? ' (declarer)' : s === partnerOf(c.declarer) ? ' (dummy)' : ''}${s === mover ? '</b> to play' : ''}</div>${svHandHTML(s, s === mover ? legal : [])}</div>`;
  const need = c.level + 6, left = 13 - done;
  const r = mover ? SV.res.get(svKey(SV.hands, c, play)) : null;
  const now = mover ? (r ? (sameSide(mover, c.declarer) ? Math.max(...Object.values(r)) : Math.min(...Object.values(r))) : null) : won.decl;
  const lvlSel = `<select id="svLevel" aria-label="Contract level">${[1, 2, 3, 4, 5, 6, 7].map(l => `<option value="${l}"${l === c.level ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  const verdict = n => n == null ? '' : n >= need ? (n === need ? 'makes exactly' : `makes with ${n - need} overtrick${n - need === 1 ? '' : 's'}`) : `goes ${need - n} down`;
  const state = `<div class="sv-state"><b>${contractHTML({ ...c, level: c.level })}</b> · level ${lvlSel} · needs ${need} tricks.<br>
    Tricks: declarer ${won.decl}, defence ${won.def}${left ? `, ${left} to play` : ''}. ${mover ? (now == null ? 'Double dummy from here: …' : `Double dummy from here: ${now} tricks, ${verdict(now)}.`) : `Result: ${verdict(won.decl)}, N-S ${scoreNS(c, won.decl, SV.vul) > 0 ? '+' : ''}${scoreNS(c, won.decl, SV.vul)}.`}</div>`;
  let move;
  if (!mover) move = `<h3>All 13 tricks played.</h3><p class="note">Back steps through the play again.</p>`;
  else {
    const nextC = SV.redo.length ? SV.redo[SV.redo.length - 1] : null;
    const best = r ? svBest(r, mover, c) : [];
    const cards = legal.slice().sort((a, b) => UI_SUITS.indexOf(a[0]) - UI_SUITS.indexOf(b[0]) || rankOf(b) - rankOf(a));
    move = `<h3>${SEAT_NAME[mover]} to play: tricks for declarer after each card</h3><div class="sv-cards" role="group" aria-label="${SEAT_NAME[mover]}'s cards">${cards.map(x => {
      const v = r ? r[x] : null, b = best.includes(x);
      return `<button data-svc="${x}" class="${b ? 'best' : ''}${x === nextC ? ' next' : ''}"><span aria-hidden="true">${svSuit(x[0])}</span>${rankLabel(x[1])}<span class="sr"> of ${STRAIN_WORD[x[0]]}</span><small>${v == null ? '·' : v}<span class="sr">${v == null ? '' : ` trick${v === 1 ? '' : 's'} for declarer${b ? ', best' : ''}`}${x === nextC ? ', played next' : ''}</span></small></button>`;
    }).join('')}</div><p class="note" style="margin:6px 0 0">${r ? `Green: best for ${sameSide(mover, c.declarer) ? 'declarer' : 'the defence'}.${nextC ? ' Gold: the board\'s next card.' : ''}` : (SV.failed ? 'The solver isn\'t available in this browser.' : 'Solving…')}</p>`;
  }
  const rows = play.tricks.map((t, i) => `<tr><td>${i + 1}</td>${t.cards.map(pc => `<td class="${t.cards.length === 4 && trickWinner(t, c.strain) === pc.seat ? 'w' : ''}">${pc.seat} ${svCardTxt(pc.card)}</td>`).join('')}</tr>`).join('');
  const focusSel = document.activeElement && document.activeElement.closest && document.activeElement.closest('#solver') ? svFocusKey(document.activeElement) : null;
  svEl('svMain').innerHTML = `${state}
    <div class="sv-dia">${hand('N')}${hand('W')}${trickHTML}${hand('E')}${hand('S')}</div>
    <div class="sv-ctl"><button class="btn small" data-svstart="1" ${play.tricks.length ? '' : 'disabled'} title="Back to the opening lead (Home)"><span aria-hidden="true">|◀</span> Start</button><button class="btn small" data-svback="1" ${play.tricks.length ? '' : 'disabled'} title="Back one card (←)"><span aria-hidden="true">◀</span> Back</button><button class="btn small" data-svfwd="1" ${SV.redo.length && mover ? '' : 'disabled'} title="Forward one card (→)">Forward <span aria-hidden="true">▶</span></button><button class="btn small primary" data-svbest="1" ${mover && r ? '' : 'disabled'} title="Play a best card (B)">Best card</button><span class="note sv-keys">Keys: ← → Home, B</span></div>
    <div class="sv-move" aria-live="off">${move}</div>
    ${rows ? `<details class="lt-deal"${SV.openTricks ? ' open' : ''} id="svTricks"><summary>The tricks</summary><table class="bp-cmp sv-tricks"><tr><th>#</th><th>Lead</th><th>2nd</th><th>3rd</th><th>4th</th></tr>${rows}</table></details>` : ''}`;
  // the diagram keeps the tallest height it had since this contract's play began (at this width): hands only get
  // shorter as cards go, and each wrapped line less moved the card buttons below by 24 px (review r31 F5)
  const dia = document.querySelector('#solver .sv-dia');
  if (dia) {
    const dk = SEATS.map(x => SV.hands[x].join('')).join('|') + c.declarer + c.strain + '@' + window.innerWidth;
    if (SV.diaKey !== dk) { SV.diaKey = dk; SV.diaH = 0; }
    if (SV.diaH) dia.style.minHeight = SV.diaH + 'px';
    SV.diaH = Math.max(SV.diaH, dia.offsetHeight);
  }
  const det = svEl('svTricks'); if (det) det.addEventListener('toggle', () => { SV.openTricks = det.open; });
  if (focusSel) { const f = document.querySelector(focusSel); if (f && !f.disabled) f.focus({ preventScroll: true }); else { const g = document.querySelector('#solver .sv-cards button') || document.querySelector('#solver [data-svback]'); if (g) g.focus({ preventScroll: true }); } }
  if (justPlayed && typeof srQueue === 'function') { const last = svCards(play).slice(-1)[0]; const seat = play.tricks[play.tricks.length - 1].cards.slice(-1)[0].seat; srQueue(`${SEAT_NAME[seat]} ${cardWords(last)}`); }
  svTableMark();
  svAsk();
}
function svFocusKey(el) {
  const d = el.dataset || {};
  for (const k of ['svstart', 'svback', 'svfwd', 'svbest']) if (d[k]) return `#solver [data-${k}]`;
  if (d.svc) return '#solver .sv-cards button'; // the card played is gone: the first card of the next player
  if (el.id === 'svLevel') return '#svLevel';
  return null;
}
function svTableMark() { // the chosen contract outlined in the table, without redrawing it
  document.querySelectorAll('#svSide [data-svplay]').forEach(b => b.classList.toggle('on', !!SV.contract && SV.phase === 'play' && b.dataset.svplay === SV.contract.declarer + SV.contract.strain));
}

// ---- The card solves (a worker of its own, as js/learn.js's) ----
function svAsk() {
  const m = svMover(); if (!m) return;
  const key = svKey(SV.hands, SV.contract, SV.play);
  if (SV.failed && SV.failedKey && key !== SV.failedKey) SV.failed = false; // one failed solve: try again at the next position (a new worker)
  if (SV.failed) return;
  if (SV.res.has(key) || (SV.cur && SV.cur.key === key)) return;
  SV.want = { key, contract: SV.contract, play: JSON.parse(JSON.stringify(SV.play)), mover: m, job: svJob(SV.hands, SV.contract, SV.play) };
  svPump();
}
function svPump() {
  if (SV.cur || !SV.want || SV.failed || !SV.on) return;
  if (typeof ddRobotBusy === 'function' && ddRobotBusy()) { clearTimeout(SV.wait); SV.wait = setTimeout(svPump, 300); return; }
  const d = svDirect(SV.want.job);
  if (d) { const j = SV.want; SV.want = null; SV.res.set(j.key, svDeclTricks(d, j.contract, j.play, j.mover)); if (SV.on && SV.phase === 'play' && svKey(SV.hands, SV.contract, SV.play) === j.key) svRenderPlay(); return; }
  const j = SV.cur = SV.want; SV.want = null;
  clearTimeout(SV.idle);
  try { svWorker().postMessage({ key: j.key, job: j.job }); } catch (e) { svFail(); }
}
function svWorker() {
  if (SV.w) return SV.w;
  const u = p => JSON.stringify(new URL('js/' + p, location.href).href);
  const src = `importScripts(${u('wasm/compiled.js')}, ${u('min/engine.js')}, ${u('min/ddplay.js')});
let mod = null, solve = null;
self.onmessage = async e => {
  const m = e.data;
  if (m.wasm) { mod = mod || m.wasm; return; }
  try {
    if (!solve) { if (!mod) mod = await WebAssembly.compile(await (await fetch(${u('wasm/compiled.wasm')})).arrayBuffer()); solve = ddSolver(create_dds_module, mod); }
    self.postMessage({ key: m.key, r: await solve(m.job) });
  } catch (err) { self.postMessage({ key: m.key, error: String(err && err.message || err) }); }
};`;
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  const w = SV.w = new Worker(url);
  URL.revokeObjectURL(url); // the worker has its script; a new one is made after each Leave or idle minute
  w.addEventListener('error', e => e.preventDefault());
  if (typeof ddGiveWasm === 'function') ddGiveWasm(w);
  w.onmessage = e => {
    if (SV.w !== w) return;
    const m = e.data, j = SV.cur; SV.cur = null;
    if (m.error) { svFail(j && j.key); return; }
    if (j && j.key === m.key) {
      SV.res.set(m.key, svDeclTricks(m.r, j.contract, j.play, j.mover));
      if (SV.res.size > 400) SV.res.delete(SV.res.keys().next().value);
      if (SV.on && SV.phase === 'play' && svKey(SV.hands, SV.contract, SV.play) === m.key) svRenderPlay();
    }
    clearTimeout(SV.idle); SV.idle = setTimeout(svDrop, 60000); // closed after a minute with nothing to solve
    svPump();
  };
  w.onerror = () => { if (SV.w === w) svFail(); };
  return w;
}
function svDrop() { clearTimeout(SV.idle); const w = SV.w; SV.w = null; SV.cur = null; if (w) drKill(w); }
function svFail(key) { SV.failed = true; SV.failedKey = key || null; SV.cur = SV.want = null; svDrop(); if (SV.on && SV.phase === 'play') svRenderPlay(); }

// ---- Actions ----
const svRefocus = sel => { const b = document.querySelector('#solver ' + sel); if (b) b.focus({ preventScroll: true }); }; // the button redrawn under the focus
function svClick(e) {
  const b = e.target.closest('button'); if (!b || b.disabled) return;
  const d = b.dataset;
  if (b.id === 'svLeave') svLeave();
  else if (b.id === 'svEdit') { SV.phase = 'edit'; svRender(); const f = svEl('svInN'); if (f) f.focus({ preventScroll: true }); }
  else if (d.svfill) {
    const r = svRead(SV.txt);
    if (Object.keys(r.errs).length || r.dup) { SV.msg = 'Fix the hands marked in red first.'; svStatus(); return; }
    const f = svFill(r.hands); if (!f) { SV.msg = 'Those hands can\'t be completed.'; svStatus(); return; }
    SEATS.forEach(s => { SV.txt[s] = svText(f[s]); }); SV.msg = ''; svSave(); svRenderEdit(); svRefocus('[data-svfill]');
  }
  else if (d.svrand) { const f = deal(); SEATS.forEach(s => { SV.txt[s] = svText(f[s]); }); SV.msg = ''; svSave(); svRenderEdit(); svRefocus('[data-svrand]'); }
  else if (d.svclear) { SEATS.forEach(s => { SV.txt[s] = ''; }); SV.msg = ''; svSave(); svRenderEdit(); const f = svEl('svInN'); if (f) f.focus({ preventScroll: true }); }
  else if (d.svlast) { const h = T && T.history && T.history[T.history.length - 1]; if (svFull(h)) svFrom(h); }
  else if (d.svpaste) {
    const v = (svEl('svPasteIn') || {}).value || '';
    try { if (typeof parseAnyDeal !== 'function') throw new Error('Still loading. Try again in a moment.'); /* js/share.js loads after the page */ const h = parseAnyDeal(v); if (!svFull(h)) throw new Error('The deal needs four hands of 13 different cards'); svFrom(h); }
    catch (err) { SV.msg = `<span class="sv-bad" style="color:var(--vul)">${String(err && err.message || err).replace(/</g, '&lt;')}</span>`; svStatus(); }
  }
  else if (d.svplay) { if (SV.hands) svStartPlay({ declarer: d.svplay[0], strain: d.svplay[1] }); }
  else if (d.svc) svPlayCard(d.svc);
  else if (d.svback) svBack(false);
  else if (d.svstart) svBack(true);
  else if (d.svfwd) svForward();
  else if (d.svbest) svBestCard();
  else return;
  e.stopPropagation();
}
// a hand record (the table's boards, History's, a shared deal: share.js puts it on the window as recordDeal) gets "Play it out in the solver" under its analysis:
// added here when the record opens (a MutationObserver on #modalRoot), so app.js needs no change. The record's board
// is the open table's (openRecord) or History's stand-in table on the box (as js/bidreview.js finds it).
function svRecordButton() {
  const root = svEl('modalRoot'), dd = root && root.querySelector('#ddBox');
  if (!dd || root.querySelector('[data-svrec]') || typeof T === 'undefined') return;
  const hb = root.querySelector('[data-hist]'), rt = hb && hb.recordTable;
  const tb = rt || (typeof openRecord === 'number' ? T : null), h = (tb && tb.history && tb.history[rt ? 0 : openRecord]) || (root.firstChild && root.firstChild.recordDeal); // polish31: a shared deal's (share.js)
  if (!svFull(h)) return;
  dd.insertAdjacentHTML('afterend', '<p style="margin:6px 0 0"><button class="btn small" data-svrec="1">Play it out in the solver</button></p>');
  const b = root.querySelector('[data-svrec]'), i = openRecord, tbl = T, hid = hb && hb.dataset.hist;
  b.svH = h;
  // ux33: Leave goes back to this record (it went home or to the table, so a shared link's record was lost)
  b.svBack = rt ? (typeof Stats !== 'undefined' && Stats.record ? () => Stats.record(hid) : null)
    : typeof i === 'number' && tbl ? () => { if (T === tbl && T.history[i] === h) showRecord(i); }
    : typeof showSharedDeal === 'function' ? () => showSharedDeal(h) : null;
}
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    const r = e.target.closest('[data-svrec]');
    if (r) { const h = r.svH; if (h) { startSolver(h); SV.back = r.svBack || null; } }
    else if (e.target.closest('[data-solver]')) startSolver();
  });
  if (svEl('modalRoot') && typeof MutationObserver !== 'undefined') { new MutationObserver(svRecordButton).observe(svEl('modalRoot'), { childList: true }); svRecordButton(); }
  // while the screen is open the table's keys must not reach a table left open under it; Escape leaves (or ends the play)
  window.addEventListener('keydown', e => {
    const el = svEl('solver');
    if (!el || el.classList.contains('hidden') || (svEl('modalRoot') && svEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape' && /textarea/i.test(e.target.tagName || '') && e.target.value) { e.target.blur(); return; } // the paste box: keep what was pasted (a second Escape leaves)
    if (e.key === 'Escape') { e.preventDefault(); if (SV.phase === 'play') { SV.phase = 'edit'; svRender(); const f = svEl('svInN'); if (f) f.focus({ preventScroll: true }); } else svLeave(); return; }
    if (/select|textarea|input/i.test(e.target.tagName || '')) {
      if (e.key === 'Enter' && e.target.dataset && e.target.dataset.svin) { const o = ['N', 'E', 'W', 'S'], n = o[(o.indexOf(e.target.dataset.svin) + 1) % 4]; /* the boxes' order on screen */ const f = svEl('svIn' + n); if (f) f.focus(); }
      return;
    }
    if (SV.phase !== 'play') return;
    const k = e.key;
    if (k === 'ArrowLeft') { e.preventDefault(); svBack(false); }
    else if (k === 'ArrowRight') { e.preventDefault(); svForward(); }
    else if (k === 'Home') { e.preventDefault(); svBack(true); }
    else if (k === 'b' || k === 'B') { e.preventDefault(); svBestCard(); }
  }, true);
}

if (typeof module !== 'undefined') module.exports = { svParse, svText, svRead, svFill, svJob, svDirect, svDeclTricks, svBest, svReplay, svCards };
