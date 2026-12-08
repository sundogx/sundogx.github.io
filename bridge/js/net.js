// ======================= Connection to the game server =======================
// One WebSocket per open table. Loaded before app.js; everything here only runs once the page is going,
// so it can use js/render.js helpers ($, toast, render, T, ...).

const Net = {
  ws: null, code: null, retry: 0, gotState: false, ready: false, helloTimer: null, out: null, outTimer: null, pingTimer: null, lastMsg: 0, messageCount: 0, onFirst: null, hist: [], other: [], chat: [], chatSent: [],
  open(code, onFirst) {
    this.close();
    this.code = code; this.retry = 0; this.gotState = false; this.onFirst = onFirst;
    this.connect();
  },
  connect() {
    const code = this.code;
    const ws = new WebSocket(`${API_BASE ? API_BASE.replace(/^http/, 'ws') : (location.protocol === 'https:' ? 'wss' : 'ws') + '://' + location.host}/api/table/${code}/ws`);
    this.ws = ws; this.ready = false;
    this.hist = []; this.other = []; this.chat = [];
    // Cloudflare can answer ping before the table has handled hello. Wait for actual table state before sending moves.
    this.helloTimer = setTimeout(() => {
      if (this.ws !== ws || this.ready) return;
      ws.onclose = null; // schedule the retry here, including when the close itself is slow
      try { ws.close(); } catch (e) { }
      this.retrySocket(ws);
    }, HELLO_MS);
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastMsg = Date.now();
      ws.send(JSON.stringify({ type: 'hello', secret: me.secret, name: me.name }));
      pingAt = Date.now(); ws.send('ping'); // (its pong times the round trip: see sendRtt)
      clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => this.check(ws), 25000);
    };
    // The round trip of the ping sent with the hello (the runtime answers it, so the page's own network time), told to
    // the table once it knows who we are (after the first state): it sizes how long the table waits for this page's
    // answer to a robot's card (src/table-room.js thinkWait). Older tables ignore the message.
    let pingAt = 0, rtt = null;
    const sendRtt = () => { if (rtt != null && this.ws === ws && ws.readyState === 1) { ws.send(JSON.stringify({ type: 'rtt', ms: rtt })); rtt = null; } };
    ws.onmessage = e => {
      if (this.ws !== ws) return;
      this.lastMsg = Date.now(); this.messageCount++;
      if (e.data === 'pong') { if (pingAt) { rtt = Date.now() - pingAt; pingAt = 0; if (this.ready) sendRtt(); } return; }
      let m; try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m.type === 'state') {
        const first = !this.gotState; this.gotState = true;
        const back = !this.ready;
        if (back) { this.ready = true; this.retry = 0; clearTimeout(this.helloTimer); setConn(''); sendRtt(); }
        if (m.hist) this.hist = this.hist.slice(0, m.histFrom).concat(m.hist); // finished boards arrive once
        if (m.other) this.other = m.other;
        this.chat = (m.chatFull ? [] : this.chat).concat(m.chat || []).slice(-120); // only new chat lines arrive
        T = m.t; T.history = this.hist; T.otherHistory = this.other; T.chat = this.chat; watchers = m.watchers || 0;
        otherRoom = T.match ? { history: T.otherHistory || [] } : null;
        if (typeof m.now === 'number') clockSkew = m.now - Date.now();
        if (first && this.onFirst) { const f = this.onFirst; this.onFirst = null; f(); }
        if (first) rememberTable(T);
        if (this.chatQueue && this.chatQueue.length && ws.readyState === 1) { this.chatQueue.forEach(c => { ws.send(JSON.stringify(c)); this.chatSent.push({ msg: c, ws, at: Date.now() }); }); this.chatQueue = []; }
        // a move sent on a connection that turned out to be dead (no close seen yet: a network change, a phone
        // waking up) never arrived if the table is where it was: send it again once, on the new connection
        const sent = this.sent;
        if (sent && (sent.ws !== ws || sent.mark !== playMark(T))) {
          this.sent = null;
          if (back && sent.ws !== ws && !this.pending && sent.mark === playMark(T) && Date.now() - sent.at < 120e3) this.pending = sent;
        }
        // chat lines likewise: one not in the chat after reconnecting is sent again (lines seen arrive are forgotten)
        if (this.chatSent.length) {
          this.chatSent = this.chatSent.filter(c => !this.chatSeen(c) && Date.now() - c.at < 120e3);
          if (back) for (const c of this.chatSent) if (c.ws !== ws && ws.readyState === 1) { ws.send(JSON.stringify(c.msg)); c.ws = ws; }
        }
        if (this.out && (outDone(this.out, T) || Date.now() - this.out.at > OUT_MS)) this.setOut(null, true); // the table has answered the move on its way (drawn just below)
        if (this.pending) {
          const p = this.pending; this.pending = null;
          // A replacement connection can go silent too. Give the replay the same outbox tracking as a new send.
          if (p.mark === playMark(T) && ws.readyState === 1) this.sendNow(ws, p.msg);
          else toast('The table moved on while you were reconnecting, so your move wasn\'t sent.');
        }
        render();
      } else if (m.type === 'think') { // friends mode: work out a robot's card for the server
        robotDDSolve(m.view, m.prefer).then(card => { if (this.ws === ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'thought', key: m.key, card: card || null })); });
      } else if (m.type === 'error') {
        const slow = /slow down/i.test(m.msg || '');
        if (!slow) this.sent = null;
        // chat lines sent on this connection and not seen in the chat were dropped by the flood limit: put them back in an empty box (round 26)
        const box = $('chatInput'), lost = slow ? this.chatSent.filter(c => c.ws === ws && !this.chatSeen(c)) : [];
        if (lost.length && box && !box.value.trim()) box.value = lost.map(c => String(c.msg.args[0] ?? '')).join(' ').slice(0, 200);
        this.chatSent = []; if (!slow) this.setOut(null); toast(m.msg);
      }
      else if (m.type === 'notfound') {
        const wasOpen = this.gotState, gone = this.code; this.close(); forgetTable(gone); setJoinState(null); goneTables.set(gone, Date.now());
        toast(wasOpen ? (m.closed && m.msg ? m.msg : 'This table has closed.') : 'No table has that code. Check the letters and try again.');
        if (wasOpen) goHome();
      }
    };
    ws.onclose = e => {
      if (this.ws !== ws) return;
      // turned away from a table full of onlookers (its error has said so): stop, rather than ask again every 10 s
      // forever with the same toast each time (round 26)
      if (e && e.code === 1008 && e.reason === 'full') { const wasOpen = this.gotState; this.close(); setJoinState(null); if (wasOpen) goHome(); return; }
      this.retrySocket(ws);
    };
  },
  retrySocket(ws) {
    this.ready = false;
    ws.onopen = ws.onmessage = null;
    clearTimeout(this.helloTimer);
    clearInterval(this.pingTimer);
    setConn('Reconnecting…');
    const wait = Math.min(10000, 500 * 2 ** this.retry++);
    setTimeout(() => { if (this.ws === ws) this.connect(); }, wait);
  },
  chatSeen(c) { const v = String(c.msg.args[0] ?? '').trim().slice(0, 200); return this.chat.some(l => l.from === me.id && l.text === v && l.ts >= c.at + clockSkew - 10e3); }, // a sent chat line is in the chat
  // Ping; if nothing has come back for a while the connection may be dead even though it says it is open: start a new
  // one unless this ping is answered. (A hidden tab's timers run about once a minute, so on a quiet table the last pong
  // is often just over 60 s old: reconnecting at once then churned a good connection every minute or so.)
  check(ws = this.ws) {
    if (!ws || this.ws !== ws) return;
    if (ws.readyState === 1) {
      if (Date.now() - this.lastMsg > (document.hidden ? 60000 : 30000)) { this.probe(10000); return; }
      ws.send('ping');
    }
  },
  // Is the connection alive? A ping always gets a pong: if nothing at all has come back within ms, start a new one
  // (a move made on a dead connection used to wait up to a minute for check() to notice).
  probe(ms) {
    const ws = this.ws; if (!this.ready || !ws || ws.readyState !== 1) return;
    // The state that triggered a replay can arrive in the same millisecond as this ping.
    const before = this.messageCount; ws.send('ping');
    setTimeout(() => { if (this.ws === ws && ws.readyState === 1 && this.messageCount === before) this.reconnect(); }, ms);
  },
  reconnect() {
    const old = this.ws; if (!old || !this.code) return;
    this.ws = null; clearTimeout(this.helloTimer); clearInterval(this.pingTimer); try { old.close(); } catch (e) { }
    setConn('Reconnecting…'); this.retry = 0; this.connect();
  },
  send(msg) {
    if (msg.type === 'act' && RESEND.has(msg.name) && T && !T.local && !T.masked && msg.pm === undefined) msg = { ...msg, pm: progMark(T) };
    // a second card, call, undo, claim or Next while the first is still on its way: dropped (see OUT)
    const o = this.out;
    if (msg.type === 'act' && o && o.name === msg.name && T && !outDone(o, T) && Date.now() - o.at < OUT_MS) return false;
    if (this.ready && this.ws?.readyState === 1) {
      this.sendNow(this.ws, msg);
      return true;
    }
    // Hold one move made while reconnecting; it's sent if the table hasn't changed in the meantime.
    if (msg.type === 'act' && msg.name === 'chat' && T && !T.local) { (this.chatQueue = this.chatQueue || []).push(msg); if (this.chatQueue.length > 10) this.chatQueue.shift(); toast('Reconnecting. Your message will be sent as soon as the connection is back.'); return false; }
    if (msg.type === 'act' && T && !T.local) { this.sent = null; this.pending = { msg, mark: playMark(T) }; toast('Reconnecting. Your move will be sent as soon as the connection is back.'); return false; }
    toast('Not connected yet. Your move wasn\'t sent, so try again in a moment.');
    return false;
  },
  sendNow(ws, msg) {
    ws.send(JSON.stringify(msg));
    if (msg.type !== 'act') return;
    if (OUT.has(msg.name) && T && !T.local) this.setOut({ name: msg.name, card: msg.name === 'card' ? msg.args[1] : null, t: T, at: Date.now() });
    if (msg.name !== 'chat') this.sent = null; // only the latest move may be sent again (a card then an undo: never the card again)
    if (RESEND.has(msg.name) && T && !T.local) { this.sent = { msg, mark: playMark(T), ws, at: Date.now() }; this.probe(8000); }
    else if (msg.name === 'chat') { this.chatSent = this.chatSent.concat({ msg, ws, at: Date.now() }).slice(-10); this.probe(8000); }
  },
  // A move on its way: the page shows it at once (the card picked, the bidding box or the button greyed, see style.css
  // #tableView.out-*) and doesn't send it twice, until the table's answer comes (or OUT_MS).
  setOut(o, quiet) {
    const was = this.out; this.out = o; clearTimeout(this.outTimer);
    const tv = $('tableView'); if (tv) for (const n of OUT) tv.classList.toggle('out-' + n, !!o && o.name === n);
    if (o && o.card) { selCard = o.card; renderHand(); renderFelt(); } // the card shows picked (as a card chosen with confirm-before-play)
    else if (was && was.card && selCard === was.card) { selCard = null; if (T && !quiet) render(); } // (an error: the card is back in the hand)
    if (o) this.outTimer = setTimeout(() => { if (this.out === o) this.setOut(null); }, OUT_MS);
  },
  close() {
    if (this.out) this.setOut(null);
    const ws = this.ws; this.ws = null; this.code = null; this.ready = false; this.pending = null; this.sent = null; this.chatQueue = []; this.chatSent = [];
    clearTimeout(this.helloTimer); clearInterval(this.pingTimer); setConn('');
    if (ws) try { ws.close(1000); } catch (e) { }
  },
};
const HELLO_MS = 15000;
// After a phone sleeps or changes network, check the connection as soon as the page is back.
document.addEventListener('visibilitychange', () => { if (!document.hidden && Net.ws && Net.ws.readyState === 1) { if (Date.now() - Net.lastMsg > 30000) Net.reconnect(); else Net.probe(5000); } });
window.addEventListener('online', () => { if (Net.ws && Net.code) Net.reconnect(); });
// Gone offline: the connection is dead even if it still says open (moves made now are held, see send)
window.addEventListener('offline', () => { if (Net.ws && Net.code) Net.reconnect(); });
// moves that are sent again if they were lost with a dead connection (each is applied at most once: once it is, the table has moved on)
// Only these: an open claim or undo request isn't in playMark, so an answer sent again could answer a newer one.
// Each carries pm (the server's progressMark when it was made): the server ignores it at another position, so a
// first copy that arrives late after the copy sent again is not applied twice.
const RESEND = new Set(['card', 'call', 'next']);
// Moves the page waits for the table to answer before it sends another of the same kind (round 32: with 2.3 s round
// trips two taps on Undo took back two cards; a second tap on a card or call did nothing but looked dead). OUT_MS: give
// up waiting (the connection checks in probe/reconnect deal with a move lost on a dead connection).
const OUT = new Set(['card', 'call', 'undo', 'claim', 'next']), OUT_MS = 15000;
// Has the table answered move o (made at table o.t)? A card, call or Next: the game has moved on. An undo: a call or card
// fewer, or a request open (robots' cards arriving meanwhile are no answer). A claim: any later table (robots
// answer one at once, so the open claim may never be seen).
const nMoves = t => t.auction.length + t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0);
function outDone(o, t) {
  const a = o.t;
  if (t.id !== a.id || t.board !== a.board || t.phase !== a.phase) return true;
  if (o.name === 'undo') return nMoves(t) < nMoves(a) || !!t.undoReq !== !!a.undoReq;
  if (o.name === 'claim') return t.version !== a.version;
  return progMark(t) !== progMark(a) || !!t.claim !== !!a.claim || !!t.undoReq !== !!a.undoReq;
}
const progMark = t => t.board + ':' + t.auction.length + ':' + t.play.tricks.reduce((n, tr) => n + tr.cards.length, 0);
let watchers = 0;
// Tables found closed in the last minute: the lobby leaves them out (the server's list can lag a few seconds behind
// a close, and the page goes home and asks for it at once, so the closed table stayed listed until the next ask, 30 s)
const goneTables = new Map();
function setConn(text) { const el = $('connState'); if (el) el.textContent = text; }

