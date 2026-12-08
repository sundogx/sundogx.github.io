// ===== feature: bidpractice =====
// Bidding-only practice: you bid South with a robot partner, the play is skipped. After the auction the board shows
// your contract's double-dummy result, the par contract, IMPs against par, and what the robots would have bid in
// your seat call by call, with each robot call's meaning. A running score is kept for the session.
// Self-contained: its own screen, built on first use. Loaded on first tap (index.html, perf15); uses js/render.js / js/app.js helpers at run time.
const BP = { on: false, board: 0, hands: null, dealer: 'N', vul: 'None', auction: [], level: null, pending: null, done: false,
  next: null, total: 0, deals: 0, uncontested: false };
try { BP.uncontested = localStorage.getItem('bridge-bp-unc') === '1'; } catch (e) { }

const bpEl = id => document.getElementById(id);
const bpRobots = { N: { kind: 'robot' }, E: { kind: 'robot' }, W: { kind: 'robot' }, S: { kind: 'human' } };
const bpSign = v => (v > 0 ? '+' : '') + v;
const bpImps = v => `${bpSign(v)} IMP${Math.abs(v) === 1 ? '' : 's'}`;

function bpBuild() {
  if (bpEl('bidPractice')) return;
  const s = document.createElement('section');
  s.id = 'bidPractice'; s.className = 'hidden';
  s.setAttribute('aria-labelledby', 'bpTitle');
  s.innerHTML = `<div class="topbar"><span class="tt" id="bpTitle">Bidding practice</span><span class="code" id="bpScore"></span>
    <label class="row note bp-unc"><input type="checkbox" id="bpUnc"> Uncontested</label>
    <button class="btn small" id="bpLeave">Leave</button></div>
    <div class="bp-wrap"><div class="bp-main"><div id="bpInfo" class="note"></div><div id="bpHand" class="bp-hand"></div>
    <div id="bpBox"></div><div id="bpResult"></div></div><div class="bp-side" id="bpAuction"></div></div>`;
  bpEl('home').after(s);
  if (typeof Conv !== 'undefined') Conv.bpBuild(s); /* feature: conventions (the Deals menu) */
  s.addEventListener('click', bpClick);
  s.addEventListener('keydown', bpKeydown);
  window.matchMedia('(orientation: portrait)').addEventListener('change', () => {
    if (!BP.on || !BP.pending) return;
    const choice = bpEl('bpChoice');
    if (choice?.contains(document.activeElement)) bpRevealChoice();
  });
  bpEl('bpUnc').addEventListener('change', e => { BP.uncontested = e.target.checked; try { localStorage.setItem('bridge-bp-unc', BP.uncontested ? '1' : '0'); } catch (er) { }
    // before your first call the current auction restarts with the new choice; otherwise it starts with the next deal
    if (BP.on && !BP.done && !BP.auction.some(a => a.by === 'S')) {
      if (BP.conv) { BP.next = null; bpNext(); return; } /* feature: conventions: a deal found for the old choice */
      BP.unc = BP.uncontested; BP.auction = []; BP.level = null; BP.pending = null;
      BP.srN = 0;
      clearTableSpeech();
      bpRobots_();
    }
  });
}
function bpDeal() { // a fresh deal, with its analysis started at once so it's ready when the auction ends
  const board = BP.board + 1;
  const cv = typeof Conv !== 'undefined' && Conv.bpDeal(board); /* feature: conventions */
  if (cv && cv.hands) return cv;
  const hands = deal();
  requestDD(hands, true);
  return { board, hands, dealer: boardDealer(board), vul: boardVul(board), convMiss: cv ? cv.convMiss : null };
}
function startBidPractice() {
  bpBuild();
  BP.on = true;
  if (typeof leaveModals === 'function') leaveModals();
  bpEl('home').classList.add('hidden'); bpEl('tableView').classList.add('hidden'); bpEl('bidPractice').classList.remove('hidden');
  bpEl('bpUnc').checked = BP.uncontested;
  clearInterval(lobbyTimer);
  bpNext();
  bpFocusBox(); /* feature: a11y */
}
function leaveBidPractice() {
  BP.on = false;
  closeStaleBidMeanings('practice', null);
  clearTableSpeech();
  hideExplain();
  hideBidTooltip();
  bpEl('bidPractice').classList.add('hidden'); bpEl('home').classList.remove('hidden');
  { const b = bpEl('bidPracticeBtn'); if (b) b.focus({ preventScroll: true }); } /* feature: a11y */
  if (typeof loadLobby === 'function') { loadLobby(); clearInterval(lobbyTimer); lobbyTimer = setInterval(() => { if (!document.hidden) loadLobby(); }, 30000); }
}
function bpNext() {
  clearTableSpeech();
  const d = BP.next || bpDeal();
  Object.assign(BP, { conv: null }, d, { auction: [], level: null, pending: null, done: false, next: null, unc: d.unc ?? BP.uncontested }); /* feature: conventions: d.conv, d.unc */
  BP.srBoard = BP.board; BP.srN = 0; // a11y25: a new deal: its robots' calls are read out (bpRender)
  if (d.convMiss && typeof toast === 'function') toast(`No ${d.convMiss} deal turned up in time, so this one is random`); /* feature: conventions */
  bpRobots_();
}
// robots call until it is South's turn or the auction ends
function bpRobots_() {
  while (!auctionOver(BP.auction)) {
    const seat = auctionTurn(BP.dealer, BP.auction);
    if (seat === 'S') break;
    BP.auction.push(bpRobotCall(seat, BP.auction));
  }
  if (auctionOver(BP.auction)) bpFinish();
  bpRender();
}
function bpRobotCall(seat, auction) {
  if (BP.unc && (seat === 'E' || seat === 'W')) return { by: seat, call: 'P' };
  const r = botCall(BP.hands[seat], seat, BP.dealer, auction, BP.vul);
  return r.alert ? { by: seat, call: r.call, alert: r.alert } : { by: seat, call: r.call };
}
function bpRevealChoice() {
  bpEl('bpChoice').scrollIntoView({ block: 'nearest', inline: 'nearest' });
}
function bpCall(call, confirmed = false) {
  if (!BP.on || BP.done || auctionTurn(BP.dealer, BP.auction) !== 'S' || !legalCalls(BP.dealer, BP.auction).includes(call)) return;
  if (Prefs.confirmBid && !confirmed) {
    BP.pending = call;
    bpRenderBox();
    bpFocusBox('[data-bpconfirm]', { preventScroll: true });
    bpRevealChoice();
    return;
  }
  BP.auction.push({ by: 'S', call }); BP.level = null; BP.pending = null;
  bpRobots_();
  bpFocusBox();
}
function bpFinish() {
  BP.done = true;
  // the auction with a robot in South (the same robots around it)
  const ra = [];
  while (!auctionOver(ra)) ra.push(bpRobotCall(auctionTurn(BP.dealer, ra), ra));
  BP.robotAuction = ra;
  BP.next = bpDeal(); // the next deal's analysis queues behind this one
  requestDD(BP.hands, true);
  BP.scored = false;
}
function bpScoreOf(c, table) { if (!c) return { ns: 0, tricks: null }; const t = table[c.declarer][c.strain]; return { ns: scoreNS(c, t, BP.vul), tricks: t }; }

