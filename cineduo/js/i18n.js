// [French, English, Spanish]
const S = {
  'nav.create': ['Créer un salon', 'Create a room', 'Crear sala'],
  'nav.explore': ['Salons publics', 'Public rooms', 'Salas públicas'],
  'home.title': ['Une salle. Une vidéo. Le même instant.', 'One room. One video. The same moment.', 'Una sala. Un vídeo. El mismo instante.'],
  'home.tagline': ['Regardez YouTube ensemble, parfaitement synchronisés, et discutez en direct.', 'Watch YouTube together, in sync, and chat live.', 'Ved YouTube juntos, sincronizados, y charlad en directo.'],
  'home.join': ['Rejoindre un salon', 'Join a room', 'Unirse a una sala'],
  'home.joinPlaceholder': ['Collez un lien d’invitation', 'Paste an invitation link', 'Pega un enlace de invitación'],
  'home.joinButton': ['Rejoindre', 'Join', 'Entrar'],
  'home.badInvite': ['Ce lien d’invitation n’est pas valide.', 'This invitation link is not valid.', 'Este enlace de invitación no es válido.'],
  'create.title': ['Créer un salon', 'Create a room', 'Crear una sala'],
  'create.url': ['Lien de la vidéo YouTube', 'YouTube video link', 'Enlace del vídeo de YouTube'],
  'create.nickname': ['Votre pseudo', 'Your nickname', 'Tu apodo'],
  'create.name': ['Nom du salon (facultatif)', 'Room name (optional)', 'Nombre de la sala (opcional)'],
  'create.visibility': ['Visibilité', 'Visibility', 'Visibilidad'],
  'create.public': ['Public : visible dans l’annuaire', 'Public: listed in the directory', 'Pública: aparece en el directorio'],
  'create.private': ['Privé : sur invitation uniquement', 'Private: invitation only', 'Privada: solo con invitación'],
  'create.submit': ['Créer le salon', 'Create room', 'Crear sala'],
  'create.checking': ['Vérification de la vidéo…', 'Checking the video…', 'Comprobando el vídeo…'],
  'explore.title': ['Salons publics', 'Public rooms', 'Salas públicas'],
  'explore.search': ['Rechercher un salon, une vidéo, un pseudo', 'Search a room, video or nickname', 'Buscar sala, vídeo o apodo'],
  'explore.all': ['Tous', 'All', 'Todas'],
  'explore.playing': ['En lecture', 'Playing', 'En reproducción'],
  'explore.paused': ['En pause', 'Paused', 'En pausa'],
  'explore.empty': ['Aucun salon public actif pour le moment.', 'No active public rooms right now.', 'No hay salas públicas activas ahora.'],
  'explore.by': ['Créé par {name}', 'Created by {name}', 'Creada por {name}'],
  'explore.viewers': ['Spectateurs : {n}', 'Viewers: {n}', 'Espectadores: {n}'],
  'explore.untitled': ['Titre indisponible', 'Title unavailable', 'Título no disponible'],
  'join.title': ['Entrer dans le salon', 'Enter the room', 'Entrar en la sala'],
  'join.submit': ['Entrer', 'Enter', 'Entrar'],
  'room.members': ['Membres', 'Members', 'Miembros'],
  'room.invite': ['Lien d’invitation', 'Invitation link', 'Enlace de invitación'],
  'room.copy': ['Copier', 'Copy', 'Copiar'],
  'room.copied': ['Lien copié.', 'Link copied.', 'Enlace copiado.'],
  'room.leave': ['Quitter', 'Leave', 'Salir'],
  'room.you': ['(vous)', '(you)', '(tú)'],
  'room.public': ['Salon public', 'Public room', 'Sala pública'],
  'room.private': ['Salon privé', 'Private room', 'Sala privada'],
  'status.connected': ['Connecté', 'Connected', 'Conectado'],
  'status.connecting': ['Connexion…', 'Connecting…', 'Conectando…'],
  'status.offline': ['Hors ligne, reconnexion…', 'Offline, reconnecting…', 'Sin conexión, reconectando…'],
  'player.play': ['Lecture', 'Play', 'Reproducir'],
  'player.pause': ['Pause', 'Pause', 'Pausa'],
  'player.back': ['Reculer de 10 secondes', 'Back 10 seconds', 'Retroceder 10 segundos'],
  'player.forward': ['Avancer de 10 secondes', 'Forward 10 seconds', 'Avanzar 10 segundos'],
  'player.seek': ['Position dans la vidéo', 'Video position', 'Posición del vídeo'],
  'player.volume': ['Volume (pour vous seulement)', 'Volume (only for you)', 'Volumen (solo para ti)'],
  'player.fullscreen': ['Plein écran', 'Fullscreen', 'Pantalla completa'],
  'player.unblock': ['Rejoindre la lecture', 'Join playback', 'Unirse a la reproducción'],
  'player.unblockHint': ['Votre navigateur attend un geste. Touchez ce bouton, ou la vidéo elle-même.', 'Your browser needs a tap. Use this button, or tap the video itself.', 'Tu navegador necesita un toque. Usa este botón o toca el vídeo.'],
  'player.ytError': ['YouTube ne permet pas de lire cette vidéo ici.', 'YouTube does not allow this video to play here.', 'YouTube no permite reproducir este vídeo aquí.'],
  'player.apiError': ['Le lecteur YouTube n’a pas pu se charger. Vérifiez votre connexion ou votre bloqueur.', 'The YouTube player could not load. Check your connection or blocker.', 'No se pudo cargar el reproductor de YouTube. Revisa tu conexión o bloqueador.'],
  'chat.title': ['Discussion', 'Chat', 'Chat'],
  'chat.placeholder': ['Votre message', 'Your message', 'Tu mensaje'],
  'chat.send': ['Envoyer', 'Send', 'Enviar'],
  'chat.empty': ['Aucun message. Lancez la discussion.', 'No messages yet. Say hello.', 'Aún no hay mensajes. Saluda.'],
  'chat.new': ['Nouveaux messages ↓', 'New messages ↓', 'Mensajes nuevos ↓'],
  'gone.title': ['Ce salon n’existe plus', 'This room no longer exists', 'Esta sala ya no existe'],
  'gone.text': ['Le lien est invalide, ou le salon est resté vide trop longtemps.', 'The link is invalid, or the room stayed empty too long.', 'El enlace no es válido o la sala estuvo vacía demasiado tiempo.'],
  'gone.home': ['Retour à l’accueil', 'Back to home', 'Volver al inicio'],
  'setup.title': ['Configuration requise', 'Setup required', 'Configuración necesaria'],
  'setup.text': ['SUPABASE_URL et SUPABASE_ANON_KEY ne sont pas configurées. Voir le fichier README.', 'SUPABASE_URL and SUPABASE_ANON_KEY are not configured. See the README.', 'SUPABASE_URL y SUPABASE_ANON_KEY no están configuradas. Consulta el README.'],
  'err.INVALID_URL': ['Lien YouTube non reconnu.', 'Unrecognised YouTube link.', 'Enlace de YouTube no reconocido.'],
  'err.not_embeddable': ['Cette vidéo ne peut pas être intégrée hors de YouTube.', 'This video cannot be embedded outside YouTube.', 'Este vídeo no se puede insertar fuera de YouTube.'],
  'err.not_found': ['Vidéo introuvable ou privée.', 'Video not found or private.', 'Vídeo no encontrado o privado.'],
  'err.unavailable': ['Impossible de vérifier la vidéo. Réessayez.', 'Could not verify the video. Try again.', 'No se pudo verificar el vídeo. Inténtalo de nuevo.'],
  'err.INVALID_VIDEO': ['Vidéo non valide.', 'Invalid video.', 'Vídeo no válido.'],
  'err.INVALID_NICKNAME': ['Pseudo : 2 à 24 caractères (lettres, chiffres, espaces, _ . - \').', 'Nickname: 2–24 characters (letters, digits, spaces, _ . - \').', 'Apodo: 2 a 24 caracteres (letras, números, espacios, _ . - \').'],
  'err.NICKNAME_TAKEN': ['Ce pseudo est déjà utilisé dans le salon.', 'That nickname is already taken in this room.', 'Ese apodo ya está en uso en la sala.'],
  'err.INVALID_NAME': ['Nom de salon trop long.', 'Room name is too long.', 'El nombre de la sala es demasiado largo.'],
  'err.ROOM_FULL': ['Ce salon est complet.', 'This room is full.', 'La sala está llena.'],
  'err.RATE_LIMITED': ['Doucement ! Réessayez dans quelques instants.', 'Slow down! Try again in a moment.', '¡Más despacio! Inténtalo en un momento.'],
  'err.DUPLICATE_MESSAGE': ['Vous venez d’envoyer ce message.', 'You just sent that message.', 'Acabas de enviar ese mensaje.'],
  'err.INVALID_MESSAGE': ['Message vide ou trop long.', 'Message is empty or too long.', 'Mensaje vacío o demasiado largo.'],
  'err.AUTH': ['Connexion invité impossible. Réessayez plus tard.', 'Guest sign-in failed. Try again later.', 'No se pudo iniciar como invitado. Inténtalo más tarde.'],
  'err.generic': ['Une erreur est survenue. Vérifiez votre connexion.', 'Something went wrong. Check your connection.', 'Algo ha fallado. Revisa tu conexión.'],
};
const LANGS = ['fr', 'en', 'es'];

