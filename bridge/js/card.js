/* feature: card */
// ===== The robots' system card (2/1 Game Forcing), like the ACBL convention card =====
// Opened from the More menu, the home page, or by tapping a robot's name plate. Read-only use of js/bidding.js:
// "Example" deals random hands until botCall makes the item's call, and shows that hand and the robot's explanation.
// Text: {S} {H} {D} {C} become suit symbols (hearts and diamonds red). Items: [text, mark, example]
// mark: 'a' alert (red, as on the ACBL card), 'n' announced (blue), '' natural or not alerted.
// example: the auction from dealer North, nobody vulnerable; the last call is the robot's, and its own earlier
// calls must be its robot calls too.
const SYSCARD = [
  ['General', [
    ['2/1 Game Forcing, five-card majors. IMP style: games on about 24 combined points.', ''],
    ['Robots explain every call when tapped. Red = alert, blue = announcement.', ''],
  ]],
  ['Openings', [
    ['1{H} / 1{S}: five cards, 12-21, or 10-11 by the rule of 20 (third seat: 11, or 10 by the rule of 19; fourth seat: 11+ and the rule of 15)', '', '1S'],
    ['1{D}: 4+ (3 only with 4-4-3-2)', '', '1D'],
    ['1{C}: 3+', '', '1C'],
    ['1NT: 15-17 balanced, may hold a five-card major', 'n', '1N'],
    ['2NT: 20-21 balanced', '', '2N'],
    ['2{C}: strong, artificial, 22+ or 9+ tricks. 2{D} waiting; 2NT rebid 22-24, 3NT 25-27 (after a positive response, the cheapest NT: balanced 22-27); 3{C} second negative over a major rebid', '', '2C'],
    ['2{D} / 2{H} / 2{S}: weak, 6 cards, 5-10 (7 when too weak for the three level). 2NT asks for a feature; a new major at the four level is to play (six cards, 12+)', '', '2H'],
    ['3-level: 7 cards (3{C} also a good six, not vulnerable). 4{H} / 4{S}: 8 cards', '', '3D'],
  ]],
  ['1NT and 2NT', [
    ['2{C} Stayman (2{H} may hold four spades too; 2{S} denies four hearts; also weak with both majors and short clubs). Smolen after 2{D} with 5-4 majors and game values; 2{H} / 2{S} over 2{D} = 5-4 invitational', '', '1N P 2C'],
    ['Smolen: 1NT-2{C}-2{D}-3{H} / 3{S} shows four there and five in the other major, game forcing', 'a', '1N P 2C P 2D P 3H'],
    ['After 1NT-2{C}-2{H} / 2{S}: 4NT without a fit is quantitative (16); the other major at the three level is a slam try with a fit (opener bids four of the agreed major, then 4NT asks for key cards)', 'a', '1N P 2C P 2H P 3S'],
    ['2{D} / 2{H}: Jacoby transfers, with a super-accept (four trumps and a maximum)', 'n', '1N P 2H'],
    ['2{S}: transfer to clubs (weak minor; bid 3{D} next to play diamonds)', 'a', '1N P 2S'],
    ['2NT: invitational, 8 (3NT with 9+)', '', '1N P 2N'],
    ['4{D} / 4{H}: Texas transfers', 'a', '1N P 4H'],
    ['4NT: quantitative, 16-17; also after a transfer (1NT-2{D}-2{H}-4NT, a 5-card suit)', '', '1N P 2H P 2S P 4N'],
    ['Texas, then 4NT: Roman Key Card Blackwood in the major (slam values with six or more)', '', '1N P 4H P 4S P 4N'],
    ['The same over 2NT, over 2{C}-2{D}-2NT one level higher (no minor transfer: 3{S} is natural), and over our 1NT overcall (15-18)', ''],
    ['They overcall our 1NT at the two level: lebensohl. 2-level suit to play, 3-level forcing, X penalty, 2NT relays to 3{C}; cue bid and 3NT directly deny a stopper', 'a', '1N 2S 2N'],
    ['After 1NT (2{D}) 2NT – 3{C} – 3{D}, responder shows a diamond stopper and a four-card major. Opener shows a four-card major below 3NT, hearts first with both', 'a'],
  ]],
  ['Responses', [
    ['1{H} / 1{S}-1NT: forcing one round, 6-12 (not forcing by a passed hand). 1{S}-1NT-3{H}: 4+ hearts, 17+, game forcing', 'n', '1S P 1N'],
    ['New suit at the two level: game forcing, 12+ (1{S}-2{H} shows five; not by a passed hand: its new suit at the two level shows 9-11 and six cards, not forcing). A jump shift is read as 17+, game forcing (the robots bid a 2/1 instead). Opener\'s notrump rebid after a 2/1: 2NT 11-14, 3NT 18-21, balanced or semi-balanced', '', '1S P 2C'],
    ['Single raise: 6-10 support points (also with four trumps and under 8 HCP); three of the major: limit raise (8-12 HCP), 4 trumps (3 by a passed hand); four of the major: preemptive, 5+ trumps', '', '1H P 3H'],
    ['Jacoby 2NT: 4+ trumps, game forcing. Opener: 3 of a new suit = singleton or void, 3M 17+, 3NT 14-16, 4M minimum', 'a', '1S P 2N'],
    ['Splinters: double jumps (1{H}-3{S} / 4{C} / 4{D}, 1{S}-4{C} / 4{D} / 4{H}): 4+ trumps, game values (11-15), a singleton or void', 'a', '1H P 4C'],
    ['Over 1{C} / 1{D}: majors up the line; 1{D}-2{C} game forcing; raises 6-10 and limit (10-12), five clubs over 1{C}; 1NT 6-10, 2NT 11-12, 3NT 13-15', '', '1D P 1H'],
    ['1{C} / 1{D}-1{H} / 1{S}-2 of the major (4 trumps, 11-15): three of the major invites with 11-12 support points (opener goes on with 13+), four of the major 13+', '', '1D P 1S P 2S P 3S'],
    ['Opener rebids: 1NT 11-14 (10 in third seat) and 2NT 18-19, balanced or 5-4-2-2, reverses 16+ forcing one round, jump shift game forcing', '', '1D P 1S P 1N'],
    ['New minor forcing after 1x-1y-1NT; elsewhere the fourth suit is artificial and game forcing', 'a', '1C P 1H P 1N P 2D'],
    ['Game-forcing auctions: a slow raise shows slam interest', ''],
  ]],
  ['Competitive bidding', [
    ['Overcalls: 1-level 8-17, five cards; 2-level 10-17, a good suit', '', 'P 1C 1S'],
    ['Weak jump overcalls: 5-10, six cards at the two level, seven at the three level (a good six-card minor when not vulnerable)', '', '1C 2S'],
    ['1NT overcall: 15-18 (11-15 balancing)', '', '1D 1N'],
    ['After our direct 1NT overcall, a human partner’s 3{H} or 3{S} in an unbid suit shows five or more cards and is game forcing', ''],
    ['Michaels cue bid: both majors over a minor; other major and a minor over a major (2NT asks); 5-5, 7-11 or 16+', '', '1C 2C'],
    ['Unusual 2NT: the two lowest unbid suits, 5-5, 7-11 or 16+', '', '1S 2N'],
    ['Takeout doubles; advancer\'s cue bid 12+, jumps 9-12', '', '1D X'],
    ['Cue bid of their suit by partner of the opener or of the overcaller: a limit raise or better (a major: 3+ trumps, 10+ counting shortness, 13+ at the three level; a minor: 4+, 11+)', '', '1H 1S 2S'],
    ['Negative doubles through 3{S} (with four of opener\'s minor and no four-card major, raise instead); opener reopens with a double when short in their suit', '', '1C 1S X'],
    ['Over their takeout double: XX 10+; Jordan 2NT limit raise or better; jump raise preemptive', 'a', '1H X 2N'],
    ['Support doubles and redoubles: after 1x-1{H} / 1{S} and their call up to 2{H}, opener\'s X / XX = exactly 3-card support', '', '1C P 1H 1S X'],
    ['Responsive doubles after partner\'s takeout double or overcall and their raise', '', '1H X 2H X'],
    ['Lebensohl after partner doubles their weak two: 2NT weak (0-5), relays to 3{C}; a three-level suit 6-11', 'a', '2S X P 2N'],
    ['Over their strong 2{C}: suit overcalls preemptive, double shows clubs', '', '2C X'],
    ['Their 1NT doubled by partner: penalty. Later doubles are penalty', ''],
    ['Partner\'s penalty double of their contract at the three level or higher is left in, except with 0-1 trumps and a 6+ card suit (or a void and a 5+ card suit): then we bid', ''],
    ['Penalty judgement: high-level doubles when the defence should beat it by enough to gain about 3.5 IMPs at the one and two level, 4.5 higher or against notrump (not instead of bidding our own game)', ''],
    ['Sacrifices against their suit game (never against notrump) with a long fit and little defence; vulnerability aware', ''],
  ]],
  ['Slams', [
    ['Roman Key Card Blackwood 1430: 5{C} 1/4, 5{D} 0/3/5, 5{H} 2 no queen, 5{S} 2 with it; next step asks for the queen (only with all key cards held); 5NT grand slam try. After any key-card answer (here or Kickback), another suit bid below five of the trump suit is to play: partner passes with 3+ cards in it, else bids five of the trump suit (six with 4 key cards over the 1-or-4 answer). Above five of the trump suit: five of a new suit asks for its king (partner bids seven of the trump suit with it, else six); six of a lower suit is to play (partner passes with 3+, else six of the trump suit); 6NT, 7NT, six of a higher suit and seven of another suit are to play', '', '1S P 2N P 3N P 4N'],
    ['Opposite the 1-or-4 answer (5{C}, or the first Kickback step) the asker with one key card signs off in five of the trump suit and partner with 4 key cards bids six. With all key cards and the trump queen: seven from about 35 points together, 33 with a known 9-card fit', 'a', '1S P 2N P 3N P 4N P 5C P 5S'],
    ['When they interfere over our key-card ask (4NT or Kickback): over a double the answers are unchanged; over a bid, double shows 0, 2 or 4 key cards and pass 1, 3 or 5 (DEPO); the asker bids the slam only with all key cards, else defends (doubles, or passes partner\'s double)', 'a', '1S P 2N P 3S P 4N 5D'],
    ['With hearts as trumps, 5{H} shows 2 key cards with or without the queen (so we can stop in 5{H}); holding all key cards, 5{S} then asks for the queen: 5NT with it, 6{H} without, 7{H} with it and two side kings (or one and five trumps)', 'a', '1H P 3H P 4N P 5H'],
    ['Kickback for a minor: where 4NT would be key-card Blackwood for clubs (diamonds), 4{D} (4{H}) asks for key cards instead, once either of us has bid the minor naturally (no raise needed; 4{D} is Kickback even over our own diamonds; 4{H} not when we have bid hearts). Answers by steps: 1/4, 0/3/5, 2 no queen, 2 with it; the next step asks for the queen; two key cards missing: five of the minor (4NT, when it is not the queen ask, is to play). For diamonds when 4{H} is not available, 4{S} is Kickback: 4NT 1/4, 5{C} 0/3/5, 5{D} 2 (with all key cards 5{H} asks for the queen)', 'a', '1D P 2C P 3C P 4D'],
    ['Control ask before key cards: with slam values and one side suit with no ace or king, four of that suit asks partner for a control there (ace, king, singleton or void): with one partner bids the next step (then 4NT), without one signs off. Also with spades as trumps where the call has no other meaning (not a control bid); it can take over a natural new suit at the four level. With hearts trumps, 4{S} has no step: with the control partner shows key cards at once (4NT 1/4, 5{C} 0/3/5, 5{D} 2), without it 5{H}', 'a', '1N P 4D P 4H P 4S'],
    ['Control bids (first or second round) cheapest first once a major is agreed in a game-forcing auction', ''],
    ['Gerber 4{C} over 1NT / 2NT is answered from a human partner, never used by the robots', ''],
    ['Quantitative 4NT when no suit is agreed and partner last bid notrump', ''],
  ]],
  ['Leads and carding', [
    ['Top of a sequence (KQJ, QJT, KQT); the middle of an interior sequence (KJT, QT9, AJT against NT)', ''],
    ['Against suits, the ace from AK and never underled; top of a doubleton', ''],
    ['Fourth best from an honour; second highest from three or four small', ''],
    ['Leads chosen by simulation of the auction, steered by a book-style prior', ''],
    ['Signals: standard attitude, high (7 or higher) encourages, low discourages', ''],
  ]],
  ['Not played', [
    ['Inverted minors, Drury, Bergen raises, serious 3NT, Last Train, Exclusion Blackwood, DONT, Cappelletti, Leaping Michaels, Rosenkranz', ''],
  ]],
];

