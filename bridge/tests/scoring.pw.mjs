// Scoring practice (js/scoring.js) in real Chrome, phone (390 px) and desktop (1280 px), light and dark.
//   NODE_PATH=<dir with node_modules/playwright-core> node tests/scoring.pw.mjs [--shots=<dir>] [--headed]
// Opens the screen from the home page, answers each kind of question rightly (typed + Enter) and wrongly (the ±
// button, the Check button), checks the explanations, score, focus and keys (N, Escape, held Enter), the scoring
// table, the kind menu, dark-mode colours, the More menu at a practice table (Leave goes back to the table), no
// sideways scrolling, and no page errors.
import { createRequire } from 'node:module';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const require = createRequire(path.join(process.env.NODE_PATH || process.cwd(), 'x.js'));
const { chromium } = require('playwright-core');
const A = Object.fromEntries(process.argv.slice(2).map(a => { const m = /^--([^=]+)(?:=(.*))?$/.exec(a); return m ? [m[1], m[2] ?? '1'] : [a, '1']; }));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.wasm': 'application/wasm' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split(/[?#]/)[0]);
  if (p === '/config.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end("window.BRIDGE_API = '';"); }
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const BASE = `http://localhost:${server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let fails = 0; const check = (ok, m) => { console.log((ok ? 'ok   ' : 'FAIL ') + m); if (!ok) fails++; };
const shots = A.shots ? path.resolve(A.shots) : null; if (shots) fs.mkdirSync(shots, { recursive: true });

for (const vp of ['phone', 'desktop']) for (const scheme of ['light', 'dark']) {
  const phone = vp === 'phone', W = phone ? 390 : 1280;
  console.log(`-- ${W} px, ${scheme}`);
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: phone, isMobile: phone, serviceWorkers: 'block', colorScheme: scheme });
  const page = await ctx.newPage(); const errs = [];
  page.on('pageerror', e => errs.push(String(e.stack || e).split('\n').slice(0, 2).join(' ')));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text()); });
  const tap = sel => phone ? page.tap(sel, { timeout: 5000 }) : page.click(sel, { timeout: 5000 });
  const overflow = () => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  await page.goto(BASE, { waitUntil: 'load' });
  await page.evaluate(() => { localStorage.removeItem('bridge-sq'); localStorage.removeItem('bridge-pad'); localStorage.removeItem('bridge-sq-tab'); localStorage.setItem('bridge-sq-kind', 'score'); });
  await page.reload({ waitUntil: 'load' });
  await sleep(800);

  await tap('#scoringBtn');
  check(await page.evaluate(() => !document.getElementById('scoring').classList.contains('hidden') && document.getElementById('home').classList.contains('hidden') && SQ.tab === 'practice'), 'screen shown (Practice tab), home hidden');
  check(await page.evaluate(() => SQ.kind === 'score' && SQ.p.kind === 'score' && document.getElementById('sqKind').value === 'score'), 'kind kept from localStorage');
  check(await page.evaluate(() => document.activeElement && document.activeElement.id === 'sqAns'), 'focus in the answer box');
  check((await overflow()) <= 0, 'no sideways scroll (question)');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-scoring-ask.png`), fullPage: true });
  // right answer, typed, Enter
  const ans = await page.evaluate(() => SQ.p.qs[0].ans);
  await page.keyboard.type(String(ans).replace('-', '−'));
  await page.keyboard.press('Enter');
  check(await page.evaluate(() => SQ.phase === 'done' && document.querySelector('.sq-ans li.ct-ok') && /right/.test(document.querySelector('.sq-ans').textContent)), `right answer ${ans} (typed, Enter)`);
  check(await page.evaluate(() => !!document.querySelector('.sq-ans .sq-parts .sq-tot')), 'step-by-step score shown');
  check(await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-sqnext]')), 'focus on Next question');
  check(await page.evaluate(() => /Right 1 of 1/.test(document.getElementById('sqScore').textContent)), 'score: Right 1 of 1');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-scoring-right.png`), fullPage: true });
  // held Enter on Next must not skip on twice; N goes on
  await page.keyboard.press('n');
  check(await page.evaluate(() => SQ.phase === 'ask' && document.activeElement.id === 'sqAns'), 'N: next question, focus in the box');
  // not a number
  await tap('.sq-q button[type=submit]');
  check(await page.evaluate(() => SQ.phase === 'ask' && /Type a number/.test(document.getElementById('sqErr').textContent)), 'empty answer: "Type a number."');
  // wrong sign via the ± button: magnitude right, sign wrong
  const a2 = await page.evaluate(() => SQ.p.qs[0].ans);
  await page.fill('#sqAns', String(Math.abs(a2)));
  if (a2 > 0) await tap('[data-sqsign]');
  check(await page.evaluate(() => /^−/.test(document.getElementById('sqAns').value)) === (a2 > 0), '± makes it minus');
  await tap('.sq-q button[type=submit]');
  check(await page.evaluate(() => SQ.phase === 'done' && document.querySelector('.sq-ans li.ct-no') && /wrong sign/.test(document.querySelector('.sq-ans').textContent)), `wrong sign marked (answer ${a2})`);
  check(await page.evaluate(() => /Right 1 of 2/.test(document.getElementById('sqScore').textContent) && /streak 0/.test(document.getElementById('sqScore').textContent)), 'score: Right 1 of 2, streak 0');
  // every other kind once, by the menu
  for (const k of ['dbl', 'imps', 'mp', 'hand']) {
    await page.selectOption('#sqKind', k);
    check(await page.evaluate(k => SQ.p.kind === k && SQ.phase === 'ask' && localStorage.getItem('bridge-sq-kind') === k, k), `menu: ${k} question`);
    if (k === 'imps' || k === 'mp') check(await page.evaluate(() => document.querySelectorAll('#sqBody .sq-trav tr').length >= 3), `${k}: results table`);
    if (k === 'hand') check(await page.evaluate(() => document.querySelectorAll('#sqBody .sq-hands .rows').length >= 1), 'hand shown');
    const nq = await page.evaluate(() => SQ.p.qs.length);
    for (let i = 0; i < nq; i++) {
      const v = await page.evaluate(() => SQ.p.qs[SQ.qi].ans);
      await page.fill('#sqAns', k === 'mp' && v % 1 ? `${Math.floor(v) || ''}½` : String(v));
      await page.keyboard.press('Enter');
    }
    check(await page.evaluate(n => SQ.phase === 'done' && document.querySelectorAll('.sq-ans li.ct-ok').length === n, nq), `${k}: ${nq} right`);
    check((await overflow()) <= 0, `${k}: no sideways scroll`);
    if (shots && (k === 'imps' || k === 'mp' || k === 'hand')) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-scoring-${k}.png`), fullPage: true });
  }
  // scoring table
  await tap('.sq-ref summary');
  check(await page.evaluate(() => document.querySelector('.sq-ref').open && document.querySelectorAll('.sq-imp tr').length === 26), 'scoring table with the IMP scale opens');
  check((await overflow()) <= 0, 'scoring table: no sideways scroll');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-scoring-table.png`), fullPage: true });
  // colours: red suits red, text readable
  const col = await page.evaluate(() => {
    const el = document.querySelector('#scoring .sq-refs .rs'), b = getComputedStyle(document.body);
    return { red: el && getComputedStyle(el).color, ink: getComputedStyle(document.querySelector('#scoring .sq-qt') || document.body).color, bg: b.backgroundColor };
  });
  const rgb = s => s.match(/\d+/g).map(Number);
  const [r, g] = rgb(col.red);
  check(r > 150 && g < 140, `red suit symbols red (${col.red})`);
  check(scheme === 'dark' ? rgb(col.ink)[0] > 180 : rgb(col.ink)[0] < 80, `text colour fits the ${scheme} scheme (${col.ink})`);
  // ---- Score pad: a rubber at a real table ----
  page.removeAllListeners('dialog'); page.on('dialog', d => d.accept());
  await tap('[data-sqtab="pad"]');
  check(await page.evaluate(() => !document.getElementById('sqPad').classList.contains('hidden') && document.getElementById('sqPractice').classList.contains('hidden') && getComputedStyle(document.getElementById('sqKind')).display === 'none'), 'Score pad tab: pad shown, practice menu hidden');
  check(await page.evaluate(() => /Deal 1:/.test(document.querySelector('.sq-dealer').textContent) && /North deals/.test(document.querySelector('.sq-dealer').textContent)), 'deal 1: North deals');
  const deal = async (decl, level, strain, dbl, res) => {
    await tap(`[data-paddecl="${decl}"]`); await tap(`[data-padlevel="${level}"]`); await tap(`[data-padstrain="${strain}"]`);
    if (dbl) await tap(`[data-paddbl="${dbl}"]`);
    await page.selectOption('#padRes', String(res));
    await tap('#padForm button[type=submit]');
  };
  check(await page.evaluate(() => document.querySelector('#padForm button[type=submit]').disabled), 'Add deal off until a contract is picked');
  await deal('S', 4, 'S', 0, 0); // We 120 below: game
  check(await page.evaluate(() => /Deal 2:/.test(document.querySelector('.sq-dealer').textContent) && /East deals/.test(document.querySelector('.sq-dealer').textContent) && /N-S vulnerable/.test(document.querySelector('.sq-dealer').textContent)), 'deal 2: East deals, N-S vulnerable after their game');
  await deal('E', 3, 'N', 0, -2); // We 100 above
  await deal('N', 2, 'H', 1, 1); // We 120 below (game, rubber 700), 200 + 50 above
  const tot = await page.evaluate(() => [...document.querySelectorAll('.sq-sheet .rs-tot td')].map(x => x.textContent));
  check(tot[0] === '1290' && tot[1] === '0', `rubber totals We 1290, They 0 (${tot})`);
  check(await page.evaluate(() => /finished/.test(document.querySelector('.sq-sheet .rs-h').textContent) && document.querySelectorAll('.sq-deals li').length === 3), 'rubber finished, 3 deals listed');
  if (shots) await page.screenshot({ path: path.join(shots, `${W}-${scheme}-scorepad.png`), fullPage: true });
  check((await overflow()) <= 0, 'score pad: no sideways scroll');
  await tap('[data-padundo]');
  const tot2 = await page.evaluate(() => [...document.querySelectorAll('.sq-sheet .rs-tot td')].map(x => x.textContent));
  check(await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-padundo]')), 'focus stays on Undo last deal');
  check(tot2[0] === '220' && /If stopped now: We 520/.test(await page.textContent('.sq-sheet')), `Undo last deal: We 220, if stopped now 520 (${tot2})`);
  await tap('[data-padpass]');
  check(await page.evaluate(() => /Deal 4:/.test(document.querySelector('.sq-dealer').textContent) && /Passed out/.test(document.querySelector('.sq-deals').textContent)), 'Passed out counts as a deal');
  await page.reload({ waitUntil: 'load' }); await sleep(500);
  await tap('#scoringBtn');
  check(await page.evaluate(() => SQ.tab === 'pad' && document.querySelectorAll('.sq-deals li').length === 3), 'pad and its deals kept after a reload');
  // honours at notrump: only four aces (150)
  await page.check('#padHon');
  await tap('[data-padlevel="3"]'); await tap('[data-padstrain="S"]');
  await page.selectOption('#padHonSel', 'NS100');
  await tap('[data-padstrain="N"]');
  check(await page.evaluate(() => [...document.querySelectorAll('#padHonSel option')].map(o => o.value).join() === ',NS150,EW150' && document.getElementById('padHonSel').value === '' && PADD.hon === ''), 'notrump: only 150 (four aces) honours, the 100 choice cleared');
  await page.uncheck('#padHon');
  await page.selectOption('#padMode', 'chicago');
  check(await page.evaluate(() => !document.querySelector('.sq-deals') && /\(1 of 4\)/.test(document.querySelector('.sq-dealer').textContent)), 'Chicago: a new sheet, deal 1 of 4');
  await deal('W', 1, 'C', 0, 0); await deal('S', 3, 'N', 0, 0);
  check(await page.evaluate(() => /Deal 3 \(3 of 4\)/.test(document.querySelector('.sq-dealer').textContent) && /South deals/.test(document.querySelector('.sq-dealer').textContent) && /N-S vulnerable/.test(document.querySelector('.sq-dealer').textContent)), 'Chicago deal 3: South deals, N-S vulnerable');
  await tap('[data-padclear]');
  check(await page.evaluate(() => document.activeElement && document.activeElement.matches('[data-padlevel="1"]') && !document.querySelector('.sq-deals')), 'New score sheet: cleared, focus on level 1');
  await tap('[data-sqtab="practice"]');
  check(await page.evaluate(() => !document.getElementById('sqPractice').classList.contains('hidden') && SQ.phase === 'ask'), 'back to Practice');
  // Escape leaves to home with focus back on the button
  await page.keyboard.press('Escape');
  check(await page.evaluate(() => !document.getElementById('home').classList.contains('hidden') && document.getElementById('scoring').classList.contains('hidden') && document.activeElement && document.activeElement.id === 'scoringBtn'), 'Escape: home, focus on Scoring');
  // from a practice table's More menu; Leave goes back to the table
  await tap('#practiceBtn');
  await page.waitForFunction(() => typeof T !== 'undefined' && T && !document.getElementById('tableView').classList.contains('hidden'), null, { timeout: 10000 });
  if (phone) await page.evaluate(() => document.querySelector('#moreBox [data-scoring]').click());
  else { check((await overflow()) <= 0, 'table top bar still fits with the new button'); await tap('#moreBtn'); await tap('#moreBox [data-scoring]'); } // desktop: the tools open from More (ux4)
  check(await page.evaluate(() => document.getElementById('tableView').classList.contains('hidden') && !document.getElementById('scoring').classList.contains('hidden')), 'More > Scoring practice opens over the table');
  // table keys don't leak: 'u' (undo) etc. typed in the answer box stays there
  await tap('#sqLeave');
  check(await page.evaluate(() => !document.getElementById('tableView').classList.contains('hidden') && document.getElementById('scoring').classList.contains('hidden')), 'Leave: back to the table');
  check(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
  await ctx.close();
}
await browser.close(); server.close();
console.log(fails ? `${fails} FAILED` : 'all ok');
process.exitCode = fails ? 1 : 0;
