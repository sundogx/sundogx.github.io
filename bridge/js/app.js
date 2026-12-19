// ======================= App, part 2 of 2 (after js/render.js, which explains the split) =======================
// Dialogs and hand records first; then turn sound, presence, recent tables, keeping the screen on, the update reload,
// the More menu, undo requests, hints, practice saves, options, keyboard, host settings, clocks, event wiring,
// lobby, navigation, and init() at the end, which starts the page.
//
// ---------- dialogs and hand records ----------
// modal() and closeModal(), the last trick, hand records (the play table with its double dummy review, the
// card-by-card replay), the claim dialog and what happens to a claim, and the chat's unread mark.
let modalReturn = null;
function setBackgroundInert(on) { $('main').inert = on; } // ux3: all of <main>, so the practice, explorer and lead screens behind a dialog are inert too (they were focusable)
function closeModal() {
  hideBidTooltip();
  $('modalRoot').innerHTML = ''; openRecord = null; replayDraw = null; setBackgroundInert(false);
  const r = modalReturn; modalReturn = null;
  if (r && r.isConnected) r.focus({ preventScroll: true });
  // a11y25: a window opened from the More menu (System card, Played cards...): the menu closed, so the focus goes back to More
  if (kbdNav && r && document.activeElement !== r && r.closest && r.closest('#moreBox') && $('moreBtn').offsetParent) $('moreBtn').focus({ preventScroll: true });
}
// bare: a question with its own answer buttons (one of them cancels), so no ✕
// focus: a selector for the first focus, or any other true value when the caller focuses (tap41: one layout, not two)
function modal(html, bare, focus) {
  hideBidTooltip();
  if (!$('modalRoot').firstChild) modalReturn = document.activeElement;
  // one close button, ✕ at the top right, which stays in view while a long window (the hand record) scrolls
  // the title (a leading h3 in every caller's html) is an h2: under the page's h1, h3 skipped a level (round 26)
  html = html.replace(/^(\s*)<h3([ >][\s\S]*?)<\/h3>/, '$1<h2$2</h2>');
  $('modalRoot').innerHTML = `<div class="modal" role="dialog" aria-modal="true"><div class="box">${bare ? '' : '<div class="mtop"><button class="btn small mclose" data-close="1" aria-label="Close">✕</button></div>'}${html}</div></div>`;
  const m = $('modalRoot').firstChild;
  if (!bare) { const box = m.firstChild; box.addEventListener('scroll', () => box.classList.toggle('scrolled', box.scrollTop > 0), { passive: true }); } // the ✕'s band (style.css)
  setBackgroundInert(true);
  m.addEventListener('click', e => { if (e.target === m || e.target.dataset.close) closeModal(); });
  m.addEventListener('keydown', e => { // Tab and Shift+Tab cycle within the dialog
    if (e.key !== 'Tab') return;
    const f = [...m.querySelectorAll('button, [href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"])')].filter(x => !x.disabled && x.tabIndex >= 0 && x.offsetParent !== null); // a11y25: not the cards (tabindex -1), which Tab never reaches, so the last trick's window let the focus out
    if (!f.length) return;
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { last.focus(); e.preventDefault(); }
    else if (!e.shiftKey && document.activeElement === last) { first.focus(); e.preventDefault(); }
  });
  openRecord = null; replayDraw = null;
  if (!focus || typeof focus === 'string') ((typeof focus === 'string' && m.querySelector(focus)) ||
    m.querySelector('button:not(.mclose):not(:disabled):not([tabindex="-1"])') || m.querySelector('button'))?.focus({ preventScroll: true });
  return m;
}
function showLastTrick() {
  const done = completedTricks(T.play); if (!done.length) return;
  const tr = done[done.length - 1], o = orient(T), win = trickWinner(tr, T.contract.strain);
  const cell = pos => { const pc = tr.cards.find(x => x.seat === o[pos]); return pc ? `<div>${cardHTML(pc.card, pc.seat === win ? 'win' : '', 'tabindex="-1"')}<div class="lbl">${SEAT_NAME[pc.seat]}${pc.seat === tr.leader ? ', led' : ''}</div></div>` : ''; };
  modal(`<h3>Trick ${done.length}</h3><div class="diagram"><div></div>${cell('top')}<div></div>${cell('left')}<div></div>${cell('right')}<div></div>${cell('bottom')}<div></div></div><p class="note">Won by ${SEAT_NAME[win]}.</p>`);
}
function showRecord(i, review) { // review: the card-by-card replay takes the diagram's place at the top
  const h = T.history[i]; if (!h) return;
  review = review && h.tricks && h.tricks.length;
  const hand = s => `<div><div class="lbl">${SEAT_NAME[s]}</div>${rowsHTML(h.hands[s])}</div>`;
  const tt = h.tricks && h.tricks.length ? `<h3 style="font-size:16px;margin-top:12px">Play</h3><div id="playBox">${playTableHTML(h)}</div>` : '';
  modal(`<h3>Board ${h.board}</h3><p class="note" style="margin-top:-6px">Dealer ${SEAT_NAME[h.dealer]}. ${vulText(h.vul)}.</p>
    ${review ? `<p class="rphead">${contractHTML(h.contract)} ${resultText(h.contract, h.declTricks)}, N-S ${h.scoreNS}</p><div id="replayBox"></div>` : `<div class="diagram"><div></div>${hand('N')}<div></div>${hand('W')}<div class="lbl">${h.contract ? contractHTML(h.contract) + '<br>' + resultText(h.contract, h.declTricks) + ', N-S ' + h.scoreNS : 'Passed out'}</div>${hand('E')}<div></div>${hand('S')}<div></div></div>`}
    ${h.mini ? '' /* feature: minibridge */ : auctionGridHTML(T, h.auction.slice() /* a copy: the board just finished shares the table's auction, which would be read as live (a person's calls unexplained) */, h.dealer, h.vul, null)}${typeof BidReview !== 'undefined' ? BidReview.html(h) : '' /* feature: bidreview */}${typeof Showed !== 'undefined' ? Showed.recordHTML(h) : '' /* feature: showed */}
    ${otherLine(h)}${h.vs ? `<p>${vsText(h)}.</p>` : ''}
    <h3 style="font-size:16px;margin-top:12px">Double-dummy analysis</h3><div id="ddBox">${ddHTML(h)}</div>${tt}
    <div class="row" style="margin-top:10px"><span class="note">Save this board:</span><button class="btn small" data-export="pdf">PDF</button><button class="btn small" data-export="doc">Word (.doc)</button><button class="btn small" data-export="pbn">PBN file</button><button class="btn small" id="pbnOne">Copy PBN</button><button class="btn small" id="shareOne">Share link</button>${h.tricks && h.tricks.length && !review ? '<button class="btn small" id="replayBtn">Replay the play</button>' : ''}${T.phase === 'done' && !T.match && !T.challenge /* feature: challenge: its boards are dealt in order */ && !T.rubber /* as the result panel's Play again (render.js againOK): it would count in the rubber */ && (T.local || isHost(T)) ? '<button class="btn small" id="playAgain">Play this deal again</button>' : ''}</div>${review ? '' : '<div id="replayBox"></div>'}`, false, review);
  openRecord = i;
  if (typeof BidReview !== 'undefined') BidReview.wire(); /* feature: bidreview */
  $('pbnOne').addEventListener('click', () => copyText(pbnBoard(h, T)));
  $('shareOne').addEventListener('click', () => { if (typeof shareLink === 'function') shareLink(h); else window.shareAsked = h; }); /* feature: share (js/share.js loads after the page: its loader copies once the file has run) */
  $('modalRoot').querySelectorAll('[data-export]').forEach(b => b.addEventListener('click', () => exportRecord(h, b.dataset.export)));
  $('replayBtn')?.addEventListener('click', () => startReplay(h, true));
  if (review) {
    startReplay(h);
    $('replayBox').querySelector('[data-rp="start"]').focus();
  }
  $('playAgain')?.addEventListener('click', () => { closeModal(); if (T.local) act(s => A.next(s, s.history.find(x => x.board === h.board))); else doAct('next', { replay: h.board }); });
}
// the cards that kept the double-dummy result: "any ♣" for a whole suit of the legal cards, else the cards themselves
function betterText(r) {
  const out = [];
  for (const su of UI_SUITS) {
    const b = r.best.filter(c => suitOf(c) === su); if (!b.length) continue;
    const all = (r.legal || []).filter(c => suitOf(c) === su).length === b.length && b.length > 1;
    if (all) out.push(`any <span class="${isRed(su) ? 'red' : ''} s-${su}">${SYM[su]}</span>`); else out.push(...sortForHand(b).map(cardText));
  }
  return out.length > 1 ? out.slice(0, -1).join(', ') + ' or ' + out[out.length - 1] : out.join('');
}
const cardText = c => `<span class="${isRed(suitOf(c)) ? 'red' : ''} s-${suitOf(c)}">${SYM[suitOf(c)]}${rankLabel(c[1])}</span>`;
// The play, trick by trick. Once the review (js/analysis.js playReview) has checked a card double dummy, a card
// that cost tricks carries a small −1 (or −2...), and the list under the table says what would have kept them.
function playTableHTML(h) {
  const rv = playReview(h), flat = reviewFlat(h), loss = {};
  if (rv) flat.forEach((pc, i) => { const r = rv.res[i]; if (r && r.loss > 0) loss[pc.trick + pc.seat] = r.loss; });
  const table = `<table class="ttable"><tr><td></td>${SEATS.map(s => `<td>${s}</td>`).join('')}</tr>${h.tricks.map((tr, k) => {
    const w = tr.cards.length === 4 ? trickWinner(tr, h.contract.strain) : null;
    return `<tr><td>${k + 1}</td>${SEATS.map(s => { const pc = tr.cards.find(x => x.seat === s), l = loss[k + s]; return `<td class="${s === w ? 'w' : ''} ${pc && isRed(suitOf(pc.card)) ? 'red' : ''} ${pc ? 's-' + suitOf(pc.card) : ''}">${pc ? SYM[suitOf(pc.card)] + rankLabel(pc.card[1]) : ''}${l ? `<sup class="cost" title="Cost ${l} trick${l > 1 ? 's' : ''} double dummy">−${l}</sup>` : ''}</td>`; }).join('')}</tr>`;
  }).join('')}</table>`;
  let review = '';
  if (rv && !rv.done) review = `<p class="note">Checking each card double dummy… ${rv.n} of ${rv.res.length}</p>`;
  else if (rv) {
    const bad = flat.map((pc, i) => ({ pc, r: rv.res[i], i })).filter(x => x.r && x.r.loss > 0);
    if (!bad.length) review = '<p class="note">Double dummy, no card played cost a trick.</p>';
    else {
      const decl = h.contract.declarer, dummy = partnerOf(decl), side = { d: 0, o: 0 };
      bad.forEach(x => { side[sameSide(x.pc.seat, decl) ? 'd' : 'o'] += x.r.loss; });
      const tr = n => n + ' trick' + (n === 1 ? '' : 's');
      review = `<p class="note" style="margin-bottom:2px">Double dummy, ${[side.d ? 'declarer gave away ' + tr(side.d) : '', side.o ? 'the defence gave away ' + tr(side.o) : ''].filter(Boolean).join(' and ')}:</p><ul class="costs">${bad.map(x => `<li>Trick ${x.pc.trick + 1}, ${SEAT_NAME[x.pc.seat]}${x.pc.seat === dummy ? ' (dummy)' : ''} played ${cardText(x.pc.card)} <span class="cost">−${x.r.loss}</span>${x.r.best.length ? `. Better: ${betterText(x.r)}` : ''}${typeof PlayFrom !== 'undefined' ? PlayFrom.tryButton(h, x.i) : '' /* feature: playfrom */}</li>`).join('')}</ul>`;
    }
  }
  return table + review + '<p class="note">The underlined card won each trick.</p>';
}
// called by js/analysis.js as the review of the open hand record comes in
function redrawReview() {
  if (!T || openRecord === null) return;
  const h = T.history[openRecord], box = $('playBox');
  if (h && box) box.innerHTML = playTableHTML(h);
  if (replayDraw) replayDraw();
}
function otherLine(h) {
  let o = h.other, label = h.mini ? 'Best double dummy' /* feature: minibridge */ : 'Robot table';
  if (!o && T.match && otherRoom) { o = otherRoom.history.find(x => x.board === h.board); label = T.match.room === 'Open' ? 'Closed room' : 'Open room'; }
  if (!o) return '';
  const im = toImps(T.match && T.match.room !== 'Open' ? o.scoreNS - h.scoreNS : h.scoreNS - o.scoreNS), imps = 'IMP' + (Math.abs(im) === 1 ? '' : 's');
  return `<p><b>${label}:</b> ${o.contract ? contractHTML(o.contract) + ' ' + resultText(o.contract, o.declTricks) : 'Passed out'}, N-S ${o.scoreNS}. ${!im ? 'No swing' : T.match ? `${Math.abs(im)} ${imps} to Team ${im > 0 ? 1 : 2}` : `${sgn(im)} ${imps} to you`}.</p>
    ${o.auction && o.auction.length /* feature: minibridge */ ? `<details><summary class="note">Their auction</summary>${auctionGridHTML(T, o.auction, h.dealer, h.vul, null)}</details>` : ''}`;
}
function showClaimDialog() {
  if (!T || T.phase !== 'play' || T.claim) return;
  const left = 13 - completedTricks(T.play).length;
  let pick = left;
  const m = modal(`<h3>Claim</h3><p>How many of the remaining ${left} tricks will your side take?</p><div class="numgrid">${Array.from({ length: left + 1 }, (_, n) => `<button class="btn ${n === left ? 'sel' : ''}" data-n="${n}" aria-pressed="${n === left}">${n}</button>`).join('')}</div><div class="row"><button class="btn primary" id="doClaim">Claim ${left}</button><span class="note">Choosing 0 concedes the rest.</span></div>`);
  m.querySelectorAll('[data-n]').forEach(b => b.addEventListener('click', () => {
    pick = +b.dataset.n; m.querySelectorAll('[data-n]').forEach(x => { x.classList.toggle('sel', x === b); x.setAttribute('aria-pressed', x === b); }); $('doClaim').textContent = 'Claim ' + pick;
  }));
  $('doClaim').addEventListener('click', () => {
    closeModal();
    if (!T || T.phase !== 'play' || T.claim) { toast('The board moved on, so there is nothing to claim.'); return; }
    // a trick finished while the dialog was open: ask again with the new number rather than send a claim that can't fit
    if (13 - completedTricks(T.play).length !== left) { toast('A trick was completed meanwhile. Choose again.'); showClaimDialog(); return; }
    const lc = T.chat[T.chat.length - 1];
    claimWatch = { id: T.id, board: T.board, mark: lc ? chatKey(lc) : '' };
    doAct('claim', pick, left); // the count shown, so a claim made against a stale count is refused
  });
}
// Tell the claimer when a claim is turned down (otherwise it's only a line in the chat).
let claimWatch = null;
const chatKey = m => (m.n || m.ts || 0) + '|' + m.text;
function claimFeedback(t) {
  const mine = mySeat(t);
  if (t.claim && mine && t.claim.by === mine && !claimWatch) claimWatch = { id: t.id, board: t.board, mark: '' };
  if (!claimWatch || t.claim) return;
  const w = claimWatch; claimWatch = null;
  if (w.id !== t.id || w.board !== t.board || t.phase !== 'play') return; // accepted (board over), or another table
  for (let i = t.chat.length - 1; i >= Math.max(0, t.chat.length - 10); i--) {
    const m = t.chat[i];
    if (w.mark && chatKey(m) === w.mark) return; // nothing new about the claim
    if (!m.sys) continue;
    if (/rejected the claim|claim lapsed/.test(m.text)) { toast(m.text.replace('rejected the claim', 'rejected your claim'), 4500); return; }
    if (/withdrew the claim| claims \d+ of /.test(m.text)) return;
  }
}
// An unread mark on the Chat tab (and the sidebar button) when someone writes while the chat is out of sight.
let chatSeen = { id: null, n: 0, last: '' };
const chatShown = () => !(document.hidden || currentTab() !== 'chat' || $('tableView').classList.contains('hidden') || (drawerMode.matches && !$('side').classList.contains('open')));
function chatVisible() {
  if (!chatShown()) return false;
  const r = $('chatLog').getBoundingClientRect();
  return r.bottom > 0 && r.top < window.innerHeight;
}
/* feature: perf */ // whether the log is on screen is read in a ResizeObserver's first call (after the browser's own layout, before
// the frame is painted), so a chat line arriving with the chat tab open doesn't force a layout; the mark changes in the same frame
let chatPend = 0; // new lines from others, not yet counted as read or unread
const chatVisObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { chatVisObs.disconnect(); chatUnreadMark(); }) : null;
function chatUnread(t) {
  const lc = t.chat[t.chat.length - 1], last = lc ? chatKey(lc) : '';
  if (chatSeen.id !== t.id) { chatSeen = { id: t.id, n: 0, last }; chatPend = 0; } // a table you just opened: its old chat counts as read
  if (last !== chatSeen.last) {
    let fresh = 0;
    for (let i = t.chat.length - 1; i >= 0; i--) { const m = t.chat[i]; if (chatKey(m) === chatSeen.last) break; if (!m.sys && m.from !== me.id) fresh++; }
    chatSeen.last = last; chatPend += fresh;
  }
  if ((chatPend || chatSeen.n) && chatVisObs && chatShown()) { chatVisObs.disconnect(); chatVisObs.observe($('chatLog')); return; }
  chatUnreadMark();
}
function chatUnreadMark() {
  const vis = !!(chatPend || chatSeen.n) && chatVisible();
  if (chatPend && !vis) chatSeen.n += chatPend;
  chatPend = 0;
  if (chatSeen.n && vis) chatSeen.n = 0;
  const on = chatSeen.n > 0;
  const tab = document.querySelector('.tabs [data-tab="chat"]');
  tab.classList.toggle('unread', on); $('sideBtn').classList.toggle('unread', on);
  tab.setAttribute('aria-label', on ? `Chat, ${chatSeen.n} unread` : 'Chat');
}
const recheckUnread = () => { if (T && chatSeen.n && chatVisible()) chatUnreadMark(); }; // a scroll or tab change: layout is up to date here
window.addEventListener('scroll', recheckUnread, { passive: true });
// ----- replay a finished board card by card -----
let replayDraw = null; // updates the open replay's note when the play review comes in
function startReplay(h, scroll) {
  const flat = reviewFlat(h);
  let step; // number of cards shown as played
  const box = $('replayBox');
  // the line under the replay: the card just played, what it cost double dummy (once the review has it), the tricks so far
  const note = () => {
    const cur = step ? flat[step - 1] : null;
    if (!cur) return 'Before the opening lead.';
    const tw = { decl: 0, def: 0 };
    h.tricks.slice(0, cur.pos === 3 ? cur.trick + 1 : cur.trick).forEach(tr => {
      if (tr.cards.length === 4) (sameSide(trickWinner(tr, h.contract.strain), h.contract.declarer) ? tw.decl++ : tw.def++);
    });
    const rv = playReview(h), r = rv && rv.res[step - 1];
    const cost = r && r.loss > 0 ? ` It cost ${r.loss} trick${r.loss > 1 ? 's' : ''} double dummy${r.best.length ? ` (better: ${betterText(r)})` : ''}.` : '';
    return `Trick ${cur.trick + 1}, card ${cur.pos + 1}: ${SEAT_NAME[cur.seat]} played ${cardText(cur.card)}.${cost} Declarer ${tw.decl}, defence ${tw.def}.`;
  };
  // feature: costnav: jump to the previous or next card that cost a trick double dummy, once the review has found them
  const costSteps = () => { const rv = playReview(h); return rv ? rv.res.map((r, i) => r && r.loss > 0 ? i + 1 : 0).filter(Boolean) : []; };
  const costHTML = () => {
    const c = costSteps(); if (!c.length) return '';
    const prev = c.filter(x => x < step).pop(), next = c.find(x => x > step);
    return `<button class="btn small" data-rc="${prev || ''}" aria-label="Previous card that cost a trick" aria-keyshortcuts="["${prev ? '' : ' disabled'}>‹ Costly card</button><button class="btn small" data-rc="${next || ''}" aria-label="Next card that cost a trick" aria-keyshortcuts="]"${next ? '' : ' disabled'}>Costly card ›</button>`;
  };
  const costWire = () => box.querySelectorAll('[data-rc]').forEach(b => { b.onclick = () => { if (!+b.dataset.rc) return; const a = b.getAttribute('aria-label'); step = +b.dataset.rc; draw(); (box.querySelector(`[data-rc][aria-label="${a}"]:not(:disabled)`) || box.querySelector('[data-rc]:not(:disabled)'))?.focus(); }; });
  replayDraw = () => {
    if (!box.isConnected) return;
    const el = box.querySelector('.rpnote'); if (el) el.innerHTML = note();
    const rc = box.querySelector('.rpc'), v = costHTML(); if (!rc || rc._v === v) return;
    // the review finds costly cards one by one: a button that had the focus keeps it (it went to the page)
    const a = rc.contains(document.activeElement) && document.activeElement.getAttribute('aria-label');
    rc.innerHTML = rc._v = v; costWire();
    if (a) (rc.querySelector(`[aria-label="${a}"]:not(:disabled)`) || rc.querySelector('[data-rc]:not(:disabled)') || box.querySelector('[data-rp="fwd"]'))?.focus({ preventScroll: true });
  };
  const draw = () => {
    const played = new Set(flat.slice(0, step).map(x => x.card));
    const cur = step ? flat[step - 1] : null;
    const shown = cur ? flat.slice(0, step).filter(x => x.trick === cur.trick) : []; // a finished trick stays visible until the next lead
    const winner = shown.length === 4 ? trickWinner({ cards: shown }, h.contract.strain) : null;
    const hand = s => `<div><div class="lbl">${SEAT_NAME[s]}</div>${rowsHTML(h.hands[s].filter(c => !played.has(c)))}</div>`;
    // the trick so far, each card on its player's side of the table (as on the felt), later cards on top
    const centre = shown.length ? `<div class="tr cmp">${shown.map(x => `<div class="at-${x.seat}" title="${SEAT_NAME[x.seat]}">${cardHTML(x.card, x.seat === winner ? 'win' : '', 'tabindex="-1"')}</div>`).join('')}</div>` : '<div class="tr"><span class="lbl">Opening lead next</span></div>';
    const ch = costHTML();
    box.innerHTML = `<div class="replay"><div class="diagram"><div></div>${hand('N')}<div></div>${hand('W')}${centre}${hand('E')}<div></div>${hand('S')}<div></div></div>
      <p class="note rpnote" style="text-align:center" aria-live="polite">${note()}</p>
      <div class="row ctl"><button class="btn small" data-rp="start" aria-label="Back to the start">Start</button><button class="btn small" data-rp="trickback" aria-label="Previous trick">‹ Trick</button><button class="btn small" data-rp="back" aria-label="Previous card">Back</button><button class="btn small primary" data-rp="fwd" aria-label="Next card">Next</button><button class="btn small" data-rp="trickfwd" aria-label="Next trick">Trick ›</button><button class="btn small" data-rp="end">End</button></div><div class="row ctl rpmore"><span class="rpc">${ch}</span>${typeof PlayFrom !== 'undefined' ? PlayFrom.replayButton(h, step) : '' /* feature: playfrom */}</div></div>`;
    box.querySelector('.rpc')._v = ch; costWire();
    box.querySelectorAll('[data-rp]').forEach(b => b.addEventListener('click', () => {
      const a = b.dataset.rp;
      if (a === 'start') step = 0; else if (a === 'end') step = flat.length;
      else if (a === 'fwd') step = Math.min(flat.length, step + 1); else if (a === 'back') step = Math.max(0, step - 1);
      else if (a === 'trickfwd') step = Math.min(flat.length, (Math.floor(step / 4) + 1) * 4);
      else if (a === 'trickback') step = Math.max(0, (Math.ceil(step / 4) - 1) * 4);
      draw(); box.querySelector(`[data-rp="${a}"]`)?.focus();
    }));
  };
  step = typeof PlayFrom !== 'undefined' ? PlayFrom.startStep(h) : 0; /* feature: playfrom */ draw();
  if (scroll) box.scrollIntoView({ block: 'nearest' });
}


