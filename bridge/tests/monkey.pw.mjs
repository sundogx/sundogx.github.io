// Seeded random UI fuzzer ("monkey test") for the whole page, in real Chrome (playwright-core, channel 'chrome').
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/monkey.pw.mjs [options]
//   --seeds=1-20 (or 3,7,9)  --steps=120  --vp=phone|desktop|both  --start=<screen>|any  --cpu=1  --headed
//   --replay=<log.json>      replay an action log (from a failure) instead of the seeded RNG
//   --shrink                 on a failure, shrink the action log to a minimal one that still fails (written to --out)
//   --out=<dir>              where failure logs go (default: the system temp folder)
//   --storage=ok|off|full    localStorage throws on access (off) or on every write (full)
//   --cpu=4                  CPU throttling
//   --slow=ms                hold back each script (and worker script) that long: a slow network
//   --gap=160                ms between steps (20 hunts races)
//   --keys=0.1               share of steps that press a key (0.5: mostly keyboard)
//   --regress                run only the regression repros (REGRESS below; part of the default run too)
// Each step picks, with a seeded RNG, one of: a visible enabled control (buttons, cards, bid box, menus, tabs,
// dialogs, selects, checkboxes), a double tap, a tap at a random point, a key (Escape, arrows, Enter, space, Tab,
// letters, digits), back navigation, reload, a resize or rotation, or a jump to a screen. It fails on page errors,
// console errors, unhandled rejections, a stuck screen (nothing to tap and no way out, or a dialog that can't be
// closed) and the table invariants (13 cards a hand, 52 different cards, a legal auction, legal plays in turn,
// phase and contract matching the auction).
// Screens (--start): practice daily bp lt flash explorer dealgen drills scoring counting defence declarer
// options syscard share mini rubber replay home conv (Conventions) record (a hand record with the bid review)
// solver (Double-dummy solver) heval (Hand evaluation).
import { chromium, args, serve, sleep } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const A = args();
const GAP = +(A.gap || 160); // ms between steps (20: race hunting)
const KEYP = +(A.keys || 0.1); // the share of steps that press a key
const STEPS = +(A.steps || 120), CPU = +(A.cpu || 1), OUT = A.out || os.tmpdir();
const parseSeeds = s => s.split(',').flatMap(p => { const m = /^(\d+)-(\d+)$/.exec(p); if (!m) return [+p]; const o = []; for (let i = +m[1]; i <= +m[2]; i++) o.push(i); return o; });
const SEEDS = parseSeeds(A.seeds || A.seed || '1-4');
const VPS = (A.vp || 'both') === 'both' ? ['phone', 'desktop'] : [A.vp];
const SCREENS = ['practice', 'daily', 'bp', 'lt', 'flash', 'explorer', 'dealgen', 'drills', 'scoring', 'counting', 'defence', 'declarer', 'options', 'syscard', 'share', 'mini', 'rubber', 'replay', 'home', 'conv', 'record', 'solver', 'heval'];
const ENTER = { practice: '#practiceBtn', daily: '#dailyBtn', bp: '#bidPracticeBtn', lt: '#leadTrainerBtn', flash: '#flashBtn', explorer: '#explorerBtn', dealgen: '#dealGenBtn', drills: '#drillsBtn', scoring: '#scoringBtn', counting: '#countingBtn', defence: '#defenceBtn', declarer: '#declarerBtn', conv: '#convBtn', solver: '#solverBtn', heval: '#handEvalBtn' };
const TEXTS = ['', 'Ann', '  ', '<b>x</b>&amp;', '1NT', '7', '-3', '99999', 'Ünïcødé ♠♥', 'x'.repeat(300), '[Board "1"]\n[Deal "N:T5.982.874.AQ632 K43.73.KQ5.KJT54 AJ9.AQT6.JT62.98 Q8762.KJ54.A93.7"]', 'md|1S4TKHJD68QC679TKA,S35H479TQKD24TAC8,S2789H3AD379JKC35,|', 'https://www.bridgebase.com/tools/handviewer.html?n=sakqjhakqjdakqcak&s=s2345h2345d2345c2&e=s6789h6789d6789c3&d=n&v=b&b=7&a=7nppp'];
const KEYS = ['Escape', 'Escape', 'Enter', ' ', 'Tab', 'Shift+Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'n', 'p', 'x', 'u', 'h', 'c', 'd', 's', '1', '2', '3', '4', '7', 'Backspace'];
// online / outside-world controls: no server here, and links leave the page
const SKIP = '#createBtn,#joinCodeBtn,#otherDeviceBtn,#inviteBtn,[data-export],a[href^="http"],a[download],#benChk,[data-ben],#refreshBtn,#leaveBtn[data-online],input[type=file]';

function rng(seed) { let s = (seed * 2654435761) >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

// --- instrumentation, before the page's scripts
const INIT = ({ rs, storage }) => { // rs: seeds Math.random, so the deals (and the robots' random choices) repeat in a replay
  if (rs) { let x = rs >>> 0 || 1; Math.random = () => { x ^= x << 13; x >>>= 0; x ^= x >>> 17; x ^= x << 5; x >>>= 0; return x / 4294967296; }; }
  const M = window.__mk = { errs: [] };
  addEventListener('error', e => M.errs.push('error: ' + (e.message || e.type) + ' @' + (e.filename || '').split('/').pop() + ':' + e.lineno));
  addEventListener('unhandledrejection', e => M.errs.push('unhandledrejection: ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
  if (storage === 'off') Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('The operation is insecure.', 'SecurityError'); } });
  if (storage === 'full') Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError'); };
  try { if (!localStorage.getItem('mk-init')) { localStorage.setItem('mk-init', '1'); localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast', autoPlayOff: 1 })); } } catch (e) { }
};

// --- page-side: candidates, invariants
const CANDS = SKIP => {
  const vis = el => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); if (s.visibility === 'hidden' || s.pointerEvents === 'none') return false; if (el.closest('[inert]')) return false; const x = Math.min(innerWidth - 1, Math.max(0, r.left + Math.min(r.width / 2, 8))), y = Math.min(innerHeight - 1, Math.max(0, r.top + r.height / 2)); if (y < 0 || y >= innerHeight || x < 0 || x >= innerWidth) return false; const h = document.elementFromPoint(x, y); return !!h && (h === el || el.contains(h)); };
  for (const el of document.querySelectorAll('[data-mk]')) el.removeAttribute('data-mk');
  const out = []; let i = 0;
  const modal = document.querySelector('#modalRoot .modal');
  for (const el of document.querySelectorAll('button, [role=button], [role=tab], input[type=checkbox], input[type=radio], input[type=range], input[type=text], input[type=number], input[type=search], input:not([type]), textarea, select, a[href], .card[data-play], [data-play], [data-call], [data-record], [data-tab], summary, tr[data-histrec], [tabindex="0"]')) {
    if (el.disabled || el.matches(SKIP) || el.closest(SKIP)) continue;
    if (modal && !modal.contains(el)) continue;
    if (!vis(el)) continue;
    const id = 'm' + (i++); el.setAttribute('data-mk', id);
    const label = ((el.id ? '#' + el.id + ' ' : '') + (el.dataset.play ? 'card ' + el.dataset.play : el.dataset.call ? 'call ' + el.dataset.call : (el.getAttribute('aria-label') || el.textContent || el.value || el.className || '').trim().replace(/\s+/g, ' ').slice(0, 30))) || el.tagName;
    out.push({ id, label, kind: el.tagName === 'SELECT' ? 'select' : el.type === 'range' ? 'range' : el.matches('textarea, input:not([type=checkbox]):not([type=radio])') ? 'fill' : 'tap' });
  }
  return { cands: out, modal: !!modal, url: location.href };
};
const INV = () => {
  const p = [];
  const vis = el => el && !el.classList.contains('hidden') && el.offsetParent !== null;
  try {
    const t = typeof T !== 'undefined' ? T : null;
    if (t && t.hands && t.phase !== 'waiting') {
      const all = [];
      for (const s of SEATS) { const h = t.hands[s]; if (!h || h.length !== 13) p.push(`hand ${s} has ${h && h.length} cards`); else all.push(...h); }
      if (all.length === 52 && new Set(all).size !== 52) p.push('duplicate cards in the deal');
      let seat = t.dealer; const mini = t.mini && t.mini.board === t.board; // MiniBridge: no auction
      if (!mini) for (let i = 0; i < t.auction.length; i++) {
        const a = t.auction[i], pre = t.auction.slice(0, i);
        if (a.by !== seat) p.push(`call ${i} by ${a.by}, expected ${seat}`);
        if (!isLegalCall(t.dealer, pre, a.call)) p.push(`illegal call ${a.call} at ${i}`);
        if (i < t.auction.length - 1 && auctionOver(t.auction.slice(0, i + 1))) p.push('calls after the auction ended');
        seat = nextSeat(seat);
      }
      const over = auctionOver(t.auction);
      if (t.phase === 'auction' && over && !mini) p.push('phase auction after the auction ended');
      if (t.phase === 'play' && !over && !t.claim && !mini) p.push('phase play before the auction ended');
      if (!mini && (t.phase === 'play' || (t.phase === 'done' && t.contract))) {
        const fc = over ? finalContract(t.auction) : null;
        if (fc && t.contract && (fc.level !== t.contract.level || fc.strain !== t.contract.strain || fc.declarer !== t.contract.declarer || fc.doubled !== t.contract.doubled) && !t.claim) p.push('contract does not match the auction');
      }
      const seen = new Set(); const tr = t.play && t.play.tricks || [];
      if (tr.length > 13) p.push(tr.length + ' tricks');
      let leader = t.contract ? nextSeat(t.contract.declarer) : null;
      tr.forEach((k, ti) => {
        if (k.cards.length > 4) p.push(`trick ${ti} has ${k.cards.length} cards`);
        if (ti < tr.length - 1 && k.cards.length !== 4) p.push(`trick ${ti} incomplete but another started`);
        if (leader && k.leader !== leader) p.push(`trick ${ti} led by ${k.leader}, expected ${leader}`);
        let s = k.leader;
        k.cards.forEach((pc, j) => {
          if (pc.seat !== s) p.push(`trick ${ti} card ${j} by ${pc.seat}, expected ${s}`);
          if (seen.has(pc.card)) p.push('card played twice: ' + pc.card); seen.add(pc.card);
          if (t.hands[pc.seat] && !t.hands[pc.seat].includes(pc.card)) p.push(`${pc.seat} played ${pc.card} not in the hand`);
          if (j > 0) { const led = k.cards[0].card[0]; if (pc.card[0] !== led) { const before = new Set(tr.slice(0, ti).flatMap(x => x.cards.map(c => c.card)).concat(k.cards.slice(0, j).map(c => c.card))); if ((t.hands[pc.seat] || []).some(c => c[0] === led && !before.has(c))) p.push(`${pc.seat} revoked ${pc.card} in trick ${ti}`); } }
          s = nextSeat(s);
        });
        if (k.cards.length === 4 && t.contract) leader = trickWinner(k, t.contract.strain);
      });
      if (t.phase === 'play' && t.contract && tr.length === 13 && tr[12].cards.length === 4 && !t.claim) p.push('13 tricks played but still in play');
    }
    // the practice screens' own deals: four hands of 13 different cards, and BP's auction legal and in turn
    const deals = { BP: typeof BP !== 'undefined' && BP.on && BP, LT: typeof LT !== 'undefined' && LT.on && LT, DF: typeof DF !== 'undefined' && DF.on && DF.p, DC: typeof DC !== 'undefined' && DC.on && DC.p, CT: typeof CT !== 'undefined' && CT.on && CT.d };
    for (const [k, d] of Object.entries(deals)) {
      if (!d || !d.hands) continue;
      const all = SEATS.flatMap(s => d.hands[s] || []);
      if (SEATS.some(s => !d.hands[s] || d.hands[s].length !== 13) || new Set(all).size !== 52) p.push(`${k}: not four hands of 13 different cards`);
      if (d.auction && d.dealer) d.auction.forEach((a, i) => { if (!isLegalCall(d.dealer, d.auction.slice(0, i), a.call)) p.push(`${k}: illegal call ${a.call} at ${i}`); if (a.by && a.by !== auctionTurn(d.dealer, d.auction.slice(0, i))) p.push(`${k}: call ${i} out of turn`); });
    }
    // screen checks
    const screens = [...document.querySelectorAll('main > section, main > div')].filter(e => !e.classList.contains('hidden') && e.offsetHeight > 0).map(e => e.id);
    if (screens.length > 1) p.push('two screens visible: ' + screens.join(','));
    if (vis(document.getElementById('tableView')) && !t && !document.querySelector('#felt .waitmsg')) p.push('table view shown with T null');
    if (document.querySelectorAll('#modalRoot .modal').length > 1) p.push('dialogs stacked');
    const mine = [...document.querySelectorAll('#myHand [data-play], #myHand .card')].map(e => e.dataset.play || e.dataset.card).filter(Boolean);
    if (new Set(mine).size !== mine.length) p.push('duplicate card in my hand on screen');
    const txt = document.body.innerText, bad = /\b(undefined|NaN|\[object Object\]|Infinity)\b|\bnull\b(?! ?(?:and void|hypothesis))/.exec(txt);
    if (bad) { const i = bad.index; p.push(`"${bad[0]}" on screen: …${txt.slice(Math.max(0, i - 40), i + 30).replace(/\s+/g, ' ')}…`); }
    if (document.documentElement.scrollWidth > innerWidth + 2) p.push('horizontal scroll ' + document.documentElement.scrollWidth + '>' + innerWidth);
  } catch (e) { p.push('invariant check threw ' + e); }
  return p;
};

// open findings in files this test's owner may not edit (see HANDOFF-r25-monkey25.md); --known=0 reports them too
const KNOWN = A.known === '0' ? [] : [
  /At the table: null/, // js/analysis.js:138 ddHTML: a record with a contract but no result (an unfinished board from a deal link or LIN/PBN import) prints "At the table: null."
];
// --- one run: a list of actions (from the RNG, or a log to replay)
async function run(browser, base, { seed, vp, start, log, rs }) {
  const phone = vp === 'phone';
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block' });
  await ctx.addInitScript(INIT, { rs: rs || seed * 104729 + 17, storage: A.storage || 'ok' });
  const page = await ctx.newPage();
  const fails = []; const fail = (k, m) => { if (KNOWN.some(r => r.test(String(m)))) return; const s = k + ': ' + String(m).split('\n').slice(0, 2).join(' | ').slice(0, 240); if (!fails.includes(s)) fails.push(s); };
  page.on('pageerror', e => fail('pageerror', e.stack || e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|net::|404|503/.test(m.text())) fail('console.error', m.text()); });
  page.on('crash', () => fail('crash', 'page crashed'));
  page.on('dialog', d => d.dismiss().catch(() => { }));
  if (CPU > 1) { const cdp = await ctx.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU }); }
  const R = rng(seed * 7919 + (phone ? 1 : 2));
  const pick = a => a[Math.floor(R() * a.length)];
  const actions = []; let stuckN = 0, modalN = 0;
  const tapSel = async (sel, n = 1) => { const loc = page.locator(sel).first(); for (let i = 0; i < n; i++) { if (phone) await loc.tap({ timeout: 1500, force: true, noWaitAfter: true }); else await loc.click({ timeout: 1500, force: true, noWaitAfter: true }); } };
  // back to the lobby the way a player would: each open screen's own Leave, then the table's
  const home = () => page.evaluate(() => {
    const L = { bidPractice: 'leaveBidPractice', leadTrainer: 'leaveLeadTrainer', drills: 'leaveDrills', counting: 'ctLeave', defence: 'dfLeave', declarer: 'dcLeave', scoring: 'sqLeave', dealGen: 'dgLeave', explorer: 'leaveExplorer', flashcards: 'leaveFlashcards', solver: 'svLeave', handEval: 'heLeave' };
    if (typeof closeModal === 'function') closeModal();
    for (const [id, f] of Object.entries(L)) { const el = document.getElementById(id); if (el && !el.classList.contains('hidden') && typeof window[f] === 'function') window[f](); }
    if (!document.getElementById('tableView').classList.contains('hidden') && typeof goHome === 'function') goHome();
  });
  async function enter(scr, r) { // r: a number in [0,1) for the screens that need a choice
    await home().catch(() => { }); await sleep(150);
    if (ENTER[scr]) return tapSel(ENTER[scr]);
    if (scr === 'options') return page.evaluate(() => showOptions());
    if (scr === 'syscard') return page.evaluate(() => document.querySelector('[data-syscard]') && document.querySelector('[data-syscard]').click());
    if (scr === 'mini' || scr === 'rubber') { await tapSel('#practiceNew'); await sleep(250); await page.evaluate(m => { const r = [...document.querySelectorAll('#modalRoot input[type=radio]')].find(x => (x.closest('label') || x.parentElement).textContent.toLowerCase().includes(m)); if (r) r.click(); }, scr === 'mini' ? 'mini' : 'rubber'); return tapSel('#pmStart').catch(() => { }); }
    if (scr === 'record') { // a hand record (with the bid review) of a robot-played board added to the practice table's results
      await tapSel('#practiceBtn'); await sleep(400);
      return page.evaluate(r => { if (!T || !T.hands) return; const R = seededRand('rec' + r), h = deal(R), o = simulateBoard(h, T.dealer, T.vul);
        T.history.push({ board: T.board, dealer: T.dealer, vul: T.vul, hands: h, auction: o.auction, contract: o.contract, tricks: o.tricks, declTricks: o.declTricks, scoreNS: o.scoreNS });
        showRecord(T.history.length - 1, r < 0.5); }, r);
    }
    if (scr === 'replay') { await tapSel('#practiceBtn'); await sleep(300); return page.evaluate(() => { const r = document.querySelector('[data-record]'); if (r) r.click(); }); }
    if (scr === 'share') {
      // a robot-played board, cut short at a random card, sometimes with a claim, sometimes damaged
      const v = await page.evaluate(r => {
        const R = seededRand('mk' + r), board = 1 + Math.floor(R() * 16), dealer = boardDealer(board), vul = boardVul(board), hands = deal(R);
        const o = simulateBoard(hands, dealer, vul), flat = o.tricks.flatMap(t => t.cards), cut = Math.floor(R() * (flat.length + 1)), tricks = [];
        flat.slice(0, cut).forEach(pc => { let t = tricks[tricks.length - 1]; if (!t || t.cards.length === 4) tricks.push(t = { leader: pc.seat, cards: [] }); t.cards.push(pc); });
        let s = shareEncode({ board, dealer, vul, hands, auction: o.auction, tricks, contract: o.contract, declTricks: R() < 0.3 ? Math.floor(R() * 14) : null });
        const q = R();
        if (q < 0.15) s = s.slice(0, Math.floor(s.length * R()));
        else if (q < 0.3) { const i = Math.floor(R() * s.length); s = s.slice(0, i) + 'ABCxyz-_.019'[Math.floor(R() * 12)] + s.slice(i + 1); }
        else if (q < 0.4) s += '.' + ['99', '-1', '14', 'x', '0', ''][Math.floor(R() * 6)];
        return s;
      }, r);
      return page.goto(base + '#deal=' + v);
    }
  }
  async function gen() { // the next action from the RNG
    const r = R();
    if (r < 0.03) return { k: 'enter', scr: pick(SCREENS), r: R() };
    if (r < KEYP) return { k: 'key', key: pick(KEYS) };
    const q = r - KEYP + 0.10; // the rest shifts up when more steps are keys
    if (q < 0.115) return { k: 'reload' };
    if (q < 0.13) return { k: 'back' };
    if (q < 0.145) { if (R() < 0.5) return { k: 'resize', rot: true }; const z = pick(phone ? [[360, 640], [375, 667], [390, 844], [414, 896], [320, 568], [430, 932]] : [[1280, 800], [900, 700], [1024, 768], [700, 900], [1440, 900]]); return { k: 'resize', w: z[0], h: z[1] }; }
    if (q < 0.16) return { k: 'point', x: R(), y: R() };
    const c = await page.evaluate(CANDS, SKIP).catch(() => ({ cands: [] }));
    if (!c.cands.length) return { k: 'key', key: 'Escape' };
    const i = Math.floor(R() * c.cands.length), x = c.cands[i];
    if (x.kind === 'select' || x.kind === 'range') return { k: x.kind, label: x.label, i, v: R() };
    if (x.kind === 'fill') return { k: 'fill', label: x.label, i, text: pick(TEXTS), enter: R() < 0.5 };
    return { k: R() < 0.06 ? 'dbl' : 'tap', label: x.label, i };
  }
  async function act(a) {
    if (a.k === 'enter') return enter(a.scr, a.r);
    if (a.k === 'key') return page.keyboard.press(a.key);
    if (a.k === 'reload') return page.reload({ waitUntil: 'load' });
    if (a.k === 'back') { await page.goBack({ timeout: 3000 }).catch(() => { }); if (!page.url().startsWith(base)) await page.goto(base); return; }
    if (a.k === 'resize') { const v = page.viewportSize(); return page.setViewportSize(a.rot ? { width: v.height, height: v.width } : a.w ? { width: a.w, height: a.h } : phone ? { width: 360 + (v.width % 7) * 10, height: 640 + (v.height % 5) * 40 } : { width: v.width === 1280 ? 900 : 1280, height: 800 }); } // (no w: logs from the first version)
    if (a.k === 'goto') return page.goto(base + (a.hash || ''));
    if (a.k === 'point') { const v = page.viewportSize(); const x = Math.floor(a.x * v.width), y = Math.floor(a.y * v.height); return phone ? page.touchscreen.tap(x, y) : page.mouse.click(x, y); }
    // controls: find the same label (nearest index), else the same index
    const c = await page.evaluate(CANDS, SKIP).catch(() => ({ cands: [] }));
    let best = null; for (let j = 0; j < c.cands.length; j++) if (c.cands[j].label === a.label && (!best || Math.abs(j - a.i) < Math.abs(best.j - a.i))) best = { j, x: c.cands[j] };
    if (!best) return 'missing';
    const sel = `[data-mk="${best.x.id}"]`;
    if (a.k === 'select') return page.evaluate(([sel, v]) => { const s = document.querySelector(sel); if (s && s.options.length) { s.selectedIndex = Math.floor(v * s.options.length); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); } }, [sel, a.v]);
    if (a.k === 'range') return page.evaluate(([sel, v]) => { const s = document.querySelector(sel); if (s) { const lo = +s.min || 0, hi = +(s.max || 100); s.value = String(Math.round(lo + v * (hi - lo))); s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); } }, [sel, a.v]);
    if (a.k === 'fill') { await page.locator(sel).first().fill(a.text, { timeout: 1500, force: true }); if (a.enter) await page.keyboard.press('Enter'); return; }
    return tapSel(sel, a.k === 'dbl' ? 2 : 1);
  }
  try {
    await page.goto(base); await sleep(400);
    const first = log ? null : { k: 'enter', scr: start === 'any' ? pick(SCREENS) : start, r: R() };
    const list = log || [first];
    for (let n = 0; log ? n < log.length : n < STEPS; n++) {
      const a = log ? log[n] : n === 0 ? first : await gen();
      if (!log) actions.push(a);
      try { await act(a); } catch (e) { if (!/Target closed|detached|Timeout|timeout|navigat|not visible|not attached|intercepts pointer|outside of the viewport|Execution context|Cannot type text/i.test(e.message)) fail('driver', e.message.split('\n')[0]); }
      await sleep(a.k === 'reload' || a.k === 'enter' ? 450 : GAP);
      const s = await page.evaluate(() => { const e = window.__mk ? window.__mk.errs.splice(0) : []; return e; }).catch(() => []);
      for (const e of s) fail('page', e);
      const inv = await page.evaluate(INV).catch(() => []);
      for (const p of inv) fail('invariant', p);
      // stuck: nothing to tap and no way out for a while; a dialog with no button that Escape doesn't close
      const c = await page.evaluate(CANDS, SKIP).catch(() => null);
      if (c) {
        stuckN = c.cands.length ? 0 : stuckN + 1;
        if (stuckN >= 6) { fail('stuck', 'no enabled control for 6 steps at ' + c.url); stuckN = -1000; }
        if (c.modal && !c.cands.length) { modalN++; if (modalN >= 3) { await page.keyboard.press('Escape'); await sleep(150); const still = await page.evaluate(() => !!document.querySelector('#modalRoot .modal')).catch(() => false); if (still) fail('stuck', 'dialog with no control that Escape does not close'); modalN = 0; } } else modalN = 0;
      }
      if (fails.length && (log || A.stopfirst !== '0')) { if (!log) break; }
    }
    // a replayed log: keep watching a few seconds, for what the last step set going (an analysis, a robot's card)
    if (log) for (let k = 0; k < 6 && !fails.length; k++) {
      await sleep(700);
      for (const e of await page.evaluate(() => window.__mk ? window.__mk.errs.splice(0) : []).catch(() => [])) fail('page', e);
      for (const p of await page.evaluate(INV).catch(() => [])) fail('invariant', p);
    }
  } catch (e) { fail('driver', e.message.split('\n')[0]); }
  await ctx.close().catch(() => { });
  return { fails, actions: log || actions };
}

