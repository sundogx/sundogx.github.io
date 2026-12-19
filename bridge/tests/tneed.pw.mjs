// The play's "tricks needed" line (feature: tneed) and the replay's jumps between costly cards (feature: costnav).
// tneed: under the trick count (beside it on phones) during the play: "Need 9 more" when your side declares, the tricks
// to beat it when you defend, "Made" / "Defeated" once the count settles it; gone when the board ends. costnav: the
// hand record's card-by-card replay has "‹ Costly card" and "Costly card ›", which step to the cards the double-dummy
// review marks as costing a trick (also [ and ]). Phone and desktop, light and dark.
//   NODE_PATH=<dir with playwright-core> node tests/tneed.pw.mjs [--shots=dir]
import { chromium, serve, checks, sleep, args } from './lib/pw.mjs';
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
for (const [w, h, scheme] of [[375, 812, 'light'], [1280, 800, 'dark']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => { Prefs.robotLevel = 'beginner'; startPractice(true); }); await sleep(600);
  // 4S by South, no cards yet: we declare and need 10
  const shown = () => page.evaluate(() => { const el = [...document.querySelectorAll('.pinfo .tneed')].find(e => e.offsetParent); return el ? { text: el.querySelector('[aria-hidden]').textContent, sr: el.querySelector('.sr').textContent, cls: el.className, color: getComputedStyle(el).color } : null; });
  const set = (level, strain, declarer, plays) => page.evaluate(([level, strain, declarer, plays]) => act(s => {
    s.contract = { level, strain, declarer, doubled: 0 }; s.phase = 'play'; s.play = { tricks: [] }; s.claim = null;
    for (let i = 0; i < plays && s.phase === 'play'; i++) { const seat = playTurn(s.play, s.contract); A.card(s, seat, legalPlays(s.hands, s.play, s.contract, seat)[0]); }
  }), [level, strain, declarer, plays]);
  await page.evaluate(() => { stopRobot(); scheduleRobot = () => { }; }); // the test plays every card itself
  await set(4, 'S', 'S', 0); await sleep(150);
  let r = await shown();
  check(r && r.text === 'Need 10 more' && /needs 10 more tricks to make/.test(r.sr), `${w}px: declaring 4♠, no tricks yet: "${r && r.text}" / "${r && r.sr}"`);
  if (A.shots) await page.screenshot({ path: `${A.shots}/tneed-${w}-decl.png` });
  // defending 4S by West: we need 4 to beat it
  await set(4, 'S', 'W', 0); await sleep(150);
  r = await shown();
  check(r && r.text === 'Need 4 more' && /4 more tricks to beat/.test(r.sr), `${w}px: defending 4♠: "${r && r.text}"`);
  // part way: the count follows the tricks won
  const mid = await page.evaluate(async () => {
    await act(s => { for (let i = 0; i < 16; i++) { const seat = playTurn(s.play, s.contract); A.card(s, seat, legalPlays(s.hands, s.play, s.contract, seat)[0]); } });
    const done = completedTricks(T.play), ours = done.filter(tr => sameSide(trickWinner(tr, T.contract.strain), 'S')).length;
    return { ours, theirs: done.length - ours };
  });
  await sleep(150); r = await shown();
  const need = 4 - mid.ours, want = need <= 0 ? 'Defeated' : mid.theirs >= 10 ? 'Made' : `Need ${need} more`;
  check(r && r.text === want, `${w}px: after 4 tricks (us ${mid.ours}, them ${mid.theirs}): "${r && r.text}", expected "${want}"`);
  // 1NT by South, played to the end with the first legal card: the line settles, then goes with the result panel
  await set(1, 'N', 'S', 0);
  const fin = await page.evaluate(async () => {
    const seen = [];
    for (let k = 0; k < 13; k++) {
      await act(s => { for (let i = 0; i < 4; i++) { const seat = playTurn(s.play, s.contract); A.card(s, seat, legalPlays(s.hands, s.play, s.contract, seat)[0]); } });
      if (T.phase !== 'play') break;
      const done = completedTricks(T.play), ours = done.filter(tr => sameSide(trickWinner(tr, 'N'), 'S')).length, theirs = done.length - ours;
      const want = ours >= 7 ? 'Made' : theirs >= 7 ? 'Defeated' : `Need ${7 - ours} more`;
      const el = [...document.querySelectorAll('.pinfo .tneed')].find(e => e.offsetParent);
      seen.push({ want, got: el && el.querySelector('[aria-hidden]').textContent, cls: el && el.className });
    }
    return { seen, phase: T.phase, left: !![...document.querySelectorAll('.pinfo .tneed')].find(e => e.offsetParent) };
  });
  const bad = fin.seen.filter(x => x.want !== x.got);
  check(!bad.length && fin.seen.length === 12, `${w}px: 1NT played out, the line after each trick is right (${fin.seen.map(x => x.got).join(', ')})`);
  const last = fin.seen[fin.seen.length - 1];
  check(last && /(good|bad)/.test(last.cls) && (last.got === 'Made') === /good/.test(last.cls), `${w}px: "${last && last.got}" coloured for your side (${last && last.cls})`);
  check(fin.phase === 'done' && !fin.left, `${w}px: no line once the board is over (${fin.phase})`);
  // the board's review: open the hand record's replay and step through the costly cards
  await page.evaluate(() => { const i = T.history.length - 1; showRecord(i, true); });
  let c = null;
  for (let i = 0; i < 150; i++) { // the review checks each card double dummy in a worker
    await sleep(200);
    c = await page.evaluate(() => { const rv = playReview(T.history[T.history.length - 1]); return rv && rv.done ? rv.res.map((r, i) => r && r.loss > 0 ? i + 1 : 0).filter(Boolean) : null; });
    if (c) break;
  }
  check(c && c.length > 0, `${w}px: the first-legal-card play has costly cards (${c && c.length})`);
  await sleep(100);
  const nav = await page.evaluate(async want => {
    const box = $('replayBox'), q = l => box.querySelector(`[data-rc][aria-label="${l}"]`);
    const out = { prev0: q('Previous card that cost a trick')?.disabled, steps: [], notes: [] };
    for (let i = 0; i < want.length; i++) {
      const b = q('Next card that cost a trick'); if (!b || b.disabled) break;
      b.click(); await new Promise(r => setTimeout(r, 30));
      out.steps.push(+box.querySelector('[data-rc][aria-label="Previous card that cost a trick"]').dataset.rc || 0);
      out.notes.push(box.querySelector('.rpnote').textContent);
      out.focus = document.activeElement && document.activeElement.getAttribute('aria-label');
    }
    out.nextEnd = q('Next card that cost a trick').disabled;
    q('Previous card that cost a trick').click(); await new Promise(r => setTimeout(r, 30));
    out.back = box.querySelector('.rpnote').textContent;
    // [ and ] from the keyboard do the same
    const key = k => document.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }));
    box.querySelector('[data-rp="start"]').click(); await new Promise(r => setTimeout(r, 30));
    key(']'); await new Promise(r => setTimeout(r, 30)); out.key1 = box.querySelector('.rpnote').textContent;
    key(']'); key('['); await new Promise(r => setTimeout(r, 30)); out.key2 = box.querySelector('.rpnote').textContent;
    return out;
  }, c);
  check(nav.prev0 === true, `${w}px: at the start, "‹ Costly card" is disabled`);
  check(nav.notes.length === c.length && nav.notes.every(n => /It cost \d trick/.test(n)), `${w}px: "Costly card ›" visits each of the ${c.length} costly cards, the note naming the cost (${nav.notes[0]})`);
  check(nav.nextEnd && nav.focus, `${w}px: at the last one "Costly card ›" is disabled and focus stays on a costly-card button (${nav.focus})`);
  check(/It cost/.test(nav.back), `${w}px: "‹ Costly card" goes back to the one before`);
  check(nav.key1 === nav.notes[0] && nav.key2 === nav.notes[0], `${w}px: ] goes to the first costly card from the start, ] then [ comes back to it`);
  // the review finds costly cards one by one while the replay is open: the costly-card button with the focus keeps it
  const keep = await page.evaluate(async first => {
    const box = $('replayBox'), rv = playReview(T.history[T.history.length - 1]), was = rv.res[first - 1];
    box.querySelector('[data-rp="start"]').click(); await new Promise(r => setTimeout(r, 30));
    box.querySelector('[data-rc][aria-label^="Next"]').focus();
    rv.res[first - 1] = { loss: 0, best: [] }; replayDraw(); // as if that card's result had not come in yet...
    const a1 = document.activeElement.getAttribute('aria-label') || document.activeElement.tagName;
    rv.res[first - 1] = was; replayDraw(); // ...and now it has: the buttons are drawn again
    const a2 = document.activeElement.getAttribute('aria-label') || document.activeElement.tagName;
    return { a1, a2 };
  }, c[0]);
  check(keep.a1 !== 'BODY' && (c.length > 1 ? keep.a2 === 'Next card that cost a trick' : keep.a2 !== 'BODY'), `${w}px: a costly card found while the focus is on its button: the focus stays (${JSON.stringify(keep)})`);
  const fit = await page.evaluate(() => { const b = $('replayBox').querySelector('.rpmore'), m = b.closest('.box') || b.parentElement; const r = b.getBoundingClientRect(), mr = m.getBoundingClientRect(); return r.left >= mr.left - 1 && r.right <= mr.right + 1; });
  check(fit, `${w}px: the costly-card row fits the dialog`);
  if (A.shots) { await page.evaluate(() => $('replayBox').scrollIntoView({ block: 'start' })); await page.screenshot({ path: `${A.shots}/costnav-${w}.png` }); }
  check(!errs.length, `${w}px: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
