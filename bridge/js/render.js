// ======================= App, part 1 of 2: shared core and drawing the table =======================
// The page's main script is two plain scripts that share their globals, loaded in this order (index.html):
// js/render.js (this file), then js/app.js. js/app.js's top-level code may use this file; this file's top-level code
// uses only the scripts index.html loads earlier. Functions call across both once the page runs. (Two files, not
// more: each extra file is one more request, and on a slow phone's first visit three more cost about 0.3 s.)
//
// Shared core: small DOM helpers ($, esc, setText, setHTML), display options (Prefs), identity (Local, me), the
// current table T, table actions (doAct, act) and the robots' scheduler.
const UI_SUITS = ['S', 'H', 'C', 'D']; // alternate colours in hand display
const isRed = s => s === 'H' || s === 'D';
const esc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const $ = id => document.getElementById(id);
// a11y25's level-one heading for the screens other than home (index.html #srH1) shows while #home is hidden (style.css).
// perf28: a class set here, not a '#home:not(.hidden) ~ #srH1' rule, which restyled the page on each home/screen switch.
// The observer runs before the next style and paint, and the heading is out of the flow (.sr), so nothing else moves.
{ const home = $('home'), h1 = $('srH1'); if (home && h1) { const sync = () => h1.classList.toggle('on', home.classList.contains('hidden')); sync(); new MutationObserver(sync).observe(home, { attributes: true, attributeFilter: ['class'] }); } }
// feature: perf: writing the same text or HTML again still makes the browser lay the page out again, so skip it
const setText = (el, v) => { if (el.textContent !== v) el.textContent = v; };
const setHTML = (el, v) => { if (el._html !== v || el.childNodes.length !== el._n) { el.innerHTML = v; el._html = v; el._n = el.childNodes.length; } };
// display options, kept in this browser
const Prefs = (() => {
  let p = {};
  try { p = JSON.parse(localStorage.getItem('bridge-prefs')) || {}; } catch (e) { }
  if (!p.autoPlayOff) { delete p.autoPlay; p.autoPlayOff = 1; } // auto-play became off by default (owner, 2026-11-20): reset it once
  try { if (p.contrast === undefined && localStorage.getItem('bridge-contrast') === '1') p.contrast = true; } catch (e) { }
  return Object.assign({ contrast: false, deck4: false, confirm: false, confirmBid: false, speed: 'normal', hint: false, autoNext: false, autoPlay: false /* feature: autoplay; off by default */ }, p);
})();
function savePrefs() { try { localStorage.setItem('bridge-prefs', JSON.stringify(Prefs)); } catch (e) { } }
function applyPrefs() {
  const r = document.documentElement;
  if (Prefs.contrast) r.setAttribute('data-contrast', 'high'); else r.removeAttribute('data-contrast');
  if (Prefs.deck4) r.setAttribute('data-deck', '4'); else r.removeAttribute('data-deck');
}
applyPrefs();
const rid = n => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');

// ---------- identity (this browser) ----------
const Local = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }, // false: storage full or blocked
};
async function idFromSecret(secret) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret));
  return 'u' + [...new Uint8Array(buf)].slice(0, 8).map(b => b.toString(16).padStart(2, '0')).join('');
}

// Every table action goes through here: practice runs it in this browser, online tables send it to the server,
// which checks it against the rules and tells everyone the result.
const LOCAL_ACTS = {
  card: (s, seat, card) => controllerOf(s, seat) === mySeat(s) ? A.card(s, seat, card) : false,
  call: (s, call, alert) => A.call(s, mySeat(s), call, alert),
  claim: (s, n, seenLeft) => A.claim(s, mySeat(s), n, seenLeft),
  respond: (s, accept) => A.respond(s, mySeat(s), accept),
  cancelClaim: s => A.cancelClaim(s, mySeat(s)),
  undo: s => A.undo(s, mySeat(s)),
};
function doAct(name, ...args) {
  if (!T) return;
  if (T.local && practiceStale && practiceCatchUp()) return; // the practice went on in another tab: show that first
  if (name === 'next' && swNext()) return; /* feature: swreload */
  if (T.local) return act(s => (LOCAL_ACTS[name] || A[name])(s, ...args));
  Net.send({ type: 'act', name, args });
}

let me = { id: '', name: '', secret: '' };
let T = null;            // current table state
let lobbyTimer = null, robotTimer = null;
let clockSkew = 0; // server time minus this device's time, for online tables
const serverNow = () => Date.now() + (T && !T.local ? clockSkew : 0);
let selLevel = null;
let selCard = null;     // card picked (confirm-before-play, or keyboard) but not played yet
let actChain = Promise.resolve();

function toast(msg, ms = 2600) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg;
  document.body.appendChild(d); setTimeout(() => d.remove(), ms);
  srQueue([msg]); // a11y25: a live region added with its text already in it is often not read, so the page's own (#srLive) says it
}

async function act(fn) {
  actChain = actChain.then(async () => {
    let base = T;
    if (!base) return false; // left the table while an earlier action was queued
    const { history, chat, ...rest } = base;
    const s = structuredClone(rest);
    s.history = history.slice(); s.chat = chat.slice();
    const r = fn(s);
    if (r !== false && typeof dealsAfterAct === 'function') dealsAfterAct(s); /* feature: deals */
    if (r !== false && typeof PlayFrom !== 'undefined') PlayFrom.afterAct(s); /* feature: playfrom */
    if (r !== false && typeof PracticeModes !== 'undefined') PracticeModes.afterAct(s); /* feature: minibridge */
    if (r === false) { if (base !== T) { T = base; render(); } return false; }
    s.version = (s.version || 0) + 1; s.updatedAt = Date.now();
    T = s; render(); return true;
  }).catch(e => console.error(e));
  return actChain;
}

// ---------- robots ----------
function stopRobot() { clearTimeout(robotTimer); robotTimer = null; }
function scheduleRobot() {
  // practice: start the solver workers during the auction so the opening lead and first cards aren't cold
  // (after the frame is painted: starting the workers costs the first table's tap ~4 ms at 4x CPU; tap41)
  // Beginner robots play by heuristic, so skip the warm-up unless hints or trick learning need the solver.
  if (T && T.local && T.phase === 'auction' && typeof robotDDWarm === 'function') {
    const heuristic = typeof Learn !== 'undefined' && Learn.ok(T) && Learn.LEVELS[Prefs.robotLevel]?.heuristic;
    if (!heuristic || Prefs.hint || Prefs.learnTricks) afterPaint(() => { if (T && T.local && T.phase === 'auction') robotDDWarm(); });
  }
  if (robotTimer || !T || (practiceStale && isPractice(T))) return; // (a practice that went on in another tab: app.js)
  const ts = turnSeat(T); if (!ts || T.claim) return;
  const o = occupant(T, controllerOf(T, ts));
  if (!o || o.kind !== 'robot' || !T.local) return; // online: the server plays the robots
  const tr = T.play && T.play.tricks[T.play.tricks.length - 1];
  const m = speedMult() * (dummyIdle(T) ? 0.5 : 1), pause = T.phase === 'auction' ? 500 * m : (tr && tr.cards.length === 4 ? trickHoldMs() + 300 * m : 900 * m); // a robot's card waits at least this long (raised from 550 ms, owner 2026-11-20)
  // card play: the solver thinks (in a worker, at most ~1.5 s) while the robot's usual pause runs
  // feature: perf (b2): the solver is started after the frame is painted. Its start runs on this thread (the robot's view;
  // at the first two tricks also the heuristic's card and the shared decision's setup, up to ~25 ms at 4x CPU), and
  // this runs inside the tap or robot card that drew the table, so it held that card back from the screen. The pause
  // below is 200 ms or more, so the robot waits no longer. The same table (t) is read, so the card is the same.
  // (A task of its own, not with the rest of afterPaint's queue, so no task is longer for it.)
  const key = T.phase === 'play' ? playKey(T) : null, t = T;
  const hint = key ? new Promise(res => afterPaint(() => setTimeout(res, 0)))
    .then(() => robotTimer === id && T && playKey(T) === key ? robotDDCard(t, ts) : null)
    .then(card => card && { key, card }) : null;
  const ben = !key && typeof BenBridge !== 'undefined' ? BenBridge.call(T, ts) : null; // BEN robots' call (js/benbridge.js), if that option is on
  const id = robotTimer = setTimeout(async () => {
    const h = hint ? await hint.catch(() => null) : null, bc = ben ? await ben.catch(() => null) : null; // a failed solver or BEN never stalls the robots
    if (robotTimer !== id) return; // left the table meanwhile
    robotTimer = null;
    if (!T || (key && playKey(T) !== key)) { scheduleRobot(); return; } // the position changed (undo): think again
    await act(s => (bc && BenBridge.applyCall(s, ts, bc)) || A.robotStep(s, h));
    scheduleRobot();
  }, pause);
}

// ======================= drawing the table =======================
// The felt (seats, hands, trick, banners), your hand, the bidding box, call explanations and alerts, the side panes
// (auction, chat, results) and render(), which draws them all after every change.
// ---------- rendering ----------
function orient(t) {
  const base = mySeat(t) || 'S';
  return { bottom: base, left: nextSeat(base), top: partnerOf(base), right: nextSeat(partnerOf(base)) };
}
function currentCards(t, seat) {
  if (!t.hands) return [];
  if (t.phase === 'play' || t.phase === 'done') return remainingHand(t.hands, t.play, seat);
  return t.hands[seat];
}
function myLegal(t, seat) {
  const mine = mySeat(t);
  if (!mine || t.phase !== 'play' || t.claim || t.timeUp) return [];
  const ts = turnSeat(t);
  if (ts !== seat || controllerOf(t, ts) !== mine) return [];
  return legalPlays(t.hands, t.play, t.contract, seat);
}
// a11y25: a card or a call in words for the live region ("ace of spades", "1 heart"); ♥ was read as "black heart suit"
const RANK_WORD = { A: 'ace', K: 'king', Q: 'queen', J: 'jack', T: '10' };
const cardWords = c => `${RANK_WORD[c[1]] || c[1]} of ${STRAIN_WORD[suitOf(c)]}`;
const callWords = call => call === 'P' ? 'Pass' : call === 'X' ? 'Double' : call === 'XX' ? 'Redouble'
  : `${call[0]} ${call[1] === 'N' ? 'notrump' : ({ C: 'club', D: 'diamond', H: 'heart', S: 'spade' })[call[1]] + (call[0] === '1' ? '' : 's')}`;
