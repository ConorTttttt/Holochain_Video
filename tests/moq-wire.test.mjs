import test from 'node:test';
import assert from 'node:assert/strict';
import { parseMoqMessage, MAX_MEDIA_BYTES } from '../src/core/moq-wire.js';

function media(epoch, timestamp, key = false, payload = [0x12, 0, 9]) {
  const arr = new Uint8Array(14 + payload.length);
  const view = new DataView(arr.buffer);
  arr[0] = 1; arr[1] = key ? 1 : 0;
  view.setUint32(2, epoch, false);
  view.setBigUint64(6, BigInt(timestamp), false);
  arr.set(payload, 14);
  return arr;
}
function epoch(id) {
  const arr = new Uint8Array(5);
  arr[0] = 2; new DataView(arr.buffer).setUint32(1, id, false);
  return arr.buffer;
}
test('decodes the actual Rust app-web media envelope, not the QUIC wire format', () => {
  const data = media(3, 1400, true);
  const parsed = parseMoqMessage(data.buffer);
  assert.equal(parsed.type, 'media');
  assert.equal(parsed.epoch, 3);
  assert.equal(parsed.timestampMs, 1400);
  assert.equal(parsed.keyframe, true);
  assert.deepEqual([...parsed.payload], [0x12, 0, 9]);
});
test('epoch control message and subarray buffer offsets are interpreted correctly', () => {
  assert.deepEqual(parseMoqMessage(epoch(9)), { type: 'epoch', epoch: 9 });
  const payload = new Uint8Array(24);
  payload.set(media(5, 99, false), 4);
  assert.equal(parseMoqMessage(payload.subarray(4, 21)).epoch, 5);
});
test('rejects truncated, unknown, oversized and unsafe-timestamp packets', () => {
  assert.equal(parseMoqMessage(new Uint8Array([1, 0])), null);
  assert.equal(parseMoqMessage(new Uint8Array([4, 0, 0, 0, 0])), null);
  assert.equal(parseMoqMessage(new Uint8Array([2, 0])), null);
  assert.equal(parseMoqMessage(new Uint8Array(MAX_MEDIA_BYTES + 1)), null);
  const bad = media(0, BigInt(Math.floor(Number.MAX_SAFE_INTEGER / 1000)) + 1n, true);
  assert.equal(parseMoqMessage(bad.buffer), null);
});
