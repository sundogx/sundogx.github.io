// Online play from the page's side (js/net.js, js/daily.js) on flaky networks, with the real page in Chrome against
// a local Worker. Each scenario is a bug found in round 25 (or a path checked to keep working):
//   offline   the browser goes offline (and its connection dies) mid-auction and the player calls: the call reaches the table once, when back online
//             (before: the connection still looked open, the call went into it and was lost without a word)
//   dead      the connection dies silently mid-play (no close, no offline event: a network change) and the player
//             plays a card: within ~10 s the page reconnects and the card reaches the table once
//             (before: lost; nothing showed for up to a minute until the 60 s check, then the card was gone)
//   pending   drops while an undo request and then a claim wait for the opponent, and at the board's end: banners
//             come back, the answers land, the result arrives once
//   tabs      two tabs of the same player: moves from both never double up; leaving in one empties the seat for both
//   chat      a chat line sent on a silently dead connection was lost; now it arrives once after reconnecting; a flood
//             never doubles a line
//   wake      a page shown again (phone back from sleep) whose connection died less than 30 s before waited for the
//             60 s check (or a ping) to notice; now it pings on wake and reconnects within ~5 s
//   slow      3 s each way on the connection: no spurious reconnects from the 8 s check after a move, no move twice
//   hidden    (not in the default run: 2+ min, --only=hidden) a hidden tab's ping timer runs about once a minute, so on
//             a quiet table the last pong was just over 60 s old at each check and a good connection was dropped and
//             made again; now check() pings and reconnects only if that goes unanswered for 10 s
//   lobby     a table closed by its host stayed in the lobby list after everyone was sent home (the server's list lags
//             up to 3 s; the page asked at once and then not for 30 s): closed tables are left out for a minute
//   room      team match: "Go to the other room" mid-board emptied your seat (stopping that room's game) without asking
//   daily     daily deals finished offline are posted when the browser is back online, from the table and from
//             the home screen (before: only when the daily table was drawn again at a finished board)
// The page's 25 s ping runs every 1 s here (harmless with TEST_STALE_MS 30 s).
//   npx wrangler dev --port 8927 --var TEST_TIME_SCALE:0.0167 --var TEST_STALE_MS:30000   (--only=hidden: without TEST_STALE_MS)
//   NODE_PATH=<dir with node_modules> node tests/online-client.pw.mjs http://localhost:8927/ [--only=offline,dead] [--headed]
import { chromium, args, checks, sleep } from './lib/pw.mjs';
import { game } from './lib/worker.mjs';
const A = args(process.argv.slice(3));
const BASE = (process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : 'http://localhost:8927/').replace(/\/?$/, '/');
const WS = BASE.replace(/^http/, 'ws');
const G = await game();
const { check, done } = checks();
const until = async (cond, ms, step = 150) => { for (let i = 0; i < ms / step; i++) { if (await cond()) return true; await sleep(step); } return !!(await cond()); };
const nCards = t => t.play.tricks.reduce((a, tr) => a + tr.cards.length, 0);
const browser = await chromium.launch({ channel: 'chrome', headless: !A.headed });
let uniq = Date.now() % 1e6;

