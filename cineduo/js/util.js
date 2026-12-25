// Pure helpers (no DOM), unit-tested with `node --test`.

const ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YT_HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com', 'www.youtube-nocookie.com']);

export function parseYouTubeId(input) {
  let url;
  try {
    const text = String(input || '').trim();
    url = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
  } catch { return null; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0];
  else if (YT_HOSTS.has(host)) {
    if (parts[0] === 'watch') id = url.searchParams.get('v');
    else if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) id = parts[1];
  }
  return id && ID_RE.test(id) ? id : null;
}

// Accepts a full invitation link or a bare room code.
export function parseInvite(input) {
  const text = String(input || '').trim();
  const match = text.match(/#\/room\/([a-f0-9]{32})(?![a-f0-9])/i) || text.match(/^([a-f0-9]{32})$/i);
  return match ? match[1].toLowerCase() : null;
}

export const NICKNAME_RE = /^[\p{L}\p{N} _.'-]{2,24}$/u;
export const cleanNickname = (v) => String(v || '').replace(/\s+/g, ' ').trim();

// Where the shared timeline is at `serverNow` (milliseconds).
export function timelinePosition(state, serverNow, duration = 0) {
  let t = state.position;
  if (state.status === 'playing') t += Math.max(0, serverNow - state.updated_at) / 1000;
  if (duration > 0) t = Math.min(t, duration);
  return Math.max(0, t);
}

export function formatTime(seconds) {
  const s = Math.max(0, Math.floor(seconds || 0));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`;
}

// crypto.randomUUID needs a secure context; this also works over plain http on a LAN.
export function uuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
