import test from 'node:test';
import assert from 'node:assert/strict';
import video from '../api/video.js';
import config from '../api/config.js';

const call = async (handler, query) => {
  let code, body;
  const res = { setHeader() {}, status(c) { code = c; return res; }, json(b) { body = b; } };
  await handler({ query }, res);
  return { code, body };
};
const youtube = (status, data) => { globalThis.fetch = async () => new Response(JSON.stringify(data || {}), { status }); };

test('video check follows the YouTube oEmbed answer', async () => {
  youtube(200, { title: 'Film' });
  assert.deepEqual((await call(video, { id: 'dQw4w9WgXcQ' })).body, { ok: true, title: 'Film' });
  for (const [status, reason] of [[401, 'not_embeddable'], [403, 'not_embeddable'], [404, 'not_found'], [500, 'unavailable']]) {
    youtube(status);
    assert.equal((await call(video, { id: 'dQw4w9WgXcQ' })).body.reason, reason);
  }
  assert.equal((await call(video, { id: '../x' })).code, 400);
});

test('config only exposes the public settings', async () => {
  process.env.SUPABASE_URL = 'https://x.supabase.co/';
  process.env.SUPABASE_ANON_KEY = 'public';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'secret';
  assert.deepEqual((await call(config)).body, { supabaseUrl: 'https://x.supabase.co', supabaseAnonKey: 'public' });
});
