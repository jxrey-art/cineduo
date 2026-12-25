// The room screen: player, shared controls, members, invitation and chat.
import { createChat } from './chat.js';
import { el, toast } from './dom.js';
import { applyI18n, errorText, t } from './i18n.js';
import { createPlayer, STATE } from './player.js';
import { connectRoom } from './presence.js';
import { saveNickname, savedNickname } from './rooms.js';
import { ensureSession, rpc, rpcOnExit } from './supabase.js';
import { SyncEngine } from './sync.js';
import { cleanNickname, formatTime, NICKNAME_RE } from './util.js';

function goneView(view) {
  view.replaceChildren(el('section', { class: 'card form' },
    el('h1', { 'data-i18n': 'gone.title' }),
    el('p', { class: 'muted', 'data-i18n': 'gone.text' }),
    el('a', { class: 'button primary', href: '#/', 'data-i18n': 'gone.home' })));
  applyI18n(view);
}

// Asks for a nickname unless this guest already belongs to the room.
function askNickname(view, code, preview, signal) {
  return new Promise((resolve) => {
    const input = el('input', { name: 'nickname', maxlength: 24, required: true, value: savedNickname() });
    const error = el('p', { class: 'error', role: 'alert' });
    const submit = el('button', { class: 'primary', type: 'submit', 'data-i18n': 'join.submit' });
    const form = el('form', { class: 'card form', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const nickname = cleanNickname(input.value);
      if (!NICKNAME_RE.test(nickname)) return (error.textContent = errorText('INVALID_NICKNAME'));
      submit.disabled = true;
      try {
        const data = await rpc('join_room', { p_code: code, p_nickname: nickname });
        saveNickname(nickname);
        resolve(data);
      } catch (err) {
        if (err.code === 'ROOM_NOT_FOUND') return goneView(view);
        error.textContent = errorText(err.code);
        submit.disabled = false;
      }
    } },
    el('h1', { 'data-i18n': 'join.title' }),
    el('p', { class: 'room-title', text: preview.name }),
    preview.video_title ? el('p', { class: 'muted', text: preview.video_title }) : null,
    el('label', { class: 'field' }, el('span', { 'data-i18n': 'create.nickname' }), input),
    error, submit);
    if (signal.closed) return;
    view.replaceChildren(form);
    applyI18n(view);
    input.focus();
  });
}

export function roomView(view, code) {
  const signal = { closed: false };
  let cleanup = () => {};

  (async () => {
    let data;
    try {
      await ensureSession();
      const preview = await rpc('room_preview', { p_code: code });
      if (signal.closed) return;
      data = preview.my_nickname
        ? await rpc('join_room', { p_code: code, p_nickname: preview.my_nickname })
        : await askNickname(view, code, preview, signal);
    } catch (e) {
      if (signal.closed) return;
      if (e.code === 'ROOM_NOT_FOUND') return goneView(view);
      return toast(errorText(e.code));
    }
    if (signal.closed) return rpc('leave_room', { p_room: data.room.id }).catch(() => {});
    cleanup = enter(view, data);
  })();

  return () => { signal.closed = true; cleanup(); };
}

