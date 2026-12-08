// ======================= Challenge a friend (feature: challenge) =======================
// You and a friend play the same boards against the robots, each sitting South, and compare in IMPs, as BBO's and
// Funbridge's challenges do. No server: a challenge is a seed and a board count (4 or 8). Its boards are dealt in the
// page from the seed ('ch:<id>' through js/table.js startBoard's seeded path, as the daily deals), so everyone who
// opens the link gets the same deals, dealers and vulnerability.
// The link (#ch=…) carries the seed and every player's boards: the calls and the cards (plus the tricks agreed in a
// claim). Opening it deals each board again and replays them with the engine's rules (an illegal call or card drops
// that board), so the scores are worked out here, never read from the link. A friend plays the boards, sees how
// everyone did, and sends the link on or back: players are merged by id, so a link can go round a group.
// Other players' results stay hidden until you have played every board. Undo, hints, the learning aids and Skip deal
// are off at a challenge table, and the robots play at the usual strength (js/learn.js Learn.ok).
// Kept in this browser: 'bt:chal' (the last 20 challenges, players and boards in link form) and 'bt:chal-table:<id>'
// (each unfinished challenge's table, so a reload, Leave or another challenge started mid-board loses nothing; one
// key each, so a move rewrites only its own table; dropped when the challenge is finished or leaves the list).
// Hooks (one line each, marked feature: challenge): index.html (a button in Play with friends and in More; its perf15 loader
// loads this file after the page, at once for a #ch= link), js/render.js
// (resultBanner: resultButtons; render: onRender; the Undo button), js/app.js (hintOK), js/learn.js (Learn.ok),
// js/skip.js (Skip.ok). tests/challengetest.js checks the pure parts.