// the same as a name for a call shown as text: it starts with what is shown (speech input says "click XX" or "click 1NT")
const callAction = call => call === 'P' ? 'Pass' : call === 'X' ? 'Double' : call === 'XX' ? 'Redouble' : 'Bid ' + callText(call); // a button's or a hint's words
const callLabel = call => call === 'X' ? 'X, double' : call === 'XX' ? 'XX, redouble' : call[1] === 'N' ? call[0] + 'NT, notrump' : callWords(call);
function cardHTML(c, cls = '', attrs = '') {
  const s = suitOf(c), r = rankLabel(c[1]);
  return `<button class="card ${isRed(s) ? 'red' : ''} s-${s} ${cls}" ${attrs}${/\bdim\b/.test(cls) ? ' aria-disabled="true"' : ''} aria-label="${r} of ${STRAIN_WORD[s]}"><span class="cr">${r}</span><span class="cs">${SYM[s]}</span><span class="cb">${SYM[s]}</span></button>`;
}
function rowsHTML(cards, legal = [], seat = '', order = UI_SUITS) {
  return `<div class="rows">${order.map(s => {
    const cs = cards.filter(c => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));
    const al = c => ` aria-label="${rankLabel(c[1])} of ${STRAIN_WORD[s]}"`; // screen readers hear the suit too, not the rank alone (stab4); the rank as shown, so speech input ("click Q of spades") works
    const ranks = cs.length ? cs.map(c => legal.includes(c)
      ? `<button class="rk play ${c === selCard ? 'sel' : ''} ${isHint(c) ? 'hint' : ''}${c[1] === 'T' ? ' ten' : ''}" data-play="${c}" data-seat="${seat}"${al(c)}>${rankLabel(c[1])}</button>`
      : `<button class="rk${c[1] === 'T' ? ' ten' : ''}" disabled${al(c)}>${rankLabel(c[1])}</button>`).join('') : '<span class="void">–</span>';
    return `<div class="r"><span class="s ${isRed(s) ? 'red' : ''} s-${s}">${SYM[s]}</span><span class="rr">${ranks}</span></div>`;
  }).join('')}</div>`;
}
// a hand shown face up on the table: one column of overlapping cards per suit
function colsHTML(cards, legal = [], seat = '', small = false, budget = 0, maxW = 0, order = UI_SUITS) {
  const any = legal.length > 0;
  const n = Math.max(1, ...UI_SUITS.map(s => cards.filter(c => suitOf(c) === s).length));
  const ch = cssPx('--ch', 92);
  // a long suit steps its cards closer together, so the hand leaves room for the trick and keeps the plates on the felt
  // never so close that the ranks are hidden, unless the suit would otherwise run off the felt
  let step = 28;
  if (budget && n > 1) {
    step = Math.max(Math.round(cssPx('--cw', 64) * 0.4), Math.min(28, (budget - ch) / (n - 1)));
    const hard = budget + 140; // the most this hand may take (the trick then shrinks)
    if (ch + (n - 1) * step > hard) step = Math.max(14, (hard - ch) / (n - 1));
  }
  // too wide for its room (a narrow phone): the suits overlap sideways a little, the ranks stay readable
  const cols = UI_SUITS.filter(s => cards.some(c => suitOf(c) === s)).length, cw = cssPx('--cw', 64);
  const gap = maxW && cols > 1 ? Math.min(4, (maxW - cols * cw) / (cols - 1)) : 4;
  const dgap = gap < 4 ? `;--dgap:${Math.round(Math.max(-0.45 * cw, gap))}px` : '';
  // overlapped this much, the next suit covers each card's top-right suit symbol: show it once, under the rank of the suit's last card
  return `<div class="dhand ${small ? 'sm' : ''}${gap < -4 ? ' tight' : ''}" style="--dstep:${Math.round(step)}px${dgap}">${order.map(s => {
    const cs = cards.filter(c => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));
    if (!cs.length) return '';
    return `<div class="dcol">${cs.map(c => {
      const ok = legal.includes(c);
      const cls = (any ? (ok ? 'legal' : 'dim') : '') + (ok && c === selCard ? ' sel' : '') + (ok && isHint(c) ? ' hint' : '');
      return cardHTML(c, cls, ok ? `data-play="${c}" data-seat="${seat}"` : 'tabindex="-1"');
    }).join('')}</div>`;
  }).join('')}</div>`;
}
function playerTurnLabel(t, seat, mine) {
  if (!seat || !mine || t.claim || t.timeUp || controllerOf(t, seat) !== mine) return '';
  if (t.phase === 'auction') return 'Your bid';
  if (t.phase !== 'play') return '';
  const lead = !currentTrick(t.play)?.cards.length;
  if (seat !== mine) return lead ? 'Lead from dummy' : 'Play from dummy';
  return lead ? 'Your lead' : 'Your play';
}
function plateHTML(t, seat) {
  const vul = t.board && isVul(t.vul, seat);
  const turn = turnSeat(t) === seat && !t.claim;
  const mine = mySeat(t), you = mine === seat;
  const yt = turn ? playerTurnLabel(t, seat, mine) : '';
  return `<span class="plate ${vul ? 'vul' : ''} ${turn ? 'turn' : ''} ${yt ? 'act' : ''}"><span class="sl" title="${SEAT_NAME[seat]}${vul ? ', vulnerable' : ''}">${seat}</span><span class="nm">${esc(you ? 'You' : seatLabel(t, seat))}</span>${yt ? `<span class="sr">${yt}</span>` : ''}${awayTag(t, seat)}${typeof Mini !== 'undefined' && Mini.on(t) ? Mini.tag(t, seat) /* feature: minibridge */ : typeof ShowPoints !== 'undefined' ? ShowPoints.tag(t, seat) : '' /* feature: showpoints */}${turn && t.phase !== 'done' && (!t.local || t.boardLimit) ? ` <span class="clk" data-since="${t.lastActAt || serverNow()}"></span>` : ''}</span>`;
}
/* feature: perf */ // the card size (--cw, --ch) is read once per layout: only the two media queries in style.css that set it can change
// it. Their change events come before the next frame's layout, and then redraw the felt and your hand at the new size.
let cssPxC = {};
const cssPx = (name, dflt) => name in cssPxC ? cssPxC[name] : (cssPxC[name] = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || dflt);
for (const q of ['(max-width: 560px)', '(orientation: landscape) and (max-height: 520px)']) window.matchMedia(q).addEventListener('change', () => {
  cssPxC = {};
  fitSz = null; // the trick's CSS card sizes can change even if the center keeps the same dimensions
  if (T && !$('tableView').classList.contains('hidden')) { renderFelt(); renderHand(); }
});
// the felt's inner width, height and side-column width as laid out (estimated before the first layout)
let feltG = null; // feltGeom kept while renderFelt builds the seats (nothing on the page changes meanwhile)
function feltMeasure() {
  const f = $('felt'), cs = getComputedStyle(f);
  const innerW = (f.clientWidth || 800) - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
  const cols = cs.gridTemplateColumns.split(' ').map(parseFloat).filter(x => x > 0);
  const bx = f.querySelector('.bbx'), boxW = bx ? bx.getBoundingClientRect().width : 92;
  // across the top, the room between the board box and the same margin on the right
  return { innerW, h: f.clientHeight || 530, colW: cols.length === 3 ? cols[0] : (innerW - 12) * 1.5 / 4, topW: innerW - 2 * (boxW + 8) };
}
/* feature: perf */ // The felt's size comes from a ResizeObserver (read after the browser's own layout), so drawing the table doesn't
// force a layout. Before its first call (a table just opened) the last size, or a phone-sized guess, is used, and the
// seats are drawn again before the frame is painted if the measured size differs. The felt's height is the same with
// and without the bidding box below it (style.css --feltH), and a size change from any cause calls the observer.
let feltRO = null, feltGUsed = null, feltBx = null;
const sameG = (a, b) => a && b && a.innerW === b.innerW && a.h === b.h && a.colW === b.colW && a.topW === b.topW;
const feltObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
  if (!$('felt').clientWidth) return; // hidden: keep the last size
  feltRO = feltMeasure();
  if (T && feltGUsed && !sameG(feltRO, feltGUsed)) renderFelt();
}) : null;
feltObs?.observe($('felt'));
function feltGeom() {
  if (feltG) return feltG;
  return feltG = feltGUsed = feltObs ? feltRO || { innerW: 346, h: 446, colW: 88.4062, topW: 219.60000610351562 } /* a 390x844 phone */ : feltMeasure();
}
// The extra height a dummy will take over its row of backs, for the backs to keep before the opening lead. A constant
// for the felt's size (nothing is given away about the hand): the median over how often a dummy's longest suit has 4,
// 5, 6 or 7+ cards (35, 44, 17, 4 %), as colsHTML steps such a hand, or as suit rows where seatBlock draws rows (a
// short felt, a narrow side column). Was the room of a 4-card longest suit, across the top only: a 5-6 card suit then
// still moved the side plates 13-23 px, and a dummy at the side moved its own plate ~50 px up.
function dummyRoom(side, g, cwid, room) {
  const ch = cssPx('--ch', 92), min = Math.round(cwid * 0.4), budget = side ? g.h - 216 : g.h - 300;
  const rowsExtra = 4 * 24 + 10 + 2 * cssPx('--bw', 1) - ch - 2; // .rows (4 suit rows, padding, border) over .backs (padding-top 2)
  const extra = L => {
    if (side ? room < 4 * cwid + 12 : ch + (L - 1) * min > budget + 100) return rowsExtra;
    let st = Math.max(min, Math.min(28, (budget - ch) / (L - 1)));
    if (ch + (L - 1) * st > budget + 140) st = Math.max(14, (budget + 140 - ch) / (L - 1));
    return (L - 1) * st;
  };
  const xs = [[4, .35], [5, .44], [6, .17], [7, .04]].map(([L, p]) => [extra(L), p]).sort((a, b) => a[0] - b[0]);
  let c = 0; for (const [x, p] of xs) if ((c += p) >= .5) return Math.max(0, Math.round(x));
  return 0;
}
function seatBlock(t, seat, where, seatParts) {
  const o = occupant(t, seat);
  const mine = mySeat(t);
  const parts = [plateHTML(t, seat)];
  let backs = null;
  const midBoard = !t.local && !mine && (t.phase === 'auction' || t.phase === 'play') && t.kibSee !== false && !(t.left && t.left[me.id]);
  if (!o && midBoard) {
    parts.push(`<div class="sitbtns"><span class="note" style="color:inherit">Sit after this board</span>${isHost(t) ? `<button class="btn small" data-robot="${seat}">Add robot</button>` : ''}</div>`);
  } else if (!o) {
    parts.push(`<div class="sitbtns"><button class="btn small" data-sit="${seat}">Sit here</button>${mine || t.local || isHost(t) ? `<button class="btn small" data-robot="${seat}">Add robot</button>` : ''}</div>`);
  } else if (o.kind === 'robot' && !t.local && !mine && !midBoard) {
    parts.push(`<div class="sitbtns"><button class="btn small" data-sit="${seat}">Take seat</button></div>`);
  }
  // once the board is over the hands go (the hand record has them; the host may move players before the next board)
  if (where !== 'bottom' && t.hands && t.phase !== 'waiting' && t.phase !== 'done') {
    const side = where !== 'top', g = feltGeom(), cwid = cssPx('--cw', 64);
    // room for this hand: its own column at the sides; across the top, the width between the corners
    const room = side ? g.colW : g.topW;
    if (canSee(t, seat) || (typeof Mini !== 'undefined' && Mini.faceUp(t, seat)) || (typeof Learn !== 'undefined' && Learn.showAll(t))) { /* feature: minibridge, learn */
      // a dummy across the top leaves the middle ~200px for the trick; at the sides it sits in the middle row
      const budget = where === 'top' ? g.h - 300 : g.h - 216;
      const cards = currentCards(t, seat), longest = Math.max(0, ...UI_SUITS.map(s => cards.filter(c => suitOf(c) === s).length));
      // a short table (phone held sideways) can't fit a long suit as a column across the top: show suit rows instead
      const tooTall = !side && cssPx('--ch', 92) + (longest - 1) * Math.round(cwid * 0.4) > budget + 100;
      if ((side && room < 4 * cwid + 12) || tooTall) parts.push(rowsHTML(cards, myLegal(t, seat), seat, handSuits(t))); /* feature: suitorder */
      else parts.push(colsHTML(cards, myLegal(t, seat), seat, side, budget, room, handSuits(t))); /* feature: suitorder */
    }
    else {
      const n = currentCards(t, seat).length;
      // overlap the backs more when the hand would not fit its space (narrow felts, phones; down to 1 px a card on a
      // 320 px phone, where 2 px ran 12 px off the table)
      const step = n > 1 ? Math.max(1, Math.min(cwid * 0.28, (room - cwid - 2) / (n - 1))) : 0;
      // the dummy before the opening lead: the backs keep the room the dummy will most likely take (below), so the
      // seats around it move little when it is shown (it grew by ~57 px at the lead and the side hands jumped ~30 px)
      const room4 = t.phase === 'play' && t.contract && seat === partnerOf(t.contract.declarer) ? dummyRoom(side, g, cwid, room) : 0;
      const style = `--bo:${(step - cwid).toFixed(1)}px${step < 2.5 ? ';--bl:0;--bsh:#1c3577' : ''}${room4 ? `;margin-bottom:${room4}px` : ''}`; // the pack's side (style.css .backs)
      if (seatParts) {
        parts.push('<span class="backs" role="img"></span>');
        backs = { count: n, style };
      } else {
        parts.push(`<span class="backs" role="img" aria-label="${n} cards" title="${n} cards" style="${style}">${'<i></i>'.repeat(n)}</span>`);
      }
    }
  }
  const topMax = where === 'top' ? ` style="max-width:${Math.max(160, Math.round(feltGeom().topW))}px"` : ''; // clear of the board box
  seatParts?.push({ parts, backs });
  return `<div class="pos-${where}"><div class="seat"${topMax}>${seatParts ? '' : parts.join('')}</div></div>`;
}
// ACBL Alert Procedure, as the robots' explanations map onto it: natural calls and the common conventions
// (Stayman, Blackwood/RKCB and replies, strong 2C and 2D waiting, takeout/negative/responsive/penalty doubles,
// Michaels, Unusual 2NT, cue bids, control bids) are not alerted; a natural 1NT opening, Jacoby transfers and a
// forcing 1NT response are Announced; artificial calls with unexpected meanings are Alerted. Anything else, such
// as an explanation a human typed in, counts as an Alert.
const ALERT_RE = /^(Texas|Transfer to 3♣|Completes the transfer to clubs|Super-accept|Smolen|Lebensohl|Forced reply to lebensohl|New minor forcing|Fourth suit forcing|Second negative|Jacoby 2NT|Shortness|17\+ points, no shortness|14-16 points, no shortness|Minimum, no shortness|Good 6\+ card suit: sets trumps|Splinter|Support (double|redouble)|Jordan 2NT|Maximum with an ace or king|Minimum, or a maximum without a feature|Solid suit \(AKQ\)|Lead-directing|Stayman: 4 cards in an unbid major|To play, (no|with a)|No .* stopper either|Asks for the Michaels bidder|Cue bid: game values, asks for a major)/;
const ANNOUNCE = [[/^15-17 points, balanced/, '15 to 17'], [/^Transfer: 5\+/, 'Transfer'], [/^Forcing one round: 6-12 points/, 'Forcing']];
function alertKind(a, auction, i) {
  if (!a) return null;
  for (const [re, say] of ANNOUNCE) if (re.test(a)) {
    if (say === '15 to 17' && auction.slice(0, i).some(x => bidValue(x.call) >= 0)) return null; // only the opening 1NT is announced
    return { kind: 'announce', say };
  }
  if (ALERT_RE.test(a)) return { kind: 'alert' };
  return isRobotText(a) ? null : { kind: 'alert' };
}
function isRobotText(a) { return /^(Penalty|Takeout|Responsive double|Reopening double|Two lowest|Quantitative|Redouble|Strong and artificial|20-21|22-24|25-27|Limit raise|Two over one|Invites game|Jump shift|Reverse|4 spades|4 hearts|Minimum, no fit|Maximum, no fit|Stayman: asks|Shows 4|No 4-card major|Completes the transfer|Game forcing|Invitational|To play|Positive|Waiting|Support, |Feature ask|Preemptive|Forcing one round|Natural|Balancing|Michaels|15-18 points|Weak jump overcall|Converts the double|Cue bid|Constructive|Strong hand, takeout|Defends their|Wants to defend|[0-9] (or [0-9] )?key cards|[0-9] key cards|[0-9], [0-9] or [0-9] key cards|Roman Key Card|Asks for the .* queen|Has the|No .* queen|Grand slam try|Control bid|3-card .* support|5 .* and 4 of the other major|Negative double|Unusual 2NT|Weak two|Maximum|Minimum|Lead-directing)/.test(a); }
// Keep the explanation tied to its call while the reader moves through the auction.
let explainTimer = null, explanation = null;
const explanationAnchor = (anchor, r = anchor.getBoundingClientRect()) => ({
  anchor, top: r.top + window.scrollY, left: r.left + window.scrollX,
});
function nestedScrollMovedAnchor(e, position) {
  if (!(e.target instanceof Element) || !e.target.contains(position.anchor)) return false;
  const now = explanationAnchor(position.anchor);
  return now.top !== position.top || now.left !== position.left;
}
function dismissExplainOnPointer(e) {
  if (explanation && !explanation.anchor.contains(e.target)) hideExplain();
}
function dismissExplainOnScroll(e) {
  // Document scrolling moves the absolutely positioned bubble with its anchor. Nested scrolling does not.
  // A focus change may have scrolled the auction before the bubble opened, with its event still queued.
  if (explanation && nestedScrollMovedAnchor(e, explanation)) hideExplain();
}
function placeExplanation(r, d, gap) {
  const w = d.offsetWidth, x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const height = d.offsetHeight, maxTop = window.innerHeight - height - 8;
  const preferred = r.bottom + gap <= maxTop || r.top < window.innerHeight - r.bottom ? r.bottom + gap : r.top - height - gap;
  const y = Math.max(8, Math.min(preferred, maxTop));
  d.style.left = x + window.scrollX + 'px'; d.style.top = y + window.scrollY + 'px';
}
function showExplain(el, text) {
  hideExplain();
  hideBidTooltip();
  const r = el.getBoundingClientRect(), d = document.createElement('div');
  explanation = explanationAnchor(el, r);
  d.className = 'explain'; d.id = 'explainPop'; d.setAttribute('role', 'status'); d.innerHTML = redSym(esc(text));
  document.body.appendChild(d);
  placeExplanation(r, d, 6);
  explainTimer = setTimeout(hideExplain, 6000);
  document.addEventListener('pointerdown', dismissExplainOnPointer, true);
  window.addEventListener('scroll', dismissExplainOnScroll, { capture: true, passive: true });
  return d;
}
function toggleExplain(el, text) {
  if (explanation?.anchor === el && $('explainPop')) hideExplain();
  else showExplain(el, text);
}
function hideExplain() {
  if (!explanation) return;
  clearTimeout(explainTimer);
  explanation = null;
  document.removeEventListener('pointerdown', dismissExplainOnPointer, true);
  window.removeEventListener('scroll', dismissExplainOnScroll, true);
  $('explainPop')?.remove();
}