// ---------- turn sound ----------
let soundOn = false, audioCtx = null, wasMyTurn = false;
function beep() {
  if (!soundOn) return;
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = 740; o.type = 'sine';
    g.gain.setValueAtTime(0.0001, audioCtx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.2, audioCtx.currentTime + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + 0.25);
    o.connect(g).connect(audioCtx.destination); o.start(); o.stop(audioCtx.currentTime + 0.26);
  } catch (e) { }
  if (navigator.vibrate) try { navigator.vibrate(60); } catch (e) { }
}
function isMyTurn(t) {
  const mine = mySeat(t), ts = turnSeat(t);
  if (!mine || !ts || t.claim) return false;
  return controllerOf(t, ts) === mine;
}

// ----- presence: who is connected, who is away, robot stand-ins -----
function seatAway(t, seat) {
  const o = t.seats[seat];
  return !t.local && o && o.kind === 'human' && t.away && t.away[seat] ? t.away[seat] : 0;
}
function awayTag(t, seat) {
  if (t.local) return '';
  if (t.subs && t.subs[seat]) return ' <span class="away">robot playing</span>';
  return seatAway(t, seat) ? ' <span class="away">away</span>' : '';
}
function awayBanner(t) {
  if (t.local || t.claim) return '';
  const ts = turnSeat(t); if (!ts) return '';
  const ctrl = controllerOf(t, ts);
  if (!seatAway(t, ctrl) || (t.subs && t.subs[ctrl])) return '';
  const mine = mySeat(t);
  const btn = mine && mine !== ctrl ? `<div class="row"><button class="btn primary" data-sub="${ctrl}">Let a robot play for ${SEAT_NAME[ctrl]}</button></div>` : '';
  return `<div class="banner"><h2>${esc(seatLabel(t, ctrl))} is away</h2><p class="note">${SEAT_NAME[ctrl]} lost their connection. When they open this table again, they take over from any robot straight away.</p>${btn}</div>`;
}
function renderOnline() { $('inviteBtn').classList.toggle('hidden', !!T.local); renderSeatRequests(); renderChatHint(); ensureWakeLock(); }
$('inviteBtn').addEventListener('click', () => { if (T && !T.local) copyText(`${location.origin}${location.pathname}#${T.id}`); });