const syscardSyms = s => s.replace(/\{([SHDC])\}/g, (_, x) => x === 'H' || x === 'D' ? `<span class="red">${SYM[x]}</span>` : SYM[x]);
const syscardEsc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const syscardCall = c => c === 'P' ? '<span class="sc-p">Pass</span>' : c === 'X' ? 'X' : c === 'XX' ? 'XX' : c[0] + (c[1] === 'N' ? 'NT' : syscardSyms(`{${c[1]}}`));

function syscardHTML() {
  let k = 0;
  return `<h3>System card</h3><p class="note sc-key">2/1 Game Forcing. <span class="sc-a">Red</span>: alert. <span class="sc-n">Blue</span>: announced.</p>
    <label class="sc-search">Search calls and conventions <input type="search" id="scSearch" placeholder="Stayman, 2♣" autocomplete="off"></label>
    <p class="note" id="scMatches" role="status"></p><div class="sc">${SYSCARD.map(([title, items]) => `<section><h3>${title}</h3><ul>${items.map(([t, mark, ex]) => {
    const id = k++;
    const text = syscardSyms(syscardEsc(t));
    return `<li${mark ? ` class="sc-${mark}"` : ''}>${text}${ex ? ` <button class="sc-ex" data-scex="${id}" aria-expanded="false">Example</button><div class="sc-out hidden" id="scout${id}"></div>` : ''}</li>`;
  }).join('')}</ul></section>`).join('')}</div>`;
}

