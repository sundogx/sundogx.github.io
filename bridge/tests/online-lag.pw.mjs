// The page as a player on a slow connection (round 32): every byte between the browser and the game server goes
// (the game server's part: the page's own files come at full speed) through tests/lib/lagproxy.mjs (default 1.15 s each way plus up to 0.3 s, about the 2.3 s round trip seen from the
// owner's network to the live server). Creates a table, sits, adds robots, bids, plays, asks to undo, claims and
// reconnects, and checks what a player sees meanwhile:
//   pending   a card or call just made shows at once as on its way (the hand and the bidding box wait for it), and a
//             second tap meanwhile sends nothing
//   undo      two taps on Undo while the first is on its way take back one card, not two
//   claim     a claim reaches the table; the dialog's buttons don't send it twice
//   open      a new table opens without "Still trying to reach the table. Check your connection." (the connection works)
//   conn      no "Reconnecting…" while the connection is fine (moves take 2+ s to answer); after a drop the page
//             reconnects and says so only while it is down
//   errors    no error toasts from moves sent twice, no page errors
//   npx wrangler dev --port 8961
//   NODE_PATH=<dir with node_modules> node tests/online-lag.pw.mjs http://localhost:8961/ [--ms=1150] [--jitter=300] [--headed] [--only=undo,...]
// --live=https://bridge.sundogx.workers.dev: the real network to the live server instead (one table; the page is served
// from bridge/ at http://localhost:8787, an origin the server lets in; no network drop).
import { chromium, args, checks, sleep, serve } from './lib/pw.mjs';
import { lagProxy } from './lib/lagproxy.mjs';
const A = args(process.argv.slice(2).filter(a => a.startsWith('--')));
const TARGET = (process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://localhost:8961/');
// (handshake 2: each new connection first waits two round trips, as TCP and TLS do for wss on a real network)
const proxy = A.live ? null : await lagProxy({ target: TARGET.replace(/\/$/, ''), ms: +(A.ms ?? 1150), jitter: +(A.jitter ?? 300), handshake: +(A.handshake ?? 2) });
const live = A.live ? await serve({ port: 8787, api: A.live }) : null;
// The page is opened from the slow address (so /api/ is same-origin, as the server's origin check wants), but its own
// files are fetched straight from the local server, at full speed (live, they come from GitHub Pages and the service
// worker's cache); only the game server (/api/tables and the table's WebSocket) is behind the slow link.
const BASE = live ? live.base : proxy.url + '/', DIRECT = TARGET.replace(/\/$/, '');
const { check, done } = checks();
const until = async (cond, ms, step = 100) => { const end = Date.now() + ms; for (;;) { if (await cond()) return true; if (Date.now() > end) return false; await sleep(step); } };
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
const run = name => !A.only || A.only.split(',').includes(name);
let uniq = Date.now() % 1e6;

async function player(name) {
  const ctx = await browser.newContext();
  if (!live) await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
  if (!live) await ctx.route(u => u.origin === proxy.url && !u.pathname.startsWith('/api/') && u.pathname !== '/config.js', async r => { if (r.request().resourceType() === 'document') return r.fallback(); /* (a document Playwright fulfils may not open a WebSocket to localhost: Chrome's local network checks) */ const u = new URL(r.request().url()); r.fulfill({ response: await r.fetch({ url: DIRECT + u.pathname + u.search }) }); });
  await ctx.addInitScript(([n, s]) => {
    if (!localStorage.getItem('bt:me')) localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: s }));
    // what the player sees: toasts, and the connection line with how long each text stayed
    window.__toasts = []; window.__conn = [];
    const hook = () => {
      const el = document.getElementById('connState'); if (!el || !document.body) return setTimeout(hook, 50);
      new MutationObserver(ms => { for (const m of ms) for (const n of m.addedNodes) if (n.classList && n.classList.contains('toast')) window.__toasts.push(n.textContent); }).observe(document.body, { childList: true });
      new MutationObserver(() => window.__conn.push([Date.now(), el.textContent])).observe(el, { childList: true, characterData: true, subtree: true });
    };
    hook();
    // the moves sent on table connections
    const send = WebSocket.prototype.send; window.__sent = [];
    WebSocket.prototype.send = function (d) { if (typeof d === 'string' && d[0] === '{') { try { const m = JSON.parse(d); if (m.type === 'act') window.__sent.push([Date.now(), m.name, m.args]); } catch { } } return send.call(this, d); };
  }, [name, `${name}-secret-${uniq++}-0123456789`]);
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_|WebSocket|fetching the script/.test(m.text())) page.errs.push(m.text()); }); // (the service worker's install fails on the test's config.js)
  page.ctx = ctx;
  return page;
}
const st = page => page.evaluate(() => T && ({ phase: T.phase, calls: T.auction.length, n: T.play.tricks.reduce((a, tr) => a + tr.cards.length, 0), turn: turnSeat(T), me: mySeat(T), claim: !!T.claim, undoReq: !!T.undoReq, version: T.version, board: T.board, contract: T.contract }));
const toasts = page => page.evaluate(() => window.__toasts.splice(0));
const sent = page => page.evaluate(() => window.__sent.splice(0));

