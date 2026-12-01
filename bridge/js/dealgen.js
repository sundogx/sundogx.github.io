// ===== Deal setup (feature: dealgen) =====
// A deal generator with constraints for all four hands, like BBO's "Deal source" and the Dealer program: for each
// seat a high-card point range, suit length ranges, a shape and cards it must hold; N-S points together and the
// best fit of each side; "rotate 180 degrees at random". Practice boards are then dealt at random among the deals
// that fit (Options > Deals in practice > My deal setup), and the same setup can be saved under a name or written
// to a PBN file to play elsewhere. The screen shows how often a random deal fits and a sample deal with the robots'
// auction. The pure part (parsing, checking, dealing, PBN) is at the top and Node can require it; the page part is
// at the bottom. Loaded after js/deals.js and js/explorer.js, before app.js; uses their helpers at run time.
if (typeof module !== 'undefined' && typeof SEATS === 'undefined') Object.assign(globalThis, require('./engine.js'));

const DG_SHAPES = [['any', 'Any shape'], ['bal', 'Balanced'], ['semi', 'Semi-balanced'], ['unbal', 'Unbalanced'],
  ['six', 'A 6+ card suit'], ['seven', 'A 7+ card suit'], ['two55', 'Two 5+ card suits'], ['three', '4-4-4-1 or 5-4-4-0']];
const DG_SHAPE_WORD = { bal: 'balanced', semi: 'semi-balanced', unbal: 'unbalanced', six: 'a 6+ card suit', seven: 'a 7+ card suit', two55: 'two 5+ card suits', three: '4-4-4-1 or 5-4-4-0' };
// ls: the four suit lengths, longest first
const DG_SHAPE_OK = {
  any: () => true,
  bal: ls => ls[3] >= 2 && ls[0] <= 5 && !(ls[0] === 5 && ls[1] === 4), // 4333, 4432, 5332
  semi: ls => ls[3] >= 2 && ls[0] <= 6, // also 5422 and 6322
  unbal: ls => !(ls[3] >= 2 && ls[0] <= 5 && !(ls[0] === 5 && ls[1] === 4)),
  six: ls => ls[0] >= 6,
  seven: ls => ls[0] >= 7,
  two55: ls => ls[1] >= 5,
  three: ls => ls[2] >= 4,
};
const DG_SEATS_SHOWN = ['S', 'N', 'W', 'E']; // you and partner first
const dgRank = r => (r === 'T' ? '10' : r);

function dgSeatBlank() { return { hcp: [0, 37], len: { S: [0, 13], H: [0, 13], D: [0, 13], C: [0, 13] }, shape: 'any', cards: '' }; }
function dgBlank() { return { seats: { N: dgSeatBlank(), E: dgSeatBlank(), S: dgSeatBlank(), W: dgSeatBlank() }, ns: [0, 40], nsFit: 0, ewFit: 0, rotate: false }; }
// a stored or hand-made spec with every field present and in range (unknown fields dropped)
function dgNormalize(x) {
  const s = dgBlank();
  if (!x || typeof x !== 'object') return s;
  const rng = (v, lo, hi, d) => Array.isArray(v) && v.length === 2 ? v.map((n, i) => { n = Math.round(+n); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d[i]; }) : d.slice();
  for (const seat of SEATS) {
    const a = x.seats && x.seats[seat]; if (!a) continue;
    const b = s.seats[seat];
    b.hcp = rng(a.hcp, 0, 37, b.hcp);
    for (const su of SUITS) b.len[su] = rng(a.len && a.len[su], 0, 13, b.len[su]);
    b.shape = DG_SHAPE_OK[a.shape] ? a.shape : 'any';
    b.cards = typeof a.cards === 'string' ? a.cards.slice(0, 60) : '';
  }
  s.ns = rng(x.ns, 0, 40, s.ns);
  s.nsFit = [0, 8, 9, 10, 11].includes(+x.nsFit) ? +x.nsFit : 0;
  s.ewFit = [0, 8, 9, 10, 11].includes(+x.ewFit) ? +x.ewFit : 0;
  s.rotate = !!x.rotate;
  return s;
}