const Chal = {
  SIZES: [4, 8],
  KEEP: 20,
  KEY: 'bt:chal', TKEY: 'bt:chal-table',
  newId: () => Array.from({ length: 10 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 32)]).join(''),
  seed: id => 'ch:' + id,
  pid: () => String(me.id || '').slice(0, 12) || 'local',

  // ---- a board in link form: [calls, cards, tricks after a claim] ----
  // calls: '1S', 'P', 'X', 'R' (redouble) run together; cards: the engine's two-letter cards ('SA') run together
  encBoard(h) {
    const a = h.auction.map(x => x.call === 'XX' ? 'R' : x.call).join('');
    const cards = (h.tricks || []).flatMap(tr => tr.cards.map(pc => pc.card));
    const b = [a, cards.join('')];
    if (h.contract && cards.length < 52) b.push(h.declTricks);
    return b;
  },
  // The board dealt from the seed, with these calls and cards replayed by the rules; null if anything is illegal.
  decBoard(id, board, b) {
    if (!Array.isArray(b) || typeof b[0] !== 'string' || typeof b[1] !== 'string') return null;
    const dealer = boardDealer(board), vul = boardVul(board);
    const hands = deal(seededRand(Chal.seed(id) + ':' + board));
    const calls = b[0].match(/[1-7][CDHSN]|P|X|R/g) || [];
    if (calls.join('') !== b[0]) return null;
    const auction = [];
    for (const c0 of calls) {
      const call = c0 === 'R' ? 'XX' : c0;
      if (auctionOver(auction) || !isLegalCall(dealer, auction, call)) return null;
      auction.push({ call, by: auctionTurn(dealer, auction) });
    }
    if (!auctionOver(auction)) return null;
    const contract = finalContract(auction);
    const play = { tricks: [] };
    if (b[1].length % 2 || (!contract && b[1])) return null;
    for (let i = 0; i < b[1].length; i += 2) {
      const card = b[1].slice(i, i + 2), seat = playTurn(play, contract);
      if (!legalPlays(hands, play, contract, seat).includes(card)) return null;
      applyPlay(play, contract, seat, card);
    }
    let declTricks = null;
    if (contract) {
      const n = b[1].length / 2, won = tricksWon(play, contract);
      if (n === 52) declTricks = won.decl;
      else {
        const k = b[2], left = 13 - won.decl - won.def;
        if (!Number.isInteger(k) || k < won.decl || k > won.decl + left) return null; // a claim: within what was left
        declTricks = k;
      }
    }
    return { board, dealer, vul, hands, auction, contract, tricks: play.tricks, declTricks, scoreNS: contract ? scoreNS(contract, declTricks, vul) : 0 };
  },

  // ---- the link ----
  b64e(s) { const u = new TextEncoder().encode(s); let x = ''; for (const c of u) x += String.fromCharCode(c); return btoa(x).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); },
  b64d(s) { const x = atob(s.replace(/-/g, '+').replace(/_/g, '/')); return new TextDecoder().decode(Uint8Array.from(x, c => c.charCodeAt(0))); },
  encode: c => Chal.b64e(JSON.stringify({ v: 1, s: c.s, n: c.n, p: c.p.map(p => ({ i: p.i, m: p.m, b: p.b })) })),
  // a challenge from a link, checked: { s, n, p: [{ i, m, b: [board in link form or null] }] }
  decode(str) {
    const o = JSON.parse(Chal.b64d(str));
    if (!o || o.v !== 1 || typeof o.s !== 'string' || !/^[A-Z0-9]{6,16}$/.test(o.s) || !Chal.SIZES.includes(o.n) || !Array.isArray(o.p)) throw new Error('bad challenge');
    const p = o.p.slice(0, 12).filter(x => x && typeof x.i === 'string' && x.i && Array.isArray(x.b)).map(x => ({
      i: x.i.slice(0, 16), m: String(x.m || 'Player').replace(/[\u0000-\u001f\u007f]/g, '').slice(0, 20) || 'Player',
      b: Array.from({ length: o.n }, (_, k) => Chal.decBoard(o.s, k + 1, x.b[k]) ? x.b[k] : null),
    }));
    return { s: o.s, n: o.n, p };
  },
  url: c => `${location.origin}${location.pathname}#ch=${Chal.encode(c)}`,
  // what a link adds to what this browser has: new players, and boards a known player has played since
  merge(c, inc, me) {
    for (const q of inc.p) {
      if (q.i === me) continue; // your own boards are kept here, never taken from a link
      const p = c.p.find(x => x.i === q.i);
      if (!p) c.p.push({ i: q.i, m: q.m, b: q.b.slice() });
      else { p.m = q.m; q.b.forEach((b, k) => { if (b && !p.b[k]) p.b[k] = b; }); }
    }
    return c;
  },

  // ---- scores ----
  // Every pair of players who both played a board: IMPs on N-S scores. A player's board score is the average over the
  // others who played it (with two players, the IMPs between them); the total adds them up.
  score(c) {
    const boards = c.p.map(p => p.b.map((b, k) => b ? Chal.decBoard(c.s, k + 1, b) : null));
    const imps = c.p.map(() => Array(c.n).fill(null)), total = c.p.map(() => 0), played = boards.map(bs => bs.filter(Boolean).length);
    for (let k = 0; k < c.n; k++) {
      for (let i = 0; i < c.p.length; i++) {
        const h = boards[i][k]; if (!h) continue;
        const vs = boards.map((bs, j) => j !== i && bs[k] ? toImps(h.scoreNS - bs[k].scoreNS) : null).filter(v => v !== null);
        if (!vs.length) continue;
        const v = Math.round(vs.reduce((a, x) => a + x, 0) / vs.length * 10) / 10;
        imps[i][k] = v; total[i] = Math.round((total[i] + v) * 10) / 10;
      }
    }
    return { boards, imps, total, played };
  },

  // ---- kept in this browser ----
  all() { const a = Local.get(Chal.KEY); return Array.isArray(a) ? a.filter(c => c && c.s && Array.isArray(c.p)) : []; },
  get: id => Chal.all().find(c => c.s === id) || null,
  put(c) {
    c.at = Date.now();
    const a = Chal.all().filter(x => x.s !== c.s); a.unshift(c);
    Local.set(Chal.KEY, a.slice(0, Chal.KEEP));
    for (const x of a.slice(Chal.KEEP)) Chal.dropTable(x.s);
  },
  mine: c => c.p.find(p => p.i === Chal.pid()),
  ensureMe(c) {
    let p = Chal.mine(c);
    if (!p) { p = { i: Chal.pid(), m: me.name || 'You', b: Array(c.n).fill(null) }; c.p.unshift(p); }
    if (me.name) p.m = me.name;
    return p;
  },
  doneCount: p => p ? p.b.filter(Boolean).length : 0,
  isDone: c => { const p = Chal.mine(c); return !!p && Chal.doneCount(p) >= c.n; },

  // ---- the table ----
  on: t => !!(t && t.local && t.challenge),
  tkey: id => Chal.TKEY + ':' + id,
  dropTable(id) {
    try { localStorage.removeItem(Chal.tkey(id)); const o = Local.get(Chal.TKEY); if (o && o.challenge === id) localStorage.removeItem(Chal.TKEY); } catch (e) { /* storage blocked */ }
  },
  savedTable(id) {
    let t = Local.get(Chal.tkey(id));
    if (!t) { const o = Local.get(Chal.TKEY); if (o && o.challenge === id) t = o; } // (kept before round 32: one table for all)
    return t && t.challenge === id && t.local && t.seats && t.hands && Array.isArray(t.history) && Array.isArray(t.chat) && t.play ? t : null;
  },
  // a name typed in the home page's box counts, even if Save name wasn't pressed (as practice)
  typedName() { const typed = $('nameInput').value.trim().slice(0, 20); if (typed && typed !== me.name) { me.name = typed; saveMe(); } },
  play(id) {
    Chal.typedName();
    if (T && !T.local && mySeat(T) && (T.phase === 'auction' || T.phase === 'play')) { toast('Finish the board you are playing first'); return; }
    const c = Chal.get(id); if (!c) return;
    const p = Chal.ensureMe(c); Chal.put(c);
    const k = Chal.doneCount(p);
    if (k >= c.n) { Chal.results(id); return; }
    if ($('modalRoot').firstChild) closeModal();
    const nm = me.name || 'You', s = Chal.savedTable(id);
    if (s && s.board === k + 1 && s.phase !== 'done') { s.seats.S = { kind: 'human', id: me.id, name: nm }; openTable(s); return; }
    const others = c.p.filter(x => x !== p).map(x => x.m);
    const t = newTable({ name: others.length ? `Challenge from ${others[0]}` : 'Challenge', local: true });
    t.challenge = id; t.seed = Chal.seed(id); t.oneOff = true; t.chalN = c.n;
    t.seats = { N: { kind: 'robot' }, E: { kind: 'robot' }, S: { kind: 'human', id: me.id, name: nm }, W: { kind: 'robot' } };
    t.board = k; // the next board you haven't played
    startBoard(t);
    openTable(t);
  },
  // called from js/render.js render(): your finished boards go into the challenge, and the table is kept
  lastSave: '',
  onRender(t) {
    if (!Chal.on(t)) return;
    const c = Chal.get(t.challenge);
    if (c) {
      const p = Chal.ensureMe(c);
      let changed = false;
      for (const h of t.history) {
        if (h.replayOf || h.board < 1 || h.board > c.n || p.b[h.board - 1]) continue;
        p.b[h.board - 1] = Chal.encBoard(h); changed = true;
      }
      if (changed) Chal.put(c);
    }
    const key = t.id + ':' + t.version + ':' + t.history.length;
    if (key === Chal.lastSave) return;
    Chal.lastSave = key;
    if (c && Chal.isDone(c)) Chal.dropTable(t.challenge); // nothing left to come back to
    else Local.set(Chal.tkey(t.challenge), { ...t, history: t.history.slice(-8), chat: t.chat.slice(-40), claim: null });
  },
  // the result panel: Board k of n and Next, or after the last board Results and Send
  resultButtons(t, go) {
    if (!Chal.on(t)) return go;
    const n = t.chalN || 8;
    if (t.board < n) return `<p class="chl">Board ${t.board} of ${n}</p>${go}`;
    return `<p class="chl">That's all ${n} boards.</p><div class="row"><button class="btn primary" data-chres="${esc(t.challenge)}">Results</button></div>`;
  },

  // ---- the page ----
  sgn: v => v > 0 ? '+' + v : v < 0 ? '−' + -v : '0',
  imps: v => `${Chal.sgn(v)} IMP${Math.abs(v) === 1 ? '' : 's'}`,
  names(c) { const o = c.p.filter(p => p.i !== Chal.pid()).map(p => p.m); return o.length ? o.join(', ') : 'No one yet'; },
  status(c) {
    const p = Chal.mine(c), k = Chal.doneCount(p);
    if (k < c.n) return k ? `Board ${k + 1} of ${c.n}` : `${c.n} boards`;
    const s = Chal.score(c), i = c.p.indexOf(p);
    return c.p.some((q, j) => j !== i && s.played[j]) ? Chal.imps(s.total[i]) : 'Waiting';
  },
  // Home and More: start one, or open one of yours
  show() {
    if ($('modalRoot').firstChild) closeModal();
    Chal.typedName();
    const list = Chal.all();
    const rows = list.map(c => `<tr class="click" data-chopen="${esc(c.s)}" tabindex="0"><td>${esc(Chal.names(c))}</td><td class="num">${esc(Chal.status(c))}</td></tr>`).join('');
    const sizes = Chal.SIZES.map((n, i) => `<label class="chsz"><input type="radio" name="chN" value="${n}"${i === 0 ? ' checked' : ''}><span>${n} boards</span></label>`).join('');
    const m = modal(`<h3>Challenge a friend</h3>
      <p>You both play the same boards against the robots, sitting South, then compare in IMPs.</p>
      ${me.name ? '' : '<input type="text" id="chName" maxlength="20" placeholder="Your name" aria-label="Your name" autocomplete="nickname" style="max-width:220px;margin-bottom:8px">'}
      <div class="row chszs" role="radiogroup" aria-label="Boards">${sizes}</div>
      <div class="row"><button class="btn primary" id="chNew">Start</button></div>
      <p class="note">Send the link when you've played. Undo, hints and the learning aids are off.</p>
      ${rows ? `<h3 style="font-size:16px;margin-top:14px">Your challenges</h3><table class="reslist chlist"><tr><th>Against</th><th class="num"><span class="sr">Progress</span></th></tr>${rows}</table>` : ''}`);
    m.querySelector('#chNew').addEventListener('click', () => {
      const nm = m.querySelector('#chName');
      if (nm) { const v = nm.value.trim().slice(0, 20); if (!v) { toast('Enter your name first'); nm.focus(); return; } me.name = v; saveMe(); $('nameInput').value = v; }
      const n = +m.querySelector('input[name="chN"]:checked').value;
      const c = { s: Chal.newId(), n, p: [] }; Chal.ensureMe(c); Chal.put(c);
      Chal.play(c.s);
    });
    Chal.wireRows(m);
  },
  wireRows(m) {
    m.querySelectorAll('[data-chopen]').forEach(r => {
      const go = () => { const c = Chal.get(r.dataset.chopen); if (c) Chal.isDone(c) ? Chal.results(c.s) : Chal.play(c.s); };
      r.addEventListener('click', go);
      r.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
    });
  },
  // a link opened: keep what it brings, then offer to play or show the results
  fromLink(str) {
    Chal.typedName();
    let inc; try { inc = Chal.decode(str); } catch (e) { toast('That challenge link is damaged'); return; }
    const c = Chal.merge(Chal.get(inc.s) || { s: inc.s, n: inc.n, p: [] }, inc, Chal.pid());
    Chal.put(c);
    if (Chal.isDone(c)) { Chal.results(c.s); return; }
    const p = Chal.mine(c), k = Chal.doneCount(p);
    const from = c.p.filter(q => q.i !== Chal.pid()).map(q => q.m);
    const m = modal(`<h3>Challenge</h3>
      <p><b>${esc(from.join(', ') || 'A friend')}</b> challenge${from.length === 1 ? 's' : ''} you to ${c.n} boards against the robots, compared in IMPs.</p>
      ${me.name ? '' : '<input type="text" id="chName" maxlength="20" placeholder="Your name" aria-label="Your name" autocomplete="nickname" style="max-width:220px;margin-bottom:8px">'}
      <div class="row"><button class="btn primary" id="chGo">${k ? `Continue (board ${k + 1})` : 'Play'}</button></div>
      <p class="note">Their results show when you've played all ${c.n}.</p>`);
    m.querySelector('#chGo').addEventListener('click', () => {
      const nm = m.querySelector('#chName');
      if (nm) { const v = nm.value.trim().slice(0, 20); if (!v) { toast('Enter your name first'); nm.focus(); return; } me.name = v; saveMe(); $('nameInput').value = v; }
      Chal.play(c.s);
    });
  },
  // everyone's boards side by side; a cell opens that player's board (calls and play)
  results(id) {
    const c = Chal.get(id); if (!c) return;
    const meI = c.p.indexOf(Chal.ensureMe(c)); Chal.put(c);
    const s = Chal.score(c), two = c.p.length === 2;
    const order = c.p.map((p, i) => i).sort((a, b) => a === meI ? -1 : b === meI ? 1 : s.total[b] - s.total[a]);
    const nm = i => i === meI ? 'You' : esc(c.p[i].m);
    const cell = (i, k) => {
      const h = s.boards[i][k];
      if (!h) return '<td class="chc none">—</td>';
      const r = h.contract ? `${cShort(h.contract)} ${resultText(h.contract, h.declTricks)}` : 'Pass';
      return `<td class="chc"><button class="chb" data-chb="${i}:${k}"><span><span class="sr">${i === meI ? 'Your' : esc(c.p[i].m) + "'s"} board ${k + 1}: </span>${r}</span><i>${Chal.sgn(h.scoreNS)}</i></button></td>`;
    };
    const others = s.played.some((n, j) => j !== meI && n);
    let head;
    if (!others) head = `<p class="chbig">Waiting for a friend</p><p class="note" style="margin-top:2px">Send them the link. When they've played, they send it back.</p>`;
    else if (two) { const v = s.total[meI], o = esc(c.p[1 - meI].m); head = `<p class="chbig">${v > 0 ? `You won by ${Chal.imps(v).slice(1)}` : v < 0 ? `${o} won by ${Chal.imps(-v).slice(1)}` : 'A tie'}</p>${s.played[1 - meI] < c.n ? `<p class="note" style="margin-top:2px">${o} has played ${s.played[1 - meI]} of ${c.n}.</p>` : ''}`; }
    else { const rank = 1 + c.p.filter((p, j) => s.total[j] > s.total[meI]).length; head = `<p class="chbig">You ${Chal.imps(s.total[meI])}, ${rank === 1 ? 'first' : rank === 2 ? 'second' : rank === 3 ? 'third' : rank + 'th'} of ${c.p.length}</p>`; }
    const cols = order;
    const rows = Array.from({ length: c.n }, (_, k) => `<tr><td>${k + 1}</td>${cols.map(i => cell(i, k)).join('')}${two && others ? `<td class="num"><b>${s.imps[meI][k] === null ? '' : Chal.sgn(s.imps[meI][k])}</b></td>` : ''}</tr>`).join('');
    const tot = others ? `<tr class="chtot"><td></td>${cols.map(i => `<td>${two ? '' : `<b>${Chal.sgn(s.total[i])}</b>`}</td>`).join('')}${two ? `<td class="num"><b>${Chal.sgn(s.total[meI])}</b></td>` : ''}</tr>` : '';
    const m = modal(redSym(`<h3>Challenge, ${c.n} boards</h3>${head}
      <div class="chwrap"><table class="reslist chres"><tr><th>Bd</th>${cols.map(i => `<th title="${nm(i)}">${nm(i)}</th>`).join('')}${two && others ? '<th class="num">IMPs</th>' : ''}</tr>${rows}${tot}</table></div>
      <div class="row" style="margin-top:10px"><button class="btn primary" id="chSend">Send link</button><button class="btn" id="chAll">All challenges</button></div>`));
    m.querySelector('#chSend').addEventListener('click', () => Chal.send(id));
    m.querySelector('#chAll').addEventListener('click', () => Chal.show());
    m.querySelectorAll('[data-chb]').forEach(b => b.addEventListener('click', () => {
      const [i, k] = b.dataset.chb.split(':').map(Number), h = s.boards[i][k];
      if (!h || typeof showSharedDeal !== 'function') return;
      showSharedDeal(h);
      // whose board it is, and the way back to the results
      const w = $('modalRoot').querySelector('.modal'); if (!w) return;
      const t = w.querySelector('h2, h3'); if (t) t.textContent = `${i === meI ? 'Your' : c.p[i].m + "'s"} board ${k + 1}`;
      const row = w.querySelector('#shPlay') && w.querySelector('#shPlay').parentNode;
      if (row) { const bk = document.createElement('button'); bk.className = 'btn small'; bk.id = 'chBack'; bk.textContent = 'Results'; bk.addEventListener('click', () => Chal.results(id)); row.prepend(bk); }
    }));
  },
  async send(id) {
    const c = Chal.get(id); if (!c) return;
    const url = Chal.url(c), text = `Bridge challenge: ${c.n} boards against the robots. Can you beat me?`;
    if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ title: 'Bridge challenge', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
    copyText(url);
  },
};
if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('[data-chal], [data-chres]'); if (!b) return;
    if (b.dataset.chres) Chal.results(b.dataset.chres); else Chal.show();
  });
  const fromHash = () => {
    const m = /^#ch=([A-Za-z0-9_\-]+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    let tries = 0; // your id is worked out as the page starts (js/app.js init): wait for it, as your boards are kept under it
    const go = () => { if (me.id || ++tries > 100) Chal.fromLink(m[1]); else setTimeout(go, 50); };
    go();
  };
  window.addEventListener('hashchange', fromHash);
  if (document.readyState === 'complete') setTimeout(fromHash, 0); else window.addEventListener('load', () => setTimeout(fromHash, 0)); // round 45: index.html may load this file after the load event
  // the styles live here, so the feature is one file
  const st = document.createElement('style');
  st.textContent = `.chl{margin:6px 0 2px;font-size:13px}.banner.result .chl + .row{margin-top:4px}
.chszs{gap:6px;margin:4px 0 10px}.chsz{display:inline-flex;cursor:pointer}.chsz input{position:absolute;opacity:0;pointer-events:none}
.chsz span{padding:6px 12px;border:1px solid var(--line);border-radius:6px;background:var(--panel)}.chsz input:checked + span{border-color:var(--brass);box-shadow:inset 0 0 0 1px var(--brass)}
.chsz input:focus-visible + span{outline:2px solid var(--brass);outline-offset:2px}
.chbig{font-size:22px;font-weight:700;margin:2px 0 0;font-variant-numeric:tabular-nums}
.chwrap{overflow-x:auto;margin-top:10px}.chres{font-variant-numeric:tabular-nums}.chres td,.chres th{white-space:nowrap}.chres th{max-width:7.5em;overflow:hidden;text-overflow:ellipsis}
.chres td.chc{padding:2px 3px}.chb{display:flex;align-items:baseline;justify-content:space-between;gap:12px;width:100%;min-height:34px;padding:3px 8px;border:1px solid var(--line);border-radius:5px;background:var(--panel);color:var(--ink);font:inherit;line-height:1.2;cursor:pointer;text-align:left}
.chb:hover{border-color:var(--brass)}.chb i{font-style:normal;font-size:13px;color:var(--ink-soft)}.chc.none{color:var(--ink-soft);padding-left:10px}
.chtot td{border-top:1px solid var(--line)}.chlist td.num{color:var(--ink-soft)}`;
  document.head.appendChild(st);
}

// round 45: index.html loads this file after the page (feature: perf15); its loader calls this after an early tap on Challenge a friend
function chalOpen() { Chal.show(); }

if (typeof module !== 'undefined') module.exports = { Chal };
