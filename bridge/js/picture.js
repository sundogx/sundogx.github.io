/* feature: picture */
// ===== A picture of a hand record: share, copy or save the board as an image =====
// BBO's handviewer and Funbridge's deal page are what players screenshot to send a hand to a partner, a teacher or a
// club chat; here the hand record (the table's boards, History's, a shared deal) gets an Image button beside Share
// link in its "Save this board" row. It opens a panel under the row with a preview of a PNG: the board number,
// dealer and vulnerability, the contract, result, score and opening lead, all four hands round the board box (as at
// the table: red edges for the vulnerable side, D on the dealer's edge), each hand's HCP, and on the right the auction
// (white box, W N E S headers, the vulnerable side's red, Pass green, red suits red) and the double-dummy table with
// par once the record's analysis is in (js/analysis.js ddEntry/parFor, read-only). Ticks choose the auction, the
// table and the players' names. Share (the phone's share sheet, where the browser can share files), Copy image and
// Download PNG. The image is always light (it is for printing and chats), 720 px wide drawn at 2x.
// Added to the record by a MutationObserver on #modalRoot (as js/solver.js adds its button), so app.js needs no
// change. Loaded after the load event by index.html's perf15 loader; kept offline by sw.js (CORE). The pure model
// and layout at the top run in Node (tests/picturetest.js) with a stand-in text measure.

const PIC_SCALE = 2;
const PIC_COL = { bg: '#ffffff', ink: '#1b1b1b', soft: '#5b6660', red: '#d32f2f', green: '#2e7d4f', blue: '#1f5fae', line: '#cfd8d1', head: '#e6ebe7', vulEdge: '#c0281c', edge: '#f4f4f4', inner: '#b9c9cb', mk: '#d8efdf' };
const PIC_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif';
const PIC_SUITS = ['S', 'H', 'D', 'C'];
const PIC_SYM = { S: '♠', H: '♥', D: '♦', C: '♣', N: 'NT' };
const PIC_SEAT = { N: 'North', E: 'East', S: 'South', W: 'West' };
const PIC_HCP = { A: 4, K: 3, Q: 2, J: 1 };
const PIC_RANKS = 'AKQJT98765432';
const picRed = s => s === 'H' || s === 'D';
const picVul = (vul, s) => vul === 'Both' || vul === ((s === 'N' || s === 'S') ? 'NS' : 'EW');
const picVulText = v => v === 'None' ? 'Nobody vulnerable' : v === 'Both' ? 'Both vulnerable' : v === 'NS' ? 'N-S vulnerable' : 'E-W vulnerable';
const picSg = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v);

