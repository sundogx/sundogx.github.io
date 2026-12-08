// ===== Convention practice (feature: conventions) =====
// Deals on which the robots' own auction uses a chosen convention for N-S (you are South): Stayman, transfers,
// Jacoby 2NT, splinters, key-card Blackwood, Michaels, negative doubles... Found by dealing at random and letting the
// robots bid all four hands (botCall, read-only) until a call by North or South carries that convention's
// explanation. Used two ways:
// - Bidding practice (js/bidpractice.js): a "Deals" menu picks the convention; after the auction the board shows
//   where the convention came in the robots' auction, whether your call there matched, and a short note on how the
//   robots play it. A tally per convention is kept in this browser (localStorage bridge-conv-score).
// - Options > Deals in practice > "A convention": full practice boards (you bid and play) dealt the same way.
// Home page > "Conventions" opens Bidding practice with the last convention (Stayman the first time).
// Loaded after the page's scripts (index.html's perf15 loader); uses their helpers at run time.

const CONVS = [ // id, name, the robots' explanation it starts with, needs opponents who bid, a quick test a deal must pass
  // (hands' cvInfo by seat; only deals that pass are bid, which makes rare conventions about 5x quicker to find), the note
  ['stayman', 'Stayman', /^Stayman/, false, h => cvAny(h, i => i.hcp >= 15 && i.bal) && cvAny(h, i => i.L.S >= 4 || i.L.H >= 4),
    'Over partner\'s 1NT (15-17) or 2NT, 2♣ (3♣) asks for a four-card major: 2♦ none, 2♥ hearts (may also hold spades), 2♠ spades without four hearts. Bid it with game or invitational values and a four-card major (or weak with both majors and a club shortage, to pass the answer). With 5-4 in the majors and game values, after 2♦ jump in the four-card major (Smolen); 2♥/2♠ over 2♦ is 5-4 and invitational. After 2♥/2♠ with no fit, 4NT is quantitative (invites 6NT); with a fit and slam values the other major is an artificial slam try (partner bids four of the agreed major, then 4NT asks for key cards).'],
  ['transfer', 'Jacoby and Texas transfers', /^(Transfer|Texas transfer): \d+\+ (hearts|spades)/, false, h => cvAny(h, i => i.hcp >= 15 && i.bal) && cvAny(h, i => i.L.S >= 5 || i.L.H >= 5),
    'Over 1NT, 2♦ shows 5+ hearts and 2♥ 5+ spades, at any strength; opener completes the transfer (with four trumps and a maximum, a super-accept at the three level). Then responder passes when weak, bids 2NT or three of the major to invite, 3NT to offer a choice of games. 4♦/4♥ (Texas) transfer to game with a six-card major.'],
  ['minor', 'Minor-suit transfer', /^Transfer to /, false, h => cvAny(h, i => i.hcp >= 15 && i.bal) && cvAny(h, i => i.L.C >= 6 || i.L.D >= 6),
    'Over 1NT, 2♠ transfers to clubs with a weak hand and a long minor: opener bids 3♣, and responder passes with clubs or bids 3♦ to play there.'],
  ['j2nt', 'Jacoby 2NT', /^Jacoby /, false, h => cvFit(h, (o, r, M) => o.L[M] >= 5 && o.hcp >= 10 && r.L[M] >= 4 && r.hcp >= 12),
    'Over 1♥/1♠, 2NT shows four or more trumps and game values (game forcing). Opener shows a singleton or void by bidding it at the three level; otherwise three of the major shows 17+, 3NT 14-16 and four of the major a minimum.'],
  ['splinter', 'Splinter raise', /^Splinter/, false, h => cvFit(h, (o, r, M) => o.L[M] >= 5 && o.hcp >= 10 && r.L[M] >= 4 && r.short <= 1 && r.hcp >= 9),
    'A double jump in a new suit over partner\'s 1♥/1♠ (1♥-3♠, 4♣, 4♦; 1♠-4♣, 4♦, 4♥) shows four or more trumps, game values and a singleton or void in the suit bid. Opener looks at his cards in that suit: little wasted there means slam may be on.'],
  ['rkcb', 'Key-card Blackwood', /^(Roman Key Card|Kickback)/, false, h => h.N.hcp + h.S.hcp >= 27,
    'Once a suit is agreed, 4NT asks for key cards (the four aces and the trump king), 1430: 5♣ 1 or 4, 5♦ 0, 3 or 5, 5♥ 2 without the trump queen, 5♠ 2 with it. The next step asks for the queen. Two key cards missing: stop at five; over 1 or 4 the asker with one key card stops at five, and partner with 4 bids six. With hearts as trumps, 5♥ shows 2 key cards with or without the queen, so the asker can stop in 5♥; holding all key cards, the asker bids 5♠ to ask for the queen (5NT with it, 6♥ without, 7♥ with it and two side kings or one and five trumps). With a minor as the key-card suit, 4♦ (clubs) or 4♥ (diamonds) is Kickback instead of 4NT (not over a heart suit we bid), answered by steps (1 or 4, 0/3/5, 2 without the queen, 2 with it), so the answers stay below six. With diamonds and 4♥ not available (hearts bid by us), 4♠ is Kickback: 4NT 1 or 4, 5♣ 0/3/5, 5♦ 2. If they double the ask, the answers are unchanged; if they bid over it, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO), and the asker bids the slam only with all key cards, else defends.'],
  ['ctrl', 'Control bids', /^Control bid/, false, h => h.N.hcp + h.S.hcp >= 25 && cvFit(h, (o, r, M) => o.L[M] + r.L[M] >= 8),
    'With a major agreed and slam interest, a new suit below four of the major shows first- or second-round control (ace, king, singleton or void), cheapest first. With every suit controlled between the hands, 4NT asks for key cards; without interest, sign off in four of the major.'],
  ['s2c', 'Strong 2♣', /^Strong and artificial/, false, h => cvAny(h, i => i.hcp >= 20),
    '2♣ is the one strong opening: 22+ points, or nine or more tricks. Partner bids 2♦ (waiting) with most hands, a good five-card suit with 8+ points. After 2♣-2♦ a major rebid is forcing and 3♣ is the second negative; 2NT shows 22-24, 3NT 25-27.'],
  ['weak2', 'Weak twos', /^Weak two/, false, h => cvAny(h, i => i.long >= 6 && i.hcp <= 11),
    '2♦, 2♥ or 2♠ shows a six-card suit (seven when it is too weak for the three level) and 5-10 points. Partner raises to block, bids game to make or to sacrifice, or asks with 2NT for a feature (an outside ace or king with a maximum). A new major at the four level (six cards, 12+) is to play.'],
  ['twoone', 'Two over one', /^Two over one/, false, h => h.N.hcp + h.S.hcp >= 24,
    'In 2/1 a new suit at the two level over partner\'s one-level opening, unpassed, is game forcing (12+). With less, start with 1NT (forcing one round over a major) or a one-level suit.'],
  ['nmf', 'New minor forcing', /^New minor forcing/, false, h => h.N.hcp + h.S.hcp >= 22,
    'After 1x-1y-1NT, responder bids two of the unbid minor to ask opener for three-card support for his major or the other major, with invitational or better values.'],
  ['fsf', 'Fourth suit forcing', /^Fourth suit forcing/, false, h => h.N.hcp + h.S.hcp >= 23,
    'When three suits have been bid, the fourth is artificial and game forcing: it asks opener to describe further (a stopper for notrump, support, or more length).'],
  ['tox', 'Takeout doubles', /^(Takeout double|Reopening double)/, true, null,
    'Over their opening, double asks partner to bid an unbid suit: opening values and shortness in their suit, or a strong hand. Partner bids, jumps with 9-12, and cue bids their suit with 12+.'],
  ['negx', 'Negative doubles', /^Negative double/, true, null,
    'Partner opened and they overcalled: double shows values and length in the unbid suits: four cards in an unbid major, both majors, or the minors. A new suit instead shows five or more. With four of opener\'s minor and no four-card major, raise instead.'],
  ['supx', 'Support doubles', /^Support (re)?double/, true, h => cvFit(h, (o, r, M) => o.L[M] === 3 && o.hcp >= 11 && r.L[M] >= 4),
    'After 1x-1♥/1♠ and an overcall up to 2♥ (or a double), opener doubles (redoubles) to show exactly three-card support; a raise shows four.'],
  ['wjo', 'Weak jump overcalls', /^Weak jump overcall/, true, h => cvAny(h, i => i.long >= 6),
    'A jump overcall is weak, 5-10 points: a six-card suit at the two level, seven at the three level (a good six-card minor when not vulnerable). It takes the opponents\' room away.'],
  ['twosuit', 'Michaels and Unusual 2NT', /^(Michaels|Unusual )/, true, h => cvAny(h, i => i.two5),
    'Two-suited overcalls. A cue bid of their minor shows both majors; of their major, the other major and a minor (advancer bids 2NT to ask which). A jump to 2NT shows the two lowest unbid suits, 5-5 or better.'],
  ['cue', 'Cue-bid raises', /^Cue bid: \d+\+ (spades|hearts|diamonds|clubs), limit raise/, true, null,
    'After they overcall, a cue bid of their suit by partner of the opener or of the overcaller shows a limit raise or better in partner\'s suit (in a major: 3+ trumps and 10+ points counting shortness, 13+ at the three level; in a minor: 4+ trumps, 11+); a jump raise is preemptive.'],
  ['leb', 'Lebensohl', /^Lebensohl/, true, h => cvAny(h, i => i.hcp >= 15 && i.bal) || h.E.long >= 6 || h.W.long >= 6,
    'After they overcall our 1NT at the two level: a new suit at two is to play, at three forces to game, double is penalty; 2NT asks opener for 3♣, then responder passes or signs off, invites, or shows game values with a stopper; bid directly, the cue bid and 3NT deny a stopper ("fast denies"). After partner doubles their weak two, 2NT is weak (0-5 points) and asks for 3♣; a three-level suit shows 6-11.'],
];
const cvInfo = cards => { // high-card points, suit lengths, balanced, longest and shortest suit, two 5+ suits
  const L = { S: 0, H: 0, D: 0, C: 0 }; let p = 0;
  for (const c of cards) { L[c[0]]++; p += { A: 4, K: 3, Q: 2, J: 1 }[c[1]] || 0; }
  const ls = Object.values(L).sort((a, b) => b - a);
  return { hcp: p, L, long: ls[0], short: ls[3], two5: ls[1] >= 5, bal: ls[3] >= 2 && (ls[0] <= 4 || (ls[0] === 5 && ls[1] === 3)) };
};
const cvAny = (h, f) => f(h.N) || f(h.S);
const cvFit = (h, f) => ['S', 'H'].some(M => f(h.N, h.S, M) || f(h.S, h.N, M)); // f(one hand, its partner, a major)

