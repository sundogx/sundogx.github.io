// Share link opens the share sheet on a phone (feature: sharesheet): the hand record's Share link and a shared deal's
// Copy link call navigator.share with the board's link and a line about it where the pointer is coarse; closing the
// sheet copies nothing; a refused sheet, or a desktop, copies the link as before.
//   NODE_PATH=<dir with playwright-core> node tests/sharesheet.pw.mjs
import { chromium, serve, checks, sleep } from './lib/pw.mjs';
const srv = await serve();
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
// navigator.share stand-in: records each call; window.shareMode = 'ok' | 'abort' | 'deny'
const stub = () => {
  window.shared = []; window.shareMode = 'ok';
  navigator.share = async d => { window.shared.push(d); if (window.shareMode === 'abort') throw new DOMException('closed', 'AbortError'); if (window.shareMode === 'deny') throw new DOMException('no', 'NotAllowedError'); };
  window.copied = [];
  try { navigator.clipboard.writeText = async t => { window.copied.push(t); }; } catch (e) { }
};
async function board(page) { // a finished practice board's hand record, with share.js loaded
  await page.evaluate(async () => {
    startPractice(true); await new Promise(r => setTimeout(r, 200));
    await act(s => { s.contract = { level: 4, strain: 'S', declarer: 'N', doubled: 0 }; s.phase = 'play'; finishBoard(s, 11); });
    for (let i = 0; i < 50 && typeof shareLink !== 'function'; i++) await new Promise(r => setTimeout(r, 100));
    showRecord(T.history.length - 1);
  });
}
for (const phone of [true, false]) {
  const tag = phone ? 'phone' : 'desktop';
  const ctx = await browser.newContext(phone ? { viewport: { width: 375, height: 812 }, isMobile: true, hasTouch: true, serviceWorkers: 'block' } : { viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(stub);
  const page = await ctx.newPage();
  const errs = []; page.on('pageerror', e => errs.push(String(e)));
  await page.goto(srv.base); await sleep(800);
  await board(page);
  await page.click('#shareOne'); await sleep(200);
  const r = await page.evaluate(() => ({ shared: window.shared.slice(), copied: window.copied.slice(), board: T.history[T.history.length - 1].board }));
  if (phone) {
    const d = r.shared[0] || {};
    const back = await page.evaluate(u => { try { const h = shareDecode(u.split('#deal=')[1]); return h.board; } catch (e) { return String(e); } }, d.url || '');
    check(r.shared.length === 1 && !r.copied.length, `${tag}: Share link opens the share sheet (${r.shared.length} share, ${r.copied.length} copies)`);
    check(/#deal=/.test(d.url) && back === r.board, `${tag}: with the board's link (decodes to board ${back})`);
    check(d.title === `Bridge, board ${r.board}: 4♠ by North +1` && d.text === d.title, `${tag}: and a line about the board ("${d.title}")`);
    // closing the sheet: nothing copied; a refusal: copied instead
    const ab = await page.evaluate(async () => { window.shareMode = 'abort'; document.getElementById('shareOne').click(); await new Promise(r => setTimeout(r, 150)); const a = window.copied.length; window.shareMode = 'deny'; document.getElementById('shareOne').click(); await new Promise(r => setTimeout(r, 150)); return { afterAbort: a, afterDeny: window.copied.length, last: window.copied[window.copied.length - 1] || '' }; });
    check(ab.afterAbort === 0 && ab.afterDeny === 1 && /#deal=/.test(ab.last), `${tag}: closing the sheet copies nothing; a refused sheet copies the link (${JSON.stringify(ab)})`);
    // a shared deal's window: Copy link shares too
    const url = d.url.replace(/^https?:\/\/[^/]+\//, srv.base);
    await page.evaluate(() => { closeModal(); window.shareMode = 'ok'; window.shared.length = 0; });
    await page.goto(url); await sleep(1200);
    await page.click('#shCopy'); await sleep(200);
    const s2 = await page.evaluate(() => window.shared.map(x => x.url));
    check(s2.length === 1 && /#deal=/.test(s2[0]), `${tag}: a shared deal's Copy link opens the sheet too`);
  } else {
    check(!r.shared.length && r.copied.length === 1 && /#deal=/.test(r.copied[0]), `${tag}: Share link copies the link, no share sheet (${JSON.stringify(r)})`);
    check(await page.evaluate(() => /Copied/.test(document.body.innerText)), `${tag}: with the "Copied" toast`);
  }
  check(!errs.length, `${tag}: no page errors ${errs.join(' | ')}`);
  await ctx.close();
}
await browser.close(); srv.close();
done();