// Cards a seat must hold, from "AK2 Q - -" (four groups, spades first, a dash for none), "AK2.Q.." or with suit
// letters or symbols ("S AK2 H Q", "♠AK2 ♥Q"). Fewer than 13 cards is the point. -> { cards } or { error }
function dgParseCards(str) {
  let s = String(str || '').trim().toUpperCase().replace(/10/g, 'T').replace(/♠/g, ' S ').replace(/♥/g, ' H ').replace(/♦/g, ' D ').replace(/♣/g, ' C ');
  if (!s) return { cards: [] };
  let groups;
  if (/[SHDC]/.test(s)) {
    const m = { S: '', H: '', D: '', C: '' }; let cur = null;
    for (const ch of s.replace(/[:,.;]/g, ' ')) {
      if ('SHDC'.includes(ch)) cur = ch;
      else if (/[AKQJT2-9X]/.test(ch)) { if (!cur) return { error: 'Put a suit letter before each suit.' }; m[cur] += ch; }
      else if (!/[\s\-—]/.test(ch)) return { error: `"${ch}" isn't a card.` };
    }
    groups = SUITS.map(x => m[x]);
  } else {
    groups = s.split(/\s*[\s.,/|]\s*/).map(g => (g === '-' || g === '—' ? '' : g));
    if (/\./.test(s)) groups = s.split('.').map(g => g.trim().replace(/^[-—]$/, ''));
    if (groups.length !== 4) return { error: 'Give four suits, spades first (a dash for none), or use suit letters: S AK H Q.' };
  }
  const cards = [];
  for (let i = 0; i < 4; i++) for (const r of groups[i].replace(/[\s\-—]/g, '')) {
    if (r === 'X') return { error: 'Name each card (no x for a small card): the generator fills in the rest.' };
    if (!RANKS.includes(r)) return { error: `"${r}" isn't a card rank.` };
    const c = SUITS[i] + r;
    if (cards.includes(c)) return { error: `${SYM[SUITS[i]]}${dgRank(r)} is there twice.` };
    cards.push(c);
  }
  if (cards.length > 13) return { error: `That is ${cards.length} cards; a hand has 13.` };
  return { cards: sortHand(cards) };
}

const DG_HCP = c => Math.max(0, RANKS.indexOf(c[1]) - 8); // J 1, Q 2, K 3, A 4
// Checks a spec and turns it into what the dealer loop needs. -> { errors: [...] } or { errors: [], plan }
function dgCompile(spec) {
  const errors = [], fixed = {}, owner = {};
  for (const seat of SEATS) {
    const a = spec.seats[seat], nm = SEAT_NAME[seat];
    const p = dgParseCards(a.cards);
    if (p.error) { errors.push(`${nm}'s cards: ${p.error}`); fixed[seat] = []; continue; }
    fixed[seat] = p.cards;
    for (const c of p.cards) {
      if (owner[c]) errors.push(`${SYM[c[0]]}${dgRank(c[1])} is given to both ${SEAT_NAME[owner[c]]} and ${nm}.`);
      owner[c] = seat;
    }
    if (a.hcp[0] > a.hcp[1]) errors.push(`${nm}: the lowest points are above the highest.`);
    let lo = 0, hi = 0;
    for (const su of SUITS) {
      const [l, h] = a.len[su];
      if (l > h) errors.push(`${nm}: the ${SYM[su]} length's lowest is above its highest.`);
      lo += l; hi += h;
      const n = p.cards.filter(c => c[0] === su).length;
      if (n > h) errors.push(`${nm} is given ${n} ${SYM[su]} but may hold at most ${h}.`);
    }
    if (lo > 13) errors.push(`${nm}: the shortest suit lengths add up to ${lo}, more than 13.`);
    if (hi < 13) errors.push(`${nm}: the longest suit lengths add up to ${hi}, less than 13.`);
    const ph = p.cards.reduce((t, c) => t + DG_HCP(c), 0);
    if (ph > a.hcp[1]) errors.push(`${nm}'s given cards have ${ph} HCP, more than the ${a.hcp[1]} allowed.`);
  }
  if (spec.ns[0] > spec.ns[1]) errors.push('N-S together: the lowest points are above the highest.');
  if (errors.length) return { errors };
  // card c as a number: suit index * 13 + rank index (0 = deuce)
  const num = c => SUITS.indexOf(c[0]) * 13 + RANKS.indexOf(c[1]);
  const rest = [];
  for (let i = 0; i < 52; i++) if (!owner[SUITS[(i / 13) | 0] + RANKS[i % 13]]) rest.push(i);
  const seats = SEATS.map(seat => {
    const a = spec.seats[seat], fx = fixed[seat].map(num), L = [0, 0, 0, 0];
    let h = 0; for (const n of fx) { L[(n / 13) | 0]++; h += Math.max(0, n % 13 - 8); }
    const free = SUITS.every(su => a.len[su][0] === 0 && a.len[su][1] === 13) && a.shape === 'any' && a.hcp[0] === 0 && a.hcp[1] === 37;
    return { seat, fx, fxL: L, fxH: h, need: 13 - fx.length, hcp: a.hcp, len: SUITS.map(su => a.len[su]), shape: DG_SHAPE_OK[a.shape], free };
  });
  return { errors: [], plan: { rest, seats, ns: spec.ns, nsFit: spec.nsFit, ewFit: spec.ewFit, rotate: spec.rotate,
    sideFree: spec.ns[0] === 0 && spec.ns[1] === 40 && !spec.nsFit && !spec.ewFit } };
}