// A visible preview for mouse and keyboard. The candidate's description or the posted call's
// label already contains the same words for screen readers, so the bubble adds no second announcement.
let bidTooltip = null;
const bidTooltipTarget = node => node?.closest?.('[data-bid-preview], .agrid [data-alert]');
function hideBidTooltip() {
  if (!bidTooltip) return false;
  bidTooltip.bubble.remove();
  bidTooltip = null;
  window.removeEventListener('scroll', scrollBidTooltip, true);
  return true;
}
function scrollBidTooltip(e) {
  if (bidTooltip && nestedScrollMovedAnchor(e, bidTooltip)) hideBidTooltip();
}
function showBidTooltip(anchor, keyboard) {
  if (!anchor || explanation) return;
  if (bidTooltip?.anchor === anchor) {
    if (keyboard) bidTooltip.keyboard = true;
    return;
  }
  hideBidTooltip();
  const r = anchor.getBoundingClientRect(), bubble = document.createElement('div');
  bubble.className = 'explain bid-tooltip';
  bubble.id = 'bidTooltip';
  bubble.setAttribute('aria-hidden', 'true');
  bubble.innerHTML = redSym(esc(anchor.dataset.bidPreview || anchor.dataset.alert));
  document.body.appendChild(bubble);
  placeExplanation(r, bubble, 0);
  bidTooltip = { ...explanationAnchor(anchor, r), bubble, keyboard };
  window.addEventListener('scroll', scrollBidTooltip, { capture: true, passive: true });
}
document.addEventListener('pointerover', e => {
  if (e.pointerType === 'mouse') showBidTooltip(bidTooltipTarget(e.target), false);
});
document.addEventListener('pointerout', e => {
  if (!bidTooltip || bidTooltip.keyboard || e.pointerType !== 'mouse') return;
  const { anchor, bubble } = bidTooltip;
  if ((anchor.contains(e.target) || bubble.contains(e.target)) &&
      !anchor.contains(e.relatedTarget) && !bubble.contains(e.relatedTarget)) hideBidTooltip();
});
document.addEventListener('pointerdown', hideBidTooltip, true);
document.addEventListener('focusin', e => {
  const anchor = bidTooltipTarget(e.target);
  if (anchor?.matches(':focus-visible')) showBidTooltip(anchor, true);
});
document.addEventListener('focusout', e => {
  if (bidTooltip?.keyboard && bidTooltip.anchor === e.target) hideBidTooltip();
});
// What every call means by the robots' system (bidding.js), worked out once per auction and vulnerability:
// render runs about once a card, so the explanations are cached by the calls made so far.
const callDescCache = new Map();
function callDescriptions(auction, vul) {
  const key = (vul || '') + '|' + auction.map(a => a.by + a.call).join(' ');
  let r = callDescCache.get(key);
  if (r) return r;
  r = auction.map(() => ({ text: null, alert: null }));
  try {
    // Only system readings belong in the cache. Display call-specific alerts on their original calls.
    const calls = auction.map(({ by, call }) => ({ by, call }));
    const metas = auctionMetas(calls, vul);
    r = calls.map((a, i) => ({ text: describeCall(calls, i, vul, metas), alert: (metas[i] && metas[i].alert) || null }));
  } catch (e) { /* no explanations rather than no auction */ }
  if (callDescCache.size > 40) callDescCache.delete(callDescCache.keys().next().value);
  callDescCache.set(key, r);
  return r;
}
const auctionRobot = (t, seat) => t.seats?.[seat]?.kind === 'robot' || !!t.subs?.[seat];
const builtInRobotPartner = (t, seat) => auctionRobot(t, partnerOf(seat)) &&
  !(typeof BenBridge !== 'undefined' && BenBridge.active(t));

// Use the same visibility and alert rules for the grid and live announcements.
function auctionCallPresentation(t, auction, i, viewer, d) {
  const a = auction[i], live = auction === t.auction;
  const bySystem = !live || (a.robot ?? auctionRobot(t, a.by));
  const ownReading = !bySystem && !a.ben && viewer && a.by === viewer && d.text && builtInRobotPartner(t, viewer);
  if (ownReading) return { text: d.text, badge: null };
  if (a.ben) return { text: a.explain || a.alert, badge: alertKind(a.alert, auction, i) };
  if (a.alert && (!bySystem || a.robot === false)) {
    const visible = !live || !viewer || partnerOf(a.by) !== viewer;
    return visible ? { text: a.alert, badge: { kind: 'alert' } } : { text: null, badge: null };
  }
  if (!bySystem) return { text: null, badge: null };
  if (a.alert && !d.text?.startsWith(a.alert)) return { text: a.alert, badge: alertKind(a.alert, auction, i) };
  return { text: d.text || a.alert, badge: alertKind(a.alert || d.alert, auction, i) };
}
function spokenAuctionCall(t, auction, i, viewer, description) {
  const a = auction[i], speaker = a.by === viewer ? 'You' : SEAT_NAME[a.by];
  const { badge } = auctionCallPresentation(t, auction, i, viewer, description);
  const annotation = badge?.kind === 'announce' ? ` Announced ${badge.say}.` : badge ? ' Alert.' : '';
  return `${speaker}: ${callWords(a.call)}.${annotation}`;
}

function auctionGridHTML(t, auction = t.auction, dealer = t.dealer, vul = t.vul, viewer = mySeat(t)) {
  const order = ['W', 'N', 'E', 'S'];
  const cells = order.map(s => `<div class="h ${isVul(vul, s) ? 'vul' : ''}" title="${SEAT_NAME[s]}${isVul(vul, s) ? ', vulnerable' : ''}">${s}</div>`);
  const off = order.indexOf(dealer);
  for (let i = 0; i < off; i++) cells.push('<div></div>');
  const descs = callDescriptions(auction, vul);
  auction.forEach((a, i) => {
    const { text, badge: ak } = auctionCallPresentation(t, auction, i, viewer, descs[i] || {});
    const isBid = bidValue(a.call) >= 0;
    const red = isBid && isRed(a.call[1]);
    const expl = !text ? '' : ak && ak.kind === 'announce' ? `Announced: "${ak.say}". ${text}` : ak ? `Alert: ${text}` : text;
    const kind = a.call === 'X' ? 'cx' : a.call === 'XX' ? 'cxx' : a.call === 'P' ? 'cp' : 'bid';
    // the level is always black; only the suit symbol takes its suit's colour
    const txt = isBid ? `${a.call[0]}<span class="sy ${a.call[1] !== 'N' ? (red ? 'red' : 'blk') + ' s-' + a.call[1] : ''}">${SYM[a.call[1]]}</span>` : callText(a.call);
    const cls = !text ? '' : ak && ak.kind === 'alert' ? 'alert' : 'expl';
    cells.push(`<div class="c ${kind} ${cls}" ${text ? `role="button" tabindex="0" aria-label="${esc(callLabel(a.call) + ', ' + SEAT_NAME[a.by] + '. ' + expl)}" data-alert="${esc(expl)}" data-ai="${i}"` : `role="img" aria-label="${callLabel(a.call)}, ${SEAT_NAME[a.by]}"`}>${txt}</div>`);
  });
  if (t.phase === 'auction' && auction === t.auction) cells.push('<div class="c">?</div>');
  return `<div class="agrid">${cells.join('')}</div>`;
}
// Red suit symbols in red wherever they appear as text (contracts, chat, results). Only text between tags is
// touched, never attributes; the s-H / s-D classes keep the four-colour deck option working.
const redSym = html => html.replace(/(^|>)([^<]+)/g, (m, a, b) => a + b.replace(/[♥♦]/g, x => `<span class="rs s-${x === '♥' ? 'H' : 'D'}">${x}</span>`));
// A contract as text: the suit in its colour, and a doubled or redoubled contract's X / XX set apart in the
// auction box's colours (X red, XX blue), so "3NTX" reads as 3NT doubled. short: "3NTX E" for tables.
const contractWords = c => c ? `${callWords(c.level + c.strain)}${c.doubled === 2 ? ' redoubled' : c.doubled ? ' doubled' : ''} by ${SEAT_NAME[c.declarer]}` : 'Passed out'; // for screen readers
const dblHTML = d => d ? `<span class="xd${d === 2 ? ' xx' : ''}" title="${d === 2 ? 'Redoubled' : 'Doubled'}">${d === 2 ? 'XX' : 'X'}</span>` : '';
const contractHTML = (c, short) => !c ? (short ? 'Pass' : 'Passed out')
  : `<span class="ct">${c.level}${c.strain === 'N' ? 'NT' : `<span class="${isRed(c.strain) ? 'rs ' : ''}s-${c.strain}">${SYM[c.strain]}</span>`}${dblHTML(c.doubled)}</span>${short ? '&nbsp;' + c.declarer : ' by ' + SEAT_NAME[c.declarer]}`; // short: "3NT E" never splits
