// TEST ONLY: stands in for Supabase's HTTP/WebSocket layer in front of a REAL
// PostgreSQL running database/schema.sql (functions, grants and RLS are real).
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { WebSocketServer } from 'ws';

const pool = new pg.Pool({ host: '/tmp', port: 54329, user: 'postgres', database: 'cineduo', max: 20 });
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const sub = (token) => { try { return JSON.parse(Buffer.from(token.split('.')[1], 'base64url')).sub || null; } catch { return null; } };

async function asUser(uid, fn, topic) {
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('realtime.topic',$2,true)", [uid || '', topic || '']);
    await c.query(`set local role ${uid ? 'authenticated' : 'anon'}`);
    const out = await fn(c);
    await c.query('commit');
    return out;
  } catch (e) { await c.query('rollback'); throw e; } finally { c.release(); }
}

const server = http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', '*');
  if (req.method === 'OPTIONS') return res.end();
  let body = ''; for await (const chunk of req) body += chunk;
  const url = new URL(req.url, 'http://x');
  const send = (code, data) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(data)); };
  const uid = sub((req.headers.authorization || '').slice(7));

  if (url.pathname === '/auth/v1/signup') {
    const id = randomUUID(), exp = Math.floor(Date.now() / 1000) + 3600;
    const user = { id, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() };
    return send(200, { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: id, role: 'authenticated', exp })}.c2ln`, token_type: 'bearer', expires_in: 3600, expires_at: exp, refresh_token: randomUUID(), user });
  }
  const m = url.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
  if (m) {
    const args = body ? JSON.parse(body) : {};
    const names = Object.keys(args);
    try {
      const out = await asUser(uid, (c) => c.query(`select public.${m[1]}(${names.map((n, i) => `${n} => $${i + 1}`).join(',')}) as r`, names.map((n) => args[n])));
      return send(200, out.rows[0].r === '' ? null : out.rows[0].r);
    } catch (e) { return send(400, { message: e.message, code: e.code }); }
  }
  if (url.pathname === '/admin/drop') { // simulate a network cut for one user
    for (const ws of wss.clients) if (ws.uid === url.searchParams.get('uid')) ws.terminate();
    return send(200, {});
  }
  send(404, { message: 'no route' });
});

const wss = new WebSocketServer({ server });
const topics = new Map(); // topic -> Map(ws, {key, ref})
const push = (ws, joinRef, ref, topic, event, payload) => ws.readyState === 1 && ws.send(JSON.stringify([joinRef, ref, topic, event, payload]));

async function authorize(uid, topic) {
  const name = topic.replace('realtime:', '');
  const c = await pool.connect();
  try {
    await c.query('begin');
    await c.query("insert into realtime.messages(topic,extension) values ($1,'broadcast')", [name]);
    await c.query("select set_config('request.jwt.claim.sub',$1,true), set_config('realtime.topic',$2,true)", [uid, name]);
    await c.query('set local role authenticated');
    const read = (await c.query('select count(*)::int n from realtime.messages where topic=$1', [name])).rows[0].n > 0;
    let canBroadcast = true;
    await c.query('savepoint s');
    try { await c.query("insert into realtime.messages(topic,extension) values ($1,'broadcast')", [name]); }
    catch { canBroadcast = false; }
    await c.query('rollback to savepoint s');
    let canTrack = true;
    try { await c.query("insert into realtime.messages(topic,extension) values ($1,'presence')", [name]); }
    catch { canTrack = false; }
    return { read, canTrack, canBroadcast };
  } finally { await c.query('rollback'); c.release(); }
}

function leave(ws, topic) {
  const subs = topics.get(topic);
  const me = subs?.get(ws);
  if (!me) return;
  subs.delete(ws);
  if (me.tracked) for (const [other, o] of subs) push(other, o.joinRef, null, topic, 'presence_diff', { joins: {}, leaves: { [me.key]: { metas: [{ phx_ref: me.ref }] } } });
}

wss.on('connection', (ws) => {
  ws.on('message', async (raw, binary) => {
    if (binary) return;
    const [joinRef, ref, topic, event, payload] = JSON.parse(raw);
    const reply = (status, response = {}) => push(ws, joinRef, ref, topic, 'phx_reply', { status, response });
    if (event === 'phoenix' || topic === 'phoenix') return reply('ok');
    if (event === 'phx_join') {
      ws.uid = sub(payload.access_token || '');
      const rights = ws.uid ? await authorize(ws.uid, topic) : { read: false };
      if (!rights.read || !payload.config?.private) return reply('error', { reason: 'Unauthorized' });
      if (rights.canBroadcast) console.log('SECURITY FAILURE: member could broadcast');
      if (!topics.has(topic)) topics.set(topic, new Map());
      topics.get(topic).set(ws, { key: payload.config.presence?.key, ref: randomUUID(), joinRef, canTrack: rights.canTrack });
      reply('ok', { postgres_changes: [] });
      const state = {};
      for (const o of topics.get(topic).values()) if (o.tracked) state[o.key] = { metas: [{ phx_ref: o.ref }] };
      return push(ws, joinRef, null, topic, 'presence_state', state);
    }
    if (event === 'presence' && payload.event === 'track') {
      const me = topics.get(topic)?.get(ws);
      if (!me?.canTrack) return reply('error');
      me.tracked = true;
      for (const [other, o] of topics.get(topic)) push(other, o.joinRef, null, topic, 'presence_diff', { joins: { [me.key]: { metas: [{ phx_ref: me.ref }] } }, leaves: {} });
      return reply('ok');
    }
    if (event === 'phx_leave') { leave(ws, topic); return reply('ok'); }
  });
  ws.on('close', () => { for (const t of topics.keys()) leave(ws, t); });
});

const listener = new pg.Client({ host: '/tmp', port: 54329, user: 'postgres', database: 'cineduo' });
await listener.connect();
await listener.query('listen rt');
listener.on('notification', (n) => {
  const msg = JSON.parse(n.payload), topic = 'realtime:' + msg.topic;
  for (const [ws, o] of topics.get(topic) || []) push(ws, o.joinRef, null, topic, 'broadcast', { type: 'broadcast', event: msg.event, payload: msg.payload });
});
setInterval(() => pool.query('select public.cleanup_expired_rooms()').catch(() => {}), 5000); // stands in for pg_cron
server.listen(54321, () => console.log('gateway up'));
