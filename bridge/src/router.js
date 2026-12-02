// The HTTP entry point (the Worker's fetch): the origin check and CORS headers for /api/, the routes that open
// tables, list them, pass a table's WebSocket to its TableRoom, the daily route (daily.js) and the owner's purge;
// anything else is a static file from the assets.
import * as G from './game.js';
import { json, readJson, cleanName, idFromSecret, tableStub, lobbyStub, ipGroup, hex } from './util.js';
import { CREATE_PER_HOUR } from './lobby.js';
import { dailyRoute } from './daily.js';

// The web page lives on GitHub Pages, so browsers on these origins may call this server.
const ALLOWED_ORIGINS = ['https://sundogx.github.io', 'http://localhost:8787', 'http://127.0.0.1:8787'];
const corsHeaders = origin => ({
  'access-control-allow-origin': origin,
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type',
  'access-control-max-age': '86400',
  'vary': 'origin',
});

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    if (!url.pathname.startsWith('/api/')) return handle(req, env);
    // Pages on other websites must not be able to use this server.
    if (origin && origin !== url.origin && !ALLOWED_ORIGINS.includes(origin)) return new Response('Forbidden', { status: 403 });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: origin ? corsHeaders(origin) : {} });
    const res = await handle(req, env);
    if (!origin || res.status === 101) return res;
    const out = new Response(res.body, res);
    for (const [k, v] of Object.entries(corsHeaders(origin))) out.headers.set(k, v);
    return out;
  },
};

// The last answer to GET /api/tables in this isolate: { at, body }. Kept as long as the lobby itself used to cache
// its list, so a change still shows within 3 seconds (tests/online.test.mjs waits 3.5 s).
let listCache = null;
const LIST_CACHE_MS = 3000;