// ----- recent tables on this device -----
const recentTables = () => Local.get('bt:recent') || [];
function rememberTable(t) { Local.set('bt:recent', [{ code: t.id, name: t.name, at: Date.now() }, ...recentTables().filter(x => x.code !== t.id)].slice(0, 6)); }
function forgetTable(code) { Local.set('bt:recent', recentTables().filter(x => x.code !== code)); renderRecent(); }
function renderRecent() {
  const list = recentTables().filter(x => Date.now() - x.at < 3 * 24 * 3600e3);
  $('recentBox').classList.toggle('hidden', !list.length);
  $('recentList').innerHTML = list.map(x => `<div class="trow"><div><div class="tname">${esc(x.name)}</div><div class="tmeta">Code ${esc(x.code)}</div></div><button class="btn" data-rejoin="${esc(x.code)}">Return to table</button></div>`).join('');
  $('recentList').querySelectorAll('[data-rejoin]').forEach(b => b.addEventListener('click', () => { if (needName()) openOnline(b.dataset.rejoin); }));
}

window.addEventListener('pagehide', flushPractice);
document.addEventListener('visibilitychange', () => { if (document.hidden) flushPractice(); });

// ----- tell people in another tab or app that it's their turn -----
const BASE_TITLE = document.title;
function updateTitle() { if (window.Notify) return Notify.title(); /* feature: notify */ document.title = T && isMyTurn(T) && document.hidden ? 'Your turn: ' + BASE_TITLE : BASE_TITLE; }
document.addEventListener('visibilitychange', updateTitle);

// ----- seat requests (tables with locked seats) -----
function renderSeatRequests() {
  const el = $('seatReqs');
  const reqs = !T.local && isHost(T) && T.requests ? Object.entries(T.requests) : [];
  el.classList.toggle('hidden', !reqs.length);
  if (!reqs.length && !el.firstChild) return; // feature: perf
  el.innerHTML = reqs.map(([uid, r]) => {
    const free = !T.seats[r.seat] || T.seats[r.seat].kind !== 'human';
    return `<div class="row"><span>${esc(r.name)} would like to sit ${SEAT_NAME[r.seat]}</span><span class="row" style="gap:6px">${free ? `<button class="btn small primary" data-grant="${esc(uid)}">Seat ${esc(r.name)}</button>` : ''}<button class="btn small" data-decline="${esc(uid)}">Decline</button></span></div>`;
  }).join('');
  el.querySelectorAll('[data-grant]').forEach(b => b.addEventListener('click', () => doAct('grant', b.dataset.grant)));
  el.querySelectorAll('[data-decline]').forEach(b => b.addEventListener('click', () => doAct('decline', b.dataset.decline)));
}

// ----- spectators chat among themselves while a board is in play -----
function renderChatHint() {
  const inPlay = T.phase === 'auction' || T.phase === 'play';
  const ph = !T.local && !mySeat(T) && inPlay ? 'Message the other spectators' : 'Table talk';
  if ($('chatInput').placeholder !== ph) $('chatInput').placeholder = ph;
}

// ----- play under the same name on a second device -----
$('otherDeviceBtn').addEventListener('click', () => {
  if (!needName()) return;
  const link = `${location.origin}${location.pathname}#key=${me.secret}&name=${encodeURIComponent(me.name)}`;
  copyText(link);
  modal(`<h3>Play as ${esc(me.name)} on another device</h3><p>The link is copied. Open it on your other phone or computer, and that device will play as you, in the same seats.</p><p class="note">Anyone who opens this link can play as you, so send it only to yourself.</p>`);
});
async function adoptIdentityFromLink() {
  const m = /^#key=([0-9a-f]{32,64})(?:&name=([^&]*))?$/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + (T && !T.local && Net.code ? '#' + Net.code : '')); // qa31: an online table keeps its #CODE (also when cancelled, or the link is this device's own)
  if (m[1] === me.secret) return;
  if (me.secret && !confirm('This link will make this device play as a different player, and you will lose your current seats and recent tables on this device. Continue?')) return;
  const oldId = me.id;
  me.secret = m[1]; me.id = await idFromSecret(me.secret);
  if (m[2]) { try { me.name = decodeURIComponent(m[2]).replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 20); } catch (e) { /* keep the old name */ } }
  saveMe(); $('nameInput').value = me.name || '';
  // qa30: the link opened in a tab with a table open. A practice (or daily) table keeps you in your seat, as Continue
  // practice does (it lost you, and the board waited for a seat nobody had); an online table hears the new identity.
  if (T && T.local) { for (const s of SEATS) if (T.seats[s] && T.seats[s].kind === 'human' && T.seats[s].id === oldId) T.seats[s] = { ...T.seats[s], id: me.id }; for (const c of T.chat || []) if (c.from === oldId) c.from = me.id; render(); }
  else if (T && Net.code) { history.replaceState(null, '', '#' + Net.code); Net.reconnect(); } // (the address keeps the table's code)
  toast(`This device now plays as ${me.name || 'you'}`);
}

// ----- keep the phone's screen on while you're seated at a table -----
let wakeLock = null, wakeWanted = false, wakePending = false;
async function ensureWakeLock() {
  wakeWanted = !!(T && mySeat(T) && T.phase !== 'waiting');
  if (!wakeWanted) return releaseWakeLock();
  if (wakeLock || wakePending || document.hidden || !navigator.wakeLock) return;
  wakePending = true;
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!wakeWanted) { l.release().catch(() => { }); return; } // left the table while waiting
    wakeLock = l; l.addEventListener('release', () => { if (wakeLock === l) wakeLock = null; });
  } catch (e) { wakeLock = null; } finally { wakePending = false; }
}
function releaseWakeLock() { wakeWanted = false; if (wakeLock) { wakeLock.release().catch(() => { }); wakeLock = null; } }
document.addEventListener('visibilitychange', () => { if (!document.hidden && wakeWanted) ensureWakeLock(); });

// ----- installable app and offline practice -----
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('sw.js').catch(() => { });
  /* feature: swreload */
  // A new version took over while this page was open. The service worker keeps serving this page (and the
  // workers it starts) its own version, and the page reloads itself at a safe moment: see swSafe and doAct.
  navigator.serviceWorker.addEventListener('message', e => { if (e.data && e.data.type === 'updated') swUpdateReady(); });
  let hadController = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadController) swUpdateReady(); hadController = true; });
  navigator.serviceWorker.ready.then(r => { if (r.active) r.active.postMessage({ type: 'hello' }); }).catch(() => { });
  // a page left open for days (a phone app) looks for a new version when it comes back to the screen
  let swCheckedAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden || Date.now() - swCheckedAt < 30 * 60e3) return;
    swCheckedAt = Date.now();
    navigator.serviceWorker.getRegistration().then(r => r && r.update()).catch(() => { });
  });
}
let swUpdate = false, swReloading = false;
function swUpdateReady() {
  if (swUpdate) return;
  swUpdate = true;
  setInterval(() => { if (swSafe()) swReload(); }, 1000);
}
function swReload(resume) {
  if (swReloading) return;
  swReloading = true; flushPractice();
  try { if (resume) sessionStorage.setItem('bridge-swresume', resume); } catch (e) { }
  location.reload();
}
// nothing on screen the reload would lose: no window open, nothing being typed
function swQuiet() {
  if ($('modalRoot').firstChild || !$('joinState').classList.contains('hidden')) return false;
  const ae = document.activeElement;
  if (ae && (ae.isContentEditable || ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && !['checkbox', 'radio', 'button'].includes(ae.type)))) return false;
  if ($('chatInput').value.trim() || $('alertText').value.trim() || $('codeInput').value.trim() || $('tableName').value.trim()) return false;
  return $('nameInput').value.trim() === (me.name || '');
}
// Safe moments: the home screen, or an online table between boards (the seat is kept: reconnecting takes it back).
// Practice reloads when the next board is asked for (doAct), so the finished board stays up until then.
function swSafe() {
  if (!swUpdate || swReloading || !swQuiet()) return false;
  if (!T) return !$('home').classList.contains('hidden');
  return !T.local && Net.gotState && (T.phase === 'done' || T.phase === 'waiting') && !T.claim;
}
// the Next button (or the automatic next board) on a practice table: save it, reload, then deal the next board
function swNext() {
  if (!swUpdate || swReloading || !T || !T.local || T.phase !== 'done' || T.daily || T.whatIf || T.oneOff || !swQuiet()) return false;
  flushPractice();
  const s = savedPracticeLive();
  if (!s || s.id !== T.id || s.board !== T.board || s.phase !== 'done') return false; // not a table "Continue practice" brings back
  swReload('next'); return true;
}
function swResume() { // after that reload
  let r = null;
  try { r = sessionStorage.getItem('bridge-swresume'); sessionStorage.removeItem('bridge-swresume'); } catch (e) { }
  if (r !== 'next' || !savedPracticeLive()) return false;
  startPractice(false);
  if (T && T.local && T.phase === 'done') doAct('next');
  return true;
}
/* end feature: swreload */

