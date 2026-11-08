export class PlaybackMetrics {
  constructor(now = () => performance.now()) {
    this.now = now;
    this.reset();
  }
  reset() {
    this.startedAt = null;
    this.firstFrameMs = null;
    this.waitStartedAt = null;
    this.stallMs = 0;
    this.stalls = 0;
    this.seekStartedAt = null;
    this.seekSamples = [];
    this.errorCount = 0;
    this.lastError = null;
  }
  loadStart() {
    this.reset();
    this.startedAt = this.now();
  }
  playing() {
    const now = this.now();
    if (this.firstFrameMs === null && this.startedAt !== null) {
      this.firstFrameMs = Math.max(0, now - this.startedAt);
    }
    if (this.waitStartedAt !== null) {
      this.stallMs += Math.max(0, now - this.waitStartedAt);
      this.waitStartedAt = null;
    }
  }
  waiting() {
    if (this.waitStartedAt === null) {
      this.waitStartedAt = this.now();
      this.stalls++;
    }
  }
  seeking() {
    this.seekStartedAt = this.now();
  }
  seeked() {
    if (this.seekStartedAt !== null) {
      this.seekSamples.push(Math.max(0, this.now() - this.seekStartedAt));
      if (this.seekSamples.length > 100) this.seekSamples.shift();
      this.seekStartedAt = null;
    }
  }
  error(message = 'Unknown media error') {
    this.errorCount++;
    this.lastError = String(message);
  }
  snapshot(media) {
    const now = this.now();
    const samples = [...this.seekSamples].sort((a, b) => a - b);
    const seekP95Ms = samples.length
      ? samples[Math.ceil(samples.length * 0.95) - 1]
      : null;
    const bufferedAhead = media && Number.isFinite(media.currentTime)
      ? (() => {
          for (let i = 0; i < media.buffered.length; i++) {
            if (media.buffered.start(i) <= media.currentTime &&
                media.buffered.end(i) >= media.currentTime) {
              return Math.max(0, media.buffered.end(i) - media.currentTime);
            }
          }
          return 0;
        })()
      : 0;
    const quality = media?.getVideoPlaybackQuality?.();
    return {
      startupMs: this.firstFrameMs,
      stalls: this.stalls,
      stallMs: this.stallMs + (this.waitStartedAt === null ? 0 : Math.max(0, now - this.waitStartedAt)),
      seeks: samples.length,
      seekP95Ms,
      bufferedAhead,
      currentTime: Number.isFinite(media?.currentTime) ? media.currentTime : 0,
      duration: Number.isFinite(media?.duration) ? media.duration : 0,
      droppedFrames: quality?.droppedVideoFrames ?? null,
      errorCount: this.errorCount,
      lastError: this.lastError
    };
  }
}