const Conv = {
  MS: 200, // a deal search waits this long at most (Bidding practice finds the next deal while you read the result)
  get: id => CONVS.find(c => c[0] === id) || null,
  name: id => { const c = Conv.get(id); return c ? c[1] : ''; },
  // the robots' auction; unc: East and West pass throughout (Bidding practice's "Uncontested")
  auction(hands, dealer, vul, unc) {
    const au = [];
    while (!auctionOver(au) && au.length < 60) {
      const s = auctionTurn(dealer, au);
      if (unc && (s === 'E' || s === 'W')) { au.push({ by: s, call: 'P' }); continue; }
      const r = botCall(hands[s], s, dealer, au, vul);
      au.push(r.alert ? { by: s, call: r.call, alert: r.alert } : { by: s, call: r.call });
    }
    return au;
  },
  // the first call by North or South in the auction that is the convention, or -1
  at(id, au) { const c = Conv.get(id); return c ? au.findIndex(a => (a.by === 'N' || a.by === 'S') && a.alert && c[2].test(a.alert)) : -1; },
  // South's key call: the convention itself when South bid it, else South's first call after it (the answer); -1 if none
  key(au, at) { if (at < 0) return -1; if (au[at].by === 'S') return at; for (let i = at + 1; i < au.length; i++) if (au[i].by === 'S') return i; return -1; },
  // a deal for this board on which the robots use the convention: { hands, auction, at, tries } or null after ms
  find(id, dealer, vul, { unc = false, ms = Conv.MS, rand } = {}) {
    const c = Conv.get(id); if (!c) return null;
    if (c[3]) unc = false; // a competitive convention needs opponents who bid
    const end = Date.now() + ms;
    for (let n = 1; ; n++) {
      const hands = rand ? deal(rand) : deal();
      const ok = !c[4] || c[4]({ N: cvInfo(hands.N), S: cvInfo(hands.S), E: cvInfo(hands.E), W: cvInfo(hands.W) });
      if (ok) {
        const au = Conv.auction(hands, dealer, vul, unc), at = Conv.at(id, au);
        if (at >= 0 && Conv.key(au, at) >= 0) return { hands, auction: au, at, tries: n, unc };
      }
      if (Date.now() > end) return null; // every deal: one find is one main-thread task, so a slow phone mustn't overshoot
    }
  },
  // did the auction reach South's key call the robots' way, with the robots' call there?
  judge(yours, robots, key) {
    if (key < 0) return null;
    for (let i = 0; i < key; i++) if (!yours[i] || yours[i].call !== robots[i].call) return { reached: false, right: false };
    return { reached: !!yours[key], right: !!yours[key] && yours[key].call === robots[key].call };
  },
  score: {},
  load() { try { Conv.score = JSON.parse(localStorage.getItem('bridge-conv-score') || '{}') || {}; } catch (e) { Conv.score = {}; } },
  tally(id, right) {
    const s = Conv.score[id] || (Conv.score[id] = { n: 0, right: 0 });
    s.n++; if (right) s.right++;
    try { localStorage.setItem('bridge-conv-score', JSON.stringify(Conv.score)); } catch (e) { }
  },
  selHTML(id, cur, first) {
    return `<select id="${id}" aria-label="Convention">${first ? `<option value="">${first}</option>` : ''}${CONVS.map(c => `<option value="${c[0]}" ${cur === c[0] ? 'selected' : ''}>${c[1]}</option>`).join('')}</select>`;
  },
};

