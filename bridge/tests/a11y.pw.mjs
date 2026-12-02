// Accessibility (round 25): axe-core on the main screens, and one practice board played with the keyboard only.
//   NODE_PATH=<dir with node_modules/playwright-core and node_modules/axe-core> node tests/a11y.pw.mjs [--vp=390|1280|both] [--themes=light,dark,hc] [--only=axe|kbd] [--headed]
//   (npm i playwright-core axe-core in a scratch folder)
// axe: WCAG 2.0/2.1 A and AA rules plus axe's best practices; a serious or critical finding fails, a moderate or minor one
// is printed. Screens: home, each practice screen on the home page, the practice table in the auction, the play and at
// the end, the hand record, Options and the system card.
// Keyboard: Tab to "Practice with robots" and Enter; the focus is in the bidding box on your turn (P passes); in the play
// ArrowRight picks a card (the focus follows it) and Enter plays it; a robot's claim is accepted from the focused Accept;
// at the end the focus is on Next board, and Enter deals the next board. The live region (#srLive) said a call, a card,
// who won a trick and the result. The last trick's window keeps Tab inside and Escape gives the focus back to its button;
// ? opens Options and Escape closes it.
import { chromium, serve, args, checks, sleep } from './lib/pw.mjs';
import { createRequire } from 'node:module'; import fs from 'node:fs'; import path from 'node:path';
const A = args();
function axeSource() {
  for (const d of [...(process.env.NODE_PATH || '').split(path.delimiter).filter(Boolean), process.cwd()]) {
    try { return fs.readFileSync(createRequire(path.join(d, 'x.js')).resolve('axe-core/axe.min.js'), 'utf8'); } catch { }
  }
  throw new Error('axe-core not found: npm i axe-core next to playwright-core and set NODE_PATH');
}
const AXE = axeSource();
const VPS = A.vp === '390' ? [390] : A.vp === '1280' ? [1280] : [390, 1280];
const THEMES = (A.themes || 'light,dark,hc').split(',');
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const C = checks(), { check } = C;
const want = k => !A.only || A.only.split(',').includes(k);

async function newPage(vp, theme) {
  const phone = vp === 390;
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, colorScheme: /dark/.test(theme) ? 'dark' : 'light', serviceWorkers: 'block' });
  await ctx.addInitScript(th => { try { localStorage.setItem('bridge-prefs', JSON.stringify({ contrast: /hc/.test(th), deck4: /deck4/.test(th), speed: 'fast', autoPlayOff: 1 })); } catch (e) { } }, theme);
  const page = await ctx.newPage(); page.errs = [];
  page.on('pageerror', e => page.errs.push(String(e.message || e)));
  return page;
}
const state = page => page.evaluate(() => T && { ph: T.phase, my: turnSeat(T) === 'S', claim: !!T.claim, modal: !!document.querySelector('#modalRoot .modal'), legal: (() => { const ts = turnSeat(T); return ts && T.phase === 'play' ? myLegal(T, ts).length : 0; })() });
async function axe(page, label) {
  if (!(await page.evaluate(() => !!window.axe))) await page.evaluate(AXE);
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] }, rules: { region: { enabled: false } } }))
    .violations.map(x => ({ id: x.id, impact: x.impact, n: x.nodes.length, at: x.nodes.slice(0, 3).map(n => n.target.join(' ')).join(', ') })));
  const bad = v.filter(x => x.impact === 'serious' || x.impact === 'critical');
  for (const x of v.filter(x => !bad.includes(x))) console.log(`     (${x.impact}) ${label}: ${x.id} x${x.n} ${x.at}`);
  check(!bad.length, `axe ${label}: no serious or critical findings ${bad.map(x => `${x.id} x${x.n} [${x.at}]`).join('; ')}`);
}
// pass (robots bid) until the play starts, then play the first legal card until the board ends
async function toPlay(page) {
  for (let i = 0; i < 300; i++) {
    const s = await state(page); if (!s) return false;
    if (s.ph === 'play') return true;
    if (s.ph === 'done') await page.evaluate(() => doAct('next'));
    else if (s.ph === 'auction' && s.my) await page.evaluate(() => doAct('call', 'P'));
    await sleep(200);
  }
  return false;
}
async function toEnd(page) {
  for (let i = 0; i < 600; i++) {
    const s = await state(page); if (!s || s.ph === 'done') return true;
    if (s.claim) await page.evaluate(() => { const b = document.querySelector('[data-claim="yes"]'); if (b) b.click(); });
    else if (s.legal && !s.modal) await page.evaluate(() => { const b = document.querySelector('#tableView [data-play]'); if (b) b.click(); });
    await sleep(150);
  }
  return false;
}

