// Thin wrapper around the official YouTube IFrame Player API.
// The video is always played by YouTube's own embedded player (ads included).
let apiPromise = null;

function loadApi() {
  apiPromise ??= new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const fail = () => { apiPromise = null; reject(new Error('YT_API')); };
    const timer = setTimeout(fail, 15000);
    window.onYouTubeIframeAPIReady = () => { clearTimeout(timer); resolve(window.YT); };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.onerror = () => { clearTimeout(timer); script.remove(); fail(); };
    document.head.append(script);
  });
  return apiPromise;
}

export const STATE = { UNSTARTED: -1, ENDED: 0, PLAYING: 1, PAUSED: 2, BUFFERING: 3, CUED: 5 };

export async function createPlayer(mount, videoId, { onState, onError }) {
  const YT = await loadApi();
  return new Promise((resolve) => {
    const player = new YT.Player(mount, {
      videoId,
      width: '100%',
      height: '100%',
      // Native controls are hidden so that every member uses the shared controls.
      playerVars: { controls: 0, disablekb: 1, playsinline: 1, rel: 0, fs: 0, origin: location.origin },
      events: {
        onReady: () => resolve(player),
        onStateChange: (e) => onState(e.data),
        onError: (e) => onError(e.data),
      },
    });
  });
}