function initial() {
  let saved;
  try { saved = localStorage.getItem('cineduo.lang'); } catch { /* storage blocked */ }
  const nav = (navigator.language || 'fr').slice(0, 2);
  return LANGS.includes(saved) ? saved : LANGS.includes(nav) ? nav : 'en';
}
export let lang = initial();

export function setLang(value) {
  if (!LANGS.includes(value)) return;
  lang = value;
  try { localStorage.setItem('cineduo.lang', value); } catch { /* storage blocked */ }
  applyI18n(document);
}

export function t(key, vars = {}) {
  let text = S[key] ? S[key][LANGS.indexOf(lang)] : key;
  for (const [k, v] of Object.entries(vars)) text = text.replace(`{${k}}`, () => v);
  return text;
}

export const errorText = (code) => t(S['err.' + code] ? 'err.' + code : 'err.generic');

// Elements are translated in place, so switching language never reloads the room.
export function applyI18n(root) {
  document.documentElement.lang = lang;
  root.querySelectorAll('[data-i18n]').forEach((n) => { n.textContent = t(n.dataset.i18n, JSON.parse(n.dataset.vars || '{}')); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((n) => { n.placeholder = t(n.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-label]').forEach((n) => { n.setAttribute('aria-label', t(n.dataset.i18nLabel)); n.title = t(n.dataset.i18nLabel); });
}
