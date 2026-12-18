// Send a call while disconnected, then lose the first replacement socket just after its initial state.
// Run against a local Worker with the normal time settings. The test loads js/net.js directly.
//   NODE_PATH=<dir with node_modules> node tests/net-reconnect-edge.pw.mjs http://localhost:8987/ [--before-state|--late-pong]
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { chromium, checks, sleep } from './lib/pw.mjs';

const base = new URL(process.argv[2] || 'http://localhost:8987/');
const beforeState = process.argv.includes('--before-state');
const latePong = process.argv.includes('--late-pong');
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) throw new Error('Use a local Worker');
if (beforeState && latePong) throw new Error('Choose one reconnect scenario');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const { check, done } = checks();
try {
  const ctx = await browser.newContext({ serviceWorkers: 'block' });
  await ctx.route('**/*', route => new URL(route.request().url()).origin === base.origin ? route.continue() : route.abort());
  await ctx.route('**/config.js', route => route.fulfill({ contentType: 'text/javascript', body: "window.BRIDGE_API = '';" }));
  await ctx.route('**/js/min/net.js', route => route.fulfill({ path: fileURLToPath(new URL('../js/net.js', import.meta.url)) }));
  await ctx.addInitScript(secret => localStorage.setItem('bt:me', JSON.stringify({ name: 'Reconnect', secret })), randomUUID());
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  const errors = [], calls = [];
  let connections = 0, probeAfterFlush = false, replacementPong = false;
  page.on('pageerror', e => errors.push(e.message));
  await page.routeWebSocket('**/*', ws => {
    const url = new URL(ws.url());
    if (url.host !== base.host) { ws.close(); return; }
    if (!/^\/api\/table\/[A-Z]+\/ws$/.test(url.pathname)) { ws.connectToServer(); return; }
    const connection = ++connections;
    const server = ws.connectToServer();
    const stalls = connection === 2;
    let initialState = false, helloPing = false, heldPong = false;
    const releasePong = () => {
      if (heldPong && probeAfterFlush && !replacementPong) { replacementPong = true; ws.send('pong'); }
    };
    ws.onMessage(frame => {
      const msg = frame === 'ping' ? null : JSON.parse(frame);
      if (msg?.name === 'call') calls.push({ connection, msg });
      if (stalls && frame === 'ping' && calls.some(c => c.connection === connection)) { probeAfterFlush = true; releasePong(); }
      if (stalls && latePong && frame === 'ping' && !helloPing) { helloPing = true; server.send(frame); return; }
      // After hello, the replacement goes silent in both directions. Keep the real initial state in flight.
      if (!stalls || msg?.type === 'hello' || (beforeState && frame === 'ping')) server.send(frame);
    });
    server.onMessage(frame => {
      if (stalls && latePong && frame === 'pong') { heldPong = true; releasePong(); return; }
      if (stalls && beforeState && frame === 'pong') { replacementPong = true; ws.send(frame); }
      if (!stalls || (!beforeState && !initialState && frame !== 'pong' && JSON.parse(frame).type === 'state')) {
        initialState = true;
        ws.send(frame);
      }
    });
    ws.onClose(() => server.close());
    server.onClose((code, reason) => ws.close({ code, reason }));
  });

  await page.goto(base.href);
  await page.click('#createBtn');
  await page.waitForFunction(() => T && mySeat(T) === 'S');
  for (const seat of ['N', 'E', 'W']) {
    await page.evaluate(seat => doAct('robot', seat), seat);
    await page.waitForFunction(seat => T.seats[seat]?.kind === 'robot', seat);
  }
  await page.waitForFunction(() => T.phase === 'auction' && turnSeat(T) === 'S');
  if (beforeState) {
    await page.evaluate(() => Net.ws.close());
    const pongDeadline = Date.now() + 5000;
    while (!replacementPong && Date.now() < pongDeadline) await sleep(25);
    check(replacementPong, 'the replacement socket receives pong while its state is withheld');
    check(await page.locator('#connState').textContent() === 'Reconnecting…', 'the page keeps showing Reconnecting while awaiting table state');
  }
  // Pin Date.now() so the replacement's first state and the probe share a timestamp. Timers still run normally.
  await page.clock.setFixedTime(new Date());
  const queued = await page.evaluate(beforeState => {
    if (!beforeState) Net.ws.close();
    document.querySelector('#bidArea [data-call="P"]').click();
    return Net.pending?.msg.name === 'call';
  }, beforeState);
  check(queued, beforeState ? 'the call is held while the replacement awaits state' : 'the call is held while the first socket is closing');

  if (!beforeState) {
    const deadline = Date.now() + 5000;
    while (!calls.length && Date.now() < deadline) await sleep(25);
    check(calls[0]?.connection === 2, 'the first replacement attempts the queued call after receiving state');
    check(await page.evaluate(() => document.getElementById('tableView').classList.contains('out-call')),
      'the flushed call is marked as in flight while the Worker is silent');
    check(probeAfterFlush, 'flushing the call triggers a new probe on the replacement socket');
  }

  const recovered = await page.waitForFunction(() => T.auction.some(a => a.by === 'S' && a.call === 'P'), null, { timeout: beforeState ? 22000 : 12000 })
    .then(() => true, e => { if (e.name !== 'TimeoutError') throw e; return false; });
  if (latePong) check(replacementPong, 'the hello pong arrives after the queued call triggers its probe');
  check(recovered, 'the page reconnects again and the Worker echoes the queued call');
  const attempts = calls.map(c => c.connection).join(',');
  if (beforeState) check(attempts === '3' && typeof calls[0].msg.pm === 'string', `one marked attempt after receiving state (connections ${attempts})`);
  else check(attempts === '2,3' && typeof calls[0].msg.pm === 'string' && calls[0].msg.pm === calls[1].msg.pm,
    `one attempt per replacement, with the same progress mark (connections ${attempts})`);
  check(await page.evaluate(() => T.auction.filter(a => a.by === 'S').length === 1 && !Net.out),
    'the Worker applied one South call and the page cleared the in-flight action');
  check(errors.length === 0, `no page errors${errors.length ? ' ' + errors.join(' | ') : ''}`);
} finally {
  await browser.close();
}
done();
