// TableRoom: one Durable Object per online table. It holds the full deal, checks every move with the same rules
// code as the website (game.js, plus table-rules.js), plays the robots (and in friends mode asks a player's browser
// for a robot's card), runs the alarms (robots, time limits, stand-ins, idle deletion), keeps a team match's two
// rooms in step, and sends each person only the cards they are allowed to see.
import { DurableObject } from 'cloudflare:workers';
import * as G from './game.js';
import { BoardStore } from './board-store.js';
import { cleanName, idFromSecret, tableStub, lobbyStub, hex } from './util.js';
const MARKED = new Set(['card', 'call', 'next']); // moves checked against the mark the page sends (pm)
import { IDLE_DELETE_MS, live, staleMs, setTestKnobs, idleLimit, deadline, ACTIONS, progressMark, announceBoth, tidyPresence, passHost, hostDue, awayBlocking, freeDue } from './table-rules.js';

const { SEATS, A } = G;
G.setClaimDefer(true); // a claim the robots can't settle in one search is worked out over several alarms (claimThink)
const MAX_MSG = 4000;
// friends mode: how long a robot waits for a player's browser to work out its card, from when it asks (round 32: scaled
// by that browser's measured answer time or round trip, see thinkWait, so a slow link isn't always too late)
const THINK_MS = 2500;                   // at least (and when nothing has been measured yet)
const THINK_MAX = 5000;                  // at most, so the robots never stall long for a slow browser
const THINK_SOLVE = 500;                 // the browser's own work, added to a round trip measured at hello
const MAX_BOARDS = 100;                  // finished boards kept per table (keeps the stored record far below the size limit)
const HELLO_WAIT_MS = 20e3;              // a connection that hasn't said hello by then makes way when the table is full
const MAX_SOCKETS = 80;    // connections per table (players, onlookers, and ones that haven't said hello yet)
const MAX_ONLOOKERS = 60;  // onlookers' connections per table, so players can always get in
const MAX_PER_IP = 12;     // connections per table from one address
const histSig = h => h.length + ':' + (h.length ? h[h.length - 1].board : 0);
// The other room runs code from before syncOther (during a deploy, or after a rollback): use the old calls.
const oldRpc = e => /syncOther/.test(String(e && e.message));
// A copy of the other room's boards with its new ones added, kept to the last MAX_BOARDS as that room keeps them.
const addBoards = (h, add) => { const r = h.concat(add); if (r.length > MAX_BOARDS) r.splice(0, r.length - MAX_BOARDS); return r; };

// How long to wait for this connection's answer to a think request: its measured answer time (or round trip at hello
// plus THINK_SOLVE) with some slack, between THINK_MS and THINK_MAX.
const THINK_SLACK = 1.25;
function thinkWait(a) {
  const est = a.tt != null ? a.tt : a.rtt != null ? a.rtt + THINK_SOLVE : 0;
  return Math.round(Math.min(THINK_MAX, Math.max(THINK_MS, est * THINK_SLACK + 250)));
}