// A player's page in its own browser context (own localStorage); routeWs: let the test cut its connections silently.
async function player(name, { routeWs = false, pingMs = 1000 } = {}) {
  const ctx = await browser.newContext();
  await ctx.route('**/config.js', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
  await ctx.addInitScript(([n, s, pingMs]) => {
    if (!localStorage.getItem('bt:me')) localStorage.setItem('bt:me', JSON.stringify({ name: n, secret: s }));
    const si = window.setInterval; window.setInterval = (f, ms, ...a) => si(f, ms === 25000 ? pingMs : ms, ...a);
  }, [name, `${name}-secret-${uniq++}-0123456789`, pingMs]);
  const page = await ctx.newPage();
  page.errs = [];
  page.on('pageerror', e => page.errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET_DISCONNECTED|ERR_CONNECTION_REFUSED/.test(m.text())) page.errs.push(m.text()); });
  page.ctx = ctx; page.conns = [];
  if (routeWs) await page.routeWebSocket(/\/api\/table\/[A-Z]+\/ws$/, ws => {
    const c = { dead: false }, server = ws.connectToServer(); page.conns.push(c);
    const later = f => page.lag ? setTimeout(f, page.lag) : f(); // page.lag: ms each way (a slow mobile network)
    ws.onMessage(m => later(() => { if (!c.dead) server.send(m); }));
    server.onMessage(m => later(() => { if (!c.dead) ws.send(m); }));
    ws.onClose(() => server.close()); server.onClose((code, reason) => { if (!c.dead) ws.close({ code, reason }); });
  });
  return page;
}
// someone at the table from Node: keeps pinging, keeps the latest state
function friend(code, name) {
  const f = { st: null, msgs: [], ws: new WebSocket(`${WS}api/table/${code}/ws`) };
  f.ws.onmessage = e => { if (e.data === 'pong') return; const m = JSON.parse(e.data); f.msgs.push(m); if (m.type === 'state') { f.st = m.t; f.chat = (m.chatFull ? [] : f.chat).concat(m.chat || []); } };
  f.chat = [];
  f.ready = new Promise(r => f.ws.onopen = () => { f.ws.send(JSON.stringify({ type: 'hello', secret: `${name}-secret-${uniq++}-0123456789`, name })); r(); });
  f.timer = setInterval(() => f.ws.readyState === 1 && f.ws.send('ping'), 800);
  f.act = (n, ...a) => f.ws.send(JSON.stringify({ type: 'act', name: n, args: a }));
  f.close = () => { clearInterval(f.timer); try { f.ws.close(); } catch { } };
  // its first legal card when it is its turn (once per position)
  f.card = (seat = 'E') => {
    const t = f.st; if (!t || t.phase !== 'play' || t.claim || G.turnSeat(t) !== seat) return;
    const k = t.board + ':' + nCards(t); if (f.lastK === k) return; f.lastK = k; setTimeout(() => { if (f.lastK === k) f.lastK = null; }, 1500);
    const l = G.legalPlays(t.hands, t.play, t.contract, seat); if (l.length) f.act('card', seat, l[0]);
  };
  return f;
}
async function createTable(page) {
  await page.goto(BASE); await page.waitForFunction(() => typeof me !== 'undefined' && me.id, null, { timeout: 15000 });
  await page.click('#createBtn');
  await page.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 15000 });
  if (!(await page.evaluate(() => mySeat(T)))) { await page.evaluate(() => doAct('sit', 'S')); await sleep(500); }
  return page.evaluate(() => T.id);
}
// page South, friend at `fs`, robots elsewhere; returns the friend once the board has started
async function setup(page, fs = 'E') {
  const code = await createTable(page);
  const f = friend(code, 'Friend'); await f.ready; await sleep(400);
  f.act('sit', fs); await sleep(300);
  for (const s of 'NEW'.split('').filter(s => s !== fs)) { await page.evaluate(s => doAct('robot', s), s); await sleep(300); }
  await until(() => f.st && f.st.phase === 'auction', 10000);
  return f;
}
// the friend passes, the page bids 7NT then passes: South declares (round 27: or 7 of a strain North has not named, as
// 7NT after North's 1NT made North declarer)
async function toPlay(page, f) {
  await until(async () => {
    const t = f.st; if (t.phase !== 'auction') return true;
    const ts = G.turnSeat(t);
    if (ts === 'E' && f.lastA !== t.auction.length) { f.lastA = t.auction.length; f.act('call', 'P'); }
    // (only once the page itself shows South to call: a call made on an older view carries an old mark and is ignored)
    if (ts === 'S' && page.lastA !== t.auction.length && await page.evaluate(n => T.phase === 'auction' && turnSeat(T) === 'S' && T.auction.length === n, t.auction.length)) { page.lastA = t.auction.length; await page.evaluate(() => doAct('call', T.auction.some(a => a.by === 'S' && /^7/.test(a.call)) ? 'P' : ['7N', '7S', '7H', '7D', '7C'].find(c => isLegalCall(T.dealer, T.auction, c) && !T.auction.some(a => a.by === 'N' && a.call.slice(1) === c.slice(1))) || 'P')); }
    return false;
  }, 30000, 200);
}
const pageCard = page => page.evaluate(() => { const ts = turnSeat(T); const l = ts ? myLegal(T, ts) : []; if (!l.length) return null; doAct('card', ts, l[0]); return { seat: ts, card: l[0] }; });
const myTurn = page => page.evaluate(() => { const ts = turnSeat(T); return !!ts && controllerOf(T, ts) === mySeat(T) && !T.claim; });
const view = page => page.evaluate(() => ({ phase: T.phase, n: T.play.tricks.reduce((a, tr) => a + tr.cards.length, 0), calls: T.auction.length, open: !!Net.ws && Net.ws.readyState === 1, conn: $('connState').textContent, banners: [...document.querySelectorAll('#felt .banner h2')].map(e => e.textContent).join('|'), hist: T.history.length }));
const run = name => A.only ? A.only.split(',').includes(name) : name !== 'hidden';