// Board indicator: one edge per seat as seen at this table (red = that side vulnerable), D on the dealer's edge, board number inside.
function boardBoxHTML(t, o) {
  const edge = { [o.top]: 'top', [o.right]: 'right', [o.bottom]: 'bottom', [o.left]: 'left' };
  const cols = SEATS.map(s => `--${edge[s]}:${isVul(t.vul, s) ? '#c0281c' : '#f4f4f4'}`).join(';');
  const dPos = edge[t.dealer];
  return `<div class="bbx" style="${cols}" role="img" aria-label="Board ${t.board}, dealer ${SEAT_NAME[t.dealer]}, ${vulText(t.vul)}"><span class="dl ${dPos} ${isVul(t.vul, t.dealer) ? 'onred' : ''}">D</span><b>${t.board}</b></div>`;
}
// Trick count: a standing card for our side's tricks, a lying card for theirs, and the contract.
function trickBoxHTML(t) {
  const c = t.contract; if (!c || t.phase === 'auction') return '';
  const side = mySeat(t) || c.declarer;
  const done = completedTricks(t.play);
  let ours = done.filter(tr => sameSide(trickWinner(tr, c.strain), side)).length, theirs = done.length - ours;
  const last = t.phase === 'done' && t.history[t.history.length - 1];
  if (last && last.contract && last.declTricks != null && ours + theirs !== 13) { // claim or concession: only the totals are known
    ours = sameSide(side, c.declarer) ? last.declTricks : 13 - last.declTricks; theirs = 13 - ours;
  }
  return `<div class="tbx" role="img" aria-label="${contractWords(c)}. Tricks: ${mySeat(t) ? 'your side' : 'declarer\'s side'} ${ours}, opponents ${theirs}"><div class="us" title="${mySeat(t) ? 'Your side' : 'Declarer\'s side'}">${ours}</div><div class="them" title="Opponents">${theirs}</div></div>`;
}
function vulText(v) { return v === 'None' ? 'Nobody vulnerable' : v === 'Both' ? 'Both vulnerable' : v === 'NS' ? 'N-S vulnerable' : 'E-W vulnerable'; }