const handle = async (req, env) => {
  const url = new URL(req.url);
  const path = url.pathname;

  // Site owner only: close tables by Durable Object id or table code (needs the ADMIN_TOKEN secret, set with
  // `npx wrangler secret put ADMIN_TOKEN`; without it this route doesn't exist). Body: { ids: [...], codes: [...], lobby: true }.
  if (path === '/api/admin/purge' && req.method === 'POST') {
    const tok = env.ADMIN_TOKEN, got = (req.headers.get('authorization') || '').replace(/^Bearer /, '');
    if (!tok || got.length !== tok.length || got !== tok) return new Response('Not found', { status: 404 });
    const body = await readJson(req, 64000);
    if (!body || typeof body !== 'object' || (body.ids != null && !Array.isArray(body.ids)) || (body.codes != null && !Array.isArray(body.codes))) return json({ error: 'bad request' }, 400);
    const why = 'The site owner closed this table.';
    // (idFromString throws on a malformed id: that counts as one failure, not a crash of the whole request)
    const jobs = [...(body.ids || []).slice(0, 200).map(id => () => env.TABLE.get(env.TABLE.idFromString(String(id)))),
      ...(body.codes || []).slice(0, 200).map(c => () => tableStub(env, String(c)))];
    const res = await Promise.allSettled(jobs.map(async j => j().purge(why)));
    if (body.lobby) { await lobbyStub(env).clear(); listCache = null; }
    return json({ closed: res.filter(r => r.status === 'fulfilled').length, failed: res.filter(r => r.status === 'rejected').length });
  }

  if (path === '/api/tables' && req.method === 'GET') {
    // Every open home page asks for this list every half minute: an answer is kept in this isolate's memory for
    // LIST_CACHE_MS, so most asks don't wake the lobby (the Cache API doesn't work on workers.dev).
    const now = Date.now();
    if (!listCache || now - listCache.at >= LIST_CACHE_MS || now < listCache.at) listCache = { at: now, body: JSON.stringify({ tables: await lobbyStub(env).list() }) };
    return new Response(listCache.body, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
  }

  if (path === '/api/tables' && req.method === 'POST') {
    listCache = null; // whoever opens a table sees it in the list at once (from this isolate)
    const body = await readJson(req);
    if (!body || typeof body !== 'object') return json({ error: 'Could not open the table: the request was not understood. Reload the page and try again.' }, 400);
    const secret = String(body.secret || '');
    const name = cleanName(body.name);
    if (secret.length < 16 || !name) return json({ error: 'Enter your name first, then open the table.' }, 400); // checked first: a bad request doesn't use up the hourly allowance
    const ip = req.headers.get('cf-connecting-ip') || 'local';
    const wait = await lobbyStub(env).allowCreate(ipGroup(ip)); // seconds until another table may be opened (0: now)
    if (wait) {
      const min = Math.max(1, Math.ceil(wait / 60));
      const res = json({ error: `You have opened ${CREATE_PER_HOUR} tables in the last hour, the most from one address. You can open another in ${min} minute${min === 1 ? '' : 's'}, or join a table with its code now.`, retryAfter: wait }, 429);
      res.headers.set('retry-after', String(wait));
      return res;
    }
    const uid = await idFromSecret(secret);
    const tableName = String(body.tableName || '').trim().slice(0, 30);
    const priv = !!body.priv;
    G.setMe({ id: uid, name });

    // Pick unused codes; a fresh Durable Object refuses init() only if the code is taken.
    const make = async (build) => {
      for (let i = 0; i < 8; i++) {
        const t = build();
        if (await tableStub(env, t.id).init(t)) return t;
      }
      throw new Error('no free code');
    };

    if (body.match) {
      const seed = 'm' + hex(16);
      const closedCode = G.rid(5), openCode = G.rid(5);
      const base = tableName || 'Team match';
      const closed = G.newTable({ name: base + ', Closed room', priv });
      const open = G.newTable({ name: base + ', Open room', priv });
      closed.id = closedCode; open.id = openCode;
      closed.kibSee = open.kibSee = false; // onlookers could pass on hands the other room is about to play
      closed.seed = open.seed = seed;
      open.match = { id: open.id, room: 'Open', otherCode: closed.id };
      closed.match = { id: open.id, room: 'Closed', otherCode: open.id };
      open.seats.S = { kind: 'human', id: uid, name };
      G.sysMsg(open, `${name} opened the match. The Closed room code is ${closed.id}.`);
      G.sysMsg(closed, `Match opened by ${name}. The Open room code is ${open.id}.`);
      const clash = () => json({ error: 'Could not open the table (its code was taken). Please try again.' }, 503);
      if (!(await tableStub(env, closed.id).init(closed))) return clash();
      if (!(await tableStub(env, open.id).init(open))) { // don't leave the Closed room open on its own
        await tableStub(env, closed.id).closeBy(uid).catch(e => console.error(e));
        return clash();
      }
      return json({ code: open.id });
    }

    let t;
    try { t = await make(() => {
      const t = G.newTable({ name: tableName, priv });
      t.host = t.createdBy = uid; // (G's current person may have changed during the await of an earlier try)
      t.seats.S = { kind: 'human', id: uid, name };
      G.sysMsg(t, `${name} opened the table`);
      return t;
    }); } catch (e) { console.error(e); return json({ error: 'Could not open the table. Please try again.' }, 503); }
    return json({ code: t.id });
  }

  const m = path.match(/^\/api\/table\/([A-Z]{5})\/ws$/);
  if (m) {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    return tableStub(env, m[1]).fetch(req);
  }

  /* feature: daily */
  if (path === '/api/daily' || path.startsWith('/api/daily/')) {
    try { return await dailyRoute(req, env, path); } catch (e) { console.error(e); return json({ error: 'server error' }, 500); }
  }

  if (path.startsWith('/api/')) return json({ error: 'not found' }, 404);
  // Anything else is a page or file; the static assets in /public answer those.
  return env.ASSETS ? env.ASSETS.fetch(req) : new Response('Not found', { status: 404 });
};