if (run('offline')) {
  const p = await player('Olive', { routeWs: true }); const f = await setup(p, 'N');
  const waits = await until(() => { const t = f.st; if (G.turnSeat(t) === 'N' && f.lastA !== t.auction.length) { f.lastA = t.auction.length; f.act('call', 'P'); } return G.turnSeat(t) === 'S'; }, 20000);
  check(waits, 'offline: the table waits for the page (South) in the auction');
  const before = f.st.auction.length;
  // (Chrome's offline mode keeps an open WebSocket open and holds what is sent on it until back online; a real network
  // loses it, so the open connection is also cut silently)
  p.conns.forEach(c => c.dead = true); await p.ctx.setOffline(true); await sleep(300);
  const call = await p.evaluate(() => { const c = ['1C', '1D', '1H', '1S', '1N', '2C', '2D', '2H', '2S', '2N', '3C', '3D', '3H', '3S', '3N'].find(c => isLegalCall(T.dealer, T.auction, c)); doAct('call', c); return c; });
  await sleep(1000);
  check(f.st.auction.length === before, 'offline: nothing reaches the table while offline');
  await p.ctx.setOffline(false);
  const got = await until(() => f.st.auction.length > before, 15000);
  await sleep(1500);
  const calls = f.st.auction.filter(a => a.by === 'S');
  check(got && calls.length === 1 && calls[0].call === call, `offline: the call reaches the table once after reconnecting (${JSON.stringify(calls)})`);
  check(!(f.st.subs && f.st.subs.S), 'offline: no robot stood in meanwhile');
  const v = await view(p);
  check(v.open && !v.conn, 'offline: the page is connected again ' + JSON.stringify(v));
  check(!p.errs.length, 'offline: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('dead')) {
  const p = await player('Dana', { routeWs: true }); const f = await setup(p, 'E');
  await toPlay(p, f);
  check(f.st.phase === 'play' && f.st.contract.declarer === 'S', 'dead: South declares ' + JSON.stringify(f.st.contract));
  await until(async () => { f.card(); return myTurn(p); }, 20000, 300);
  const n0 = nCards(f.st);
  p.conns.forEach(c => c.dead = true); // the network goes away without a word
  const played = await pageCard(p);
  const t0 = Date.now();
  const got = await until(() => nCards(f.st) > n0, 30000, 200);
  const secs = (Date.now() - t0) / 1000;
  await sleep(1500);
  const flat = f.st.play.tricks.flatMap(tr => tr.cards.map(c => c.card));
  check(got && flat[n0] === played.card && flat.filter(c => c === played.card).length === 1, `dead: the card played on the dead connection reaches the table once (${played.card}, ${secs.toFixed(1)} s)`);
  check(got && secs < 15, `dead: within 15 s of playing it (${secs.toFixed(1)} s)`);
  // and play goes on normally on the new connection
  await until(async () => { f.card(); return myTurn(p); }, 20000, 300);
  const n1 = nCards(f.st); await pageCard(p);
  check(await until(() => nCards(f.st) > n1, 5000), 'dead: the next card goes through at once');
  check(!p.errs.length, 'dead: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('pending')) {
  const p = await player('Pia'); const f = await setup(p, 'E');
  await p.evaluate(() => doAct('settings', { undoAsk: true })); await sleep(300);
  await toPlay(p, f);
  const drop = async () => { await p.evaluate(() => Net.ws.close()); await sleep(2500); };
  await until(async () => { f.card(); if (await myTurn(p)) await pageCard(p); return nCards(f.st) >= 4; }, 30000, 400);
  await until(async () => { f.card(); return myTurn(p); }, 20000, 300);
  await pageCard(p); await sleep(800);
  await p.evaluate(() => doAct('undo')); await sleep(800);
  check(!!f.st.undoReq, 'pending: an undo request waits for East');
  await drop();
  let v = await view(p);
  check(v.open && /Undo requested/.test(v.banners), 'pending: after a drop the undo request is still shown ' + JSON.stringify(v));
  const nU = nCards(f.st);
  f.act('undoReply', true);
  check(await until(async () => (await view(p)).n === nU - 1, 5000), 'pending: the undo lands on the page');
  await until(async () => { f.card(); return myTurn(p); }, 20000, 300);
  await p.evaluate(() => doAct('claim', 0, 13 - completedTricks(T.play).length)); await sleep(800);
  check(!!f.st.claim, 'pending: a claim waits for East');
  await drop();
  v = await view(p);
  check(v.open && /claims/.test(v.banners), 'pending: after a drop the claim is still shown ' + JSON.stringify(v));
  await p.evaluate(() => Net.ws.close()); f.act('respond', true); await sleep(2500);
  v = await view(p);
  check(v.phase === 'done' && v.hist === 1, 'pending: the claim accepted during a drop shows the result ' + JSON.stringify(v));
  await drop();
  v = await view(p);
  check(v.phase === 'done' && v.hist === 1 && v.open, 'pending: a drop at the board\'s end keeps one result ' + JSON.stringify(v));
  check(!p.errs.length, 'pending: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('tabs')) {
  const p = await player('Tess'); const f = await setup(p, 'E');
  const p2 = await p.ctx.newPage(); p2.errs = []; p2.on('pageerror', e => p2.errs.push(String(e)));
  await p2.goto(BASE + '#' + f.st.id); await p2.waitForFunction(() => T && Net.gotState, null, { timeout: 15000 });
  check(await p2.evaluate(() => mySeat(T)) === 'S', 'tabs: the second tab has the same seat');
  await toPlay(p2, f);
  for (let i = 0; i < 14; i++) { f.card(); await Promise.all([pageCard(p), pageCard(p2)]); await sleep(400); }
  await sleep(1000);
  // round 27: read until both tabs and the table agree (a robot's card arriving between the two reads failed it once: 8, 9)
  let a, b; await until(async () => { [a, b] = [await view(p), await view(p2)]; return a.n === nCards(f.st) && b.n === nCards(f.st); }, 5000, 200);
  check(a.n === nCards(f.st) && b.n === nCards(f.st) && nCards(f.st) > 4, `tabs: both tabs show the table's ${nCards(f.st)} cards (${a.n}, ${b.n})`);
  await p2.evaluate(() => leaveTable()); await sleep(300);
  await p2.click('#leaveYes'); await sleep(1500);
  check(!f.st.seats.S && await p.evaluate(() => !mySeat(T)), 'tabs: leaving in one tab empties the seat in both');
  check(!p.errs.length && !p2.errs.length, 'tabs: no page errors ' + p.errs.concat(p2.errs).slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('daily')) {
  const p = await player('Dee');
  const posts = []; p.ctx.on('request', r => { if (r.url().includes('/api/daily') && r.method() === 'POST') posts.push(Date.now()); });
  await p.goto(BASE); await p.waitForFunction(() => typeof me !== 'undefined' && me.id);
  await p.ctx.setOffline(true);
  await p.evaluate(() => Daily.start());
  const finish = () => until(() => p.evaluate(() => {
    if (T.phase === 'done') return true;
    const ms = mySeat(T), ts = turnSeat(T);
    if (T.phase === 'auction' && ts === ms) doAct('call', 'P');
    if (T.phase === 'play' && !T.claim && ms !== dummySeat(T)) doAct('claim', 0, 13 - completedTricks(T.play).length);
    return false;
  }), 120000, 500);
  check(await finish(), 'daily: board 1 finished offline');
  await sleep(1000);
  check(!posts.length, 'daily: nothing posted while offline');
  await p.ctx.setOffline(false);
  check(await until(() => posts.length === 1, 10000), 'daily: board 1 is posted when the browser is back online, at the table');
  await p.ctx.setOffline(true);
  await p.evaluate(() => doAct('next')); await sleep(500);
  check(await finish(), 'daily: board 2 finished offline');
  await p.evaluate(() => goHome());
  const n0 = posts.length;
  await p.ctx.setOffline(false);
  check(await until(() => posts.length > n0, 10000), 'daily: board 2 is posted from the home screen when back online');
  await sleep(1500);
  const saved = await p.evaluate(() => Daily.saved().dailyPosted);
  check(saved[1] && saved[2], 'daily: the saved daily table remembers both were posted ' + JSON.stringify(saved));
  const lb = await p.evaluate(async () => (await (await fetch(`/api/daily/${Daily.saved().daily}?u=${me.id}`)).json()));
  const you = lb.overall.find(x => x.you);
  check(you && you.boards === 2, 'daily: the leaderboard has both boards ' + JSON.stringify(you));
  check(!p.errs.length, 'daily: no page errors ' + p.errs.slice(0, 2).join(' | '));
  await p.ctx.close();
}

if (run('chat')) {
  const p = await player('Cleo', { routeWs: true }); const f = await setup(p, 'N');
  const lines = text => f.chat.filter(l => l.text === text).length;
  const say = async text => { await p.fill('#chatInput', text); await p.press('#chatInput', 'Enter'); };
  await say('hello one'); await sleep(1500);
  check(lines('hello one') === 1, 'chat: a line arrives once');
  p.conns.forEach(c => c.dead = true);
  await say('lost line?');
  const t0 = Date.now(), got = await until(() => lines('lost line?') > 0, 30000, 200);
  await sleep(1500);
  check(got && lines('lost line?') === 1, `chat: a line sent on a dead connection arrives once after the page reconnects (${((Date.now() - t0) / 1000 - 1.5).toFixed(1)} s)`);
  // a flood: no line twice; the ones the server turned away are not sent again on the next reconnect
  for (let i = 0; i < 15; i++) await say('flood ' + i);
  await sleep(2000);
  const before = Array.from({ length: 15 }, (_, i) => lines('flood ' + i));
  await p.evaluate(() => Net.ws.close()); await sleep(3000);
  const after = Array.from({ length: 15 }, (_, i) => lines('flood ' + i));
  check(before.every(n => n <= 1) && after.every(n => n <= 1), `chat: a flood never doubles a line (${before.join('')}, after a reconnect ${after.join('')})`);
  // round 26: a line over the server's limit (5 in 10 s) stays in the box instead of being cleared and dropped
  await sleep(11000);
  for (let i = 0; i < 5; i++) await say('burst ' + i);
  await say('sixth line'); await sleep(1500);
  const kept = await p.inputValue('#chatInput');
  check(kept === 'sixth line' && lines('sixth line') === 0 && Array.from({ length: 5 }, (_, i) => lines('burst ' + i)).every(n => n === 1), `chat: the 6th line in 10 s stays in the box, not sent (box "${kept}")`);
  // one the server drops anyway (as from a second tab: the page's own count doesn't know) comes back into the box on its "Slow down"
  await p.evaluate(() => { chatTimes = []; }); await p.press('#chatInput', 'Enter'); await sleep(1500);
  const back = await p.inputValue('#chatInput');
  check(back === 'sixth line' && lines('sixth line') === 0, `chat: a line the server turned away comes back into the box (box "${back}")`);
  await sleep(10500); await p.press('#chatInput', 'Enter'); await sleep(1500);
  check(lines('sixth line') === 1 && await p.inputValue('#chatInput') === '', 'chat: sent once the limit allows');
  check(!p.errs.length, 'chat: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('wake')) {
  // a phone back from sleep with a connection that died meanwhile (the page's last message was under 30 s ago)
  const p = await player('Wes', { routeWs: true }); const f = await setup(p, 'N');
  await sleep(1000);
  const n0 = p.conns.length;
  p.conns.forEach(c => c.dead = true); await sleep(3000);
  await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  const t0 = Date.now(), back = await until(() => p.conns.length > n0 && p.evaluate(() => Net.ws && Net.ws.readyState === 1), 30000, 200);
  const secs = (Date.now() - t0) / 1000;
  check(back && secs < 8, `wake: coming back to the page finds the dead connection and reconnects (${secs.toFixed(1)} s)`);
  f.act('chat', 'are you there'); await sleep(1500);
  check(await p.evaluate(() => T.chat.some(l => l.text === 'are you there')), 'wake: the page gets the table again');
  check(!p.errs.length, 'wake: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('slow')) {
  // 3 s each way (a bad mobile network; Chrome's network throttling doesn't touch WebSocket frames): no reconnects,
  // every move once
  const p = await player('Sly', { routeWs: true }); const f = await setup(p, 'E');
  await sleep(500); p.lag = 3000; const n0 = p.conns.length;
  await toPlay(p, f);
  for (let i = 0; i < 12; i++) { f.card(); if (await myTurn(p)) { await pageCard(p); await sleep(6500); } else await sleep(500); }
  const n = nCards(f.st), flat = f.st.play.tricks.flatMap(tr => tr.cards.map(c => c.card));
  check(n >= 4 && new Set(flat).size === flat.length, `slow: play goes on with no card twice (${n} cards)`);
  check(p.conns.length === n0, `slow: no reconnects (${p.conns.length - n0})`);
  await sleep(7000);
  const v = await view(p);
  check(v.n === nCards(f.st) && v.open && !v.conn, 'slow: the page shows the table\'s cards ' + JSON.stringify(v));
  check(!p.errs.length, 'slow: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('hidden')) {
  // a hidden tab: its 25 s ping timer runs about once a minute (Chrome's throttling; here every 61 s), on a quiet table
  const p = await player('Hid', { routeWs: true, pingMs: 61000 }); const f = await setup(p, 'N');
  const n0 = p.conns.length;
  await sleep(135000);
  check(p.conns.length === n0, `hidden: a connection that answers its pings is kept (${p.conns.length - n0} reconnects in 135 s)`);
  check(!p.errs.length, 'hidden: no page errors ' + p.errs.slice(0, 2).join(' | '));
  f.close(); await p.ctx.close();
}

if (run('lobby')) {
  const host = await player('Hana'), viewer = await player('Vic');
  await viewer.goto(BASE); await viewer.waitForFunction(() => typeof me !== 'undefined' && me.id);
  const code = await createTable(host);
  const listed = c => viewer.evaluate(c => !!document.querySelector(`[data-open="${c}"]`), c);
  check(await until(() => listed(code), 40000, 500), 'lobby: a new table shows in another page\'s list within the 30 s poll');
  await viewer.click(`[data-open="${code}"]`);
  await viewer.waitForFunction(() => T && Net.gotState, null, { timeout: 15000 });
  await host.evaluate(() => doAct('close'));
  check(await until(() => viewer.evaluate(() => !$('home').classList.contains('hidden')), 5000), 'lobby: closing the table sends the onlooker home');
  await sleep(1500);
  check(!(await listed(code)) && !(await host.evaluate(c => !!document.querySelector(`[data-open="${c}"]`), code)), 'lobby: the closed table is not listed on either home screen');
  check(!host.errs.length && !viewer.errs.length, 'lobby: no page errors ' + host.errs.concat(viewer.errs).slice(0, 2).join(' | '));
  await host.ctx.close(); await viewer.ctx.close();
}

if (run('room')) {
  const p = await player('Max');
  await p.goto(BASE); await p.waitForFunction(() => typeof me !== 'undefined' && me.id);
  await p.evaluate(() => { $('matchChk').checked = true; });
  await p.click('#createBtn');
  await p.waitForFunction(() => T && !T.local && Net.gotState, null, { timeout: 15000 });
  if (!(await p.evaluate(() => mySeat(T)))) { await p.evaluate(() => doAct('sit', 'S')); await sleep(500); }
  for (const s of ['N', 'E', 'W']) { await p.evaluate(s => doAct('robot', s), s); await sleep(300); }
  await p.waitForFunction(() => T.phase === 'auction', null, { timeout: 10000 });
  const room = await p.evaluate(() => T.id);
  await p.click('#roomBtn').catch(() => p.evaluate(() => $('roomBtn').click()));
  await sleep(700);
  check(await p.evaluate(() => /Leave during the board/.test($('modalRoot').textContent)), 'room: going to the other room mid-board asks first');
  if (await p.$('#modalRoot [data-close]')) await p.click('#modalRoot [data-close]'); await sleep(1000);
  check(await p.evaluate(r => T.id === r && mySeat(T) === 'S', room), 'room: Stay keeps the seat in this room');
  await p.evaluate(() => $('roomBtn').click()); await sleep(500);
  if (await p.$('#leaveYes')) await p.click('#leaveYes');
  check(await until(() => p.evaluate(r => T && T.id !== r && Net.gotState, room), 10000), 'room: Go moves to the other room');
  check(!p.errs.length, 'room: no page errors ' + p.errs.slice(0, 2).join(' | '));
  await p.ctx.close();
}

await browser.close();
done();
process.exit(process.exitCode || 0);
