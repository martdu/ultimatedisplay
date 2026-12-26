import { TouchAction, ToolType, VideoCodec } from '../types/project';

/**
 * UltimateDisplay v1 Binary Wire Protocol
 * Identical byte layout to `rust/protocol/src/lib.rs` (Big-Endian / Network Byte Order)
 *
 * Header (16 bytes):
 *   [0..2]   Magic: 0x44 0x42 ("DB")
 *   [2]      Version: 0x01
 *   [3]      PacketType
 *   [4..8]   Sequence (u32)
 *   [8..12]  Timestamp low / pts_us (u32)
 *   [12..16] Payload length (u32)
 */
export const PROTOCOL_MAGIC_0 = 0x44; // 'D'
export const PROTOCOL_MAGIC_1 = 0x42; // 'B'
export const PROTOCOL_VERSION = 0x01;
export const HEADER_SIZE = 16;

export enum PacketType {
  Handshake = 0x01,
  DisplayConfig = 0x02,
  VideoFrame = 0x10,
  KeyframeRequest = 0x11,
  TouchEvent = 0x20,
  KeyEvent = 0x21,
  NavAction = 0x22,
  Ping = 0x30,
  Pong = 0x31,
}

export enum NavCommand {
  Back = 1,
  Home = 2,
  Recents = 3,
  Rotate = 4,
  Screenshot = 5,
}

const ACTION_CODE: Record<TouchAction, number> = {
  down: 0,
  move: 1,
  up: 2,
  cancel: 3,
};

const TOOL_CODE: Record<ToolType, number> = {
  finger: 1,
  stylus: 2,
  mouse: 3,
};

const CODEC_CODE: Record<VideoCodec, number> = {
  h264: 1,
  hevc: 2,
  av1: 3,
};

let seqCounter = 1;

function nextSeq(): number {
  seqCounter = (seqCounter + 1) >>> 0;
  return seqCounter;
}

function writeHeader(
  view: DataView,
  type: PacketType,
  payloadLen: number,
  ptsUs = Math.floor(performance.now() * 1000) >>> 0
): void {
  view.setUint8(0, PROTOCOL_MAGIC_0);
  view.setUint8(1, PROTOCOL_MAGIC_1);
  view.setUint8(2, PROTOCOL_VERSION);
  view.setUint8(3, type);
  view.setUint32(4, nextSeq(), false);
  view.setUint32(8, ptsUs, false);
  view.setUint32(12, payloadLen, false);
}

/**
 * Encodes a single-pointer or multi-pointer touch event (16B header + 12B payload = 28B)
 * Normalized coordinates: 0..65535 (sub-pixel precision without floating-point variance)
 */
export function encodeTouchPacket(params: {
  action: TouchAction;
  pointerId: number;
  normX: number;
  normY: number;
  pressure: number;
  toolType: ToolType;
}): Uint8Array<ArrayBuffer> {
  const payloadLen = 12;
  const arrayBuf = new ArrayBuffer(HEADER_SIZE + payloadLen);
  const buf = new Uint8Array(arrayBuf);
  const view = new DataView(arrayBuf);

  writeHeader(view, PacketType.TouchEvent, payloadLen);

  const clampedX = Math.max(0, Math.min(1, params.normX));
  const clampedY = Math.max(0, Math.min(1, params.normY));
  const clampedP = Math.max(0, Math.min(1, params.pressure));

  view.setUint8(16, ACTION_CODE[params.action]);
  view.setUint8(17, params.pointerId & 0xff);
  view.setUint8(18, TOOL_CODE[params.toolType]);
  view.setUint8(19, 1); // pointer count
  view.setUint16(20, Math.round(clampedX * 65535), false);
  view.setUint16(22, Math.round(clampedY * 65535), false);
  view.setUint16(24, Math.round(clampedP * 65535), false);
  view.setUint16(26, 0, false); // reserved / tilt

  return buf;
}

/**
 * Encodes an Android navigation command (Back, Home, Recents, Rotate)
 */
