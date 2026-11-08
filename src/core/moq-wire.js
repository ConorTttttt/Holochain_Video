// Browser-facing envelope from holochain-moq/crates/app-web/src/wire.rs.
// This WebSocket framing is NOT the MoQT/QUIC protocol.
export const MAX_MEDIA_BYTES = 4 * 1024 * 1024;
export function parseMoqMessage(input) {
  let bytes;
  if (input instanceof ArrayBuffer) bytes = new Uint8Array(input);
  else if (ArrayBuffer.isView(input)) bytes = new Uint8Array(input.buffer, input.byteOffset, input.byteLength);
  else return null;
  if (!bytes.length || bytes.byteLength > MAX_MEDIA_BYTES) return null;
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes[0] === 0x02) {
    if (bytes.length !== 5) return null;
    return { type: 'epoch', epoch: data.getUint32(1, false) };
  }
  if (bytes[0] !== 0x01 || bytes.length <= 14) return null;
  // WebCodecs timestamps are microseconds; do not silently lose precision.
  const t = data.getBigUint64(6, false);
  if (t > BigInt(Math.floor(Number.MAX_SAFE_INTEGER / 1000))) return null;
  return {
    type: 'media',
    epoch: data.getUint32(2, false),
    keyframe: !!(bytes[1] & 1),
    timestampMs: Number(t),
    payload: bytes.subarray(14)
  };
}