// ----- "More" menu on phones -----
const drawerMode = window.matchMedia('(orientation: landscape) and (max-height: 520px)');
function syncSideInert() { $('side').inert = drawerMode.matches && !$('side').classList.contains('open'); }
function setSide(open) { $('side').classList.toggle('open', open); $('sideBtn').setAttribute('aria-expanded', open); syncSideInert(); if (open) $('side').querySelector('[aria-selected=true]')?.focus(); else $('sideBtn').focus(); recheckUnread(); }
// turned upright the sidebar sits under the table again: close the drawer so turning back doesn't reopen it
drawerMode.addEventListener('change', () => { if (!drawerMode.matches && $('side').classList.contains('open')) closeDrawer(); else syncSideInert(); }); syncSideInert();
// the open drawer has no backdrop: a tap on the table beside it closes the drawer (and does nothing else)
document.addEventListener('click', e => {
  if (!drawerMode.matches || !$('side').classList.contains('open') || $('tableView').classList.contains('hidden')) return;
  if (e.target.closest('#side, #sideBtn, #modalRoot, .toast')) return;
  e.preventDefault(); e.stopPropagation(); setSide(false);
}, true);
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape' || !$('side').classList.contains('open') || $('modalRoot').firstChild) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  setSide(false);
});
$('sideBtn').addEventListener('click', () => {
  if (drawerMode.matches) { if (!$('side').classList.contains('open') && $('sideBtn').classList.contains('unread')) { tabAuto = false; selectTab('chat'); } setSide(!$('side').classList.contains('open')); return; }
  // phone held upright: the sidebar is below the table, so the button takes you to the chat
  tabAuto = false; selectTab('chat'); $('side').scrollIntoView({ block: 'start' }); recheckUnread();
  if (kbdNav) $('side').querySelector('[aria-selected=true]')?.focus({ preventScroll: true }); // a11y25: the keyboard's focus follows to the chat (Tab then reaches its box)
});
$('sideClose').addEventListener('click', () => setSide(false));
$('moreBtn').addEventListener('click', () => {
  const bar = $('tableView').querySelector('.topbar'), open = !bar.classList.contains('open'); // feature: leadtrainer: not another screen's topbar
  bar.classList.toggle('open', open); $('moreBtn').setAttribute('aria-expanded', open);
});
$('moreBox').addEventListener('click', e => { if (e.target.closest('button')) closeMore(); });

// ----- undo requests when the host requires the opponents' agreement -----
function undoBanner(t) {
  const r = !t.local && t.undoReq; if (!r) return '';
  const mine = mySeat(t);
  const body = mine && r.need.includes(mine) ? `<p>${SEAT_NAME[r.by]} would like to take back their last call or card.</p><div class="row"><button class="btn primary" data-undoreply="yes">Allow</button><button class="btn" data-undoreply="no">Decline</button></div>`
    : `<p class="note">Waiting for the opponents to agree.</p>${mine === r.by ? '<div class="row"><button class="btn" data-undocancel="1">Withdraw request</button></div>' : ''}`;
  return `<div class="banner"><h2>Undo requested</h2>${body}</div>`;
}

// where the game stands: a queued move is only sent if nobody has bid or played since
function playMark(t) { return [t.board, t.phase, t.auction.length, nPlayed(t), !!t.claim].join(':'); }

function showWatchers() { setText($('watchers'), watchers ? `${watchers} watching` : ''); }

// ---------- hints (practice only, an option) ----------
// What the robot would do in your seat: its call with the system's meaning of it, or its card (the solver's
// choice, as the robots pick theirs, else the heuristic's). The suggestion gets a thin gold outline until you act.
let hint = null; // { key, call } or { key, card }
const hintKey = t => [t.id, t.board, t.phase, t.auction.length, nPlayed(t)].join(':');
const hintOK = t => !!(Prefs.hint && t && t.local && !t.challenge /* feature: challenge */ && isMyTurn(t) && !t.timeUp && (t.phase === 'auction' || t.phase === 'play'));
const isHint = c => !!(hint && hint.card === c && T && hint.key === hintKey(T));
async function showHint() {
  if (!hintOK(T)) return;
  const key = hintKey(T), btn = $('hintBtn'), say = (text, words) => { const d = showExplain(btn, text); d.dataset.hint = '1'; srQueue([words || text]); }; // a11y25: read out in words (srQueue, render.js)
  if (T.phase === 'auction') {
    const mine = mySeat(T), r = botCall(T.hands[mine], mine, T.dealer, T.auction, T.vul);
    let why = null;
    try { why = describeCall(T.auction.concat([{ call: r.call, by: mine }]), T.auction.length, T.vul); } catch (e) { }
    hint = { key, call: r.call }; renderBidBox();
    say(`${callAction(r.call)}${why ? '. ' + why : ''}`, `Hint: ${bidValue(r.call) >= 0 ? 'bid ' : ''}${callWords(r.call)}${why ? '. ' + why : ''}`);
    return;
  }
  const ts = turnSeat(T);
  if (hint && hint.key === key && hint.card) { say(`Play ${SYM[suitOf(hint.card)]}${rankLabel(hint.card[1])}`, `Hint: play the ${cardWords(hint.card)}`); return; }
  say('Thinking…');
  let card = null;
  try { card = typeof robotDDCard === 'function' ? await robotDDCard(T, ts) : null; } catch (e) { card = null; }
  if (!T || hintKey(T) !== key) return; // you played meanwhile
  if (!card || !myLegal(T, ts).includes(card)) { try { card = botPlay(T, ts); } catch (e) { card = null; } }
  if (!card) { hideExplain(); return; }
  hint = { key, card }; renderHand(); renderFelt();
  say(`Play ${SYM[suitOf(card)]}${rankLabel(card[1])}${ts !== mySeat(T) ? ' from dummy' : ''}`, `Hint: play the ${cardWords(card)}${ts !== mySeat(T) ? ' from dummy' : ''}`);
}
$('hintBtn').addEventListener('click', showHint);

// ---------- practice: kept on this device, so leaving or reloading the page doesn't lose it ----------
let practiceSaved = -1, practiceSaveTimer = null;
// Practice is saved as two keys: 'bt:practice' holds the live board (about 3 kB, rewritten after each card or call)
// and 'bt:practice-hist' its finished boards (the last 60, up to about 130 kB), rewritten only when that list changes,
// that is when a board ends (or on leaving the page). Before, every save rewrote both (15-25 times a board).
// The live record says how many boards were played (histN) and its table id ties it to the history. A saved table in
// the old single-key format still loads (savedPractice), and is written in the new format at the next save. /* feature: perf20 */
let practiceHistSig = '';
const practiceHistKey = t => { const h = t.history[t.history.length - 1]; return h ? [t.id, t.history.length, h.board, !!h.aided, !!h.other, !!h.mini].join('|') : t.id + '|0'; };
function writePractice(full) {
  if (T.daily) { storageOk(Local.set('bt:daily', /* feature: daily */ { ...T, history: T.history.slice(-60), chat: T.chat.slice(-60), claim: null, savedAt: Date.now() })); return; }
  if (practiceStale) return; // another tab saved a newer practice: don't write this older one over it
  let hist = T.history.slice(-60), ok = true;
  const sig = practiceHistKey(T);
  if (full || sig !== practiceHistSig) {
    practiceHistSig = sig;
    // storage nearly full: keep the last 10 boards rather than none
    if (!Local.set('bt:practice-hist', { id: T.id, history: hist })) { hist = hist.slice(-10); ok = Local.set('bt:practice-hist', { id: T.id, history: hist }); if (!ok) practiceHistSig = ''; }
  }
  storageOk(Local.set('bt:practice', { ...T, history: [], histN: hist.length, chat: T.chat.slice(-60), claim: null, savedAt: Date.now(), tab: TAB_ID, bg: document.hidden || !document.hasFocus() }) && ok);
}
// Storage full or blocked (private mode, a full disk): play goes on unsaved; say so once, not after every card. (round 25)
let storageWarned = false;
function storageOk(ok) { if (!ok && !storageWarned) { storageWarned = true; toast('This device\'s storage is full or blocked, so this table isn\'t being saved. It is lost if you leave or reload the page.', 6000); } }
// Practice open in two tabs (round 25): each tab marks its saves. A tab that sees another tab save practice (the
// storage event) stops saving and stops its robots, so the board it was left on can't overwrite the newer one, and
// takes the newer table when it is used again: a move, the tab coming back to the screen or getting focus, or at once
// if it has the focus and the save came from a tab in the background (its robots played on). Never at once otherwise:
// two tabs that both looked in use would take each other's saves back and forth, both running the robots.
const TAB_ID = rid(10);
let practiceStale = false;
const isPractice = t => !!(t && t.local && !t.daily && !t.whatIf && !t.oneOff); // the table 'bt:practice' holds
window.addEventListener('storage', e => {
  if (e.key !== 'bt:practice' || !e.newValue) return;
  let v = null; try { v = JSON.parse(e.newValue); } catch (er) { }
  if (!v || v.tab === TAB_ID) return;
  if (isPractice(T) && v.id === T.id && (v.board < T.board || (v.board === T.board && v.version <= T.version))) { // an older or the same table (a tab left behind saving as it hides)
    if (!practiceStale && (v.board < T.board || v.version < T.version)) { practiceSaved = -1; practiceHistSig = ''; savePractice(); } // write ours back over it
    return;
  }
  if (isPractice(T)) { practiceStale = true; clearTimeout(practiceSaveTimer); if (v.bg && !document.hidden && document.hasFocus()) practiceCatchUp(); }
  else if (!T) renderPracticeBtn();
});
function practiceCatchUp() {
  if (!practiceStale) return false;
  if (!isPractice(T)) return false; // back on the practice table, or Continue practice, loads it
  const s = savedPracticeLive();
  if (!s) { practiceStale = false; return false; }
  if (s.id === T.id && s.board === T.board && s.version === T.version) { practiceStale = false; scheduleRobot(); return false; } // the same table
  startPractice(false); // (openTable clears practiceStale)
  toast('This practice went on in another tab: here is the latest board.');
  return true;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) practiceCatchUp(); });