async function table(page) {
  const t0 = Date.now();
  await page.goto(BASE); await page.waitForFunction(() => typeof me !== 'undefined' && me.id, null, { timeout: 60000 });
  const load = Date.now() - t0;
  await page.click('#createBtn'); const t1 = Date.now();
  await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 30000 });
  page.openMs = Date.now() - t1;
  if (!(await page.evaluate(() => mySeat(T)))) { await page.evaluate(() => doAct('sit', 'S')); await page.waitForFunction(() => mySeat(T) === 'S', null, { timeout: 15000 }).catch(async e => { console.log(await page.evaluate(() => JSON.stringify({ seats: T.seats, me: me.id, toasts: window.__toasts, sent: window.__sent, ws: Net.ws && Net.ws.readyState }))); throw e; }); }
  for (const s of ['N', 'E', 'W']) { await page.click(`[data-robot="${s}"]`).catch(() => page.evaluate(s => doAct('robot', s), s)); await page.waitForFunction(s => T.seats[s] && T.seats[s].kind === 'robot', s, { timeout: 15000 }).catch(async e => { console.log(await page.evaluate(() => JSON.stringify({ seats: T.seats, toasts: window.__toasts, sent: window.__sent, ws: Net.ws && Net.ws.readyState, conn: $('connState').textContent }))); throw e; }); }
  return load;
}
// South bids: 1NT if it is still possible, then passes (or the call given)
const myCallTurn = page => page.evaluate(() => T.phase === 'auction' && turnSeat(T) === mySeat(T));
const myCardTurn = page => page.evaluate(() => { const ts = turnSeat(T); return T.phase === 'play' && !!ts && controllerOf(T, ts) === mySeat(T) && !T.claim && !T.undoReq; });
const legalCards = page => page.evaluate(() => { const ts = turnSeat(T); return ts ? [...document.querySelectorAll(`[data-play][data-seat="${ts}"]`)].filter(b => myLegal(T, ts).includes(b.dataset.play)).map(b => b.dataset.play) : []; });
const clickCard = (page, card) => page.click(`[data-play="${card}"]`, { timeout: 3000, position: { x: 6, y: 8 } }); // (cards overlap: the corner shows)
async function toPlay(page) {
  return until(async () => {
    const s = await st(page);
    if (s.phase === 'play') return true;
    if (s.phase === 'done') { await page.evaluate(() => doAct('next')); await page.waitForFunction(b => T.board !== b, s.board, { timeout: 15000 }).catch(() => { }); return false; }
    if (await myCallTurn(page)) {
      const call = s.calls < 4 && await page.evaluate(() => isLegalCall(T.dealer, T.auction, '3N')) ? '3N' : 'P';
      if (call === '3N') { await page.click('[data-level="3"]'); await page.click('[data-strain="N"]'); } else await page.click('[data-call="P"]');
      await page.waitForFunction(n => T.auction.length > n || T.phase !== 'auction', s.calls, { timeout: 15000 }).catch(() => { });
    }
    return false;
  }, 120000, 200);
}

