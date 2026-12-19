// The practice result panel's "Next deal" list (feature: dealpick): the same choice as Options > Deals in practice,
// shown with the board's result; a pick is saved in Prefs, applies from the next board and shows in Options. Not in an
// 8-board match, MiniBridge, the daily deals or a what-if table. On a phone held upright it sits under your hand (the panel in the table has no room for it), else in the panel.
// Phone (light), desktop (dark) and a phone held sideways (the panel beside the table); the panel still fits.
//   NODE_PATH=<dir with playwright-core> node tests/dealpick.pw.mjs [--shots=dir]
import { chromium, serve, checks, sleep, args } from './lib/pw.mjs';
const A = args();
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
for (const [w, h, scheme] of [[375, 812, 'light'], [1280, 800, 'dark'], [320, 640, 'light'], [740, 360, 'light']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(1000);
  await page.evaluate(() => { startPractice(true); stopRobot(); scheduleRobot = () => { }; });
  await page.evaluate(() => act(s => { s.contract = { level: 3, strain: 'N', declarer: 'S', doubled: 0 }; s.phase = 'play'; finishBoard(s, 9); }));
  await sleep(300);
  const r = await page.evaluate(() => {
    const b = [...document.querySelectorAll('.banner.result')].find(e => e.offsetParent), land = !!b.closest('#playInfo'), all = [...document.querySelectorAll('[data-dealpick]')].filter(e => e.offsetParent), s = all[0];
    const f = $('felt').getBoundingClientRect(), bb = b.getBoundingClientRect(), sr = s && s.getBoundingClientRect(), box = s && (s.closest('.banner') || document.body).getBoundingClientRect();
    const plates = [...$('felt').querySelectorAll('.plate, .seat .name, .nm')].map(e => e.getBoundingClientRect()).filter(p => p.width && p.bottom > bb.top && p.top < bb.bottom && p.right > bb.left && p.left < bb.right).length;
    return { has: !!s, n: all.length, where: s && (s.closest('.banner') ? 'panel' : s.closest('#playInfo') ? 'under hand' : '?'), land, val: s && s.value, opts: s ? [...s.options].map(o => o.value) : [], fs: s && getComputedStyle(s).fontSize,
      inside: land || (bb.top >= f.top && bb.bottom <= f.bottom && bb.left >= f.left && bb.right <= f.right), sIn: sr && sr.left >= box.left && sr.right <= box.right, plates };
  });
  check(r.has && r.val === 'random' && r.opts.includes('declare') && r.opts.includes('slam'), `${w}px: the result panel has a Next deal list set to Random (${r.opts.join(',')})`);
  check(r.n === 1 && r.where === (w < 560 ? 'under hand' : 'panel') && r.land === (h < 520), `${w}px: one list, ${r.where} (${r.n})`);
  check(r.inside && r.sIn && !r.plates, `${w}px: the panel fits the table without covering a name plate, and the list fits its box (${JSON.stringify({ ...r, opts: r.opts.length })})`);
  check((w >= 560 && h >= 520) || r.fs === '16px', `${w}px: on a phone the list's text is 16 px, so the phone doesn't zoom in (${r.fs})`);
  if (A.shots) await page.screenshot({ path: `${A.shots}/dealpick-${w}.png` });
  // pick "I declare": saved, toast, used for the next board, shown in Options
  const p = await page.evaluate(async () => {
    const s = [...document.querySelectorAll('[data-dealpick]')].find(e => e.offsetParent);
    s.value = 'declare'; s.dispatchEvent(new Event('change', { bubbles: true }));
    await new Promise(r => setTimeout(r, 50));
    const saved = JSON.parse(localStorage.getItem('bridge-prefs')).deals, toastText = [...document.querySelectorAll('.toast')].map(t => t.textContent).join(' ');
    const b0 = T.board; document.querySelector('#felt [data-next], .banner.result [data-next]').click();
    await new Promise(r => setTimeout(r, 200));
    const S = T.hands.S, N = T.hands.N;
    showOptions(); await new Promise(r => setTimeout(r, 50));
    const opt = $('optDeals') && $('optDeals').value; closeModal();
    return { saved, toastText, next: T.board === b0 + 1, sH: hcp(S), nH: hcp(N), opt };
  });
  check(p.saved === 'declare' && /next board: I declare/.test(p.toastText), `${w}px: picking I declare saves it and says so ("${p.toastText}")`);
  check(p.next && p.sH >= 16 && p.sH > p.nH + 3, `${w}px: the next board is an I-declare deal (South ${p.sH}, North ${p.nH} HCP)`);
  check(p.opt === 'declare', `${w}px: Options shows the same choice (${p.opt})`);
  // a kind only another screen adds (a convention not loaded yet) still shows as chosen
  const o = await page.evaluate(async () => {
    Prefs.deals = 'conv'; savePrefs();
    await act(s => { s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
    const s = [...document.querySelectorAll('[data-dealpick]')].find(e => e.offsetParent);
    const r = { val: s && s.value, text: s && s.selectedOptions[0].textContent };
    Prefs.deals = 'random'; savePrefs();
    return r;
  });
  check(o.val === 'conv' && o.text === 'A convention', `${w}px: a convention deal type shows as chosen (${JSON.stringify(o)})`);
  // the list keeps the focus after a pick: A there plays the deal again (it picked "A convention" by type-ahead before)
  const k0 = await page.evaluate(async () => {
    await act(s => { s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
    [...document.querySelectorAll('[data-dealpick]')].find(e => e.offsetParent).focus();
    return { board: T.board, focused: document.activeElement.matches('[data-dealpick]') };
  });
  await page.keyboard.press('a'); await sleep(200);
  const k1 = await page.evaluate(() => ({ board: T.board, replayOf: T.replayOf, deals: Prefs.deals }));
  check(k0.focused && k1.board === k0.board + 1 && k1.replayOf === k0.board && k1.deals === 'random', `${w}px: A with the focus on the list plays the deal again and leaves the list alone (${JSON.stringify({ k0, k1 })})`);
  // Next board automatically (Options): it waits while the list has the focus (the next board took the list away
  // mid-choice), and counts down again once it's left
  if (w === 1280) {
    const an = await page.evaluate(async () => {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      Prefs.autoNext = true; Prefs.speed = 'fast'; // 5 s x 0.45
      await act(s => { s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
      const b0 = T.board; [...document.querySelectorAll('[data-dealpick]')].find(e => e.offsetParent).focus();
      await wait(3000); const held = T.board === b0 && T.phase === 'done' && document.activeElement.matches('[data-dealpick]');
      document.activeElement.blur(); await wait(3000); const went = T.board === b0 + 1;
      Prefs.autoNext = false; Prefs.speed = 'normal';
      return { held, went };
    });
    check(an.held && an.went, `${w}px: Next board automatically waits while the Next deal list has the focus, then goes on (${JSON.stringify(an)})`);
  }
  // not in an 8-board match or a what-if table
  const m = await page.evaluate(async () => {
    const out = {};
    await act(s => { s.m8 = { n: 8, done: false }; s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
    out.m8 = { on: typeof Match8 !== 'undefined' && Match8.on(T), pick: !![...document.querySelectorAll('[data-dealpick]')].find(e => e.offsetParent) };
    await act(s => { delete s.m8; s.whatIf = { board: 1 }; s.contract = { level: 1, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 7); });
    out.whatIf = !![...document.querySelectorAll('[data-dealpick]')].find(e => e.offsetParent);
    await act(s => { delete s.whatIf; });
    return out;
  });
  check((!m.m8.on || !m.m8.pick) && !m.whatIf, `${w}px: no Next deal list in an 8-board match or a what-if table (${JSON.stringify(m)})`);
  check(!errs.length, `${w}px: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