window.addEventListener('focus', () => practiceCatchUp());
function savePractice() {
  if (!T || !T.local || T.whatIf || T.oneOff || T.version === practiceSaved) return; /* feature: playfrom: whatIf; share, leadtrainer: oneOff */
  clearTimeout(practiceSaveTimer);
  practiceSaveTimer = setTimeout(() => {
    if (!T || !T.local) return;
    practiceSaved = T.version;
    writePractice(false);
  }, 400);
}
function savePracticeHistory() {
  if (!isPractice(T) || practiceStale) return;
  practiceSaved = -1; practiceHistSig = '';
  savePractice();
}
function flushPractice() { if (T && T.local && !T.whatIf && !T.oneOff /* feature: playfrom; share, leadtrainer */) { practiceSaved = -1; clearTimeout(practiceSaveTimer); writePractice(true); } }
const practiceOk = t => t && t.local && t.seats && t.hands && Array.isArray(t.history) && Array.isArray(t.chat) && t.play;
// the live board only (the home screen's labels, the update reload's checks): without its finished boards
function savedPracticeLive() { const t = Local.get('bt:practice'); return practiceOk(t) ? t : null; }
function savedPractice() {
  const t = Local.get('bt:practice');
  if (!practiceOk(t)) return null;
  if (typeof t.histN === 'number') { // the new format: the finished boards are in their own key
    const h = Local.get('bt:practice-hist');
    t.history = h && h.id === t.id && Array.isArray(h.history) ? h.history : [];
    // the finished boards were saved but the live board wasn't (storage full in between): drop the ones it doesn't know
    if (t.histN < 60 && t.history.length > t.histN) t.history = t.history.slice(0, t.histN);
    delete t.histN;
    if (t.history.length) practiceHistSig = practiceHistKey(t); // already saved: not written again until it changes
  }
  return t;
}
function renderPracticeBtn() {
  const t = savedPracticeLive();
  $('practiceBtn').textContent = t ? 'Continue practice' : 'Practice with robots';
  $('practiceNew').classList.toggle('hidden', !t && typeof PracticeModes === 'undefined'); /* feature: minibridge */
  const n = t ? (typeof t.histN === 'number' ? t.histN : t.history.length) : 0;
  const m8 = t && typeof Match8 !== 'undefined' && Match8.on(t) && !t.m8.done ? 'In an 8-board match. ' : ''; /* feature: match8 (ux33: Continue practice goes back to the match) */
  $('practiceNote').textContent = t ? `${m8}Board ${t.board}${n ? `, ${n} played` : ''}. You sit South with three robots. Nothing is shared.` : 'You sit South with three robots. Nothing is shared.';
}
// practice: the next board starts by itself a few seconds after the last one ends (an option)
let autoNextAt = null;
function autoNext(t) {
  if (!Prefs.autoNext || !t.local || t.phase !== 'done') return;
  const key = t.id + ':' + t.board;
  if (autoNextAt === key) return;
  autoNextAt = key;
  setTimeout(() => {
    if (!T || !Prefs.autoNext || T.phase !== 'done' || T.id + ':' + T.board !== key || $('modalRoot').firstChild || !$('tableView').querySelector('[data-next]')) return;
    // in another tab or app: wait, so the result is there to see when you come back (the countdown starts again then)
    if (document.hidden) { autoNextAt = null; document.addEventListener('visibilitychange', () => { if (T) autoNext(T); }, { once: true }); return; }
    // choosing in the result's Next deal list (feature: dealpick): wait until it's left (the next board took the list away
    // mid-choice, and a pick made then was lost), then count down again
    const dp = document.activeElement; if (dp && dp.matches('[data-dealpick]')) { autoNextAt = null; dp.addEventListener('blur', () => { if (T) autoNext(T); }, { once: true }); return; }
    doAct('next');
  }, Math.round(5000 * speedMult()));
}

// ---------- display options ----------
function showOptions() {
  const opt = (k, label, note) => `<label class="row" style="gap:8px;margin-bottom:8px;flex-wrap:nowrap;align-items:flex-start"><input type="checkbox" data-pref="${k}" ${Prefs[k] ? 'checked' : ''} style="margin-top:4px"> <span>${label}${note ? `<br><span class="note">${note}</span>` : ''}</span></label>`;
  const m = modal(`<h3>Options</h3>
    <div class="row" style="margin-bottom:10px"><button class="btn small" data-history="1">History and statistics</button><button class="btn small" data-progress="1">Your progress</button></div>${'' /* feature: stats */}
    ${opt('contrast', 'High contrast', 'Black outlines and stronger colours.')}
    ${opt('deck4', 'Four-colour deck', 'Clubs green and diamonds orange, so every suit has its own colour.')}
    ${opt('confirm', 'Confirm before playing a card', 'The first tap raises a card, the second tap plays it.')}
    ${opt('autoPlay', 'Play single cards automatically', 'When you or dummy have only one card you can play, it is played for you. With confirm on, it is raised instead.')}${'' /* feature: autoplay */}
    ${opt('confirmBid', 'Confirm before bidding', 'Pick a call, then press the Bid button (or Enter) to make it. With a built-in 2/1 robot partner, the confirmation shows the meaning of the call.')}
    ${opt('hint', 'Hints in practice', 'A Hint button shows what the robot would bid or play in your seat.')}
    ${opt('autoNext', 'Next board automatically in practice', 'The next board starts a few seconds after a board ends, unless a window such as the hand record is open.')}
    ${typeof ShowPoints !== 'undefined' ? ShowPoints.optionsHTML(opt) : '' /* feature: showpoints */}
    ${typeof ChatSym !== 'undefined' ? ChatSym.optionsHTML() : '' /* feature: chatsym */}
    ${typeof Learn !== 'undefined' ? Learn.optionsHTML(opt) : '' /* feature: learn */}
    ${typeof BenBridge !== 'undefined' && (!T || T.local) ? BenBridge.optionsHTML() : ''}
    ${typeof dealsOptionsHTML === 'function' ? dealsOptionsHTML() : ''}${'' /* feature: deals */}
    ${typeof PlayFrom !== 'undefined' ? PlayFrom.optionsHTML() : '' /* feature: playfrom */}
    ${window.Notify ? Notify.optionsHTML(opt) : '' /* feature: notify */}
    ${suitOrderOptionHTML() /* feature: suitorder */}
    <label class="row" style="gap:8px;margin:4px 0 8px">Robot speed in practice <select id="optSpeed">${['slow', 'normal', 'fast'].map(v => `<option value="${v}" ${Prefs.speed === v ? 'selected' : ''}>${v[0].toUpperCase() + v.slice(1)}</option>`).join('')}</select></label>
    <p style="margin:4px 0 8px"><button class="btn small" data-syscard="1">Robots' system card</button></p>${'' /* feature: card */}
    <div class="row" style="margin:4px 0 8px"><button class="btn small" data-import="1">Import a deal (PBN or LIN)</button></div><!-- feature: share -->
    <div class="kbdhelp"><h3 style="font-size:16px;margin-top:14px">Keyboard shortcuts</h3>
    <table class="reslist"><tr><td>Bidding</td><td><b>1</b>–<b>7</b> then <b>C D H S N</b> to bid, <b>P</b> pass, <b>X</b> double or redouble, <b>Enter</b> to confirm</td></tr>
    <tr><td>Playing</td><td><b>←</b> <b>→</b> choose a card, <b>Enter</b> to play it, <b>C</b> claim the rest (when offered)</td></tr>
    <tr><td>Anytime</td><td><b>L</b> last trick, <b>U</b> undo, <b>H</b> hint (when hints are on), <b>N</b> next board, <b>A</b> play the deal again (practice), <b>?</b> this window, <b>Esc</b> close a window</td></tr>
    <tr><td>Replay</td><td><b>←</b> <b>→</b> step through the play, <b>[</b> <b>]</b> the previous or next card that cost a trick</td></tr></table></div>`);
  m.querySelectorAll('[data-pref]').forEach(cb => cb.addEventListener('change', () => {
    Prefs[cb.dataset.pref] = cb.checked; savePrefs(); applyPrefs(); if (cb.dataset.pref === 'confirm') selCard = null; if (cb.dataset.pref === 'confirmBid') pendingCall = null; if (window.Notify) Notify.optionChanged(cb.dataset.pref, cb.checked); /* feature: notify */ if (T) render();
  }));
  $('optSpeed').addEventListener('change', e => { Prefs.speed = e.target.value; savePrefs(); });
  $('optSuitOrder').addEventListener('change', e => { Prefs.suitOrder = e.target.value; savePrefs(); if (T) render(); }); /* feature: suitorder */
  if (typeof BenBridge !== 'undefined') BenBridge.wireOptions(m);
  if (typeof Learn !== 'undefined') Learn.wireOptions(m); /* feature: learn */
  if (typeof dealsOptionsWire === 'function') dealsOptionsWire(m); /* feature: deals */
  if (typeof PlayFrom !== 'undefined') PlayFrom.optionsWire(m); /* feature: playfrom */
}
document.addEventListener('click', e => { if (e.target.closest('[data-options]')) showOptions(); });

// ---------- keyboard ----------
// results rows and explained calls act like buttons for the keyboard
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('explainPop')) { hideExplain(); e.stopImmediatePropagation(); return; }
  if (e.key === 'Escape' && hideBidTooltip()) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (e.key !== 'Enter' && e.key !== ' ') return;
  // Selection moves focus onto Confirm. Holding the same key should leave that call pending.
  if (e.repeat && e.target.closest?.('#bidArea [data-confirmcall]')) { e.preventDefault(); return; }
  const el = e.target.closest && e.target.closest('tr[data-record], .agrid [data-alert]');
  if (!el || el !== e.target) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (e.repeat) return;
  if (el.dataset.alert) toggleExplain(el, el.dataset.alert);
  else showRecord(+el.dataset.record);
}, true);
const sortForHand = (cards, o = handSuits(T)) => cards.slice().sort((a, b) => o.indexOf(suitOf(a)) - o.indexOf(suitOf(b)) || rankOf(b) - rankOf(a)); /* feature: suitorder */
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  // the result panel's Next deal list keeps the focus after a pick: its letters are still the shortcuts (A there picked
  // "A convention" by type-ahead instead of playing the deal again), its arrows still choose (feature: dealpick)
  if (tag === 'input' || tag === 'textarea' || (tag === 'select' && !(e.target.matches('[data-dealpick]') && /^[a-z?]$/i.test(e.key)))) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if ($('modalRoot').firstChild) {
    const rb = k === 'ArrowRight' ? 'fwd' : k === 'ArrowLeft' ? 'back' : null;
    const rc = k === ']' ? 'Next' : k === '[' ? 'Previous' : null; /* feature: costnav */
    const btn = rb ? document.querySelector(`#replayBox [data-rp="${rb}"]`) : rc && document.querySelector(`#replayBox [data-rc][aria-label^="${rc}"]:not(:disabled)`);
    if (btn) { btn.click(); e.preventDefault(); }
    return;
  }
  if (!T || (drawerMode.matches && $('side').classList.contains('open'))) return;
  if (T.phase === 'auction' && bidActive()) {
    const legal = legalCalls(T.dealer, T.auction);
    if (k === 'Escape' && pendingCall) { cancelPendingBid(); e.preventDefault(); return; }
    if (/^[1-7]$/.test(k)) { if (STRAINS.some(s => legal.includes(k + s))) { selLevel = +k; pendingCall = null; renderBidBox(); } e.preventDefault(); return; }
    const st = { c: 'C', d: 'D', h: 'H', s: 'S', n: 'N' }[k];
    if (st && selLevel && legal.includes(selLevel + st)) { sendCall(selLevel + st); e.preventDefault(); return; }
    if (k === 'p') { sendCall('P'); e.preventDefault(); return; }
    if (k === 'x') { const c = legal.includes('X') ? 'X' : legal.includes('XX') ? 'XX' : null; if (c) sendCall(c); e.preventDefault(); return; }
  }
  if (T.phase === 'play') {
    const ts = turnSeat(T), legal = ts ? myLegal(T, ts) : [];
    if (legal.length && (k === 'ArrowLeft' || k === 'ArrowRight')) {
      const order = sortForHand(legal);
      let i = order.indexOf(selCard);
      i = i < 0 ? (k === 'ArrowRight' ? 0 : order.length - 1) : (i + (k === 'ArrowRight' ? 1 : -1) + order.length) % order.length;
      selCard = order[i]; renderHand(); renderFelt(); e.preventDefault();
      document.querySelector(`#tableView [data-play="${selCard}"]`)?.focus({ preventScroll: true }); // a11y25: screen readers hear the card picked
      return;
    }
    // A focused card uses its button click. Enter on another control belongs to that control.
    if ((k === 'Enter' || k === ' ') && !e.target.closest?.('button, a[href], summary, [role="button"]') && legal.includes(selCard)) {
      const c = selCard;
      selCard = null;
      doAct('card', ts, c);
      e.preventDefault();
      return;
    }
  }
  if (k === 'Escape' && selCard) { selCard = null; renderHand(); renderFelt(); }
  if (k === 'l' && !$('lastTrickBtn').disabled) showLastTrick();
  else if (k === 'h' && hintOK(T)) { showHint(); e.preventDefault(); }
  else if (k === 'c' && typeof ClaimRest !== 'undefined' && ClaimRest.offered(T)) { ClaimRest.claim(); e.preventDefault(); } /* feature: claimrest */
  else if (k === 'n' && T.phase === 'done' && $('tableView').querySelector('[data-next]')) { doAct('next'); e.preventDefault(); } // a phone held sideways shows the panel under the hand (#playInfo)
  else if (k === 'a' && T.phase === 'done' && $('tableView').querySelector('[data-again]')) { playAgain(T.board); e.preventDefault(); } /* feature: resultplus */
  else if (k === 'u' && !$('undoBtn').disabled && !$('undoBtn').classList.contains('hidden')) { doAct('undo'); e.preventDefault(); } /* feature: resultplus: as the Undo button */
  else if (k === '?') { showOptions(); e.preventDefault(); }
});