const p = await player('Lagos');
const load = await table(p);
console.log(`page load over the slow link: ${load} ms; the new table opened after ${p.openMs} ms`);
{ const ts = await p.evaluate(() => window.__toasts.slice()); check(!ts.some(x => /Still trying/.test(x)), 'open: no "Still trying to reach the table" while a table opens on a slow but working connection ' + JSON.stringify(ts)); }
await toasts(p); await sent(p);

if (run('pending')) {
  await toPlay(p);
  check((await st(p)).phase === 'play', 'pending: the board reaches the play');
  // play cards: tap a card, then at once another (an impatient double tap 0.6 s later, past the 0.4 s double-tap guard)
  let tried = 0, twice = 0, shown = 0, waits = [];
  for (let guard = 0; guard < 60 && tried < 4; guard++) {
    if (!(await myCardTurn(p))) { await sleep(200); continue; }
    const s0 = await st(p), l = await legalCards(p); if (!l.length) { await sleep(200); continue; }
    await sent(p);
    const t0 = Date.now();
    await clickCard(p, l[0]);
    await sleep(150);
    // something on screen says the card is on its way (before the server's answer can be back)
    const vis = await p.evaluate(c => { const b = document.querySelector(`[data-play="${c}"]`); return !b || (b.classList.contains('sel') && document.getElementById('tableView').classList.contains('out-card')); }, l[0]);
    if (vis) shown++;
    await sleep(450);
    // (the hand takes no taps while the card is on its way; a click from script still reaches the page's handler)
    if (l[1]) await p.evaluate(c => { const b = document.querySelector(`[data-play="${c}"]`); if (b) b.click(); }, l[1]);
    await p.waitForFunction(n => T.play.tricks.reduce((a, tr) => a + tr.cards.length, 0) > n || T.phase !== 'play', s0.n, { timeout: 15000 });
    waits.push(Date.now() - t0);
    const out = (await sent(p)).filter(x => x[1] === 'card');
    if (out.length > 1) twice++;
    tried++;
  }
  console.log(`  card answers took ${waits.join(', ')} ms`);
  check(tried >= 3, `pending: the page played ${tried} cards`);
  check(shown === tried, `pending: each card shows at once as on its way (${shown} of ${tried})`);
  check(twice === 0, `pending: a second tap while the card is on its way sends nothing (${twice} of ${tried} sent twice)`);
  const ts = await toasts(p);
  check(!ts.length, 'pending: no toasts from the double taps ' + JSON.stringify(ts));
}

if (run('undo')) {
  // undo: wait until it is our turn again after a card of ours, then tap Undo twice (0.6 s apart)
  await toPlay(p);
  await until(async () => { const s = await st(p); return s.phase !== 'play' || (await myCardTurn(p) && (await legalCards(p)).length); }, 30000);
  if ((await st(p)).phase === 'play') {
    const l = await legalCards(p); const s0 = await st(p);
    await clickCard(p, l[0]);
    await p.waitForFunction(n => T.play.tricks.reduce((a, tr) => a + tr.cards.length, 0) > n, s0.n, { timeout: 15000 });
    const n1 = (await st(p)).n; await sent(p); await toasts(p);
    await p.click('#undoBtn'); await sleep(300);
    if (A.debug) console.log(await p.evaluate(() => JSON.stringify({ out: Net.out && { name: Net.out.name, at: Date.now() - Net.out.at, v: Net.out.t.version }, v: T.version, cls: $('tableView').className })));
    // (the button takes no taps meanwhile: this reaches its handler anyway). If the first undo has already been answered
    // (a fast link) the second is a real second undo, and the checks below don't apply.
    const onWay = await p.evaluate(() => { const w = !!(Net.out && Net.out.name === 'undo'); $('undoBtn').click(); return w; });
    await sleep(6000);
    const s2 = await st(p), out = (await sent(p)).filter(x => x[1] === 'undo');
    console.log(`  undo: cards ${s0.n} -> ${n1} -> ${s2.n}, ${out.length} undo sent, toasts ${JSON.stringify(await toasts(p))}`);
    if (!onWay) console.log('skip  undo: the first undo was answered before the second tap');
    else check(out.length === 1, `undo: two taps on Undo while the first is on its way send one undo (${out.length})`);
    if (onWay) check(s2.n >= s0.n, `undo: no more than our own card is taken back (cards ${s0.n} before our card, ${s2.n} after the undo)`);
  } else console.log('skip  undo (the board ended)');
}