// One try: shuffles the free cards into the hands and checks them. -> hands as card numbers, or null
function dgTry(plan, rand, deck, out) {
  for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const x = deck[i]; deck[i] = deck[j]; deck[j] = x; }
  let k = 0;
  const H = out.H, L = out.L;
  for (let si = 0; si < 4; si++) {
    const p = plan.seats[si], l = L[si];
    l[0] = p.fxL[0]; l[1] = p.fxL[1]; l[2] = p.fxL[2]; l[3] = p.fxL[3];
    let h = p.fxH;
    for (let n = 0; n < p.need; n++) { const c = deck[k + n]; l[(c / 13) | 0]++; const r = c % 13; if (r > 8) h += r - 8; }
    out.start[si] = k; k += p.need;
    H[si] = h;
    if (p.free) continue;
    if (h < p.hcp[0] || h > p.hcp[1]) return false;
    for (let s = 0; s < 4; s++) if (l[s] < p.len[s][0] || l[s] > p.len[s][1]) return false;
    if (p.shape !== DG_SHAPE_OK.any && !p.shape(l.slice().sort((a, b) => b - a))) return false;
  }
  if (plan.sideFree) return true;
  const ns = H[0] + H[2]; // SEATS order N E S W
  if (ns < plan.ns[0] || ns > plan.ns[1]) return false;
  const fit = (a, b) => Math.max(L[a][0] + L[b][0], L[a][1] + L[b][1], L[a][2] + L[b][2], L[a][3] + L[b][3]);
  if (plan.nsFit && fit(0, 2) < plan.nsFit) return false;
  if (plan.ewFit && fit(1, 3) < plan.ewFit) return false;
  return true;
}
function dgHands(plan, deck, out, rand) {
  const card = n => SUITS[(n / 13) | 0] + RANKS[n % 13];
  const h = {};
  plan.seats.forEach((p, si) => { h[p.seat] = sortHand(p.fx.map(card).concat(Array.from(deck.slice(out.start[si], out.start[si] + p.need), card))); });
  if (plan.rotate && rand() < 0.5) return { N: h.S, E: h.W, S: h.N, W: h.E };
  return h;
}
// Deals until a deal fits, for at most ms milliseconds (and maxTries tries).
// -> { hands, tries } | { hands: null, tries } | { errors }
function dgFind(spec, { ms = 250, maxTries = Infinity, rand = Math.random, plan } = {}) {
  if (!plan) { const c = dgCompile(spec); if (c.errors.length) return { errors: c.errors }; plan = c.plan; }
  const deck = Int8Array.from(plan.rest), out = { H: [0, 0, 0, 0], L: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], start: [0, 0, 0, 0] };
  const end = Date.now() + ms;
  for (let n = 1; n <= maxTries; n++) {
    if (dgTry(plan, rand, deck, out)) return { hands: dgHands(plan, deck, out, rand), tries: n };
    if ((n & 1023) === 0 && Date.now() > end) return { hands: null, tries: n };
  }
  return { hands: null, tries: maxTries };
}
// How often a random deal fits: { tries, hits } over about ms milliseconds, or { errors }
function dgEstimate(spec, ms = 200, rand = Math.random) {
  const c = dgCompile(spec); if (c.errors.length) return { errors: c.errors };
  const plan = c.plan, deck = Int8Array.from(plan.rest), out = { H: [0, 0, 0, 0], L: [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]], start: [0, 0, 0, 0] };
  const end = Date.now() + ms; let tries = 0, hits = 0;
  do { for (let i = 0; i < 1024; i++) { tries++; if (dgTry(plan, rand, deck, out)) hits++; } } while (Date.now() < end && tries < 4e6);
  return { tries, hits };
}

// A short line for a seat's constraints: "15-17 HCP, balanced, ♠5+" (plain text; '' when anything goes)
function dgSeatText(a) {
  const r = (x, max) => x[0] === x[1] ? `${x[0]}` : x[1] === max ? `${x[0]}+` : x[0] === 0 ? `0-${x[1]}` : `${x[0]}-${x[1]}`;
  const parts = [];
  if (a.hcp[0] > 0 || a.hcp[1] < 37) parts.push(`${r(a.hcp, 37)} HCP`);
  if (a.shape !== 'any') parts.push(DG_SHAPE_WORD[a.shape]);
  for (const su of SUITS) if (a.len[su][0] > 0 || a.len[su][1] < 13) parts.push(`${SYM[su]}${r(a.len[su], 13)}`);
  const p = dgParseCards(a.cards);
  if (p.cards && p.cards.length) parts.push('holds ' + SUITS.map(su => { const cs = p.cards.filter(c => c[0] === su); return cs.length ? SYM[su] + cs.map(c => dgRank(c[1])).join('') : ''; }).filter(Boolean).join(' '));
  return parts.join(', ');
}

