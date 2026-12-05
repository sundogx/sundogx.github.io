/* feature: handeval */
// ===== Hand evaluation practice: count the points, the losers and the shape, then open =====
// Funbridge's and BBO's lessons, Bridge Master's beginner sets and every club's first course drill this before any
// bidding: a hand is dealt and you answer, one by one, its high-card points, its losing tricks (losing-trick count),
// whether it is balanced, semi-balanced or unbalanced, its starting points (high cards plus length) and the robots'
// opening bid as dealer. Each answer is marked at once with the count behind it, and the hand's table fills in
// (points, losers and length points per suit). The counts are the ones the robots' system uses (js/bidding.js:
// evalHand, ltc; read-only), and the opening is botCall with describeCall's meaning, so what is taught is what the
// robots play. Which questions to ask is a toggle row; score, streak and per-question record are kept in
// localStorage (bridge-he); each answer counts towards Your progress (progLog 'eval').
// Own screen, built on first use; styles injected here, so the first page load carries none of this (loaded after
// the load event by index.html's perf15 loader). The pure helpers at the top run in Node (tests/handevaltest.js).

const HE_QS = [
  ['hcp', 'High-card points', 'HCP'],
  ['ltc', 'Losing tricks', 'Losers'],
  ['shape', 'Shape', 'Shape'],
  ['start', 'Starting points', 'Start'],
  ['open', 'Opening bid', 'Open'],
];
const HE_HON = { A: 4, K: 3, Q: 2, J: 1 };
const HE_SUITS = ['S', 'H', 'D', 'C'];
const HE_RANKS = 'AKQJT98765432';
const HE_SHAPE = { bal: 'Balanced', semi: 'Semi-balanced', unbal: 'Unbalanced' };
const HE_WORD = ['', 'first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth', 'eleventh', 'twelfth', 'thirteenth'];
const HE_SNAME = { S: 'spade', H: 'heart', D: 'diamond', C: 'club' };