if (want('axe')) for (const vp of VPS) for (const theme of THEMES) {
  const L = `${vp} ${theme}`;
  const page = await newPage(vp, theme);
  await page.goto(srv.base); await sleep(800);
  await axe(page, `${L} home`);
  const btns = await page.$$eval('#home .mbtns button, #home #dailyBtn', bs => bs.filter(b => b.offsetParent).map(b => b.id).filter(Boolean));
  for (const id of btns) {
    await page.goto(srv.base); await sleep(600);
    await page.click('#' + id); await sleep(2200);
    await axe(page, `${L} ${id}`);
  }
  await page.goto(srv.base); await sleep(600);
  await page.click('#practiceBtn'); await sleep(1200);
  await axe(page, `${L} practice table, auction`);
  check(await toPlay(page), `${L}: practice reached the play`); await sleep(1200);
  await axe(page, `${L} practice table, play`);
  check(await toEnd(page), `${L}: practice board finished`); await sleep(1200);
  await axe(page, `${L} practice table, end of the board`);
  await page.evaluate(() => showRecord(T.history.length - 1)); await sleep(800);
  await axe(page, `${L} hand record`);
  await page.keyboard.press('Escape'); await sleep(200);
  await page.evaluate(() => showOptions()); await sleep(400);
  await axe(page, `${L} options`);
  await page.keyboard.press('Escape'); await sleep(200);
  if (await page.evaluate(() => typeof showSystemCard === 'function')) { await page.evaluate(() => showSystemCard()); await sleep(400); await axe(page, `${L} system card`); }
  check(!page.errs.length, `${L}: no page errors ${page.errs.join(' / ')}`);
  await page.context().close();
}