function syscardSearchText(text) {
  return text.toLowerCase()
    .replace(/\{([shdc])\}/g, '$1')
    .replace(/[♠♥♦♣][\uFE0E\uFE0F]?/g, suit => 'shdc'['♠♥♦♣'.indexOf(suit[0])])
    .replace(/\b([1-7])\s*(no[\s\-\u2010\u2011]*trump|nt?|spades?|hearts?|diamonds?|clubs?|[shdc])\b/g, (_, level, strain) => level + strain[0])
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function wireSyscardSearch(box) {
  const field = box.querySelector('#scSearch'), count = box.querySelector('#scMatches');
  const sections = [...box.querySelectorAll('.sc section')].map((section, i) => {
    const [title, items] = SYSCARD[i];
    const rows = [...section.querySelectorAll('li')].map((el, j) => [el, syscardSearchText(title + ' ' + items[j][0]).split(' ')]);
    return { section, rows };
  });
  field.addEventListener('input', () => {
    const query = syscardSearchText(field.value);
    const terms = query ? query.split(' ') : [];
    let matches = 0;
    for (const { section, rows } of sections) {
      let found = false;
      for (const [el, words] of rows) {
        const match = terms.every(term => words.some(word => word.startsWith(term)));
        el.hidden = !match;
        if (match) { found = true; matches++; }
      }
      section.hidden = !found;
    }
    count.textContent = terms.length ? (matches ? `${matches} matching ${matches === 1 ? 'entry' : 'entries'}` : 'No matching entries') : '';
  });
}

// deal until the robot makes the call; returns { hand, seat, auction, alert } or null
const SYSCARD_EXAMPLE_MS = 1500;
function syscardExample(spec, ms = SYSCARD_EXAMPLE_MS) {
  const calls = spec.split(' '), target = calls.length - 1;
  const seatAt = i => SEATS[i % 4];
  const seat = seatAt(target);
  const auction = calls.map((c, i) => ({ by: seatAt(i), call: c }));
  const own = []; for (let i = target; i >= 0; i -= 4) own.unshift(i);
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const hand = deal()[seat];
    let ok = true;
    for (const i of own) { const r = botCall(hand, seat, 'N', auction.slice(0, i), 'None'); if (!r || r.call !== calls[i]) { ok = false; break; } }
    if (ok) {
      let alert = '';
      try { alert = typeof describeCall === 'function' ? describeCall(auction, target, 'None') || '' : ''; } catch (e) { alert = ''; }
      return { hand, seat, auction, alert };
    }
  }
  return null;
}