export function encodeNavPacket(command: NavCommand): Uint8Array<ArrayBuffer> {
  const payloadLen = 4;
  const arrayBuf = new ArrayBuffer(HEADER_SIZE + payloadLen);
  const buf = new Uint8Array(arrayBuf);
  const view = new DataView(arrayBuf);

  writeHeader(view, PacketType.NavAction, payloadLen);
  view.setUint8(16, command);
  view.setUint8(17, 0);
  view.setUint16(18, 0, false);
  return buf;
}

/**
 * Encodes a keyboard event (Android keycode + down/up + metastate)
 */
export function encodeKeyPacket(keyCode: number, isDown: boolean, metaState = 0): Uint8Array<ArrayBuffer> {
  const payloadLen = 8;
  const arrayBuf = new ArrayBuffer(HEADER_SIZE + payloadLen);
  const buf = new Uint8Array(arrayBuf);
  const view = new DataView(arrayBuf);

  writeHeader(view, PacketType.KeyEvent, payloadLen);
  view.setUint8(16, isDown ? 0 : 1);
  view.setUint8(17, 0);
  view.setUint16(18, keyCode & 0xffff, false);
  view.setUint32(20, metaState >>> 0, false);
  return buf;
}

/**
 * Encodes a DisplayConfig negotiation packet sent upon connection
 */
export function encodeDisplayConfig(params: {
  width: number;
  height: number;
  dpi: number;
  fps: number;
  bitrateMbps: number;
  codec: VideoCodec;
}): Uint8Array<ArrayBuffer> {
  const payloadLen = 16;
  const arrayBuf = new ArrayBuffer(HEADER_SIZE + payloadLen);
  const buf = new Uint8Array(arrayBuf);
  const view = new DataView(arrayBuf);

  writeHeader(view, PacketType.DisplayConfig, payloadLen);
  view.setUint16(16, params.width, false);
  view.setUint16(18, params.height, false);
  view.setUint16(20, params.dpi, false);
  view.setUint16(22, params.fps, false);
  view.setUint32(24, Math.round(params.bitrateMbps * 1_000_000), false);
  view.setUint8(28, CODEC_CODE[params.codec]);
  view.setUint8(29, 0x01); // low-latency flag
  view.setUint16(30, 0, false);
  return buf;
}

export interface DecodedFrame {
  type: PacketType;
  seq: number;
  ptsUs: number;
  payload: Uint8Array<ArrayBuffer>;
  isKeyframe?: boolean;
  codecId?: number;
}

export function decodeServerPacket(data: ArrayBuffer): DecodedFrame | null {
  if (data.byteLength < HEADER_SIZE) return null;
  const view = new DataView(data);
  if (view.getUint8(0) !== PROTOCOL_MAGIC_0 || view.getUint8(1) !== PROTOCOL_MAGIC_1) {
    return null;
  }
  const type = view.getUint8(3) as PacketType;
  const seq = view.getUint32(4, false);
  const ptsUs = view.getUint32(8, false);
  const payloadLen = view.getUint32(12, false);

  if (data.byteLength < HEADER_SIZE + payloadLen) return null;

  if (type === PacketType.VideoFrame && payloadLen >= 4) {
    const flags = view.getUint8(16);
    const codecId = view.getUint8(17);
    return {
      type,
      seq,
      ptsUs,
      isKeyframe: (flags & 0x01) !== 0,
      codecId,
      payload: new Uint8Array(data, HEADER_SIZE + 4, payloadLen - 4),
    };
  }

  return {
    type,
    seq,
    ptsUs,
    payload: new Uint8Array(data, HEADER_SIZE, payloadLen),
  };
}

export function formatHexPreview(bytes: Uint8Array, maxBytes = 28): string {
  const slice = bytes.subarray(0, Math.min(bytes.length, maxBytes));
  const hex = Array.from(slice)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join(' ');
  return bytes.length > maxBytes ? `${hex} …` : hex;
}