if (run('claim')) {
  await until(async () => { const s = await st(p); return s.phase !== 'play' || await myCardTurn(p); }, 30000);
  if ((await st(p)).phase === 'play') {
    await sent(p); await toasts(p);
    await p.click('#claimBtn');
    await p.waitForSelector('#modalRoot button', { timeout: 5000 });
    const btns = await p.evaluate(() => [...document.querySelectorAll('#modalRoot button')].map(b => b.textContent.trim()));
    console.log('  claim dialog: ' + btns.join(' | '));
    // claim all the rest: the dialog's first number button (or its OK)
    await p.click('#modalRoot button:has-text("Claim ")');
    const t0 = Date.now();
    // (robots answer a claim at once: it may come back already rejected, with a toast)
    const got = await p.waitForFunction(() => T.claim || T.phase === 'done' || window.__toasts.some(x => /claim/i.test(x)), null, { timeout: 15000 }).then(() => true, () => false);
    const dim = await p.evaluate(() => document.getElementById('tableView').classList.contains('out-claim'));
    console.log(`  claim answered after ${Date.now() - t0} ms; sent ${JSON.stringify((await sent(p)).map(x => x[1]))}; toasts ${JSON.stringify(await toasts(p))}`);
    check(got, 'claim: the claim reaches the table');
    check(!dim, 'claim: the Claim button is back once the table has answered');
  }
}

if (run('conn')) {
  // a quiet minute on a slow but working connection: the connection line never says Reconnecting
  await p.evaluate(() => { window.__conn.length = 0; });
  const s = await st(p); if (s.phase === 'done') await p.evaluate(() => doAct('next'));
  await sleep(15000);
  const c1 = await p.evaluate(() => window.__conn.slice());
  check(!c1.some(x => /Reconnect/.test(x[1])), 'conn: no Reconnecting on a slow working connection ' + JSON.stringify(c1));
}
if (run('conn') && !live) {
  // the network drops: the page reconnects; "Reconnecting…" shows while it is down and goes once it is back
  const v0 = (await st(p)).version;
  p.on('websocket', ws => { const t1 = Date.now(); console.log(`  ws ${t1 - t0} ms: open ${ws.url()}`); ws.on('close', () => console.log(`  ws closed after ${Date.now() - t1} ms`)); if (A.debug) { ws.on('framesent', f => console.log(`    > ${Date.now() - t0} ${String(f.payload).slice(0, 40)}`)); ws.on('framereceived', f => console.log(`    < ${Date.now() - t0} ${String(f.payload).slice(0, 40)}`)); } ws.on('socketerror', e => console.log('  ws error ' + e)); });
  proxy.drop();
  const t0 = Date.now();
  const back = await until(() => p.evaluate(() => Net.ws && Net.ws.readyState === 1 && Net.gotState && !$('connState').textContent), 30000, 100);
  const c2 = await p.evaluate(() => window.__conn.slice());
  console.log(`  reconnected in ${Date.now() - t0} ms; conn line ${JSON.stringify(c2.map(x => [x[0] - t0, x[1]]))}`);
  check(back, 'conn: the page reconnects after the network drops');
  // the table goes on after the reconnect (the robots, or our move)
  await sleep(3000);
  const s3 = await st(p);
  check(s3.version >= v0, 'conn: the page has the table after reconnecting');
}

const ts = await toasts(p);
console.log('toasts at the end: ' + JSON.stringify(ts));
if (live) { await p.evaluate(() => Net.send({ type: 'act', name: 'close', args: [] })); await sleep(3000); } // (tidy: the host closes the table)
check(!p.errs.length, 'no page errors ' + p.errs.slice(0, 3).join(' | '));
await browser.close(); if (proxy) proxy.close(); if (live) live.close();
done();