let agridEl = null;
const agridObs = typeof ResizeObserver === 'function' ? new ResizeObserver(es => { for (const e of es) { const g = e.target; agridObs.unobserve(g); if (g === agridEl && g.isConnected) g.scrollTop = g.scrollHeight; } }) : null;
function renderFelt() {
  const t = T, o = orient(t), mine = mySeat(t);
  const parts = [], seatParts = t.phase === 'play' && !t.masked ? [] : null; feltG = null;
  if (t.board) parts.push(`<div class="corner tl">${boardBoxHTML(t, o)}${t.match ? `<div class="room">${t.match.room}</div>` : ''}${t.timeUp && t.phase !== 'done' ? '<br><span class="bclk over">Time\'s up: robots are finishing</span>' : t.phase !== 'done' && t.boardStart && t.boardLimit ? `<br><span class="bclk" data-start="${t.boardStart}" data-limit="${t.boardLimit || 0}"></span>` : ''}</div>`);
  try {
    parts.push(seatBlock(t, o.top, 'top', seatParts), seatBlock(t, o.left, 'left', seatParts),
      seatBlock(t, o.right, 'right', seatParts), seatBlock(t, o.bottom, 'bottom', seatParts));
  } finally { feltG = null; }

  let center = '', bn = '';
  if (t.phase === 'waiting') {
    const open = SEATS.filter(s => !t.seats[s]).map(s => SEAT_NAME[s]);
    center = `<div class="waitmsg">${mine ? 'Waiting for ' + open.join(', ') + '.<br><span class="note" style="color:inherit;opacity:.8">Invite friends with code ' + t.id + ' or this page\'s link, or add robots.</span>' : 'Choose a seat to play, or watch from here.'}</div>`;
  } else if (t.masked) { // team-match onlooker: the board is hidden until both rooms have played it
    center = `<div class="waitmsg">${t.phase === 'done' ? 'Waiting for the other room to finish this board.' : 'A board is in progress.'}<br><span class="note" style="color:inherit;opacity:.85">In a team match, onlookers see each board once both rooms have played it.</span></div>`;
  } else if (t.phase === 'auction') {
    center = auctionGridHTML(t);
  } else if (t.phase === 'mini' && typeof Mini !== 'undefined') { /* feature: minibridge */
    center = Mini.centerHTML(t);
  } else if (t.phase === 'play' || t.phase === 'done') {
    const tricks = t.play.tricks;
    const tr = tricks[tricks.length - 1];
    const full = tr && tr.cards.length === 4;
    const win = full ? trickWinner(tr, t.contract.strain) : null;
    // a finished trick stays up for a moment (tap to clear it sooner), then the table clears for the next lead
    let cleared = false;
    if (full && t.phase === 'play') {
      const key = t.id + ':' + t.board + ':' + tricks.length + ':' + tr.cards.map(pc => pc.card).join('');
      if (trickHold.key !== key) { trickHold.key = key; trickHold.until = Date.now() + trickHoldMs(); clearTimeout(trickHold.timer); trickHold.timer = setTimeout(() => { if (T) renderFelt(); }, trickHoldMs() + 20); }
      cleared = Date.now() >= trickHold.until;
    }
    if (tr && !cleared && t.phase !== 'done') { // once the board is over the result panel takes the middle (the play is in the hand record)
      center = `<div class="trick ${full && t.phase === 'play' ? 'full' : ''}" ${full && t.phase === 'play' ? 'data-cleartrick="1" title="Tap to clear"' : ''}>${tr.cards.map(pc => {
        const pos = Object.keys(o).find(k => o[k] === pc.seat);
        return `<div class="tslot ${pos}">${cardHTML(pc.card, pc.seat === win ? 'win' : '', 'tabindex="-1"')}</div>`;
      }).join('')}${!full && typeof ClaimRest !== 'undefined' ? ClaimRest.midHTML(t, Object.keys(o).find(k => o[k] === turnSeat(t))) : '' /* feature: claimrest */}</div>`;
    } else if (t.phase === 'play') {
      if (!tricks.some(x => x.cards.length)) {
        const ld = nextSeat(t.contract.declarer);
        center = `<div class="announce"><div class="note">The contract is</div><div class="ac">${contractHTML(t.contract)}</div><div>${ld === mine ? '<b>You</b> lead' : SEAT_NAME[ld] + ' leads'}</div></div>`;
      } else center = `<div class="waitmsg">${SEAT_NAME[win || nextSeat(t.contract.declarer)]} to lead${typeof ClaimRest !== 'undefined' ? ClaimRest.html(t) : '' /* feature: claimrest */}</div>`;
    }
    if (typeof ClaimRest !== 'undefined' && center.includes('data-claimrest')) ClaimRest.announce(t); /* feature: claimrest */
    const ts = turnSeat(t);
    if (t.phase === 'play' && !t.claim && ts && !occupant(t, controllerOf(t, ts))) bn += pausedBanner(controllerOf(t, ts));
    if (t.claim) bn += claimBanner(t);
    bn += awayBanner(t) + undoBanner(t);
    if (t.phase === 'done' && !drawerMode.matches) bn += resultBanner(t);
  }
  if (t.phase === 'auction') {
    const ts = turnSeat(t);
    if (t.masked) { /* nothing to show */ }
    else if (!occupant(t, ts)) bn += pausedBanner(ts);
    else bn += awayBanner(t);
    bn += undoBanner(t);
  }
  const lastOK = t.phase === 'play' && completedTricks(t.play).length > 0;
  const middle = center + (bn ? `<div class="bwrap ${t.phase === 'done' ? 'done' : ''}">${bn}</div>` : '');
  const felt = $('felt');
  if (seatParts) {
    // Keep the observed center in place as cards change so trick sizing only measures when needed.
    parts.push('<div class="pos-center"></div>');
    patchHTML(felt, parts);
    // Updating the plate should not rebuild the cards below it.
    const firstSeat = t.board ? 1 : 0;
    seatParts.forEach(({ parts, backs }, i) => {
      const seat = felt.children[firstSeat + i].firstElementChild;
      patchHTML(seat, parts);
      if (backs) patchBacks(seat.lastElementChild, backs);
    });
    const pc = felt.lastElementChild;
    if (lastOK && !pc.hasAttribute('data-lasttrick')) {
      pc.dataset.lasttrick = '1';
      pc.title = 'Tap to see the last trick';
    } else if (!lastOK && pc.hasAttribute('data-lasttrick')) {
      pc.removeAttribute('data-lasttrick');
      pc.removeAttribute('title');
    }
    setHTML(pc, middle);
  } else {
    parts.push(`<div class="pos-center" ${lastOK ? 'data-lasttrick="1" title="Tap to see the last trick"' : ''}>${middle}</div>`);
    patchHTML(felt, parts);
  }
  /* feature: perf */ // the board box's width counts in the felt's geometry: a new box (the first deal at a table shown empty) is
  // measured by the observer's first call on it, before the frame is painted, and the seats are redrawn if that changes it
  const bx = feltObs && $('felt').querySelector('.bbx');
  if (bx && bx !== feltBx) { if (feltBx) feltObs.unobserve(feltBx); feltBx = bx; feltObs.observe(bx); }
  renderPlayInfo(t, t.phase === 'done' && drawerMode.matches && !t.masked && t.history.length ? `<div class="bwrap done">${resultBanner(t)}</div>` : '');
  fitTrick();
  const g = felt.querySelector('.agrid');
  // Scroll to new calls after layout. Leave the reader's scroll position alone on unrelated redraws.
  if (g !== agridEl) {
    if (agridEl && agridObs) agridObs.unobserve(agridEl);
    agridEl = g;
    if (g && agridObs) agridObs.observe(g);
    else if (g) g.scrollTop = g.scrollHeight;
  }
  if (typeof Learn !== 'undefined') Learn.decorate(); /* feature: learn */
}
// Card backs are interchangeable. When one is played, keep the rest of the stack in place.
function patchBacks(el, { count, style }) {
  const old = el.childElementCount;
  if (old !== count || !el.hasAttribute('title')) {
    const label = `${count} cards`;
    el.setAttribute('aria-label', label);
    el.title = label;
    for (let i = count; i < old; i++) el.lastElementChild.remove();
    if (count > old) el.insertAdjacentHTML('beforeend', '<i></i>'.repeat(count - old));
  }
  if (el.getAttribute('style') !== style) el.setAttribute('style', style);
}
/* feature: perf */ // Redraw only the parts (one element each) whose HTML changed since the last time: a card played usually
// changes the trick and a seat or two, so the rest of the table isn't rebuilt and laid out again.
function patchHTML(el, parts) {
  const kids = el._kids, prev = el._parts;
  let ok = kids && prev && kids.length === parts.length && el.children.length === parts.length && el.childNodes.length === parts.length && kids.every((k, i) => el.children[i] === k);
  if (ok) for (let i = 0; i < parts.length && ok; i++) {
    if (parts[i] === prev[i]) continue;
    const tp = document.createElement('template'); tp.innerHTML = parts[i];
    if (tp.content.childNodes.length === 1 && tp.content.firstChild.nodeType === 1) {
      const next = tp.content.firstChild;
      kids[i].replaceWith(next); kids[i] = next;
    } else ok = false;
  }
  if (ok) { el._parts = parts; return; }
  el.innerHTML = parts.join('');
  el._kids = [...el.children]; el._parts = el._kids.length === parts.length ? parts : null;
}
// Shrink the trick's cards when the middle of the table is too small for them, so they never cover the hands or plates.
/* feature: perf */ // The middle's size and the trick's card size come from a ResizeObserver (read after the browser's own layout), so
// drawing a card doesn't force a layout here; a new middle is measured the same way before the frame is painted, and the
// cards are refitted then if its size differs from the one used.
let fitSz = null, fitPc = null;
const fitObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
  if (!fitPc || !fitPc.isConnected) return;
  const tr = fitPc.querySelector(':scope > .trick');
  fitSz = { w: fitPc.clientWidth, h: fitPc.clientHeight, tw: 0, th: 0, tg: 0 };
  if (tr) { const cs = getComputedStyle(tr), v = n => parseFloat(cs.getPropertyValue(n)) || 0; fitSz.tw = v('--tw'); fitSz.th = v('--th'); fitSz.tg = v('--tg'); fitSz.ok = true; }
  if (tr) fitTrickTo(tr, fitSz);
}) : null;
function fitTrickTo(tr, z) {
  if (!z.w || !z.tw || !z.th) return;
  const k = Math.max(0.5, Math.min(1, (z.w - 2) / (2 * (z.tw + z.tg)), (z.h - 2) / (2 * z.th + 8))).toFixed(3);
  if (tr.style.getPropertyValue('--tk') !== k) tr.style.setProperty('--tk', k);
}
function fitTrick() {
  const tr = $('felt').querySelector('.trick'), pc = tr && tr.parentElement;
  if (!tr) return;
  if (fitObs) { // feature: perf: not measured yet (the session's first trick): the observer's first call fits it before the frame is painted
    if (pc !== fitPc || !(fitSz && fitSz.ok)) { if (fitPc) fitObs.unobserve(fitPc); fitPc = pc; fitObs.observe(pc); }
    if (fitSz && fitSz.ok) fitTrickTo(tr, fitSz);
    return;
  }
  if (!pc.clientWidth) return;
  const cs = getComputedStyle(tr), v = n => parseFloat(cs.getPropertyValue(n)) || 0;
  fitTrickTo(tr, { w: pc.clientWidth, h: pc.clientHeight, tw: v('--tw'), th: v('--th'), tg: v('--tg') });
}
const TRICK_HOLD_MS = 1700; // a finished trick stays up this long (owner asked for +0.5 s, 2026-11-19)
const speedMult = () => ({ slow: 1.6, normal: 1, fast: 0.45 })[Prefs.speed] || 1;
// practice while you are dummy: nothing to decide until the next board, so the robots play faster
const dummyIdle = t => !!(t && t.local && t.phase === 'play' && t.contract && mySeat(t) === partnerOf(t.contract.declarer));
const trickHoldMs = () => T && T.local ? Math.round(TRICK_HOLD_MS * speedMult() * (dummyIdle(T) ? 0.6 : 1)) : TRICK_HOLD_MS;
const trickHold = { key: null, until: 0, timer: null };
const nPlayed = t => t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0); // cards played so far
const pausedBanner = seat => `<div class="banner"><h2>Game paused</h2>${SEAT_NAME[seat]} is empty. Sit there or add a robot.</div>`;
function claimBanner(t) {
  const c = t.claim, mine = mySeat(t);
  const left = 13 - completedTricks(t.play).length;
  const btns = mine && c.need.includes(mine) && !c.acc[mine] ? `<div class="row"><button class="btn primary" data-claim="yes">Accept</button><button class="btn" data-claim="no">Reject</button></div>`
    : mine === c.by ? `<div class="row"><button class="btn" data-claim="cancel">Withdraw claim</button></div>` : '<p class="note">Waiting for the opponents to respond.</p>';
  return `<div class="banner"><h2>${SEAT_NAME[c.by]} claims</h2><div class="big">${c.tricks} of ${left}</div><p class="note">The claimer's cards are shown to the opponents.</p>${btns}</div>`;
}
function resultBanner(t) {
  const h = t.history[t.history.length - 1];
  if (!h) return '';
  const mine = mySeat(t);
  const sideScore = !mine ? h.scoreNS : (sideOf(mine) === 'NS' ? h.scoreNS : -h.scoreNS);
  const label = mine ? 'Your side' : 'N-S';
  const i = t.history.length - 1, next = mine || t.local || isHost(t);
  // online: a board can't start with an empty seat, so offer a robot for it instead of Next
  const empty = t.local ? [] : SEATS.filter(s => !t.seats[s]);
  const seatsBtn = movesOK(t) ? '<button class="btn small" data-seats="1" title="Move players before the next board">Seats</button>' : '';
  let go = !next ? '' : empty.length /* feature: daily: let */ ? `<p class="note" style="margin:4px 0 0">${empty.map(s => SEAT_NAME[s]).join(' and ')} ${empty.length > 1 ? 'are' : 'is'} empty.</p><div class="row">${empty.map(s => `<button class="btn primary" data-robot="${s}">${empty.length > 1 ? 'Robot ' + s : 'Add robot'}</button>`).join('')}${seatsBtn}</div>`
    : `<div class="row"><button class="btn primary" data-next="1" title="Deal the next board (N)" aria-keyshortcuts="N">Next board</button>${seatsBtn}</div>`;
  if (t.daily) go = Daily.resultButtons(t, go); /* feature: daily */
  if (t.whatIf && typeof PlayFrom !== 'undefined') go = PlayFrom.resultButtons(t, go); /* feature: playfrom */
  if (typeof Match8 !== 'undefined') go = Match8.resultButtons(t, go); /* feature: match8 */
  if (typeof Chal !== 'undefined') go = Chal.resultButtons(t, go); /* feature: challenge */
  // one compact panel: contract and result, tricks and score, then the buttons (it must fit the middle of a phone's table)
  return `<div class="banner result"><h2>${h.contract ? `${contractHTML(h.contract)} <span class="res">${resultText(h.contract, h.declTricks)}</span>` : 'Passed out'}</h2>
    <div>${h.contract ? `${h.declTricks} trick${h.declTricks === 1 ? '' : 's'} for declarer<br><span class="ddres" data-ddres="1" title="Tricks for declarer with perfect play by everyone">${ddResText(h)}</span>` : ''}${label} <b class="sc">${sgn(sideScore)}</b>${h.vs ? `<br><span class="note">${vsText(h)}</span>` : ''}${robotsLine(t, h, mine)}</div>
    ${go}
    <div class="row sub"><button class="btn small" data-record="${i}">Hand record</button>${h.tricks && h.tricks.length ? `<button class="btn small" data-review="${i}" aria-label="Review the play">Review</button>` : ''}${againOK(t, h) ? `<button class="btn small" data-again="${h.board}" title="Play this deal again (A)" aria-keyshortcuts="A">Play again</button>` : ''}</div>${phoneInfo.matches && !(typeof drawerMode !== 'undefined' && drawerMode.matches) ? '' : dealPickFor(t) /* feature: dealpick: on a phone held upright it sits under your hand (renderPlayInfo), where there is room */}</div>`;
}
// feature: resultplus: the result panel's at-a-glance extras. ddResText: declarer's double-dummy tricks in the contract
// played, "Double dummy: 9" (a line of its own; empty, it takes no room), once the board's analysis has that cell (js/analysis.js redrawDD fills it in later).
function ddResText(h) {
  const en = h.contract && typeof ddEntry === 'function' ? ddEntry(h.hands) : null, v = en && en.table[h.contract.declarer][h.contract.strain];
  return Number.isInteger(v) ? `Double dummy: ${v}` : '';
}
// practice: the robot table's score on the same deal from your side and the swing (Match8 says its own swing; MiniBridge's
// comparison is the best double-dummy choice, filled in later, and its Results tab says so)
function robotsLine(t, h, mine) {
  const o = h.other;
  if (!t.local || !o || h.mini || t.whatIf || t.daily || t.challenge || (typeof Match8 !== 'undefined' && Match8.on(t))) return '';
  const flip = mine && sideOf(mine) === 'EW' ? -1 : 1, im = flip * toImps(h.scoreNS - o.scoreNS);
  return `<br><span class="note">Robots ${sgn(flip * o.scoreNS)}: ${im ? `${sgn(im)} IMP${Math.abs(im) === 1 ? '' : 's'}` : 'no swing'}</span>`;
}
// Play again (the hand record's "Play this deal again", one tap from the panel): practice boards only, not daily deals,
// challenges, an 8-board match, a what-if table or a rubber / Chicago (there the deal played again counted in the rubber,
// with the rubber's next dealer and vulnerability)
// feature: dealpick: the "Next deal" list (js/deals.js) after a practice board (in a rubber too, where Play again is not offered; not MiniBridge)
const dealPickFor = t => { const h = t.phase === 'done' && t.history[t.history.length - 1]; return h && practiceDone(t, h) && !h.mini && typeof dealPickHTML === 'function' ? dealPickHTML() : ''; };
const practiceDone = (t, h) => !!(t.local && t.phase === 'done' && h.board === t.board && !t.daily && !t.challenge && !t.match && !t.whatIf && !(typeof Match8 !== 'undefined' && Match8.on(t)));
const againOK = (t, h) => practiceDone(t, h) && !t.rubber;
function playAgain(board) {
  if (!T || !againOK(T, T.history[T.history.length - 1] || {})) return;
  act(s => A.next(s, s.history.find(x => x.board === board)));
}
// a deal played again: N-S here against N-S on the board it repeats
const vsText = h => `Board ${h.vs.board} again: ${h.vs.imps ? `N-S ${sgn(h.vs.imps)} IMP${Math.abs(h.vs.imps) === 1 ? '' : 's'}` : 'no swing'}`;
// the host can move players between boards (not in a team match, where the rooms' seats make the teams)
const movesOK = t => !t.local && !t.match && isHost(t) && (t.phase === 'done' || t.phase === 'waiting');
// Phones: the contract and the trick count sit under your hand (the sidebar is out of sight there); a phone held
// sideways also shows the end-of-board panel there, in the room the bidding box leaves, rather than over the table.
const phoneInfo = window.matchMedia('(max-width: 560px), (orientation: landscape) and (max-height: 520px)');
// feature: tneed: during the play, how many more tricks your side needs to make the contract (declaring) or to beat it
// (defending); a watcher sees declarer's count. Once the trick count settles it, "Made" or "Defeated".
function needText(t) {
  const c = t.contract; if (!c || t.phase !== 'play' || !t.play) return null;
  const me = mySeat(t), side = me || c.declarer, decl = sameSide(side, c.declarer), done = completedTricks(t.play);
  const ours = done.filter(tr => sameSide(trickWinner(tr, c.strain), side)).length, theirs = done.length - ours;
  const target = decl ? c.level + 6 : 8 - c.level, n = target - ours, tr = n === 1 ? 'trick' : 'tricks';
  const made = { short: 'Made', long: 'The contract has made.' }, down = { short: 'Defeated', long: 'The contract is defeated.' };
  if (n <= 0) return { k: 'good', ...(decl ? made : down) }; // your side reached its target
  if (theirs > 13 - target) return { k: 'bad', ...(decl ? down : made) }; // the other side reached theirs
  return { k: 'need', short: `${!me ? 'Declarer needs' : 'Need'} ${n} more`, long: !me ? `Declarer needs ${n} more ${tr} to make the contract.` : decl ? `Your side needs ${n} more ${tr} to make the contract.` : `Your side needs ${n} more ${tr} to beat the contract.` };
}
const needHTML = t => { const r = needText(t); return r ? `<p class="tneed ${r.k}" title="${r.long}"><span aria-hidden="true">${r.short}</span><span class="sr">${r.long}</span></p>` : ''; };
const pinfoHTML = t => t.contract && t.phase !== 'auction' ? `<div class="pinfo"><p class="pc">${contractHTML(t.contract)}</p>${trickBoxHTML(t)}${needHTML(t)}</div>` : '';
function renderPlayInfo(t, banner) { setHTML($('playInfo'), !phoneInfo.matches || t.masked ? '' : banner || pinfoHTML(t) + (typeof Match8 !== 'undefined' ? Match8.infoHTML(t) : '') /* feature: match8 */ + dealPickFor(t) /* feature: dealpick */); }
/* feature: perf */ // your hand's width from a ResizeObserver (read after the browser's own layout); if it changes, the hand is
// drawn again before the frame is painted
let handW = null, handWUsed = null;
if (typeof ResizeObserver === 'function') new ResizeObserver(() => { handW = $('myHand').clientWidth; if (T && handW !== handWUsed) renderHand(); }).observe($('myHand'));
function renderHand() {
  const t = T, el = $('myHand'), mine = mySeat(t);
  const seat = mine || orient(t).bottom; // spectators see the bottom seat here when allowed
  if (!t.hands || t.phase === 'waiting' || t.phase === 'done' || (!mine && !canSee(t, seat))) { el.innerHTML = ''; return; }
  const cards = sortForHand(currentCards(t, seat)); /* feature: suitorder */
  const legal = mine ? myLegal(t, mine) : [];
  const myTurn = legal.length > 0;
  const w = (handW !== null ? handW : el.clientWidth) || 360; handWUsed = handW !== null ? handW : el.clientWidth; /* feature: perf: no forced layout */
  const cw = cssPx('--cw', 64); /* feature: perf */
  const step = cards.length > 1 ? Math.min(cw * 0.5, (w - cw - 4) / (cards.length - 1)) : 0;
  // the bidding box below is as wide as a full 13-card hand
  const hw = Math.round(cw + 12 * Math.min(cw * 0.5, (w - cw - 4) / 12)) + 'px';
  if (document.documentElement.style.getPropertyValue('--handW') !== hw) document.documentElement.style.setProperty('--handW', hw); // feature: perf: a change here restyles the whole page
  patchHTML(el, [`<div class="fan">${cards.map((c, i) => cardHTML(c, (myTurn ? (legal.includes(c) ? 'legal' : 'dim') : '') + (legal.includes(c) && c === selCard ? ' sel' : '') + (legal.includes(c) && isHint(c) ? ' hint' : ''), `style="margin-left:${i ? step - cw : 0}px" ${legal.includes(c) ? `data-play="${c}" data-seat="${seat}"` : 'tabindex="-1"'}`)).join('')}</div>`]);
  if (typeof Learn !== 'undefined') Learn.decorate(); /* feature: learn */
}
const STRAIN_WORD = { C: 'clubs', D: 'diamonds', H: 'hearts', S: 'spades', N: 'notrump' };
// a bidding box's strain button: 'NT, 3 notrump', '1 heart' / '2 hearts' (as callWords), 'hearts' before a level is picked (round 26: was '1 hearts')
const strainLabel = (lv, s) => s === 'N' ? `NT, ${lv ? lv + ' ' : ''}notrump` : lv ? callWords(lv + s) : STRAIN_WORD[s];
let bidFocus = null; // the bidding-box button that last had the focus
let kbdNav = false;  // the last input was the keyboard: when your turn to bid comes back, the focus returns to the box
document.addEventListener('keydown', e => { if (['Tab', 'Enter', ' ', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) kbdNav = true; }, true);
document.addEventListener('pointerdown', () => { kbdNav = false; }, true);
const bidSeated = t => !!(t.phase === 'auction' && mySeat(t) && !t.timeUp && !t.masked);
const focusLost = () => { const a = document.activeElement; return !a || a === document.body || !a.isConnected || !!a.closest('.hidden') || a.id === 'myHand' || a.id === 'bidArea'; }; // no layout read; #myHand, #bidArea: focus parked there (render)
const bidActive = () => !$('bidArea').classList.contains('hidden') && !$('bidArea').classList.contains('idle');
const bidAuctionKey = (t, seat) => [t.id, t.board, t.boardStart, t.dealer, t.vul, seat,
  ...t.auction.map(a => a.by + a.call)].join('|');
let bidPreviewMemo;
const canPreviewBids = (t, seat) => !t.challenge && builtInRobotPartner(t, seat);
function bidPreview(t, seat, legal) {
  return canPreviewBids(t, seat) ? practiceCallPreview(t.auction, seat, t.vul, legal) : () => '';
}
function practiceCallPreview(calls, seat, vul, legal) {
  const key = [seat, vul, ...calls.map(a => a.by + a.call)].join('|');
  if (bidPreviewMemo?.key !== key) {
    const auction = calls.slice();
    bidPreviewMemo = { key, auction, metas: auctionMetas(auction, vul), text: new Map() };
  }
  const { auction, metas, text: cache } = bidPreviewMemo;
  return call => {
    if (!call || !legal.includes(call)) return '';
    if (!cache.has(call)) {
      const next = auction.concat({ by: seat, call });
      const meaning = explainCall(auction, seat, call, metas, vul);
      const text = describeCall(next, auction.length, vul, metas.concat(meaning));
      cache.set(call, text || '');
    }
    return cache.get(call);
  };
}
function bidPreviewAttributes(text) {
  if (!text) return '';
  const escaped = esc(text);
  return ` data-bid-preview="${escaped}" aria-description="${escaped}"`;
}
function showBidMeanings(t, seat, level, source) {
  const { auction, dealer, vul } = t;
  const legal = legalCalls(dealer, auction);
  const levels = [...new Set(legal.filter(c => bidValue(c) >= 0).map(c => +c[0]))];
  const special = legal.filter(c => bidValue(c) < 0);
  const preview = practiceCallPreview(auction, seat, vul, legal);
  const m = modal(`<h3 id="bidMeaningsTitle">Bid meanings</h3>${levels.length ? `<label class="row" for="bidMeaningsLevel">Bid level <select id="bidMeaningsLevel">${levels.map(n => `<option value="${n}">${n}</option>`).join('')}</select></label>` : ''}<dl class="bid-meaning-list" id="bidMeaningsList"></dl>`);
  m.setAttribute('aria-labelledby', 'bidMeaningsTitle');
  m.dataset.meaningSource = source;
  m.dataset.meaningKey = bidAuctionKey(t, seat);
  const select = $('bidMeaningsLevel'), list = $('bidMeaningsList');
  const draw = () => {
    const bids = select ? legal.filter(c => c[0] === select.value) : [];
    list.innerHTML = [...bids, ...special].map(call => {
      const text = preview(call);
      return text ? `<dt>${redSym(esc(callText(call)))}</dt><dd>${redSym(esc(text))}</dd>` : '';
    }).join('');
  };
  if (select) {
    if (levels.includes(level)) select.value = String(level);
    select.addEventListener('change', draw);
    select.focus({ preventScroll: true });
  }
  draw();
}
function closeStaleBidMeanings(source, key) {
  const m = $('modalRoot').firstElementChild;
  if (m?.dataset.meaningSource === source && m.dataset.meaningKey !== key) closeModal();
}
function renderBidBox() {
  const t = T, mine = mySeat(t);
  // While you sit in the auction the box stays in place (greyed out between your turns), so the page doesn't jump.
  const seated = bidSeated(t);
  const show = seated && turnSeat(t) === mine;
  const meanings = seated && canPreviewBids(t, mine);
  const meaningBtn = $('tableBidMeanings');
  meaningBtn.classList.toggle('hidden', !meanings);
  meaningBtn.disabled = !show;
  closeStaleBidMeanings('table', show && meanings ? bidAuctionKey(t, mine) : null);
  const area = $('bidArea'), ae = document.activeElement;
  // the button that had the focus (keyboard users), to put it back after the box is redrawn
  let keep = ae && area.contains(ae) && ['level', 'strain', 'call', 'confirmcall', 'cancelcall'].find(k => ae.dataset[k] !== undefined);
  keep = keep ? `[data-${keep}="${ae.dataset[keep]}"]` : null;
  if (keep) bidFocus = keep;
  area.classList.toggle('hidden', !seated);
  area.classList.toggle('idle', !!seated && !show);
  const reading = $('bbMeaning');
  if (!show) {
    selLevel = null; pendingCall = null; $('bbConfirm').classList.add('hidden');
    reading.classList.add('hidden');
    reading.textContent = '';
  }
  if (!seated) return;
  const legal = show ? legalCalls(t.dealer, t.auction) : [];
  if (pendingCall && (pendingAuction !== bidAuctionKey(t, mine) || !legal.includes(pendingCall))) pendingCall = null;
  const preview = show ? bidPreview(t, mine, legal) : () => '';
  const attrs = call => bidPreviewAttributes(preview(call));
  const minLevel = [1, 2, 3, 4, 5, 6, 7].find(l => STRAINS.some(s => legal.includes(l + s)));
  if (selLevel && !STRAINS.some(s => legal.includes(selLevel + s))) selLevel = null;
  const hc = show && hint && hint.call && hint.key === hintKey(t) ? hint.call : null;
  setHTML($('bbLevels'), [1, 2, 3, 4, 5, 6, 7].map(l => `<button class="bcard ${selLevel === l ? 'sel' : ''} ${hc && hc[0] === String(l) ? 'hint' : ''}" data-level="${l}" aria-pressed="${selLevel === l}" ${!minLevel || l < minLevel ? 'disabled' : ''}>${l}</button>`).join(''));
  setHTML($('bbStrains'), STRAINS.map(s => {
    const ok = selLevel && legal.includes(selLevel + s);
    return `<button class="bcard ${isRed(s) ? 'red' : ''} s-${s} ${ok && pendingCall === selLevel + s ? 'sel' : ''} ${hc && hc[1] === s && (!selLevel || selLevel === +hc[0]) ? 'hint' : ''}" data-strain="${s}" aria-label="${strainLabel(selLevel, s)}"${ok ? attrs(selLevel + s) : ' disabled'}>${SYM[s]}</button>`;
  }).join(''));
  const ps = c => (pendingCall === c ? 'sel' : '') + (hc === c ? ' hint' : '');
  setHTML($('bbSpecial'), `<button class="bcard pass ${ps('P')}" data-call="P"${show ? attrs('P') : ' disabled'}>Pass</button><button class="bcard dbl ${ps('X')}" data-call="X" aria-label="X, double"${legal.includes('X') ? attrs('X') : ' disabled'}>X</button><button class="bcard rdbl ${ps('XX')}" data-call="XX" aria-label="XX, redouble"${legal.includes('XX') ? attrs('XX') : ' disabled'}>XX</button>`);
  if (!show) return;
  const cf = $('bbConfirm');
  const text = preview(pendingCall);
  reading.classList.toggle('hidden', !text);
  if (reading.textContent !== text) reading.textContent = text;
  cf.classList.toggle('hidden', !pendingCall);
  setHTML(cf, pendingCall ? `<button class="btn primary" data-confirmcall="1"${text ? ' aria-describedby="bbMeaning"' : ''}${bidValue(pendingCall) >= 0 ? ` aria-label="Bid ${callLabel(pendingCall)}"` : ''}>${callAction(pendingCall)}</button><button class="btn" data-cancelcall="1">Cancel</button>` : '');
  if ((bidFocus || kbdNav) && (keep || (kbdNav && focusLost() && !$('modalRoot').firstChild))) {
    const el = area.querySelector(bidFocus || '[data-level]:not(:disabled)');
    (el && !el.disabled ? el : area.querySelector('[data-call="P"]')).focus({ preventScroll: true });
  }
}
let sideSig = { a: '', c: '', r: '' }, ddVersion = 0;
function renderSide(force) {
  const t = T;
  const viewer = mySeat(t);
  const aSig = JSON.stringify([t.id, t.board, t.phase, t.dealer, t.vul, viewer, SEATS.map(s => auctionRobot(t, s)),
    viewer && builtInRobotPartner(t, viewer), t.auction, t.contract, completedTricks(t.play).length, !!t.masked]);
  if (force || aSig !== sideSig.a) { sideSig.a = aSig; renderAuctionPane(t); }
  const lc = t.chat[t.chat.length - 1];
  const cSig = [t.id, t.chat.length, lc ? (lc.n || lc.ts) + lc.text : ''].join('|');
  if (force || cSig !== sideSig.c) { sideSig.c = cSig; renderChatPane(t); }
  const lh = t.history[t.history.length - 1];
  const rSig = [t.id, t.history.length, lh ? lh.board : 0, otherRoom ? otherRoom.history.length : 0, ddVersion, DD.failed].join('|');
  if (force || rSig !== sideSig.r) { sideSig.r = rSig; renderResultsPane(t); }
}
function renderAuctionPane(t) {
  const pane = $('pane-auction');
  if (t.masked) {
    patchHTML(pane, ['<p class="empty">In a team match, onlookers see each board once both rooms have played it.</p>']);
    return;
  }
  if (!t.board) {
    patchHTML(pane, ['<p class="empty">The auction appears here once the board is dealt.</p>']);
    return;
  }
  // On each completed trick, replace the score and keep the bid cells and open explanation in place.
  patchHTML(pane, [
    typeof Mini !== 'undefined' && Mini.on(t) ? '' : auctionGridHTML(t),
    pinfoHTML(t),
    typeof Showed !== 'undefined' ? Showed.btnHTML(t) : '', /* feature: showed */
    t.phase === 'auction' ? '<p class="note">Hover over or tap an outlined call to read its meaning. Red outlines indicate alerts.</p>' : '',
    typeof Match8 !== 'undefined' ? Match8.stripHTML(t) : '',
  ].filter(Boolean));
}
/* feature: perf */ // The chat sticks to its latest line while you are at the bottom. "At the bottom" comes from the log's own scroll
// events, and the scroll to the bottom waits for a ResizeObserver's first call on the newest line (after the browser's
// own layout, before the frame is painted), so a new line doesn't force a layout; a hidden pane scrolls when shown.
let chatAtBottom = true, chatEnd = null;
$('chatLog').addEventListener('scroll', () => { const l = $('chatLog'); chatAtBottom = l.scrollHeight - l.scrollTop - l.clientHeight < 30; }, { passive: true });
const chatObs = typeof ResizeObserver === 'function' ? new ResizeObserver(es => { for (const e of es) { chatObs.unobserve(e.target); if (e.target === chatEnd && e.target.isConnected) { const l = $('chatLog'); l.scrollTop = l.scrollHeight; } } }) : null;
function chatToBottom() {
  const log = $('chatLog'), end = log.lastElementChild;
  if (!chatObs) { log.scrollTop = log.scrollHeight; return; }
  if (chatEnd) chatObs.unobserve(chatEnd);
  chatEnd = end; if (end) chatObs.observe(end); // a hidden pane: the first call comes once it is shown
}
let chatTable = null; // a different table opens at its latest line
function renderChatPane(t) {
  const log = $('chatLog');
  if (t.id !== chatTable) { chatTable = t.id; chatAtBottom = true; }
  log.innerHTML = redSym(t.chat.length ? t.chat.map(m => m.sys ? `<div class="msg sys">${esc(m.text)}</div>` : `<div class="msg"><span class="who">${esc(t.local && m.from === me.id && m.name === 'Player' ? 'You' : m.name)}${m.seat ? ' (' + m.seat + ')' : m.kib ? ' (spectators)' : ''}:</span> ${esc(m.text)}</div>`).join('') : '');
  if (chatAtBottom || $('pane-chat').classList.contains('hidden')) chatToBottom();
}
function renderResultsPane(t) {
  let ns = 0, ew = 0, imps = 0, impN = 0;
  // the par column (online tables) needs every board analysed; practice shows no par here, and its boards are analysed
  // as they end (render) or when opened, so a continued practice doesn't solve its 60 saved boards again /* feature: perf */
  t.history.forEach(h => { if (h.scoreNS > 0) ns += h.scoreNS; else ew -= h.scoreNS; if (!t.local) requestDD(h.hands, false); });
  let head, rowsR, boards = t.history.map(h => h.board).reverse(), summary = '', note = 'Tap a board to see its hand record.';
  if (t.local) {
    // your table against a table of four robots playing the same deals, board by board, in IMPs
    head = '<th>Bd</th><th>You</th><th class="num">N-S</th><th>Robots</th><th class="num">N-S</th><th class="num">IMPs</th>';
    rowsR = t.history.map((h, i) => {
      const o = h.other; const im = o ? toImps(h.scoreNS - o.scoreNS) : null;
      if (im !== null) { imps += im; impN++; }
      return `<tr class="click" data-record="${i}" tabindex="0" aria-label="Board ${h.board}${h.replayOf ? `, board ${h.replayOf} dealt again` : ''}: hand record"><td>${h.board}${againMark(h)}</td><td>${resShort(h)}</td><td class="num">${h.scoreNS}</td><td>${o ? resShort(o) : ''}</td><td class="num">${o ? o.scoreNS : ''}</td><td class="num"><b>${im === null ? '' : im ? sgn(im) : '0'}</b></td></tr>`;
    }).reverse();
    note = 'IMPs against four robots playing the same deals. Tap a board to see its hand record.';
    if (typeof Mini !== 'undefined' && Mini.on(t)) note = Mini.resultsNote; /* feature: minibridge */
  } else if (t.match) {
    const other = otherRoom && otherRoom.history || [];
    const [openH, closedH] = t.match.room === 'Open' ? [t.history, other] : [other, t.history];
    head = `<th>Bd</th><th>Open</th><th class="num">N-S</th><th>Closed</th><th class="num">N-S</th><th class="num">IMPs</th>`;
    boards = [...new Set([...t.history, ...other].map(h => h.board))].sort((x, y) => y - x);
    let t1 = 0, t2 = 0;
    rowsR = boards.map(bd => {
      const o = openH.find(h => h.board === bd), c = closedH.find(h => h.board === bd);
      const im = o && c ? toImps(o.scoreNS - c.scoreNS) : null;
      if (im !== null) { if (im > 0) t1 += im; else t2 -= im; }
      const i = t.history.findIndex(h => h.board === bd);
      return `<tr ${i >= 0 ? `class="click" data-record="${i}" tabindex="0"` : ''}><td>${bd}</td><td>${o ? resShort(o) : '…'}</td><td class="num">${o ? o.scoreNS : ''}</td><td>${c ? resShort(c) : '…'}</td><td class="num">${c ? c.scoreNS : ''}</td><td class="num">${im === null ? '' : im > 0 ? im + ' T1' : im < 0 ? -im + ' T2' : '0'}</td></tr>`;
    });
    summary = `<div class="totals"><span>Team 1: ${t1} IMPs</span><span>Team 2: ${t2} IMPs</span></div><p class="note" style="margin:-4px 0 8px">Team 1 sits N-S in the Open room and E-W in the Closed room.</p>`;
    note = 'A board is scored once both rooms have finished it.';
  } else {
    head = '<th>Bd</th><th>Contract</th><th>Res</th><th class="num">N-S</th><th class="num">Par</th><th class="num">IMPs</th>';
    const per = new Map(); // handles seat changes and reverses the E-W score for each player
    rowsR = t.history.map((h, i) => {
      const entry = ddEntry(h.hands), par = parFor(h, entry);
      const parText = par ? par.scoreNS : (DD.failed || entry?.failed ? '–' : '…');
      const im = par ? toImps(h.scoreNS - par.scoreNS) : null;
      if (im !== null) {
        imps += im; impN++;
        if (h.players) for (const s of SEATS) {
          const p = h.players[s]; if (!p || p.kind !== 'human') continue;
          const e = per.get(p.id) || { name: p.name, imps: 0, n: 0 }; e.name = p.name;
          e.imps += sideOf(s) === 'NS' ? im : -im; e.n++; per.set(p.id, e);
        }
      }
      return `<tr class="click" data-record="${i}" tabindex="0"><td>${h.board}${againMark(h)}</td><td>${cShort(h.contract)}</td><td>${h.contract ? resultText(h.contract, h.declTricks) : ''}</td><td class="num">${h.scoreNS}</td><td class="num">${parText}</td><td class="num">${im === null ? '' : sgn(im)}</td></tr>`;
    }).reverse();
    if (impN) summary = `<p class="note" style="margin:-4px 0 8px">N-S ${sgn(imps)} IMPs against par over ${impN} board${impN === 1 ? '' : 's'}.</p>`;
    if (per.size) summary += `<table class="reslist people"><tr><th>Player</th><th class="num">Boards</th><th class="num">IMPs</th></tr>${[...per.entries()].sort((a, b) => b[1].imps - a[1].imps).map(([id, e]) => `<tr><td>${esc(id === me.id ? 'You' : e.name)}</td><td class="num">${e.n}</td><td class="num">${e.imps ? sgn(e.imps) : '0'}</td></tr>`).join('')}</table>`;
    if (!DD.failed) note += ' Par fills in once the analysis finishes.';
  }
  const any = t.history.length || (t.match && otherRoom && otherRoom.history.length);
  const totals = t.match || (typeof Match8 !== 'undefined' && Match8.on(t)) /* feature: match8: its strip has the total */ ? '' : t.local ? `<div class="totals"><span>${t.history.length} board${t.history.length === 1 ? '' : 's'}</span><span>${impN ? sgn(imps) + ' IMP' + (Math.abs(imps) === 1 ? '' : 's') : ''}</span></div>` : `<div class="totals"><span>N-S ${ns}</span><span>E-W ${ew}</span></div>`;
  const rubber = (typeof RubberUI !== 'undefined' ? RubberUI.sheetHTML(t) : '') /* feature: rubber */ + (typeof Match8 !== 'undefined' ? Match8.sheetHTML(t) : ''); /* feature: match8 */
  const pane = $('pane-results');
  if (!any) { pane.innerHTML = rubber + redSym('<p class="empty">Finished boards appear here.</p>'); resLast = null; return; }
  const pre = rubber + redSym(`${totals}${summary}\n    `), rows = rowsR.map(redSym);
  const post = redSym(`<p class="note">${note}</p>
    ${t.history.length ? '<div class="row"><button class="btn small" id="pbnAll">Download all boards (PBN)</button></div>' : ''}`);
  const L = resLast, k = L ? rows.length - L.rows.length : -1;
  const sameTable = L && L.id === t.id && L.table.parentNode === pane;
  const focused = sameTable && pane.contains(document.activeElement) ? document.activeElement : null;
  const focusedBoard = focused?.matches('[data-record]') && L.table.contains(focused) ? L.boards[focused.rowIndex - 1] : null;
  // Add new boards at the top or update the cells of existing boards without removing a focused row.
  if (sameTable && L.head === head && k >= 0 && L.boards.every((board, i) => board === boards[k + i])) {
    let rowMarkup;
    for (let i = 0; i < L.rows.length; i++) {
      if (L.rows[i] === rows[k + i]) continue;
      rowMarkup ??= document.createElement('tbody');
      rowMarkup.innerHTML = rows[k + i];
      const next = rowMarkup.firstElementChild, row = L.table.rows[i + 1];
      if (row.dataset.record === next.dataset.record && row.getAttribute('aria-label') === next.getAttribute('aria-label')) {
        row.replaceChildren(...next.childNodes);
      } else row.replaceWith(next); // for example, a board becomes available to review in a team match
    }
    if (k) L.table.rows[0].insertAdjacentHTML('afterend', rows.slice(0, k).join(''));
    if (pre !== L.pre) { while (L.table.previousSibling) L.table.previousSibling.remove(); L.table.insertAdjacentHTML('beforebegin', pre); }
    if (post !== L.post) { while (L.table.nextSibling) L.table.nextSibling.remove(); L.table.insertAdjacentHTML('afterend', post); }
  } else {
    pane.innerHTML = `${pre}<table class="reslist"><tr>${head}</tr>${rows.join('')}</table>${post}`;
  }
  resLast = { id: t.id, table: pane.querySelector(':scope > table.reslist:not(.people)'), head, pre, post, rows, boards };
  if (!resLast.table) resLast = null;
  const pa = $('pbnAll'); if (pa) pa.onclick = () => downloadText(`bridge-${t.id}.pbn`, t.history.map(h => pbnBoard(h, t)).join('\n\n') + '\n');
  if (focused && !focused.isConnected) {
    const i = boards.indexOf(focusedBoard);
    const row = i >= 0 && resLast?.table.rows[i + 1];
    if (row && row.hasAttribute('data-record')) row.focus({ preventScroll: true });
    else if (focused.id === 'pbnAll') pa?.focus({ preventScroll: true });
    else if (focusedBoard != null) $('tab-results').focus({ preventScroll: true });
  }
}
let resLast = null; // the results table as last drawn (renderResultsPane)
const cShort = c => contractHTML(c, true);
const resShort = h => cShort(h.contract) + (h.contract ? ' ' + resultText(h.contract, h.declTricks) : ''); // "3NT E =" for the results pane
// a deal played again: a small "=3" after the board number, the board it repeats
const againMark = h => h.replayOf ? `<span class="again" title="Board ${h.replayOf} dealt again">=${h.replayOf}</span>` : '';
function renderTop() {
  const t = T, mine = mySeat(t);
  setText($('tName'), t.daily ? Daily.title(t) : t.name); /* feature: daily */
  $('dailyLeave').classList.toggle('hidden', !t.daily); /* ux3: a direct way out of daily deals on phones, like the other practice screens */
  setText($('tCode'), t.local ? '' : (t.private ? 'Private, code ' : 'Code ') + t.id);
  $('lastTrickBtn').disabled = !(t.play && completedTricks(t.play).length);
  $('lastTrickBtn').classList.toggle('hidden', $('lastTrickBtn').disabled);
  $('undoBtn').disabled = !!(t.undoReq || (!t.local && t.allowUndo === false) || t.challenge || !undoTarget(t, mine));
  $('settingsBtn').classList.toggle('hidden', !isHost(t));
  $('roomBtn').classList.toggle('hidden', !t.match);
  if (t.match) setText($('roomBtn'), `Go to ${t.match.room === 'Open' ? 'Closed' : 'Open'} room`);
  $('undoBtn').classList.toggle('hidden', $('undoBtn').disabled || (!t.local && t.allowUndo === false));
  $('claimBtn').disabled = !(mine && t.phase === 'play' && !t.claim && mine !== dummySeat(t) && t.play.tricks.length > 0);
  $('claimBtn').classList.toggle('hidden', $('claimBtn').disabled);
  $('hintBtn').classList.toggle('hidden', !hintOK(t));
}
let explainBoard = null;
/* feature: perf */ // the bidding box already in full view needs no scroll (scrollIntoView forces a layout); the box keeps its size
// between your turns, and a box just shown (hidden in the play) still counts as out of view until the observer says otherwise.
// In view: less than half a pixel cut off (scrollIntoView doesn't move the page for that either); the thresholds near 1
// call the observer for every fifth of a pixel or so cut off a box of 200 px.
// A phone's on-screen keyboard (a text box has the focus) doesn't shrink the observer's viewport, so then it always scrolls.
let bidInView = false;
if (typeof IntersectionObserver === 'function') new IntersectionObserver(es => {
  for (const e of es) { const b = e.boundingClientRect, r = e.intersectionRect; bidInView = e.isIntersecting && b.height > 0 && r.height >= b.height - 0.5 && r.width >= b.width - 0.5; }
}, { threshold: [0, 0.5, 0.9, 0.95, 0.98, ...Array.from({ length: 20 }, (_, i) => 0.981 + i / 1000), 1] }).observe($('bidArea'));
/* feature: perf */ // end38: work the person doesn't see at once (the board's analysis, the history record) waits until the
// frame with the result is painted, so the tap that ends a board draws at once. pagehide and a hidden page run it at once.
const afterQ = []; let afterRaf = 0, afterTimer = 0;
function afterPaint(fn) {
  afterQ.push(fn);
  if (afterRaf || afterTimer) return;
  if (document.hidden) afterTimer = setTimeout(runAfterPaint, 0); // no frames while hidden
  else afterRaf = requestAnimationFrame(() => { afterRaf = 0; afterTimer = setTimeout(runAfterPaint, 0); });
}
function runAfterPaint() {
  cancelAnimationFrame(afterRaf); clearTimeout(afterTimer); afterRaf = afterTimer = 0;
  for (const fn of afterQ.splice(0)) try { fn(); } catch (e) { console.error(e); }
}
window.addEventListener('pagehide', runAfterPaint);
document.addEventListener('visibilitychange', () => { if (document.hidden) runAfterPaint(); });
function render() {
  if (!T) return;
  autoTab(T);
  if (T.board !== explainBoard) { explainBoard = T.board; hideExplain(); } // a bubble opened by keyboard has no tap to close it
  if (hint && hint.key !== hintKey(T)) { hint = null; if ($('explainPop') && $('explainPop').dataset.hint) hideExplain(); }
  if (selCard) { const ts = turnSeat(T); if (T.phase !== 'play' || !ts || !myLegal(T, ts).includes(selCard)) selCard = null; }
  const ae = document.activeElement; let keep = null;
  if (ae && ae !== document.body && ae.dataset) for (const a of ['play', 'level', 'strain', 'call', 'confirmcall', 'cancelcall', 'claim', 'next', 'record', 'review', 'ai']) {
    if (ae.dataset[a] !== undefined) { const box = ae.closest('#felt, #myHand, #bidArea, #side'); keep = `${box ? '#' + box.id + ' ' : ''}[data-${a}="${ae.dataset[a]}"]`; break; }
  }
  // the table is shorter while the bidding box is below it (set before drawing, since the felt measures itself)
  $('tableView').classList.toggle('bidding', bidSeated(T));
  renderTop(); showWatchers(); renderOnline(); renderFelt(); renderHand(); renderBidBox(); renderSide(); tick(); srAnnounce(T);
  if (explanation && !explanation.anchor.isConnected) hideExplain();
  if (bidTooltip && !bidTooltip.anchor.isConnected) hideBidTooltip();
  if (keep && (!document.activeElement || document.activeElement === document.body)) document.querySelector(keep)?.focus({ preventScroll: true });
  // a11y25: keyboard users whose focus was lost (the card they played, the home screen's button) get it back where the next
  // action is: a card to play, or Next board. Only after a key press, so mouse and touch users see no change.
  if (kbdNav && focusLost() && !$('modalRoot').firstChild && !T.masked) {
    const ts = turnSeat(T), legal = T.phase === 'play' && ts ? myLegal(T, ts) : [];
    const el = T.claim ? $('felt').querySelector('[data-claim="yes"]') : legal.length ? document.querySelector(`#tableView [data-play="${legal.includes(selCard) ? selCard : sortForHand(legal)[0]}"]`) : T.phase === 'done' ? $('tableView').querySelector('[data-next]') : null;
    // nothing to act on until the robots have played or called: the focus waits in your hand or the bidding box (out of
    // the Tab order), not on the page, where Tab started again from the top; the card or call above takes it in your turn
    const park = el ? null : T.phase === 'play' && mySeat(T) ? $('myHand') : bidSeated(T) ? $('bidArea') : null;
    if (park) park.tabIndex = -1;
    (el || park)?.focus({ preventScroll: true });
  }
  if (T.daily) Daily.onRender(T); /* feature: daily */
  if (T.challenge && typeof Chal !== 'undefined') Chal.onRender(T); /* feature: challenge */
  if (typeof Mini !== 'undefined') Mini.onRender(T); /* feature: minibridge */
  if (T.hands && T.phase === 'done' && SEATS.every(s => T.hands[s].every(c => c[0] !== '?'))) { const h = T.hands, st = T.contract ? T.contract.strain : null; afterPaint(() => requestDD(h, true, st)); }
  const mt = isMyTurn(T);
  if (mt && !wasMyTurn) {
    beep();
    // your turn to bid: bring the bidding box into view (laptops and phones may have it below the fold)
    if (T.phase === 'auction' && bidActive() && !$('modalRoot').firstChild && !(bidInView && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName))) $('bidArea').scrollIntoView({ block: 'nearest' });
  }
  wasMyTurn = mt;
  claimFeedback(T); chatUnread(T); refreshSeats();
  updateTitle();
  if (window.Notify) Notify.onRender(T); /* feature: notify */
  if (typeof AutoPlay !== 'undefined') AutoPlay.onRender(T); /* feature: autoplay */
  if (typeof PlayFrom !== 'undefined') { PlayFrom.render(T); if (PlayFrom.onRender(T)) return; } /* feature: playfrom */
  preparePracticeComparison(T);
  if (typeof BidReview !== 'undefined' && BidReview.prime) BidReview.prime(T); /* feature: bidreview (rev42: the Review's bidding comparison is worked out in idle time during play) */
  scheduleRobot();
  autoNext(T); savePractice();
  if (typeof Learn !== 'undefined') Learn.onRender(T); /* feature: learn (before Stats.note: marks aided boards) */
  if (typeof Stats !== 'undefined' && !T.whatIf && T.phase === 'done') { const t = T; afterPaint(() => Stats.note(t)); } /* feature: stats; playfrom: what-if boards aren't kept */
  if (typeof Skip !== 'undefined') Skip.render(T); /* feature: skip */
  if (typeof LeadTrainer !== 'undefined') LeadTrainer.render(T); /* feature: leadtrainer */
}

