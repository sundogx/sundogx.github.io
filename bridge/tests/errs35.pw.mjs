// Round 35 (err35): a walk over the main screens and flows that fails on any page error, unhandled rejection or
// console error: practice board start to finish (hint, undo, claim, hand record, review, what-if, image), Options and
// every option, every home button and the buttons in the window it opens, daily, challenge, system card, explanation
// popups, history, desktop to phone and back, and offline and back.
//   NODE_PATH=<dir with playwright-core> node tests/errs35.pw.mjs [--headed] [--vp=desk,phone]
import { chromium, args, serve, sleep, checks } from './lib/pw.mjs';
const A = args(), VPS = (A.vp || 'desk,phone').split(',');
const { server, base } = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const { check, done } = checks();
const SKIP_HOME = new Set(['createBtn', 'joinCodeBtn', 'otherDeviceBtn', 'refreshBtn', 'saveName', 'practiceBtn', 'practiceNew', 'dailyBtn']);
for (const vp of VPS) {
  const touch = vp === 'phone';
  const ctx = await browser.newContext({ viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: touch, isMobile: touch, serviceWorkers: 'block' });
  await ctx.route(/workers\.dev/, r => r.abort());
  const page = await ctx.newPage(); let step = 'load'; const errs = []; errs.push = (...a) => { if (A.v) console.log('  ' + a.join(' ')); return Array.prototype.push.apply(errs, a); };
  page.on('pageerror', e => errs.push(`[${vp} ${step}] ` + String(e.stack || e).split('\n').slice(0, 3).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|ERR_INTERNET_DISCONNECTED|net::ERR_FAILED/.test(m.text())) errs.push(`[${vp} ${step}] console: ` + m.text()); });
  page.on('dialog', d => d.accept().catch(() => { }));
  const ev = async (...a) => { for (let i = 0; i < 3; i++) { try { return await page.evaluate(...a); } catch (e) { if (!/context was destroyed|navigat/.test(e.message)) throw e; await page.waitForLoadState().catch(() => { }); await sleep(500); } } };
  const click = async sel => { const el = typeof sel === 'string' ? await page.$(sel) : sel; if (!el || !(await el.isVisible().catch(() => false))) return false; try { await (touch ? el.tap({ timeout: 2000 }) : el.click({ timeout: 2000 })); return true; } catch { return false; } };
  const closeM = async () => { for (let i = 0; i < 4 && await page.$('#modalRoot .modal'); i++) { await page.keyboard.press('Escape'); await sleep(200); } };
  const home = async () => { await page.waitForLoadState().catch(() => { }); await closeM(); if (!(await ev(() => { const h = document.getElementById('home'); return h && !h.classList.contains('hidden') && h.offsetParent !== null; }))) { await page.goto(base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id).catch(() => { }); await sleep(600); } };
  // click each visible button in the open window once (one level deep), closing anything it opens
  const pokeModal = async (label, max = 25) => {
    const n = await ev(() => document.querySelectorAll('#modalRoot .modal button, #modalRoot .modal [role=tab]').length);
    for (let i = 0; i < Math.min(n, max); i++) {
      const bs = await page.$$('#modalRoot .modal button, #modalRoot .modal [role=tab]'); const b = bs[i]; if (!b) break;
      const t = (await b.innerText().catch(() => '')).trim();
      if (/^(close|×|✕|done|cancel|back|leave|reset|clear|delete|erase|forget|start over)/i.test(t) || /×|✕/.test(t)) continue;
      step = `${label} > ${t.slice(0, 30)}`; saw('poke');
      await click(b); await sleep(350);
      if (!(await page.$('#modalRoot .modal'))) break; // the button left the window: stop poking it
    }
  };
  const st = () => ev(() => typeof T !== 'undefined' && T && { phase: T.phase, turn: turnSeat(T), me: mySeat(T), tricks: T.play.tricks.length, calls: T.auction.length, cur: T.play.tricks.reduce((n, x) => n + x.cards.length, 0), decl: T.contract && T.contract.declarer, modal: !!document.querySelector('#modalRoot .modal') });
  // play on in code as the user would (robot choices for our seats), until done or stopAt(s). The budget is for a
  // stall: it starts again at each call or card (on a busy machine the robots are slow, but a hang still fails), with
  // 4x the budget in all (round 39)
  const playOn = async (stopAt = () => false, budget = 60000) => {
    const t00 = Date.now(); let t0 = t00, last = '';
    while (Date.now() - t0 < budget && Date.now() - t00 < 4 * budget) {
      const s = await st(); if (!s) { await sleep(200); continue; }
      if (s.phase === 'done' || stopAt(s)) return s;
      const k = [s.phase, s.calls, s.tricks, s.cur].join(); if (k !== last) { last = k; t0 = Date.now(); }
      if (s.modal) { await closeM(); continue; }
      await ev(() => {
        const m = mySeat(T), P = { N: 'S', S: 'N', E: 'W', W: 'E' }, ts = turnSeat(T);
        if (T.claim && T.claim.need && T.claim.need.includes(m) && !(T.claim.acc || {})[m]) return doAct('respond', true);
        if (T.phase === 'auction' && ts === m) { const r = botCall(T.hands[m], m, T.dealer, T.auction, T.vul); return doAct('call', typeof r === 'string' ? r : r && r.call || 'P'); }
        if (T.phase === 'play' && (ts === m || (T.contract.declarer === m && ts === P[m]))) { const L = myLegal(T, ts); if (L.length) doAct('card', ts, L[Math.floor(Math.random() * L.length)]); }
      }).catch(e => errs.push(`[${vp} ${step}] playOn: ${e.message.split('\n')[0]}`));
      await sleep(150);
    }
    check(false, `${vp}: playOn budget at ${step} (${Date.now() - t0 >= budget ? 'no call or card for ' + budget / 1000 + ' s' : 'over ' + 4 * budget / 1000 + ' s in all'})`); return st();
  };
  await page.goto(base); await page.waitForFunction(() => typeof me !== 'undefined' && me.id); await sleep(800);
  // the hooks see a thrown error, an unhandled rejection and console.error (then those are taken back out)
  await ev(() => { setTimeout(() => { throw new Error('selftest1'); }); Promise.reject(new Error('selftest2')); console.error('selftest3'); }); await sleep(300);
  check(['selftest1', 'selftest2', 'selftest3'].every(k => errs.some(e => e.includes(k))), `${vp}: the hooks catch errors, rejections and console errors`);
  errs.length = 0;
  const seen = new Set(); const saw = what => seen.add(what);

  step = 'practice'; await click('#practiceBtn'); await sleep(800);
  await playOn(s => s.phase === 'auction' && s.turn === s.me);
  step = 'hint auction'; if (await click('#hintBtn')) { await sleep(700); await closeM(); }
  step = 'bid explanation'; for (const el of (await page.$$('#pane-auction [data-call], #tableView .auction [data-i], #tableView .bidcell')).slice(0, 3)) { await click(el); await sleep(300); await closeM(); }
  step = 'auction'; await playOn(s => s.phase === 'play' && s.tricks >= 1);
  step = 'hint play'; if (await click('#hintBtn')) { await sleep(1200); await closeM(); }
  step = 'undo'; await playOn(s => s.phase === 'play' && s.tricks >= 3 && (s.turn === s.me || s.decl === s.me));
  await ev(() => { const ts = turnSeat(T), L = myLegal(T, ts); if (L.length) doAct('card', ts, L[0]); }); await sleep(400);
  await click('#undoBtn'); await sleep(700);
  step = 'last trick'; if (await click('#lastTrickBtn')) { await sleep(400); await closeM(); }
  step = 'resize'; for (const v of [{ width: 390, height: 844 }, { width: 844, height: 390 }, { width: 1280, height: 800 }]) { await page.setViewportSize(v); await sleep(300); }
  step = 'offline'; await ctx.setOffline(true); await sleep(500); await playOn(s => s.phase === 'play' && s.tricks >= 6); await ctx.setOffline(false); await sleep(500);
  step = 'claim'; await playOn(s => s.phase === 'play' && s.tricks >= 9);
  if (!(await click('[data-claimrest]')) && await click('#claimBtn')) { await sleep(600); await pokeModal('claim', 3); await closeM(); }
  step = 'finish'; await playOn(); await sleep(800);
  step = 'hand record'; if (await click('#tableView [data-record]') || await click('[data-record]')) { saw('record'); await sleep(900); if (await click('[data-pic]')) { await sleep(1200); await page.keyboard.press('Escape'); await sleep(300); } }
  step = 'what-if'; { const w = await page.$('#modalRoot [data-playfrom], #modalRoot [data-whatif], #modalRoot [data-pf]'); if (w && await click(w)) { saw('whatif'); await sleep(800); await playOn(s => s.phase === 'play' && s.tricks >= 1, 20000).catch(() => { }); await click('[data-whatifback]') || await click('#whatIfBack'); await sleep(700); } }
  await closeM();
  step = 'review'; if (await click('[data-review]')) { saw('review'); await sleep(800); for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await sleep(120); } await pokeModal('review', 12); await closeM(); }
  step = 'what-if from review'; if (await click('[data-review]')) { await sleep(800); for (let i = 0; i < 6; i++) { await page.keyboard.press('ArrowRight'); await sleep(120); }
    if (await click('#modalRoot [data-playfrom]')) { saw('whatif'); await sleep(800); await playOn(undefined, 30000); await sleep(500); await click('[data-whatifback]') || await click('#whatIfBack'); await sleep(700); }
    await closeM(); }
  step = 'results tab'; await click('#tab-results'); await sleep(400); await click('#tab-chat'); await sleep(200); await click('#tab-auction'); await sleep(200);
  step = 'more menu'; if (await click('#moreBtn')) { await sleep(300); for (const id of ['soundBtn', 'ltMoreBtn']) { if (await click('#' + id)) { await sleep(500); await closeM(); await click('#moreBtn'); await sleep(200); } } }
  step = 'next'; await closeM(); if (await click('#tableView [data-next]')) { await sleep(800); await playOn(); }
  step = 'system card'; await ev(() => typeof showSystemCard === 'function' && showSystemCard()); await sleep(600); await pokeModal('syscard', 10); await closeM();

  step = 'daily'; await home(); if (await click('#dailyBtn')) { saw('daily'); await sleep(1200); await playOn(undefined, 60000); await sleep(800); await closeM(); }
  step = 'options'; await home();
  if (await click('#home [data-options], .mast [data-options]')) { saw('options');
    await sleep(600);
    const n = await ev(() => document.querySelectorAll('#modalRoot input, #modalRoot select').length);
    for (let i = 0; i < n; i++) {
      const el = (await page.$$('#modalRoot input, #modalRoot select'))[i]; if (!el) break;
      const tag = await el.evaluate(e => e.tagName + ':' + e.type + ':' + (e.name || e.id)); step = 'option ' + tag;
      try {
        if (/SELECT/.test(tag)) { const vals = await el.evaluate(e => [...e.options].map(o => o.value)); for (const v of vals) { await el.selectOption(v); await sleep(150); } await el.selectOption(vals[0]); }
        else if (/checkbox|radio/.test(tag)) { await click(el); await sleep(200); if (/checkbox/.test(tag)) { await click(el); await sleep(200); } }
      } catch { }
      if (!(await page.$('#modalRoot .modal'))) { await click('#home [data-options], .mast [data-options]'); await sleep(400); }
    }
    await pokeModal('options', 30); await closeM();
  } else check(false, `${vp}: Options button`);
  // every home button, and one level into the window it opens
  await home(); await sleep(500);
  const ids = await ev(() => [...document.querySelectorAll('#home button[id]')].map(b => b.id)).catch(() => []);
  for (const id of ids) {
    if (SKIP_HOME.has(id)) continue;
    await home(); step = 'home ' + id;
    if (!(await click('#' + id))) continue;
    saw('home:' + id);
    await sleep(900); await pokeModal(id); await sleep(300); await closeM();
  }
  step = 'challenge'; await home(); if (await click('#chalBtn')) { await sleep(800); await pokeModal('challenge', 6); await closeM(); }
  step = 'history'; await home(); await ev(() => history.back()); await sleep(500); await ev(() => history.forward()); await sleep(500);
  step = 'offline home'; await home(); await ctx.setOffline(true); await click('#practiceBtn'); await sleep(800); await ev(() => window.dispatchEvent(new Event('offline'))); await ctx.setOffline(false); await ev(() => window.dispatchEvent(new Event('online'))); await sleep(800);
  console.log(`  ${vp} reached: ${[...seen].join(' ')}`);
  check(['record', 'review', 'whatif', 'options', 'daily', 'poke'].every(k => seen.has(k)) && [...seen].filter(k => k.startsWith('home:')).length >= 10, `${vp}: the walk reached the screens`);
  check(!errs.length, `${vp}: no page or console errors (${errs.length})${errs.length ? '\n  ' + errs.slice(0, 12).join('\n  ') : ''}`);
  await ctx.close();
}
await browser.close(); server.close(); done();