// ---------- host settings ----------
function showSettings() {
  const t = T;
  const people = SEATS.filter(s => t.seats[s] && !(t.seats[s].kind === 'human' && t.seats[s].id === me.id));
  const m = modal(`<h3>Table settings</h3>
    <label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" id="setLock" ${t.locked ? 'checked' : ''}> Lock seats, so only you can seat people</label>
    <label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" id="setUndo" ${t.allowUndo !== false ? 'checked' : ''}> Allow undo</label>
    ${t.local ? '' : `<label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" id="setUndoAsk" ${t.undoAsk ? 'checked' : ''}> Opponents must agree to an undo</label>`}
    ${t.local || !t.private ? '' : `<label class="row" style="gap:8px;margin-bottom:4px"><input type="checkbox" id="setFriends" ${friendsMode(t) ? 'checked' : ''}> Friends mode: stronger robot card play</label>
    <p class="note" style="margin:0 0 12px">The robots work out their cards in a player's browser, so their hands reach that browser. Turn it off when playing with strangers.</p>`}
    <label class="row" style="gap:8px;margin-bottom:8px"><input type="checkbox" id="setKib" ${t.kibSee !== false ? 'checked' : ''} ${t.match ? 'disabled' : ''}> Spectators see all four hands${t.match ? ' (never in a team match)' : ' (they then can\'t sit down mid-board)'}</label>
    <label class="row" style="gap:8px;margin-bottom:4px">Time per board <select id="setTime">${[0, 5, 7, 10, 15].map(m => `<option value="${m}" ${(t.boardLimit || 0) === m ? 'selected' : ''}>${m ? m + ' minutes' : 'No limit'}</option>`).join('')}</select></label>
    <p class="note" style="margin:0 0 12px">When the time runs out, the robots finish the board.</p>
    <h3 style="font-size:16px">Seats</h3>
    ${people.length ? people.map(s => `<div class="row" style="justify-content:space-between;margin-bottom:6px"><span>${SEAT_NAME[s]}: ${esc(seatLabel(t, s))}</span><span class="row" style="gap:6px">${!t.local && t.seats[s].kind === 'human' ? `<button class="btn small" data-mkhost="${s}">Make host</button>` : ''}<button class="btn small" data-kick="${s}">Remove</button></span></div>`).join('') : '<p class="note">Nobody else is seated.</p>'}
    ${movesOK(t) ? '<div class="row" style="margin-top:10px"><button class="btn" data-seats="1">Move players</button></div>' : ''}
    ${t.phase === 'auction' ? '<div class="row" style="margin-top:10px"><button class="btn" id="setRedeal">Redeal this board</button></div>' : ''}
    ${t.local ? '' : '<div class="row" style="margin-top:10px"><button class="btn" id="setClose">Close the table</button></div>'}`);
  const bind = (id, key) => $(id)?.addEventListener('change', e => doAct('settings', { [key]: e.target.checked })); // (some are online only)
  bind('setLock', 'locked'); bind('setUndo', 'allowUndo'); bind('setKib', 'kibSee'); bind('setUndoAsk', 'undoAsk'); bind('setFriends', 'friends');
  $('setTime').addEventListener('change', e => doAct('settings', { boardLimit: +e.target.value }));
  m.querySelectorAll('[data-kick]').forEach(b => b.addEventListener('click', () => { doAct('kick', b.dataset.kick); b.closest('.row').remove(); }));
  $('setRedeal')?.addEventListener('click', () => { closeModal(); doAct('redeal'); });
  m.querySelectorAll('[data-mkhost]').forEach(b => b.addEventListener('click', () => { closeModal(); doAct('makeHost', b.dataset.mkhost); }));
  $('setClose')?.addEventListener('click', () => {
    const c = modal('<h3>Close the table?</h3><p>Everyone here is sent back to the lobby and the table is deleted.</p><div class="row"><button class="btn primary" id="closeYes">Close the table</button><button class="btn" data-close="1">Keep it</button></div>', true);
    c.querySelector('#closeYes').addEventListener('click', () => { closeModal(); doAct('close'); });
  });
}

// Host, between boards: swap two seats, or move everyone one seat clockwise.
function seatsListHTML(t) { return SEATS.map(s => `<div><b>${SEAT_NAME[s]}</b> ${esc(t.seats[s] ? (mySeat(t) === s ? 'You' : seatLabel(t, s)) : 'Empty')}</div>`).join(''); }
function showSeats() {
  const t = T; if (!t || !movesOK(t)) return;
  const opt = sel => SEATS.map(s => `<option value="${s}" ${s === sel ? 'selected' : ''}>${SEAT_NAME[s]}</option>`).join('');
  const m = modal(`<h3>Seats</h3><div class="seatlist" id="seatList">${seatsListHTML(t)}</div>
    <div class="row" style="margin-top:10px"><label class="row" style="gap:6px">Swap <select id="swapA" aria-label="First seat">${opt('N')}</select></label><label class="row" style="gap:6px">and <select id="swapB" aria-label="Second seat">${opt('E')}</select></label><button class="btn" id="swapGo">Swap</button></div>
    <div class="row" style="margin-top:10px"><button class="btn" id="rotateGo">Rotate seats</button><span class="note">Everyone moves one seat clockwise.</span></div>`);
  $('swapGo').addEventListener('click', () => { const a = $('swapA').value, b = $('swapB').value; if (a === b) { toast('Choose two different seats'); return; } doAct('swap', a, b); });
  $('rotateGo').addEventListener('click', () => doAct('swap', 'rotate'));
  return m;
}
// keep the open Seats window up to date; close it once a board starts
function refreshSeats() {
  const el = $('seatList'); if (!el) return;
  if (!movesOK(T)) closeModal(); else el.innerHTML = seatsListHTML(T);
}

// ---------- clocks ----------
const mmss = ms => { const t = Math.max(0, Math.floor(ms / 1000)); return Math.floor(t / 60) + ':' + String(t % 60).padStart(2, '0'); };
function tick() {
  if (document.hidden) return; /* feature: perf */ // nothing to see; the clocks catch up within a second of coming back
  const now = serverNow();
  // a player's thinking time shows only once they have been thinking a while, so the plates don't tick all the time
  document.querySelectorAll('.clk[data-since]').forEach(el => { const ms = now - +el.dataset.since; el.textContent = ms >= 20000 ? mmss(ms) : ''; });
  document.querySelectorAll('.bclk[data-start]').forEach(el => {
    const lim = +el.dataset.limit * 60000, used = now - +el.dataset.start;
    el.textContent = lim ? `Time ${mmss(used)} of ${mmss(lim)}` : `Time ${mmss(used)}`;
    el.classList.toggle('over', !!lim && used > lim);
  });
}
setInterval(tick, 1000);

// ---------- team match: the other room ----------
let otherRoom = null;

// ---------- event wiring ----------
document.addEventListener('click', e => {
  const b = e.target.closest('button, [data-alert], tr[data-record], [data-cleartrick], [data-lasttrick]'); if (!b) return;
  // no table open: only the home page's buttons, and explained calls in a window (a shared deal, a History board)
  if (!T && !b.closest('#home')) { if (b.dataset.alert && b.closest('#modalRoot')) toggleExplain(b, b.dataset.alert); return; }
  const d = b.dataset;
  if (d.sit) doAct('sit', d.sit);
  else if (d.robot) doAct('robot', d.robot);
  else if (d.play) {
    const seat = d.seat, card = d.play;
    // round 27: a double tap on a card that wins the trick as fourth hand played a second card, the lead of the next
    // trick (it is yours at once, under the finger): a card tap within 400 ms of the one that played a card is dropped
    if (e.detail !== 0 && performance.now() - cardTapAt < 400) return; // keyboard clicks (detail 0) are never dropped
    if (Prefs.confirm && selCard !== card) { selCard = card; renderHand(); renderFelt(); }
    else { selCard = null; cardTapAt = performance.now(); doAct('card', seat, card); }
  }
  else if (d.cleartrick) { trickHold.until = 0; renderFelt(); }
  else if (d.lasttrick) { if (!e.target.closest('.bwrap, .announce')) showLastTrick(); }
  else if (d.level) { selLevel = +d.level; pendingCall = null; renderBidBox(); }
  else if (d.confirmcall) { if (pendingCall) sendCall(pendingCall, true); }
  else if (d.cancelcall) cancelPendingBid();
  else if (d.bidMeanings && !b.disabled && bidSeated(T) && turnSeat(T) === mySeat(T)) {
    const seat = mySeat(T);
    if (canPreviewBids(T, seat)) showBidMeanings(T, seat, selLevel, 'table');
  }
  else if (d.strain) sendCall(selLevel + d.strain);
  else if (d.call) sendCall(d.call);
  else if (d.claim === 'yes') doAct('respond', true);
  else if (d.claim === 'no') doAct('respond', false);
  else if (d.claim === 'cancel') doAct('cancelClaim');
  else if (d.next) doAct('next');
  else if (d.again) playAgain(+d.again); /* feature: resultplus */
  else if (d.review !== undefined) showRecord(+d.review, true);
  else if (d.record !== undefined) showRecord(+d.record);
  else if (d.alert) toggleExplain(b, d.alert);
  else if (d.sub) doAct('sub', d.sub);
  else if (d.seats) showSeats();
  else if (d.quick) doAct('chat', d.quick);
  else if (d.undoreply) doAct('undoReply', d.undoreply === 'yes');
  else if (d.undocancel) doAct('undoCancel');
});
let cardTapAt = -1e9; // when a tap last played a card (double-tap guard)
let pendingCall = null, pendingAuction = null;
function cancelPendingBid() {
  const call = pendingCall;
  pendingCall = null;
  renderBidBox();
  if (!call) return;
  const selector = bidValue(call) >= 0 ? `[data-strain="${call[1]}"]` : `[data-call="${call}"]`;
  $('bidArea').querySelector(selector + ':enabled')?.focus({ preventScroll: true });
}
function sendCall(call, confirmed) {
  if (!T) return;
  if (confirmed && pendingAuction !== bidAuctionKey(T, mySeat(T))) { cancelPendingBid(); return; }
  if (Prefs.confirmBid && !confirmed) {
    pendingCall = call;
    pendingAuction = bidAuctionKey(T, mySeat(T));
    renderBidBox();
    // Enter activates the focused confirmation button. Other controls keep their ordinary keyboard behavior.
    const confirm = $('bbConfirm').querySelector('[data-confirmcall]');
    if (confirm) {
      confirm.focus({ preventScroll: true });
      // Bring both the explanation and the confirmation into view if the new row extends below the screen.
      $('bbChoice').scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
    return;
  }
  pendingCall = null;
  const alert = $('alertChk').checked ? ($('alertText').value.trim() || 'Alerted, no explanation given') : null;
  selLevel = null; $('alertChk').checked = false; $('alertText').value = ''; $('alertText').classList.add('hidden');
  doAct('call', call, alert);
}
$('alertChk').addEventListener('change', () => { $('alertText').classList.toggle('hidden', !$('alertChk').checked); if ($('alertChk').checked) $('alertText').focus(); });
$('lastTrickBtn').addEventListener('click', showLastTrick);
$('undoBtn').addEventListener('click', () => doAct('undo'));
$('claimBtn').addEventListener('click', showClaimDialog);
$('leaveBtn').addEventListener('click', leaveTable);
$('settingsBtn').addEventListener('click', showSettings);
$('roomBtn').addEventListener('click', () => {
  if (!T || !T.match) return;
  const code = T.match.otherCode, go = () => { if (mySeat(T)) doAct('standUp'); setTimeout(() => openOnline(code), 150); };
  // going to the other room empties your seat here: mid-board that stops this room's game, so ask first (as leaveTable)
  if (mySeat(T) && (T.phase === 'auction' || T.phase === 'play') && !T.masked) askLeave('Your seat in this room will be empty, and its game stops until someone sits there or adds a robot.', `Go to the ${T.match.room === 'Open' ? 'Closed' : 'Open'} room`, go);
  else go();
});
$('dailyLeave').addEventListener('click', () => $('leaveBtn').click());
$('soundBtn').addEventListener('click', () => { soundOn = !soundOn; $('soundBtn').textContent = soundOn ? 'Sound: on' : 'Sound: off'; $('soundBtn').setAttribute('aria-pressed', soundOn); if (soundOn) beep(); });
$('chatSend').addEventListener('click', sendChat);
$('chatInput').addEventListener('keydown', e => { if (e.key === 'Enter') sendChat(); });
// The server takes 5 chat lines per 10 s from a player and drops the rest (src/table-room.js allow): hold a line over
// that here, in the box, rather than clear the box and lose it (round 26). (Lines it drops anyway, as from a second
// tab, come back into the box on its 'Slow down': js/net.js.)
let chatTimes = [];
function sendChat() { let v = $('chatInput').value.trim(); if (!v) return;
  if (T && !T.local) { const now = Date.now(); chatTimes = chatTimes.filter(x => now - x < 10500); if (chatTimes.length >= 5) { toast('Slow down a little, then try again.'); return; } chatTimes.push(now); }
  $('chatInput').value = ''; if (typeof ChatSym !== 'undefined') v = ChatSym.convert(v); /* feature: chatsym */ doAct('chat', v); }
function selectTab(name) {
  const tabs = [...$('side').querySelectorAll('[role="tab"]')];
  const hadTabFocus = tabs.includes(document.activeElement);
  for (const x of tabs) {
    const selected = x.dataset.tab === name;
    x.setAttribute('aria-selected', selected);
    x.tabIndex = selected ? 0 : -1;
  }
  const show = name === 'chat' && $('pane-chat').classList.contains('hidden');
  ['auction', 'chat', 'results'].forEach(n => $('pane-' + n).classList.toggle('hidden', n !== name));
  if (show) { chatAtBottom = true; chatToBottom(); } /* feature: perf: the chat opens at its latest line */
  if (hadTabFocus) tabs.find(x => x.dataset.tab === name)?.focus({ preventScroll: true });
  recheckUnread();
}
const currentTab = () => (document.querySelector('.tabs button[aria-selected=true]') || {}).dataset?.tab;
let tabAuto = true, tabPhaseKey = null;
function autoTab(t) {
  const key = t.id + ':' + t.board + ':' + t.phase;
  if (key === tabPhaseKey) return;
  if (!tabPhaseKey || !tabPhaseKey.startsWith(t.id + ':' + t.board + ':')) tabAuto = true; // new board
  tabPhaseKey = key;
  if (!tabAuto) return;
  const want = t.phase === 'auction' && t.chat && t.chat.length ? 'chat' : t.phase === 'auction' || t.phase === 'play' ? 'auction' : null; // ux3: never open on an empty chat (owner: nothing shown when empty)
  if (want && currentTab() !== 'results') selectTab(want);
}
document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => { tabAuto = false; selectTab(b.dataset.tab); }));
$('side').querySelector('[role="tablist"]').addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
  const tabs = [...e.currentTarget.querySelectorAll('[role="tab"]')], i = tabs.indexOf(e.target);
  if (i < 0) return;
  const next = e.key === 'Home' ? tabs[0] : e.key === 'End' ? tabs[tabs.length - 1]
    : tabs[(i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
  e.preventDefault();
  e.stopPropagation();
  tabAuto = false;
  selectTab(next.dataset.tab);
});
let resizeFrame = 0, resizeW = window.innerWidth;
// turning the phone redraws the table under a call's bubble: close it (not when only the height changes, as when the address bar slides)
window.addEventListener('resize', () => { hideBidTooltip(); if (window.innerWidth !== resizeW) { resizeW = window.innerWidth; hideExplain(); } if (!resizeFrame) resizeFrame = requestAnimationFrame(() => { resizeFrame = 0; if (T) { renderFelt(); renderHand(); } }); });
window.matchMedia('(orientation: portrait)').addEventListener('change', () => {
  const choice = $('bbChoice');
  if (pendingCall && choice.contains(document.activeElement)) choice.scrollIntoView({ block: 'nearest', inline: 'nearest' });
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('modalRoot').firstChild) closeModal(); });

// ---------- lobby ----------
async function loadMe() {
  const saved = Local.get('bt:me');
  if (saved && saved.secret) me = saved;
  else { me.secret = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join(''); }
  me.id = await idFromSecret(me.secret);
  saveMe();
  $('nameInput').value = me.name || '';
  $('storageNote').textContent = '';
}
function saveMe() { Local.set('bt:me', { name: me.name, secret: me.secret }); }
$('saveName').addEventListener('click', () => {
  me.name = $('nameInput').value.trim().slice(0, 20); saveMe(); toast(me.name ? 'Name saved' : 'Name cleared');
  if (Net.ws && Net.ws.readyState === 1) Net.ws.send(JSON.stringify({ type: 'hello', secret: me.secret, name: me.name }));
});
function needName() {
  if (!me.name) { const v = $('nameInput').value.trim(); if (v) { me.name = v.slice(0, 20); saveMe(); } }
  if (!me.name) { toast('Enter your name first'); $('nameInput').focus(); return false; }
  return true;
}
function startPractice(fresh) {
  // a name typed in the box counts (the chat uses it too), even if Save name wasn't pressed
  const typed = $('nameInput').value.trim().slice(0, 20);
  if (typed && typed !== me.name) { me.name = typed; saveMe(); }
  const nm = me.name || 'You';
  const saved = !fresh && savedPractice();
  if (saved) { // carry on where you left off (this device may have taken another identity meanwhile)
    saved.seats.S = { kind: 'human', id: me.id, name: nm };
    for (const m of saved.chat) if (!m.sys && m.seat === 'S') m.from = me.id;
    try { openTable(saved); return; } catch (e) { console.error(e); }
  }
  const t = newTable({ name: 'Practice', local: true });
  t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'human', id: me.id, name: nm }, W: { kind: 'robot' } };
  if (typeof PracticeModes !== 'undefined') PracticeModes.apply(t); /* feature: minibridge */
  startBoard(t);
  if (typeof PracticeModes !== 'undefined') PracticeModes.afterAct(t); /* feature: minibridge */
  openTable(t);
}
$('practiceBtn').addEventListener('click', () => startPractice(false));
$('practiceNew').addEventListener('click', () => typeof PracticeModes !== 'undefined' ? PracticeModes.show() : startPractice(true)); /* feature: minibridge */
const API_TIMEOUT_MS = 15000;
async function api(path, body) {
  const o = body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {};
  // a server that never answers mustn't leave the button disabled (AbortController, not AbortSignal.timeout: Safari 15)
  const ac = typeof AbortController === 'function' ? new AbortController() : null, timer = ac && setTimeout(() => ac.abort(), API_TIMEOUT_MS);
  if (ac) o.signal = ac.signal;
  try {
    const r = await fetch(API_BASE + path, o);
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; try { e.serverMsg = (await r.json()).error; } catch (_) {} throw e; } /* the server's own message (e.g. the hourly table limit) reaches the toast */
    return await r.json();
  } finally { clearTimeout(timer); }
}
$('createBtn').addEventListener('click', async () => {
  if (!needName()) return;
  const btn = $('createBtn'); btn.disabled = true;
  try {
    const r = await api('/api/tables', { secret: me.secret, name: me.name, tableName: $('tableName').value.trim(), priv: $('privateChk').checked, match: $('matchChk').checked });
    openOnline(r.code);
  } catch (e) { toast(e.serverMsg || 'Could not open the table. Check your connection and try again.'); }
  finally { btn.disabled = false; }
});
$('joinCodeBtn').addEventListener('click', () => {
  const code = $('codeInput').value.trim().toUpperCase();
  if (!/^[A-Z]{5}$/.test(code)) { toast('Table codes have 5 letters'); return; }
  if (!needName()) return;
  openOnline(code);
});
$('refreshBtn').addEventListener('click', loadLobby);
// the list is asked for every 30 s while the tab is visible (lobbyTimer); coming back to the tab or window asks at once
let lobbyAt = 0;
const lobbyBack = () => { if (!document.hidden && $('tableList').offsetParent && Date.now() - lobbyAt > 5000) loadLobby(); };
document.addEventListener('visibilitychange', lobbyBack); window.addEventListener('focus', lobbyBack);
function startLobby() { loadLobby(); clearInterval(lobbyTimer); lobbyTimer = setInterval(() => { if (!document.hidden) loadLobby(); }, 30000); }
async function loadLobby() {
  lobbyAt = Date.now();
  renderRecent();
  const el = $('tableList');
  let tables;
  try { tables = (await api('/api/tables')).tables; }
  catch (e) { el.innerHTML = navigator.onLine === false ? '<div class="empty">You\'re offline. Practice with robots still works; the table list comes back when you reconnect.</div>' : '<div class="empty">Couldn\'t load the table list. Check your connection, then tap Refresh.</div>'; return; }
  tables = tables.filter(t => !(Date.now() - (goneTables.get(t.code) || 0) < 60e3)); // (just closed: see goneTables in js/net.js)
  if (window.Notify && tables.length) { const all = tables.length; tables = Notify.filterTables(tables); if (!tables.length) { el.innerHTML = `<div class="empty">None of the ${all} open tables match the filter.</div>`; return; } } /* feature: notify */
  if (!tables.length) { el.innerHTML = '<div class="empty">No open tables right now. Open one and invite your friends.</div>'; return; }
  // tables with a free seat (empty or robot) first, then the busiest
  const free = t => SEATS.filter(s => !t.seats[s] || t.seats[s].kind === 'robot').length;
  tables.sort((x, y) => (free(y) > 0) - (free(x) > 0) || ((y.people || 0) > 0) - ((x.people || 0) > 0) || y.updatedAt - x.updatedAt);
  el.innerHTML = tables.map(t => {
    const humans = SEATS.filter(s => t.seats[s] && t.seats[s].kind === 'human').length;
    const open = free(t);
    const st0 = (t.match ? 'Team match, ' : '') + (t.phase === 'waiting' ? 'waiting for players' : `board ${t.board}`);
    const status = st0[0].toUpperCase() + st0.slice(1);
    return `<div class="trow"><div><div class="tname">${esc(t.name)}</div><div class="tmeta">${status}, ${humans} ${humans === 1 ? 'person' : 'people'} seated${open ? `, ${open} seat${open === 1 ? '' : 's'} free` : ''}${t.people ? `, ${t.people} here` : ''}${t.boardLimit ? `, ${t.boardLimit} min a board` : ''}${t.locked ? ', seats locked' : ''}</div>
      <div class="seatmini">${SEATS.map(s => { const o = t.seats[s]; return `<span class="${o ? '' : 'open'}">${s} ${o ? (o.kind === 'robot' ? 'Robot' : esc(o.name)) : 'open'}</span>`; }).join('')}</div></div>
      <button class="btn ${open ? 'primary' : ''}" data-open="${esc(t.code)}">${open ? 'Go to table' : 'Watch'}</button></div>`;
  }).join('');
  el.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => { if (needName()) openOnline(b.dataset.open); }));
}

// ---------- navigation ----------
// a window (hand record, options...) or call explanation left open must not stay over the next screen
function leaveModals() { modalReturn = null; closeModal(); hideExplain(); claimWatch = null; setJoinState(null); closeTableMenus(); }
// the sidebar drawer (phones held sideways) and the More menu belong to the table you leave, not the next one
function closeTableMenus() { closeDrawer(); closeMore(); }
function closeDrawer() { $('side').classList.remove('open'); $('sideBtn').setAttribute('aria-expanded', 'false'); syncSideInert(); }
function closeMore() { $('tableView').querySelector('.topbar').classList.remove('open'); $('moreBtn').setAttribute('aria-expanded', 'false'); }
// close every practice screen (they hide themselves and stop their workers) without going back anywhere
function hideOtherScreens() {
  if (typeof BP !== 'undefined' && BP.on) leaveBidPractice(); /* feature: bidpractice */
  if (typeof LT !== 'undefined' && LT.on) leaveLeadTrainer(false); /* feature: leadtrainer */
  if (typeof DR !== 'undefined' && DR.on) leaveDrills(false); /* feature: drills */
  if (typeof bxHideScreens === 'function') bxHideScreens(); /* feature: explorer */
}
function showTableView() {
  hideOtherScreens();
  $('home').classList.add('hidden'); $('tableView').classList.remove('hidden');
  clearInterval(lobbyTimer);
}
function openTable(t) { // practice
  if (T && T.local && T !== t) flushPractice(); /* feature: share */ // e.g. "Play this deal" from a practice or daily table
  if (T !== t) clearPracticeComparison();
  leaveModals(); Net.close(); stopRobot(); // a robot move pending on the old table must not land on this one
  if (T !== t) clearTableSpeech();
  T = t; otherRoom = null; watchers = 0; wasMyTurn = false; clockSkew = 0;
  if (typeof Sess !== 'undefined') Sess.open(t); /* feature: session */
  if (isPractice(t)) practiceStale = false; // (after the flush above, which a stale tab skips)
  showTableView(); render();
  history.replaceState(null, '', location.pathname);
}
function openOnline(code) {
  clearPracticeComparison();
  stopRobot(); leaveModals();
  clearTableSpeech();
  if (T && T.local) flushPractice(); // a debounced practice save would otherwise be dropped
  selCard = null; pendingCall = null; selLevel = null;
  if (T && !T.local) { // leaving another online table, e.g. switching team-match rooms
    T = null;
    $('felt').innerHTML = '<div class="pos-center"><div class="waitmsg">Connecting…</div></div>';
    $('myHand').innerHTML = ''; $('bidArea').classList.add('hidden'); closeModal();
  }
  wasMyTurn = false; $('alertChk').checked = false; $('alertText').classList.add('hidden');
  // no table after 5 s: say so if the connection has failed; one still opening (a slow network: wss takes about 4 round
  // trips, 9 s at the 2.3 s seen in round 32) gets until 12 s
  const still = () => Net.code === code && !Net.gotState;
  setTimeout(() => { if (still()) setTimeout(() => { if (still()) toast('Still trying to reach the table. Check your connection.', 4000); }, Net.retry > 0 ? 0 : 7000); }, 5000);
  // from the lobby: say that something is happening (the table opens once it answers), with a way to give up
  if (!$('home').classList.contains('hidden')) setJoinState(code);
  Net.open(code, () => {
    setJoinState(null); showTableView();
    history.replaceState(null, '', '#' + code);
  });
}
function setJoinState(code) {
  const el = $('joinState');
  el.classList.toggle('hidden', !code);
  el.innerHTML = code ? `Connecting to table ${esc(code)}… <button class="btn small" id="joinCancel">Cancel</button>` : '';
  if (code) $('joinCancel').addEventListener('click', () => { Net.close(); setJoinState(null); });
}
function goHome() {
  clearPracticeComparison();
  releaseWakeLock(); leaveModals();
  hideOtherScreens(); // (round 25: drills, lead and bidding practice stayed up under the home screen)
  Net.close(); stopRobot();
  if (typeof Sess !== 'undefined') Sess.leave(T); /* feature: session */
  T = null; selCard = null; selLevel = null; pendingCall = null;
  clearTableSpeech();
  DD.queue.length = 0; // stop analysing the table you left
  chatTable = null; sideSig.c = ''; // coming back to this same table redraws its chat and opens it at the latest line
  for (const [k, en] of DD.cache) if (!en.done) DD.cache.delete(k); // ...and let it start again if you come back
  wasMyTurn = false; clockSkew = 0;
  $('tableView').classList.add('hidden'); $('home').classList.remove('hidden');
  history.replaceState(null, '', location.pathname);
  renderPracticeBtn(); Daily.renderHome(); /* feature: daily */
  startLobby();
}
function leaveTable() {
  // leaving an online board you're playing in empties your seat and stops the game: ask first
  if (T && !T.local && mySeat(T) && (T.phase === 'auction' || T.phase === 'play') && !T.masked && !$('modalRoot').firstChild) askLeave('Your seat will be empty, and the game stops until someone sits there or adds a robot.', 'Leave', leaveNow);
  else leaveNow();
}
function askLeave(text, yes, go) {
  const m = modal(`<h3>Leave during the board?</h3><p>${text}</p><div class="row"><button class="btn primary" id="leaveYes">${yes}</button><button class="btn" data-close="1">Stay</button></div>`, true);
  m.querySelector('#leaveYes').addEventListener('click', () => { closeModal(); go(); });
}
function leaveNow() {
  flushPractice();
  if (T && !T.local && mySeat(T)) {
    if (Net.ws && Net.ws.readyState === 1) doAct('standUp');
    else toast('You are offline, so your seat stays reserved until you reconnect or the table notices you are away.');
  }
  setTimeout(goHome, T && !T.local ? 150 : 0);
}

window.addEventListener('hashchange', async () => {
  await adoptIdentityFromLink();
  const code = location.hash.slice(1).toUpperCase();
  if (/^[A-Z]{5}$/.test(code) && me.name && Net.code !== code) openOnline(code);
});
(async function init() {
  await loadMe();
  renderPracticeBtn(); Daily.renderHome(); /* feature: daily */
  await adoptIdentityFromLink();
  const code = location.hash.slice(1).toUpperCase();
  if (/^[A-Z]{5}$/.test(code) && me.name) openOnline(code);
  else if (swResume()) { } /* feature: swreload: back to the practice table after an update */
  else if (/^[A-Z]{5}$/.test(code)) $('codeInput').value = code;
  startLobby();
  // modal28: the dialogs' ✕ is not in the page's font, so the first dialog's layout looked for a font that has it
  // (about 20 ms at 4x CPU in the first hand record or Your progress of each visit). Lay a ✕ out once when idle instead.
  // perf40: in the close button itself (.btn.small: weight 600, its own size): the font lookup is per weight and size,
  // so a plain ✕ in the body text warmed the wrong one and the first dialog still paid 25-45 ms at 4x. The hand
  // record's suit symbols (the diagram's rows, the play table) and the replay's ‹ › are laid out too (about 15 ms more
  // in the first Review). Taken out in the same task, so never painted.
  (window.requestIdleCallback || setTimeout)(() => {
    const x = document.createElement('span'); x.className = 'sr'; x.setAttribute('aria-hidden', 'true'); x.inert = true;
    const cards = ['SA', 'HK', 'DQ', 'CJ'], cell = c => `<td class="${isRed(c[0]) ? 'red' : ''} s-${c[0]}">${SYM[c[0]]}${rankLabel(c[1])}</td>`;
    // tap41: and one of each of the hand record's other parts (the contract line, the auction, the bidding comparison,
    // the double dummy table and par, the play table's costs and list, the buttons): the first Review's layout at 4x
    // CPU was still ~25 ms against ~6 ms warm (36 -> 21 ms for the tap with them laid out beforehand)
    const sp = c => `<span class="${isRed(c[0]) ? 'red' : ''} s-${c[0]}">${SYM[c[0]]}${rankLabel(c[1])}</span>`;
    x.innerHTML = `<div class="modal"><div class="box"><div class="mtop"><button class="btn small mclose">✕</button></div><h2>1</h2><p class="note">Dealer North.</p><p class="rphead"><span class="ct">1NT</span> by East +4, N-S -210</p><div class="replay"><div class="diagram"><div><div class="lbl">North</div>${rowsHTML(cards)}</div><div class="tr"><span class="lbl">Opening lead next</span></div><div class="tr cmp"><div class="at-N">${cardHTML('SA', 'win', 'tabindex="-1"')}</div></div></div><p class="note rpnote">Trick 1, card 1: North played ${sp('HK')}.</p><div class="row ctl"><button class="btn small">‹ Trick ›</button><button class="btn small primary">Next</button></div></div>`
      + `<div class="agrid"><div class="h">W</div><div class="c cp">Pass</div><div class="c bid expl">1<span class="sy blk s-C">${SYM.C}</span></div><div class="c bid expl">1<span class="sy red s-H">${SYM.H}</span></div><div class="c bid">1<span class="sy">NT</span></div></div>`
      + `<details class="brv"><summary>Your bidding <span class="note">(1)</span></summary></details><p><b>Robot table:</b> <span class="ct">1NT</span> -3 IMPs.</p><details><summary class="note">Their auction</summary></details>`
      + `<h3 style="font-size:16px;margin-top:12px">Double-dummy analysis</h3><table class="ddt"><tr><td></td><th scope="col">NT</th>${cards.map(c => `<th scope="col" class="${isRed(c[0]) ? 'red' : ''}">${SYM[c[0]]}</th>`).join('')}</tr><tr><th scope="row">N</th><td>–</td><td class="mk">3</td></tr></table><p class="note">Numbers are the level.</p><p><b>Par:</b> 3NT by East =</p>`
      + `<table class="ttable"><tr><td>1</td>${cards.map(cell).join('')}<td class="w s-S">${SYM.S}2<sup class="cost">−1</sup></td></tr></table><p class="note">Checking each card double dummy… 1 of 52</p><ul class="costs"><li>Trick 7, ${sp('HK')} <span class="cost">−1</span>. Better: any <span class="s-C">${SYM.C}</span> <button class="pftry">Play from here</button></li></ul>`
      + `<div class="row"><span class="note">Save this board:</span><button class="btn small">Word (.doc)</button></div></div></div>`;
    document.body.appendChild(x); x.offsetWidth; x.remove();
    // then, in a second idle slot, the table's: cards in the hand, the auction, the bidding box, the name plates, the
    // board box (the first table's layout about 11 ms less at 4x)
    (window.requestIdleCallback || setTimeout)(() => {
      const y = document.createElement('span'); y.className = 'sr'; y.setAttribute('aria-hidden', 'true'); y.inert = true;
      y.innerHTML = `<div class="hand">${cards.map(c => cardHTML(c)).join('')}</div><div class="agrid"><div class="h">N</div>${cards.map((c, i) => `<div>${i + 1}${SYM[c[0]]}</div>`).join('')}</div><div>${cards.map(c => `<button class="bcard">${SYM[c[0]]}</button>`).join('')}</div><span class="plate"><span class="sl">${SYM.S}</span></span><div class="bbx"><b>1</b></div>`;
      document.body.appendChild(y); y.offsetWidth; y.remove();
    }, { timeout: 4000 });
  }, { timeout: 4000 });
})();
