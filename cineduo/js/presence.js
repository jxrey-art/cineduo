// Realtime channel of one room: database broadcasts, presence and heartbeat.
import { getClient } from './supabase.js';

export const HEARTBEAT_MS = 8000;

// A worker timer is not throttled like timers of background tabs.
function ticker(ms, fn) {
  try {
    const url = URL.createObjectURL(new Blob([`setInterval(()=>postMessage(0),${ms})`], { type: 'text/javascript' }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    worker.onmessage = fn;
    return () => worker.terminate();
  } catch {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  }
}

export async function connectRoom({ roomId, memberId, onPlayback, onMessage, onMembers, onPresence, onStatus, onSubscribed, onBeat }) {
  const client = getClient();
  await client.realtime.setAuth();
  const channel = client.channel(`room:${roomId}`, {
    config: { private: true, presence: { key: memberId } },
  });
  channel
    .on('broadcast', { event: 'playback' }, ({ payload }) => onPlayback(payload))
    .on('broadcast', { event: 'message' }, ({ payload }) => onMessage(payload))
    .on('broadcast', { event: 'members' }, () => onMembers())
    .on('presence', { event: 'sync' }, () => onPresence(Object.keys(channel.presenceState())))
    .on('presence', { event: 'leave' }, () => onMembers())
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        onStatus('connected');
        channel.track({ at: Date.now() });
        onSubscribed(); // recover anything missed while disconnected
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        onStatus('offline'); // supabase-js retries on its own
      }
    });
  const stop = ticker(HEARTBEAT_MS, onBeat);

  return () => {
    stop();
    client.removeChannel(channel);
  };
}