// ---- pure helpers (tests/handevaltest.js) ----
// Everything the questions need about a hand: per suit its cards (high first), points, losers and length points;
// the totals; the shape pattern ("5-4-3-1") and its class.
function heFacts(cards) {
  const suits = HE_SUITS.map(s => {
    const rk = cards.filter(c => c[0] === s).map(c => c[1]).sort((a, b) => HE_RANKS.indexOf(a) - HE_RANKS.indexOf(b));
    const k = Math.min(3, rk.length);
    const top = ['A', 'K', 'Q'].slice(0, k).filter(r => rk.includes(r)).length; // as ltc() in js/bidding.js
    return { s, rk, len: rk.length, hcp: rk.reduce((n, r) => n + (HE_HON[r] || 0), 0), losers: k - top, lp: Math.max(0, rk.length - 4) };
  });
  const sh = suits.map(x => x.len).sort((a, b) => b - a);
  const bal = sh[3] >= 2 && sh[2] >= 3, semi = sh[3] >= 2 && sh[1] <= 4 && sh[0] <= 6; // as evalHand() in js/bidding.js
  const hcp = suits.reduce((n, x) => n + x.hcp, 0), lp = suits.reduce((n, x) => n + x.lp, 0);
  return { suits, hcp, losers: suits.reduce((n, x) => n + x.losers, 0), lp, start: hcp + lp, pattern: sh.join('-'), cls: bal ? 'bal' : semi ? 'semi' : 'unbal' };
}
const heRank = r => (r === 'T' ? '10' : r);
const heHold = x => x.rk.length ? x.rk.map(heRank).join(' ') : '–';
// the explanation of each answer, in plain text with suit symbols (the page colours ♥ ♦)
function heWhy(k, f) {
  const S = s => ({ S: '♠', H: '♥', D: '♦', C: '♣' }[s]);
  if (k === 'hcp') {
    const parts = f.suits.filter(x => x.hcp).map(x => `${S(x.s)} ${x.rk.filter(r => HE_HON[r]).map(heRank).join(' ')}: ${x.hcp}`);
    return `${parts.length ? parts.join(' + ') + ' = ' : ''}${f.hcp} (A 4, K 3, Q 2, J 1).`;
  }
  if (k === 'ltc') {
    return `${f.suits.map(x => `${S(x.s)} ${heHold({ rk: x.rk.slice(0, 3) })}: ${x.losers}`).join(', ')}, so ${f.losers} loser${f.losers === 1 ? '' : 's'}. Look at the top three cards of each suit; each missing A, K or Q is a loser (a doubleton counts only A and K, a singleton only the A).`;
  }
  if (k === 'shape') {
    const ord = f.suits.slice().sort((a, b) => b.len - a.len || HE_SUITS.indexOf(a.s) - HE_SUITS.indexOf(b.s));
    const why = f.cls === 'bal' ? 'no void, no singleton and at most one doubleton'
      : f.cls === 'semi' ? (f.pattern === '5-4-2-2' ? 'two doubletons beside a five-card suit' : 'a six-card suit and two doubletons')
        : f.suits.some(x => x.len === 0) ? 'a void' : f.suits.some(x => x.len === 1) ? 'a singleton' : f.suits.some(x => x.len >= 7) ? 'a seven-card suit' : 'two long suits';
    return `${f.pattern} (${ord.map(x => S(x.s) + x.len).join(' ')}): ${why}. Balanced is 4-3-3-3, 4-4-3-2 or 5-3-3-2; semi-balanced 5-4-2-2 or 6-3-2-2.`;
  }
  if (k === 'start') {
    const ex = f.suits.filter(x => x.lp).map(x => `${x.lp} for the ${x.lp === 1 ? HE_WORD[5] : HE_WORD[5] + (x.lp === 2 ? ' and ' + HE_WORD[6] : ' to ' + HE_WORD[4 + x.lp])} ${HE_SNAME[x.s]}`);
    return `${f.hcp} HCP${ex.length ? ' + ' + ex.join(' + ') : ' and no suit longer than four'} = ${f.start}. One point for each card over four in a suit.`;
  }
  return '';
}
// the robots' opening as dealer (South) at this vulnerability, with the system's meaning
function heOpening(cards, vul) {
  let call = 'P';
  try { call = botCall(cards, 'S', 'S', [], vul).call || 'P'; } catch (e) { call = 'P'; }
  let why = '';
  try { why = describeCall([{ by: 'S', call }], 0, vul) || ''; } catch (e) { why = ''; }
  return { call, why };
}
const heMeaning = (call, vul) => { try { return describeCall([{ by: 'S', call }], 0, vul) || ''; } catch (e) { return ''; } };
// a hand worth asking about: mostly 8-22 HCP (so opening is a real question), starting points within the pad (30)
function heDeal(rand = Math.random) {
  for (let i = 0; ; i++) {
    const cards = deal(rand).S, f = heFacts(cards);
    if (f.start > 30) continue;
    if (i < 60 && rand() < 0.75 && (f.hcp < 8 || f.hcp > 22)) continue;
    return cards;
  }
}
// the answer to question k, and whether a reply is right
function heAnswer(k, f, open) { return k === 'hcp' ? f.hcp : k === 'ltc' ? f.losers : k === 'start' ? f.start : k === 'shape' ? f.cls : open.call; }

