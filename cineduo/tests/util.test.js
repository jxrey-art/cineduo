import test from 'node:test';
import assert from 'node:assert/strict';
import { formatTime, NICKNAME_RE, parseInvite, parseYouTubeId, timelinePosition, uuid } from '../js/util.js';

test('accepts the usual YouTube link formats', () => {
  for (const url of [
    'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'youtu.be/dQw4w9WgXcQ?t=4',
    'https://m.youtube.com/watch?list=x&v=dQw4w9WgXcQ', 'https://www.youtube.com/shorts/dQw4w9WgXcQ',
    'https://www.youtube.com/live/dQw4w9WgXcQ', 'https://www.youtube.com/embed/dQw4w9WgXcQ',
  ]) assert.equal(parseYouTubeId(url), 'dQw4w9WgXcQ', url);
});

test('rejects other links', () => {
  for (const url of ['', 'hello', 'https://vimeo.com/123', 'https://youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
    'https://www.youtube.com/watch?v=short', 'https://www.youtube.com/@channel', 'javascript:alert(1)'])
    assert.equal(parseYouTubeId(url), null, url);
});

test('invitation links', () => {
  const code = 'a'.repeat(32);
  assert.equal(parseInvite(`https://x.app/#/room/${code}`), code);
  assert.equal(parseInvite(code.toUpperCase()), code);
  assert.equal(parseInvite('https://x.app/#/room/abc'), null);
  assert.equal(parseInvite(`https://x.app/#/room/${code}f`), null);
});

test('timeline, time format, nickname, uuid', () => {
  const playing = { status: 'playing', position: 10, updated_at: 1000 };
  assert.equal(timelinePosition(playing, 6000), 15);
  assert.equal(timelinePosition(playing, 6000, 12), 12);
  assert.equal(timelinePosition({ ...playing, status: 'paused' }, 6000), 10);
  assert.equal(formatTime(3725), '1:02:05');
  assert.ok(NICKNAME_RE.test('Zoé_75') && !NICKNAME_RE.test('<b>') && !NICKNAME_RE.test('a'));
  assert.match(uuid(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});