// ---- pure helpers (tests/picturetest.js) ----
// all 52 cards known (an online record seen by a kibitzer or mid-board has '?' cards)
function picFull(h) {
  if (!h || !h.hands) return false;
  const seen = new Set();
  for (const s of ['N', 'E', 'S', 'W']) { const c = h.hands[s]; if (!Array.isArray(c) || c.length !== 13) return false; for (const x of c) { if (typeof x !== 'string' || x.length !== 2 || !PIC_SUITS.includes(x[0]) || !PIC_RANKS.includes(x[1])) return false; seen.add(x); } }
  return seen.size === 52;
}
// a contract or call as coloured runs: the level black, the suit symbol in its colour
function picCallRuns(call, col = PIC_COL.ink) {
  if (call === 'P') return [{ s: 'Pass', c: PIC_COL.green }];
  if (call === 'X') return [{ s: 'X', c: PIC_COL.red }];
  if (call === 'XX') return [{ s: 'XX', c: PIC_COL.blue }];
  const st = call[1];
  return [{ s: call[0], c: col }, { s: PIC_SYM[st], c: st === 'N' ? col : picRed(st) ? PIC_COL.red : col }];
}
function picContractRuns(c) {
  if (!c) return [{ s: 'Passed out', c: PIC_COL.ink }];
  const r = picCallRuns(c.level + c.strain);
  if (c.doubled) r.push({ s: c.doubled === 2 ? 'XX' : 'X', c: c.doubled === 2 ? PIC_COL.blue : PIC_COL.red });
  r.push({ s: ' by ' + PIC_SEAT[c.declarer], c: PIC_COL.ink });
  return r;
}
// What the picture shows, as text and colours (no drawing): opts { auction, dd, names }; dd { table, par } or null.
function picModel(h, opts = {}, dd = null) {
  const c = h.contract || null;
  const m = { board: h.board, title: `Board ${h.board}`, sub: `Dealer ${PIC_SEAT[h.dealer]} · ${picVulText(h.vul)}`, vul: h.vul, dealer: h.dealer, hands: {}, auction: null, dd: null };
  const res = [...picContractRuns(c)];
  if (c && h.declTricks != null) {
    const d = h.declTricks - (c.level + 6);
    res.push({ s: `, ${d >= 0 ? 'made' : 'down ' + -d}${d > 0 ? ' +' + d : ''} (${h.declTricks} trick${h.declTricks === 1 ? '' : 's'})`, c: PIC_COL.ink });
  }
  if (typeof h.scoreNS === 'number') res.push({ s: `${res.length ? ' · ' : ''}N-S ${picSg(h.scoreNS)}`, c: PIC_COL.ink });
  const lead = c && h.tricks && h.tricks[0] && h.tricks[0].cards && h.tricks[0].cards[0] ? h.tricks[0].cards[0].card : null;
  if (lead) res.push({ s: ' · Lead ', c: PIC_COL.soft }, { s: PIC_SYM[lead[0]] + (lead[1] === 'T' ? '10' : lead[1]), c: picRed(lead[0]) ? PIC_COL.red : PIC_COL.ink });
  m.result = res;
  for (const s of ['N', 'E', 'S', 'W']) {
    const cards = h.hands[s];
    const p = opts.names !== false && h.players && h.players[s] && h.players[s].kind === 'human' && h.players[s].name ? Array.from(String(h.players[s].name)).slice(0, 20).join('') : '';
    m.hands[s] = {
      label: PIC_SEAT[s] + (c && s === c.declarer ? ' (declarer)' : ''), name: p,
      hcp: cards.reduce((n, x) => n + (PIC_HCP[x[1]] || 0), 0),
      rows: PIC_SUITS.map(su => ({ s: su, ranks: cards.filter(x => x[0] === su).map(x => x[1]).sort((a, b) => PIC_RANKS.indexOf(a) - PIC_RANKS.indexOf(b)).map(r => r === 'T' ? '10' : r) })),
    };
  }
  if (opts.auction !== false && Array.isArray(h.auction) && h.auction.length && !h.mini) {
    const order = ['W', 'N', 'E', 'S'];
    m.auction = { head: order.map(s => ({ s, vul: picVul(h.vul, s) })), skip: order.indexOf(h.dealer), calls: h.auction.map(a => picCallRuns(a.call)) };
  }
  if (opts.dd !== false && dd && dd.table) {
    const cols = ['N', 'S', 'H', 'D', 'C'];
    m.dd = {
      cols: cols.map(st => ({ s: PIC_SYM[st], c: picRed(st) ? PIC_COL.red : PIC_COL.ink })),
      rows: ['N', 'S', 'E', 'W'].map(d => ({ seat: d, v: cols.map(st => { const v = dd.table[d] && dd.table[d][st]; return v === undefined ? '' : v >= 7 ? String(v - 6) : '–'; }) })),
      par: dd.par ? [{ s: 'Par: ', c: PIC_COL.ink }, ...picTextRuns(dd.par.text.replace(/(by \w+)([=+-])/, '$1 $2')), { s: `, N-S ${picSg(dd.par.scoreNS)}`, c: PIC_COL.ink }] : null,
    };
  }
  return m;
}
// plain text with suit symbols in it (par's "4♥ by North =") as runs, red suits red
function picTextRuns(t) {
  const out = [];
  for (const part of String(t).split(/([♥♦])/)) if (part) out.push({ s: part, c: part === '♥' || part === '♦' ? PIC_COL.red : PIC_COL.ink });
  return out;
}
// The layout: a list of drawing steps in CSS pixels. measure(text, font) gives a text's width (the canvas's
// measureText in the page; an estimate in Node). Hands that would be too wide for their place get a smaller font.
function picLayout(m, measure) {
  const font = (px, w = 400) => `${w} ${px}px ${PIC_FONT}`;
  const runsW = (runs, f) => runs.reduce((a, r) => a + (r.adv ? r.adv * parseFloat(/(\d+(?:\.\d+)?)px/.exec(f)[1]) : measure(r.s, f)), 0); // adv: a fixed advance in ems (the suit symbol, so the ranks line up)
  const ops = [];
  const text = (x, y, runs, f, align = 'left', maxW = 0) => {
    let w = runsW(runs, f), fs = f;
    if (maxW && w > maxW) { const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(f)[1]); fs = f.replace(/\d+(?:\.\d+)?px/, (px * maxW / w).toFixed(2) + 'px'); w = runsW(runs, fs); }
    const x0 = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    ops.push({ t: 'text', x: x0, y, runs, font: fs, w });
    return w;
  };
  const right = !!(m.auction || m.dd);
  const W = right ? 720 : 470, P = 20;
  ops.push({ t: 'rect', x: 0, y: 0, w: W, h: 0, fill: PIC_COL.bg, full: true });
  text(P, 38, [{ s: m.title, c: PIC_COL.ink }], font(24, 700));
  text(W - P, 38, [{ s: m.sub, c: PIC_COL.soft }], font(15), 'right', W - 2 * P - 130);
  text(P, 66, m.result, font(17), 'left', W - 2 * P);
  ops.push({ t: 'line', x1: P, y1: 82, x2: W - P, y2: 82, c: PIC_COL.line });
  // the four hands round the board box
  const y0 = 100, LH = 24, HH = 22 + 4 * LH;
  // three bands, each as tall as its hands (a player's name adds a line), so no hand reaches into the next band
  // (review r31 F1: with names, East's last suit ran into South's label and North's into West's)
  const hh = s => HH + (m.hands[s].name ? 17 : 0), gap = 2;
  const yWE = y0 + hh('N') + gap, bandWE = Math.max(hh('W'), hh('E')), yS = yWE + bandWE + gap;
  const at = { N: [170, y0, 260], W: [P, yWE, 156], E: [300, yWE, 150], S: [170, yS, 260] };
  for (const s of ['N', 'W', 'E', 'S']) {
    const [x, y, maxW] = at[s], hd = m.hands[s];
    const lab = [{ s: hd.label, c: PIC_COL.ink }, { s: `  ${hd.hcp} HCP`, c: PIC_COL.soft }];
    text(x, y + 14, lab, font(14, 600), 'left', maxW);
    if (hd.name) text(x, y + 14 + 17, [{ s: hd.name, c: PIC_COL.soft }], font(13), 'left', maxW);
    const top = y + (hd.name ? 39 : 22);
    // one font for the whole hand: the largest (up to 18 px) at which its longest suit fits
    let px = 18;
    const widest = Math.max(...hd.rows.map(r => 18 * 1.3 + measure(r.ranks.length ? r.ranks.join(' ') : '–', font(18, 600))));
    if (widest > maxW) px = Math.max(11, Math.floor(18 * maxW / widest * 10) / 10);
    hd.rows.forEach((r, i) => {
      const f = font(px, 600), yy = top + 18 + i * LH;
      text(x, yy, [{ s: PIC_SYM[r.s] + ' ', c: picRed(r.s) ? PIC_COL.red : PIC_COL.ink, adv: 1.3 }, { s: r.ranks.length ? r.ranks.join(' ') : '–', c: PIC_COL.ink }], f, 'left', maxW);
    });
  }
  const BS = 84, BX = 188, BY = Math.round(yWE + (bandWE - BS) / 2 + 2);
  ops.push({ t: 'board', x: BX, y: BY, s: BS, n: m.board, vul: m.vul, dealer: m.dealer });
  let bottom = yS + hh('S');
  // the auction and the double-dummy table on the right
  if (right) {
    const X = 470, CW = 57.5;
    let y = y0;
    if (m.auction) {
      const a = m.auction, rows = Math.ceil((a.skip + a.calls.length) / 4);
      ops.push({ t: 'rect', x: X - 6, y: y - 6, w: 4 * CW + 8, h: 30 + rows * LH + 6, fill: PIC_COL.bg, stroke: PIC_COL.line, r: 8 });
      a.head.forEach((hd, i) => {
        ops.push({ t: 'rect', x: X + i * CW, y, w: CW - 4, h: 22, fill: hd.vul ? PIC_COL.red : PIC_COL.head, r: 4 });
        text(X + i * CW + (CW - 4) / 2, y + 16, [{ s: hd.s, c: hd.vul ? '#ffffff' : PIC_COL.ink }], font(15, 600), 'center');
      });
      a.calls.forEach((runs, k) => {
        const j = a.skip + k, cx = X + (j % 4) * CW + (CW - 4) / 2, cy = y + 30 + Math.floor(j / 4) * LH + 17;
        text(cx, cy, runs, font(17, 700), 'center', CW - 6);
      });
      y += 30 + rows * LH + 22;
    }
    if (m.dd) {
      const d = m.dd, C0 = X + 30, DC = 38, RH = 21;
      text(X, y + 12, [{ s: 'Double dummy', c: PIC_COL.ink }], font(14, 700));
      y += 22;
      d.cols.forEach((c, i) => text(C0 + i * DC + DC / 2, y + 15, [c], font(15, 700), 'center'));
      ops.push({ t: 'line', x1: X, y1: y + 21, x2: C0 + 5 * DC, y2: y + 21, c: PIC_COL.line });
      d.rows.forEach((r, k) => {
        const yy = y + 21 + k * RH;
        text(X + 6, yy + 15, [{ s: r.seat, c: PIC_COL.ink }], font(14, 600));
        r.v.forEach((v, i) => {
          if (/^\d$/.test(v)) ops.push({ t: 'rect', x: C0 + i * DC + 3, y: yy + 2, w: DC - 6, h: RH - 3, fill: PIC_COL.mk, r: 3 });
          text(C0 + i * DC + DC / 2, yy + 15, [{ s: v, c: PIC_COL.ink }], font(14, /^\d$/.test(v) ? 700 : 400), 'center');
        });
      });
      y += 21 + 4 * RH + 6;
      text(X, y + 14, [{ s: 'The level each declarer makes, double dummy.', c: PIC_COL.soft }], font(12), 'left', W - P - X);
      y += 20;
      if (d.par) { text(X, y + 15, d.par, font(14, 600), 'left', W - P - X); y += 22; }
    }
    bottom = Math.max(bottom, y);
  }
  const H = Math.ceil(bottom + 34);
  text(W - P, H - 12, [{ s: 'Bridge · sundogx.github.io/bridge', c: PIC_COL.soft }], font(12), 'right');
  ops[0].h = H;
  return { w: W, h: H, ops };
}
// draws a layout on a canvas 2D context (already scaled)
function picPaint(ctx, L) {
  for (const o of L.ops) {
    if (o.t === 'rect') {
      ctx.beginPath();
      if (o.r && ctx.roundRect) ctx.roundRect(o.x, o.y, o.w, o.h, o.r); else ctx.rect(o.x, o.y, o.w, o.h);
      if (o.fill) { ctx.fillStyle = o.fill; ctx.fill(); }
      if (o.stroke) { ctx.strokeStyle = o.stroke; ctx.lineWidth = 1; ctx.stroke(); }
    } else if (o.t === 'line') {
      ctx.beginPath(); ctx.moveTo(o.x1, o.y1); ctx.lineTo(o.x2, o.y2); ctx.strokeStyle = o.c; ctx.lineWidth = 1; ctx.stroke();
    } else if (o.t === 'text') {
      ctx.font = o.font; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
      let x = o.x;
      const px = parseFloat(/(\d+(?:\.\d+)?)px/.exec(o.font)[1]);
      for (const r of o.runs) { ctx.fillStyle = r.c; ctx.fillText(r.s, x, o.y); x += r.adv ? r.adv * px : ctx.measureText(r.s).width; }
    } else if (o.t === 'board') picBoard(ctx, o);
  }
}
// the board box as at the table (js/render.js boardBoxHTML): an edge per seat (red when that side is vulnerable),
// split by the diagonals, D on the dealer's edge, the number in the middle. North is at the top here.
function picBoard(ctx, o) {
  const { x, y, s } = o, k = 20, edges = { N: [[x, y], [x + s, y], [x + s - k, y + k], [x + k, y + k]], E: [[x + s, y], [x + s, y + s], [x + s - k, y + s - k], [x + s - k, y + k]], S: [[x, y + s], [x + s, y + s], [x + s - k, y + s - k], [x + k, y + s - k]], W: [[x, y], [x, y + s], [x + k, y + s - k], [x + k, y + k]] };
  for (const seat of ['N', 'E', 'S', 'W']) {
    ctx.beginPath(); edges[seat].forEach(([px, py], i) => i ? ctx.lineTo(px, py) : ctx.moveTo(px, py)); ctx.closePath();
    ctx.fillStyle = picVul(o.vul, seat) ? PIC_COL.vulEdge : PIC_COL.edge; ctx.fill(); ctx.strokeStyle = '#00000088'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.fillStyle = PIC_COL.inner; ctx.fillRect(x + k, y + k, s - 2 * k, s - 2 * k); ctx.strokeStyle = '#00000077'; ctx.strokeRect(x + k, y + k, s - 2 * k, s - 2 * k);
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillStyle = '#000'; ctx.font = `500 28px ${PIC_FONT}`; ctx.fillText(String(o.n), x + s / 2, y + s / 2 + 1);
  const dp = { N: [x + s / 2, y + k / 2], S: [x + s / 2, y + s - k / 2], W: [x + k / 2, y + s / 2], E: [x + s - k / 2, y + s / 2] }[o.dealer];
  if (dp) { ctx.font = `700 14px ${PIC_FONT}`; ctx.fillStyle = picVul(o.vul, o.dealer) ? '#fff' : '#000'; ctx.fillText('D', dp[0], dp[1] + 1); }
  ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
}
// a text description of the picture for the preview's alt text
function picAlt(m) {
  const parts = ['all four hands with their points'];
  if (m.auction) parts.push('the auction');
  if (m.dd) parts.push('the double-dummy table' + (m.dd.par ? ' and par' : ''));
  return `Image of board ${m.board}: ${m.result.map(r => r.s).join('')}; ${parts.join(', ')}.`;
}

// ---- the page ----
const PIC = { opts: { auction: true, dd: true, names: true }, h: null, blob: null, url: null, timer: 0, seq: 0 };
const picEl = id => document.getElementById(id);
const PIC_CSS = `.picbox{margin:8px 0 0;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--panel-2)}
.picbox .pic-opts{display:flex;flex-wrap:wrap;gap:4px 14px;margin:0 0 6px;font-size:14px}
.picbox .pic-opts label{display:inline-flex;align-items:center;gap:5px;min-height:28px}
.picbox .pic-opts input{width:18px;height:18px;margin:0}
.picbox img{display:block;width:100%;max-width:720px;height:auto;border:1px solid var(--line);border-radius:4px;background:#fff}
.picbox .row{margin-top:8px}.picbox .pic-msg{min-height:1.45em;margin:4px 0 0}`;

// the board on the open record: the table's (openRecord) or History's stand-in table on the box (as js/solver.js)
function picRecordBoard(root) {
  const hb = root.querySelector('[data-hist]'), rt = hb && hb.recordTable;
  const tb = rt || (typeof openRecord === 'number' && typeof T !== 'undefined' ? T : null);
  return (tb && tb.history && tb.history[rt ? 0 : openRecord]) || (root.firstChild && root.firstChild.recordDeal); // polish31: a shared deal's (share.js)
}
function picRecordButton() {
  const root = picEl('modalRoot'), share = root && root.querySelector('#shareOne, #shPbn'); // (#shPbn: a shared deal's window, after Copy PBN)
  if (!share || root.querySelector('[data-pic]')) return;
  const h = picRecordBoard(root);
  if (!picFull(h)) return;
  if (!picEl('picCss')) { const st = document.createElement('style'); st.id = 'picCss'; st.textContent = PIC_CSS; document.head.appendChild(st); }
  share.insertAdjacentHTML('afterend', '<button class="btn small" data-pic="1" aria-expanded="false" aria-controls="picBox">Image</button>');
  root.querySelector('[data-pic]').picH = h;
}
function picDD(h) {
  if (typeof ddEntry !== 'function') return null;
  const en = ddEntry(h.hands);
  if (!en || !en.done) return null;
  return { table: en.table, par: typeof parScore === 'function' ? parScore(en.table, h.vul) : null };
}
function picToggle(btn) {
  const row = btn.closest('.row'), open = btn.getAttribute('aria-expanded') === 'true';
  let box = picEl('picBox');
  if (open) { if (box) box.remove(); btn.setAttribute('aria-expanded', 'false'); picStop(); return; }
  PIC.h = btn.picH;
  const anyName = PIC.h.players && Object.values(PIC.h.players).some(p => p && p.kind === 'human' && p.name);
  const hasAuc = Array.isArray(PIC.h.auction) && PIC.h.auction.length && !PIC.h.mini;
  const ck = (k, label, on, extra = '') => `<label><input type="checkbox" data-picopt="${k}"${on ? ' checked' : ''}${extra}> <span>${label}</span></label>`;
  row.insertAdjacentHTML('afterend', `<div class="picbox" id="picBox" role="region" aria-label="Image of this board">
    <div class="pic-opts" role="group" aria-label="What the image shows">${hasAuc ? ck('auction', 'Auction', PIC.opts.auction) : ''}${ck('dd', 'Double-dummy table and par', PIC.opts.dd)}${anyName ? ck('names', 'Players’ names', PIC.opts.names) : ''}</div>
    <img id="picImg" alt="" width="720" height="480">
    <div class="row"><button class="btn small hidden" data-picshare="1">Share…</button><button class="btn small hidden" data-piccopy="1">Copy image</button><button class="btn small" data-picsave="1">Download PNG</button></div>
    <p class="note pic-msg" id="picMsg" role="status"></p></div>`);
  btn.setAttribute('aria-expanded', 'true');
  box = picEl('picBox');
  const canCopy = typeof ClipboardItem !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.write === 'function';
  box.querySelector('[data-piccopy]').classList.toggle('hidden', !canCopy);
  let canShare = false;
  try { canShare = !!(navigator.canShare && typeof File === 'function' && navigator.canShare({ files: [new File([''], 'board.png', { type: 'image/png' })] })); } catch (e) { }
  box.querySelector('[data-picshare]').classList.toggle('hidden', !canShare);
  picDraw();
  if (box.scrollIntoView) box.scrollIntoView({ block: 'nearest' }); // ux33: the box opens under the record's last row, below the fold at every screen size
}
// draws the image for the open panel; while the record's analysis runs, draws again once it is in
function picDraw() {
  const box = picEl('picBox'), h = PIC.h; if (!box || !h) return;
  const dd = picDD(h), ddBox = box.querySelector('[data-picopt="dd"]');
  if (ddBox) {
    const failed = typeof DD !== 'undefined' && DD.failed;
    ddBox.disabled = !dd; ddBox.nextElementSibling.textContent = 'Double-dummy table and par' + (dd ? '' : failed ? ' (not available)' : ' (analysing…)');
    if (!dd && !failed && typeof requestDD === 'function') requestDD(h.hands, true);
    clearTimeout(PIC.timer);
    if (!dd && !failed) PIC.timer = setTimeout(picPoll, 700);
  }
  const m = picModel(h, PIC.opts, dd);
  const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
  if (!ctx) { picEl('picMsg').textContent = 'Images aren’t available in this browser.'; return; }
  const measure = (s, f) => { ctx.font = f; return ctx.measureText(s).width; };
  const L = picLayout(m, measure);
  cv.width = L.w * PIC_SCALE; cv.height = L.h * PIC_SCALE;
  const g = cv.getContext('2d'); g.scale(PIC_SCALE, PIC_SCALE); picPaint(g, L);
  const img = picEl('picImg');
  img.width = L.w; img.height = L.h; img.alt = picAlt(m);
  const seq = ++PIC.seq; // (the last image stays in PIC.blob for Share until the new one is made: review r31 F3)
  cv.toBlob(b => {
    if (seq !== PIC.seq || !b) return;
    if (PIC.url) URL.revokeObjectURL(PIC.url);
    PIC.blob = b; PIC.url = URL.createObjectURL(b);
    if (picEl('picImg')) picEl('picImg').src = PIC.url;
    cv.width = 0; // (frees the canvas's memory at once: iOS caps it)
  }, 'image/png');
  PIC.lastDD = !!dd;
}
// while the analysis runs: a cheap look every 0.7 s, and a new image only once the analysis is in or has failed
// (review r31 F3: it repainted and re-encoded the whole image each time)
function picPoll() {
  PIC.timer = 0;
  if (!picEl('picBox') || !PIC.h) return;
  const failed = typeof DD !== 'undefined' && DD.failed;
  if (!!picDD(PIC.h) !== PIC.lastDD || failed) picDraw(); else PIC.timer = setTimeout(picPoll, 700);
}
function picStop() { clearTimeout(PIC.timer); PIC.timer = 0; PIC.seq++; PIC.blob = null; if (PIC.url) { URL.revokeObjectURL(PIC.url); PIC.url = null; } }
const picName = () => `bridge-board-${PIC.h ? PIC.h.board : 0}.png`;
function picSay(t) { const m = picEl('picMsg'); if (m) m.textContent = t; }
async function picShare() {
  if (!PIC.blob) return picSay('The image is still being made. Try again in a moment.');
  const f = new File([PIC.blob], picName(), { type: 'image/png' });
  try { await navigator.share({ files: [f], title: `Bridge board ${PIC.h.board}` }); picSay(''); }
  catch (e) { if (e && e.name !== 'AbortError') picSay('Sharing didn’t work here. Use Download PNG instead.'); }
}
async function picCopy() {
  try {
    const blob = PIC.blob || await new Promise(r => setTimeout(() => r(PIC.blob), 300));
    if (!blob) throw new Error('no image');
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
    picSay('Image copied. Paste it into a chat or a document.');
  } catch (e) { picSay('Copying images is blocked here. Use Download PNG instead.'); }
}
function picSave() {
  if (!PIC.url) return picSay('The image is still being made. Try again in a moment.');
  const a = document.createElement('a'); a.href = PIC.url; a.download = picName(); document.body.appendChild(a); a.click(); a.remove();
  picSay(`Saved as ${picName()}.`);
}

if (typeof document !== 'undefined' && typeof window !== 'undefined') {
  document.addEventListener('click', e => {
    if (!e.target.closest) return;
    const b = e.target.closest('[data-pic]'); if (b) { picToggle(b); return; }
    if (e.target.closest('[data-picshare]')) picShare();
    else if (e.target.closest('[data-piccopy]')) picCopy();
    else if (e.target.closest('[data-picsave]')) picSave();
  });
  document.addEventListener('change', e => {
    const k = e.target && e.target.dataset && e.target.dataset.picopt;
    if (!k) return;
    PIC.opts[k] = e.target.checked; picDraw();
  });
  const root = picEl('modalRoot');
  if (root && typeof MutationObserver !== 'undefined') new MutationObserver(() => { if (!picEl('picBox')) picStop(); picRecordButton(); }).observe(root, { childList: true });
  picRecordButton();
}

if (typeof module !== 'undefined') module.exports = { picFull, picModel, picLayout, picAlt, picCallRuns, picContractRuns };
