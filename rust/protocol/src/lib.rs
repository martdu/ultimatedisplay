use bytes::{Buf, BufMut, Bytes, BytesMut};
use thiserror::Error;

pub const MAGIC: [u8; 2] = [0x44, 0x42]; // "DB"
pub const PROTOCOL_VERSION: u8 = 0x01;
pub const HEADER_LEN: usize = 16;

pub const DEFAULT_LAN_PORT: u16 = 8764;
pub const DEFAULT_WS_PORT: u16 = 8765;

#[derive(Debug, Error)]
pub enum ProtocolError {
    #[error("invalid magic header")]
    InvalidMagic,
    #[error("unsupported protocol version: {0}")]
    UnsupportedVersion(u8),
    #[error("unknown packet type: {0}")]
    UnknownPacketType(u8),
    #[error("truncated frame (expected {expected} bytes, got {actual})")]
    Truncated { expected: usize, actual: usize },
}

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PacketType {
    Handshake = 0x01,
    DisplayConfig = 0x02,
    VideoFrame = 0x10,
    KeyframeRequest = 0x11,
    JpegFrame = 0x12,
    TouchEvent = 0x20,
    KeyEvent = 0x21,
    NavAction = 0x22,
    Ping = 0x30,
    Pong = 0x31,
}

impl TryFrom<u8> for PacketType {
    type Error = ProtocolError;

    fn try_from(v: u8) -> Result<Self, Self::Error> {
        match v {
            0x01 => Ok(Self::Handshake),
            0x02 => Ok(Self::DisplayConfig),
            0x10 => Ok(Self::VideoFrame),
            0x11 => Ok(Self::KeyframeRequest),
            0x12 => Ok(Self::JpegFrame),
            0x20 => Ok(Self::TouchEvent),
            0x21 => Ok(Self::KeyEvent),
            0x22 => Ok(Self::NavAction),
            0x30 => Ok(Self::Ping),
            0x31 => Ok(Self::Pong),
            other => Err(ProtocolError::UnknownPacketType(other)),
        }
    }
}

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VideoCodec {
    H264 = 1,
    Hevc = 2,
    Av1 = 3,
}

#[derive(Debug, Clone, Copy)]
pub struct DisplayConfig {
    pub width: u16,
    pub height: u16,
    pub dpi: u16,
    pub fps: u16,
    pub bitrate_bps: u32,
    pub codec: VideoCodec,
    pub low_latency: bool,
}

impl Default for DisplayConfig {
    fn default() -> Self {
        Self {
            width: 1920,
            height: 1200,
            dpi: 240,
            fps: 60,
            bitrate_bps: 16000000,
            codec: VideoCodec::H264,
            low_latency: true,
        }
    }
}

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum TouchAction {
    Down = 0,
    Move = 1,
    Up = 2,
    Cancel = 3,
}

#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ToolType {
    Finger = 1,
    Stylus = 2,
    Mouse = 3,
}

#[derive(Debug, Clone, Copy)]
pub struct TouchPacket {
    pub action: TouchAction,
    pub pointer_id: u8,
    pub tool_type: ToolType,
    pub pointer_count: u8,
    pub norm_x: u16,
    pub norm_y: u16,
    pub pressure: u16,
    pub tilt: u16,
}

#[derive(Debug, Clone, Copy)]
pub struct ClientDisplayRequest {
    pub width: u16,
    pub height: u16,
    pub dpi: u16,
    pub fps: u16,
    pub quality: u8,
    pub bitrate_mbps: u8,
}

#[derive(Debug, Clone, Copy)]
pub struct FrameHeader {
    pub packet_type: PacketType,
    pub seq: u32,
    pub pts_us: u32,
    pub payload_len: u32,
}

impl FrameHeader {
    #[inline]
    pub fn encode_into(&self, dst: &mut BytesMut) {
        dst.put_slice(&MAGIC);
        dst.put_u8(PROTOCOL_VERSION);
        dst.put_u8(self.packet_type as u8);
        dst.put_u32(self.seq);
        dst.put_u32(self.pts_us);
        dst.put_u32(self.payload_len);
    }

    #[inline]
    pub fn decode(mut src: &[u8]) -> Result<Self, ProtocolError> {
        if src.len() < HEADER_LEN {
            return Err(ProtocolError::Truncated {
                expected: HEADER_LEN,
                actual: src.len(),
            });
        }
        if src[0] != MAGIC[0] || src[1] != MAGIC[1] {
            return Err(ProtocolError::InvalidMagic);
        }
        let version = src[2];
        if version != PROTOCOL_VERSION {
            return Err(ProtocolError::UnsupportedVersion(version));
        }
        let packet_type = PacketType::try_from(src[3])?;
        src.advance(4);
        let seq = src.get_u32();
        let pts_us = src.get_u32();
        let payload_len = src.get_u32();
        Ok(Self {
            packet_type,
            seq,
            pts_us,
            payload_len,
        })
    }
}