// a11y25: what changed at the table, for screen readers (#srLive, a polite live region in index.html): each call, each card,
// who won the trick, the contract and the result. Changes in one short burst (a robot's call and the next turn) are joined
// into one message, so a fast robot doesn't cut its own words off. A reload or a new table says nothing about the past.
const srSay = { key: '', calls: 0, cards: 0, phase: '', turn: '', q: [], timer: 0 };
function clearTableSpeech() { srSay.key = srSay.claim = ''; srSay.q.length = 0; clearTimeout(srSay.timer); }
function srAnnounce(t) {
  const el = $('srLive'); if (!el || !t) return;
  const key = t.id + ':' + t.board, nCards = t.play ? nPlayed(t) : 0, mine = mySeat(t);
  const seat = t.masked ? null : turnSeat(t), cue = playerTurnLabel(t, seat, mine);
  const turn = cue ? `${key}:${t.phase}:${seat}:${t.auction.length}:${nCards}` : '';
  const who = s => s === mine ? 'You' : SEAT_NAME[s];
  const fresh = srSay.key !== key, first = !srSay.key || srSay.tid !== t.id;
  srSay.tid = t.id;
  if (first || t.masked) {
    clearTableSpeech();
    Object.assign(srSay, { key, calls: t.auction.length, cards: nCards, phase: t.phase, turn });
    if (cue) srQueue([cue + '.']);
    return;
  }
  const say = [];
  if (fresh) { srSay.calls = 0; srSay.cards = 0; srSay.phase = ''; if (t.board && t.phase !== 'waiting') say.push(`Board ${t.board}. Dealer ${SEAT_NAME[t.dealer]}, ${vulText(t.vul)}.`); }
  if (t.auction.length < srSay.calls) srSay.calls = t.auction.length; // undone
  if (t.auction.length > srSay.calls) {
    const descriptions = callDescriptions(t.auction, t.vul);
    for (let i = srSay.calls; i < t.auction.length; i++) say.push(spokenAuctionCall(t, t.auction, i, mine, descriptions[i] || {}));
  }
  if ((t.phase === 'play' || t.phase === 'done') && srSay.phase === 'auction') say.push(t.contract ? `The contract is ${contractWords(t.contract)}.${t.phase === 'play' ? ` ${who(nextSeat(t.contract.declarer))} to lead.` : ''}` : 'Passed out.');
  if (nCards < srSay.cards) srSay.cards = nCards;
  if (t.play && nCards > srSay.cards) {
    let i = 0;
    for (const tr of t.play.tricks) for (let j = 0; j < tr.cards.length; j++, i++) {
      if (i < srSay.cards) continue;
      say.push(`${who(tr.cards[j].seat)}: ${cardWords(tr.cards[j].card)}.`);
      if (j === 3) { const w = trickWinner(tr, t.contract.strain); say.push(`${who(w)} won the trick.`); }
    }
  }
  const ck = t.claim ? t.claim.by + t.claim.tricks + ':' + nCards : '';
  if (ck && ck !== srSay.claim) say.push(`${who(t.claim.by)} ${t.claim.by === mine ? 'claim' : 'claims'} ${t.claim.tricks} of the last ${13 - completedTricks(t.play).length} tricks.`);
  srSay.claim = ck;
  if (t.phase === 'done' && srSay.phase !== 'done' && !fresh) {
    const h = t.history[t.history.length - 1];
    if (h && h.contract) { const sc = !mine || sideOf(mine) === 'NS' ? h.scoreNS : -h.scoreNS; say.push(`${contractWords(h.contract)}: ${h.declTricks} tricks for declarer. ${mine ? 'Your side' : 'North-South'} ${sgn(sc)}.`); }
  }
  if (turn && turn !== srSay.turn) say.push(cue + '.');
  Object.assign(srSay, { key, calls: t.auction.length, cards: nCards, phase: t.phase, turn });
  srQueue(say);
}
// At most one write a second (robots at Fast play a card every ~255 ms): what comes meanwhile is joined into the next message.
function srQueue(say) {
  const el = $('srLive'); if (!el || !say.length) return;
  srSay.q.push(...say); clearTimeout(srSay.timer);
  const wait = Math.max(150, 1000 - (Date.now() - (srSay.last || 0)));
  srSay.timer = setTimeout(() => { const m = srSay.q.join(' '); srSay.q = []; srSay.last = Date.now(); el.textContent = m === el.textContent ? m + '\u00a0' : m; }, wait); // the same words again still change the text
}
