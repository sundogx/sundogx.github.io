/* feature: trainer */
// Helpers shared by the practice screens Defence (js/defence.js), Declarer (js/declarer.js) and Counting (js/counting.js):
// the robots' deal and auction, the solver job, groups of equal cards, the sampled check and DD line, missed problems,
// and the Defence and Declarer screens' shared code (given the screen's state and settings as K).
// Pure, read-only use of engine.js / bidding.js / bots.js / ddplay.js globals. Loaded before those screens (index.html
// loader, sw.js CORE); their workers importScripts it; Node tests get it with require.
const TR_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const TR_RANKS = '23456789TJQKA';
const TR_MARGIN = 0.3; // the right cards beat every wrong card by at least this much on average over the layouts
// Problems where the card only changes an overtrick or an undertrick are kept half the time (about a third of
// problems decide the contract before this thinning, about half after it).
const TR_KEEP_OVER = 0.5;
// Problem workers close after this long with nothing to do.
const TR_IDLE_MS = 60000;
function trAuction(hands, dealer, vul) {
  const a = [];
  while (!auctionOver(a)) {
    const s = auctionTurn(dealer, a), r = botCall(hands[s], s, dealer, a, vul);
    a.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
  }
  return a;
}
// Turn the deal so South declares (k quarter turns clockwise): seats renamed, vulnerability swapped on odd turns.
const trSeat = (s, k) => SEATS[(SEATS.indexOf(s) + k) & 3];
function trTurn(d) {
  const k = (SEATS.indexOf('S') - SEATS.indexOf(d.contract.declarer) + 4) & 3;
  if (!k) return d;
  const hands = {}; for (const s of SEATS) hands[trSeat(s, k)] = d.hands[s];
  const vul = k & 1 ? ({ NS: 'EW', EW: 'NS' })[d.vul] || d.vul : d.vul;
  const auction = d.auction.map(a => ({ ...a, by: trSeat(a.by, k) }));
  return { ...d, hands, vul, dealer: trSeat(d.dealer, k), auction, contract: finalContract(auction) };
}
// One random deal the robots bid to a contract, turned so South declares (null when passed out).
function trTry(rand = Math.random) {
  const board = 1 + Math.floor(rand() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal(rand);
  const auction = trAuction(hands, dealer, vul), contract = finalContract(auction);
  return contract ? trTurn({ dealer, vul, hands, auction, contract }) : null;
}
const trTable = d => ({ hands: d.hands, auction: d.auction, contract: d.contract, vul: d.vul, dealer: d.dealer, play: { tricks: [] } });
const trCopyTricks = tricks => tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ seat: x.seat, card: x.card })) }));
// tricks won so far by the defence and by declarer (completed tricks)
function trWon(tricks, strain) {
  let def = 0, decl = 0;
  for (const t of tricks) if (t.cards.length === 4) { if (sideOf(trickWinner(t, strain)) === 'NS') decl++; else def++; }
  return { def, decl };
}
// The solver job for the seat to play now (as js/ddplay.js ddJob, from the actual hands).
function trJob(t, seat) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr : null;
  const hands = {}; for (const s of SEATS) hands[s] = remainingHand(t.hands, t.play, s);
  return { trump: DD_TRUMP[t.contract.strain], first: SEATS.indexOf(cur ? cur.leader : seat), trick: cur ? cur.cards.map(x => x.card) : [], pbn: ddPBN(hands), hands, mover: seat };
}
// Groups of equal cards in the hand (as js/ddplay.js ddClasses, but a card in the trick in progress still counts:
// over dummy's jack, Q and 10 are not equal). -> [[cards]]
function trClasses(t, seat, legal) {
  const gone = new Set(), mine = new Set(remainingHand(t.hands, t.play, seat));
  t.play.tricks.forEach(tr => { if (tr.cards.length === 4) tr.cards.forEach(x => gone.add(x.card)); });
  const out = [];
  for (const s of SUITS) {
    const cs = legal.filter(x => x[0] === s).sort((a, b) => rankOf(b) - rankOf(a));
    let cur = null;
    for (const x of cs) {
      if (cur) {
        let same = true;
        for (let r = rankOf(x) + 1; r < rankOf(cur[cur.length - 1]); r++) { const y = s + TR_RANKS[r]; if (!gone.has(y) && !mine.has(y)) { same = false; break; } }
        if (same) { cur.push(x); continue; }
      }
      cur = [x]; out.push(cur);
    }
  }
  return out;
}
// The cards a defender would naturally consider: the lowest card of each suit, and the highest when following suit
// or on lead. A position is a problem only if one of them is wrong (else the only wrong card is, say, a winner
// thrown away: no thinking needed).
function trNatural(t, legal) {
  const tr = t.play.tricks[t.play.tricks.length - 1], cur = tr && tr.cards.length < 4 ? tr.cards : [];
  const out = new Set();
  for (const s of SUITS) {
    const cs = legal.filter(c => c[0] === s).sort((a, b) => rankOf(a) - rankOf(b));
    if (!cs.length) continue;
    out.add(cs[0]);
    if (!cur.length || cur[0].card[0] === s) out.add(cs[cs.length - 1]);
  }
  return [...out];
}
// How the robot's own card at the table did (for the explanation): null when it was right.
const trRobotWrong = p => p.dd[p.robot] < p.dd[p.best[0]];
const trMissId = p => p.seat + p.tricks.reduce((n, t) => n + t.cards.length, 0) + ':' + SEATS.map(s => p.hands[s].join('')).join('.');
const trMissDue = (it, now, n) => now >= it.due || n >= it.at;
const trEl = id => document.getElementById(id);
const trCard = c => (typeof cardText === 'function' ? cardText(c) : SYM[c[0]] + c[1]);
// following to a trick (dcKind, dfKind): { kind } when out of the led suit (ruff or discard); else the cards that follow,
// and whether the right ones are all below (lowSide) or all above (highSide) the wrong ones
function trFollow(legal, best, cur, strain) {
  const ledSuit = cur[0].card[0];
  if (!legal.some(c => c[0] === ledSuit)) {
    if (strain !== 'N' && legal.some(c => c[0] === strain)) {
      if (best.every(c => c[0] === strain)) return { kind: { id: 'ruff', title: 'Ruff or discard?' } };
      if (best.every(c => c[0] !== strain)) return { kind: { id: 'noruff', title: 'Ruff or discard?' } };
    }
    return { kind: { id: 'discard', title: 'What do you discard?' } };
  }
  const follow = legal.filter(c => c[0] === ledSuit).sort((x, y) => rankOf(x) - rankOf(y));
  const bestF = best.filter(c => c[0] === ledSuit), wrongF = follow.filter(c => !best.includes(c));
  const lowSide = bestF.length === best.length && wrongF.length && bestF.every(c => wrongF.every(w => rankOf(c) < rankOf(w)));
  const highSide = bestF.length === best.length && wrongF.length && bestF.every(c => wrongF.every(w => rankOf(c) > rankOf(w)));
  return { ledSuit, follow, bestF, wrongF, lowSide, highSide };
}
const trSort = cs => cs.slice().sort((a, b) => SUITS.indexOf(a[0]) - SUITS.indexOf(b[0]) || rankOf(b) - rankOf(a));
const trN = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
// the calls of an auction explained, in a worker (= callDescriptions, js/render.js)
const trDescs = (a0, v) => { try { const a = a0.map(({ by, call }) => ({ by, call })), ms = auctionMetas(a, v); // system readings only, as callDescriptions (js/render.js): a robot's own alert (a judgement double) is shown from the call itself
  return a.map((x, i) => ({ text: describeCall(a, i, v, ms), alert: (ms[i] && ms[i].alert) || null })); } catch (er) { return null; } };
