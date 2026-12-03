// Practice open in two tabs at once (round 25). Both tabs used to save 'bt:practice' / 'bt:practice-hist' over each
// other: the tab left behind wrote its older board over the newer one, and a reload then showed a board that was
// both finished in the record and live again. Now a tab that sees another tab save practice stops saving, and takes
// the newer table at once when it is used again (any move, or coming back to the tab).
// Also: storage that fills up mid-session (every setItem throws): no page errors, play goes on, one warning.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/practicetabs.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve({ route(p, req, res) { if (!p.startsWith('/api/')) return false; res.writeHead(200, { 'content-type': 'application/json' }); res.end('{"tables":[]}'); return true; } });
const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED });
const C = checks(), { check } = C;
const ctx = await browser.newContext({ serviceWorkers: 'block' });
await ctx.addInitScript(() => { if (!localStorage.getItem('bt:me')) { localStorage.setItem('bridge-prefs', JSON.stringify({ speed: 'fast' })); localStorage.setItem('bt:me', JSON.stringify({ name: 'Tester', secret: 'sekret-123456' })); } });
const errs = [];
const open = async () => { const p = await ctx.newPage(); p.on('pageerror', e => errs.push(String(e))); await p.goto(srv.base); await sleep(800); return p; };
// South passes and plays its first legal card until stop(phase) or the board ends
async function playTo(page, stop) {
  for (let i = 0; i < 800; i++) {
    const s = await page.evaluate(() => {
      if (!T) return 'none';
      if (T.phase === 'done') return 'done';
      if (T.claim && T.claim.need && T.claim.need.includes(mySeat(T)) && !(T.claim.acc || {})[mySeat(T)]) doAct('respond', true);
      else if (isMyTurn(T)) { const ts = turnSeat(T); if (T.phase === 'auction') doAct('call', 'P'); else doAct('card', ts, legalPlays(T.hands, T.play, T.contract, ts)[0]); }
      return T.phase;
    });
    if (stop(s)) return s;
    await sleep(60);
  }
  return 'stuck';
}
// back to a tab: headless Chrome sends no focus or visibility events on bringToFront, so send them as a browser does
const front = async p => { await p.bringToFront(); await p.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); }); await sleep(300); };
const state = p => p.evaluate(() => T ? { board: T.board, hist: T.history.length, phase: T.phase, boards: T.history.map(h => h.board) } : null);
const saved = p => p.evaluate(() => { const t = JSON.parse(localStorage.getItem('bt:practice')), h = JSON.parse(localStorage.getItem('bt:practice-hist')); return { board: t.board, histN: t.histN, phase: t.phase, boards: h.history.map(x => x.board) }; });
try {
  const a = await open();
  await a.click('#practiceBtn'); await a.waitForFunction(() => T && T.local);
  check(await playTo(a, s => s === 'done') === 'done', 'tab A: board 1 played');
  await a.evaluate(() => doAct('next')); await sleep(300);
  await a.evaluate(() => flushPractice());
  const b = await open();
  await b.click('#practiceBtn'); await b.waitForFunction(() => T && T.local);
  const sb = await state(b);
  check(sb.board === 2 && sb.hist === 1, `tab B continues the same practice (board ${sb.board}, ${sb.hist} played)`);
  // A plays board 2 to the end and deals board 3; B is left on board 2
  await front(a);
  check(await playTo(a, s => s === 'done') === 'done', 'tab A: board 2 played');
  await a.evaluate(() => doAct('next')); await sleep(300); await a.evaluate(() => flushPractice());
  const sa = await state(a);
  // B is used again: a move there
  await b.bringToFront();
  await b.evaluate(() => { if (isMyTurn(T) && T.phase === 'auction') doAct('call', 'P'); else doAct('claim', 0); });
  await sleep(1200);
  await b.evaluate(() => { document.dispatchEvent(new Event('visibilitychange')); window.dispatchEvent(new Event('focus')); });
  await sleep(600);
  const sb2 = await state(b);
  check(sb2.board === sa.board && sb2.hist === sa.hist, `tab B shows the newer table when used again (B board ${sb2.board}, ${sb2.hist} played; A board ${sa.board}, ${sa.hist} played)`);
  await b.evaluate(() => { try { flushPractice(); } catch (e) { } });
  const sv = await saved(b);
  check(sv.board === sa.board && sv.histN === sa.hist && !sv.boards.includes(sv.board), `the save keeps A's newer table: live board ${sv.board}, finished ${JSON.stringify(sv.boards)}`);
  // reload B: the table it continues is consistent
  await b.reload(); await sleep(800);
  await b.click('#practiceBtn'); await b.waitForFunction(() => T && T.local);
  const sb3 = await state(b);
  check(sb3.board === sa.board && !sb3.boards.includes(sb3.board), `after a reload: board ${sb3.board} live, finished ${JSON.stringify(sb3.boards)}`);
  // B plays on (A is now behind): A takes B's table when it is used again
  check(await playTo(b, s => s === 'done') === 'done', `tab B: board ${sb3.board} played`);
  await b.evaluate(() => flushPractice());
  await front(a); await sleep(300);
  const sa2 = await state(a), sbn = await state(b);
  check(sa2.hist === sbn.hist && sa2.phase === sbn.phase, `tab A takes B's newer table when it comes back (A ${sa2.hist} played ${sa2.phase}; B ${sbn.hist} ${sbn.phase})`);
  await b.close();

  // storage fills up mid-board: every setItem throws
  // (the toast watcher first: the first failing save, as the next board is dealt, warns at once; qa29)
  const toasts = []; await a.exposeFunction('__toast', t => toasts.push(t));
  await a.evaluate(() => new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) __toast(n.textContent); }).observe(document.body, { childList: true }));
  await a.evaluate(() => { window.__realSet = Storage.prototype.setItem; Storage.prototype.setItem = function () { throw new DOMException('full', 'QuotaExceededError'); }; });
  await a.evaluate(() => { if (T.phase === 'done') doAct('next'); });
  check(await playTo(a, s => s === 'done') === 'done', 'storage full: the board still plays to the end');
  await a.evaluate(() => doAct('next')); await sleep(600);
  check(await a.evaluate(() => T.phase !== 'done'), 'storage full: the next board is dealt');
  const warn = toasts.filter(t => /storage|saved|space/i.test(t));
  check(warn.length === 1, `storage full: one warning that practice is not being saved (${JSON.stringify(toasts)})`);
  await a.evaluate(() => { Storage.prototype.setItem = window.__realSet; });
  check(!errs.length, 'no page errors ' + errs.join(' | '));
} finally { await browser.close(); srv.close(); C.done(); }
