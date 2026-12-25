// TEST ONLY: behaves like the parts of the YouTube IFrame API that CinéDuo uses.
(() => {
  const cfg = JSON.parse(localStorage.getItem('mock') || '{}');
  const latency = cfg.latency || 120;
  class Player {
    constructor(mount, o) {
      this.o = o; this.state = -1; this.t = 0; this.stamp = Date.now(); this.log = []; this.blockAutoplay = !!cfg.blockAutoplay;
      this.node = document.createElement('div'); this.node.style.cssText = 'display:flex;align-items:center;justify-content:center;color:#888;height:100%;background:#000';
      this.node.textContent = 'YouTube (lecteur simulé)'; mount.replaceWith(this.node);
      window.__yt = this; setTimeout(() => o.events.onReady(), latency);
    }
    set(s) { if (s === this.state) return; this.t = this.getCurrentTime(); this.stamp = Date.now(); this.state = s; this.o.events.onStateChange({ data: s }); }
    later(fn, ms) { setTimeout(() => { if (!this.dead) fn(); }, ms); }
    getCurrentTime() { return this.state === 1 ? Math.min(600, this.t + (Date.now() - this.stamp) / 1000) : this.t; }
    getDuration() { return 600; }
    getPlayerState() { return this.state; }
    run(target) { this.want = target; this.set(3); const n = ++this.n || (this.n = 1); this.later(() => { if (n === this.n) this.set(this.want); }, latency); }
    playVideo() { this.log.push('play'); if (this.blockAutoplay) return; if (this.state === 1) return; this.run(1); }
    pauseVideo() { this.log.push('pause'); this.want = 2; this.n = (this.n || 0) + 1; this.later(() => this.set(2), 20); }
    seekTo(s) { this.log.push('seek ' + s.toFixed(1)); const was = this.state; this.t = s; this.stamp = Date.now();
      if (was === 2) return; if (this.blockAutoplay && (was === -1 || was === 5)) return; this.run(1); }
    cueVideoById({ startSeconds }) { this.log.push('cue ' + startSeconds); this.t = startSeconds; this.later(() => this.set(5), 20); }
    unMute() {} setVolume() {}
    destroy() { this.dead = true; this.node.remove(); }
    // ---- what a person does inside the video itself
    userPlay() { this.blockAutoplay = false; this.run(1); }
    userPause() { this.set(2); }
    stall(ms) { this.set(3); this.later(() => { this.stamp = Date.now(); this.set(1); }, ms); }
  }
  window.YT = { Player };
  window.onYouTubeIframeAPIReady?.();
})();