// a suit symbol, hearts and diamonds red
const trSuit = s => `<span class="${s === 'H' || s === 'D' ? 'red ' : ''}s-${s}">${SYM[s]}</span>`;
// Sampled check: per card, the weighted average tricks for the side to play over layouts consistent with the auction
// and the play (from the mover's view, sampling settings O), and how often each card is best. -> { n, avg, top } or null.
async function trSampled(O, t, seat, legal, solve, rand) {
  const view = ddView(t, seat), opts = { ...O, rand };
  const { deals, weights } = ddDeals(view, opts);
  if (!deals || deals.length < O.minK) return null;
  const avg = {}, top = {}; let wsum = 0;
  for (const c of legal) { avg[c] = 0; top[c] = 0; }
  for (let i = 0; i < deals.length; i++) {
    const r = await solve(ddJob(view, deals[i])), w = weights ? weights[i] : 1;
    const best = Math.max(...legal.map(c => r[c]));
    for (const c of legal) { avg[c] += w * r[c]; if (r[c] === best) top[c]++; }
    wsum += w;
  }
  if (!(wsum > 0)) return null;
  for (const c of legal) avg[c] = avg[c] / wsum;
  return { n: deals.length, avg, top };
}
// The double-dummy line after `card`: every hand plays a best card (for its side, the lowest of equals) to the end of
// the trick and up to `more` cards beyond. -> [{ seat, card }] starting with `card`.
async function trLine(t, seat, card, solve, more = 8) {
  const c = t.contract, play = { tricks: trCopyTricks(t.play.tricks) }, tt = { ...t, play }, out = [{ seat, card }];
  applyPlay(play, c, seat, card);
  for (let i = 0; i < 16; i++) {
    const s = playTurn(play, c); if (!s) break;
    const cur = play.tricks[play.tricks.length - 1];
    if (cur.cards.length === 4 || !cur.cards.length) { if (more <= 0) break; } // a trick ended: stop when out of budget
    const legal = legalPlays(t.hands, play, c, s);
    let x;
    if (legal.length === 1) x = legal[0];
    else {
      const r = await solve(trJob(tt, s)), hi = Math.max(...legal.map(y => r[y]));
      x = legal.filter(y => r[y] === hi).sort((a, b) => rankOf(a) - rankOf(b))[0];
    }
    applyPlay(play, c, s, x); out.push({ seat: s, card: x }); more--;
  }
  return out;
}
// A whole problem from random deals (up to `tries` deals), or null; find(d, solve, rand, from, stats, group) with
// `from` a random trick below k.
async function trMake(find, k, solve, rand, tries, stats, group) {
  for (let i = 0; i < tries; i++) {
    const d = trTry(rand); if (!d) continue;
    if (stats) stats.deals = (stats.deals || 0) + 1;
    const p = await find(d, solve, rand, Math.floor(rand() * k), stats, group);
    if (p) return p;
  }
  return null;
}

