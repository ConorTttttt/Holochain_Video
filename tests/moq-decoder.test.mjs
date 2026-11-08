import test from 'node:test';
import assert from 'node:assert/strict';
import { MoqAv1Viewer, checkMoqVideoSupport } from '../src/core/moq-decoder.js';

function msg(epoch, keyframe, stamp = 30) {
  const data = new Uint8Array(15);
  data[0] = 1; data[1] = keyframe ? 1 : 0;
  const dv = new DataView(data.buffer);
  dv.setUint32(2, epoch); dv.setBigUint64(6, BigInt(stamp));
  data[14] = 0x12;
  return data.buffer;
}
function epoch(n) {
  const data = new Uint8Array(5);
  data[0] = 2; new DataView(data.buffer).setUint32(1, n);
  return data.buffer;
}
function harness() {
  const decoders = [], sockets = [], callbacks = [], drawn = [];
  const canvas = { width: 1280, height: 720, getContext: () => ({ drawImage: frame => drawn.push(frame), clearRect(){} }) };
  const watcher = new MoqAv1Viewer({
    canvas, url: 'ws://example.invalid/video',
    makeDecoder: (output, error) => {
      const d = { output, error, closed: false, chunks: [],
        configure(config) { this.config = config; },
        decode(chunk) { this.chunks.push(chunk); },
        close() { this.closed = true; } };
      decoders.push(d); return d;
    },
    makeChunk: data => data,
    makeSocket: () => {
      const s = { closed: 0, close() { this.closed++; } };
      sockets.push(s); return s;
    },
    requestFrame: fn => { callbacks.push(fn); return callbacks.length - 1; },
    cancelFrame: () => {}
  });
  const send = data => sockets.at(-1).onmessage({ data });
  return { watcher, decoders, sockets, callbacks, drawn, send };
}
function frame() {
  return { displayWidth: 1280, displayHeight: 720, closed: 0, close(){ this.closed++ } };
}
test('waits for initial keyframe, then decodes AV1 timestamps in microseconds', () => {
  const h = harness();
  h.watcher.start();
  h.send(msg(0, false));
  assert.equal(h.decoders[0].chunks.length, 0);
  h.send(msg(0, true, 42));
  assert.equal(h.decoders[0].chunks[0].timestamp, 42000);
  assert.equal(h.decoders[0].chunks[0].type, 'key');
  const a = frame();
  h.decoders[0].output(a); h.callbacks[0]();
  assert.equal(a.closed, 1);
  assert.equal(h.drawn.length, 1);
  assert.equal(h.watcher.stats.displayed, 1);
  assert.equal(h.watcher.stats.received, 2, 'the discarded pre-keyframe delta still counts as received');
  h.watcher.stop();
  assert.equal(h.sockets[0].closed, 1);
});
test('reconnect resets decoder, drops stale epochs/deltas and old decoded frames', () => {
  const h = harness();
  h.watcher.start();
  h.send(msg(0, true));
  h.decoders[0].output(frame());
  const stale = frame();
  h.decoders[0].output(stale);
  h.send(epoch(1));
  assert.equal(stale.closed, 1);
  assert.equal(h.decoders[0].closed, true);
  h.send(msg(0, true));
  h.send(msg(1, false));
  assert.equal(h.decoders[1].chunks.length, 0);
  h.send(msg(1, true));
  assert.equal(h.decoders[1].chunks.length, 1);
  const late = frame(); h.decoders[0].output(late);
  assert.equal(late.closed, 1);
  assert.equal(h.watcher.stats.epoch, 1);
  assert.equal(h.sockets.length, 1);
  h.watcher.stop();
});
test('decoder errors recover on next keyframe, never on a delta', () => {
  const h = harness();
  h.watcher.start();
  h.send(msg(0, true));
  h.decoders[0].error(new Error('decode'));
  assert.equal(h.decoders.length, 2);
  h.send(msg(0, false));
  assert.equal(h.decoders[1].chunks.length, 0);
  h.send(msg(0, true));
  assert.equal(h.decoders[1].chunks.length, 1);
  h.watcher.stop();
});
test('stopping releases pending frames, decoder, and the socket exactly once', () => {
  const h = harness(); h.watcher.start(); h.send(msg(0, true));
  const pending = frame(); h.decoders[0].output(pending);
  h.watcher.stop(); h.watcher.stop();
  assert.equal(pending.closed, 1);
  assert.equal(h.sockets[0].closed, 1);
  assert.ok(h.decoders[0].closed);
});
test('capability detection distinguishes missing secure context and AV1 support', async () => {
  const good = { isSecureContext: true, WebSocket: function(){}, EncodedVideoChunk: function(){},
    VideoDecoder: Object.assign(function(){}, { isConfigSupported: async () => ({supported: true}) }) };
  assert.equal((await checkMoqVideoSupport(good)).ok, true);
  assert.match((await checkMoqVideoSupport({...good, isSecureContext:false})).reason, /secure context/);
  assert.match((await checkMoqVideoSupport({...good, VideoDecoder:undefined})).reason, /WebCodecs/);
  assert.match((await checkMoqVideoSupport({...good, VideoDecoder:Object.assign(function(){}, {isConfigSupported:async()=>({supported:false})})})).reason, /unsupported/);
});

test('epoch change (automatic reconnect) keeps cumulative counters; a new start() resets them', () => {
  const h = harness();
  h.watcher.start();
  h.send(msg(0, true, 1));
  h.send(msg(0, false, 2));
  assert.equal(h.watcher.stats.received, 2);
  h.send(epoch(1));
  assert.equal(h.watcher.stats.epoch, 1);
  assert.equal(h.watcher.stats.received, 2, 'reconnect epoch does not zero the counters');
  h.watcher.stop(false);
  h.watcher.start();
  assert.equal(h.watcher.stats.received, 0);
  assert.equal(h.watcher.stats.decoded, 0);
  assert.equal(h.watcher.stats.displayed, 0);
  assert.equal(h.watcher.stats.dropped, 0);
  assert.equal(h.watcher.stats.lastFrameAt, null);
});