// --- shrink: drop chunks of the log while the same failure (first line kind + text) still shows
const fkey = f => f.replace(/\d+/g, '#').slice(0, 120);
async function shrink(browser, base, vp, log, target, seed) {
  const still = async l => { for (let k = 0; k < 2; k++) { const r = await run(browser, base, { seed, vp, log: l }); if (r.fails.some(f => fkey(f) === target)) return true; } return false; };
  let cur = log.slice(), chunk = Math.max(1, Math.floor(cur.length / 2));
  while (chunk >= 1) {
    let changed = false;
    for (let i = 0; i < cur.length;) {
      const cand = cur.slice(0, i).concat(cur.slice(i + chunk));
      if (cand.length && await still(cand)) { cur = cand; changed = true; console.log(`  shrink: ${cur.length} steps`); } else i += chunk;
    }
    if (!changed) chunk = Math.floor(chunk / 2);
  }
  return cur;
}

// --- regression repros: minimal logs of bugs this test found (each one must now run clean)
const REGRESS = [
  // style.css .layout under 861px was 1fr, whose min-content floor (the hand fanned for the old width) held the column
  // wide: narrowing a phone window shrank the table a few px a frame, with "ResizeObserver loop" errors
  { name: 'narrower phone window: table refits at once (no ResizeObserver loop)', vp: 'phone', actions: [{ k: 'enter', scr: 'practice', r: 0 }, { k: 'resize', w: 360, h: 640 }, { k: 'resize', w: 320, h: 568 }] },
  // js/share.js logged a damaged #deal= link as a console error (it is the sender's typo; a toast says so)
  // js/defence.js, declarer.js, counting.js, leadtrainer.js, drills.js: leaving a screen while its worker was still
  // loading its scripts (slow network) dropped the worker's error handler before terminate(), so the aborted load came
  // back as an uncaught page error. delay: ms each script is held back by the server
  { name: 'leave practice screens while their workers load (slow scripts)', vp: 'desktop', delay: 120, actions: ['defence', 'declarer', 'counting', 'lt', 'defence', 'counting', 'home'].map(scr => ({ k: 'enter', scr, r: 0 })) },
  { name: 'damaged deal link', vp: 'phone', actions: [{ k: 'goto', hash: '#deal=3.Se.ABCxyz' }, { k: 'reload' }] },
];

