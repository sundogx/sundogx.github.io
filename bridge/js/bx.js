// ===== feature: explorer (its shared helpers) =====
// The bx* helpers: screens (open, close, hide), hands, calls, the bidding box and grid, and the keys while the explorer
// or the flashcards are open. Every practice screen, js/dealgen.js and js/app.js use them, so this small file loads
// with the page; js/explorer.js and js/flashcards.js load on first tap (index.html, perf15). Loaded before app.js; uses
// js/render.js / js/app.js helpers at run time.
const bxEl = id => document.getElementById(id);
const bxEsc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const bxRed = s => s === 'H' || s === 'D';
// a call as HTML: the level black, the suit symbol in its colour
const bxCallHTML = call => bidValue(call) >= 0
  ? `${call[0]}${call[1] === 'N' ? 'NT' : `<span class="${bxRed(call[1]) ? 'red ' : ''}s-${call[1]}">${SYM[call[1]]}</span>`}`
  : call === 'P' ? '<span class="bx-p">Pass</span>' : call;
// plain text with ♥ ♦ in red (the system's explanations use suit symbols)
const bxText = s => bxEsc(s).replace(/[♥♦]/g, x => `<span class="red s-${x === '♥' ? 'H' : 'D'}">${x}</span>`);

function bxHandHTML(cards) {
  return SUITS.map(s => {
    const cs = sortHand(cards).filter(c => c[0] === s);
    return `<div class="bx-suit"><span class="${bxRed(s) ? 'red ' : ''}s-${s}">${SYM[s]}</span> ${cs.length ? cs.map(c => rankLabel(c[1])).join(' ') : '–'}</div>`;
  }).join('') + `<div class="note">${hcp(cards)} HCP</div>`;
}
// "AKQ2 J54 T92 832" (spades hearts diamonds clubs), the same with dots, or with suit letters ("S AKQ2 H J54 ...")
const bxHandText = cards => SUITS.map(s => sortHand(cards).filter(c => c[0] === s).map(c => c[1]).join('') || '-').join(' ');
function bxParseHand(str) {
  let s = String(str || '').toUpperCase().replace(/10/g, 'T').replace(/[♠]/g, ' S ').replace(/[♥]/g, ' H ').replace(/[♦]/g, ' D ').replace(/[♣]/g, ' C ');
  let groups;
  if (/[SHDC]/.test(s)) { // no rank is S, H, D or C, so these are suit letters
    // suit letters: S AKQ2 H J54 D T9 C 832 (missing suits are voids)
    const m = {}; let cur = null;
    for (const ch of s.replace(/[:,.]/g, ' ')) {
      if ('SHDC'.includes(ch)) { cur = ch; m[cur] = m[cur] || ''; }
      else if (/[AKQJT2-9]/.test(ch)) { if (!cur) return { error: 'Put a suit letter before each suit.' }; m[cur] += ch; }
    }
    groups = SUITS.map(x => m[x] || '');
  } else {
    groups = s.trim().split(/[\s.,/|]+/).filter(Boolean).map(g => g === '-' || g === '—' ? '' : g);
    if (groups.length !== 4) return { error: 'Type four suits, spades first: AKQ2 J54 T92 832 (a dash for a void).' };
  }
  const cards = [];
  for (let i = 0; i < 4; i++) for (const r of groups[i].replace(/[-—]/g, '')) {
    if (!RANKS.includes(r)) return { error: `"${r}" isn't a card rank.` };
    const c = SUITS[i] + r;
    if (cards.includes(c)) return { error: `${SYM[SUITS[i]]}${rankLabel(r)} is there twice.` };
    cards.push(c);
  }
  if (cards.length !== 13) return { error: `That is ${cards.length} card${cards.length === 1 ? '' : 's'}; a hand has 13.` };
  return { cards: sortHand(cards) };
}
// the bidding box; pre tells the explorer's, the flashcards' and Your mistakes' (dr) buttons apart
function bxBoxHTML(dealer, auction, level, pre) {
  const legal = legalCalls(dealer, auction);
  const minLevel = [1, 2, 3, 4, 5, 6, 7].find(l => STRAINS.some(s => legal.includes(l + s)));
  return `<div class="bbox"><div class="lv">${[1, 2, 3, 4, 5, 6, 7].map(l => `<button class="bcard ${level === l ? 'sel' : ''}" data-${pre}level="${l}" ${!minLevel || l < minLevel ? 'disabled' : ''}>${l}</button>`).join('')}</div>
    <div class="st">${STRAINS.map(s => `<button class="bcard ${bxRed(s) ? 'red' : ''} s-${s}" data-${pre}call="${level ? level + s : ''}" aria-label="${strainLabel(level, s)}" ${level && legal.includes(level + s) ? '' : 'disabled'}>${SYM[s]}</button>`).join('')}</div>
    <div class="sp"><button class="bcard pass" data-${pre}call="P">Pass</button><button class="bcard dbl" data-${pre}call="X" aria-label="X, double" ${legal.includes('X') ? '' : 'disabled'}>X</button><button class="bcard rdbl" data-${pre}call="XX" aria-label="XX, redouble" ${legal.includes('XX') ? '' : 'disabled'}>XX</button></div></div>`;
}
// the auction grid with every call explained by the system (all seats treated as robots); '?' for the next call
function bxGridHTML(auction, dealer, vul, open) {
  const view = { seats: { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'robot' }, W: { kind: 'robot' } }, auction, phase: open ? 'auction' : 'done' };
  return auctionGridHTML(view, auction, dealer, vul, null);
}
// keyboard for a bidding box: 1-7 pick a level, C D H S N bid, P pass, X double or redouble. Returns true if used.
function bxBoxKey(k, dealer, auction, level, setLevel, call) {
  const legal = legalCalls(dealer, auction);
  if (/^[1-7]$/.test(k)) { if (STRAINS.some(s => legal.includes(k + s))) setLevel(+k); return true; }
  const st = { c: 'C', d: 'D', h: 'H', s: 'S', n: 'N' }[k];
  if (st && level && legal.includes(level + st)) { call(level + st); return true; }
  if (k === 'p') { call('P'); return true; }
  if (k === 'x') { const c = legal.includes('X') ? 'X' : legal.includes('XX') ? 'XX' : null; if (c) call(c); return true; }
  return false;
}
// does this hand fit what the seat has shown (points and suit lengths, as the system reads its calls)?
function bxFitsShown(cards, sh) {
  const p = hcp(cards), L = suitLengths(cards);
  if (p < sh.pts || p > sh.ptsMax) return false;
  for (const s of SUITS) if (L[s] < (sh.len[s] || 0) || L[s] > (sh.maxLen[s] ?? 13)) return false;
  return true;
}
// A hand for `seat` that fits the auction: first one the robot would have bid exactly this way with (each of the
// seat's own calls is its robot call there), else one that fits what those calls show. { cards, strict } or null.
function bxExample(auction, dealer, vul, seat, ms = 1500) {
  const own = []; auction.forEach((a, i) => { if (a.by === seat) own.push(i); });
  const t0 = Date.now(), strictMs = own.length ? ms * 0.65 : 0;
  if (!own.length) return { cards: deal()[seat], strict: true };
  while (Date.now() - t0 < strictMs) {
    const cards = deal()[seat];
    let ok = true;
    for (const i of own) { const r = botCall(cards, seat, dealer, auction.slice(0, i), vul); if (!r || r.call !== auction[i].call) { ok = false; break; } }
    if (ok) return { cards, strict: true };
  }
  let sh = null; try { sh = shown(auction, seat, vul); } catch (e) { sh = null; }
  if (!sh) return null;
  while (Date.now() - t0 < ms) { const cards = deal()[seat]; if (bxFitsShown(cards, sh)) return { cards, strict: false }; }
  return null;
}
// what the system says a call means, and whether it is alerted or announced (by the app's ACBL reading)
const bxMetas = (auction, vul) => { try { return auctionMetas(auction, vul); } catch (e) { return null; } }; // what every call shows (null if it fails)
function bxMeaning(auction, i, vul, metas) {
  let text = null, alert = null;
  try { text = describeCall(auction, i, vul, metas); alert = (metas && metas[i] && metas[i].alert) || null; } catch (e) { text = null; }
  const a = auction[i];
  if (a.alert && !(text && text.startsWith(a.alert))) { text = a.alert; alert = a.alert; } // a robot's own reason (a judgement double)
  const ak = text && typeof alertKind === 'function' ? alertKind(alert, auction, i) : null;
  return { text, kind: ak ? ak.kind : null, say: ak ? ak.say : null };
}
// leaving the screen goes back where it was opened from: the table, if one is still open, else the home page
function bxOpenScreen(id) {
  if (typeof leaveModals === 'function') leaveModals();
  if (typeof BP !== 'undefined' && BP.on && typeof leaveBidPractice === 'function') leaveBidPractice();
  const fromTable = !bxEl('tableView').classList.contains('hidden');
  for (const s of ['home', 'tableView', 'explorer', 'flashcards']) { const el = bxEl(s); if (el) el.classList.add('hidden'); }
  bxEl(id).classList.remove('hidden');
  if (typeof lobbyTimer !== 'undefined') clearInterval(lobbyTimer);
  window.scrollTo(0, 0);
  return fromTable;
}
function bxCloseScreen(id, fromTable, focusId) {
  hideExplain();
  bxEl(id).classList.add('hidden');
  if (fromTable && typeof T !== 'undefined' && T) { bxEl('tableView').classList.remove('hidden'); if (typeof render === 'function') render(); return; }
  bxEl('home').classList.remove('hidden');
  const b = focusId && bxEl(focusId); if (b) b.focus({ preventScroll: true });
  if (typeof startLobby === 'function') startLobby();
}
// another screen takes over (a table opened from a #deal= link, or home): close these without going back anywhere
function bxHideScreens() {
  if (typeof EX !== 'undefined') EX.on = false;
  if (typeof FC !== 'undefined') FC.on = false;
  for (const s of ['explorer', 'flashcards']) { const el = bxEl(s); if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); hideExplain(); } }
}
const bxVisible = id => { const el = bxEl(id); return !!el && !el.classList.contains('hidden'); };