if (want('kbd')) for (const vp of VPS) {
  const L = `keyboard ${vp}`;
  const page = await newPage(vp, 'light');
  const key = async k => { await page.keyboard.press(k); await sleep(60); };
  const focus = () => page.evaluate(() => { const a = document.activeElement; return !a || a === document.body ? { body: true } : { play: a.dataset.play || null, level: a.dataset.level || null, call: a.dataset.call || null, next: a.dataset.next !== undefined, claim: a.dataset.claim || null, id: a.id, inModal: !!a.closest('#modalRoot'), ring: (() => { const cs = getComputedStyle(a); return (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || cs.boxShadow !== 'none'; })() }; });
  const live = new Set();
  await page.exposeFunction('__live', t => live.add(t));
  await page.goto(srv.base); await sleep(800);
  await page.evaluate(() => { const el = document.getElementById('srLive'); if (el) new MutationObserver(() => { if (el.textContent) window.__live(el.textContent); }).observe(el, { childList: true, characterData: true, subtree: true }); });
  let f;
  for (let i = 0; i < 40; i++) { await key('Tab'); if ((await page.evaluate(() => document.activeElement.id)) === 'practiceBtn') break; }
  f = await focus(); check(f.id === 'practiceBtn' && f.ring, `${L}: Tab reaches Practice with robots, with a focus ring`);
  await key('Enter'); await sleep(800);
  // auction: on each of your turns the focus is in the bidding box; P passes
  let turns = 0, inBox = 0;
  for (let i = 0; i < 400; i++) {
    const s = await state(page);
    if (s.ph === 'play') break;
    if (s.ph === 'done') { f = await focus(); if (f.next) await key('Enter'); else await page.evaluate(() => doAct('next')); await sleep(500); continue; }
    if (s.ph === 'auction' && s.my && !s.modal) { await sleep(150); f = await focus(); turns++; if ((f.level || f.call) && f.ring) inBox++; await key('p'); await sleep(250); continue; }
    await sleep(120);
  }
  check(turns > 0 && inBox === turns, `${L}: the focus was in the bidding box (with a ring) on ${inBox} of ${turns} turns`);
  // play with ArrowRight + Enter only
  // (a board where you are dummy or a robot claims at once gives you no card: then the next board, up to 6)
  let plays = 0, followed = 0, accepted = 0, boards = 0;
  for (let i = 0; i < 3000; i++) {
    const s = await state(page);
    if (s && s.ph === 'done' && !plays && ++boards < 6) { await sleep(600); f = await focus(); if (f.next) await key('Enter'); else await page.evaluate(() => doAct('next')); await sleep(500); continue; }
    if (s && s.ph === 'auction') { if (s.my && !s.modal) await key('p'); await sleep(200); continue; }
    if (!s || s.ph === 'done') break;
    if (s.modal) { await key('Escape'); continue; }
    if (s.claim) { f = await focus(); if (f.claim === 'yes') { await key('Enter'); accepted++; } else if (await page.evaluate(() => !document.querySelector('[data-claim="yes"]'))) await sleep(200); else { await page.evaluate(() => document.querySelector('[data-claim="yes"]').click()); } await sleep(300); continue; }
    if (s.legal) {
      await key('ArrowRight'); f = await focus();
      const sel = await page.evaluate(() => selCard);
      if (f.play && f.play === sel) followed++;
      await key('Enter'); plays++; await sleep(150); continue;
    }
    await sleep(120);
  }
  check(plays > 0 && followed === plays, `${L}: ArrowRight moved the focus to the picked card on ${followed} of ${plays} cards, Enter played it`);
  await sleep(1000);
  const s = await state(page);
  check(s.ph === 'done', `${L}: the board ended (${s.ph}; robot claims accepted from the focused Accept: ${accepted})`);
  f = await focus();
  check(f.next && f.ring, `${L}: at the end the focus is on Next board ${JSON.stringify(f)}`);
  const all = [...live].join(' | ');
  check(/: (Pass|Double|\d (club|diamond|heart|spade|notrump))/.test(all) && /: (ace|king|queen|jack|\d+) of (spades|hearts|diamonds|clubs)/.test(all) && /won the trick/.test(all) && /(tricks for declarer|Passed out)/.test(all),
    `${L}: the live region said calls, cards, trick winners and the result (${live.size} messages, e.g. "${[...live][1] || ''}")`);
  check(![...live].some(t => /[♠♥♦♣]/.test(t)), `${L}: no suit symbols in the live region`);
  // the last trick's window: Tab stays inside, Escape gives the focus back
  await key('Enter'); await sleep(800);
  check(await toPlay(page), `${L}: next board dealt with Enter and reached the play`);
  for (let i = 0; i < 200 && !(await page.evaluate(() => completedTricks(T.play).length > 0 && !T.claim && T.phase === 'play')); i++) { await page.evaluate(() => { const b = document.querySelector('#tableView [data-play]'); if (b && !document.querySelector('#modalRoot .modal')) b.click(); }); await sleep(200); }
  if (await page.evaluate(() => T.phase === 'play' && completedTricks(T.play).length > 0)) {
    await page.focus('#lastTrickBtn'); await key('Enter'); await sleep(400);
    let out = 0; for (let i = 0; i < 12; i++) { await key('Tab'); if (!(await focus()).inModal) out++; }
    await key('Escape'); await sleep(200); f = await focus();
    check(out === 0 && f.id === 'lastTrickBtn', `${L}: last trick window: Tab stayed inside (${out} out of 12 left), Escape gave the focus back to Last trick (${f.id || 'body'})`);
  }
  await page.evaluate(() => document.activeElement.blur()); await key('?'); await sleep(400);
  const opened = await page.evaluate(() => !!document.querySelector('#modalRoot .modal'));
  f = await focus(); await key('Escape'); await sleep(200);
  check(opened && f.inModal && !(await page.evaluate(() => !!document.querySelector('#modalRoot .modal'))), `${L}: ? opens Options with the focus inside, Escape closes it`);
  check(!page.errs.length, `${L}: no page errors ${page.errs.join(' / ')}`);
  await page.context().close();
}

await browser.close(); srv.close();
C.done();
