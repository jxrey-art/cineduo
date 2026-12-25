// Keeps the local YouTube player aligned with the server's authoritative timeline.
//
// Loop prevention: a player event only becomes a command when the player's state
// CONTRADICTS the shared state, outside the short window that follows a change we
// applied ourselves, and still contradicts it after a short delay. Events caused
// by remote commands match the shared state, so they are never sent back.
import { STATE } from './player.js';
import { timelinePosition, uuid } from './util.js';

const DRIFT_LIMIT = 2;           // seconds tolerated before correcting
const CORRECTION_COOLDOWN = 6000; // never seek repeatedly (slow networks, adverts)
const APPLY_WINDOW = 800;         // player events right after our own calls
const CONFIRM_DELAY = 350;

export class SyncEngine {
  constructor({ videoId, send, onBlocked, onError }) {
    Object.assign(this, { videoId, send, onBlocked, onError });
    this.player = null;
    this.state = null;
    this.offset = 0;
    this.bestRtt = Infinity;
    this.pending = 0;
    this.queue = Promise.resolve();
    this.quietUntil = 0;
    this.lastCorrection = 0;
    this.timers = new Set();
  }

  // ---- clock -------------------------------------------------------------
  serverNow() { return Date.now() + this.offset; }

  calibrate(serverTime, sentAt, receivedAt) {
    const rtt = receivedAt - sentAt;
    // keep the most precise sample, but let it age so clock changes are followed
    this.bestRtt *= 1.15;
    if (rtt <= this.bestRtt) {
      this.bestRtt = rtt;
      this.offset = serverTime - (sentAt + receivedAt) / 2;
    }
  }

  // ---- state from the server --------------------------------------------
  // Returns false for stale or already-applied events.
  apply(next, { force = false } = {}) {
    if (!next) return false;
    if (this.state && next.seq < this.state.seq) return false;
    const changed = !this.state || next.seq > this.state.seq;
    if (!this.state && !this.offset && next.server_time) this.offset = next.server_time - Date.now();
    this.state = next;
    if (changed || force) this.reconcile(true);
    return changed;
  }

  attach(player) {
    this.player = player;
    this.reconcile(true);
  }

  get duration() { return this.player?.getDuration?.() || 0; }
  target() { return this.state ? timelinePosition(this.state, this.serverNow(), this.duration) : 0; }
  ended() { return this.duration > 0 && this.target() >= this.duration - 0.5; }

  later(fn, ms) {
    const id = setTimeout(() => { this.timers.delete(id); fn(); }, ms);
    this.timers.add(id);
  }

  quiet() { this.quietUntil = Date.now() + APPLY_WINDOW; }

  // On a slow network our own playVideo() can report PLAYING seconds later.
  // That late event must not be mistaken for a tap by this member.
  expectPlay() { this.ownPlayUntil = Date.now() + 15000; }

  // ---- make the player match the shared state ---------------------------
  reconcile(isCommand = false) {
    const p = this.player, s = this.state;
    if (!p || !s || this.pending) return;
    // a tap in the video is being confirmed: the periodic check must not undo it
    if (!isCommand && this.confirming) return;
    const now = p.getPlayerState();
    const target = this.target();
    const drift = Math.abs((p.getCurrentTime() || 0) - target);
    const idle = now === STATE.UNSTARTED || now === STATE.CUED;

    if (s.status === 'paused') {
      this.onBlocked(false);
      if (idle) {
        // seekTo() on a never-started video would start it: cue instead.
        if (isCommand) { this.quiet(); p.cueVideoById({ videoId: this.videoId, startSeconds: target }); }
        return;
      }
      // seek first, pause last: seeking a player that is still buffering restarts it
      const moving = now === STATE.PLAYING || now === STATE.BUFFERING;
      if (drift > 0.75) { this.quiet(); p.seekTo(target, true); }
      if (moving) { this.quiet(); p.pauseVideo(); }
      return;
    }

    if (this.ended()) return;
    // Do not fight a member who is buffering, unless a new command arrived.
    if (now === STATE.BUFFERING && !isCommand) return;
    const canCorrect = isCommand || Date.now() - this.lastCorrection > CORRECTION_COOLDOWN;
    if (now === STATE.PLAYING) {
      if (drift > (isCommand ? 1 : DRIFT_LIMIT) && canCorrect) this.seek(target);
      return;
    }
    if (!isCommand && !canCorrect) return;
    if (drift > 1) this.seek(target);
    this.quiet();
    this.lastCorrection = Date.now();
    this.expectPlay();
    p.playVideo();
    this.watchAutoplay();
  }