// ---- the screen ----
const HE = {
  on: false, fromTable: false, cards: null, f: null, vul: 'None', open: null, qs: [], qi: 0, got: [], fb: '',
  ask: HE_QS.map(q => q[0]), rec: {}, best: 0, right: 0, n: 0, streak: 0, buf: '', bufT: 0, opLevel: '',
};
const heEl = id => document.getElementById(id);
const heEsc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const heTxt = s => heEsc(s).replace(/[♥♦]/g, x => `<span class="red s-${x === '♥' ? 'H' : 'D'}">${x}</span>`); // (s-X: the four-colour deck option, qa31)
const heSym = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${{ S: '♠', H: '♥', D: '♦', C: '♣' }[s]}</span>`;
const heCall = c => c === 'P' ? 'Pass' : `${c[0]}${c[1] === 'N' ? 'NT' : heSym(c[1])}`;
const heCallWord = c => c === 'P' ? 'Pass' : `${c[0]} ${c[1] === 'N' ? 'notrump' : { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' }[c[1]]}`;
const heVul = v => v === 'None' ? 'nobody vulnerable' : v === 'Both' ? 'both sides vulnerable' : v === 'NS' ? 'your side (N-S) vulnerable' : 'only the opponents (E-W) vulnerable';

function heLoad() {
  try {
    const s = JSON.parse(localStorage.getItem('bridge-he') || 'null');
    if (s && typeof s === 'object') {
      if (Array.isArray(s.ask)) { const a = HE_QS.map(q => q[0]).filter(k => s.ask.includes(k)); if (a.length) HE.ask = a; }
      if (s.rec && typeof s.rec === 'object') { // only [right, answered] pairs of whole numbers (review r30 F2: a corrupt entry read NaN% for good)
        HE.rec = {};
        for (const [k] of HE_QS) { const r = s.rec[k]; if (Array.isArray(r) && r.length === 2 && r.every(x => Number.isInteger(x) && x >= 0) && r[0] <= r[1]) HE.rec[k] = r; }
      }
      HE.best = s.best | 0;
    }
  } catch (e) { }
}
function heSave() { try { localStorage.setItem('bridge-he', JSON.stringify({ ask: HE.ask, rec: HE.rec, best: HE.best })); } catch (e) { } }

const HE_CSS = `#handEval{max-width:980px;margin:0 auto;padding:12px}
.he-wrap{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}.he-main{flex:1 1 380px;min-width:0}.he-side{flex:0 0 280px;min-width:0}
.he-ask{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0 8px;font-size:14px}
.he-ask .btn{min-height:32px;padding:4px 10px;font-size:13px}.he-ask .btn[aria-pressed=true]{background:var(--felt);color:#fff;border-color:var(--felt)}
.he-hand{border-collapse:collapse;margin:4px 0;font-size:20px;background:var(--panel);border:1px solid var(--line);border-radius:8px}
.he-hand th,.he-hand td{padding:3px 8px;text-align:left;border-bottom:1px solid var(--line)}.he-hand tr:last-child td,.he-hand tr:last-child th{border-bottom:0}
.he-hand thead th{font-size:12px;font-weight:600;color:var(--ink-soft);text-align:center}
.he-hand .rk{font-weight:600;letter-spacing:1px;min-width:9.5em;width:9.5em}.he-hand .n{font-size:15px;text-align:center;min-width:3.2em;width:3.2em;font-variant-numeric:tabular-nums;color:var(--ink-soft)}
.he-hand .red{color:#d32f2f}
.he-info{margin:6px 0;min-height:1.45em}
.he-q{border:1px solid var(--line);border-radius:8px;padding:8px 10px;background:var(--panel-2);min-height:380px;box-sizing:border-box}
.he-q h3{font-size:15px;margin:0 0 6px}.he-q p{margin:4px 0}
.he-fb{min-height:2.9em;line-height:1.45;margin:0 0 6px}.he-fb b.ok{color:#146c2e}.he-fb b.no{color:#b3261e}
.he-pad{display:grid;grid-template-columns:repeat(8,minmax(0,1fr));gap:6px;margin:6px 0}.he-pad .btn{min-height:40px;padding:4px 0;font-variant-numeric:tabular-nums}
.he-pad.c3{grid-template-columns:repeat(3,minmax(0,1fr))}.he-pad.c5{grid-template-columns:repeat(5,minmax(0,1fr))}.he-pad .wide{grid-column:1/-1}
.he-pad .red{color:#d32f2f}
.he-keys{font-size:12px;color:var(--ink-soft);margin:4px 0}
.he-done{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:8px 0}
.he-ans{padding-left:20px;margin:4px 0 8px}.he-ans li{margin:5px 0;line-height:1.4}.he-ans b.ok{color:#146c2e}.he-ans b.no{color:#b3261e}.he-ans .red{color:#d32f2f}
.he-side h3{font-size:14px;margin:8px 0 4px}
.he-rec{border-collapse:collapse;font-size:13px;width:100%}.he-rec th,.he-rec td{padding:2px 6px;text-align:left;border-bottom:1px solid var(--line)}.he-rec td{text-align:right;font-variant-numeric:tabular-nums}
@media (prefers-color-scheme:dark){.he-hand .red,.he-pad .red,.he-ans .red,.he-fb .red{color:#ff7a70}.he-fb b.ok,.he-ans b.ok{color:#5fcf85}.he-fb b.no,.he-ans b.no{color:#ff8a80}}
@media (max-width:640px){#handEval{padding:8px}#handEval .topbar{flex-wrap:wrap}.he-side{flex:1 1 100%}.he-hand{font-size:18px;width:100%}.he-hand .rk{width:auto;min-width:0}.he-hand th,.he-hand td{padding:3px 5px}}
@media (hover:none){.he-keys{display:none}.he-q{min-height:360px}}
.he-why{display:none}
@media (max-width:640px){.he-why{display:block;height:5.6em;overflow-y:auto;font-size:13px;line-height:1.4;margin:-2px 0 6px;color:var(--ink-soft)}.he-why .red{color:#d32f2f}.he-q{min-height:460px}}
@media (max-width:640px) and (hover:none){.he-q{min-height:440px}}
@media (max-width:640px) and (prefers-color-scheme:dark){.he-why .red{color:#ff7a70}}
@media (orientation:landscape) and (max-height:520px){#handEval{padding:8px 12px}.he-side{flex:1 1 100%}.he-main{display:grid;grid-template-columns:auto minmax(0,1fr);grid-template-rows:auto auto auto 1fr;column-gap:12px;align-items:start}.he-ask{grid-column:1/-1;margin:0 0 6px}#heHand{grid-column:1;grid-row:2;position:sticky;top:6px}.he-info{grid-column:1;grid-row:3;max-width:18em}.he-q{grid-column:2;grid-row:2/span 3;min-height:300px}.he-hand{margin:0}.he-hand .rk{min-width:6.5em;width:6.5em}.he-pad .btn{min-height:36px}}`; /* ux33: a phone held sideways: the question beside the hand (it was under it, so answering scrolled the hand away) */

function heBuild() {
  if (heEl('handEval')) return;
  if (!heEl('heCss')) { const st = document.createElement('style'); st.id = 'heCss'; st.textContent = HE_CSS; document.head.appendChild(st); }
  heLoad();
  const s = document.createElement('section');
  s.id = 'handEval'; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt"><h2 style="font-size:inherit;margin:0;display:inline">Hand evaluation</h2></span>
    <button class="btn small" id="heNew">New hand</button><button class="btn small" id="heLeave">Leave</button></div>
    <div class="he-wrap"><div class="he-main">
      <div class="he-ask" role="group" aria-label="Questions to ask"><span class="note">Ask:</span>${HE_QS.map(([k, l]) => `<button class="btn" data-heask="${k}" aria-pressed="false">${l}</button>`).join('')}</div>
      <div id="heHand"></div><p class="he-info note" id="heInfo"></p><div class="he-q" id="heQ" tabindex="-1"></div>
    </div><div class="he-side" id="heSide"></div></div>`;
  (heEl('solver') || heEl('tableView')).after(s);
  s.addEventListener('click', heClick);
}
function startHandEval() {
  heBuild();
  HE.fromTable = bxOpenScreen('handEval');
  HE.on = true;
  if (!HE.cards) heNext(); else heRender();
  heFocus();
}
function heStop() { HE.on = false; HE.buf = ''; clearTimeout(HE.bufT); }
function heLeave() { heStop(); bxCloseScreen('handEval', HE.fromTable, 'handEvalBtn'); }
function heHide() { const el = heEl('handEval'); heStop(); if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); if (typeof hideExplain === 'function') hideExplain(); } }
if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
  const base = bxHideScreens;
  bxHideScreens = function () { base(); heHide(); }; // eslint-disable-line no-func-assign
}

function heNext() {
  HE.cards = heDeal();
  HE.f = heFacts(HE.cards);
  HE.vul = ['None', 'NS', 'EW', 'Both'][Math.floor(Math.random() * 4)];
  HE.open = null;
  HE.qs = HE.ask.slice(); HE.qi = 0; HE.got = []; HE.fb = ''; HE.buf = ''; HE.opLevel = '';
  heRender();
}
const heOpen = () => HE.open || (HE.open = heOpening(HE.cards, HE.vul));

function heReply(v) {
  const k = HE.qs[HE.qi]; if (!k || !HE.f) return;
  const ans = heAnswer(k, HE.f, k === 'open' ? heOpen() : null), ok = String(v) === String(ans);
  HE.got.push({ k, v, ok });
  const r = HE.rec[k] || (HE.rec[k] = [0, 0]); r[1]++; if (ok) r[0]++;
  HE.n++; if (ok) { HE.right++; HE.streak++; HE.best = Math.max(HE.best, HE.streak); } else HE.streak = 0;
  heSave();
  if (typeof progLog === 'function') progLog('eval', ok); // feature: progress (counts towards the daily goal)
  const said = x => k === 'hcp' ? `${x} high-card point${x === 1 ? '' : 's'}` : k === 'ltc' ? `${x} loser${x === 1 ? '' : 's'}` : k === 'start' ? `${x} starting point${x === 1 ? '' : 's'}` : k === 'shape' ? HE_SHAPE[x].toLowerCase() : heCall(x);
  const lead = k === 'open' ? (ans === 'P' ? 'the robots pass' : `the robots open ${said(ans)}`) : said(ans);
  HE.fb = `<b class="${ok ? 'ok' : 'no'}">${ok ? 'Right' : 'Not quite'}:</b> ${lead}${ok ? '' : ` (you said ${k === 'open' ? heCall(v) : k === 'shape' ? HE_SHAPE[v].toLowerCase() : v})`}.`;
  HE.qi++; HE.buf = ''; HE.opLevel = '';
  heRender();
  const fb = heEl('heFb'), nx = heEl('heQ').querySelector('h3');
  if (fb && typeof srQueue === 'function') srQueue([fb.textContent + (nx ? ' ' + nx.textContent : '')]);
  heFocus();
}
function heFocus() {
  const q = heEl('heQ'); if (!q) return;
  const b = q.querySelector('.he-pad .btn, [data-henext]');
  (b || q).focus({ preventScroll: true });
}

function heRender() {
  if (!heEl('handEval') || !HE.f) return;
  const f = HE.f, done = k => HE.got.some(g => g.k === k);
  document.querySelectorAll('#handEval [data-heask]').forEach(b => b.setAttribute('aria-pressed', HE.ask.includes(b.dataset.heask) ? 'true' : 'false'));
  // the hand: a row per suit; the HCP, losers and length columns fill in once that question is answered
  const cols = [['hcp', 'HCP', x => x.hcp], ['ltc', 'Losers', x => x.losers], ['start', 'Length', x => x.lp ? '+' + x.lp : 0]].filter(c => HE.qs.includes(c[0]));
  const sn = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };
  heEl('heHand').innerHTML = `<table class="he-hand" aria-label="Your hand"><thead><tr><th scope="col"><span class="sr">Suit</span></th><th scope="col"><span class="sr">Cards</span></th>${cols.map(c => `<th scope="col">${c[1]}</th>`).join('')}</tr></thead><tbody>
    ${f.suits.map(x => `<tr><th scope="row">${heSym(x.s)}<span class="sr"> ${sn[x.s]}</span></th><td class="rk${x.s === 'H' || x.s === 'D' ? ' red' : ''} s-${x.s}">${x.rk.length ? x.rk.map(heRank).join(' ') : '–'}</td>${cols.map(c => `<td class="n">${done(c[0]) ? c[2](x) : ''}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  heEl('heInfo').textContent = `You are South and the dealer, ${heVul(HE.vul)}.`;
  // the question, or the hand's summary
  const k = HE.qs[HE.qi];
  const last = HE.got[HE.got.length - 1];
  // phones (review r30 F7): the last answer's explanation in the box, in a fixed-height area (it scrolls if long), so it is seen without scrolling and nothing moves
  let body = `<p class="he-fb" id="heFb">${HE.fb}</p><div class="he-why" id="heWhy" tabindex="${last ? 0 : -1}" role="region" aria-label="Why">${last ? heWhyHTML(last) : ''}</div>`;
  if (k) {
    const lab = HE_QS.find(q => q[0] === k)[1];
    body += `<h3>Question ${HE.qi + 1} of ${HE.qs.length}: ${lab}</h3>`;
    const nums = (max, txt, help) => `<p>${txt}</p><div class="he-pad" role="group" aria-label="${heEsc(lab)}">${Array.from({ length: max + 1 }, (_, v) => `<button class="btn" data-heans="${v}">${v}</button>`).join('')}</div><p class="he-keys">${help || 'Keys: type the number.'}</p>`;
    if (k === 'hcp') body += nums(30, 'How many high-card points? (A 4, K 3, Q 2, J 1)');
    else if (k === 'ltc') body += nums(12, 'How many losers (losing-trick count)?');
    else if (k === 'start') body += nums(30, 'How many starting points (HCP + 1 for each card over four in a suit)?');
    else if (k === 'shape') body += `<p>Is the hand balanced, semi-balanced or unbalanced?</p><div class="he-pad c3" role="group" aria-label="Shape">${Object.entries(HE_SHAPE).map(([v, t]) => `<button class="btn" data-heans="${v}">${t}</button>`).join('')}</div><p class="he-keys">Keys: B, S or U.</p>`;
    else {
      const lv = [1, 2, 3, 4], st = ['C', 'D', 'H', 'S', 'N'];
      body += `<p>What do you open?</p><div class="he-pad c5" role="group" aria-label="Opening bid"><button class="btn wide" data-heans="P" style="color:var(--pass)">Pass</button>${lv.map(l => st.map(s => `<button class="btn" data-heans="${l}${s}" aria-label="${heCallWord(l + s)}">${heCall(l + s)}</button>`).join('')).join('')}</div><p class="he-keys" id="heKeys">Keys: P for Pass, or a level and a suit (1 S, 2 N).</p>`;
    }
  } else {
    const r = HE.got.filter(g => g.ok).length;
    body += `<h3>${r} of ${HE.got.length} right on this hand</h3><p>${r === HE.got.length ? 'Well counted.' : 'The answers with their counts are listed under This hand.'}</p>
      <div class="he-done"><button class="btn primary" data-henext="1">Next hand</button><span class="he-keys">Keys: N or Enter.</span></div>`;
  }
  heEl('heQ').innerHTML = body;
  heSide();
}
// an answer's explanation as HTML
function heWhyHTML(g) {
  if (g.k !== 'open') return heTxt(heWhy(g.k, HE.f));
  const o = heOpen();
  return `${o.call === 'P' ? `The robots pass${o.why ? ': ' + heTxt(o.why) : ' (not enough to open)'}` : `The robots open ${heCall(o.call)}${o.why ? ': ' + heTxt(o.why) : ''}`}.${g.ok ? '' : ` Your ${heCall(g.v)} would show: ${heTxt(heMeaning(g.v, HE.vul) || 'no fixed meaning in the robots\' system')}.`}`;
}
function heSide() {
  const f = HE.f;
  const rows = HE.got.map(g => {
    const lab = HE_QS.find(q => q[0] === g.k)[1], why = heWhyHTML(g);
    const shown = g.k === 'shape' ? HE_SHAPE[heAnswer('shape', f)] : g.k === 'open' ? heCall(heOpen().call) : heAnswer(g.k, f);
    return `<li><b class="${g.ok ? 'ok' : 'no'}">${g.ok ? 'Right' : 'Wrong'}</b> · ${lab}: ${shown}. <span class="note">${why}</span></li>`;
  }).join('');
  const rec = HE_QS.map(([k, l]) => { const r = HE.rec[k]; return `<tr><th scope="row">${l}</th><td>${r && r[1] ? `${Math.round(100 * r[0] / r[1])}% <span class="note">(${r[0]} of ${r[1]})</span>` : '–'}</td></tr>`; }).join('');
  heEl('heSide').innerHTML = `<h3>This hand</h3>${rows ? `<ol class="he-ans">${rows}</ol>` : '<p class="note">Each answer is explained here.</p>'}
    <h3>Your record</h3><p id="heScore">${HE.n ? `This session: ${HE.right} of ${HE.n} right · streak ${HE.streak}` : 'This session: no answers yet'}</p><table class="he-rec">${rec}</table><p class="note">Best streak: ${HE.best}.</p>
    <p class="note">The counts and the opening bids are the robots' own (their 2/1 system).</p>`;
}

function heClick(e) {
  const t = e.target.closest('button'); if (!t) return;
  if (e.detail) HE.keyAt = 0; // a tap or click: a following Enter is meant (qa31, see the keydown listener)
  if (t.id === 'heLeave') return heLeave();
  if (t.id === 'heNew') { heNext(); return heFocus(); }
  if (t.dataset.henext) { heNext(); return heFocus(); }
  if (t.dataset.heans !== undefined) {
    const k = HE.qs[HE.qi];
    return heReply(k === 'shape' || k === 'open' ? t.dataset.heans : +t.dataset.heans);
  }
  if (t.dataset.heask) {
    const k = t.dataset.heask, on = HE.ask.includes(k);
    if (on && HE.ask.length === 1) { if (typeof toast === 'function') toast('Keep at least one question.', 2500); return; }
    HE.ask = HE_QS.map(q => q[0]).filter(x => x === k ? !on : HE.ask.includes(x));
    heSave();
    // questions not reached yet follow the change at once; answered ones stay
    const answered = HE.got.map(g => g.k);
    HE.qs = answered.concat(HE.ask.filter(x => !answered.includes(x)));
    heRender();
    t.focus({ preventScroll: true });
  }
}
// typed answers: digits (two quickly for 10 and up), B / S / U for the shape, P or level + suit for the opening
function heKey(e) {
  const k = HE.qs[HE.qi], key = e.key.length === 1 ? e.key.toUpperCase() : e.key;
  if (!k) { if (key === 'N' || (key === 'Enter' && !/button/i.test(e.target.tagName || ''))) { e.preventDefault(); heNext(); heFocus(); } return; }
  if (k === 'shape') { const v = { B: 'bal', S: 'semi', U: 'unbal' }[key]; if (v) { e.preventDefault(); heReply(v); } return; }
  if (k === 'open') {
    if (key === 'P') { e.preventDefault(); heReply('P'); return; }
    if (/^[1-4]$/.test(key)) { e.preventDefault(); heLevel(key); return; }
    if (HE.opLevel && /^[CDHSN]$/.test(key)) { e.preventDefault(); const c = HE.opLevel + key; HE.opLevel = ''; heReply(c); }
    return;
  }
  if (/^[0-9]$/.test(key)) { e.preventDefault(); heDigit(key); }
}
// the opening's level typed, waiting for a suit: shown in the keys line (review r30 F4)
function heLevel(l) {
  HE.opLevel = l;
  const el = heEl('heKeys'); if (el) el.textContent = `Level ${l} typed: now C, D, H, S or N (P for Pass).`;
  if (typeof srQueue === 'function') srQueue([`Level ${l}. Now a suit.`]);
}
// a digit for a number question: two quickly make 10 and up; a second digit that would go over the pad's top answers
// the first and starts the next number question (review r30 F3: it was dropped)
function heDigit(key) {
  const k = HE.qs[HE.qi]; if (!k || k === 'shape' || k === 'open') return;
  const max = k === 'ltc' ? 12 : 30;
  clearTimeout(HE.bufT);
  const v = HE.buf + key;
  if (v.length === 2) {
    HE.buf = '';
    if (+v <= max) { heReply(+v); return; }
    heReply(+v[0]); heDigit(key); return;
  }
  if (+v * 10 > max) { HE.buf = ''; heReply(+v); return; }
  HE.buf = v;
  HE.bufT = setTimeout(() => { const x = HE.buf; HE.buf = ''; if (x !== '' && HE.qs[HE.qi] === k) { HE.keyAt = Date.now(); heReply(+x); } }, 700);
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-handeval]')) startHandEval(); });
  // while the screen is open the table's keys must not reach a table left open under it; Escape leaves
  window.addEventListener('keydown', e => {
    const el = heEl('handEval');
    if (!el || el.classList.contains('hidden') || (heEl('modalRoot') && heEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { e.preventDefault(); heLeave(); return; }
    if (e.repeat) { e.preventDefault(); return; } // a held key answers nothing (review r30 F1)
    if (/select|textarea|input/i.test(e.target.tagName || '')) return;
    // qa31: Enter after a typed answer (as in a form) answers no more: the answer had moved the focus to the next
    // question's first button ("0"), which the Enter pressed. A pending digit is answered at once instead.
    if (e.key === 'Enter' && HE.buf) { e.preventDefault(); clearTimeout(HE.bufT); const x = HE.buf; HE.buf = ''; HE.keyAt = Date.now(); heReply(+x); return; }
    if (e.key === 'Enter' && Date.now() - (HE.keyAt || 0) < 1000) { e.preventDefault(); return; }
    heKey(e);
    if (e.defaultPrevented) HE.keyAt = Date.now();
  }, true);
}

if (typeof module !== 'undefined') module.exports = { heFacts, heWhy, heOpening, heDeal, heAnswer };