// ---- Missed problems come back (pure; tests/missedtest.js), for both screens ----
// A problem you get wrong is kept whole (deal, auction, tricks, position, the solved answers, sample and lines), so it
// is shown again with no solving. It comes back after 1, 3 and 7 days or after 5, 15 and 40 other problems, whichever
// is first (a Leitner box, as Your mistakes in js/drills.js): right moves it up a box and right three times in a row
// it is learned (dropped); wrong sends it back to box 0. Due problems are mixed in with new ones (never two reviews in
// a row); "Review missed (n)" in the menu goes through them all, due or not. Kept in localStorage (M.KEY), at most
// M.MAX problems (the oldest dropped), checked entry by entry on load (a bad entry is dropped). M: DF_MISS or DC_MISS.
// A saved problem made safe: every field the screen reads is checked; -> a clean copy or null. mover: the seats that
// may play, lessons: the kinds known, cnt(k, h): the screen's count rebuilt from its checked fields (null if unsound).
function trProbClean(p, mover, lessons, cnt) {
  const obj = o => !!o && typeof o === 'object' && !Array.isArray(o), arr = Array.isArray;
  const card = c => typeof c === 'string' && /^[SHDC][2-9TJQKA]$/.test(c), seat = s => SEATS.includes(s);
  const num = v => typeof v === 'number' && Number.isFinite(v), int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
  const cards = (a, max = 13) => arr(a) && a.length <= max && a.every(card);
  if (!obj(p) || !seat(p.dealer) || !['None', 'NS', 'EW', 'Both'].includes(p.vul) || !obj(p.hands)) return null;
  const all = new Set();
  for (const s of SEATS) { if (!cards(p.hands[s]) || p.hands[s].length !== 13) return null; p.hands[s].forEach(c => all.add(c)); }
  if (all.size !== 52) return null;
  const owner = c => SEATS.find(s => p.hands[s].includes(c));
  const c = p.contract;
  if (!obj(c) || !int(c.level, 1, 7) || typeof c.strain !== 'string' || c.strain.length !== 1 || !'SHDCN'.includes(c.strain) || c.declarer !== 'S' || ![0, 1, 2].includes(c.doubled || 0)) return null;
  if (!arr(p.auction) || p.auction.length < 4 || p.auction.length > 60 || !p.auction.every(a => obj(a) && seat(a.by) && typeof a.call === 'string' && /^(P|X|XX|[1-7][SHDCN])$/.test(a.call) && (a.alert === undefined || typeof a.alert === 'string' && a.alert.length < 300))) return null;
  if (!arr(p.tricks) || p.tricks.length > 13 || !p.tricks.every((t, i) => obj(t) && seat(t.leader) && arr(t.cards) && t.cards.length >= 1 && t.cards.length <= 4
    && (t.cards.length === 4 || i === p.tricks.length - 1) && t.cards.every(x => obj(x) && seat(x.seat) && card(x.card) && owner(x.card) === x.seat))) return null;
  if (!mover.includes(p.seat) || !cards(p.legal) || !p.legal.length || !p.legal.every(x => owner(x) === p.seat)) return null;
  if (!obj(p.dd) || !p.legal.every(x => int(p.dd[x], 0, 13))) return null;
  const hi = Math.max(...p.legal.map(x => p.dd[x]));
  if (!cards(p.best) || !p.best.length || !p.best.every(x => p.legal.includes(x) && p.dd[x] === hi) || !p.legal.some(x => p.dd[x] < hi)) return null;
  if (!p.legal.includes(p.robot) || !obj(p.won) || !int(p.won.def, 0, 13) || !int(p.won.decl, 0, 13)) return null;
  if (!obj(p.kind) || typeof p.kind.id !== 'string' || !Object.prototype.hasOwnProperty.call(lessons, p.kind.id) || typeof p.kind.title !== 'string' || !/^[A-Za-z ?:,'-]{1,60}$/.test(p.kind.title)) return null;
  const sm = p.samp;
  if (!obj(sm) || !int(sm.n, 1, 1000) || !obj(sm.avg) || !obj(sm.top) || !p.legal.every(x => num(sm.avg[x]) && num(sm.top[x]))) return null;
  if (!arr(p.lines) || p.lines.length > 52 || !p.lines.every(l => obj(l) && cards(l.cards) && l.cards.every(x => p.legal.includes(x)) && arr(l.line) && l.line.length >= 1 && l.line.length <= 20 && l.line.every(x => obj(x) && seat(x.seat) && card(x.card)))) return null;
  // rebuilt from the checked fields only (nothing unknown kept, nothing shared with the saved object)
  const pick = (o, ks) => Object.fromEntries(ks.map(x => [x, o[x]]));
  const hands = {}; for (const s of SEATS) hands[s] = p.hands[s].slice();
  const out = {
    dealer: p.dealer, vul: p.vul, hands,
    auction: p.auction.map(a => (a.alert === undefined ? { by: a.by, call: a.call } : { by: a.by, call: a.call, alert: a.alert })),
    contract: { level: c.level, strain: c.strain, doubled: c.doubled || 0, declarer: c.declarer },
    tricks: p.tricks.map(t => ({ leader: t.leader, cards: t.cards.map(x => ({ seat: x.seat, card: x.card })) })),
    seat: p.seat, legal: p.legal.slice(), dd: pick(p.dd, p.legal), best: p.best.slice(), robot: p.robot,
    won: { def: p.won.def, decl: p.won.decl }, kind: { id: p.kind.id, title: p.kind.title },
    samp: { n: sm.n, avg: pick(sm.avg, p.legal), top: pick(sm.top, p.legal) },
    lines: p.lines.map(l => ({ cards: l.cards.slice(), line: l.line.map(x => ({ seat: x.seat, card: x.card })) })), count: null,
  };
  const limC = x => x && { min: x.min, max: x.max, len: pick(x.len, SUITS) }, outsC = os => os.map(o => ({ seat: o.seat, suit: o.suit, trick: o.trick }));
  // the count (shown on request): kept only if its every field is sound (else the problem shows without it)
  const k = p.count, lim = x => x === null || (obj(x) && num(x.min) && num(x.max) && obj(x.len) && SUITS.every(s => num(x.len[s])));
  if (obj(k) && num(k.you) && num(k.dummy) && arr(k.outs) && k.outs.every(o => obj(o) && seat(o.seat) && SUITS.includes(o.suit) && int(o.trick, 1, 13))) out.count = cnt(k, { obj, num, cards, pick, lim, limC, outs: outsC(k.outs) });
  return out;
}
// the saved list made safe: -> [{ id, p, box, due, at }], newest first, no repeats, at most M.MAX
function trMissClean(M, clean, v) {
  const out = [], seen = new Set();
  if (!v || typeof v !== 'object' || !Array.isArray(v.items)) return out;
  for (const it of v.items) {
    if (out.length >= M.MAX) break;
    if (!it || typeof it !== 'object' || !Number.isInteger(it.box) || it.box < 0 || it.box >= M.LEARNED || !Number.isFinite(it.due) || !Number.isFinite(it.at)) continue;
    const p = clean(it.p); if (!p) continue;
    const id = trMissId(p); if (seen.has(id)) continue;
    seen.add(id); out.push({ id, p, box: it.box, due: it.due, at: it.at });
  }
  return out;
}
const trMissWhen = (M, box, now, n) => ({ due: now + M.DAYS[box] * M.DAY, at: n + M.AFTER[box] });
// a problem just missed (n: problems answered so far): kept at box 0, first in the list (again at box 0 if it was there)
function trMissAdd(M, list, p, now, n) {
  const id = trMissId(p);
  return [{ id, p, box: 0, ...trMissWhen(M, 0, now, n) }].concat(list.filter(x => x.id !== id)).slice(0, M.MAX);
}
// a saved problem answered again: right -> next box (learned and dropped at LEARNED), wrong -> box 0. Right before it is
// due (a practice repeat from Review missed) leaves it as it was, so a problem can't be learned in a few seconds.
// -> { list, it, early }
function trMissGrade(M, list, id, right, now, n, due = true) {
  const old = list.find(x => x.id === id); if (!old) return { list, it: null };
  if (right && !due) return { list, it: old, early: true };
  const box = right ? old.box + 1 : 0;
  if (box >= M.LEARNED) return { list: list.filter(x => x.id !== id), it: { ...old, box } };
  const it = { ...old, box, ...trMissWhen(M, box, now, n) };
  return { list: list.map(x => (x.id === id ? it : x)), it };
}
// the next saved problem to show: the earliest due in the group (any = every saved one, due or not), not `skip` unless
// it is the only one. -> item or null
function trMissPick(groupOf, list, now, n, group, skip, any) {
  const c = list.filter(x => (any || (trMissDue(x, now, n) && groupOf(x.p.kind.id, group))));
  const d = c.filter(x => x.id !== skip), pool = d.length || !any ? d : c;
  return pool.slice().sort((a, b) => a.due - b.due || a.at - b.at)[0] || null;
}
// what the result says about the problem's next showing
// (early: a practice repeat, right before it was due; saved false: storage failed, kept for this visit only)
function trMissText(M, it, fresh, early = false, saved = true) {
  if (!it) return '';
  if (early) return 'Practice before it is due: not counted in your score, and it comes back as planned.';
  if (!saved) return fresh ? 'Not saved (this browser\'s storage is full or blocked): it comes back during this visit only.' : 'Not saved (this browser\'s storage is full or blocked): the change lasts for this visit only.';
  if (it.box >= M.LEARNED) return 'Right three times in a row: learned, it won\'t come back.';
  const d = M.DAYS[it.box], when = `${d === 1 ? 'tomorrow' : `in ${d} days`} or after ${M.AFTER[it.box]} other problems`;
  return fresh ? `Saved in Review missed: it comes back ${when}.` : `It comes back ${when}.`;
}

// ---- The screens of Defence and Declarer practice ----
// K describes one screen: s its state (DF or DC), M its missed-problem settings, x the prefix of its ids, classes and
// data- attributes ('df' or 'dc'), id its section (and worker file), name, groups and groupOf (the menu), clean (a saved
// problem made safe), prog (progLog's key), btn (the home button), finding (the waiting note), render().
const trStats = K => {
  const v = (typeof Local !== 'undefined' && Local.get('bridge-' + K.x)) || {}, st = {};
  for (const k of ['n', 'good', 'streak', 'best']) st[k] = Number.isFinite(+v[k]) ? +v[k] : 0;
  return st;
};
function trBuild(K) {
  const S = K.s, x = K.x;
  if (trEl(K.id)) return;
  const s = document.createElement('section');
  s.id = K.id; s.className = 'hidden';
  s.innerHTML = `<div class="topbar"><span class="tt">${K.name}</span><span class="code" id="${x}Score"></span>
    <select id="${x}Group" aria-label="Which moments">${K.groups.map(o => `<option value="${o[0]}"${o[0] === S.group ? ' selected' : ''}>${o[1]}</option>`).join('')}<option value="missed">Review missed</option></select>
    <button class="btn small" id="${x}Leave">Leave</button></div>
    <div class="bp-wrap"><div class="bp-main"><div id="${x}Info"></div><div id="${x}Table"></div><div id="${x}Result" aria-live="polite"></div></div>
    <div class="bp-side" id="${x}Auction"></div></div>`;
  trEl('tableView').after(s);
  s.addEventListener('click', e => trClick(K, e));
  trEl(x + 'Group').addEventListener('change', e => {
    S.group = e.target.value; // ('missed' is not kept: the next visit starts with new problems)
    if (S.group !== 'missed') try { localStorage.setItem(`bridge-${x}-group`, S.group); } catch (er) { }
    // the spare and any search in progress were for the old choice: start again (the problem on screen stays if answered)
    S.ahead = null; S.want = 0; S.gen++; trDrop(K);
    if (S.phase !== 'done') trNext(K); else trAsk(K);
  });
}
// the kept group (bridge-df-group), or all moments
function trGroupReset(K) { K.s.group = 'all'; try { const g = localStorage.getItem(`bridge-${K.x}-group`); if (K.groups.some(o => o[0] === g)) K.s.group = g; } catch (e) { } }
function trStart(K) {
  const S = K.s;
  trBuild(K);
  S.fromTable = bxOpenScreen(K.id);
  S.on = true; S.miss = null; // (read again: another tab may have changed it)
  trGroupReset(K); // each visit starts with new problems in the kept group (not in Review missed)
  if (trEl(K.x + 'Group')) trEl(K.x + 'Group').value = S.group;
  trNext(K);
}
function trStop(K) { const S = K.s; S.on = false; S.gen++; S.ahead = null; S.want = 0; trDrop(K); }
function trHide(K) { // another screen takes over
  const el = typeof document !== 'undefined' && trEl(K.id);
  trStop(K);
  if (el && !el.classList.contains('hidden')) { el.classList.add('hidden'); if (typeof hideExplain === 'function') hideExplain(); }
}
function trLeave(K) { trStop(K); bxCloseScreen(K.id, K.s.fromTable, K.btn); }
// Problems are found in a worker (js/min/<screen>.js, with the robots' scripts and the solver): a problem takes ~0.1-2 s
// of bidding, play and solving. The worker finds the next one while you think about this one.
function trWorker(K) {
  const S = K.s;
  if (S.w || S.noW) return S.w;
  try {
    const w = new Worker(`js/min/${K.id}.js`);
    if (typeof ddGiveWasm === 'function') ddGiveWasm(w); // the page's compiled solver, if it has one
    w.onmessage = e => { if (S.w === w) trGot(K, e.data); };
    w.onerror = e => { // a failed worker is made again once; a second failure ends it (Try again starts over)
      if (e && e.preventDefault) e.preventDefault();
      if (S.w !== w) return; // an old worker, already replaced or closed (fast Escape, menu changes)
      trDrop(K); S.want = 0;
      if (++S.fails >= 2) { S.noW = true; S.err = 'The problem finder stopped twice: the solver could not start in this browser.'; if (S.phase === 'finding') K.render(); }
      else if (S.phase === 'finding') trAsk(K);
    };
    S.w = w;
  } catch (e) { S.noW = true; S.err = `${K.name} needs Web Workers, which this browser doesn't allow.`; }
  return S.w;
}
function trDrop(K) { const S = K.s; clearTimeout(S.idle); const w = S.w; S.w = null; if (w) drKill(w); }
function trAsk(K) { // ask the worker for one problem (unless one is on the way; none while reviewing missed problems)
  const S = K.s;
  if (S.want || S.group === 'missed') return;
  const w = trWorker(K);
  if (!w) { if (!S.err) S.err = `${K.name} needs Web Workers and the solver, which this browser doesn't allow.`; if (S.phase === 'finding') K.render(); return; }
  S.want = S.gen; clearTimeout(S.idle);
  w.postMessage({ [K.x]: 1, gen: S.gen, group: S.group });
}
function trGot(K, m) {
  const S = K.s;
  if (!m || m.gen !== S.gen) return;
  if (m.p && typeof ltDescsIn === 'function') ltDescsIn(m.p.auction, m.p.vul, m.descs); // the worker explained the calls (perf14)
  S.want = 0; S.fails = 0; // the worker works
  if (!m.p) {
    if (m.error) S.err = 'The problem finder failed: ' + m.error;
    if (S.phase === 'finding') { if (S.err) K.render(); else trAsk(K); }
    else { clearTimeout(S.idle); S.idle = setTimeout(() => trDrop(K), TR_IDLE_MS); } // no spare this time: close when idle
    return;
  }
  if (S.phase === 'finding') { trShow(K, m.p, null, true); trAsk(K); } // and the next one, ready for later
  else { S.ahead = m.p; clearTimeout(S.idle); S.idle = setTimeout(() => trDrop(K), TR_IDLE_MS); }
}
function trShow(K, p, rev = null, soon = false) {
  const S = K.s;
  Object.assign(S, { p, pick: null, phase: 'ask', rev, lastRev: !!rev, missMsg: '' });
  K.render();
  if (!soon) { trFocus(K); return; }
  // shown from the worker's message: focusing at once would force the new layout inside that task (~25-35 ms at 4x
  // CPU the first time), so focus once it is painted, unless the player has moved on (perf14)
  const gen = S.gen, go = () => {
    const a = document.activeElement, r = trEl(K.id);
    if (gen === S.gen && S.p === p && S.phase === 'ask' && r && (!a || a === document.body || r.contains(a) || !a.getClientRects().length)) trFocus(K);
  };
  if (typeof requestAnimationFrame === 'function' && !document.hidden) requestAnimationFrame(() => setTimeout(go, 0)); else go();
}
// the saved missed problems (read once per visit) and saving them
function trMiss(K) { const S = K.s; if (!S.miss) S.miss = trMissClean(K.M, K.clean, typeof Local !== 'undefined' && Local.get(K.M.KEY)); return S.miss; }
function trMissSave(K, list) { // -> saved (false: storage full or blocked; the list still works for this visit)
  K.s.miss = list;
  try { localStorage.setItem(K.M.KEY, JSON.stringify({ v: 1, items: list })); return true; } catch (e) { return false; }
}
function trNext(K) {
  const S = K.s;
  if (!S.noW) S.err = '';
  const now = Date.now(), n = trStats(K).n, prev = S.rev;
  if (S.group === 'missed') { // reviewing: every saved problem in turn, no worker
    const it = trMissPick(K.groupOf, trMiss(K), now, n, 'all', prev, true);
    if (it) trShow(K, it.p, it.id);
    else { Object.assign(S, { phase: 'empty', p: null, pick: null, rev: null }); K.render(); trFocus(K); }
    return;
  }
  // a missed problem that is due comes back between new ones (never two in a row)
  const due = !S.lastRev && trMissPick(K.groupOf, trMiss(K), now, n, S.group, prev, false);
  if (due) { trShow(K, due.p, due.id); if (!S.ahead) trAsk(K); return; }
  if (S.ahead) { const p = S.ahead; S.ahead = null; trShow(K, p); trAsk(K); return; }
  Object.assign(S, { phase: 'finding', p: null, pick: null, rev: null, lastRev: false });
  K.render();
  trAsk(K);
}
// the problem-finding worker's side: messages flagged x ('df' or 'dc') get a problem from make
function trWorkerMain(x, make) {
  let mod = null, solve = null;
  self.onmessage = async e => {
    const m = e.data;
    if (m && m.wasm) { mod = mod || m.wasm; return; }
    if (!m || !m[x]) return;
    try {
      if (!solve) {
        if (!mod) mod = await WebAssembly.compile(await (await fetch('../wasm/compiled.wasm')).arrayBuffer());
        solve = ddSolver(create_dds_module, mod);
      }
      const t0 = Date.now();
      let p = null;
      while (!p && Date.now() - t0 < 20000) p = await make(solve, Math.random, 1, null, m.group || 'all');
      self.postMessage({ gen: m.gen, p, descs: p ? trDescs(p.auction, p.vul) : null }); // the calls explained here, not on the page (perf14)
    } catch (err) { self.postMessage({ gen: m.gen, p: null, error: String(err && err.message || err) }); }
  };
}
function trRenderScore(K) {
  const S = K.s, x = K.x, st = trStats(K), el = trEl(x + 'Score'); if (!el) return;
  const m = trMiss(K).length, o = trEl(x + 'Group') && trEl(x + 'Group').querySelector('option[value="missed"]');
  el.textContent = [st.n ? `Right ${st.good} of ${st.n} (${Math.round(100 * st.good / st.n)}%) · streak ${st.streak}` : '', m ? `to review ${m}` : ''].filter(Boolean).join(' · ');
  if (o) o.textContent = `Review missed (${m})`;
  if (trEl(x + 'Group') && trEl(x + 'Group').value !== S.group) trEl(x + 'Group').value = S.group;
}
// The screen with no problem on it (none to review, or one being found): -> true when so (rendered)
function trRenderWait(K, info, tab, box, auc) {
  const S = K.s, x = K.x;
  if (S.phase === 'empty') {
    info.innerHTML = `<p class="note" role="status">No missed problems to review. A problem you get wrong is saved here and comes back after a day or a few other problems.</p><div class="row"><button class="btn" data-${x}new="1">New problems</button></div>`;
    tab.innerHTML = box.innerHTML = ''; auc.style.minHeight = ''; setHTML(auc, '');
    return true;
  }
  if (S.phase === 'finding' || !S.p) {
    info.innerHTML = S.err ? `<p>${esc(S.err)}</p><div class="row"><button class="btn" data-${x}retry="1">Try again</button></div>` : `<p class="note">Finding a problem: the robots bid and play random deals until ${K.finding} matters…</p>`;
    tab.innerHTML = box.innerHTML = ''; const aucH = auc.firstChild || auc.style.minHeight ? auc.offsetHeight : 0; /* perf28: an empty auction box with no height held is 0 px high (phone and desktop): no forced layout on a screen's first open */ auc.style.minHeight = aucH ? auc.getBoundingClientRect().height + 'px' : ''; /* exact: offsetHeight rounds, a 1 px jump (round 25) */ setHTML(auc, aucH || !matchMedia('(max-width: 640px)').matches ? '' : `<div class="${x}-auc" style="visibility:hidden" aria-hidden="true">${auctionGridHTML({ seats: {}, auction: [], phase: 'done' }, [], 'N', 'None', 'S')}</div>`); /* round 25: nothing shown before (first problem, or after "Review missed" had none): an empty auction holds its place on phones */ // keep the old auction's space while waiting: phones show it above the table, which would jump up and back down (ux6)
    return true;
  }
  return false;
}
// the tricks before this one, leader's card first, the winner bold (open by default: you need them to count)
function trTricksHTML(K, p) {
  const full = p.tricks.filter(t => t.cards.length === 4);
  if (!full.length) return '';
  const rows = full.map((tr, n) => {
    const w = trickWinner(tr, p.contract.strain);
    return `<li><span class="note">${n + 1}.</span> ${tr.cards.map(pc => `<span class="${pc.seat === w ? K.x + '-win' : ''}" title="${SEAT_NAME[pc.seat]}">${pc.seat}&nbsp;${trCard(pc.card)}</span>`).join(' ')}</li>`;
  }).join('');
  // open on wide screens; on phones (auction and tricks above the hands) closed, so the problem shows without scrolling
  const open = typeof window === 'undefined' || !window.matchMedia || !window.matchMedia('(max-width: 640px)').matches;
  return `<details class="${K.x}-tricks"${open ? ' open' : ''}><summary>Tricks so far (${full.length})</summary><ol>${rows}</ol></details>`;
}
// a line of play, a trick per row (the trick in progress first)
function trLineHTML(K, line) {
  const rows = []; let row = [];
  const P = K.s.p, start = P.tricks.length && P.tricks[P.tricks.length - 1].cards.length < 4 ? P.tricks[P.tricks.length - 1].cards.length : 0;
  let k = start;
  for (const x of line) { row.push(`${x.seat}&nbsp;${trCard(x.card)}`); if (++k % 4 === 0) { rows.push(row.join(' ')); row = []; } }
  if (row.length) rows.push(row.join(' '));
  return rows.map(r => `<li>${r}</li>`).join('');
}
// The result after the card: K.side says whose tricks they are (base, need, res, gives, hidden, explain, robot, whose, lessons).
function trResultHTML(K) {
  const S = K.s, x = K.x, W = K.side, p = S.p, c = p.contract, dd = p.dd, base = W.base(p), need = W.need(c), pick = S.pick;
  const hi = dd[p.best[0]], mine = dd[pick], right = mine === hi;
  const res = n => W.res(base, n, need, c);
  const bestTxt = p.best.length === 1 ? trCard(p.best[0]) : p.best.length <= 4 ? trSort(p.best).map(trCard).join(' ') + ' (any of them)' : 'the right cards';
  const head = right
    ? `<p class="${x}-ok"><b>Right.</b> ${trCard(pick)} gives ${W.gives} ${base + hi} tricks: it ${res(hi)}.</p>`
    : `<p class="${x}-bad"><b>${trCard(pick)} costs ${trN(hi - mine, 'trick')}.</b> It gives ${W.gives} ${base + mine} tricks (${res(mine)}); ${bestTxt} ${p.best.length === 1 ? 'gives' : 'give'} ${base + hi} (${res(hi)}).</p>`;
  // tricks per card on this deal, best first, equal cards together
  const by = new Map();
  for (const y of p.legal) { const t = base + dd[y]; if (!by.has(t)) by.set(t, []); by.get(t).push(y); }
  const rows = [...by.entries()].sort((a, b) => b[0] - a[0]).map(([t, cs]) => `<tr><td class="num">${t}</td><td>${trSort(cs).map(y => `<span class="${y === pick ? x + '-youc' : ''}">${trCard(y)}</span>`).join(' ')}</td></tr>`).join('');
  // the check on layouts consistent with the auction and the play: the average of the right cards and the best wrong one
  const sm = p.samp, wrong = p.legal.filter(y => dd[y] < hi);
  const goodAvg = Math.min(...p.best.map(y => sm.avg[y])), bw = wrong.slice().sort((a, b) => sm.avg[b] - sm.avg[a])[0];
  const one = p.best.length === 1;
  const samp = `Not a guess: on ${sm.n} layouts of ${W.hidden} that fit the auction and the play so far (weighted by how well they explain ${W.explain}), ${one ? trCard(p.best[0]) : 'the right cards'} average${one ? 's' : ''} ${one ? '' : 'at least '}${(base + goodAvg).toFixed(1)} tricks${one ? `, and is the best card on ${sm.top[p.best[0]]} of the ${sm.n} layouts (counted unweighted)` : ''}; the best wrong card, ${trCard(bw)}, averages ${(base + sm.avg[bw]).toFixed(1)}.`;
  const lesson = W.lessons[p.kind.id];
  const robot = p.robot === pick ? '' : trRobotWrong(p) ? ` The robot ${W.robot} played ${trCard(p.robot)} here, which costs ${trN(hi - dd[p.robot], 'trick')}.` : ` The robot ${W.robot} played ${trCard(p.robot)}.`;
  // the line after your card (or a card equal to it), and after a right card or the most natural wrong one
  const lineOf = y => p.lines.find(l => l.cards.includes(y));
  const nat = trNatural({ play: { tricks: p.tricks } }, p.legal).filter(y => dd[y] < hi).sort((a, b) => dd[b] - dd[a] || rankOf(a) - rankOf(b));
  const other = right ? (dd[p.robot] < hi ? p.robot : nat[0] || wrong[0]) : p.best.slice().sort((a, b) => rankOf(a) - rankOf(b))[0];
  // a group's line starts with its lowest card: for an equal card, swap the two (equal cards are interchangeable)
  const lineFor = y => { const L = lineOf(y); if (!L) return null; const z = L.line[0].card; return L.line.map(e => e.card === z ? { ...e, card: y } : e.card === y ? { ...e, card: z } : e); };
  const L1 = lineFor(pick), L2 = lineFor(other);
  const lineBox = (L, lab) => L ? `<div><div class="lbl">${lab}</div><ol class="${x}-line">${trLineHTML(K, L)}</ol></div>` : '';
  return `<div class="bp-res">${head}${S.missMsg ? `<p class="note">${S.missMsg}</p>` : ''}
    <p><b>${p.kind.title}</b>${lesson ? ' ' + lesson : ''}${robot}</p>
    <table class="bp-cmp ${x}-cards"><tr><th class="num">Tricks</th><th>Your card</th></tr>${rows}</table>
    <p class="note">Tricks for ${W.whose} in the whole deal, double dummy (every hand known), after each card. ${samp}</p>
    <p class="note">Each line: best play by everyone (double dummy) from your card on.</p>
    <div class="${x}-lines">${lineBox(L1, `After your ${trCard(pick)}:`)}${lineBox(L2, `After ${trCard(other)} (${right ? 'wrong' : 'right'}):`)}</div>
    <details class="lt-deal"><summary>The deal</summary>${trDiagramHTML(K)}</details>
    <div class="row"><button class="btn primary" data-${x}next="1">Next problem</button></div></div>`;
}
function trDiagramHTML(K) {
  const P = K.s.p, H = P.hands, pts = cs => cs.reduce((n, x) => n + (TR_HCP[x[1]] || 0), 0);
  const h = s => `<div><div class="lbl">${SEAT_NAME[s]} · ${pts(H[s])} HCP</div>${rowsHTML(H[s])}</div>`;
  return `<div class="diagram ${K.x}-deal"><div></div>${h('N')}<div></div>${h('W')}<div class="lbl">${contractHTML(P.contract)}</div>${h('E')}<div></div>${h('S')}<div></div></div>`;
}
function trFocus(K) {
  const S = K.s, r = trEl(K.id); if (!r || !S.on) return;
  const b = r.querySelector(S.phase === 'done' ? `[data-${K.x}next]` : S.phase === 'empty' ? `[data-${K.x}new]` : `#${K.x}Table .rk.play`);
  if (!b) return;
  b.focus({ preventScroll: true });
  if (S.phase === 'done' && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
}
function trChoose(K, card) {
  const S = K.s;
  if (S.phase !== 'ask' || !S.p.legal.includes(card)) return;
  S.pick = card; S.phase = 'done';
  const right = S.p.dd[card] === S.p.dd[S.p.best[0]], st = trStats(K), now = Date.now();
  // a saved problem shown before it is due (Review missed) is practice: not in the score, and it can't move up a box
  const old = S.rev && trMiss(K).find(x => x.id === S.rev), due = !old || trMissDue(old, now, st.n);
  if (due) {
    st.n++; if (right) { st.good++; st.streak++; st.best = Math.max(st.best, st.streak); } else st.streak = 0;
    if (typeof Local !== 'undefined') Local.set('bridge-' + K.x, st);
    if (typeof progLog === 'function') progLog(K.prog, right); // feature: progress
  }
  // missed problems: a wrong new one is saved; a saved one moves up a box (when due) or back to box 0
  if (S.rev) {
    const g = trMissGrade(K.M, trMiss(K), S.rev, right, now, st.n, due), ok = g.early || trMissSave(K, g.list);
    S.missMsg = (due || g.early ? '' : 'Practice before it is due (not counted in your score). ') + trMissText(K.M, g.it, false, g.early, ok);
  } else if (!right) { const l = trMissAdd(K.M, trMiss(K), S.p, now, st.n); S.missMsg = trMissText(K.M, l[0], true, false, trMissSave(K, l)); }
  K.render(); trFocus(K);
}
function trClick(K, e) {
  const b = e.target.closest('button, [data-alert]'); if (!b) return;
  const d = b.dataset, x = K.x;
  if (b.id === x + 'Leave') trLeave(K);
  else if (d.play) trChoose(K, d.play);
  else if (d[x + 'next']) trNext(K);
  else if (d[x + 'new']) { trGroupReset(K); trNext(K); if (trEl(x + 'Group')) trEl(x + 'Group').focus({ preventScroll: true }); } // (the first card takes focus when the problem comes)
  else if (d[x + 'retry']) { Object.assign(K.s, { err: '', fails: 0, noW: false, want: 0 }); K.s.gen++; trDrop(K); trNext(K); }
  else if (d.alert) { if (trEl('explainPop')) hideExplain(); else showExplain(b, d.alert); }
  else return;
  e.stopPropagation();
}
// The page's hooks: the home button, hiding when another screen takes over, and the keys while the screen is open
// (the table's keys must not reach a table left open under it; Escape leaves, N next).
function trHooks(K) {
  if (typeof bxHideScreens === 'function' && typeof window !== 'undefined') {
    const base = bxHideScreens;
    bxHideScreens = function () { base(); trHide(K); }; // eslint-disable-line no-func-assign
  }
  if (typeof document === 'undefined') return;
  trGroupReset(K);
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest(`[data-${K.id}]`)) trStart(K); });
  window.addEventListener('keydown', e => {
    const el = trEl(K.id);
    if (!el || el.classList.contains('hidden') || (trEl('modalRoot') && trEl('modalRoot').firstChild)) return;
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') { if (trEl('explainPop')) hideExplain(); else trLeave(K); return; }
    if (e.repeat) { e.preventDefault(); return; }
    if (/input|select|textarea/i.test(e.target.tagName || '')) return;
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches && e.target.matches(`#${K.id} .agrid [data-alert]`)) { e.preventDefault(); if (trEl('explainPop')) hideExplain(); else showExplain(e.target, e.target.dataset.alert); return; }
    if (K.s.phase === 'done' && (e.key === 'n' || e.key === 'N')) { e.preventDefault(); trNext(K); }
  }, true);
}
if (typeof module !== 'undefined') module.exports = { TR_HCP, TR_RANKS, TR_MARGIN, TR_KEEP_OVER, TR_IDLE_MS, trAuction, trSeat, trTurn, trTry, trTable, trCopyTricks, trWon, trJob, trClasses, trNatural, trRobotWrong, trMissId, trMissDue, trEl, trCard, trSort, trFollow, trN, trDescs, trSuit, trSampled, trLine, trMake, trProbClean, trMissClean, trMissWhen, trMissAdd, trMissGrade, trMissPick, trMissText, trStats, trBuild, trGroupReset, trStart, trStop, trHide, trLeave, trWorker, trDrop, trAsk, trGot, trShow, trMiss, trMissSave, trNext, trWorkerMain, trRenderScore, trRenderWait, trTricksHTML, trLineHTML, trResultHTML, trDiagramHTML, trFocus, trChoose, trClick, trHooks };