pub fn encode_video_frame_with_prefix(
    seq: u32,
    pts_us: u32,
    is_keyframe: bool,
    is_csd: bool,
    codec: VideoCodec,
    csd_prefix: Option<&[u8]>,
    nal_bytes: &[u8],
    out: &mut BytesMut,
) {
    out.clear();
    let prefix_len = csd_prefix.map_or(0, |p| p.len());
    let payload_len = (4 + prefix_len + nal_bytes.len()) as u32;
    out.reserve(HEADER_LEN + payload_len as usize);

    FrameHeader {
        packet_type: PacketType::VideoFrame,
        seq,
        pts_us,
        payload_len,
    }
    .encode_into(out);

    let mut flags = 0u8;
    if is_keyframe {
        flags |= 0x01;
    }
    if is_csd {
        flags |= 0x02;
    }
    out.put_u8(flags);
    out.put_u8(codec as u8);
    out.put_u16(0);
    if let Some(prefix) = csd_prefix {
        out.put_slice(prefix);
    }
    out.put_slice(nal_bytes);
}

/// Verpackt ein JPEG-Frame (0x12) für universelle Browser-Kompatibilität über unverschlüsseltes LAN-HTTP.
pub fn encode_jpeg_frame(seq: u32, pts_us: u32, jpeg_bytes: &[u8], out: &mut BytesMut) {
    out.clear();
    let payload_len = jpeg_bytes.len() as u32;
    out.reserve(HEADER_LEN + jpeg_bytes.len());
    FrameHeader {
        packet_type: PacketType::JpegFrame,
        seq,
        pts_us,
        payload_len,
    }
    .encode_into(out);
    out.put_slice(jpeg_bytes);
}

pub fn encode_touch_packet(seq: u32, pts_us: u32, t: TouchPacket) -> Vec<u8> {
    let mut out = BytesMut::with_capacity(HEADER_LEN + 12);
    FrameHeader {
        packet_type: PacketType::TouchEvent,
        seq,
        pts_us,
        payload_len: 12,
    }
    .encode_into(&mut out);
    out.put_u8(t.action as u8);
    out.put_u8(t.pointer_id);
    out.put_u8(t.tool_type as u8);
    out.put_u8(t.pointer_count);
    out.put_u16(t.norm_x);
    out.put_u16(t.norm_y);
    out.put_u16(t.pressure);
    out.put_u16(t.tilt);
    out.to_vec()
}

pub fn encode_nav_packet(seq: u32, pts_us: u32, nav_cmd: u8) -> Vec<u8> {
    let mut out = BytesMut::with_capacity(HEADER_LEN + 4);
    FrameHeader {
        packet_type: PacketType::NavAction,
        seq,
        pts_us,
        payload_len: 4,
    }
    .encode_into(&mut out);
    out.put_u8(nav_cmd);
    out.put_u8(0);
    out.put_u16(0);
    out.to_vec()
}

pub fn encode_keyframe_request(seq: u32) -> Vec<u8> {
    let mut out = BytesMut::with_capacity(HEADER_LEN + 1);
    FrameHeader {
        packet_type: PacketType::KeyframeRequest,
        seq,
        pts_us: 0,
        payload_len: 1,
    }
    .encode_into(&mut out);
    out.put_u8(1); // 1 = Hardware H.264/HEVC
    out.to_vec()
}

pub fn decode_touch_payload(mut payload: Bytes) -> Result<TouchPacket, ProtocolError> {
    if payload.len() < 12 {
        return Err(ProtocolError::Truncated {
            expected: 12,
            actual: payload.len(),
        });
    }
    let action = match payload.get_u8() {
        0 => TouchAction::Down,
        1 => TouchAction::Move,
        2 => TouchAction::Up,
        _ => TouchAction::Cancel,
    };
    let pointer_id = payload.get_u8();
    let tool_type = match payload.get_u8() {
        2 => ToolType::Stylus,
        3 => ToolType::Mouse,
        _ => ToolType::Finger,
    };
    let pointer_count = payload.get_u8();
    let norm_x = payload.get_u16();
    let norm_y = payload.get_u16();
    let pressure = payload.get_u16();
    let tilt = payload.get_u16();

    Ok(TouchPacket {
        action,
        pointer_id,
        tool_type,
        pointer_count,
        norm_x,
        norm_y,
        pressure,
        tilt,
    })
}

pub fn encode_display_config_packet(seq: u32, pts_us: u32, req: ClientDisplayRequest) -> Vec<u8> {
    let mut out = BytesMut::with_capacity(HEADER_LEN + 12);
    FrameHeader {
        packet_type: PacketType::DisplayConfig,
        seq,
        pts_us,
        payload_len: 12,
    }
    .encode_into(&mut out);
    out.put_u16(req.width);
    out.put_u16(req.height);
    out.put_u16(req.dpi);
    out.put_u16(req.fps);
    out.put_u8(req.quality);
    out.put_u8(req.bitrate_mbps);
    out.put_u16(0);
    out.to_vec()
}

pub fn decode_display_config_payload(mut payload: Bytes) -> Result<ClientDisplayRequest, ProtocolError> {
    if payload.len() < 10 {
        return Err(ProtocolError::Truncated {
            expected: 10,
            actual: payload.len(),
        });
    }
    let width = payload.get_u16();
    let height = payload.get_u16();
    let dpi = payload.get_u16();
    let fps = payload.get_u16();
    let quality = payload.get_u8();
    let bitrate_mbps = payload.get_u8();
    Ok(ClientDisplayRequest {
        width,
        height,
        dpi,
        fps,
        quality,
        bitrate_mbps,
    })
}