// today's local date, e.g. 2026.11.28 (the PBN Date tag) or 2026-11-28 (the file name)
function dgDate(sep) { const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join(sep); }
// Boards in PBN: [{ board, dealer, vul, hands }] -> text
function dgPBN(boards, event = 'Deal setup') {
  const pv = { None: 'None', NS: 'NS', EW: 'EW', Both: 'All' };
  const hand = cs => SUITS.map(su => cs.filter(c => c[0] === su).map(c => c[1]).join('')).join('.');
  const date = dgDate('.');
  return '% PBN 2.1\n% Made by the Bridge app\'s deal setup\n\n' + boards.map(b => [
    `[Event "${event.replace(/["\\]/g, '')}"]`, '[Site ""]', `[Date "${date}"]`, `[Board "${b.board}"]`,
    `[Dealer "${b.dealer}"]`, `[Vulnerable "${pv[b.vul]}"]`, `[Deal "N:${['N', 'E', 'S', 'W'].map(s => hand(b.hands[s])).join(' ')}"]`,
  ].join('\n')).join('\n\n') + '\n';
}
// up to n boards numbered from 1 with their usual dealer and vulnerability, within msTotal milliseconds in all;
// stops at the first board that doesn't turn up in the time left
function dgBoards(spec, n, msTotal = 1500, rand = Math.random) {
  const c = dgCompile(spec); if (c.errors.length) return { errors: c.errors };
  const boards = [], end = Date.now() + msTotal;
  for (let b = 1; b <= n; b++) {
    const left = end - Date.now(); if (left <= 0) break;
    const r = dgFind(spec, { ms: left, rand, plan: c.plan });
    if (!r.hands) break;
    boards.push({ board: b, dealer: boardDealer(b), vul: boardVul(b), hands: r.hands });
  }
  return { boards };
}

// Ready-made setups (the "Start from" menu). Each changes a blank spec.
const DG_PRESETS = [
  ['nt', 'You open 1NT (15-17)', s => { Object.assign(s.seats.S, { hcp: [15, 17], shape: 'bal' }); }],
  ['ntresp', 'Partner opens 1NT, you respond', s => { Object.assign(s.seats.N, { hcp: [15, 17], shape: 'bal' }); Object.assign(s.seats.S, { hcp: [0, 15] }); }],
  ['twoc', 'You hold a strong 2♣ hand (22+)', s => { s.seats.S.hcp = [22, 37]; }],
  ['weak2', 'You open a weak 2♥', s => { s.seats.S.hcp = [5, 10]; s.seats.S.len.H = [6, 6]; s.seats.S.len.S = [0, 3]; }],
  ['j2nt', 'Major fit: partner opens 1♠, you hold 4 trumps and game values', s => { Object.assign(s.seats.N, { hcp: [12, 17] }); s.seats.N.len.S = [5, 6]; s.seats.S.hcp = [13, 17]; s.seats.S.len.S = [4, 5]; }],
  ['game', 'Game deals (N-S 25-30)', s => { s.ns = [25, 30]; }],
  ['slam', 'Slam zone (N-S 31-36, an 8-card fit)', s => { s.ns = [31, 36]; s.nsFit = 8; }],
  ['compete', 'Both sides compete (17-23 each, both have a fit)', s => { s.ns = [17, 23]; s.nsFit = 8; s.ewFit = 8; }],
  ['interf', 'They overcall your 1NT (West has a 5+ card suit)', s => { Object.assign(s.seats.S, { hcp: [15, 17], shape: 'bal' }); Object.assign(s.seats.W, { hcp: [8, 16], shape: 'unbal' }); }],
  ['preempt', 'West preempts (a 7-card suit, 5-10)', s => { Object.assign(s.seats.W, { hcp: [5, 10], shape: 'seven' }); }],
  ['two', 'You hold a two-suiter (5-5, 8-16)', s => { Object.assign(s.seats.S, { hcp: [8, 16], shape: 'two55' }); }],
  ['defend', 'Defend their game (E-W 25+)', s => { s.ns = [0, 15]; }],
];
function dgPreset(key) { const p = DG_PRESETS.find(x => x[0] === key); const s = dgBlank(); if (p) p[2](s); return s; }

// ---------- the page ----------
const DG = { spec: dgBlank(), saved: {}, sample: null, sampleBoard: 0, fromTable: false, timer: null };
function dgLoad() {
  try { const x = JSON.parse(localStorage.getItem('bridge-dealgen') || 'null'); if (x) { DG.spec = dgNormalize(x.spec); for (const [k, v] of Object.entries(x.saved || {})) DG.saved[String(k).slice(0, 40)] = dgNormalize(v); } } catch (e) { }
}
function dgSave() { try { localStorage.setItem('bridge-dealgen', JSON.stringify({ spec: DG.spec, saved: DG.saved })); } catch (e) { } }
try { if (typeof window !== 'undefined' && typeof localStorage !== 'undefined') dgLoad(); } catch (e) { } // stab4: storage blocked threw at load (typeof reads the getter) and the rest of this file never ran