export class TableRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    setTestKnobs(env);
    this.t = null; this.other = []; this.lobbyKey = '';
    this.hs = new BoardStore('h', 'h'); this.os = new BoardStore('o', 'other'); // (the history and the other room's, in chunks)
    this.think = undefined; // friends mode: the open request for a robot's card (undefined: look on the connections, see getThink)
    ctx.blockConcurrencyWhile(async () => {
      this.t = (await ctx.storage.get('t')) || null;
      if (this.t && !this.t.history) this.t.history = this.hs.load(await ctx.storage.get(this.hs.keys()));
      // (a table saved before the chat had its own key has it in 't': the next save moves it)
      const legacyChat = !!(this.t && this.t.chat);
      if (this.t && !this.t.chat) this.t.chat = (await ctx.storage.get('c')) || [];
      this.savedChat = this.t && !legacyChat ? this.t.chatN || 0 : -1;
      this.other = this.os.load(await ctx.storage.get(this.os.keys()));
    });
    // Keep-alive pings are answered without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  async init(t) {
    if (this.t) return false;
    this.t = t;
    await this.save();
    this.reportLobby();
    await this.setAlarm(Date.now() + idleLimit(t));
    return true;
  }

  // The other room of a team match sends its finished boards here.
  // It answers with this room's boards, so a room that missed an update (a failed call) catches up next time.
  // (Kept for a room still running the code from before syncOther, and for a room that fell out of step.)
  async setOther(history) {
    await this.gotOther(history);
    return this.t ? this.t.history : null;
  }
  // (round 22) The same, sending only the new boards: m = { prev: the sender's histSig before them, add: the boards,
  // known: histSig of the sender's copy of this room's boards, knownLast: the last board in that copy (0: none) }; add null: only asking for
  // this room's new boards (pullOther).
  // Answers with this room's boards the sender doesn't have ({ prev, add }), { same: true }, { need: true } (this room's
  // copy of the sender's boards is out of step: send them all, setOther), or null (closed).
  async syncOther(m) {
    if (!this.t) return null;
    let need = false;
    if (!m.add) { /* only asking (pullOther) */ } else if (histSig(this.other) === m.prev) await this.gotOther(addBoards(this.other, m.add));
    else need = true;
    if (!this.t) return null;
    const h = this.t.history;
    const r = histSig(h) === m.known ? { same: true } : { prev: m.known, add: h.slice(m.knownLast ? h.findLastIndex(x => x.board === m.knownLast) + 1 : 0) };
    if (r.add && m.knownLast && r.add.length === h.length) { delete r.add; r.all = h; } // (that board is gone: all of them)
    if (need) r.need = true;
    return r;
  }
  // The other room's answer to syncOther.
  async syncedOther(r, t) {
    if (!r) return;
    if (r.need) return this.t && this.t.match ? this.sendOther(this.t, null) : undefined;
    if (r.all) return this.gotOther(r.all);
    if (r.add && histSig(this.other) === r.prev) return this.gotOther(addBoards(this.other, r.add));
    if (r.add) return this.gotOther(await tableStub(this.env, t.match.otherCode).getHistory()); // (changed meanwhile)
  }
  // Tells the other room of a match about this room's new boards (after oldHistory; null: send them all).
  sendOther(t, oldHistory) {
    const stub = tableStub(this.env, t.match.otherCode);
    if (!oldHistory) return stub.setOther(t.history).then(h => this.gotOther(h));
    const h = t.history, last = oldHistory.length ? oldHistory[oldHistory.length - 1] : null;
    const o = this.other, m = { prev: histSig(oldHistory), add: h.slice(last ? h.lastIndexOf(last) + 1 : 0), known: histSig(o), knownLast: o.length ? o[o.length - 1].board : 0 };
    return stub.syncOther(m).then(r => this.syncedOther(r, t), e => { if (!oldRpc(e)) throw e; return this.sendOther(t, null); });
  }
  // The other room's boards, for a room that may have missed an update (asked when someone connects, at most twice a minute).
  async getHistory() { return this.t ? this.t.history : null; }
  pullOther() {
    const t = this.t; if (!t || !t.match || Date.now() - (this.pulledAt || 0) < 30e3) return;
    this.pulledAt = Date.now();
    const o = this.other;
    const stub = tableStub(this.env, t.match.otherCode);
    stub.syncOther({ add: null, known: histSig(o), knownLast: o.length ? o[o.length - 1].board : 0 })
      .then(r => this.syncedOther(r, t), e => { if (!oldRpc(e)) throw e; return stub.getHistory().then(h => this.gotOther(h)); }).catch(e => console.error(e));
  }
  async gotOther(history) {
    if (!this.t || !Array.isArray(history) || histSig(history) === histSig(this.other)) return;
    // the boards already held are kept (the same boards: a board never changes), so only new ones are written
    const held = new Map(this.other.map(h => [h.board, h]));
    this.other = history.map(h => held.get(h.board) || h);
    const pl = this.os.plan(this.other);
    if (pl) {
      await this.ctx.storage.put(pl.puts); this.os.commit(pl);
      if (this.os.dropLegacy) { this.os.dropLegacy = false; await this.ctx.storage.delete('other'); }
    }
    if (!(await this.apply({}, t => announceBoth(t, this.other) ? undefined : false))) this.broadcast();
  }

  // Close the table for good (the host's 'close' action, or the other room of a match being closed).
  async shutdown(why) {
    if (!this.t) return;
    const code = this.t.id;
    this.t = null; this.other = []; this.think = null; this.hs = new BoardStore('h', 'h'); this.os = new BoardStore('o', 'other');
    await this.ctx.storage.deleteAlarm(); this.alarmAt = null;
    await this.ctx.storage.deleteAll();
    lobbyStub(this.env).remove(code).catch(() => { });
    for (const ws of this.ctx.getWebSockets()) { this.sendTo(ws, { type: 'notfound', closed: true, msg: why }); try { ws.close(1000, 'closed'); } catch (e) { } }
  }
  // Site owner's purge: like shutdown, but also wipes storage when the table never loaded.
  async purge(why) {
    const code = this.t && this.t.id;
    if (this.t) await this.shutdown(why);
    else { await this.ctx.storage.deleteAlarm(); await this.ctx.storage.deleteAll(); for (const ws of this.ctx.getWebSockets()) { this.sendTo(ws, { type: 'notfound', closed: true, msg: why }); try { ws.close(1000, 'closed'); } catch (e) { } } }
    return code || null;
  }
  async closeBy(uid) { if (this.t && (this.t.host === uid || this.t.createdBy === uid)) await this.shutdown('The match was closed.'); }
  async closeTable(uid, ws) {
    const t = this.t;
    if (t.host !== uid) { this.sendTo(ws, { type: 'error', msg: 'Only the host can close the table.' }); return; }
    if (t.match) await tableStub(this.env, t.match.otherCode).closeBy(uid).catch(e => console.error(e));
    await this.shutdown('The host closed the table.');
  }

  // Each connection's attachment, read at most once per event: the runtime deserialises it on every call, and one
  // robot move used to read every attachment about 8 times. All writes go through setAtt, which keeps the copy;
  // each event handler starts with an empty cache. (Callers never change the object they get.)
  att(ws) {
    const c = this.atts ??= new Map();
    let a = c.get(ws);
    if (a === undefined) { a = ws.deserializeAttachment(); c.set(ws, a); }
    return a;
  }
  setAtt(ws, a) { ws.serializeAttachment(a); (this.atts ??= new Map()).set(ws, a); }

  async fetch(req) {
    this.atts = null;
    this.dropStale(); // (dead connections left by a flaky network would otherwise use up the limits below)
    let socks = this.ctx.getWebSockets().filter(w => w.readyState === 1);
    if (socks.length >= MAX_SOCKETS) { // make room: drop connections that never said who they are
      const now = Date.now();
      for (const w of socks) { const a = this.att(w) || {}; if (!a.uid && now - (a.at || 0) > HELLO_WAIT_MS) try { w.close(1008, 'no hello'); } catch (e) { } }
      socks = this.ctx.getWebSockets().filter(w => w.readyState === 1);
    }
    if (socks.length >= MAX_SOCKETS) return new Response('This table is full of onlookers. Try again later.', { status: 429 });
    const ip = req.headers.get('cf-connecting-ip') || '';
    // new connections from one address: 10 at once, then 5 a second (each one that says hello updates everyone)
    if (ip && !this.allow('c:' + ip, false, 0.5)) return new Response('Too many connections from your address. Try again later.', { status: 429 });
    if (ip && socks.filter(w => (this.att(w) || {}).ip === ip).length >= MAX_PER_IP) return new Response('Too many connections from your address. Try again later.', { status: 429 });
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    this.setAtt(server, { uid: null, name: '', sid: hex(8), ip, at: Date.now() }); // sid: this connection, for rate limits
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws, raw) {
    this.atts = null;
    if (typeof raw !== 'string' || raw.length > MAX_MSG) { this.complain(ws, 'That message was too long, so it was ignored.'); return; }
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (!this.t) { this.sendTo(ws, { type: 'notfound' }); try { ws.close(1000, 'not found'); } catch (e) { } return; }

    if (m.type === 'hello') {
      const secret = String(m.secret || '');
      if (secret.length < 16) return;
      const prev = this.att(ws) || {};
      const now = Date.now();
      if (prev.helloAt && now - prev.helloAt < 2000) return; // one hello every 2 seconds per connection
      const att = { uid: await idFromSecret(secret), name: cleanName(m.name) || 'Player', helloAt: now, sid: prev.sid, ip: prev.ip };
      // the round trip: the page says hello as soon as the connection opens, so from accepting it (fetch) to the
      // hello is one trip there and back (kept for thinkWait; a later hello keeps the first measure)
      if (prev.rtt != null) att.rtt = prev.rtt; else if (!prev.helloAt && prev.at && now - prev.at < 20e3) att.rtt = now - prev.at;
      if (prev.tt != null) att.tt = prev.tt;
      if (!this.t) return; // the table may have closed while the hash was worked out
      // a full table of onlookers turns further onlookers away (players can always get to their seats)
      if (!SEATS.some(s => this.t.seats[s] && this.t.seats[s].kind === 'human' && this.t.seats[s].id === att.uid) && !(this.t.left && Object.hasOwn(this.t.left, att.uid))) {
        const seated = new Set(SEATS.map(s => this.t.seats[s]).filter(o => o && o.kind === 'human').map(o => o.id));
        const kibs = this.ctx.getWebSockets().filter(w => { if (w === ws || w.readyState !== 1) return false; const a = this.att(w) || {}; return a.uid && !seated.has(a.uid) && !this.stale(w, a); }).length;
        if (kibs >= MAX_ONLOOKERS) { this.sendTo(ws, { type: 'error', msg: 'This table is full of onlookers. Try again later.' }); try { ws.close(1008, 'full'); } catch (e) { } return; }
      }
      const cur = this.att(ws) || {}; // (read again: a broadcast during the hash may have moved this connection's sync on)
      if (cur.uid && cur.uid !== att.uid) { att.hl = 0; att.ol = 0; att.cl = 0; } // a new identity starts its sync from scratch
      else { att.hl = cur.hl || 0; att.hb = cur.hb; att.ol = cur.ol || 0; att.ob = cur.ob; att.cl = cur.cl || 0; }
      this.setAtt(ws, att);
      this.pullOther(); // a returning player may be the first to reconnect after a missed match update
      G.setMe({ id: att.uid });
      const seat = G.mySeat(this.t);
      if (seat && ((this.t.away && this.t.away[seat]) || (this.t.subs && this.t.subs[seat]) || this.t.seats[seat].name !== att.name)) {
        await this.apply(att, t => {
          const wasSub = t.subs && t.subs[seat];
          if (t.away) delete t.away[seat];
          if (t.subs) delete t.subs[seat];
          t.seats[seat].name = att.name;
          if (wasSub) G.sysMsg(t, `${att.name} is back and has taken over from the robot`);
        });
        return;
      }
      // a seated player whose connection went without a close (see apply) gets marked away now
      if (SEATS.some(s => { const o = this.t.seats[s]; return o && o.kind === 'human' && !(this.t.away && this.t.away[s]) && !this.here().has(o.id); })) { await this.apply(att, () => { }); return; }
      this.broadcast(); // new viewer gets the table; everyone gets the new watcher count
      this.reportLobby();
      if (!this.robotPending()) await this.planAlarm(); // someone to play on with an away player: their stand-in may be due
      return;
    }

    let u = this.att(ws) || {};
    if (u.uid && Date.now() - (u.seen || 0) > Math.min(20e3, staleMs / 4)) { u = { ...u, seen: Date.now() }; this.setAtt(ws, u); } // (see stale)
    if (u.uid && m.type === 'thought') { this.thought(m, u, ws); return; }
    // the page's own round trip (js/net.js: the ping sent with its hello): kept if it is below the one measured at
    // hello, which also counts any delay before the page said hello
    if (u.uid && m.type === 'rtt') { const ms = Math.round(Number(m.ms)); if (ms >= 0 && ms < 20e3 && !(u.rtt <= ms)) this.setAtt(ws, { ...u, rtt: ms }); return; }
    if (!u.uid || m.type !== 'act') return;
    // rate limits per person and per connection (a new identity on the same connection gets no fresh allowance)
    const isChat = m.name === 'chat';
    // (and per address, more loosely, as friends at home share one: new identities are free to make)
    if (!this.allow('u:' + u.uid, isChat) || (u.sid && !this.allow('s:' + u.sid, isChat)) || (u.ip && !this.allow('i:' + u.ip, isChat, 3))) { this.complain(ws, 'Slow down a little, then try again.'); return; }
    if (m.name === 'close') { await this.closeTable(u.uid, ws); return; }
    const fn = typeof m.name === 'string' && Object.hasOwn(ACTIONS, m.name) ? ACTIONS[m.name] : null;
    if (!fn) return;
    const args = Array.isArray(m.args) ? m.args.slice(0, 3) : [];
    // pm: where the game stood when the player made this move (progressMark). A move sent again after a reconnect
    // (js/net.js) whose first copy arrived late must not be applied twice: a card, call or next made for another
    // position is ignored. Clients without pm (older pages) are not checked.
    const pm = MARKED.has(m.name) && typeof m.pm === 'string' ? m.pm : null;
    await this.apply(u, t => pm !== null && pm !== progressMark(t) ? false : fn(t, u, ...args), ws);
  }

  async webSocketClose(ws) {
    this.atts = null;
    try { ws.close(1000); } catch (e) { }
    await this.leftSocket(ws);
  }
  async webSocketError(ws) { this.atts = null; await this.leftSocket(ws); }

  // If that was a seated player's last open connection, mark them away.
  async leftSocket(ws) {
    if (!this.t) return;
    const a = this.att(ws) || {};
    // it was asked for a robot's card (friends mode): no answer can come now, so the robot plays at its due time
    // instead of waiting out THINK_MS (as dropStale does for a silent connection)
    const th = a.th ? this.getThink() : null;
    if (th && !th.done && th.nonce === a.th.nonce) {
      th.done = true; th.card = null;
      if (Date.now() >= th.due) await this.setAlarm(Date.now());
    }
    G.setMe({ id: a.uid || '' });
    const seat = a.uid ? G.mySeat(this.t) : null;
    const stillHere = a.uid && this.ctx.getWebSockets().some(x => { if (x === ws || x.readyState !== 1) return false; const b = this.att(x) || {}; return b.uid === a.uid && !this.stale(x, b); });
    if (seat && !stillHere && !(this.t.away && this.t.away[seat])) {
      await this.apply(a, t => { t.away = { ...(t.away || {}), [seat]: Date.now() }; }, null, ws);
    } else if (a.uid && !stillHere && this.t.requests && this.t.requests[a.uid]) {
      await this.apply(a, t => { delete t.requests[a.uid]; }, null, ws); // left before the host answered
    } else if (a.uid) this.broadcast(ws); // (a connection that never said hello changes nothing anyone sees)
    this.reportLobby();
  }

  // Run one action on a copy of the table; keep it only if the rules accepted it.
  async apply(u, run, ws, exclude) {
    if (!this.t) return false; // closed meanwhile (shutdown)
    const { history: oldHistory, ...rest } = this.t;   // the history only ever grows, so it is copied, not deep-cloned
    // (round 36) the chat (most of the table's size) is copied line by line: its lines are flat objects of strings and
    // numbers, so a copy of each is as good as a deep clone, and several times cheaper (the key stays in its place)
    const chat = rest.chat; if (Array.isArray(chat)) rest.chat = null;
    const t = structuredClone(rest);
    if (Array.isArray(chat)) t.chat = chat.map(m => ({ ...m }));
    t.history = oldHistory.slice();
    const sigBefore = histSig(oldHistory);
    G.setMe({ id: u.uid || '', name: u.name || '' });
    let r;
    try { r = run(t); } catch (e) { console.error(e); r = false; }
    if (r !== false) announceBoth(t, this.other);
    const err = G.takeError();
    if (r === 'requested' && ws) this.sendTo(ws, { type: 'error', msg: 'The seats are locked, so the host has been asked to seat you.' });
    if (r === false) { if (err && ws) this.sendTo(ws, { type: 'error', msg: err }); return false; }
    tidyPresence(t);
    this.dropStale();
    const here = this.here();
    // A seated player with no open connection is away, even if their close was never reported (a server restart
    // drops connections without telling the table), so their stand-in can come in time.
    t.away = t.away || {};
    for (const s of SEATS) { const o = t.seats[s]; if (o && o.kind === 'human' && !here.has(o.id) && !t.away[s] && o.id !== u.uid) t.away[s] = Date.now(); }
    passHost(t, here);
    // number chat lines so each connection only receives the new ones
    t.chatN = t.chatN || 0;
    for (const m of t.chat) if (!m.n) m.n = ++t.chatN;
    t.version = (t.version || 0) + 1; t.updatedAt = Date.now();
    if (t.history.length > MAX_BOARDS) t.history.splice(0, t.history.length - MAX_BOARDS);
    const prev = this.t;
    this.t = t;
    try { await this.save(); }
    catch (e) { // keep memory and storage in step: the move did not happen
      console.error('save failed', e);
      this.t = prev;
      if (ws) this.sendTo(ws, { type: 'error', msg: 'Could not save that move. Please try again.' });
      return false;
    }
    this.broadcast(exclude);
    this.reportLobby();
    if (t.match && histSig(t.history) !== sigBefore) {
      this.sendOther(t, oldHistory).catch(e => console.error(e));
    }
    await this.scheduleRobot();
    return true;
  }

  // The people with an open connection that has said hello.
  here() {
    const s = new Set();
    for (const w of this.ctx.getWebSockets()) { const a = this.att(w); if (a && a.uid && w.readyState === 1 && !this.stale(w, a)) s.add(a.uid); }
    return s;
  }

  // Simple flood protection: about 10 actions a second, and 5 chat messages per 10 seconds, per person and per connection.
  // k scales the allowance (per address).
  allow(key, isChat, k = 1) {
    this.rate = this.rate || new Map();
    const now = Date.now();
    let b = this.rate.get(key);
    if (!b) { b = { tokens: 20 * k, at: now, chat: [] }; this.rate.set(key, b); }
    b.tokens = Math.min(20 * k, b.tokens + k * (now - b.at) / 100); b.at = now;
    if (b.tokens < 1) return false;
    b.tokens -= 1;
    if (isChat) { b.chat = b.chat.filter(x => now - x < 10000); if (b.chat.length >= 5 * k) return false; b.chat.push(now); }
    if (this.rate.size > 400) for (const [k, x] of this.rate) if (now - x.at > 10000) this.rate.delete(k); // forget idle ones only
    if (this.rate.size > 1000) for (const k of [...this.rate.keys()].slice(0, 500)) this.rate.delete(k);
    return true;
  }

  // Every move writes the table itself (a few KB). The finished boards (up to ~200 KB) are written only when
  // one is added, and the chat (up to ~20 KB) only when a line is added (chatN counts the lines), not with every card.
  async save() {
    const t = this.t, { history, chat, ...rest } = t;
    const puts = { t: rest }, cn = t.chatN || 0, hp = this.hs.plan(history);
    if (hp) Object.assign(puts, hp.puts);
    if (cn !== this.savedChat) puts.c = chat;
    await this.ctx.storage.put(puts);
    this.savedChat = cn;
    if (hp) { this.hs.commit(hp); if (this.hs.dropLegacy) { this.hs.dropLegacy = false; await this.ctx.storage.delete('h'); } }
  }

  robotPending() {
    const t = this.t; if (!t || t.claim || t.undoReq) return false;
    const ts = G.turnSeat(t); if (!ts) return false;
    const ctrl = G.controllerOf(t, ts);
    const o = G.occupant(t, ctrl);
    // time is up: the robots finish the board for every seat, an empty one too (someone stood up mid-board), so
    // the board never waits for somebody to sit down; the seat stays empty for the next board
    if (t.timeUp && live(t)) return true;
    return !!(o && (o.kind === 'robot' || (o.kind === 'human' && t.subs && t.subs[ctrl])));
  }

  async scheduleRobot() {
    if (this.t && this.t.claim && this.t.claim.think) { await this.setAlarm(Date.now()); return; } // claimThink, at once
    if (this.robotPending()) {
      // A robot is already due for this position: keep its time (a chat line or a new watcher mustn't hold it up).
      const mark = progressMark(this.t) + ':' + !!this.t.timeUp, rd = this.robotDue;
      if (rd && rd.mark === mark && Date.now() < rd.due + THINK_MAX + 2000) {
        this.askThink(rd.due);
        // the alarm that just fired may have been the robot's own (alarm() handled a silent connection or the host
        // first): arm it again, or the robot would never move
        if (this.alarmAt == null || this.alarmAt < Date.now()) await this.setAlarm(Math.max(Date.now(), rd.due));
        return;
      }
      const tr = this.t.play && this.t.play.tricks[this.t.play.tricks.length - 1];
      const pause = this.t.phase === 'auction' ? 650 : (tr && tr.cards.length === 4 ? 1800 : 1000); // robot card 1 s (was 0.7 s, owner 2026-11-20)
      const scale = Number(this.env.ROBOT_DELAY_SCALE ?? 1); // only changed for automated tests
      const due = Date.now() + pause * (scale >= 0 ? scale : 1);
      this.robotDue = { mark, due };
      this.askThink(due);
      await this.setAlarm(due);
    } else {
      this.robotDue = null;
      await this.planAlarm();
    }
  }
  // (round 21) A robot on lead at a trick start late in the play first checks whether to claim (A.robotStep, js/table.js
  // robotClaim: up to ROBOT_CLAIM_NODES solver nodes) and then works out its card (endgame search, rollouts): together
  // they could near the free plan's 10 ms CPU limit for one request (round 21). So the check runs here on its own (since
  // then the worst single alarm measures ~4-5 ms, review r31-roll31): its answer goes to
  // robotClaimNote (the same path the page's DD worker uses), and when it doesn't claim the alarm is set again at once,
  // so the card is worked out in the next alarm, where robotClaim reads the noted answer instead of searching again.
  // The conditions copy robotClaim's (a check it wouldn't make costs CPU but changes nothing: the note is keyed by the
  // position). Only with 8 or fewer tricks left: before that the check is capped at 500 nodes (robotClaimCount).
  // Returns true when this alarm is done (the card is still to come).
  async claimFirst() {
    const t = this.t;
    if (t.local || t.phase !== 'play' || t.claim || t.timeUp || t.undoReq) return false;
    const by = G.controllerOf(t, G.turnSeat(t)), o = G.occupant(t, by);
    if (!o || o.kind !== 'robot') return false;
    if (by !== t.contract.declarer) { const p = G.occupant(t, G.partnerOf(by)); if (!p || p.kind !== 'robot') return false; }
    const tr = t.play.tricks[t.play.tricks.length - 1];
    if (!tr || tr.cards.length < 4) return false;
    const done = G.completedTricks(t.play).length, side = G.sideOf(by);
    if (13 - done > 8 || 13 - done < 2) return false;
    const last = t.robotClaimAt && t.robotClaimAt.b === t.board && t.robotClaimAt.side === side ? t.robotClaimAt.d : -9;
    if (done < last + 2) return false;
    const key = G.robotClaimKey(t, by, G.ROBOT_CLAIM_NODES);
    if (this.claimKey === key) return false; // checked in the alarm before: play now
    let n;
    try { n = G.robotClaimCount(t, by, G.ROBOT_CLAIM_NODES); } catch (e) { console.error(e); return false; }
    G.robotClaimNote({ key, n });
    this.claimKey = key;
    if (n != null) return false; // it claims: robotStep makes the claim with the noted count, in this alarm
    await this.setAlarm(Date.now());
    return true;
  }
  // (round 32) A claim the robots couldn't settle in one search (js/table.js claimVerdict, t.claim.think): one more
  // search of CLAIM_NODES nodes in each alarm (about 3 ms of CPU at most), going on from the work before, until it is
  // settled or CLAIM_STEPS searches (the first one in the claim's own request included) are used; then the robots
  // answer (claimDecide). The count is kept in memory only: after a restart the work starts again (the claim waits a
  // little longer). Returns true when this alarm is done.
  async claimThink() {
    const c = this.t.claim;
    if (!c || !c.think) return false;
    const key = c.by + c.tricks + ':' + G.playKey(this.t);
    if (this.thinkKey !== key) { this.thinkKey = key; this.thinkN = 1; }
    let ok = null;
    try { ok = G.claimThink(this.t); } catch (e) { console.error(e); }
    if (ok === null && ++this.thinkN < G.CLAIM_STEPS) { await this.setAlarm(Date.now()); return true; }
    this.thinkKey = null;
    const done = await this.apply({}, t => G.claimDecide(t));
    if (!done) await this.setAlarm(Date.now() + 2000);
    return true;
  }
  // No robot to move: wake up when the board's time runs out, when a robot should stand in for an away player
  // the table is waiting for (only if someone else is here to play on), or to delete the table once it is idle.
  async planAlarm() {
    const t = this.t, now = Date.now();
    if (!t) return; // closed while a save was under way
    let at = deadline(t);
    const ab = awayBlocking(t), min = x => { if (x != null) at = at == null ? x : Math.min(at, x); };
    if (ab && this.othersHere(ab.id)) min(ab.at);
    min(this.sweepAt()); // a seated player's connection that may have gone silent
    min(hostDue(t, this.here()));
    if (this.here().size) min(freeDue(t)); // between boards at a public table: a long-away player's seat is freed
    if (this.alarmAt === undefined) this.alarmAt = await this.ctx.storage.getAlarm(); // (not known after waking up)
    // An alarm that comes early does no harm (alarm() plans the next one), so it is only moved earlier: no write with every move.
    if (at != null) { at = Math.max(now + 1000, at); if (this.alarmAt == null || this.alarmAt > at || this.alarmAt < now) await this.setAlarm(at); return; }
    // The idle check needs no new write with every move: any alarm already set before the idle time will do,
    // as alarm() works out how long the table has really been idle and sets the next one.
    const idleAt = Math.max(now + 1000, (t.updatedAt || now) + idleLimit(t));
    if (this.alarmAt == null || this.alarmAt > idleAt) await this.setAlarm(idleAt);
  }
  othersHere(uid) {
    return this.ctx.getWebSockets().some(w => { const a = this.att(w); return a && a.uid && a.uid !== uid && w.readyState === 1 && !this.stale(w, a); });
  }
  async setAlarm(at) { await this.ctx.storage.setAlarm(at); this.alarmAt = at; }

  // Friends mode: the double-dummy solver needs more CPU time than the free plan gives this server, so a
  // player's browser works out the robot's card (js/net.js 'think'). That browser gets the robot's view
  // (its own cards and its partner's if it is declarer). If no answer comes in time, the robot plays its heuristic card.
  askThink(due) {
    const t = this.t, th = this.getThink();
    if (th && t && t.phase === 'play' && th.key === G.playKey(t)) return; // already asked about this position (e.g. a chat line arrived)
    this.think = null;
    if (!t || t.phase !== 'play' || !t.private || !G.friendsMode(t)) return; // never hand a robot's cards to a stranger
    const ts = G.turnSeat(t), o = G.occupant(t, G.controllerOf(t, ts));
    // only a table robot's cards: never a person's (a stand-in for an away player, or the robots finishing when time is up)
    if (!o || o.kind !== 'robot') return;
    let view, prefer;
    // (prefer: the heuristic card only; the browser solves the position itself)
    try { view = G.ddView(t, ts); if (!G.ddWorthIt(view)) return; prefer = G.botPlayH(t, ts); } catch (e) { console.error(e); return; }
    // seated players first (they are likely to stay), taking turns so one slow phone isn't always asked
    const seated = new Set(SEATS.map(s => t.seats[s] && t.seats[s].kind === 'human' ? t.seats[s].id : null).filter(Boolean));
    const socks = this.ctx.getWebSockets().filter(w => { const a = this.att(w) || {}; return a.uid && seated.has(a.uid); });
    // (an onlooker only when nobody is seated, and never in a team match: they could pass the cards to the other room)
    let pool = socks.length || t.match ? socks : this.ctx.getWebSockets().filter(w => (this.att(w) || {}).uid);
    // a browser that let two requests in a row run out (a phone asleep, a slow device) is asked again only now and then,
    // so the robots don't wait for it on every card (an answer that comes late but within what thinkWait allows clears
    // its misses, see thought: a slow link alone doesn't get it skipped)
    this.thinkN = (this.thinkN || 0) + 1;
    // (and never a connection that has stopped pinging: a dead one the runtime hasn't noticed yet)
    pool = pool.filter(w => w.readyState === 1 && !this.stale(w));
    const keen = pool.filter(w => ((this.att(w) || {}).miss || 0) < 2);
    if (keen.length || this.thinkN % 8) pool = keen;
    if (!pool.length) return;
    const ws = pool[this.thinkN % pool.length];
    const key = G.playKey(t), a = this.att(ws) || {};
    // an onlooker who is shown a robot's cards may not then sit down during this board (seatBlock); kept with the next move
    if (!seated.has(a.uid)) t.kibSeen = t.board;
    // Only the browser asked may answer: the position (playKey) is public, so the reply must carry this
    // random nonce (sent only to that browser, as part of the key it echoes) and come from the same person.
    const wait = thinkWait(a);
    this.think = { key, nonce: hex(12), uid: a.uid, at: Date.now(), due, wait, done: false, card: null };
    // The request is also kept on that connection (free, unlike storage), so it survives the object hibernating.
    // (pth: the one before, so a late answer to it still measures this browser's answer time)
    try { this.setAtt(ws, { ...a, th: { key, nonce: this.think.nonce, at: this.think.at, due, wait }, pth: a.th ? { key: a.th.key, nonce: a.th.nonce, at: a.th.at, wait: a.th.wait, timed: a.th.timed } : undefined }); } catch (e) { }
    this.sendTo(ws, { type: 'think', key: key + '#' + this.think.nonce, view, prefer });
  }
  // A connection that hasn't pinged (js/net.js pings every 25 s; the reply doesn't wake the table) or said
  // anything for STALE_SOCKET_MS. Background tabs ping less often, so this is generous.
  // A phone that goes to sleep, or a network that drops, often leaves the connection open on this side with nobody
  // behind it; the runtime may not notice for a long time. Such a connection doesn't count as being here (here()),
  // and is closed (dropStale), so the player is marked away and a robot can stand in.
  lastSeen(ws, a = this.att(ws) || {}) {
    let last = Math.max(a.at || 0, a.helloAt || 0, a.seen || 0);
    try { const p = this.ctx.getWebSocketAutoResponseTimestamp(ws); if (p) last = Math.max(last, +p); } catch (e) { }
    return last;
  }
  stale(ws, a) { return Date.now() - this.lastSeen(ws, a) > staleMs; }
  // Close connections that said hello but have gone silent. Returns true if one was a seated player's.
  dropStale() {
    const t = this.t; let seated = false;
    for (const w of this.ctx.getWebSockets()) {
      const a = this.att(w);
      if (!a || !a.uid || w.readyState !== 1 || !this.stale(w, a)) continue;
      try { w.close(1000, 'no ping'); } catch (e) { }
      // it was asked for a robot's card: don't wait THINK_MS for an answer that can't come
      if (a.th && this.think && this.think.nonce === a.th.nonce && !this.think.done) { this.think.done = true; this.think.card = null; }
      if (t && SEATS.some(s => t.seats[s] && t.seats[s].kind === 'human' && t.seats[s].id === a.uid)) seated = true;
    }
    return seated;
  }
  // A seated player who has no live connection but isn't marked away yet.
  unmarkedAway() {
    const t = this.t, here = this.here();
    return SEATS.some(s => { const o = t.seats[s]; return o && o.kind === 'human' && !(t.away && t.away[s]) && !here.has(o.id); });
  }
  // During a board, when the next seated player's connection would count as gone if no ping came (so the
  // alarm can check), only while someone else is here to play on. null if there is nobody to check.
  sweepAt() {
    const t = this.t; if (!t || !live(t)) return null;
    const last = new Map();
    for (const w of this.ctx.getWebSockets()) {
      const a = this.att(w);
      if (a && a.uid && w.readyState === 1) last.set(a.uid, Math.max(last.get(a.uid) || 0, this.lastSeen(w, a)));
    }
    let at = null;
    for (const s of SEATS) {
      const o = t.seats[s];
      if (!o || o.kind !== 'human' || (t.away && t.away[s]) || ![...last.keys()].some(id => id !== o.id)) continue;
      const x = last.has(o.id) ? last.get(o.id) + staleMs + 100 : Date.now();
      if (at == null || x < at) at = x;
    }
    return at;
  }
  // No answer in time: count it against the connection that was asked (see askThink).
  thinkMissed(th) {
    for (const w of this.ctx.getWebSockets()) {
      const a = this.att(w) || {};
      if (a.th && a.th.nonce === th.nonce) try { this.setAtt(w, { ...a, miss: (a.miss || 0) + 1 }); } catch (e) { }
    }
  }
  // The open think request; after the object woke from hibernation it is read back from the connection that was asked.
  getThink() {
    if (this.think !== undefined) return this.think;
    this.think = null;
    for (const w of this.ctx.getWebSockets()) {
      const a = this.att(w) || {};
      if (a.th && a.uid && (!this.think || a.th.at > this.think.at)) this.think = { done: false, card: null, ...a.th, uid: a.uid };
    }
    return this.think;
  }
  thought(m, u, ws) {
    // how long this browser takes to answer (its round trip and its own work), late answers too: sets the next wait
    const req = [u.th, u.pth].find(x => x && typeof m.key === 'string' && m.key === x.key + '#' + x.nonce);
    if (req && !req.timed) {
      const dt = Date.now() - req.at;
      if (dt >= 0 && dt < 60e3) {
        const tt = u.tt != null ? Math.round(0.6 * u.tt + 0.4 * dt) : dt;
        // a late answer from a browser whose answer time now fits the wait: its slow link, not a sleeping phone
        const miss = dt > (req.wait || THINK_MS) && tt * THINK_SLACK + 250 <= THINK_MAX ? 0 : u.miss;
        u = { ...u, tt, miss, [req === u.th ? 'th' : 'pth']: { ...req, timed: true } };
        try { this.setAtt(ws, u); } catch (e) { }
      }
    }
    const th = this.getThink();
    if (!th || th.done || !this.t || u.uid !== th.uid || m.key !== th.key + '#' + th.nonce || G.playKey(this.t) !== th.key) return;
    th.done = true; th.card = typeof m.card === 'string' && m.card.length === 2 ? m.card : null; // legality is checked when it's played
    if (u.th && u.th.nonce === th.nonce) try { this.setAtt(ws, { ...u, miss: 0, th: { ...u.th, done: true, card: th.card } }); } catch (e) { }
    if (Date.now() >= th.due) this.setAlarm(Date.now()).catch(e => console.error(e)); // the robot's pause is over: play now
  }

  async alarm() {
    this.atts = null;
    this.alarmAt = null; // it fired; whatever runs below sets the next one
    if (!this.t) return;
    const d = deadline(this.t);
    // (each duty below that changes the table goes through apply, which plans the next alarm; if the save fails,
    // nothing would, so try again in 2 s)
    const retry = async ok => { if (!ok && this.t) await this.setAlarm(Date.now() + 2000); };
    if (d && Date.now() >= d) {
      await retry(await this.apply({}, t => {
        t.timeUp = true; t.claim = null; t.undoReq = null;
        G.sysMsg(t, `Time's up (${t.boardLimit} minutes). The robots are finishing this board.`);
      }));
      return;
    }
    // connections that went silent: their players are away now (apply marks them), so a stand-in can be planned
    // (unmarkedAway only during a board or with someone here: on an empty idle table after a restart the apply would
    // reset updatedAt and put off deleting the table)
    if (this.dropStale() || ((live(this.t) || this.here().size) && this.unmarkedAway())) { await retry(await this.apply({}, () => { })); return; }
    // a host who has been away long enough hands the job on (passHost, in apply), even if nobody acts
    { const hd = hostDue(this.t, this.here()); if (hd != null && Date.now() >= hd) { await retry(await this.apply({}, () => { })); return; } }
    // public table, between boards: the seat of someone away a long time is freed (freeAway, in apply), if anyone is here
    { const fd = freeDue(this.t); if (fd != null && Date.now() >= fd && this.here().size) { await retry(await this.apply({}, () => { })); return; } }
    const ab = awayBlocking(this.t);
    if (ab && Date.now() >= ab.at && this.othersHere(ab.id)) {
      await retry(await this.apply({}, t => {
        t.subs = { ...(t.subs || {}), [ab.seat]: true };
        G.sysMsg(t, `A robot is playing for ${G.SEAT_NAME[ab.seat]} while ${t.seats[ab.seat].name} is away`);
      }));
      return;
    }
    if (await this.claimThink()) return;
    if (this.robotPending()) {
      const th = this.getThink(), key = this.t.phase === 'play' ? G.playKey(this.t) : null;
      if (th && key && th.key === key && !th.done && Date.now() < th.at + (th.wait || THINK_MS)) { await this.setAlarm(th.at + (th.wait || THINK_MS)); return; } // still thinking
      if (await this.claimFirst()) return; // the robot's claim check alone; its card in the next alarm
      if (th && key && th.key === key && !th.done) this.thinkMissed(th);
      const hint = th && th.done && th.card && th.key === key ? { key, card: th.card } : null;
      const ok = await this.apply({}, t => {
        const ts = G.turnSeat(t), o = G.occupant(t, G.controllerOf(t, ts));
        if (o && o.kind === 'robot') return A.robotStep(t, hint);
        // stand-in for an away player (or, when time is up, for a person or an empty seat): same robot logic, played for that seat
        if (t.phase === 'auction') { const r = G.botCall(t.hands[ts], ts, t.dealer, t.auction, t.vul); return A.call(t, ts, r.call, r.alert, true); }
        const ok = hint && G.legalPlays(t.hands, t.play, t.contract, ts).includes(hint.card);
        return A.card(t, ts, ok ? hint.card : G.botPlay(t, ts));
      });
      this.botFails = ok ? 0 : (this.botFails || 0) + 1;
      if (!ok) await this.setAlarm(Date.now() + (this.botFails < 5 ? 2000 : IDLE_DELETE_MS)); // retry a few times, then leave it to the players
      return;
    }
    const idle = Date.now() - (this.t.updatedAt || 0);
    if (idle >= idleLimit(this.t)) {
      // someone still has it open: look again in an hour (not every minute, which would wake the table all day)
      if (this.ctx.getWebSockets().length) { await this.setAlarm(Date.now() + 3600e3); return; }
      await this.shutdown(this.t.board ? 'This table was closed after three days without play.' : 'This table was closed as nobody started playing.');
      return;
    }
    await this.planAlarm(); // (a deadline or a stand-in still to come, or the idle check)
  }

  // ----- what each person may see -----
  viewFor(uid) {
    const t = this.t;
    G.setMe({ id: uid });
    // (round 36) A shallow copy: only what changes below is copied (hands, the auction's alerts); the rest is shared with
    // t and only turned into JSON. A deep copy per role (chat included, ~0.1 ms each) was most of a broadcast's CPU.
    const { history, seed, ...v } = t; // the seed would reveal every deal of a team match
    if (v.hands) v.hands = { ...v.hands };
    const seated = SEATS.some(s => t.seats[s] && t.seats[s].kind === 'human' && t.seats[s].id === uid);
    // Someone who stood up (or was removed) during this board still only sees what their seat could see,
    // so they can't stand up, look at all four hands, and sit back down.
    const leftSeat = !seated && live(t) && t.left && Object.hasOwn(t.left, uid) ? t.left[uid] : null;
    const asSeen = leftSeat ? { ...t, seats: { ...t.seats, [leftSeat]: { kind: 'human', id: uid, name: '' } } } : t;
    const onlooker = !seated && !leftSeat;
    const otherHas = b => this.other.some(h => h.board === b);
    // In a team match an onlooker only sees a board once both rooms have played it (also once it is over here).
    const hideBoard = !!(t.match && onlooker && t.board && !otherHas(t.board));
    if (hideBoard) {
      v.phase = 'auction'; v.auction = []; v.contract = null; v.play = { tricks: [] }; v.claim = null; v.undoReq = null; v.masked = true;
    }
    const viewer = leftSeat || G.mySeat(t);
    if (live(t) && viewer) v.auction = v.auction.map(a => {
      const robot = a.robot ?? (t.seats[a.by]?.kind === 'robot' || !!t.subs?.[a.by]);
      if (robot || G.partnerOf(a.by) !== viewer || !('alert' in a)) return a;
      const { alert, ...b } = a; return b;
    });
    if (v.hands) {
      for (const s of SEATS) {
        if (!hideBoard && G.canSee(asSeen, s)) continue;
        if (hideBoard) { v.hands[s] = Array.from({ length: 13 }, (_, i) => '?' + i); continue; }
        // Keep the cards already played (they're public) and replace the rest with blanks.
        const played = [];
        t.play.tricks.forEach(tr => tr.cards.forEach(pc => { if (pc.seat === s) played.push(pc.card); }));
        const left = (t.phase === 'play' || t.phase === 'done') ? G.remainingHand(t.hands, t.play, s).length : t.hands[s].length;
        v.hands[s] = played.concat(Array.from({ length: left }, (_, i) => '?' + i));
      }
    }
    if (!onlooker) v.chat = v.chat.filter(m => !m.kib);
    else if (t.match) v.chat = v.chat.filter(m => !m.res); // onlookers get the result once both rooms have played (announceBoth)
    // nor the players' talk and the claims during a board the other room hasn't played (only other onlookers' lines)
    if (hideBoard) v.chat = v.chat.filter(m => m.kib || m.ts < t.boardStart);
    if (t.host !== uid) delete v.requests; // only the host sees who asked for a seat
    // finished boards this viewer may see: in a team match, onlookers only get boards both rooms have played
    const hist = t.match && onlooker ? history.filter(h => otherHas(h.board)) : history;
    let other = null;
    if (t.match) { const mine = new Set(history.map(h => h.board)); other = this.other.filter(h => mine.has(h.board)); } // never show a board you haven't played yet
    return { v, hist, other };
  }

  // Everyone with the same role sees the same table, so views are worked out per role, not per person.
  roleOf(uid) {
    const t = this.t;
    const seat = SEATS.find(s => t.seats[s] && t.seats[s].kind === 'human' && t.seats[s].id === uid);
    const left = !seat && live(t) && t.left && Object.hasOwn(t.left, uid) ? t.left[uid] : null;
    return (seat ? 'seat:' + seat : left ? 'left:' + left : 'onlooker') + (t.host === uid ? ':host' : '');
  }

  sendTo(ws, msg) { try { ws.send(JSON.stringify(msg)); } catch (e) { } }
  // An error for a flood or an oversized message: at most one a second per connection, so a flood of
  // messages doesn't turn into a flood of replies.
  complain(ws, msg) {
    const a = this.att(ws) || {}, k = 'e:' + (a.sid || ''), now = Date.now();
    this.errAt = this.errAt || new Map();
    if (now - (this.errAt.get(k) || 0) < 1000) return;
    if (this.errAt.size > 500) this.errAt.clear();
    this.errAt.set(k, now);
    this.sendTo(ws, { type: 'error', msg });
  }

  broadcast(exclude) {
    if (!this.t) return;
    const sockets = this.ctx.getWebSockets().filter(ws => ws !== exclude);
    const seated = new Set(SEATS.map(s => this.t.seats[s]).filter(o => o && o.kind === 'human').map(o => o.id));
    const viewers = new Set();
    const atts = sockets.map(ws => this.att(ws));
    for (const a of atts) if (a && a.uid && !seated.has(a.uid)) viewers.add(a.uid);
    // Each message carries the live board. Finished boards (which only ever get added) are sent
    // once per connection, so messages stay small however long the session runs.
    const cache = new Map(), roles = new Map(), now = Date.now();
    sockets.forEach((ws, i) => {
      const a = atts[i];
      if (!a || !a.uid) return;
      let role = roles.get(a.uid);
      if (!role) roles.set(a.uid, role = this.roleOf(a.uid));
      if (!cache.has(role)) {
        const { v, hist, other } = this.viewFor(a.uid), chat = v.chat; delete v.chat;
        cache.set(role, { head: JSON.stringify({ type: 'state', t: v, watchers: viewers.size, now }).slice(0, -1), chat, hist, other, hj: new Map(), oj: null, cj: new Map() });
      }
      const c = cache.get(role), H = c.hist;
      const cl = a.cl || 0;
      if (!c.cj.has(cl)) c.cj.set(cl, JSON.stringify(c.chat.filter(m => !m.n || m.n > cl)));
      let extra = `,"chat":${c.cj.get(cl)},"chatFull":${cl ? 'false' : 'true'}`;
      const lastN = c.chat.length ? (c.chat[c.chat.length - 1].n || 0) : cl;
      const hl = a.hl || 0, hb = H.length ? H[H.length - 1].board : 0;
      const histChanged = hl !== H.length || (a.hb ?? 0) !== hb;
      if (histChanged) {
        // send only the new boards if this connection's copy still lines up; otherwise resend them all
        const from = hl && hl <= H.length && H[hl - 1].board === a.hb ? hl : 0;
        // (the JSON of the boards is worked out once per role and starting board, not per connection: it can be ~200 KB)
        if (!c.hj.has(from)) c.hj.set(from, JSON.stringify(H.slice(from)));
        extra += `,"histFrom":${from},"hist":${c.hj.get(from)}`;
      }
      const ov = c.other, ob = ov && ov.length ? ov[ov.length - 1].board : 0;
      const otherChanged = !!ov && ((a.ol || 0) !== ov.length || (a.ob ?? 0) !== ob);
      if (otherChanged) extra += `,"other":${c.oj ??= JSON.stringify(ov)}`;
      try {
        ws.send(c.head + extra + '}');
        if (histChanged || otherChanged || lastN !== cl) this.setAtt(ws, { ...a, hl: H.length, hb, ol: ov ? ov.length : 0, ob, cl: lastN });
      } catch (e) { }
    });
  }

  reportLobby() {
    const t = this.t; if (!t || t.private) return;
    const seats = {};
    for (const s of SEATS) { const o = t.seats[s]; seats[s] = o ? (o.kind === 'robot' ? { kind: 'robot' } : { kind: 'human', name: o.name }) : null; }
    // people: how many are at the table now (seated or watching), so the list can show which tables are alive
    const summary = { code: t.id, name: t.name, phase: t.phase, board: t.board, match: !!t.match, seats, people: this.here().size, locked: !!t.locked, boardLimit: t.boardLimit || 0 };
    const key = JSON.stringify(summary);
    // Only tell the lobby when something it shows has changed, plus a refresh every 10 minutes.
    if (key === this.lobbyKey && Date.now() - (this.lobbyAt || 0) < 600e3) return;
    this.lobbyKey = key; this.lobbyAt = Date.now();
    lobbyStub(this.env).update({ ...summary, updatedAt: t.updatedAt }).catch(e => console.error(e));
  }
}

