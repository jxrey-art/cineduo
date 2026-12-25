import { el } from './dom.js';
import { applyI18n, lang, setLang } from './i18n.js';
import { roomView } from './room.js';
import { createView, exploreView, homeView } from './rooms.js';
import { initSupabase } from './supabase.js';

const view = document.getElementById('view');
const langSelect = document.getElementById('lang');
langSelect.value = lang;
langSelect.addEventListener('change', () => setLang(langSelect.value));

let dispose = null;

function route() {
  dispose?.();
  dispose = null;
  view.replaceChildren();
  const [, page = '', arg = ''] = location.hash.split('/');
  document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === page));
  if (page === 'create') createView(view);
  else if (page === 'explore') dispose = exploreView(view);
  else if (page === 'room' && /^[a-f0-9]{32}$/.test(arg)) dispose = roomView(view, arg);
  else homeView(view);
  applyI18n(document);
  window.scrollTo(0, 0);
}

applyI18n(document);
initSupabase().then((client) => {
  if (!client) {
    view.append(el('section', { class: 'card form' },
      el('h1', { 'data-i18n': 'setup.title' }), el('p', { 'data-i18n': 'setup.text' })));
    return applyI18n(view);
  }
  window.addEventListener('hashchange', route);
  route();
}).catch(() => {
  view.append(el('p', { class: 'error', 'data-i18n': 'err.generic' }));
  applyI18n(view);
});
