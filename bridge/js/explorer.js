// ===== feature: explorer =====
// Bidding explorer: build any auction with the bidding box (any dealer and vulnerability) and see what the robots'
// system (js/bidding.js, read-only) takes every call to mean. With a hand for the seat to call (typed, dealt, or an
// "Example hand" that fits the auction so far) it shows the robot's call there. Self-contained: its own screen,
// built on first use. Loaded on first tap (index.html, perf15) after js/bx.js, whose bx* helpers it uses (its keys too).

// ---- the explorer ----
const EX = { on: false, fromTable: false, dealer: 'N', vul: 'None', auction: [], level: null, hands: {}, ex: {}, msg: '' };
try { const s = JSON.parse(localStorage.getItem('bridge-ex') || 'null'); if (s && SEATS.includes(s.dealer)) { EX.dealer = s.dealer; EX.vul = ['None', 'NS', 'EW', 'Both'].includes(s.vul) ? s.vul : 'None'; EX.auction = (s.calls || []).map(c => ({ call: c })); } } catch (e) { }

function exBuild() {
  if (bxEl('explorer')) return;
  const s = document.createElement('section');
  s.id = 'explorer'; s.className = 'hidden';
  const opt = (v, t) => `<option value="${v}">${t}</option>`;
  s.innerHTML = `<div class="topbar"><span class="tt">Bidding explorer</span>
    <label class="row note bx-sel">Dealer <select id="exDealer">${SEATS.map(x => opt(x, SEAT_NAME[x])).join('')}</select></label>
    <label class="row note bx-sel">Vul <select id="exVul">${opt('None', 'None')}${opt('NS', 'N-S')}${opt('EW', 'E-W')}${opt('Both', 'Both')}</select></label>
    <button class="btn small" id="exUndo">Undo</button><button class="btn small" id="exClear">Clear</button>
    <button class="btn small" id="exLeave">Leave</button></div>
    <div class="bx-wrap"><div class="bx-main"><div id="exTurn" class="note"></div><div id="exBox"></div><div id="exHandBox"></div></div>
    <div class="bx-side"><div id="exGrid"></div><div id="exList"></div></div></div>`;
  bxEl('tableView').after(s); // after the table's topbar: app.js finds that one as the first .topbar
  s.addEventListener('click', exClick);
  bxEl('exDealer').addEventListener('change', e => { EX.dealer = e.target.value; EX.ex = {}; exRelabel(); exRender(); });
  bxEl('exVul').addEventListener('change', e => { EX.vul = e.target.value; EX.ex = {}; exRender(); });
}
function exRelabel() { let s = EX.dealer; for (const a of EX.auction) { a.by = s; s = nextSeat(s); } }
function exSave() { try { localStorage.setItem('bridge-ex', JSON.stringify({ dealer: EX.dealer, vul: EX.vul, calls: EX.auction.map(a => a.call) })); } catch (e) { } }
function startExplorer() {
  exBuild();
  EX.fromTable = bxOpenScreen('explorer'); EX.on = true;
  // a saved auction that is no longer legal (it shouldn't happen) starts afresh
  exRelabel();
  for (let i = 0; i < EX.auction.length; i++) if (!legalCalls(EX.dealer, EX.auction.slice(0, i)).includes(EX.auction[i].call)) { EX.auction = []; break; }
  bxEl('exDealer').value = EX.dealer; bxEl('exVul').value = EX.vul;
  exRender(); exFocus();
}
function leaveExplorer() { EX.on = false; bxCloseScreen('explorer', EX.fromTable, 'explorerBtn'); }
function exFocus(part) { const b = bxEl('exBox') && bxEl('exBox').querySelector(`${part || ''} button:not(:disabled)`); if (b) b.focus({ preventScroll: true }); }
const exSeat = () => auctionTurn(EX.dealer, EX.auction);
function exCall(call, alert) {
  if (auctionOver(EX.auction) || !legalCalls(EX.dealer, EX.auction).includes(call)) return;
  const a = { by: exSeat(), call }; if (alert) a.alert = alert;
  EX.auction.push(a); EX.level = null; EX.msg = ''; exSave(); exRender();
}
function exUndo() { if (!EX.auction.length) return; EX.auction.pop(); EX.level = null; EX.msg = ''; exSave(); exRender(); }
function exClear() { EX.auction = []; EX.level = null; EX.hands = {}; EX.ex = {}; EX.msg = ''; exSave(); exRender(); }

