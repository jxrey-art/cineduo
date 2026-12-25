import { el, toast } from './dom.js';
import { errorText, lang, t } from './i18n.js';
import { uuid } from './util.js';

export function createChat({ send, myId }) {
  const messages = new Map();
  const empty = el('p', { class: 'muted empty', 'data-i18n': 'chat.empty' });
  const list = el('div', { class: 'messages', role: 'log', 'aria-live': 'polite' }, empty);
  const newer = el('button', { class: 'newer', type: 'button', hidden: true, 'data-i18n': 'chat.new', onclick: () => toBottom() });
  const input = el('input', { maxlength: 500, autocomplete: 'off', 'data-i18n-placeholder': 'chat.placeholder', 'data-i18n-label': 'chat.placeholder' });
  const button = el('button', { class: 'primary', type: 'submit', 'data-i18n': 'chat.send' });
  const form = el('form', { class: 'composer' }, input, button);
  let lastSent = null;

  const atBottom = () => list.scrollHeight - list.scrollTop - list.clientHeight < 60;
  function toBottom() { list.scrollTop = list.scrollHeight; newer.hidden = true; }
  list.addEventListener('scroll', () => { if (atBottom()) newer.hidden = true; });

  function add(msg) {
    if (messages.has(msg.id)) return;
    const stick = atBottom() || msg.member_id === myId;
    const time = new Date(msg.created_at);
    const node = el('article', { class: 'message' + (msg.member_id === myId ? ' mine' : '') },
      el('header', {},
        el('strong', { text: msg.nickname }),
        el('time', { datetime: msg.created_at, text: time.toLocaleTimeString(lang, { hour: '2-digit', minute: '2-digit' }) })),
      el('p', { text: msg.content }));
    messages.set(msg.id, node);
    empty.remove();
    const after = [...messages.keys()].filter((id) => id > msg.id).sort((a, b) => a - b)[0];
    list.insertBefore(node, after ? messages.get(after) : null);
    if (stick) toBottom(); else newer.hidden = false;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const content = input.value.trim();
    if (!content) return;
    // same id when retrying the same text, so the server never stores it twice
    if (lastSent?.content !== content) lastSent = { content, id: uuid() };
    button.disabled = true;
    try {
      add(await send(content, lastSent.id));
      input.value = '';
      lastSent = null;
    } catch (error) {
      toast(errorText(error.code));
    } finally {
      button.disabled = false;
      input.focus({ preventScroll: true });
    }
  });

  const node = el('section', { class: 'chat panel' },
    el('h2', { 'data-i18n': 'chat.title' }), list, newer, form);
  return { node, add, input, label: () => t('chat.title') };
}
