/* feature: showed */
// ===== What the bidding showed: every hand's calls and what they add up to, in one window =====
// Once the auction is over, a button under the auction (and More > Bidding summary) lists each hand in turn: its
// calls, each call's meaning (as tapping it in the auction says), and what all its calls show together by the
// robots' system (points, balanced, suit lengths: agg() over auctionMetas, as the robots read the auction in the play).
// Only what the auction already tells you: a hand is summed up when every call it made is explained to you by the
// system (robots' calls, and yours with a robot partner, as auctionCallPresentation in js/render.js decides); a
// person's calls at an online table show only their own alerts. BEN's calls show BEN's explanation, with no summary.
const Showed = {
  // { seat, label, calls: [{ call, text }], sum } per seat that made a call, dealer first; null without an auction
  model(t, auction = t.auction, vul = t.vul, viewer = mySeat(t)) {
    if (!auction || !auction.length) return null;
    let metas = null; try { metas = auctionMetas(auction.map(({ by, call }) => ({ by, call })), vul); } catch (e) { metas = null; }
    const descs = callDescriptions(auction, vul), seen = [];
    auction.forEach(a => { if (!seen.includes(a.by)) seen.push(a.by); });
    return seen.map(seat => {
      const idx = auction.map((a, i) => a.by === seat ? i : -1).filter(i => i >= 0);
      let system = true, ben = false;
      const calls = idx.map(i => {
        const a = auction[i], p = auctionCallPresentation(t, auction, i, viewer, descs[i] || {});
        const bySystem = !a.ben && (auction !== t.auction || (a.robot ?? auctionRobot(t, a.by)) || (seat === viewer && builtInRobotPartner(t, viewer)));
        if (!bySystem && a.call !== 'P') system = false;
        if (a.ben) ben = true;
        return { call: a.call, text: p.text || null };
      });
      let sum = '';
      if (system && metas) {
        try {
          const r = agg(idx.map(i => metas[i]));
          sum = [describePts(r.lo, r.hi), r.bal ? 'balanced' : '', ...describeLens(r).map(l => l.text)].filter(Boolean).join(', ');
        } catch (e) { sum = ''; }
      }
      const label = seat === viewer ? 'You' : SEAT_NAME[seat] + (viewer && seat === partnerOf(viewer) ? ' (partner)' : '');
      return { seat, label, calls, sum, system, ben, passed: calls.every(c => c.call === 'P') };
    });
  },
  callHTML(call) { // a suit bid is read as words ("2 spades"), as in js/bidreview.js
    if (bidValue(call) < 0) return callText(call);
    if (call[1] === 'N') return `${call[0]}NT`;
    return `<span aria-hidden="true">${call[0]}<span class="${isRed(call[1]) ? 'rs ' : ''}s-${call[1]}">${SYM[call[1]]}</span></span><span class="sr">${callWords(call)}</span>`;
  },
  // the hands one after another (a model from Showed.model)
  bodyHTML(m) {
    return `<div class="sw">${m.map(s => {
      const own = s.calls.filter(c => c.call !== 'P' || c.text);
      const list = own.length ? `<ul class="sw-calls">${own.map(c => `<li><b>${Showed.callHTML(c.call)}</b>${c.text ? ` <span class="sw-t">${esc(c.text)}</span>` : ''}</li>`).join('')}</ul>` : '';
      const sum = s.sum ? `<p class="sw-sum">${esc(s.sum)}</p>` : !s.system ? (s.ben ? '<p class="note">BEN\'s calls: its own explanations.</p>' : '<p class="note">A person\'s calls: only their own alerts are explained.</p>') : s.passed ? '' : '<p class="note">Nothing definite about the hand.</p>';
      return `<section class="sw-seat"><h3>${esc(s.label)}<span class="sw-seq">${s.calls.map(c => Showed.callHTML(c.call)).join(' ')}</span></h3>${sum}${list}</section>`;
    }).join('')}</div>`;
  },
  html(t) {
    const m = Showed.model(t);
    if (!m) return '<h3>What the bidding showed</h3><p class="note">No calls yet.</p>';
    const c = t.contract && t.phase !== 'auction' ? `<p class="note">Contract: ${contractHTML(t.contract)}.</p>` : '';
    return redSym(`<h3>What the bidding showed</h3>${c}${Showed.bodyHTML(m)}<p class="note">By the robots' system: what each hand's calls show together.</p>`);
  },
  // a folded section under the auction in a hand record (js/app.js showRecord; History's records too): every call by
  // the system, as the record's auction explains them
  recordHTML(h) {
    if (!h || h.mini || !Array.isArray(h.auction) || !h.auction.some(a => a.call !== 'P') || typeof T === 'undefined' || !T) return '';
    // a copy: never read as the live auction (the table's current board), whose people's calls only show their alerts
    let m = null; try { m = Showed.model(T, h.auction.slice(), h.vul, null); } catch (e) { m = null; }
    if (!m) return '';
    return redSym(`<details class="sw-rec"><summary>What the bidding showed</summary>${Showed.bodyHTML(m)}</details>`);
  },
  show() {
    if (typeof T === 'undefined' || !T) return;
    if (T.auction && T.auction.length && !T.masked) modal(Showed.html(T)).classList.add('sw-modal');
    else toast('No calls yet.');
  },
  // the button under the auction once it is over (the auction pane, js/render.js renderAuctionPane)
  btnHTML(t) {
    if (!t || t.masked || !t.auction || !t.auction.length || (t.phase !== 'play' && t.phase !== 'done')) return '';
    if (typeof Mini !== 'undefined' && Mini.on(t)) return '';
    return '<p class="sw-open"><button class="btn small" type="button" data-showed="1">What the bidding showed</button></p>';
  },
};
document.addEventListener('click', e => { if (e.target.closest('[data-showed]')) Showed.show(); });
