// What the bidding showed (feature: showed): once the auction is over, a button under the auction (and More > Bidding
// summary) opens a window with every hand's calls, each call's meaning and what they show together by the robots'
// system; the hand record has the same as a folded section. Phone and desktop, light and dark.
//   NODE_PATH=<dir with playwright-core> node tests/showed.pw.mjs [--shots=dir]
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
for (const scheme of ['light', 'dark']) for (const [w, h] of [[375, 812], [1280, 800]]) {
  const tag = `${w}px ${scheme}`;
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(800);
  // a fixed auction: N 1NT (15-17 balanced), E pass, S 2C (Stayman), W pass, N 2S, E pass, S 4S, all pass
  const r = await page.evaluate(async () => {
    startPractice(true);
    await new Promise(r => setTimeout(r, 200));
    await act(s => {
      s.dealer = 'N'; s.phase = 'auction';
      s.auction = [['N', '1N'], ['E', 'P'], ['S', '2C'], ['W', 'P'], ['N', '2S'], ['E', 'P'], ['S', '4S'], ['W', 'P'], ['N', 'P'], ['E', 'P']].map(([by, call]) => ({ by, call }));
    });
    const during = !!document.querySelector('#pane-auction [data-showed]');
    await act(s => { s.contract = { level: 4, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; s.play = { leader: 'E', tricks: [] }; });
    await new Promise(r => setTimeout(r, 100));
    return { during, after: !!document.querySelector('#pane-auction [data-showed]'), more: !!document.querySelector('#toolsBox [data-showed]') };
  });
  check(!r.during && r.after && r.more, `${tag}: the button shows once the auction is over, and in More (${JSON.stringify(r)})`);
  if (w === 375) await page.evaluate(() => document.querySelector('#pane-auction [data-showed]').scrollIntoView({ block: 'center' }));
  await page.click('#pane-auction [data-showed]'); await sleep(200);
  const m = await page.evaluate(() => {
    const box = document.querySelector('.modal.sw-modal .box');
    const seats = [...box.querySelectorAll('.sw-seat')].map(s => ({ label: s.querySelector('h3').firstChild.textContent, sum: s.querySelector('.sw-sum')?.textContent || '', calls: [...s.querySelectorAll('.sw-calls li')].map(li => li.textContent) }));
    const over = box.scrollWidth > box.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth;
    const heading = box.querySelector('h2')?.textContent;
    return { seats, over, heading, focusIn: box.contains(document.activeElement), name: document.querySelector('.modal').getAttribute('aria-label') || document.querySelector('.modal').getAttribute('aria-labelledby') };
  });
  const n = m.seats.find(s => s.label.startsWith('North')), s = m.seats.find(s => s.label === 'You');
  check(m.heading === 'What the bidding showed' && m.focusIn, `${tag}: the window opens with its heading and the focus inside`);
  check(m.seats.map(x => x.label.split(' ')[0]).join(',') === 'North,East,You,West', `${tag}: every hand, dealer first (${m.seats.map(x => x.label).join(', ')})`);
  check(n && /15-17 points/.test(n.sum) && /balanced/.test(n.sum) && /4\+ spades/.test(n.sum), `${tag}: North's calls add up to 15-17, balanced, four spades ("${n && n.sum}")`);
  check(n && n.calls.length === 2 && /^1NT/.test(n.calls[0]) && /^2♠/.test(n.calls[1]), `${tag}: North's calls listed with their meanings (${n && n.calls.join(' | ')})`);
  check(s && s.calls.some(c => /^2♣/.test(c) && /Stayman/i.test(c)), `${tag}: your 2♣ read as Stayman (${s && s.calls.join(' | ')})`);
  check(!m.over, `${tag}: nothing wider than the window or the page`);
  const ax = await axeIn(page, '#modalRoot'); check(!ax.length, `${tag}: axe on the window: ${ax.join(' | ') || 'no serious findings'}`);
  if (A.shots) await page.screenshot({ path: `${A.shots}/showed-${w}-${scheme}.png` });
  await page.keyboard.press('Escape'); await sleep(150);
  check(await page.evaluate(() => !document.querySelector('.sw-modal')), `${tag}: Escape closes it`);
  // the hand record: a folded section, opened by its summary
  const rec = await page.evaluate(async () => {
    await act(s => { finishBoard(s, 10); });
    await new Promise(r => setTimeout(r, 150));
    showRecord(T.history.length - 1);
    const grid2c = [...document.querySelectorAll('#modalRoot .agrid .c')].find(c => c.textContent === '2♣')?.dataset.alert || ''; // the record's own auction too (it once read the board just finished as live: your calls unexplained)
    const d = document.querySelector('#modalRoot details.sw-rec');
    if (!d) return null;
    const closed = !d.open; d.querySelector('summary').click();
    const south = [...d.querySelectorAll('.sw-seat')].find(x => x.querySelector('h3').firstChild.textContent === 'South');
    return { closed, open: d.open, seats: d.querySelectorAll('.sw-seat').length, north: d.querySelector('.sw-sum')?.textContent, south: south && /Stayman/.test(south.textContent), grid2c };
  });
  check(rec && rec.closed && rec.open && rec.seats === 4 && /15-17 points/.test(rec.north) && rec.south && /Stayman/.test(rec.grid2c), `${tag}: the hand record has it folded; opened it lists the four hands (${JSON.stringify(rec)})`);
  if (A.shots) { await page.evaluate(() => document.querySelector('#modalRoot details.sw-rec').scrollIntoView()); await page.screenshot({ path: `${A.shots}/showed-rec-${w}-${scheme}.png` }); }
  // a person's calls at the table (here West, made a person for the test) are explained only by their own alerts
  const hum = await page.evaluate(async () => {
    closeModal();
    await act(s => { s.seats.W = { kind: 'human', id: 'x-other', name: 'Pat' }; s.phase = 'auction'; s.contract = null; s.auction = [{ by: 'N', call: '1N' }, { by: 'E', call: 'P' }, { by: 'S', call: '3N' }, { by: 'W', call: 'X', alert: 'Asks for a lead' }, { by: 'N', call: 'P' }, { by: 'E', call: 'P' }, { by: 'S', call: 'P' }]; s.dealer = 'N'; });
    await act(s => { s.contract = { level: 3, strain: 'N', declarer: 'S', doubled: 1 }; s.phase = 'play'; s.play = { leader: 'W', tricks: [] }; });
    const m = Showed.model(T), w = m.find(x => x.seat === 'W'), n = m.find(x => x.seat === 'N');
    return { wSum: w.sum, wSys: w.system, wText: w.calls[0].text, nSum: n.sum };
  });
  check(!hum.wSum && !hum.wSys && hum.wText === 'Asks for a lead' && /15-17/.test(hum.nSum), `${tag}: a person's call shows only its alert, with no summary (${JSON.stringify(hum)})`);
  check(!errs.length, `${tag}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