// Keys while the explorer or the flashcards are open. Caught before the table's own keys (a table left open
// under the screen must not take a P as a pass); default actions such as typing still happen.
if (typeof window !== 'undefined') window.addEventListener('keydown', e => {
  const exOn = bxVisible('explorer'), fcOn = bxVisible('flashcards');
  if (!exOn && !fcOn) return;
  if (bxEl('modalRoot') && bxEl('modalRoot').firstChild) return;
  e.stopPropagation();
  if (e.key === 'Escape' && bxEl('explainPop')) { hideExplain(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('.agrid [data-alert]')) {
    e.preventDefault(); if (bxEl('explainPop')) hideExplain(); else showExplain(e.target, e.target.dataset.alert); return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const tag = (e.target.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    if (exOn && e.key === 'Enter' && e.target.id === 'exHandIn') { e.preventDefault(); exSetHand(); }
    return;
  }
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (exOn) {
    if (k === 'u' || k === 'Backspace') { exUndo(); exFocus(); e.preventDefault(); return; }
    if (!auctionOver(EX.auction) && bxBoxKey(k, EX.dealer, EX.auction, EX.level, l => { EX.level = l; bxEl('exBox').innerHTML = bxBoxHTML(EX.dealer, EX.auction, EX.level, 'ex'); exFocus('.st'); }, c => { exCall(c); exFocus(); })) e.preventDefault();
  } else if (typeof fcKey === 'function') fcKey(k, e);
}, true);

if (typeof module !== 'undefined') module.exports = { bxParseHand, bxExample, bxFitsShown, bxHandText };