// Practice boards with Options > "Deals in practice" set to "My deal setup" (deals.js's practiceDeal, extended
// here; table.js calls practiceDeal(t) for every new practice board)
const DG_PRACTICE_MS = 100; // a practice board waits for this at most (the other deal types: 80 ms)
function dgPracticeDeal() {
  const r = dgFind(DG.spec, { ms: DG_PRACTICE_MS });
  if (r.hands) return r.hands;
  if (typeof toast === 'function') toast(r.errors ? 'Your deal setup has a mistake (Deal setup shows it), so this deal is random' : 'No deal fitting your deal setup turned up in time, so this one is random');
  return null;
}
if (typeof practiceDeal === 'function' && typeof window !== 'undefined') {
  const base = practiceDeal;
  practiceDeal = function (t, kind = Prefs.deals, budget) { return kind === 'gen' ? dgPracticeDeal(t) : base(t, kind, budget); }; // eslint-disable-line no-func-assign
  if (typeof DEAL_TYPES !== 'undefined' && !DEAL_TYPES.some(x => x[0] === 'gen')) DEAL_TYPES.push(['gen', 'My deal setup']);
}
// the app closes the explorer's screens when a table or the home page opens; close this one too
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); dgHide(); }; // eslint-disable-line no-func-assign
}

const dgEl = id => document.getElementById(id);
const dgEsc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const dgSym = s => dgEsc(s).replace(/[♠♥♦♣]/g, x => x === '♥' || x === '♦' ? `<span class="red">${x}</span>` : x);
const dgSuitHTML = su => `<span class="${su === 'H' || su === 'D' ? 'red ' : ''}s-${su}">${SYM[su]}</span>`;
const dgSeatLabel = { S: 'South (you)', N: 'North (partner)', W: 'West', E: 'East' };