// ----- in the page -----
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  Conv.load();
  try { Conv.id = localStorage.getItem('bridge-conv') || ''; } catch (e) { Conv.id = ''; }
  if (!Conv.get(Conv.id)) Conv.id = '';
  const setId = id => { Conv.id = Conv.get(id) ? id : ''; try { localStorage.setItem('bridge-conv', Conv.id); } catch (e) { } };
  // when a convention was last chosen or practised (bridge-conv-t, ms): the idle first-deal search below runs only for recent use /* feature: polish29 */
  const used = () => { if (Conv.id) try { localStorage.setItem('bridge-conv-t', String(Date.now())); } catch (e) { } };
  const cvEsc = s => String(s ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const cvSym = s => cvEsc(s).replace(/[♥♦]/g, x => `<span class="red">${x}</span>`);
  const callHTML = call => typeof bpCallHTML === 'function' ? bpCallHTML(call) : cvEsc(call);

  // Bidding practice: the Deals menu in its top bar
  Conv.bpBuild = function (sec) {
    if (!sec || sec.querySelector('#bpConv')) return;
    const bar = sec.querySelector('.topbar'), unc = bar && bar.querySelector('.bp-unc'); if (!bar) return;
    const lab = document.createElement('label');
    lab.className = 'row note bp-conv';
    lab.innerHTML = `Deals ${Conv.selHTML('bpConv', Conv.id, 'Any deal')}`;
    bar.insertBefore(lab, unc || bar.querySelector('#bpLeave'));
    // round 26: "Uncontested" is ignored for a competitive convention (find: it needs opponents who bid): say so by the tick
    const note = document.createElement('span'), box = unc && unc.querySelector('input');
    note.className = 'note bp-uncnote'; note.id = 'bpUncNote';
    const upd = (on = typeof BP !== 'undefined' && BP.uncontested) => { const c = Conv.get(Conv.id), show = !!(on && c && c[3]); note.hidden = !show; note.textContent = show ? `(not for ${c[1]}: it needs opponents who bid)` : ''; };
    if (unc) { unc.after(note); box.addEventListener('change', e => upd(e.target.checked)); upd(); }
    lab.querySelector('select').addEventListener('change', e => {
      setId(e.target.value); used(); if (unc) upd();
      if (typeof BP === 'undefined' || !BP.on) return;
      BP.next = null; // the deal found ahead was for the old choice
      // before your first call, the current deal is replaced; otherwise the choice starts with the next deal
      if (!BP.done && !BP.auction.some(a => a.by === 'S')) { bpNext(); if (typeof bpFocusBox === 'function') bpFocusBox(); }
    });
  };
  // Bidding practice's deal object for a find result r (null: nothing in time, a random deal marked so bpNext says so)
  Conv.bpFound = function (board, dealer, vul, r, id, hands) {
    if (!r) { if (!hands) return { convMiss: Conv.name(id) }; if (typeof requestDD === 'function') requestDD(hands, true); return { board, hands, dealer, vul, convMiss: Conv.name(id) }; }
    if (typeof requestDD === 'function') requestDD(r.hands, true);
    return { board, hands: r.hands, dealer, vul, unc: r.unc, conv: { id, auction: r.auction, at: r.at, counted: false } };
  };
  // Bidding practice's next deal (bpDeal): null for "Any deal"; { convMiss } when nothing turned up in time.
  // The one found ahead as the auction ends (bpFinish) is asked of the worker: a stand-in { cvq } that bpNext swaps for
  // the answer (Conv.settle). Otherwise (the Deals menu, Uncontested, no worker) it is found here.
  Conv.bpDeal = function (board) {
    if (!Conv.id) return null;
    const dealer = boardDealer(board), vul = boardVul(board), unc = typeof BP !== 'undefined' && BP.uncontested;
    if (Conv.ahead) {
      const q = Conv.ask(Conv.id, dealer, vul, unc);
      if (q) { const p = { board, hands: deal(), dealer, vul, cvq: q }; q.cb = () => { if (typeof BP !== 'undefined' && BP.next === p) BP.next = Conv.settle(p); }; return p; } // swapped in (its analysis started) as the answer comes
    }
    return Conv.bpFound(board, dealer, vul, Conv.find(Conv.id, dealer, vul, { unc }), Conv.id);
  };
  // the stand-in's deal: the worker's answer, or (not answered yet, or the worker failed) found here as before
  Conv.settle = function (p) {
    const q = p.cvq;
    const r = q.done && q.r !== undefined ? q.r : (q.cb = null, Conv.find(q.id, p.dealer, p.vul, { unc: q.unc }));
    return Conv.bpFound(p.board, p.dealer, p.vul, r, q.id, p.hands);
  };
  Conv.bpInfo = bp => bp.conv ? ` ${Conv.name(bp.conv.id)} deal.` : '';
  // the part of Bidding practice's result about the convention
  Conv.bpResultHTML = function (bp) {
    const cv = bp.conv; if (!cv || !bp.done) return '';
    const c = Conv.get(cv.id); if (!c) return '';
    const au = bp.robotAuction && bp.robotAuction.length ? bp.robotAuction : cv.auction;
    let at = Conv.at(cv.id, au); if (at < 0) return ''; // (the robots' auction is the same as when the deal was found)
    const key = Conv.key(au, at), j = Conv.judge(bp.auction, au, key), a = au[at];
    if (j && !cv.counted) { cv.counted = true; Conv.tally(cv.id, j.right); if (typeof progLog === 'function') progLog('conv', j.right); /* feature: progress */ }
    const who = a.by === 'S' ? 'South (the robot in your seat)' : 'North (your partner)';
    const kc = au[key];
    let verdict;
    if (!j) verdict = '';
    else if (j.right) verdict = `<p class="cv-ok">Your ${callHTML(kc.call)} there was the robots' call.</p>`;
    else if (j.reached) verdict = `<p class="cv-no">There you bid ${callHTML(bp.auction[key].call)}; the robots bid ${callHTML(kc.call)}.</p>`;
    else verdict = `<p class="cv-no">Your auction went another way before that point.</p>`;
    const line = au.map((x, i) => `<span class="${i === at || i === key ? 'cv-hl' : ''}">${callHTML(x.call)}</span>`).join(' ');
    const s = Conv.score[cv.id];
    return `<div class="cv-res"><h2>${cvEsc(c[1])}</h2>
      <p>In the robots' auction ${who} bid ${callHTML(a.call)}: ${cvSym(a.alert)}.${key !== at ? ` South answered ${callHTML(kc.call)}${kc.alert ? ': ' + cvSym(kc.alert) : ''}.` : ''}</p>
      <p class="note cv-au">${line}</p>${verdict}
      <p class="note">${cvSym(c[5])}</p>
      ${s ? `<p class="note">${cvEsc(c[1])} so far: ${s.right} of ${s.n} right.</p>` : ''}</div>`;
  };

  // Options > Deals in practice > "A convention"
  if (typeof DEAL_TYPES !== 'undefined' && !DEAL_TYPES.some(x => x[0] === 'conv')) DEAL_TYPES.push(['conv', 'A convention']);
  if (typeof practiceDeal === 'function') {
    const base = practiceDeal;
    practiceDeal = function (t, kind = Prefs.deals, budget) { // eslint-disable-line no-func-assign
      if (kind !== 'conv') return base(t, kind, budget);
      const id = Conv.get(Prefs.dealConv) ? Prefs.dealConv : 'stayman', q = Conv.ppre;
      // the deal found ahead in the worker for this board (the next board's, asked as the last one was dealt), else found here
      const r = q && q.done && q.r !== undefined && q.id === id && q.dealer === t.dealer && q.vul === t.vul ? q.r : (q && (q.cb = null), Conv.find(id, t.dealer, t.vul));
      Conv.ppre = Conv.ask(id, boardDealer(t.board + 1), boardVul(t.board + 1), false);
      if (r) return r.hands;
      if (typeof toast === 'function') toast(`No ${Conv.name(id)} deal turned up in time, so this one is random`);
      return null;
    };
  }
  if (typeof dealsOptionsHTML === 'function') {
    const baseH = dealsOptionsHTML, baseW = dealsOptionsWire;
    dealsOptionsHTML = function () { // eslint-disable-line no-func-assign
      const h = baseH.apply(this, arguments), on = Prefs.deals === 'conv';
      const row = `<div id="optDealConv" class="row" style="gap:8px;margin:0 0 8px;flex-wrap:wrap;${on ? '' : 'display:none'}"><span>Convention</span>${Conv.selHTML('optConv', Conv.get(Prefs.dealConv) ? Prefs.dealConv : 'stayman')}<span class="note">The robots' auction uses it for your side.</span></div>`;
      return h.replace('<label class="row" style="gap:8px;margin-bottom:8px;flex-wrap:nowrap', row + '<label class="row" style="gap:8px;margin-bottom:8px;flex-wrap:nowrap');
    };
    dealsOptionsWire = function (m) { // eslint-disable-line no-func-assign
      baseW.apply(this, arguments);
      const d = m.querySelector('#optDeals'), row = m.querySelector('#optDealConv'), s = m.querySelector('#optConv');
      if (!d || !row || !s) return;
      d.addEventListener('change', e => { row.style.display = e.target.value === 'conv' ? '' : 'none'; if (e.target.value === 'conv' && !Prefs.dealConv) { Prefs.dealConv = s.value; savePrefs(); } });
      s.addEventListener('change', e => { Prefs.dealConv = e.target.value; savePrefs(); });
    };
  }

  // ----- the search in a worker (js/conv-worker.js, the same Conv.find) /* feature: convworker29 */ -----
  // The robots' auctions on random deals (35-40 ms at 4x CPU, up to Conv.MS) run off the page's main thread: Bidding
  // practice's next deal is asked for as the auction ends, the first one as you open it (and already when you point at
  // or press the button), the next practice board's while you play. Without workers (or after a worker error), or when
  // the answer hasn't come when the deal is wanted, it is found here as before. A seed gives the same deal as here.
  Conv.wait = new Map(); Conv.n = 0;
  Conv.worker = function () {
    if (Conv.w || Conv.wFail || typeof Worker === 'undefined') return Conv.w;
    let w;
    try { w = Conv.w = new Worker('js/conv-worker.js'); } catch (e) { Conv.wFail = true; return null; }
    // a worker already dropped must not touch the new one
    w.onmessage = e => { if (Conv.w !== w) return; const m = e.data, q = Conv.wait.get(m.k); if (!q) return; Conv.wait.delete(m.k); if (m.error) console.error(m.error); q.end(m.error ? undefined : m.r); if (!Conv.wait.size) Conv.idle(); };
    w.onerror = e => { if (e && e.preventDefault) e.preventDefault(); if (Conv.w !== w) return; Conv.wFail = true; Conv.drop(); }; // what it owed is found here
    return w;
  };
  Conv.idle = () => { clearTimeout(Conv.it); Conv.it = setTimeout(() => { if (!Conv.wait.size) Conv.drop(); }, 60e3); }; // the worker goes after a minute unused
  Conv.drop = function () {
    const qs = [...Conv.wait.values()]; Conv.wait.clear(); clearTimeout(Conv.it);
    if (Conv.w) { const w = Conv.w; Conv.w = null; w.onmessage = null; w.onerror = e => e.preventDefault(); /* a load error after terminate is not a page error */ try { w.terminate(); } catch (e) { } }
    for (const q of qs) q.end(undefined);
  };
  // a search asked of the worker: { id, dealer, vul, unc, done, r, cb } (r: find's result; undefined if the worker failed),
  // or null without the worker
  Conv.ask = function (id, dealer, vul, unc, seed) {
    const c = Conv.get(id); if (!c) return null;
    if (c[3]) unc = false;
    const w = Conv.worker(); if (!w) return null;
    const q = { id, dealer, vul, unc: !!unc, done: false, r: undefined, cb: null, end(r) { if (q.done) return; q.done = true; q.r = r; if (q.cb) q.cb(r); } }, k = ++Conv.n;
    Conv.wait.set(k, q); clearTimeout(Conv.it);
    try { w.postMessage({ k, id, dealer, vul, unc: !!unc, ms: Conv.MS, seed }); } catch (e) { Conv.wait.delete(k); return null; }
    return q;
  };
  const same = (q, id, dealer, vul, unc) => q && q.id === id && q.dealer === dealer && q.vul === vul && q.unc === (!!unc && !Conv.get(id)[3]) && (!q.done || q.r !== undefined);
  // round 38: js/bidpractice.js loads on first tap too, before or after this file: whichever runs second wraps its
  // functions here (bidpractice.js calls Conv.hookBP at its end)
  Conv.hookBP = () => {
    if (Conv.hooked || typeof startBidPractice !== 'function') return;
    Conv.hooked = true;
    // Bidding practice's next deal is asked for as its auction ends (bpFinish calls bpDeal), and swapped in by bpNext
    const baseFinish = bpFinish, baseNext = bpNext;
    bpFinish = function () { Conv.ahead = true; try { return baseFinish.apply(this, arguments); } finally { Conv.ahead = false; } }; // eslint-disable-line no-func-assign
    bpNext = function () { if (BP.next && BP.next.cvq) BP.next = Conv.settle(BP.next); return baseNext.apply(this, arguments); }; // eslint-disable-line no-func-assign
    // Opening Bidding practice with a convention chosen: the screen opens when the worker has the first deal (or after
    // 1.5 s, finding it here). Moving to another control or pressing Escape cancels the opening.
    const nextQ = () => { const b = BP.board + 1; return [Conv.id || 'stayman', boardDealer(b), boardVul(b), BP.uncontested]; };
    {
      const baseStart = startBidPractice;
      const launchers = '[data-conv], #bidPracticeBtn';
      const status = document.createElement('div');
      status.className = 'sr';
      status.setAttribute('role', 'status');
      document.body.appendChild(status);
      let cancelOpening = null;
      startBidPractice = function () { // eslint-disable-line no-func-assign
        if (Conv.opening) return;
        used();
        if (!Conv.id || BP.next || BP.on) return baseStart.apply(this, arguments);
        const [id, dealer, vul, unc] = nextQ(), board = BP.board + 1;
        const q = same(Conv.pre, id, dealer, vul, unc) ? Conv.pre : Conv.ask(id, dealer, vul, unc);
        Conv.pre = null;
        if (!q) return baseStart.apply(this, arguments);
        let t = 0;
        cancelOpening = () => {
          clearTimeout(t);
          q.cb = null;
          Conv.opening = null;
          cancelOpening = null;
          status.textContent = '';
          status.className = 'sr';
        };
        const go = r => {
          if (Conv.opening !== q) return;
          cancelOpening();
          if (r !== undefined) BP.next = Conv.bpFound(board, dealer, vul, r || null, id, r ? null : deal());
          baseStart();
          const s = document.getElementById('bpConv'); if (s) s.value = Conv.id;
        };
        Conv.opening = q;
        if (q.done) return go(q.r);
        status.className = 'toast';
        status.textContent = `Looking for a ${Conv.name(id)} deal…`;
        q.cb = go;
        t = setTimeout(() => {
          if (Conv.opening !== q) return;
          Conv.wFail = true; // don't create another worker if this one goes away
          go(undefined);
        }, 1500);
      };
      document.addEventListener('focusin', e => {
        if (cancelOpening && !e.target.closest?.(launchers)) cancelOpening();
      }, true);
      const cancelOnOtherControl = e => {
        if (cancelOpening && !e.target.closest?.(launchers) && e.target.closest?.('button, a, input, select, textarea, summary, [role="button"]')) cancelOpening();
      };
      for (const ev of ['pointerdown', 'click']) document.addEventListener(ev, cancelOnOtherControl, true);
      document.addEventListener('keydown', e => { if (e.key === 'Escape') cancelOpening?.(); }, true);
      // pointing at or pressing the button starts the search, so the deal is often there by the click
      const warm = e => {
        const b = e.target.closest && e.target.closest(launchers); if (!b || BP.on || BP.next || Conv.opening) return;
        if (!b.matches('[data-conv]') && !Conv.id) return;
        const [id, dealer, vul, unc] = nextQ(); if (!same(Conv.pre, id, dealer, vul, unc)) Conv.pre = Conv.ask(id, dealer, vul, unc);
      };
      for (const ev of ['pointerdown', 'mouseover', 'focusin']) document.addEventListener(ev, warm, { capture: true, passive: true });
      // someone who has practised conventions in the last 14 days: the first deal is found in idle time a few seconds after
      // the page loads (not for an old choice: that would start the worker on every visit, polish29)
      let last = 0; try { last = +localStorage.getItem('bridge-conv-t') || 0; } catch (e) { }
      if (Conv.id && Date.now() - last < 14 * 864e5) {
        const idle = () => { if (!BP.on && !BP.next && !Conv.opening && !Conv.pre) { const [id, dealer, vul, unc] = nextQ(); Conv.pre = Conv.ask(id, dealer, vul, unc); } };
        setTimeout(() => typeof requestIdleCallback === 'function' ? requestIdleCallback(idle, { timeout: 5000 }) : idle(), 3000);
      }
    }
  };
  Conv.hookBP();

  // Home page > Convention practice: Bidding practice with the last convention, Stayman the first time
  window.startConventions = function () {
    if (typeof startBidPractice !== 'function') return;
    if (!Conv.id) setId('stayman');
    // a deal found for an earlier choice is dropped (one asked for this convention as the last board ended is kept)
    if (typeof BP !== 'undefined' && !BP.on && !(BP.next && BP.next.cvq && same(BP.next.cvq, Conv.id, BP.next.dealer, BP.next.vul, BP.uncontested))) BP.next = null;
    startBidPractice();
    const s = document.getElementById('bpConv'); if (s) s.value = Conv.id;
  };
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('[data-conv]')) window.startConventions(); });
  { const sec = document.getElementById('bidPractice'); if (sec) Conv.bpBuild(sec); } // Bidding practice opened before this file ran
}

if (typeof module !== 'undefined') module.exports = { Conv, CONVS, cvInfo };
