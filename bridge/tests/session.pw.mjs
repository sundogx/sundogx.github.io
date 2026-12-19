// The last practice session on the home page (feature: session): back home after two or more practice boards, a box
// under the practice buttons gives the boards, the IMPs against the robot table, and the best and the worst board, each
// a link to its hand record; ✕ dismisses it; a reload keeps it; one more board alone clears it; opening the table only
// to look at a record keeps it. Phone and desktop, light and dark.
//   NODE_PATH=<dir with playwright-core> node tests/session.pw.mjs [--shots=dir]
import { chromium, serve, checks, sleep, args } from './lib/pw.mjs';
import fs from 'node:fs'; import path from 'node:path';
// axe-core next to playwright-core (optional, as tests/picture.pw.mjs): serious or critical findings in an element fail
const axeSrc = (() => { for (const d of (process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean)) { try { return fs.readFileSync(path.join(d, 'axe-core', 'axe.min.js'), 'utf8'); } catch { } } return null; })();
const axeIn = async (page, sel) => {
  if (!axeSrc) { console.log('     (axe-core not found next to playwright-core: axe check skipped)'); return []; }
  if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({ content: axeSrc });
  return page.evaluate(async sel => (await axe.run(document.querySelector(sel), { resultTypes: ['violations'] })).violations.filter(x => x.impact === 'serious' || x.impact === 'critical').map(x => `${x.impact} ${x.id} ${x.nodes.map(n => n.target).join(' ')}`), sel);
};
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
// finish the board at the table with a contract and tricks, and a made-up robot-table score (h.other) `diff` below N-S's
// score here, so the IMPs are known whatever the vulnerability
const finish = (page, c, tricks, diff) => page.evaluate(async ([c, tricks, diff]) => {
  await act(s => { s.contract = c; s.phase = 'play'; finishBoard(s, tricks); });
  const h = T.history[T.history.length - 1]; h.other = { auction: [], contract: null, declTricks: 0, scoreNS: h.scoreNS - diff };
  savePracticeHistory(); flushPractice();
}, [c, tricks, diff]);
for (const scheme of ['light', 'dark']) for (const [w, h] of [[375, 812], [1280, 800]]) {
  const tag = `${w}px ${scheme}`;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(800);
  check(await page.evaluate(() => $('sessBox').classList.contains('hidden')), `${tag}: no box before any practice`);
  // one board, then home: nothing to sum up yet
  await page.evaluate(() => startPractice(true)); await sleep(200);
  await finish(page, { level: 3, strain: 'N', declarer: 'S', doubled: 0 }, 9, 200); // +5 IMPs
  await page.evaluate(() => leaveTable()); await sleep(200);
  check(await page.evaluate(() => $('sessBox').classList.contains('hidden')), `${tag}: a single board is not summed up`);
  // three boards: +5, -10, 0 IMPs
  await page.evaluate(() => startPractice(false)); await sleep(200);
  const b0 = await page.evaluate(() => T.board);
  await page.evaluate(() => doAct('next')); await sleep(150);
  const b1 = await page.evaluate(() => T.board);
  await finish(page, { level: 3, strain: 'N', declarer: 'S', doubled: 0 }, 9, 200);
  await page.evaluate(() => doAct('next')); await sleep(150);
  const b2 = await page.evaluate(() => T.board);
  await finish(page, { level: 4, strain: 'S', declarer: 'N', doubled: 0 }, 9, -450);
  await page.evaluate(() => doAct('next')); await sleep(150);
  await finish(page, { level: 2, strain: 'H', declarer: 'E', doubled: 0 }, 8, 0);
  await page.evaluate(() => leaveTable()); await sleep(250);
  const box = await page.evaluate(() => {
    const b = $('sessBox'), r = b.getBoundingClientRect();
    return { hidden: b.classList.contains('hidden'), text: b.innerText.replace(/\s+/g, ' '), links: [...b.querySelectorAll('[data-sessrec]')].map(x => +x.dataset.sessrec), wide: document.documentElement.scrollWidth > innerWidth, inView: r.bottom <= innerHeight, region: b.getAttribute('role') === 'region' && !!b.getAttribute('aria-label') };
  });
  check(!box.hidden && /Last session: 3 boards, -5 IMPs against the robots/.test(box.text), `${tag}: the box sums up the session (${box.text})`);
  check(/Best: Board \d+ 3NT S =, \+5 IMPs/.test(box.text) && /Worst: Board \d+ 4♠ N -1, -10 IMPs/.test(box.text), `${tag}: best and worst board with result and IMPs`);
  check(box.links.join() === `${b1},${b2}` && b0 < b1, `${tag}: links to boards ${b1} and ${b2} (${box.links})`);
  check(!box.wide && box.inView && box.region, `${tag}: in view on the home page, no sideways scroll, a named region`);
  const ax = await axeIn(page, '#sessBox'); check(!ax.length, `${tag}: axe on the box: ${ax.join(' | ') || 'no serious findings'}`);
  if (A.shots) await page.screenshot({ path: `${A.shots}/session-${w}-${scheme}.png` });
  // a reload keeps it
  await page.reload(); await sleep(800);
  check(await page.evaluate(() => !$('sessBox').classList.contains('hidden') && /3 boards/.test($('sessBox').innerText)), `${tag}: still there after a reload`);
  // the worst board's link opens the practice table with its hand record
  await page.click(`#sessBox [data-sessrec="${b2}"]`); await sleep(300);
  const rec = await page.evaluate(() => ({ table: !$('tableView').classList.contains('hidden'), title: document.querySelector('#modalRoot h2')?.textContent }));
  check(rec.table && rec.title === `Board ${b2}`, `${tag}: the link opens board ${b2}'s hand record at the practice table (${JSON.stringify(rec)})`);
  // looking only: home again, the box stays
  await page.evaluate(() => { closeModal(); leaveTable(); }); await sleep(250);
  check(await page.evaluate(() => !$('sessBox').classList.contains('hidden')), `${tag}: opening the table only to look keeps the box`);
  // ✕ dismisses it, and the focus goes to the practice button
  await page.click('#sessBox [data-sessx]'); await sleep(100);
  const x = await page.evaluate(() => ({ hidden: $('sessBox').classList.contains('hidden'), stored: localStorage.getItem('bridge-sess'), focus: document.activeElement.id }));
  check(x.hidden && !x.stored && x.focus === 'practiceBtn', `${tag}: ✕ dismisses it (${JSON.stringify(x)})`);
  // a deal played again counts once, at its last play (it was in Best and Worst twice): board 2 is board 1 again
  const ag = await page.evaluate(() => {
    const b = (board, diff, replayOf) => ({ board, scoreNS: 0, contract: null, declTricks: null, other: { scoreNS: -diff }, ...(replayOf ? { replayOf } : {}) });
    const s = Sess.summary('x', [b(1, 200), b(2, -450, 1), b(3, 200), b(4, 100, 3), b(5, 0)]);
    return { s, html: Sess.html(s).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ') };
  });
  check(ag.s.boards === 3 && ag.s.n === 3 && ag.s.imps === -7 && ag.s.best.board === 4 && ag.s.worst.board === 2 && /Best: Board 4 \(board 3 again\)[^,]*, \+3 IMPs/.test(ag.html) && /Worst: Board 2 \(board 1 again\)[^,]*, -10 IMPs/.test(ag.html), `${tag}: a deal played again counts once, at its last play (${ag.html})`);
  // a broken store draws nothing
  await page.evaluate(() => { localStorage.setItem('bridge-sess', '{"v":1,"boards":"<b>x</b>","n":1,"imps":2}'); Sess.render(); });
  check(await page.evaluate(() => $('sessBox').classList.contains('hidden')), `${tag}: a malformed store is ignored`);
  check(!errs.length, `${tag}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