// Worker-backed in browsers. A short-tasks fallback keeps keyboard and scroll responsive when workers are unavailable.
function findSyscardExample(spec, complete) {
  let worker, timer, stopped = false;
  const stop = () => {
    stopped = true;
    clearTimeout(timer);
    worker?.terminate();
  };
  const finish = result => {
    if (stopped) return;
    stop();
    complete(result);
  };
  const fallback = () => {
    clearTimeout(timer);
    worker?.terminate();
    worker = null;
    const deadline = performance.now() + SYSCARD_EXAMPLE_MS;
    const step = () => {
      const left = deadline - performance.now();
      if (left <= 0) { finish(null); return; }
      let result;
      try { result = syscardExample(spec, Math.min(left, 6)); }
      catch (e) { finish(null); return; }
      if (result) finish(result);
      else timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
  };
  try {
    worker = new Worker('js/syscard-worker.js');
    worker.onmessage = e => finish(e.data);
    worker.onerror = e => { e.preventDefault(); if (!stopped) fallback(); };
    worker.postMessage(spec);
    timer = setTimeout(fallback, SYSCARD_EXAMPLE_MS + 1500);
  } catch (e) { fallback(); }
  return stop;
}

function syscardExHTML(r) {
  if (!r) return `<p class="note">No hand found this time. <button class="sc-ex" data-scagain="1">Try again</button></p>`;
  const bySuit = SUITS.map(s => {
    const cs = r.hand.filter(c => c[0] === s).map(c => rankLabel(c[1])).join(' ') || '—';
    return `<div>${syscardSyms(`{${s}}`)} ${cs}</div>`;
  }).join('');
  const seats = ['W', 'N', 'E', 'S'];
  // auction grid W N E S, dealer North (West's first cell empty)
  const rows = []; let row = [''];
  r.auction.forEach((a, i) => { row.push(i === r.auction.length - 1 ? `<b>${syscardCall(a.call)}</b>` : syscardCall(a.call)); if (row.length === 4) { rows.push(row); row = []; } });
  if (row.length) { while (row.length < 4) row.push(''); rows.push(row); }
  const grid = `<table class="sc-auc"><tr>${seats.map(s => `<th>${s}</th>`).join('')}</tr>${rows.map(rw => `<tr>${rw.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</table>`;
  const hc = hcp(r.hand);
  return `<div class="sc-deal"><div class="sc-hand"><div class="note">${SEAT_NAME[r.seat]}, ${hc} HCP</div>${bySuit}</div>${grid}</div>${r.alert ? `<p class="note">${syscardSyms(syscardEsc(r.alert).replace(/[♠♥♦♣]/g, m => `{${'SHDC'['♠♥♦♣'.indexOf(m)]}}`))}</p>` : ''}<p><button class="sc-ex" data-scagain="1">Another</button></p>`;
}

function showSystemCard() {
  const box = modal(syscardHTML());
  box.querySelector('.box').classList.add('sc-box');
  wireSyscardSearch(box);
  const specs = SYSCARD.flatMap(([, items]) => items.map(([, , spec]) => spec));
  let active = null;
  const cancel = () => {
    if (!active) return;
    const { stop, button, out, observer, previousAgain, status } = active;
    active = null;
    stop();
    observer.disconnect();
    button.setAttribute('aria-expanded', 'false');
    out.classList.add('hidden');
    previousAgain?.removeAttribute('aria-disabled');
    status.remove();
  };
  const run = (button, out, previousAgain) => {
    if (active?.out === out) return;
    cancel();
    button.setAttribute('aria-expanded', 'true');
    out.classList.remove('hidden');
    const status = document.createElement(previousAgain ? 'span' : 'p');
    status.className = 'note';
    status.setAttribute('role', 'status');
    status.textContent = previousAgain ? ' Dealing…' : 'Dealing…';
    if (previousAgain) {
      // Keep the example's height while dealing so a scrolled dialog keeps its position.
      previousAgain.setAttribute('aria-disabled', 'true');
      previousAgain.after(status);
    } else {
      out.replaceChildren(status);
    }
    const observer = new MutationObserver(() => { if (!box.isConnected) cancel(); });
    observer.observe(box.parentNode, { childList: true });
    const stop = findSyscardExample(specs[+button.dataset.scex], result => {
      observer.disconnect();
      active = null;
      if (!out.isConnected) return;
      const refocus = previousAgain && document.activeElement === previousAgain;
      out.innerHTML = syscardExHTML(result);
      const again = out.querySelector('[data-scagain]');
      again.addEventListener('click', () => run(button, out, again));
      if (refocus) again.focus({ preventScroll: true });
    });
    active = { button, out, observer, stop, previousAgain, status };
  };
  box.querySelectorAll('[data-scex]').forEach(b => b.addEventListener('click', () => {
    const out = box.querySelector('#scout' + b.dataset.scex);
    const open = b.getAttribute('aria-expanded') === 'true';
    if (open && active?.button === b) { cancel(); return; }
    b.setAttribute('aria-expanded', open ? 'false' : 'true');
    if (out.firstElementChild) { out.classList.toggle('hidden', open); return; }
    run(b, out);
  }));
}

// Open it from any [data-syscard] control, or by tapping a robot's name plate at the table.
if (typeof document !== 'undefined') document.addEventListener('click', e => {
  if (e.target.closest('[data-syscard]')) { showSystemCard(); return; }
  const p = e.target.closest('#felt .plate');
  if (!p) return;
  try {
    const sl = p.querySelector('.sl'), seat = sl && sl.textContent.trim();
    const t = typeof T !== 'undefined' ? T : null;
    const o = t && t.seats && t.seats[seat];
    if ((o && o.kind === 'robot') || (t && t.subs && t.subs[seat])) showSystemCard();
  } catch (err) { /* not a robot plate */ }
});

if (typeof module !== 'undefined') module.exports = { SYSCARD, syscardExample };