function dgBuild() {
  if (dgEl('dealGen')) return;
  const sec = document.createElement('section');
  sec.id = 'dealGen'; sec.className = 'hidden';
  const num = (f, v, min, max) => `<input type="number" inputmode="numeric" min="${min}" max="${max}" data-f="${f}" value="${v}" aria-label="${f}">`;
  const seatHTML = seat => `<details class="dg-seat" data-seat="${seat}" open><summary><b>${dgSeatLabel[seat]}</b> <span class="note dg-sum" data-sum="${seat}"></span></summary>
    <div class="dg-line"><span class="dg-lab">HCP</span>${num('hlo', 0, 0, 37)}<span>to</span>${num('hhi', 37, 0, 37)}
    <select data-f="shape" aria-label="${SEAT_NAME[seat]}'s shape">${DG_SHAPES.map(([k, l]) => `<option value="${k}">${l}</option>`).join('')}</select></div>
    <div class="dg-lens">${SUITS.map(su => `<span class="dg-len"><span class="dg-lab">${dgSuitHTML(su)}</span>${num('l' + su, 0, 0, 13)}<span>to</span>${num('h' + su, 13, 0, 13)}</span>`).join('')}</div>
    <input type="text" class="dg-cards" data-f="cards" maxlength="60" autocomplete="off" spellcheck="false" placeholder="Cards it holds, e.g. AK - Q -" aria-label="Cards ${SEAT_NAME[seat]} must hold"></details>`;
  const fitSel = (f, lab) => `<label class="row dg-fit">${lab} <select data-f="${f}">${[[0, 'any'], [8, '8+'], [9, '9+'], [10, '10+'], [11, '11+']].map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>`;
  sec.innerHTML = `<div class="topbar"><span class="tt">Deal setup</span><button class="btn small" id="dgLeave">Leave</button></div>
    <div class="dg-wrap"><div class="dg-main">
      <p class="note">Say what each hand holds. Practice boards are then dealt at random among the deals that fit. Blank fields mean anything goes.</p>
      <div class="row dg-top"><select id="dgPreset" aria-label="Start from a ready-made setup"><option value="">Start from…</option>${DG_PRESETS.map(([k, l]) => `<option value="${k}">${dgEsc(l)}</option>`).join('')}</select>
        <select id="dgSaved" aria-label="Your saved setups"></select><button class="btn small" id="dgSaveAs">Save as…</button><button class="btn small hidden" id="dgDelete">Delete</button><button class="btn small" id="dgClear">Clear</button></div>
      <div class="dg-seats">${DG_SEATS_SHOWN.map(seatHTML).join('')}</div>
      <div class="dg-both"><div class="dg-line"><span class="dg-lab2">N-S together</span>${num('nlo', 0, 0, 40)}<span>to</span>${num('nhi', 40, 0, 40)}<span>HCP</span></div>
        <div class="row" style="gap:12px">${fitSel('nsFit', 'N-S best fit')}${fitSel('ewFit', 'E-W best fit')}</div>
        <label class="row dg-rot"><input type="checkbox" data-f="rotate"> <span>Turn the deal round at random <span class="note">(half the time North gets the hand set for South, and East the hand set for West, so you see both sides of it)</span></span></label></div>
      <p id="dgStatus" class="dg-status" role="status" aria-live="polite"></p>
      <div class="row dg-acts"><button class="btn primary" id="dgPlay">Play these deals</button>
        <span class="row dg-pbn"><select id="dgCount" aria-label="How many boards">${[4, 8, 16, 32].map(n => `<option value="${n}" ${n === 16 ? 'selected' : ''}>${n} boards</option>`).join('')}</select><button class="btn" id="dgPBN">Download PBN</button></span></div>
      <p class="note" id="dgPlayNote"></p>
    </div>
    <div class="dg-side"><div class="row dg-sh"><h3>Sample deal</h3><button class="btn small" id="dgAnother">Another</button></div><div id="dgSample"></div></div></div>`;
  dgEl('home').after(sec);
  sec.addEventListener('input', dgOnInput);
  sec.addEventListener('change', dgOnInput);
  sec.addEventListener('click', dgOnClick);
}
// spec -> the form
function dgFill() {
  const s = DG.spec, sec = dgEl('dealGen');
  const wide = window.matchMedia('(min-width: 761px)').matches; /* feature: perf: window.innerWidth here forced a layout between the form's writes */
  for (const seat of SEATS) {
    const d = sec.querySelector(`.dg-seat[data-seat="${seat}"]`), a = s.seats[seat], f = k => d.querySelector(`[data-f="${k}"]`);
    f('hlo').value = a.hcp[0]; f('hhi').value = a.hcp[1]; f('shape').value = a.shape; f('cards').value = a.cards;
    for (const su of SUITS) { f('l' + su).value = a.len[su][0]; f('h' + su).value = a.len[su][1]; }
    // phones: the opponents' panels start closed unless something is set for them
    d.open = wide || seat === 'S' || seat === 'N' || !!dgSeatText(a);
  }
  const g = k => sec.querySelector(`.dg-both [data-f="${k}"]`);
  g('nlo').value = s.ns[0]; g('nhi').value = s.ns[1]; g('nsFit').value = s.nsFit; g('ewFit').value = s.ewFit; g('rotate').checked = s.rotate;
  dgSavedMenu();
}
function dgSavedMenu(sel = '') {
  const names = Object.keys(DG.saved).sort();
  dgEl('dgSaved').innerHTML = `<option value="">${names.length ? 'Your setups…' : 'No saved setups'}</option>` + names.map(n => `<option value="${dgEsc(n)}" ${n === sel ? 'selected' : ''}>${dgEsc(n)}</option>`).join('');
  dgEl('dgSaved').disabled = !names.length;
  dgEl('dgDelete').classList.toggle('hidden', !sel);
}
function dgOnInput(e) {
  const el = e.target, f = el.dataset && el.dataset.f;
  if (!f) return;
  const box = el.closest('.dg-seat'), s = DG.spec;
  const n = (d, lo, hi) => { if (el.value === '') return d; const v = Math.round(+el.value); return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d; };
  if (box) {
    const a = s.seats[box.dataset.seat];
    if (f === 'hlo') a.hcp[0] = n(0, 0, 37); else if (f === 'hhi') a.hcp[1] = n(37, 0, 37);
    else if (f === 'shape') a.shape = el.value;
    else if (f === 'cards') a.cards = el.value;
    else if (/^[lh][SHDC]$/.test(f)) a.len[f[1]][f[0] === 'l' ? 0 : 1] = n(f[0] === 'l' ? 0 : 13, 0, 13);
  } else if (f === 'nlo') s.ns[0] = n(0, 0, 40); else if (f === 'nhi') s.ns[1] = n(40, 0, 40);
  else if (f === 'nsFit' || f === 'ewFit') s[f] = +el.value;
  else if (f === 'rotate') s.rotate = el.checked;
  // a number field left blank or out of range shows its value once the field is left
  if (e.type === 'change' && el.type === 'number') { const v = { hlo: 0, hhi: 37, nlo: 0, nhi: 40 }; if (el.value === '' || +el.value !== Math.round(+el.value) || +el.value < +el.min || +el.value > +el.max) el.value = n(v[f] ?? (f[0] === 'l' ? 0 : 13), +el.min, +el.max); }
  dgSave();
  dgChanged(e.type === 'input' ? 350 : 0);
}
function dgChanged(delay) {
  dgSummaries();
  clearTimeout(DG.timer);
  DG.timer = setTimeout(() => { dgStatus(); DG.timer = setTimeout(dgNewSample, 0); }, delay); // two short tasks, not one long one
}
function dgSummaries() {
  for (const seat of SEATS) { const el = document.querySelector(`[data-sum="${seat}"]`); if (el) el.innerHTML = dgSym(dgSeatText(DG.spec.seats[seat]) || 'any hand'); }
}
const dgFmt = n => n.toLocaleString('en-US');
function dgStatus() {
  const EST_MS = 50, el = dgEl('dgStatus'), r = dgEstimate(DG.spec, EST_MS);
  el.classList.toggle('dg-err', !!r.errors || !r.hits);
  dgEl('dgPlay').disabled = !!r.errors; dgEl('dgPBN').disabled = !!r.errors || !r.hits;
  if (r.errors) { el.innerHTML = r.errors.slice(0, 3).map(dgSym).join('<br>'); DG.rate = 0; return; }
  DG.rate = r.hits / r.tries; DG.speed = r.tries / EST_MS; // tries a millisecond
  if (!r.hits) { el.textContent = `None of ${dgFmt(r.tries)} random deals fit. Loosen something, or practice boards will be random.`; return; }
  const one = r.tries / r.hits;
  const pct = DG.rate >= 0.1 ? Math.round(DG.rate * 100) + '%' : DG.rate >= 0.001 ? (DG.rate * 100).toFixed(1) + '%' : (DG.rate * 100).toFixed(3) + '%';
  const sure = 1 - Math.pow(1 - DG.rate, DG.speed * DG_PRACTICE_MS * 0.7); // chance a practice board finds one in time
  el.textContent = DG.rate >= 0.999 ? 'Every deal fits: nothing is set yet.' : `About 1 deal in ${dgFmt(Math.round(one))} fits (${pct}).` + (sure < 0.95 ? ' That is rare: some boards may come out random.' : '');
  if (sure < 0.95) el.classList.add('dg-err');
}
function dgNewSample() {
  const r = dgFind(DG.spec, { ms: 80 });
  DG.sampleBoard = DG.sampleBoard % 16 + 1;
  DG.sample = r.hands ? { board: DG.sampleBoard, dealer: boardDealer(DG.sampleBoard), vul: boardVul(DG.sampleBoard), hands: r.hands } : null;
  dgRenderSample(r.errors ? 'Fix the setup to see a deal.' : 'No deal fitting the setup turned up.');
}
// the robots bid the sample: what the robots at a practice table would do with these cards
function dgRobotAuction(d) {
  const auction = [];
  while (!auctionOver(auction) && auction.length < 60) {
    const seat = auctionTurn(d.dealer, auction);
    let r; try { r = botCall(d.hands[seat], seat, d.dealer, auction, d.vul); } catch (e) { r = { call: 'P' }; }
    auction.push({ call: r.call, by: seat, ...(r.alert ? { alert: r.alert } : {}) });
  }
  return auction;
}
function dgRenderSample(empty) {
  const el = dgEl('dgSample'), d = DG.sample;
  if (!d) { el.innerHTML = `<p class="note">${empty}</p>`; return; }
  const vulW = { None: 'nobody', NS: 'N-S', EW: 'E-W', Both: 'both sides' }[d.vul];
  const hand = s => `<div class="dg-h dg-${s}"><div class="dg-hn">${SEAT_NAME[s]}${s === d.dealer ? ' <span class="note">(dealer)</span>' : ''}</div>${bxHandHTML(d.hands[s])}</div>`;
  let auc = '';
  try {
    const a = dgRobotAuction(d), c = finalContract(a);
    auc = `<div class="dg-auc">${bxGridHTML(a, d.dealer, d.vul, false)}</div><p class="note">The robots bid it to <b>${c ? dgSym(contractText(c)) : 'a pass-out'}</b>. Tap a call to see what it means.</p>`;
  } catch (e) { auc = ''; }
  el.innerHTML = `<p class="note">Board ${d.board}: ${SEAT_NAME[d.dealer]} deals, ${vulW} vulnerable.</p><div class="dg-diag">${['N', 'W', 'E', 'S'].map(hand).join('')}</div>${auc}`;
}
function dgOnClick(e) {
  const b = e.target.closest('button, [data-alert]');
  if (!b) return;
  if (b.dataset.alert !== undefined && b.closest('#dgSample')) { if (dgEl('explainPop')) hideExplain(); else showExplain(b, b.dataset.alert); e.stopPropagation(); return; }
  if (b.id === 'dgLeave') dgLeave();
  else if (b.id === 'dgAnother') dgNewSample();
  else if (b.id === 'dgClear') { DG.spec = dgBlank(); dgEl('dgPreset').value = ''; dgFill(); dgSave(); dgChanged(0); }
  else if (b.id === 'dgSaveAs') {
    const cur = dgEl('dgSaved').value;
    const name = (prompt('Name for this setup', cur || '') || '').trim().slice(0, 40);
    if (!name) return;
    DG.saved[name] = dgNormalize(DG.spec); dgSave(); dgSavedMenu(name);
    if (typeof toast === 'function') toast(`Saved "${name}"`);
  } else if (b.id === 'dgDelete') {
    const name = dgEl('dgSaved').value; if (!name || !confirm(`Delete the setup "${name}"?`)) return;
    delete DG.saved[name]; dgSave(); dgSavedMenu();
  } else if (b.id === 'dgPlay') dgPlay();
  else if (b.id === 'dgPBN') dgDownload();
}
// the menus pick a setup at once
function dgOnMenu(e) {
  if (e.target.id === 'dgPreset' && e.target.value) { DG.spec = dgPreset(e.target.value); dgFill(); dgSave(); dgChanged(0); }
  else if (e.target.id === 'dgSaved') { const n = e.target.value; if (n && DG.saved[n]) { DG.spec = dgNormalize(DG.saved[n]); dgEl('dgPreset').value = ''; dgFill(); dgSavedMenu(n); dgSave(); dgChanged(0); } else dgSavedMenu(); }
}
function dgDownload() {
  const n = +dgEl('dgCount').value || 16;
  const r = dgBoards(DG.spec, n, 1500);
  if (r.errors) return;
  if (!r.boards.length) { toast('No deal fitting the setup turned up'); return; }
  downloadText(`deals-${dgDate('-')}.pbn`, dgPBN(r.boards, dgEl('dgSaved').value || 'Deal setup'));
  if (r.boards.length < n) toast(`Only ${r.boards.length} of ${n} boards turned up in time`);
}
// Practice with this setup: Options' "Deals in practice" becomes "My deal setup"; a practice board nobody has
// touched yet is dealt again (like Skip deal), any other starts with the next board
function dgPlay() {
  Prefs.deals = 'gen'; savePrefs();
  if (typeof T !== 'undefined' && T && !T.local) { dgLeave(); toast('Practice boards will use your deal setup'); return; } // an online table stays open
  dgHide();
  startPractice(false);
  if (T.phase === 'auction' && !T.auction.some(a => a.by === 'S')) {
    act(s => { if (s.phase !== 'auction') return false; sysMsg(s, `Board ${s.board} dealt again with your deal setup`); s.board -= 1; startBoard(s); });
  } else toast('Your deal setup starts with the next board');
}
function dgOpen() {
  dgBuild();
  if (typeof leaveModals === 'function') leaveModals();
  DG.fromTable = bxOpenScreen('dealGen');
  dgFill(); dgSummaries();
  const on = typeof Prefs !== 'undefined' && Prefs.deals === 'gen';
  dgEl('dgPlayNote').textContent = on ? 'Practice boards use this setup now (Options > Deals in practice).' : 'Play these deals makes practice boards use this setup (Options > Deals in practice > My deal setup).';
  dgChanged(0);
  const f = dgEl('dgPreset'); if (f) f.focus({ preventScroll: true });
}
function dgHide() {
  const el = typeof document !== 'undefined' && dgEl('dealGen');
  if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); clearTimeout(DG.timer); if (typeof hideExplain === 'function') hideExplain(); }
}
function dgLeave() { clearTimeout(DG.timer); bxCloseScreen('dealGen', DG.fromTable, 'dealGenBtn'); }

if (typeof document !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-dealgen]')) dgOpen(); });
  document.addEventListener('change', e => { if (e.target.id === 'dgPreset' || e.target.id === 'dgSaved') dgOnMenu(e); });
  // while the screen is open the table's keys (P for pass…) must not reach a table left open under it; Escape leaves
  window.addEventListener('keydown', e => {
    const el = dgEl('dealGen');
    if (!el || el.classList.contains('hidden') || (dgEl('modalRoot') && dgEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.key === 'Escape') { if (dgEl('explainPop')) hideExplain(); else dgLeave(); }
    else if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches('#dealGen .agrid [data-alert]')) { // as a tap on the call
      e.preventDefault(); if (dgEl('explainPop')) hideExplain(); else showExplain(e.target, e.target.dataset.alert);
    }
  }, true);
}

if (typeof module !== 'undefined') module.exports = { dgBlank, dgNormalize, dgParseCards, dgCompile, dgFind, dgEstimate, dgSeatText, dgPBN, dgBoards, dgPreset, DG_PRESETS, DG_SHAPE_OK };