function enter(view, data) {
  const { room, me } = data;
  const roomArgs = { p_room: room.id };
  let closed = false, disconnect = () => {}, members = data.members, online = new Set(), player = null;

  // ---- layout --------------------------------------------------------------
  const mount = el('div');
  const notice = el('p', { class: 'error player-error', hidden: true, role: 'alert' });
  const frame = el('div', { class: 'frame' }, mount);
  const icon = (label, text, onclick, cls = '') => el('button', { type: 'button', class: `ctl ${cls}`, 'data-i18n-label': label, text, onclick, disabled: true });
  const playBtn = icon('player.play', '▶', () => sync.toggle(), 'play');
  const backBtn = icon('player.back', '−10', () => jump(-10), 'back');
  const fwdBtn = icon('player.forward', '+10', () => jump(10), 'fwd');
  const slider = el('input', { type: 'range', class: 'seek', min: 0, max: 0, step: 1, value: 0, 'data-i18n-label': 'player.seek', disabled: true });
  const clock = el('span', { class: 'clock', text: '0:00 / 0:00' });
  const volume = el('input', { type: 'range', class: 'volume', min: 0, max: 100, value: 100, 'data-i18n-label': 'player.volume', oninput: () => { player?.unMute(); player?.setVolume(Number(volume.value)); } });
  const stage = el('div', { class: 'stage' });
  const fullBtn = icon('player.fullscreen', '⛶', () => (document.fullscreenElement ? document.exitFullscreen() : stage.requestFullscreen?.()), 'full');
  const unblockBtn = el('button', { type: 'button', class: 'primary', 'data-i18n': 'player.unblock', onclick: () => sync.unblock() });
  const blocked = el('div', { class: 'blocked', hidden: true }, unblockBtn, el('p', { class: 'muted', 'data-i18n': 'player.unblockHint' }));
  stage.append(frame, el('div', { class: 'controls' }, playBtn, backBtn, fwdBtn, slider, clock, volume, fullBtn));

  const status = el('span', { class: 'status connecting', 'data-i18n': 'status.connecting' });
  const memberList = el('ul', { class: 'members' });
  const count = el('span', { class: 'count' });
  const link = `${location.origin}${location.pathname}#/room/${room.room_code}`;
  const linkInput = el('input', { class: 'invite-link', readonly: true, value: link, 'data-i18n-label': 'room.invite', onclick: (e) => e.target.select() });
  const copy = el('button', { type: 'button', 'data-i18n': 'room.copy', onclick: async () => {
    try { await navigator.clipboard.writeText(link); } catch { linkInput.select(); document.execCommand('copy'); }
    toast(t('room.copied'));
  } });

  const chat = createChat({
    myId: me.id,
    send: (content, clientId) => rpc('send_message', { ...roomArgs, p_content: content, p_client_id: clientId }),
  });

  view.replaceChildren(el('div', { class: 'room' },
    el('div', { class: 'main' },
      el('div', { class: 'room-head' },
        el('div', {},
          el('h1', { text: room.name }),
          room.video_title ? el('p', { class: 'muted', text: room.video_title }) : null),
        status,
        el('a', { class: 'button', href: '#/', 'data-i18n': 'room.leave' })),
      stage, blocked, notice),
    chat.node,
    el('aside', { class: 'info panel' },
      el('p', { class: 'muted', 'data-i18n': `room.${room.visibility}` }),
      el('h2', {}, el('span', { 'data-i18n': 'room.members' }), ' ', count),
      memberList,
      el('h2', { 'data-i18n': 'room.invite' }),
      el('div', { class: 'invite' }, linkInput, copy))));
  applyI18n(view);

  // ---- synchronisation -----------------------------------------------------
  const sync = new SyncEngine({
    videoId: room.video_id,
    send: async (args) => {
      const sent = Date.now();
      const result = await rpc('control_playback', { ...roomArgs, ...args });
      sync.calibrate(result.playback.server_time, sent, Date.now());
      return result;
    },
    onBlocked: (value) => { blocked.hidden = !value; },
    onError: (e) => (e.code === 'ROOM_NOT_FOUND' ? gone() : toast(errorText(e.code))),
  });
  sync.apply(data.playback);

  function jump(delta) {
    const max = sync.duration || Infinity;
    sync.command('seek', Math.min(max, Math.max(0, sync.target() + delta)));
  }

  let dragging = false;
  slider.addEventListener('input', () => { dragging = true; clock.textContent = `${formatTime(slider.value)} / ${formatTime(sync.duration)}`; });
  slider.addEventListener('change', () => { dragging = false; sync.command('seek', Number(slider.value)); });

  function renderControls() {
    if (!sync.state) return;
    const playing = sync.state.status === 'playing' && !sync.ended();
    playBtn.textContent = playing ? '❚❚' : '▶';
    playBtn.dataset.i18nLabel = playing ? 'player.pause' : 'player.play';
    playBtn.setAttribute('aria-label', t(playBtn.dataset.i18nLabel));
    playBtn.title = t(playBtn.dataset.i18nLabel);
    stage.dataset.status = sync.state.status;
    slider.max = Math.floor(sync.duration);
    if (!dragging) {
      slider.value = Math.floor(sync.target());
      clock.textContent = `${formatTime(sync.target())} / ${formatTime(sync.duration)}`;
    }
  }

  createPlayer(mount, room.video_id, {
    onState: (s) => { sync.onPlayerState(s); renderControls(); },
    onError: () => { notice.hidden = false; notice.dataset.i18n = 'player.ytError'; applyI18n(view); },
  }).then((p) => {
    if (closed) return p.destroy();
    player = p;
    sync.attach(p);
    [playBtn, backBtn, fwdBtn, slider, fullBtn].forEach((b) => { b.disabled = false; });
    renderControls();
  }).catch(() => { notice.hidden = false; notice.dataset.i18n = 'player.apiError'; applyI18n(view); });

  const drift = setInterval(() => {
    if (player && !document.hidden && player.getPlayerState() !== STATE.BUFFERING) sync.reconcile();
    renderControls();
  }, 1000);

  // ---- members, messages, connection --------------------------------------
  function renderMembers() {
    count.textContent = `(${members.length})`;
    memberList.replaceChildren(...members.map((m) => el('li', { class: online.has(m.id) || m.id === me.id ? 'online' : '' },
      el('span', { text: m.nickname }),
      m.id === me.id ? el('em', { 'data-i18n': 'room.you' }) : null)));
    applyI18n(memberList);
  }
  renderMembers();

  function setStatus(value) {
    status.className = `status ${value}`;
    status.dataset.i18n = `status.${value}`;
    status.textContent = t(`status.${value}`);
  }

  function gone() {
    if (closed) return;
    stop();
    goneView(view);
  }

  let syncing = null;
  function refresh() {
    syncing ??= (async () => {
      const sent = Date.now();
      try {
        const result = await rpc('sync_room', roomArgs);
        if (closed) return;
        sync.calibrate(result.playback.server_time, sent, Date.now());
        sync.apply(result.playback);
        members = result.members;
        renderMembers();
        if (status.classList.contains('offline') && navigator.onLine) setStatus('connected');
      } catch (e) {
        if (e.code === 'ROOM_NOT_FOUND' || e.code === 'NOT_A_MEMBER') gone();
        else if (!closed) setStatus('offline');
      }
    })().finally(() => { syncing = null; });
    return syncing;
  }

  async function loadMessages() {
    try { (await rpc('get_messages', roomArgs)).forEach(chat.add); } catch { /* retried on reconnect */ }
  }

  connectRoom({
    roomId: room.id,
    memberId: me.id,
    onPlayback: (state) => { sync.apply(state); renderControls(); },
    onMessage: chat.add,
    onMembers: refresh,
    onPresence: (ids) => { online = new Set(ids); renderMembers(); if (ids.some((id) => !members.some((m) => m.id === id))) refresh(); },
    onStatus: setStatus,
    onSubscribed: () => { refresh(); loadMessages(); },
    onBeat: refresh,
  }).then((fn) => { if (closed) fn(); else disconnect = fn; }).catch(() => setStatus('offline'));
  loadMessages();

  const onOnline = () => { refresh().then(() => sync.reconcile(true)); loadMessages(); };
  const onOffline = () => setStatus('offline');
  const onVisible = () => { if (!document.hidden) { sync.quiet(); refresh().then(() => sync.reconcile(true)); } };
  const onPageHide = () => rpcOnExit('leave_room', roomArgs);
  const onPageShow = (e) => { if (e.persisted) onOnline(); };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('pagehide', onPageHide);
  window.addEventListener('pageshow', onPageShow);
  document.addEventListener('visibilitychange', onVisible);

  function stop() {
    closed = true;
    clearInterval(drift);
    disconnect();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('pagehide', onPageHide);
    window.removeEventListener('pageshow', onPageShow);
    document.removeEventListener('visibilitychange', onVisible);
    sync.destroy();
    player = null;
  }

  return () => {
    if (closed) return;
    stop();
    // waits for an in-flight heartbeat, which would otherwise revive the member
    Promise.resolve(syncing).finally(() => rpc('leave_room', roomArgs).catch(() => {}));
  };
}
