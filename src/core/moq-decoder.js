import { parseMoqMessage } from './moq-wire.js';

// WebCodecs AV1 consumer for the existing Rust MoQ application's browser
// WebSocket envelope. It does not implement MoQ transport or audio.
// This decoder has one socket, one bounded pending VideoFrame and a per-epoch
// keyframe gate, and can be tested with fake WebCodecs and WebSocket objects.
export class MoqAv1Viewer {
  constructor(options) {
    this.canvas = options.canvas;
    this.url = options.url;
    this.onUpdate = options.onUpdate || (() => {});
    this.onClosed = options.onClosed || (() => {});
    this.makeDecoder = options.makeDecoder || ((output, error) =>
      new VideoDecoder({ output, error }));
    this.makeChunk = options.makeChunk || (info => new EncodedVideoChunk(info));
    this.makeSocket = options.makeSocket || (url => new WebSocket(url));
    this.requestFrame = options.requestFrame || (fn => requestAnimationFrame(fn));
    this.cancelFrame = options.cancelFrame || (id => cancelAnimationFrame(id));
    this.reset();
  }
  reset() {
    this.running = false;
    this.socket = null;
    this.decoder = null;
    this.epoch = 0;
    this.generation = 0;
    this.waitKeyframe = true;
    this.pendingFrame = null;
    this.animationId = null;
    this.stats = { state: 'idle', received: 0, decoded: 0, displayed: 0,
      dropped: 0, oldEpoch: 0, decoderErrors: 0, epoch: 0, lastFrameAt: null, error: null };
  }
  report() { this.onUpdate({ ...this.stats }); }
  openDecoder() {
    const generation = ++this.generation;
    try {
      this.decoder = this.makeDecoder(
        frame => {
          if (!this.running || generation !== this.generation) { frame.close(); return; }
          this.stats.decoded++;
          if (this.pendingFrame) { this.pendingFrame.close(); this.stats.dropped++; }
          this.pendingFrame = frame;
          if (this.animationId === null) this.animationId = this.requestFrame(() => this.draw());
          this.report();
        },
        err => {
          if (!this.running || generation !== this.generation) return;
          this.stats.decoderErrors++;
          this.stats.error = String(err?.message || err);
          // An invalid decoder is not fed new delta frames; wait for the next keyframe.
          this.replaceDecoder();
        }
      );
      this.decoder.configure({ codec: 'av01.0.31M.08', optimizeForLatency: true });
      this.waitKeyframe = true;
      this.stats.state = 'waiting for AV1 keyframe';
    } catch (e) {
      this.stats.state = 'decoder failed';
      this.stats.error = String(e?.message || e);
      this.running = false;
      this.dispose();
    }
    this.report();
  }
  replaceDecoder() {
    this.generation++;
    if (this.pendingFrame) { this.pendingFrame.close(); this.pendingFrame = null; }
    if (this.animationId !== null) { this.cancelFrame(this.animationId); this.animationId = null; }
    try { this.decoder?.close(); } catch {}
    this.decoder = null;
    if (this.running) this.openDecoder();
  }
  start() {
    if (this.running) return;
    this.running = true;
    this.epoch = 0;
    this.stats = { state: 'connecting', received: 0, decoded: 0, displayed: 0,
      dropped: 0, oldEpoch: 0, decoderErrors: 0, epoch: 0, lastFrameAt: null, error: null };
    this.openDecoder();
    if (!this.running) return;
    try {
      this.socket = this.makeSocket(this.url);
      this.socket.binaryType = 'arraybuffer';
      this.socket.onopen = () => { if (this.running) { this.stats.state = 'waiting for AV1 keyframe'; this.report(); } };
      this.socket.onmessage = event => { if (this.running) this.receive(event.data); };
      this.socket.onerror = () => { if (this.running) { this.stats.error = 'Video WebSocket error'; this.report(); } };
      this.socket.onclose = () => {
        if (!this.running) return;
        this.stats.state = 'video socket closed';
        this.report();
        this.stop(false);
        this.onClosed();
      };
      this.report();
    } catch (e) {
      this.stats.error = String(e?.message || e);
      this.stop(false);
    }
  }
  receive(raw) {
    const msg = parseMoqMessage(raw);
    if (!msg) return;
    if (msg.type === 'epoch') {
      if (msg.epoch <= this.epoch) return;
      this.epoch = msg.epoch;
      this.stats.epoch = msg.epoch;
      this.stats.state = 'reconnecting';
      this.replaceDecoder();
      return;
    }
    this.stats.received++;
    if (msg.epoch !== this.epoch) { this.stats.oldEpoch++; return; }
    if (this.waitKeyframe && !msg.keyframe) return;
    const timestamp = msg.timestampMs * 1000;
    try {
      this.decoder.decode(this.makeChunk({
        type: msg.keyframe ? 'key' : 'delta', timestamp, data: msg.payload
      }));
      this.waitKeyframe = false;
      this.stats.state = 'decoding';
      this.report();
    } catch (e) {
      this.stats.decoderErrors++;
      this.stats.error = String(e?.message || e);
      this.replaceDecoder();
    }
  }
  draw() {
    this.animationId = null;
    if (!this.running || !this.pendingFrame) return;
    const frame = this.pendingFrame;
    this.pendingFrame = null;
    try {
      const ctx = this.canvas?.getContext('2d');
      if (ctx) {
        if (this.canvas.width !== frame.displayWidth) this.canvas.width = frame.displayWidth;
        if (this.canvas.height !== frame.displayHeight) this.canvas.height = frame.displayHeight;
        ctx.drawImage(frame, 0, 0, this.canvas.width, this.canvas.height);
        this.stats.displayed++;
        this.stats.lastFrameAt = Date.now();
      }
    } catch (e) {
      this.stats.error = 'Video rendering failed: ' + String(e?.message || e);
      this.stats.state = 'render error';
    } finally { frame.close(); this.report(); }
  }
  stop(clearCanvas = true) {
    if (!this.running && !this.socket && !this.decoder) return;
    this.running = false;
    this.dispose();
    this.stats.state = 'idle';
    if (clearCanvas && this.canvas) {
      this.canvas.getContext('2d')?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
    this.report();
  }
  dispose() {
    this.generation++;
    if (this.animationId !== null) { this.cancelFrame(this.animationId); this.animationId = null; }
    if (this.pendingFrame) { this.pendingFrame.close(); this.pendingFrame = null; }
    if (this.socket) {
      const socket = this.socket; this.socket = null;
      socket.onclose = null; socket.onmessage = null;
      try { socket.close(); } catch {}
    }
    try { this.decoder?.close(); } catch {}
    this.decoder = null;
  }
}

export async function checkMoqVideoSupport(scope = globalThis) {
  if (!scope.isSecureContext) return { ok: false, reason: 'WebCodecs requires a secure context (localhost or HTTPS).' };
  if (typeof scope.VideoDecoder !== 'function' ||
      typeof scope.EncodedVideoChunk !== 'function') return { ok: false, reason: 'WebCodecs VideoDecoder is unavailable.' };
  if (typeof scope.WebSocket !== 'function') return { ok: false, reason: 'WebSocket is unavailable.' };
  try {
    const supported = await scope.VideoDecoder.isConfigSupported({
      codec: 'av01.0.31M.08', optimizeForLatency: true
    });
    return supported.supported
      ? { ok: true, reason: '' }
      : { ok: false, reason: 'AV1 WebCodecs decoding is unsupported here.' };
  } catch {
    return { ok: false, reason: 'Could not verify AV1 WebCodecs support.' };
  }
}