function exRender() {
  const over = auctionOver(EX.auction), seat = exSeat();
  bxEl('exUndo').disabled = !EX.auction.length; bxEl('exClear').disabled = !EX.auction.length && !Object.keys(EX.hands).length;
  bxEl('exGrid').innerHTML = bxGridHTML(EX.auction, EX.dealer, EX.vul, !over);
  // every call with its meaning, in order
  let metas = null; try { metas = auctionMetas(EX.auction, EX.vul); } catch (e) { metas = null; }
  // (the grid shows the whole auction; a pass that means nothing special isn't listed)
  const rows = EX.auction.map((a, i) => {
    const m = bxMeaning(EX.auction, i, EX.vul, metas);
    if (a.call === 'P' && !m.text) return '';
    const tag = m.kind === 'alert' ? '<span class="bx-al">Alert</span> ' : m.kind === 'announce' ? `<span class="bx-an">Announced "${bxEsc(m.say)}"</span> ` : '';
    return `<tr><td class="bx-by">${a.by}</td><td class="bx-c">${bxCallHTML(a.call)}</td><td>${tag}${m.text ? bxText(m.text) : a.call === 'P' ? '' : '<span class="note">No special meaning</span>'}</td></tr>`;
  });
  bxEl('exList').innerHTML = rows.some(Boolean) ? `<table class="bx-list">${rows.join('')}</table>` : EX.auction.length ? '' : '<p class="note">Bid with the box to build an auction. Every call is explained as the robots read it.</p>';
  if (over) {
    const c = finalContract(EX.auction);
    bxEl('exTurn').innerHTML = `Auction over: ${c ? redSym(esc(contractText(c))) : 'passed out'}.`;
    bxEl('exBox').innerHTML = ''; bxEl('exHandBox').innerHTML = '';
    return;
  }
  bxEl('exTurn').textContent = `${SEAT_NAME[seat]} to call.`;
  bxEl('exBox').innerHTML = bxBoxHTML(EX.dealer, EX.auction, EX.level, 'ex');
  exRenderHand();
}
function exRenderHand() {
  const seat = exSeat(), hand = EX.hands[seat];
  let out = `<div class="bx-hand-head"><b>${SEAT_NAME[seat]}'s hand</b>
    <button class="btn small" data-exdeal="1">Deal</button><button class="btn small" data-exexample="1" title="A hand that fits ${SEAT_NAME[seat]}'s calls so far">Example hand</button>
    ${hand ? '<button class="btn small" data-exdrop="1">Remove</button>' : ''}</div>
    <div class="row bx-in"><input type="text" id="exHandIn" placeholder="AKQ2 J54 T92 832" aria-label="${SEAT_NAME[seat]}'s hand, spades first" value="${hand ? bxHandText(hand) : ''}"><button class="btn small" data-exset="1">Set</button></div>`;
  if (EX.msg) out += `<p class="note">${bxEsc(EX.msg)}</p>`;
  if (hand) {
    const r = botCall(hand, seat, EX.dealer, EX.auction, EX.vul);
    const after = EX.auction.concat(r.alert ? { by: seat, call: r.call, alert: r.alert } : { by: seat, call: r.call });
    let metas = null; try { metas = auctionMetas(after, EX.vul); } catch (e) { metas = null; }
    const m = bxMeaning(after, after.length - 1, EX.vul, metas);
    const tag = m.kind === 'alert' ? ' <span class="bx-al">Alert</span>' : m.kind === 'announce' ? ` <span class="bx-an">Announced</span>` : '';
    const note = EX.ex[seat] === false ? '<p class="note">No hand found that the robot would have bid this way with, so this one only fits the points and suit lengths the calls show.</p>' : '';
    out += `<div class="bx-hand">${bxHandHTML(hand)}</div>${note}
      <p class="bx-robot">Robot's call: <b>${bxCallHTML(r.call)}</b>${tag}${m.text ? ` <span class="note">${bxText(m.text)}</span>` : ''}
      <button class="btn small" data-exbid="${r.call}"${r.alert ? ` data-exalert="${bxEsc(r.alert)}"` : ''}>Bid it</button></p>`;
  }
  bxEl('exHandBox').innerHTML = out;
}
function exClick(e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset, seat = exSeat();
  if (b.id === 'exLeave') leaveExplorer();
  else if (b.id === 'exUndo') { exUndo(); }
  else if (b.id === 'exClear') { exClear(); exFocus(); }
  else if (d.exlevel) { EX.level = +d.exlevel; bxEl('exBox').innerHTML = bxBoxHTML(EX.dealer, EX.auction, EX.level, 'ex'); exFocus('.st'); }
  else if (d.excall) { exCall(d.excall); exFocus(); }
  else if (d.exbid) { exCall(d.exbid, d.exalert); exFocus(); }
  else if (d.exdeal) { EX.hands[seat] = deal()[seat]; delete EX.ex[seat]; EX.msg = ''; exRenderHand(); }
  else if (d.exdrop) { delete EX.hands[seat]; delete EX.ex[seat]; EX.msg = ''; exRenderHand(); }
  else if (d.exset) exSetHand();
  else if (d.exexample) {
    b.disabled = true; b.textContent = 'Dealing…';
    setTimeout(() => { // let "Dealing…" paint first
      const r = bxExample(EX.auction, EX.dealer, EX.vul, seat);
      if (r) { EX.hands[seat] = r.cards; EX.ex[seat] = r.strict; EX.msg = ''; } else EX.msg = 'No hand found that fits these calls.';
      exRenderHand();
    }, 20);
  }
  else if (d.alert) { if (bxEl('explainPop')) hideExplain(); else showExplain(b, d.alert); }
  else return;
  e.stopPropagation();
}
function exSetHand() {
  const seat = exSeat(), v = bxEl('exHandIn').value;
  if (!v.trim()) { delete EX.hands[seat]; EX.msg = ''; exRenderHand(); return; }
  const r = bxParseHand(v);
  if (r.error) { EX.msg = r.error; exRenderHand(); const i = bxEl('exHandIn'); i.value = v; i.focus(); return; }
  EX.hands[seat] = r.cards; delete EX.ex[seat]; EX.msg = ''; exRenderHand();
}

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest('[data-explorer]')) startExplorer(); });
  const b = bxEl('explorerBtn'); if (b) b.addEventListener('click', () => startExplorer());
}