function bpRender() {
  hideExplain();
  bpEl('bpScore').textContent = BP.deals ? `${BP.deals} deal${BP.deals === 1 ? '' : 's'}, ${bpImps(BP.total)}` : '';
  bpEl('bpInfo').textContent = `Board ${BP.board}. Dealer ${SEAT_NAME[BP.dealer]}, ${vulText(BP.vul)}.${BP.unc ? ' Uncontested.' : ''}${typeof Conv !== 'undefined' ? Conv.bpInfo(BP) : ''} You are South.`;
  bpEl('bpHand').innerHTML = bpHandHTML(BP.hands.S);
  const view = { seats: bpRobots, auction: BP.auction, phase: BP.done ? 'done' : 'auction' };
  // finished: every call explained by the system (a copy of the auction, so the grid reads it as a record)
  bpRenderBox();
  bpEl('bpAuction').innerHTML = auctionGridHTML(view, BP.done ? BP.auction.slice() : BP.auction, BP.dealer, BP.vul, 'S');
  if (!BP.done) bpEl('bpResult').innerHTML = '';
  else bpRenderResult();
  // a11y25: the robots' calls for screen readers (render.js srQueue), each once
  if (typeof srQueue === 'function') {
    if (BP.srBoard !== BP.board) { BP.srBoard = BP.board; BP.srN = BP.auction.length; } // a board drawn again (restored): nothing to read out
    const say = [];
    if (BP.srN < BP.auction.length) {
      const descriptions = callDescriptions(BP.auction, BP.vul);
      for (let i = BP.srN; i < BP.auction.length; i++) {
        if (BP.auction[i].by !== 'S') say.push(spokenAuctionCall(view, BP.auction, i, 'S', descriptions[i] || {}));
      }
    }
    if (BP.done && BP.srN < BP.auction.length) say.push('The auction is over.');
    BP.srN = BP.auction.length; srQueue(say);
  }
}
function bpFocusBox(selector = 'button', options) {
  const b = bpEl('bpBox')?.querySelector(`${selector}:not(:disabled)`);
  if (b) b.focus(options);
}
function bpRenderBox() {
  hideBidTooltip();
  closeStaleBidMeanings('practice', BP.done ? null : bidAuctionKey(BP, 'S'));
  bpEl('bpBox').innerHTML = BP.done ? '' : bpBoxHTML();
}
function bpHandHTML(cards) {
  return UI_SUITS.map(s => {
    const cs = cards.filter(c => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));
    return `<div class="bp-suit"><span class="${isRed(s) ? 'red ' : ''}s-${s}">${SYM[s]}</span> ${cs.length ? cs.map(c => rankLabel(c[1])).join(' ') : '–'}</div>`;
  }).join('') + `<div class="note">${hcp(cards)} HCP</div>`;
}
function bpBoxHTML() {
  const legal = legalCalls(BP.dealer, BP.auction);
  const minLevel = [1, 2, 3, 4, 5, 6, 7].find(l => STRAINS.some(s => legal.includes(l + s)));
  const lv = BP.level;
  const pending = BP.pending;
  const preview = practiceCallPreview(BP.auction, 'S', BP.vul, legal);
  const callAttrs = (call, key) => legal.includes(call) ? ` aria-keyshortcuts="${key}"${bidPreviewAttributes(preview(call))}` : ' disabled';
  const selected = call => Prefs.confirmBid ? ` aria-pressed="${pending === call}"` : '';
  const selClass = call => pending === call ? ' sel' : '';
  return `<div class="bbox" role="group" aria-label="Bidding box"><div class="lv" role="group" aria-label="Bid level">${[1, 2, 3, 4, 5, 6, 7].map(l => {
    const state = minLevel && l >= minLevel ? `aria-keyshortcuts="${l}"` : 'disabled';
    return `<button class="bcard ${lv === l ? 'sel' : ''}" data-bplevel="${l}" aria-pressed="${lv === l}" ${state}>${l}</button>`;
  }).join('')}</div>
    <div class="st" role="group" aria-label="Bid strain">${STRAINS.map(s => {
      const call = lv ? lv + s : '';
      return `<button class="bcard ${isRed(s) ? 'red' : ''} s-${s}${selClass(call)}" data-bpcall="${call}" aria-label="${strainLabel(lv, s)}"${selected(call)}${callAttrs(call, s)}>${SYM[s]}</button>`;
    }).join('')}</div>
    <div class="sp"><button class="bcard pass${selClass('P')}" data-bpcall="P"${selected('P')}${callAttrs('P', 'P')}>Pass</button><button class="bcard dbl${selClass('X')}" data-bpcall="X" aria-label="X, double"${selected('X')}${callAttrs('X', 'X')}>X</button><button class="bcard rdbl${selClass('XX')}" data-bpcall="XX" aria-label="XX, redouble"${selected('XX')}${callAttrs('XX', 'X')}>XX</button></div>
    ${pending ? bpConfirmHTML(pending, preview(pending)) : ''}
    <button class="btn small bid-meanings bp-meanings" type="button" data-bid-meanings="1">Bid meanings</button></div>`;
}
function bpConfirmHTML(call, meaning) {
  const label = (bidValue(call) >= 0 ? 'Bid ' : '') + callWords(call);
  return `<div id="bpChoice" role="group" aria-label="Confirm call">${meaning ? `<p class="note" id="bpMeaning">${esc(meaning)}</p>` : ''}
    <div class="confirmrow"><button class="btn primary" data-bpconfirm="1"${meaning ? ' aria-describedby="bpMeaning"' : ''}>${esc(label)}</button><button class="btn" data-bpcancel="1" aria-keyshortcuts="Escape">Cancel</button></div></div>`;
}
function bpCancelCall() {
  const call = BP.pending;
  BP.pending = null;
  bpRenderBox();
  bpFocusBox(`[data-bpcall="${call}"]`);
}
const bpCallHTML = call => bidValue(call) >= 0 ? `${call[0]}${call[1] === 'N' ? 'NT' : `<span class="${isRed(call[1]) ? 'red ' : ''}s-${call[1]}">${SYM[call[1]]}</span>`}` : callText(call);
function bpRenderResult() {
  if (!BP.done) return;
  // your calls against the robot's, each judged on the auction as it really went
  const rows = [];
  BP.auction.forEach((a, i) => {
    if (a.by !== 'S') return;
    const before = BP.auction.slice(0, i), r = botCall(BP.hands.S, 'S', BP.dealer, before, BP.vul);
    const desc = describeCall(before.concat({ by: 'S', call: r.call, alert: r.alert }), i, BP.vul) || '';
    const same = r.call === a.call;
    rows.push(`<tr class="${same ? '' : 'bp-diff'}"><td>${bpCallHTML(a.call)}</td><td>${bpCallHTML(r.call)}</td><td class="note">${redSym(esc(desc))}</td></tr>`);
  });
  bpEl('bpResult').innerHTML = `<div class="bp-res"><h2 id="bpReview" tabindex="-1">Board ${BP.board} review</h2>
    <div id="bpAnalysis" aria-live="polite" aria-atomic="true" data-bpwaiting><p class="note">Analysing…</p></div>
    <table class="bp-cmp" aria-label="Your calls compared with the robot">
      <thead><tr><th scope="col">You</th><th scope="col">Robot</th><th scope="col">Robot's call means</th></tr></thead>
      <tbody>${rows.join('')}</tbody></table>
    <p class="note">Robots' auction: ${BP.robotAuction.map(a => bpCallHTML(a.call)).join(' ')}</p>${typeof Conv !== 'undefined' ? Conv.bpResultHTML(BP) : ''}
    <div class="row"><button class="btn primary" data-bpnext="1" aria-keyshortcuts="N">Next deal</button></div></div>`;
  // The comparison and its controls stay in place when double-dummy analysis resolves.
  bpAnalysisUpdated();
  bpEl('bpReview').focus();
}
function bpAnalysisUpdated(key) {
  if (!BP.on || !BP.done || (key && key !== handsKey(BP.hands))) return;
  const panel = bpEl('bpAnalysis');
  if (!panel?.hasAttribute('data-bpwaiting')) return;
  const en = ddEntry(BP.hands);
  let summary;
  if (DD.failed) summary = '<p class="note">Double-dummy analysis isn\'t available in this browser.</p>';
  else if (en && en.failed) summary = '<p class="note">Double-dummy analysis isn\'t available for this deal.</p>';
  else if (!en || !en.done) return;
  else {
    const c = finalContract(BP.auction), rc = finalContract(BP.robotAuction);
    const par = parScore(en.table, BP.vul), you = bpScoreOf(c, en.table), rob = bpScoreOf(rc, en.table);
    const imp = toImps(you.ns - par.scoreNS), rimp = toImps(rob.ns - par.scoreNS);
    if (!BP.scored) { if (typeof progLog === 'function') progLog('bid', imp >= Math.min(0, rimp)); /* feature: progress */ BP.scored = true; BP.deals++; BP.total += imp; bpEl('bpScore').textContent = `${BP.deals} deal${BP.deals === 1 ? '' : 's'}, ${bpImps(BP.total)}`; }
    const line = (cc, r) => cc ? `${contractHTML(cc)}, ${r.tricks} tricks (${resultText(cc, r.tricks)}), N-S ${bpSign(r.ns)}` : 'Passed out, N-S 0';
    summary = `<p><b>You:</b> ${line(c, you)}. <b>${bpImps(imp)}</b> against par.</p>
      <p><b>Par:</b> ${redSym(esc(par.text.replace(/(by \w+)([=+-])/, '$1 $2')))}, N-S ${bpSign(par.scoreNS)}.</p>
      <p><b>Robot in your seat:</b> ${line(rc, rob)}, ${bpImps(rimp)}.</p>`;
  }
  panel.removeAttribute('data-bpwaiting');
  panel.innerHTML = summary;
}
function bpClick(e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset;
  if (b.id === 'bpLeave') leaveBidPractice();
  else if (d.bplevel) { BP.level = +d.bplevel; BP.pending = null; bpRenderBox(); bpFocusBox('.st button'); }
  else if (d.bpcall) bpCall(d.bpcall);
  else if (d.bpconfirm && BP.pending) bpCall(BP.pending, true);
  else if (d.bpcancel) bpCancelCall();
  else if (d.bidMeanings && BP.on && !BP.done) showBidMeanings(BP, 'S', BP.level, 'practice');
  else if (d.bpnext) { bpNext(); bpFocusBox(); }
  else if (d.alert) toggleExplain(b, d.alert);
  else return;
  e.stopPropagation();
}
function bpKeydown(e) {
  if (!BP.on || e.defaultPrevented || e.isComposing || e.ctrlKey || e.metaKey || e.altKey ||
      e.target.isContentEditable || e.target.matches('input, textarea, select') || bpEl('modalRoot').firstChild) return;
  const inBox = bpEl('bpBox').contains(e.target);
  if (e.repeat) {
    // Enter activates buttons on keydown. Require a fresh press when selection moves focus to Confirm.
    if (inBox && e.key === 'Enter') e.preventDefault();
    return;
  }
  if (e.key === 'Escape' && BP.pending) {
    e.preventDefault(); e.stopPropagation(); bpCancelCall();
    return;
  }
  const key = e.key.toUpperCase();
  if (BP.done) {
    if (key === 'N' && e.target.matches('#bpReview, [data-bpnext]')) {
      e.preventDefault(); e.stopPropagation(); bpNext(); bpFocusBox();
    }
    return;
  }
  if (!inBox) return;
  let selector;
  if (/^[1-7]$/.test(key)) selector = `[data-bplevel="${key}"]`;
  else if (BP.level && STRAINS.includes(key)) selector = `[data-bpcall="${BP.level}${key}"]`;
  else if (key === 'P') selector = '[data-bpcall="P"]';
  else if (key === 'X') selector = ':is([data-bpcall="X"], [data-bpcall="XX"])';
  const button = selector && bpEl('bpBox').querySelector(`${selector}:not(:disabled)`);
  if (button) { e.preventDefault(); e.stopPropagation(); button.click(); }
}
{ const b = bpEl('bidPracticeBtn'); if (b) b.addEventListener('click', () => startBidPractice()); }
if (typeof Conv !== 'undefined') Conv.hookBP(); // js/conventions.js ran first: it wraps these functions now (feature: conventions)
