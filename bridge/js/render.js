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
function amDriver(t) {
  if (t.local) return true;
  return false; // online: the server plays the robots
}
function scheduleRobot() {
  // practice: start the solver workers during the auction so the opening lead and first cards aren't cold
  if (T && T.local && T.phase === 'auction' && typeof robotDDWarm === 'function') robotDDWarm();
  if (robotTimer || !T || (practiceStale && isPractice(T))) return; // (a practice that went on in another tab: app.js)
  const ts = turnSeat(T); if (!ts || T.claim) return;
  const o = occupant(T, controllerOf(T, ts));
  if (!o || o.kind !== 'robot' || !amDriver(T)) return;
  const tr = T.play && T.play.tricks[T.play.tricks.length - 1];
  const m = speedMult() * (dummyIdle(T) ? 0.5 : 1), pause = T.phase === 'auction' ? 500 * m : (tr && tr.cards.length === 4 ? trickHoldMs() + 300 * m : 900 * m); // a robot's card waits at least this long (raised from 550 ms, owner 2026-11-20)
  // card play: the solver thinks (in a worker, at most ~1.5 s) while the robot's usual pause runs
  const key = T.phase === 'play' ? playKey(T) : null;
  const hint = key ? robotDDCard(T, ts).then(card => card && { key, card }) : null;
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
const cardWords = c => `${RANK_WORD[c[1]] || c[1]} of ${({ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' })[suitOf(c)]}`;
const callWords = call => call === 'P' ? 'Pass' : call === 'X' ? 'Double' : call === 'XX' ? 'Redouble'
  : `${call[0]} ${call[1] === 'N' ? 'notrump' : ({ C: 'club', D: 'diamond', H: 'heart', S: 'spade' })[call[1]] + (call[0] === '1' ? '' : 's')}`;
// the same as a name for a call shown as text: it starts with what is shown (speech input says "click XX" or "click 1NT")
const callLabel = call => call === 'X' ? 'X, double' : call === 'XX' ? 'XX, redouble' : call[1] === 'N' ? call[0] + 'NT, notrump' : callWords(call);
function cardHTML(c, cls = '', attrs = '') {
  const s = suitOf(c), r = rankLabel(c[1]);
  return `<button class="card ${isRed(s) ? 'red' : ''} s-${s} ${cls}" ${attrs}${/\bdim\b/.test(cls) ? ' aria-disabled="true"' : ''} aria-label="${r} of ${({ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' })[s]}"><span class="cr">${r}</span><span class="cs">${SYM[s]}</span><span class="cb">${SYM[s]}</span></button>`;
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
  return `<div class="dhand ${small ? 'sm' : ''}" style="--dstep:${Math.round(step)}px${dgap}">${order.map(s => {
    const cs = cards.filter(c => suitOf(c) === s).sort((a, b) => rankOf(b) - rankOf(a));
    if (!cs.length) return '';
    return `<div class="dcol">${cs.map(c => {
      const ok = legal.includes(c);
      const cls = (any ? (ok ? 'legal' : 'dim') : '') + (ok && c === selCard ? ' sel' : '') + (ok && isHint(c) ? ' hint' : '');
      return cardHTML(c, cls, ok ? `data-play="${c}" data-seat="${seat}"` : 'tabindex="-1"');
    }).join('')}</div>`;
  }).join('')}</div>`;
}
function plateHTML(t, seat) {
  const vul = t.board && isVul(t.vul, seat);
  const turn = turnSeat(t) === seat && !t.claim;
  const mine = mySeat(t), you = mine === seat;
  const tag = ''; // dummy is clear from the face-up hand, so no label
  let yt = '';
  if (turn && mine && controllerOf(t, seat) === mine && (t.phase === 'auction' || t.phase === 'play')) {
    const tr = t.phase === 'play' && t.play.tricks[t.play.tricks.length - 1];
    const lead = t.phase === 'play' && (!tr || tr.cards.length === 0 || tr.cards.length === 4);
    yt = t.phase === 'auction' ? 'Your bid' : seat !== mine ? (lead ? 'Lead from dummy' : 'Play from dummy') : lead ? 'Your lead' : 'Your play';
  }
  return `<span class="plate ${vul ? 'vul' : ''} ${turn ? 'turn' : ''} ${yt ? 'act' : ''}"><span class="sl" title="${SEAT_NAME[seat]}${vul ? ', vulnerable' : ''}">${seat}</span><span class="nm">${esc(you ? 'You' : seatLabel(t, seat))}</span>${tag}${yt ? `<span class="sr">${yt}</span>` : ''}${awayTag(t, seat)}${typeof Mini !== 'undefined' && Mini.on(t) ? Mini.tag(t, seat) /* feature: minibridge */ : typeof ShowPoints !== 'undefined' ? ShowPoints.tag(t, seat) : '' /* feature: showpoints */}${turn && t.phase !== 'done' && (!t.local || t.boardLimit) ? ` <span class="clk" data-since="${t.lastActAt || serverNow()}"></span>` : ''}</span>`;
}
/* feature: perf */ // the card size (--cw, --ch) is read once per layout: only the two media queries in style.css that set it can change
// it. Their change events come before the next frame's layout, and then redraw the felt and your hand at the new size.
let cssPxC = {};
const cssPx = (name, dflt) => name in cssPxC ? cssPxC[name] : (cssPxC[name] = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || dflt);
for (const q of ['(max-width: 560px)', '(orientation: landscape) and (max-height: 520px)']) window.matchMedia(q).addEventListener('change', () => { cssPxC = {}; if (T && !$('tableView').classList.contains('hidden')) { renderFelt(); renderHand(); } });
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
if (feltObs) feltObs.observe($('felt'));
function feltGeom() {
  if (feltG) return feltG;
  return feltG = feltGUsed = feltObs ? feltRO || { innerW: 346, h: 446, colW: 88.4062, topW: 219.60000610351562 } /* a 390x844 phone */ : feltMeasure();
}
function seatBlock(t, seat, where) {
  const o = occupant(t, seat);
  const mine = mySeat(t);
  let inner = plateHTML(t, seat);
  const midBoard = !t.local && !mine && (t.phase === 'auction' || t.phase === 'play') && t.kibSee !== false && !(t.left && t.left[me.id]);
  if (!o && midBoard) {
    inner += `<div class="sitbtns"><span class="note" style="color:inherit">Sit after this board</span>${isHost(t) ? `<button class="btn small" data-robot="${seat}">Add robot</button>` : ''}</div>`;
  } else if (!o) {
    inner += `<div class="sitbtns"><button class="btn small" data-sit="${seat}">Sit here</button>${mine || t.local || isHost(t) ? `<button class="btn small" data-robot="${seat}">Add robot</button>` : ''}</div>`;
  } else if (o.kind === 'robot' && !t.local && !mine && !midBoard) {
    inner += `<div class="sitbtns"><button class="btn small" data-sit="${seat}">Take seat</button></div>`;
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
      if ((side && room < 4 * cwid + 12) || tooTall) inner += rowsHTML(cards, myLegal(t, seat), seat, handSuits(t)); /* feature: suitorder */
      else inner += colsHTML(currentCards(t, seat), myLegal(t, seat), seat, side, budget, room, handSuits(t)); /* feature: suitorder */
    }
    else {
      const n = currentCards(t, seat).length;
      // overlap the backs more when the hand would not fit its space (narrow felts, phones)
      const step = n > 1 ? Math.max(2, Math.min(cwid * 0.28, (room - cwid - 2) / (n - 1))) : 0;
      inner += `<span class="backs" role="img" aria-label="${n} cards" title="${n} cards" style="--bo:${(step - cwid).toFixed(1)}px">${'<i></i>'.repeat(n)}</span>`;
    }
  }
  const topMax = where === 'top' ? ` style="max-width:${Math.max(160, Math.round(feltGeom().topW))}px"` : ''; // clear of the board box
  return `<div class="seat"${topMax}>${inner}</div>`;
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
// A small bubble right under the tapped call; closes on the next tap anywhere, or after 6 seconds.
let explainTimer = null;
function showExplain(el, text) {
  hideExplain();
  const r = el.getBoundingClientRect(), d = document.createElement('div');
  d.className = 'explain'; d.id = 'explainPop'; d.setAttribute('role', 'status'); d.innerHTML = redSym(esc(text));
  document.body.appendChild(d);
  const w = d.offsetWidth, x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
  const below = r.bottom + 6 + d.offsetHeight < window.innerHeight;
  d.style.left = x + 'px'; d.style.top = (below ? r.bottom + 6 : r.top - d.offsetHeight - 6) + window.scrollY + 'px';
  explainTimer = setTimeout(hideExplain, 6000);
  setTimeout(() => document.addEventListener('pointerdown', hideExplain, { once: true }), 0);
  return d;
}
function hideExplain() { clearTimeout(explainTimer); const p = document.getElementById('explainPop'); if (p) p.remove(); }
// What every call means by the robots' system (bidding.js), worked out once per auction and vulnerability:
// render runs about once a card, so the explanations are cached by the calls made so far.
const callDescCache = new Map();
function callDescriptions(auction, vul) {
  const key = (vul || '') + '|' + auction.map(a => a.by + a.call).join(' ');
  let r = callDescCache.get(key);
  if (r) return r;
  r = auction.map(() => ({ text: null, alert: null }));
  try {
    const metas = auctionMetas(auction, vul);
    r = auction.map((a, i) => ({ text: describeCall(auction, i, vul, metas), alert: (metas[i] && metas[i].alert) || null }));
  } catch (e) { /* no explanations rather than no auction */ }
  if (callDescCache.size > 40) callDescCache.delete(callDescCache.keys().next().value);
  callDescCache.set(key, r);
  return r;
}
// Robots explain their calls openly to everyone, partner included. A human's own alert is shown to everyone but
// their partner. In the live auction only robots' calls are explained by the system; in a finished board's
// record (another auction than the table's) every call is.
function auctionGridHTML(t, auction = t.auction, dealer = t.dealer, vul = t.vul, viewer = mySeat(t)) {
  const order = ['W', 'N', 'E', 'S'];
  const cells = order.map(s => `<div class="h ${isVul(vul, s) ? 'vul' : ''}" title="${SEAT_NAME[s]}${isVul(vul, s) ? ', vulnerable' : ''}">${s}</div>`);
  const off = order.indexOf(dealer);
  for (let i = 0; i < off; i++) cells.push('<div></div>');
  const live = auction === t.auction;
  const isRobot = s => { const o = t.seats && t.seats[s]; return (!!o && o.kind === 'robot') || !!(t.subs && t.subs[s]); };
  const descs = callDescriptions(auction, vul);
  auction.forEach((a, i) => {
    const bySystem = !live || isRobot(a.by), d = descs[i] || {};
    // your own call, with a robot partner: what your partner's 2/1 system reads it as (shown to you only)
    const mineForRobot = live && !bySystem && !a.ben && viewer && a.by === viewer && isRobot(partnerOf(viewer)) && !!d.text;
    const isBid = bidValue(a.call) >= 0;
    const red = isBid && isRed(a.call[1]);
    let text = null, alertText = null;
    if (a.ben) { text = a.explain || a.alert || null; alertText = a.alert || null; } // BEN's call: only BEN's own explanation, never the 2/1 one
    else if (bySystem) {
      // a robot's alert opens its explanation; an alert a human typed (in a board's record) is shown as typed
      if (a.alert && !(d.text && d.text.startsWith(a.alert))) text = alertText = a.alert;
      else { text = d.text || a.alert || null; alertText = a.alert || d.alert; }
    } else if (a.alert && !(viewer && partnerOf(a.by) === viewer)) text = alertText = a.alert;
    if (mineForRobot && !text) text = 'Your robot partner reads this as: ' + d.text;
    const ak = text && !mineForRobot ? alertKind(alertText, auction, i) : null;
    const expl = !text ? '' : ak && ak.kind === 'announce' ? `Announced: "${ak.say}". ${text}` : ak ? `Alert: ${text}` : text;
    const kind = a.call === 'X' ? 'cx' : a.call === 'XX' ? 'cxx' : a.call === 'P' ? 'cp' : 'bid';
    // the level is always black; only the suit symbol takes its suit's colour
    const txt = isBid ? `${a.call[0]}<span class="sy ${a.call[1] !== 'N' ? (red ? 'red' : 'blk') + ' s-' + a.call[1] : ''}">${SYM[a.call[1]]}</span>` : callText(a.call);
    const cls = !text ? '' : ak && ak.kind === 'alert' ? 'alert' : 'expl';
    cells.push(`<div class="c ${kind} ${cls}" ${text ? `role="button" tabindex="0" aria-label="${esc(callLabel(a.call) + ', ' + SEAT_NAME[a.by] + '. ' + expl)}" data-alert="${esc(expl)}" data-ai="${i}" title="${esc(expl)}"` : `role="img" aria-label="${callLabel(a.call)}, ${SEAT_NAME[a.by]}"`}>${txt}</div>`);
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
  const parts = []; feltG = null;
  if (t.board) parts.push(`<div class="corner tl">${boardBoxHTML(t, o)}${t.match ? `<div class="room">${t.match.room}</div>` : ''}${t.timeUp && t.phase !== 'done' ? '<br><span class="bclk over">Time\'s up: robots are finishing</span>' : t.phase !== 'done' && t.boardStart && t.boardLimit ? `<br><span class="bclk" data-start="${t.boardStart}" data-limit="${t.boardLimit || 0}"></span>` : ''}</div>`);
  try {
    parts.push(`<div class="pos-top">${seatBlock(t, o.top, 'top')}</div>`, `<div class="pos-left">${seatBlock(t, o.left, 'left')}</div>`,
      `<div class="pos-right">${seatBlock(t, o.right, 'right')}</div>`, `<div class="pos-bottom">${seatBlock(t, o.bottom, 'bottom')}</div>`);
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
    if (t.phase === 'play' && !t.claim && ts && !occupant(t, controllerOf(t, ts))) bn += `<div class="banner"><h2>Game paused</h2>${SEAT_NAME[controllerOf(t, ts)]} is empty. Sit there or add a robot.</div>`;
    if (t.claim) bn += claimBanner(t);
    bn += awayBanner(t) + undoBanner(t);
    if (t.phase === 'done' && !drawerMode.matches) bn += resultBanner(t);
  }
  if (t.phase === 'auction') {
    const ts = turnSeat(t);
    if (t.masked) { /* nothing to show */ }
    else if (!occupant(t, ts)) bn += `<div class="banner"><h2>Game paused</h2>${SEAT_NAME[ts]} is empty. Sit there or add a robot.</div>`;
    else bn += awayBanner(t);
    bn += undoBanner(t);
  }
  const lastOK = t.phase === 'play' && completedTricks(t.play).length > 0;
  parts.push(`<div class="pos-center" ${lastOK ? 'data-lasttrick="1" title="Tap to see the last trick"' : ''}>${center}${bn ? `<div class="bwrap ${t.phase === 'done' ? 'done' : ''}">${bn}</div>` : ''}</div>`);
  patchHTML($('felt'), parts);
  /* feature: perf */ // the board box's width counts in the felt's geometry: a new box (the first deal at a table shown empty) is
  // measured by the observer's first call on it, before the frame is painted, and the seats are redrawn if that changes it
  const bx = feltObs && $('felt').querySelector('.bbx');
  if (bx && bx !== feltBx) { if (feltBx) feltObs.unobserve(feltBx); feltBx = bx; feltObs.observe(bx); }
  renderPlayInfo(t, t.phase === 'done' && drawerMode.matches && !t.masked && t.history.length ? `<div class="bwrap done">${resultBanner(t)}</div>` : '');
  fitTrick();
  const g = $('felt').querySelector('.agrid'); // a long auction scrolls; show the latest calls
  /* feature: perf */ // a new grid scrolls once laid out (a ResizeObserver's first call, before the frame is painted), not by forcing a layout now
  if (g && agridObs) { if (agridEl) agridObs.unobserve(agridEl); agridEl = g; agridObs.observe(g); } else if (g) g.scrollTop = g.scrollHeight; // round 22: the same grid kept (no new call) too
  if (typeof Learn !== 'undefined') Learn.decorate(); /* feature: learn */
}
/* feature: perf */ // Redraw only the parts (one element each) whose HTML changed since the last time: a card played usually
// changes the trick and a seat or two, so the rest of the table isn't rebuilt and laid out again.
function patchHTML(el, parts) {
  const kids = el._kids, prev = el._parts;
  let ok = kids && prev && kids.length === parts.length && el.children.length === parts.length && el.childNodes.length === parts.length && kids.every((k, i) => el.children[i] === k);
  if (ok) for (let i = 0; i < parts.length && ok; i++) {
    if (parts[i] === prev[i]) continue;
    const tp = document.createElement('template'); tp.innerHTML = parts[i];
    if (tp.content.childNodes.length === 1 && tp.content.firstChild.nodeType === 1) kids[i].replaceWith(tp.content); else ok = false;
  }
  if (!ok) el.innerHTML = parts.join('');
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
function claimBanner(t) {
  const c = t.claim, mine = mySeat(t);
  const left = 13 - completedTricks(t.play).length;
  let btns = '';
  if (mine && c.need.includes(mine) && !c.acc[mine]) btns = `<div class="row"><button class="btn primary" data-claim="yes">Accept</button><button class="btn" data-claim="no">Reject</button></div>`;
  else if (mine === c.by) btns = `<div class="row"><button class="btn" data-claim="cancel">Withdraw claim</button></div>`;
  else btns = '<p class="note">Waiting for the opponents to respond.</p>';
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
    : `<div class="row"><button class="btn primary" data-next="1">Next board</button>${seatsBtn}</div>`;
  if (t.daily) go = Daily.resultButtons(t, go); /* feature: daily */
  if (t.whatIf && typeof PlayFrom !== 'undefined') go = PlayFrom.resultButtons(t, go); /* feature: playfrom */
  if (typeof Match8 !== 'undefined') go = Match8.resultButtons(t, go); /* feature: match8 */
  if (typeof Chal !== 'undefined') go = Chal.resultButtons(t, go); /* feature: challenge */
  // one compact panel: contract and result, tricks and score, then the buttons (it must fit the middle of a phone's table)
  return `<div class="banner result"><h2>${h.contract ? `${contractHTML(h.contract)} <span class="res">${resultText(h.contract, h.declTricks)}</span>` : 'Passed out'}</h2>
    <div>${h.contract ? `${h.declTricks} trick${h.declTricks === 1 ? '' : 's'} for declarer<br>` : ''}${label} <b class="sc">${sideScore > 0 ? '+' : ''}${sideScore}</b>${h.vs ? `<br>${vsText(h)}` : ''}</div>
    ${go}
    <div class="row sub"><button class="btn small" data-record="${i}">Hand record</button>${h.tricks && h.tricks.length ? `<button class="btn small" data-review="${i}" aria-label="Review the play">Review</button>` : ''}</div></div>`;
}
// a deal played again: N-S here against N-S on the board it repeats
const vsText = h => `Board ${h.vs.board} again: ${h.vs.imps ? `N-S ${h.vs.imps > 0 ? '+' : ''}${h.vs.imps} IMP${Math.abs(h.vs.imps) === 1 ? '' : 's'}` : 'no swing'}`;
// the host can move players between boards (not in a team match, where the rooms' seats make the teams)
const movesOK = t => !t.local && !t.match && isHost(t) && (t.phase === 'done' || t.phase === 'waiting');
// Phones: the contract and the trick count sit under your hand (the sidebar is out of sight there); a phone held
// sideways also shows the end-of-board panel there, in the room the bidding box leaves, rather than over the table.
const phoneInfo = window.matchMedia('(max-width: 560px), (orientation: landscape) and (max-height: 520px)');
const pinfoHTML = t => t.contract && t.phase !== 'auction' ? `<div class="pinfo"><p class="pc">${contractHTML(t.contract)}</p>${trickBoxHTML(t)}</div>` : '';
function renderPlayInfo(t, banner) { setHTML($('playInfo'), !phoneInfo.matches || t.masked ? '' : banner || pinfoHTML(t) + (typeof Match8 !== 'undefined' ? Match8.infoHTML(t) : '') /* feature: match8 */); }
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
const focusLost = () => { const a = document.activeElement; return !a || a === document.body || !a.isConnected || !!a.closest('.hidden'); }; // no layout read
const bidActive = () => !$('bidArea').classList.contains('hidden') && !$('bidArea').classList.contains('idle');
function renderBidBox() {
  const t = T, mine = mySeat(t);
  // While you sit in the auction the box stays in place (greyed out between your turns), so the page doesn't jump.
  const seated = bidSeated(t);
  const show = seated && turnSeat(t) === mine;
  const area = $('bidArea'), ae = document.activeElement;
  // the button that had the focus (keyboard users), to put it back after the box is redrawn
  let keep = ae && area.contains(ae) && ['level', 'strain', 'call', 'confirmcall', 'cancelcall'].find(k => ae.dataset[k] !== undefined);
  keep = keep ? `[data-${keep}="${ae.dataset[keep]}"]` : null;
  if (keep) bidFocus = keep;
  area.classList.toggle('hidden', !seated);
  area.classList.toggle('idle', !!seated && !show);
  if (!show) { selLevel = null; pendingCall = null; $('bbConfirm').classList.add('hidden'); }
  if (!seated) return;
  const legal = show ? legalCalls(t.dealer, t.auction) : [];
  const minLevel = [1, 2, 3, 4, 5, 6, 7].find(l => STRAINS.some(s => legal.includes(l + s)));
  if (selLevel && !STRAINS.some(s => legal.includes(selLevel + s))) selLevel = null;
  const hc = show && hint && hint.call && hint.key === hintKey(t) ? hint.call : null;
  $('bbLevels').innerHTML = [1, 2, 3, 4, 5, 6, 7].map(l => `<button class="bcard ${selLevel === l ? 'sel' : ''} ${hc && hc[0] === String(l) ? 'hint' : ''}" data-level="${l}" aria-pressed="${selLevel === l}" ${!minLevel || l < minLevel ? 'disabled' : ''}>${l}</button>`).join('');
  $('bbStrains').innerHTML = STRAINS.map(s => {
    const ok = selLevel && legal.includes(selLevel + s);
    return `<button class="bcard ${isRed(s) ? 'red' : ''} s-${s} ${ok && pendingCall === selLevel + s ? 'sel' : ''} ${hc && hc[1] === s && (!selLevel || selLevel === +hc[0]) ? 'hint' : ''}" data-strain="${s}" aria-label="${strainLabel(selLevel, s)}" ${ok ? '' : 'disabled'}>${SYM[s]}</button>`;
  }).join('');
  const ps = c => (pendingCall === c ? 'sel' : '') + (hc === c ? ' hint' : '');
  $('bbSpecial').innerHTML = `<button class="bcard pass ${ps('P')}" data-call="P" ${show ? '' : 'disabled'}>Pass</button><button class="bcard dbl ${ps('X')}" data-call="X" aria-label="X, double" ${legal.includes('X') ? '' : 'disabled'}>X</button><button class="bcard rdbl ${ps('XX')}" data-call="XX" aria-label="XX, redouble" ${legal.includes('XX') ? '' : 'disabled'}>XX</button>`;
  if (show && (bidFocus || kbdNav) && (keep || (kbdNav && focusLost() && !$('modalRoot').firstChild))) {
    const el = area.querySelector(bidFocus || '[data-level]:not(:disabled)'); // a11y25: the first turn too (the focus was lost when the home screen hid)
    (el && !el.disabled ? el : area.querySelector('[data-call="P"]')).focus({ preventScroll: true }); // e.g. a strain that is no longer open: Pass
  }
  if (!show) return;
  if (pendingCall && !legal.includes(pendingCall)) pendingCall = null;
  const cf = $('bbConfirm');
  cf.classList.toggle('hidden', !pendingCall);
  cf.innerHTML = pendingCall ? `<button class="btn primary" data-confirmcall="1"${bidValue(pendingCall) >= 0 ? ` aria-label="Bid ${callLabel(pendingCall)}"` : ''}>${pendingCall === 'P' ? 'Pass' : pendingCall === 'X' ? 'Double' : pendingCall === 'XX' ? 'Redouble' : 'Bid ' + callText(pendingCall)}</button><button class="btn" data-cancelcall="1">Cancel</button>` : '';
}
let sideSig = { a: '', c: '', r: '' }, ddVersion = 0;
function renderSide(force) {
  const t = T;
  const aSig = [t.id, t.board, t.phase, t.auction.length, t.contract ? contractText(t.contract) : '', completedTricks(t.play).length, !!t.masked].join('|');
  if (force || aSig !== sideSig.a) { sideSig.a = aSig; renderAuctionPane(t); }
  const lc = t.chat[t.chat.length - 1];
  const cSig = [t.id, t.chat.length, lc ? (lc.n || lc.ts) + lc.text : ''].join('|');
  if (force || cSig !== sideSig.c) { sideSig.c = cSig; renderChatPane(t); }
  const lh = t.history[t.history.length - 1];
  const rSig = [t.id, t.history.length, lh ? lh.board : 0, otherRoom ? otherRoom.history.length : 0, ddVersion, DD.failed].join('|');
  if (force || rSig !== sideSig.r) { sideSig.r = rSig; renderResultsPane(t); }
}
function renderAuctionPane(t) {
  if (t.masked) { $('pane-auction').innerHTML = '<p class="empty">In a team match, onlookers see each board once both rooms have played it.</p>'; return; }
  $('pane-auction').innerHTML = t.board ? (typeof Mini !== 'undefined' && Mini.on(t) ? '' /* feature: minibridge */ : auctionGridHTML(t)) + pinfoHTML(t) + (t.phase === 'auction' ? '<p class="note">Calls with a red outline are alerted; gold-outlined calls are explained. Tap any to read it.</p>' : '') + (typeof Match8 !== 'undefined' ? Match8.stripHTML(t) : '') /* feature: match8 */ : '<p class="empty">The auction appears here once the board is dealt.</p>';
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
  const sgn = v => (v > 0 ? '+' : '') + v;
  let head, rowsR, summary = '', note = 'Tap a board to see its hand record.';
  if (t.local) {
    // your table against a table of four robots playing the same deals, board by board, in IMPs
    head = '<th>Bd</th><th>You</th><th class="num">N-S</th><th>Robots</th><th class="num">N-S</th><th class="num">IMPs</th>';
    const res = c => c ? cShort(c.contract) + (c.contract ? ' ' + resultText(c.contract, c.declTricks) : '') : '';
    rowsR = t.history.map((h, i) => {
      const o = h.other; const im = o ? toImps(h.scoreNS - o.scoreNS) : null;
      if (im !== null) { imps += im; impN++; }
      return `<tr class="click" data-record="${i}" tabindex="0" aria-label="Board ${h.board}${h.replayOf ? `, board ${h.replayOf} dealt again` : ''}: hand record"><td>${h.board}${againMark(h)}</td><td>${res(h)}</td><td class="num">${h.scoreNS}</td><td>${o ? res(o) : ''}</td><td class="num">${o ? o.scoreNS : ''}</td><td class="num"><b>${im === null ? '' : im ? sgn(im) : '0'}</b></td></tr>`;
    }).reverse();
    note = 'IMPs against four robots playing the same deals. Tap a board to see its hand record.';
    if (typeof Mini !== 'undefined' && Mini.on(t)) note = Mini.resultsNote; /* feature: minibridge */
  } else if (t.match) {
    const other = otherRoom && otherRoom.history || [];
    const openNS = (bd) => (t.match.room === 'Open' ? t.history : other).find(h => h.board === bd);
    const closedNS = (bd) => (t.match.room === 'Open' ? other : t.history).find(h => h.board === bd);
    head = `<th>Bd</th><th>Open</th><th class="num">N-S</th><th>Closed</th><th class="num">N-S</th><th class="num">IMPs</th>`;
    const boards = [...new Set([...t.history, ...other].map(h => h.board))].sort((x, y) => y - x);
    let t1 = 0, t2 = 0;
    rowsR = boards.map(bd => {
      const o = openNS(bd), c = closedNS(bd);
      const im = o && c ? toImps(o.scoreNS - c.scoreNS) : null;
      if (im !== null) { if (im > 0) t1 += im; else t2 -= im; }
      const i = t.history.findIndex(h => h.board === bd);
      return `<tr ${i >= 0 ? `class="click" data-record="${i}" tabindex="0"` : ''}><td>${bd}</td><td>${o ? cShort(o.contract) + (o.contract ? ' ' + resultText(o.contract, o.declTricks) : '') : '…'}</td><td class="num">${o ? o.scoreNS : ''}</td><td>${c ? cShort(c.contract) + (c.contract ? ' ' + resultText(c.contract, c.declTricks) : '') : '…'}</td><td class="num">${c ? c.scoreNS : ''}</td><td class="num">${im === null ? '' : im > 0 ? im + ' T1' : im < 0 ? -im + ' T2' : '0'}</td></tr>`;
    });
    summary = `<div class="totals"><span>Team 1: ${t1} IMPs</span><span>Team 2: ${t2} IMPs</span></div><p class="note" style="margin:-4px 0 8px">Team 1 sits N-S in the Open room and E-W in the Closed room.</p>`;
    note = 'A board is scored once both rooms have finished it.';
  } else {
    head = '<th>Bd</th><th>Contract</th><th>Res</th><th class="num">N-S</th><th class="num">Par</th><th class="num">IMPs</th>';
    rowsR = t.history.map((h, i) => {
      const par = parFor(h);
      const im = par ? toImps(h.scoreNS - par.scoreNS) : null;
      if (im !== null) { imps += im; impN++; }
      return `<tr class="click" data-record="${i}" tabindex="0"><td>${h.board}${againMark(h)}</td><td>${cShort(h.contract)}</td><td>${h.contract ? resultText(h.contract, h.declTricks) : ''}</td><td class="num">${h.scoreNS}</td><td class="num">${par ? par.scoreNS : DD.failed ? '–' : '…'}</td><td class="num">${im === null ? '' : sgn(im)}</td></tr>`;
    }).reverse();
    if (impN) summary = `<p class="note" style="margin:-4px 0 8px">N-S ${sgn(imps)} IMPs against par over ${impN} board${impN === 1 ? '' : 's'}.</p>`;
    // each person over the boards they played (people may change seats between boards); E-W's sign is flipped
    const per = new Map();
    t.history.forEach(h => {
      const par = parFor(h); if (!par || !h.players) return;
      const im = toImps(h.scoreNS - par.scoreNS);
      for (const s of SEATS) {
        const p = h.players[s]; if (!p || p.kind !== 'human') continue;
        const e = per.get(p.id) || { name: p.name, imps: 0, n: 0 }; e.name = p.name;
        e.imps += sideOf(s) === 'NS' ? im : -im; e.n++; per.set(p.id, e);
      }
    });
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
  /* feature: perf */ // a board just finished: put its row at the top (and the new totals) rather than building the whole table again
  const L = resLast, k = L ? rows.length - L.rows.length : -1;
  if (L && L.table.parentNode === pane && L.head === head && L.post === post && k >= 0 && L.rows.every((r, i) => r === rows[k + i])) {
    if (k) L.table.rows[0].insertAdjacentHTML('afterend', rows.slice(0, k).join(''));
    if (pre !== L.pre) { while (L.table.previousSibling) L.table.previousSibling.remove(); L.table.insertAdjacentHTML('beforebegin', pre); }
  } else {
    pane.innerHTML = `${pre}<table class="reslist"><tr>${head}</tr>${rows.join('')}</table>${post}`;
  }
  resLast = { table: pane.querySelector(':scope > table.reslist:not(.people)'), head, pre, post, rows };
  if (!resLast.table) resLast = null;
  const pa = $('pbnAll'); if (pa) pa.onclick = () => downloadText(`bridge-${t.id}.pbn`, t.history.map(h => pbnBoard(h, t)).join('\n\n') + '\n');
}
let resLast = null; // the results table as last drawn (renderResultsPane)
const cShort = c => contractHTML(c, true);
// a deal played again: a small "=3" after the board number, the board it repeats
const againMark = h => h.replayOf ? `<span class="again" title="Board ${h.replayOf} dealt again">=${h.replayOf}</span>` : '';
function renderTop() {
  const t = T, mine = mySeat(t);
  setText($('tName'), t.daily ? Daily.title(t) : t.name); /* feature: daily */
  $('dailyLeave').classList.toggle('hidden', !t.daily); /* ux3: a direct way out of daily deals on phones, like the other practice screens */
  setText($('tCode'), t.local ? '' : (t.private ? 'Private, code ' : 'Code ') + t.id);
  $('lastTrickBtn').disabled = !(t.play && completedTricks(t.play).length);
  $('lastTrickBtn').classList.toggle('hidden', $('lastTrickBtn').disabled);
  const probe = { ...t, play: { ...t.play }, chat: [] };
  $('undoBtn').disabled = !(mine && !t.undoReq && (t.local || t.allowUndo !== false) && !t.challenge /* feature: challenge */ && doUndo(probe, mine) !== false && (t.phase === 'auction' || t.phase === 'play'));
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
  if (keep && (!document.activeElement || document.activeElement === document.body)) { const el = document.querySelector(keep); if (el) el.focus({ preventScroll: true }); }
  // a11y25: keyboard users whose focus was lost (the card they played, the home screen's button) get it back where the next
  // action is: a card to play, or Next board. Only after a key press, so mouse and touch users see no change.
  if (kbdNav && focusLost() && !$('modalRoot').firstChild && !T.masked) {
    const ts = turnSeat(T), legal = T.phase === 'play' && ts ? myLegal(T, ts) : [];
    const el = T.claim ? $('felt').querySelector('[data-claim="yes"]') : legal.length ? document.querySelector(`#tableView [data-play="${legal.includes(selCard) ? selCard : sortForHand(legal)[0]}"]`) : T.phase === 'done' ? $('tableView').querySelector('[data-next]') : null;
    if (el) el.focus({ preventScroll: true });
  }
  if (T.daily) Daily.onRender(T); /* feature: daily */
  if (T.challenge && typeof Chal !== 'undefined') Chal.onRender(T); /* feature: challenge */
  if (typeof Mini !== 'undefined') Mini.onRender(T); /* feature: minibridge */
  if (T.hands && T.phase === 'done' && SEATS.every(s => T.hands[s].every(c => c[0] !== '?'))) requestDD(T.hands, true, T.contract ? T.contract.strain : null);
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
  scheduleRobot();
  autoNext(T); savePractice();
  if (typeof Learn !== 'undefined') Learn.onRender(T); /* feature: learn (before Stats.note: marks aided boards) */
  if (typeof Stats !== 'undefined' && !T.whatIf) Stats.note(T); /* feature: stats; playfrom: what-if boards aren't kept */
  if (typeof Skip !== 'undefined') Skip.render(T); /* feature: skip */
  if (typeof LeadTrainer !== 'undefined') LeadTrainer.render(T); /* feature: leadtrainer */
}

// a11y25: what changed at the table, for screen readers (#srLive, a polite live region in index.html): each call, each card,
// who won the trick, the contract and the result. Changes in one short burst (a robot's call and the next turn) are joined
// into one message, so a fast robot doesn't cut its own words off. A reload or a new table says nothing about the past.
const srSay = { key: '', calls: 0, cards: 0, phase: '', q: [], timer: 0 };
function srAnnounce(t) {
  const el = $('srLive'); if (!el || !t) return;
  const key = t.id + ':' + t.board, nCards = t.play ? t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0) : 0, mine = mySeat(t);
  const who = s => s === mine ? 'You' : SEAT_NAME[s];
  const fresh = srSay.key !== key, first = !srSay.key || srSay.tid !== t.id;
  srSay.tid = t.id;
  if (first || t.masked) { Object.assign(srSay, { key, calls: t.auction.length, cards: nCards, phase: t.phase }); return; }
  const say = [];
  if (fresh) { srSay.calls = 0; srSay.cards = 0; srSay.phase = ''; if (t.board && t.phase !== 'waiting') say.push(`Board ${t.board}. Dealer ${SEAT_NAME[t.dealer]}, ${vulText(t.vul)}.`); }
  if (t.auction.length < srSay.calls) srSay.calls = t.auction.length; // undone
  for (const a of t.auction.slice(srSay.calls)) say.push(`${who(a.by)}: ${callWords(a.call)}.`);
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
    if (h && h.contract) { const sc = !mine ? h.scoreNS : sideOf(mine) === 'NS' ? h.scoreNS : -h.scoreNS; say.push(`${contractWords(h.contract)}: ${h.declTricks} tricks for declarer. ${mine ? 'Your side' : 'North-South'} ${sc > 0 ? '+' : ''}${sc}.`); }
  }
  Object.assign(srSay, { key, calls: t.auction.length, cards: nCards, phase: t.phase });
  srQueue(say);
}
// At most one write a second (robots at Fast play a card every ~255 ms): what comes meanwhile is joined into the next message.
function srQueue(say) {
  const el = $('srLive'); if (!el || !say.length) return;
  srSay.q.push(...say); clearTimeout(srSay.timer);
  const wait = Math.max(150, 1000 - (Date.now() - (srSay.last || 0)));
  srSay.timer = setTimeout(() => { const m = srSay.q.join(' '); srSay.q = []; srSay.last = Date.now(); el.textContent = m === el.textContent ? m + '\u00a0' : m; }, wait); // the same words again still change the text
}