const slowJs = ms => p => /\.js$/.test(p) && !/^\/js\/min\/(render|app)\.js/.test(p) ? ms : 0;
const srv = await serve(A.slow ? { delay: slowJs(+A.slow) } : {});
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let bad = 0;
if (A.replay) {
  const L = JSON.parse(fs.readFileSync(A.replay, 'utf8'));
  const r = await run(browser, srv.base, { vp: L.vp, log: L.actions, seed: L.seed || 0, rs: L.rs });
  console.log(r.fails.length ? 'FAIL ' + r.fails.join('\n     ') : 'ok   replay clean'); bad += r.fails.length ? 1 : 0;
  if (r.fails.length && A.shrink) {
    const acts = await shrink(browser, srv.base, L.vp, L.actions, fkey(A.target ? r.fails.find(f => f.includes(A.target)) || r.fails[0] : r.fails[0]), L.seed || 0);
    const f = A.replay.replace(/\.json$/, '') + '-min.json'; fs.writeFileSync(f, JSON.stringify({ ...L, actions: acts }));
    console.log(`     shrunk to ${acts.length} steps: ${f}\n     ${JSON.stringify(acts)}`);
  }
} else {
  for (const g of REGRESS) {
    const slow = g.delay && await serve({ delay: slowJs(g.delay) });
    const r = await run(browser, slow ? slow.base : srv.base, { vp: g.vp, log: g.actions, seed: g.seed || 0 });
    if (slow) await slow.close();
    console.log((r.fails.length ? 'FAIL ' : 'ok   ') + 'regression: ' + g.name + (r.fails.length ? '\n     ' + r.fails.join('\n     ') : '')); bad += r.fails.length ? 1 : 0;
  }
  if (!A.regress) for (const vp of VPS) for (const seed of SEEDS) {
    const start = A.start || SCREENS[seed % SCREENS.length];
    const r = await run(browser, srv.base, { seed, vp, start });
    if (!r.fails.length) { console.log(`ok   seed ${seed} ${vp} from ${start}: ${r.actions.length} steps`); continue; }
    bad++;
    console.log(`FAIL seed ${seed} ${vp} from ${start} after ${r.actions.length} steps\n     ${r.fails.join('\n     ')}`);
    let acts = r.actions;
    if (A.shrink) acts = await shrink(browser, srv.base, vp, acts, fkey(r.fails[0]), seed);
    const f = path.join(OUT, `monkey-${vp}-${seed}.json`);
    fs.writeFileSync(f, JSON.stringify({ vp, seed, start, fails: r.fails, actions: acts }));
    console.log(`     log (${acts.length} steps): ${f}${acts.length <= 12 ? '\n     ' + JSON.stringify(acts) : ''}`);
  }
}
await browser.close(); await srv.close();
console.log(bad ? `${bad} run(s) FAILED` : 'all runs clean');
process.exitCode = bad ? 1 : 0;
