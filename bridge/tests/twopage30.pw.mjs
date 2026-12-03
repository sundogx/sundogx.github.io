// Two real pages at one online table (round 30): Ann (South, host, 390 px phone) and Ben (East, 1280 px), robots North
// and West, "opponents must agree to an undo" on. Both play their boards by tapping; Ann asks for an undo and Ben
// agrees by tapping, Ann claims and Ben answers by tapping; three boards. Fails on page/console errors, a turn that
// never comes, an undo or claim question that never shows, or "undefined/NaN/null" text.
//   npx wrangler dev --port 8879 --var TEST_TIME_SCALE:0.0167 --var ROBOT_DELAY_SCALE:0.3
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/twopage30.pw.mjs http://localhost:8879/
import { chromium, checks, sleep } from './lib/pw.mjs';
const BASE = (process.argv[2] || 'http://localhost:8879/').replace(/\/?$/, '/');
const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
const errs = [];
async function person(name, vp, mobile) {
  const ctx = await browser.newContext({ serviceWorkers: 'block', viewport: vp, isMobile: mobile, hasTouch: mobile });
  await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
  await ctx.addInitScript(n => { localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: 'sekret-' + n + '-0123456789abcdef-' + n })); const p = JSON.parse(localStorage.getItem('bridge-prefs') || '{}'); p.confirm = false; p.confirmBid = false; localStorage.setItem('bridge-prefs', JSON.stringify(p)); }, name);
  const page = await ctx.newPage();
  page.on('pageerror', e => errs.push(name + ' pageerror ' + e));
  page.on('console', m => { if (m.type() === 'error') errs.push(name + ' console ' + m.text()); });
  page.on('dialog', d => d.accept());
  await page.goto(BASE); await sleep(800);
  return { name, page, ctx };
}
const badText = page => page.evaluate(() => { const m = /\b(undefined|NaN|null|\[object Object\])\b/.exec(document.body.innerText); return m ? document.body.innerText.slice(Math.max(0, m.index - 60), m.index + 40) : ''; });
// one tap for whoever's turn it is on this page: a pass, or the first legal card (fanned cards: tap the left edge)
async function tapTurn(p) {
  return p.page.evaluate(() => {
    const yes = document.querySelector('[data-claim="yes"], [data-undoreply="yes"]'); if (yes) { yes.click(); return 'answer'; }
    if (!T || !isMyTurn(T)) return '';
    const el = document.querySelector(T.phase === 'auction' ? '#bidArea:not(.hidden) [data-call="P"]:not([disabled])' : '.card[data-play].legal');
    if (el) { el.click(); return 'tap'; }
    return '';
  });
}
try {
  const ann = await person('Ann', { width: 390, height: 844 }, true), ben = await person('Ben', { width: 1280, height: 800 }, false);
  await ann.page.click('#createBtn');
  await ann.page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 20000 });
  const code = await ann.page.evaluate(() => T.id);
  await ann.page.evaluate(() => doAct('settings', { undoAsk: true }));
  await ben.page.evaluate(code => openOnline(code), code);
  await ben.page.waitForFunction(() => T && Net.gotState, null, { timeout: 20000 });
  await ben.page.click('[data-sit="E"]');
  await ann.page.waitForFunction(() => T.seats.E && T.seats.E.kind === 'human', null, { timeout: 8000 });
  for (const s of ['N', 'W']) { await ann.page.click(`[data-robot="${s}"]`); await sleep(400); }
  check(await ann.page.waitForFunction(() => T.phase === 'auction', null, { timeout: 10000 }).then(() => true, () => false), 'the board starts');
  let undoAsked = false, undoDone = false, claimAsked = false, claimDone = false;
  for (let board = 1; board <= 3; board++) {
    let still = 0, last = '', stuck = false;
    for (let step = 0; step < 900; step++) {
      const st = await ann.page.evaluate(() => ({ phase: T.phase, board: T.board, mark: playMark(T) + ':' + !!T.claim + ':' + !!T.undoReq, tricks: T.play.tricks.length, mine: isMyTurn(T), decl: T.contract && T.contract.declarer, undoReq: !!T.undoReq, claim: !!T.claim }));
      if (st.board > board || st.phase === 'done') break;
      if (st.mark === last) { if (++still > 200) { stuck = true; break; } } else { still = 0; last = st.mark; }
      // board 1: after Ann's first card, ask for an undo (Ben must agree)
      if (!undoAsked && st.phase === 'play' && await ann.page.evaluate(() => !$('undoBtn').disabled && !$('undoBtn').classList.contains('hidden'))) {
        await ann.page.evaluate(() => $('undoBtn').click()); undoAsked = true;
        undoDone = await ben.page.waitForSelector('[data-undoreply="yes"]', { timeout: 8000 }).then(() => true, () => false);
        check(undoDone, 'Ben sees the undo question'); await sleep(300); continue;
      }
      // board 2: Ann (declarer or defender) claims all the rest at trick 6
      if (board === 2 && !claimAsked && st.phase === 'play' && st.tricks >= 6 && await ann.page.evaluate(() => !$('claimBtn').disabled && !$('claimBtn').classList.contains('hidden'))) {
        await ann.page.evaluate(() => $('claimBtn').click()); await sleep(400);
        const opt = await ann.page.$('#modalRoot [data-n]'); // the number of tricks
        if (opt) {
          await ann.page.evaluate(() => { const b = [...document.querySelectorAll('#modalRoot [data-n]')]; b[b.length - 1].click(); }); claimAsked = true; await sleep(400);
          await ann.page.evaluate(() => $('doClaim').click());
          claimDone = await ben.page.waitForSelector('[data-claim="yes"], [data-claim="no"]', { timeout: 8000 }).then(() => true, () => false);
          check(claimDone, 'Ben sees the claim question');
        } else await ann.page.keyboard.press('Escape');
        continue;
      }
      const a = await tapTurn(ann), b = await tapTurn(ben);
      await sleep(a || b ? 350 : 150);
    }
    check(!stuck, `board ${board}: played to the end by tapping on both pages`);
    await sleep(800);
    for (const p of [ann, ben]) { const bt = await badText(p.page); check(!bt, `board ${board}: ${p.name}'s page has no undefined/NaN/null text ${bt}`); }
    await ann.page.evaluate(() => doAct('next')); await sleep(1000);
  }
  check(undoAsked, 'an undo was asked for');
  check(!errs.length, `no page or console errors ${errs.slice(0, 6).join(' | ')}`);
  await ann.page.evaluate(() => doAct('close')).catch(() => { });
} finally { await browser.close(); C.done(); }