  seek(target) {
    this.quiet();
    this.expectPlay();
    this.lastCorrection = Date.now();
    this.player.seekTo(target, true);
  }

  watchAutoplay() {
    if (this.watching) return;
    this.watching = true;
    this.later(() => {
      this.watching = false;
      if (this.state.status !== 'playing' || this.ended()) return this.onBlocked(false);
      const now = this.player.getPlayerState();
      this.onBlocked(now !== STATE.PLAYING && now !== STATE.BUFFERING);
    }, 2500);
  }

  // ---- events coming from the player itself ------------------------------
  onPlayerState(code) {
    if (!this.state || !this.player) return;
    const previous = this.lastPlayerState;
    this.lastPlayerState = code;
    const wasPlaying = this.steady === STATE.PLAYING;
    if (code !== STATE.BUFFERING) this.steady = code;
    const ownPlay = code === STATE.PLAYING && Date.now() < (this.ownPlayUntil || 0);
    if (code === STATE.PLAYING || code === STATE.PAUSED) this.ownPlayUntil = 0;
    if (code === STATE.PLAYING) {
      this.onBlocked(false);
      // after buffering or a delayed load, catch up once
      if (previous !== STATE.PLAYING && this.state.status === 'playing') this.later(() => this.reconcile(), 600);
    }
    if (code !== STATE.PLAYING && code !== STATE.PAUSED) return;
    const wanted = code === STATE.PLAYING ? 'playing' : 'paused';
    if (wanted === this.state.status || this.pending) return;
    if (ownPlay || Date.now() < this.quietUntil) {
      // not a user action: re-apply the shared state once the window is over
      this.later(() => this.reconcile(), this.quietUntil - Date.now() + 100);
      return;
    }
    // a video that never really started (autoplay refused) is not a user pause
    if (code === STATE.PAUSED && !wasPlaying) return;
    const seq = this.state.seq;
    this.confirming = true;
    this.later(() => {
      this.confirming = false;
      if (this.pending || this.state.seq !== seq || this.player.getPlayerState() !== code) return;
      // a hidden tab pausing itself must not pause the whole room
      if (document.hidden || (code === STATE.PAUSED && this.ended())) return;
      this.command(wanted === 'playing' ? 'play' : 'pause', this.player.getCurrentTime(), true);
    }, CONFIRM_DELAY);
  }

  // ---- local user actions ------------------------------------------------
  command(action, position = null, fromPlayer = false) {
    if (!this.state) return this.queue;
    const p = this.player;
    // Act immediately (also satisfies autoplay rules: we are inside the click).
    if (p && !fromPlayer) {
      this.quiet();
      if (action === 'play') { this.expectPlay(); if (position !== null) p.seekTo(position, true); p.playVideo(); }
      if (action === 'pause') p.pauseVideo();
      if (action === 'seek') {
        const s = p.getPlayerState();
        if (this.state.status === 'paused' && (s === STATE.UNSTARTED || s === STATE.CUED)) {
          p.cueVideoById({ videoId: this.videoId, startSeconds: position });
        } else {
          if (this.state.status === 'playing') this.expectPlay();
          p.seekTo(position, true);
        }
      }
    }
    this.pending += 1;
    this.queue = this.queue.then(async () => {
      if (!this.state) return; // room left in the meantime
      let result = null;
      try {
        result = await this.send({ p_action: action, p_position: position, p_event_id: uuid(), p_base_seq: this.state.seq });
      } catch (error) {
        this.onError(error);
      } finally {
        this.pending -= 1;
      }
      // Accepted or rejected, the server's answer is what everyone follows.
      // (a newer broadcast may already have replaced that answer: reconcile anyway)
      if (result) this.apply(result.playback);
      this.reconcile(true);
    });
    return this.queue;
  }

  toggle() {
    if (!this.state) return;
    if (this.state.status === 'playing' && !this.ended()) return this.command('pause', this.player?.getCurrentTime() ?? null);
    return this.command('play', this.ended() ? 0 : null);
  }

  // A tap on "Join playback": purely local, nothing is sent to the room.
  unblock() {
    this.quiet();
    this.expectPlay();
    this.player.seekTo(this.target(), true);
    this.player.playVideo();
    this.watchAutoplay();
  }

  destroy() {
    this.timers.forEach(clearTimeout);
    this.timers.clear();
    this.player?.destroy?.();
    this.player = null;
    this.state = null;
    this.send = async () => null;
  }
}
