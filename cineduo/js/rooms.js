// Home, room creation and public directory.
import { el, toast } from './dom.js';
import { applyI18n, errorText, t } from './i18n.js';
import { ensureSession, rpc } from './supabase.js';
import { cleanNickname, NICKNAME_RE, parseInvite, parseYouTubeId } from './util.js';

export const savedNickname = () => { try { return localStorage.getItem('cineduo.nickname') || ''; } catch { return ''; } };
export const saveNickname = (v) => { try { localStorage.setItem('cineduo.nickname', v); } catch { /* storage blocked */ } };

export function homeView(view) {
  const input = el('input', { id: 'invite', autocomplete: 'off', 'data-i18n-placeholder': 'home.joinPlaceholder', 'data-i18n-label': 'home.join' });
  const form = el('form', { class: 'joinbar', onsubmit: (e) => {
    e.preventDefault();
    const code = parseInvite(input.value);
    if (!code) return toast(t('home.badInvite'));
    location.hash = `#/room/${code}`;
  } }, input, el('button', { class: 'primary', type: 'submit', 'data-i18n': 'home.joinButton' }));

  view.append(el('section', { class: 'hero' },
    el('h1', { 'data-i18n': 'home.title' }),
    el('p', { class: 'muted', 'data-i18n': 'home.tagline' }),
    el('h2', { 'data-i18n': 'home.join' }),
    form,
    el('div', { class: 'actions' },
      el('a', { class: 'button primary', href: '#/create', 'data-i18n': 'nav.create' }),
      el('a', { class: 'button', href: '#/explore', 'data-i18n': 'nav.explore' }))));
}

async function checkVideo(id) {
  const res = await fetch(`/api/video?id=${encodeURIComponent(id)}`);
  const body = await res.json().catch(() => ({}));
  if (!body.ok) throw Object.assign(new Error('video'), { code: body.reason || 'unavailable' });
  return body.title;
}

const field = (key, control) => el('label', { class: 'field' }, el('span', { 'data-i18n': key }), control);

export function createView(view) {
  const url = el('input', { name: 'url', type: 'text', inputmode: 'url', required: true, placeholder: 'https://www.youtube.com/watch?v=…' });
  const nick = el('input', { name: 'nickname', required: true, maxlength: 24, value: savedNickname() });
  const name = el('input', { name: 'name', maxlength: 60 });
  const radio = (value, key, checked) => el('label', { class: 'choice' },
    el('input', { type: 'radio', name: 'visibility', value, checked }), el('span', { 'data-i18n': key }));
  const submit = el('button', { class: 'primary', type: 'submit', 'data-i18n': 'create.submit' });
  const error = el('p', { class: 'error', role: 'alert' });

  const form = el('form', { class: 'card form', novalidate: true },
    el('h1', { 'data-i18n': 'create.title' }),
    field('create.url', url), field('create.nickname', nick), field('create.name', name),
    el('fieldset', {}, el('legend', { 'data-i18n': 'create.visibility' }),
      radio('public', 'create.public', true), radio('private', 'create.private', false)),
    error, submit);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    error.textContent = '';
    const videoId = parseYouTubeId(url.value);
    const nickname = cleanNickname(nick.value);
    if (!videoId) return (error.textContent = errorText('INVALID_URL'));
    if (!NICKNAME_RE.test(nickname)) return (error.textContent = errorText('INVALID_NICKNAME'));
    submit.disabled = true;
    submit.textContent = t('create.checking');
    try {
      const title = await checkVideo(videoId);
      await ensureSession();
      const { room_code: code } = await rpc('create_room', {
        p_video_id: videoId, p_nickname: nickname,
        p_visibility: new FormData(form).get('visibility'),
        p_name: name.value, p_title: title,
      });
      saveNickname(nickname);
      location.hash = `#/room/${code}`;
    } catch (e) {
      error.textContent = errorText(e.code);
      submit.disabled = false;
      submit.textContent = t('create.submit');
    }
  });
  view.append(form);
}

export function exploreView(view) {
  const search = el('input', { type: 'search', maxlength: 100, 'data-i18n-placeholder': 'explore.search', 'data-i18n-label': 'explore.search' });
  const filter = el('select', {}, ...['all', 'playing', 'paused'].map((v) => el('option', { value: v, 'data-i18n': `explore.${v}` })));
  const grid = el('div', { class: 'grid' });
  const empty = el('p', { class: 'muted', hidden: true, 'data-i18n': 'explore.empty' });
  view.append(el('section', { class: 'explore' },
    el('h1', { 'data-i18n': 'explore.title' }),
    el('div', { class: 'filters' }, search, filter), empty, grid));

  let alive = true, request = 0, debounce;
  async function refresh() {
    const mine = ++request;
    try {
      const rooms = await rpc('list_public_rooms', { p_search: search.value, p_status: filter.value });
      if (!alive || mine !== request) return;
      grid.replaceChildren(...rooms.map(card));
      empty.hidden = rooms.length > 0;
      applyI18n(grid);
    } catch (e) {
      if (alive) toast(errorText(e.code));
    }
  }
  const card = (r) => el('article', { class: 'card room-card' },
    el('img', { src: `https://i.ytimg.com/vi/${r.video_id}/mqdefault.jpg`, alt: '', loading: 'lazy' }),
    el('h2', { text: r.name }),
    r.video_title ? el('p', { text: r.video_title }) : el('p', { class: 'muted', 'data-i18n': 'explore.untitled' }),
    el('p', { class: 'muted', 'data-i18n': 'explore.by', 'data-vars': JSON.stringify({ name: r.creator_nickname }) }),
    el('p', { class: 'meta' },
      el('span', { class: `badge ${r.playback_status}`, 'data-i18n': `explore.${r.playback_status}` }),
      el('span', { 'data-i18n': 'explore.viewers', 'data-vars': JSON.stringify({ n: r.viewers }) })),
    el('a', { class: 'button primary', href: `#/room/${r.room_code}`, 'data-i18n': 'home.joinButton' }));

  search.addEventListener('input', () => { clearTimeout(debounce); debounce = setTimeout(refresh, 300); });
  filter.addEventListener('change', refresh);
  refresh();
  const timer = setInterval(() => { if (!document.hidden) refresh(); }, 5000);
  return () => { alive = false; clearInterval(timer); clearTimeout(debounce); };
}
