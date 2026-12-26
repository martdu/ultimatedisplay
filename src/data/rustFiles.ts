import { ProjectConfig, ProjectFile } from '../types/project';

export function buildRustFiles(cfg: ProjectConfig): ProjectFile[] {
  const codecVariant =
    cfg.codec === 'hevc' ? 'VideoCodec::Hevc' : cfg.codec === 'av1' ? 'VideoCodec::Av1' : 'VideoCodec::H264';
  const jniPkgPrefix = cfg.appPackageBase.replace(/\./g, '_');

  return [
    {
      path: 'Cargo.toml',
      name: 'Cargo.toml',
      category: 'root',
      language: 'toml',
      summary: 'Rust-Workspace mit optimiertem LTO-Release-Profil für ARM64-Android-Libraries.',
      content: `[workspace]
resolver = "2"
members = [
    "rust/protocol",
    "rust/transport",
    "rust/jni-bridge",
]

[workspace.package]
version = "0.3.0"
edition = "2021"
license = "Apache-2.0"

[profile.release]
opt-level = 3
lto = "thin"
codegen-units = 1
panic = "abort"
strip = "symbols"
`,
    },
    {
      path: 'rust/protocol/Cargo.toml',
      name: 'Cargo.toml',
      category: 'rust-protocol',
      language: 'toml',
      summary: 'Zero-Copy Binärprotokoll für H.264/HEVC-NALUs, HTTP-JPEG-Frames, Touch & Navigation.',
      content: `[package]
name = "ultimatedisplay-protocol"
version.workspace = true
edition.workspace = true

[dependencies]
bytes = "1.7"
thiserror = "2.0"
`,
    },
    {
      path: 'rust/protocol/src/lib.rs',
      name: 'lib.rs',
      category: 'rust-protocol',
      language: 'rust',
      summary: 'Kompaktes 16-Byte Framing für H.264/HEVC (0x10), JPEG-Browser-Stream (0x12), Touch (0x20) & Nav (0x22).',
      content: `use bytes::{Buf, BufMut, Bytes, BytesMut};
use thiserror::Error;

pub const MAGIC: [u8; 2] = [0x44, 0x42]; // "DB"
pub const PROTOCOL_VERSION: u8 = 0x01;
pub const HEADER_LEN: usize = 16;

pub const DEFAULT_LAN_PORT: u16 = ${cfg.lanPort};
pub const DEFAULT_WS_PORT: u16 = ${cfg.wsPort};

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
            width: ${cfg.width},
            height: ${cfg.height},
            dpi: ${cfg.dpi},
            fps: ${cfg.fps},
            bitrate_bps: ${Math.round(cfg.bitrateMbps * 1_000_000)},
            codec: ${codecVariant},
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
`,
    },
    {
      path: 'rust/transport/Cargo.toml',
      name: 'Cargo.toml',
      category: 'rust-transport',
      language: 'toml',
      summary: 'Asynchroner Tokio-Transport: USB-C AOA v2 FD-I/O, TCP_NODELAY LAN-Server, WebSocket & mDNS.',
      content: `[package]
name = "ultimatedisplay-transport"
version.workspace = true
edition.workspace = true

[dependencies]
ultimatedisplay-protocol = { path = "../protocol" }
bytes = "1.7"
libc = "0.2"
tokio = { version = "1.43", features = ["rt-multi-thread", "net", "io-util", "sync", "time"] }
tokio-tungstenite = "0.26"
futures-util = "0.3"
mdns-sd = "0.13"
`,
    },
    {
      path: 'rust/transport/src/lib.rs',
      name: 'lib.rs',
      category: 'rust-transport',
      language: 'rust',
      summary: 'Zentraler Broadcast-Hub mit SPS/PPS-, Keyframe- & JPEG-Cache für sofortiges Bild.',
      content: `pub mod lan_client;
pub mod lan_server;
pub mod usb_aoa;

use bytes::Bytes;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tokio::sync::{broadcast, mpsc};
use ultimatedisplay_protocol::{ClientDisplayRequest, TouchPacket};

#[derive(Clone)]
pub struct StreamHub {
    pub video_tx: broadcast::Sender<Bytes>,
    pub input_tx: mpsc::UnboundedSender<InputCommand>,
    pub raw_csd: Arc<Mutex<Option<Bytes>>>,
    pub framed_csd: Arc<Mutex<Option<Bytes>>>,
    pub last_keyframe: Arc<Mutex<Option<Bytes>>>,
    pub last_jpeg: Arc<Mutex<Option<Bytes>>>,
    pub usb_active: Arc<AtomicBool>,
    pub lan_clients: Arc<AtomicU32>,
    pub web_clients: Arc<AtomicU32>,
}

#[derive(Debug, Clone)]
pub enum InputCommand {
    Touch(TouchPacket),
    Key { key_code: u16, is_down: bool, meta_state: u32 },
    Nav(u8),
    RequestKeyframe,
    SetJpegMode(bool),
    SetDisplayConfig(ClientDisplayRequest),
    TransportStatus { usb_active: bool, lan_clients: u32, web_clients: u32 },
}

impl StreamHub {
    pub fn new() -> (Self, mpsc::UnboundedReceiver<InputCommand>) {
        let (video_tx, _) = broadcast::channel(4);
        let (input_tx, input_rx) = mpsc::unbounded_channel();
        (
            Self {
                video_tx,
                input_tx,
                raw_csd: Arc::new(Mutex::new(None)),
                framed_csd: Arc::new(Mutex::new(None)),
                last_keyframe: Arc::new(Mutex::new(None)),
                last_jpeg: Arc::new(Mutex::new(None)),
                usb_active: Arc::new(AtomicBool::new(false)),
                lan_clients: Arc::new(AtomicU32::new(0)),
                web_clients: Arc::new(AtomicU32::new(0)),
            },
            input_rx,
        )
    }

    pub fn emit_transport_status(&self) {
        let _ = self.input_tx.send(InputCommand::TransportStatus {
            usb_active: self.usb_active.load(Ordering::Relaxed),
            lan_clients: self.lan_clients.load(Ordering::Relaxed),
            web_clients: self.web_clients.load(Ordering::Relaxed),
        });
    }

    pub fn set_usb_active(&self, active: bool) {
        self.usb_active.store(active, Ordering::Relaxed);
        self.emit_transport_status();
    }

    pub fn inc_lan_clients(&self) {
        self.lan_clients.fetch_add(1, Ordering::Relaxed);
        self.emit_transport_status();
    }

    pub fn dec_lan_clients(&self) {
        let _ = self.lan_clients.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |v| {
            Some(v.saturating_sub(1))
        });
        self.emit_transport_status();
    }

    pub fn inc_web_clients(&self) {
        self.web_clients.fetch_add(1, Ordering::Relaxed);
        self.emit_transport_status();
    }

    pub fn dec_web_clients(&self) {
        let _ = self.web_clients.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |v| {
            Some(v.saturating_sub(1))
        });
        self.emit_transport_status();
    }

    pub fn store_raw_csd(&self, raw: Bytes) {
        if let Ok(mut guard) = self.raw_csd.lock() {
            *guard = Some(raw);
        }
    }

    pub fn get_raw_csd(&self) -> Option<Bytes> {
        self.raw_csd.lock().ok().and_then(|g| g.clone())
    }

    pub fn store_framed_csd(&self, pkt: Bytes) {
        if let Ok(mut guard) = self.framed_csd.lock() {
            *guard = Some(pkt);
        }
    }

    pub fn get_framed_csd(&self) -> Option<Bytes> {
        self.framed_csd.lock().ok().and_then(|g| g.clone())
    }

    pub fn store_last_keyframe(&self, pkt: Bytes) {
        if let Ok(mut guard) = self.last_keyframe.lock() {
            *guard = Some(pkt);
        }
    }

    pub fn get_last_keyframe(&self) -> Option<Bytes> {
        self.last_keyframe.lock().ok().and_then(|g| g.clone())
    }

    pub fn store_last_jpeg(&self, pkt: Bytes) {
        if let Ok(mut guard) = self.last_jpeg.lock() {
            *guard = Some(pkt);
        }
    }

    pub fn get_last_jpeg(&self) -> Option<Bytes> {
        self.last_jpeg.lock().ok().and_then(|g| g.clone())
    }

    #[inline]
    pub fn publish_video_packet(&self, packet: Bytes) {
        let _ = self.video_tx.send(packet);
    }
}
`,
    },
    {
      path: 'rust/transport/src/usb_aoa.rs',
      name: 'usb_aoa.rs',
      category: 'rust-transport',
      language: 'rust',
      summary: 'Hochperformanter USB-C AOA v2 Bulk-Transport direkt über den Android File-Descriptor.',
      content: `use crate::{InputCommand, StreamHub};
use bytes::{Bytes, BytesMut};
use std::os::fd::RawFd;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Arc;
use tokio::sync::broadcast;
use ultimatedisplay_protocol::{
    decode_display_config_payload, decode_touch_payload, FrameHeader, PacketType, HEADER_LEN,
};

static USB_GEN: AtomicU64 = AtomicU64::new(0);
const USB_MAX_CHUNK: usize = 16 * 1024;

struct FdGuard {
    fd: RawFd,
}

impl Drop for FdGuard {
    fn drop(&mut self) {
        if self.fd >= 0 {
            unsafe {
                libc::close(self.fd);
            }
        }
    }
}

pub struct UsbAoaLink {
    fd: RawFd,
}

impl UsbAoaLink {
    pub fn from_raw_fd(fd: RawFd) -> Self {
        Self { fd }
    }

    pub fn spawn_host_loops(self, hub: StreamHub) {
        let gen = USB_GEN.fetch_add(1, Ordering::SeqCst) + 1;
        let fd_guard = Arc::new(FdGuard { fd: self.fd });
        let alive = Arc::new(AtomicBool::new(true));
        hub.set_usb_active(true);

        let fd_tx = Arc::clone(&fd_guard);
        let alive_tx = Arc::clone(&alive);
        let mut video_rx = hub.video_tx.subscribe();
        let input_tx = hub.input_tx.clone();
        let hub_tx = hub.clone();

        std::thread::Builder::new()
            .name("db-usb-tx".into())
            .spawn(move || {
                let _ = input_tx.send(InputCommand::SetJpegMode(false));
                if let Some(csd) = hub_tx.get_framed_csd() {
                    let _ = write_all_fd(fd_tx.fd, &csd);
                }
                if let Some(kf) = hub_tx.get_last_keyframe() {
                    let _ = write_all_fd(fd_tx.fd, &kf);
                } else if let Some(jpg) = hub_tx.get_last_jpeg() {
                    let _ = write_all_fd(fd_tx.fd, &jpg);
                }
                let _ = input_tx.send(InputCommand::RequestKeyframe);

                while alive_tx.load(Ordering::Relaxed) && USB_GEN.load(Ordering::Relaxed) == gen {
                    match video_rx.blocking_recv() {
                        Ok(mut frame) => {
                            if frame.len() > 3 && frame[3] == PacketType::JpegFrame as u8 {
                                while let Ok(newer) = video_rx.try_recv() {
                                    frame = newer;
                                }
                            }
                            if write_all_fd(fd_tx.fd, &frame).is_err() {
                                break;
                            }
                        }
                        Err(broadcast::error::RecvError::Lagged(_)) => {
                            let _ = input_tx.send(InputCommand::RequestKeyframe);
                        }
                        Err(broadcast::error::RecvError::Closed) => break,
                    }
                }
                alive_tx.store(false, Ordering::Relaxed);
                if USB_GEN.load(Ordering::Relaxed) == gen {
                    hub_tx.set_usb_active(false);
                }
            })
            .expect("spawn usb tx thread");

        let fd_rx = Arc::clone(&fd_guard);
        let alive_rx = Arc::clone(&alive);
        let hub_rx = hub;
        std::thread::Builder::new()
            .name("db-usb-rx".into())
            .spawn(move || {
                let mut hdr_buf = [0u8; HEADER_LEN];
                let mut payload_buf = BytesMut::with_capacity(1024);

                while alive_rx.load(Ordering::Relaxed) && USB_GEN.load(Ordering::Relaxed) == gen {
                    if read_exact_fd(fd_rx.fd, &mut hdr_buf).is_err() {
                        break;
                    }
                    let Ok(hdr) = FrameHeader::decode(&hdr_buf) else {
                        continue;
                    };
                    let len = hdr.payload_len as usize;
                    if len > 1024 * 1024 {
                        break;
                    }
                    payload_buf.resize(len, 0);
                    if read_exact_fd(fd_rx.fd, &mut payload_buf[..len]).is_err() {
                        break;
                    }
                    let payload = Bytes::copy_from_slice(&payload_buf[..len]);
                    match hdr.packet_type {
                        PacketType::TouchEvent => {
                            if let Ok(touch) = decode_touch_payload(payload) {
                                let _ = hub_rx.input_tx.send(InputCommand::Touch(touch));
                            }
                        }
                        PacketType::NavAction if !payload.is_empty() => {
                            let _ = hub_rx.input_tx.send(InputCommand::Nav(payload[0]));
                        }
                        PacketType::KeyframeRequest => {
                            if payload.first() == Some(&2) {
                                let _ = hub_rx.input_tx.send(InputCommand::SetJpegMode(true));
                            } else if payload.first() == Some(&1) {
                                let _ = hub_rx.input_tx.send(InputCommand::SetJpegMode(false));
                            }
                            let _ = hub_rx.input_tx.send(InputCommand::RequestKeyframe);
                        }
                        PacketType::DisplayConfig => {
                            if let Ok(req) = decode_display_config_payload(payload) {
                                let _ = hub_rx.input_tx.send(InputCommand::SetDisplayConfig(req));
                            }
                        }
                        _ => {}
                    }
                }
                alive_rx.store(false, Ordering::Relaxed);
                if USB_GEN.load(Ordering::Relaxed) == gen {
                    hub_rx.set_usb_active(false);
                }
            })
            .expect("spawn usb rx thread");
    }
}

fn write_all_fd(fd: RawFd, mut data: &[u8]) -> std::io::Result<()> {
    while !data.is_empty() {
        let chunk_len = data.len().min(USB_MAX_CHUNK);
        let written = unsafe { libc::write(fd, data.as_ptr().cast(), chunk_len) };
        if written < 0 {
            let err = std::io::Error::last_os_error();
            if err.kind() == std::io::ErrorKind::Interrupted {
                continue;
            }
            return Err(err);
        }
        if written == 0 {
            return Err(std::io::Error::new(std::io::ErrorKind::WriteZero, "usb fd closed"));
        }
        data = &data[written as usize..];
    }
    Ok(())
}

fn read_exact_fd(fd: RawFd, mut dst: &mut [u8]) -> std::io::Result<()> {
    while !dst.is_empty() {
        let chunk_len = dst.len().min(USB_MAX_CHUNK);
        let n = unsafe { libc::read(fd, dst.as_mut_ptr().cast(), chunk_len) };
        if n < 0 {
            let err = std::io::Error::last_os_error();
            if err.kind() == std::io::ErrorKind::Interrupted {
                continue;
            }
            return Err(err);
        }
        if n == 0 {
            return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "usb fd eof"));
        }
        dst = &mut dst[n as usize..];
    }
    Ok(())
}
`,
    },
    {
      path: 'rust/transport/src/lan_server.rs',
      name: 'lan_server.rs',
      category: 'rust-transport',
      language: 'rust',
      summary: 'Dual-Server: Native TCP_NODELAY (H.264) + HTTP/WebSocket-Browser-Server mit automatischer JPEG/WebCodecs-Umschaltung.',
      content: `use crate::{InputCommand, StreamHub};
use bytes::Bytes;
use futures_util::{SinkExt, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message;
use ultimatedisplay_protocol::{
    decode_display_config_payload, decode_touch_payload, FrameHeader, PacketType, HEADER_LEN,
};

const EMBEDDED_WEB_CLIENT: &str = include_str!("../../../web-client/index.html");

pub async fn start_lan_servers(
    native_port: u16,
    ws_port: u16,
    device_name: &str,
    hub: StreamHub,
) -> std::io::Result<()> {
    if let Ok(mdns) = ServiceDaemon::new() {
        let service_type = "_ultimatedisplay._tcp.local.";
        let host_label = format!("{}.local.", device_name.replace(' ', "-"));
        let ws_port_str = ws_port.to_string();
        let props = [("ws_port", ws_port_str.as_str())];
        if let Ok(info) = ServiceInfo::new(
            service_type,
            device_name,
            &host_label,
            "",
            native_port,
            &props[..],
        ) {
            let _ = mdns.register(info);
        }
    }

    let native_listener = TcpListener::bind(("0.0.0.0", native_port)).await?;
    let hub_native = hub.clone();
    tokio::spawn(async move {
        while let Ok((stream, _addr)) = native_listener.accept().await {
            let _ = stream.set_nodelay(true);
            let client_hub = hub_native.clone();
            tokio::spawn(handle_native_client(stream, client_hub));
        }
    });

    let ws_listener = TcpListener::bind(("0.0.0.0", ws_port)).await?;
    tokio::spawn(async move {
        while let Ok((stream, _addr)) = ws_listener.accept().await {
            let _ = stream.set_nodelay(true);
            let client_hub = hub.clone();
            tokio::spawn(handle_http_or_ws(stream, client_hub));
        }
    });

    Ok(())
}

struct LanClientGuard(StreamHub);
impl Drop for LanClientGuard {
    fn drop(&mut self) {
        self.0.dec_lan_clients();
    }
}

struct WebClientGuard(StreamHub);
impl Drop for WebClientGuard {
    fn drop(&mut self) {
        self.0.dec_web_clients();
    }
}

async fn handle_native_client(stream: TcpStream, hub: StreamHub) {
    hub.inc_lan_clients();
    let _guard = LanClientGuard(hub.clone());

    let (mut reader, mut writer) = stream.into_split();
    let mut video_rx = hub.video_tx.subscribe();
    let input_tx = hub.input_tx.clone();
    let initial_csd = hub.get_framed_csd();
    let initial_kf = hub.get_last_keyframe();
    let initial_jpeg = hub.get_last_jpeg();
    let input_tx_loop = input_tx.clone();
    let _ = input_tx.send(InputCommand::SetJpegMode(false));
    let _ = input_tx.send(InputCommand::RequestKeyframe);

    let tx_task = tokio::spawn(async move {
        if let Some(csd) = initial_csd {
            if writer.write_all(&csd).await.is_err() {
                return;
            }
        }
        if let Some(kf) = initial_kf {
            if writer.write_all(&kf).await.is_err() {
                return;
            }
        } else if let Some(jpg) = initial_jpeg {
            if writer.write_all(&jpg).await.is_err() {
                return;
            }
        }
        loop {
            let mut latest = match video_rx.recv().await {
                Ok(frame) => frame,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    let _ = input_tx_loop.send(InputCommand::RequestKeyframe);
                    continue;
                }
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            };
            if latest.len() > 3 && latest[3] == PacketType::JpegFrame as u8 {
                while let Ok(newer) = video_rx.try_recv() {
                    latest = newer;
                }
            }
            if writer.write_all(&latest).await.is_err() {
                break;
            }
        }
    });

    let mut hdr_buf = [0u8; HEADER_LEN];
    while reader.read_exact(&mut hdr_buf).await.is_ok() {
        let Ok(hdr) = FrameHeader::decode(&hdr_buf) else {
            break;
        };
        let mut payload = vec![0u8; hdr.payload_len as usize];
        if reader.read_exact(&mut payload).await.is_err() {
            break;
        }
        dispatch_input_packet(hdr.packet_type, Bytes::from(payload), &input_tx);
    }

    tx_task.abort();
}

async fn handle_http_or_ws(mut stream: TcpStream, hub: StreamHub) {
    let mut peek_buf = [0u8; 4096];
    let Ok(n) = stream.peek(&mut peek_buf).await else {
        return;
    };
    if n == 0 {
        return;
    }
    let head = String::from_utf8_lossy(&peek_buf[..n]);

    if !head.to_ascii_lowercase().contains("upgrade: websocket") {
        // Eingehende HTTP-Header vollständig aus dem Kernel-Puffer lesen, damit TCP kein RST sendet!
        let mut req_buf = vec![0u8; n.max(1)];
        let _ = stream.read(&mut req_buf).await;

        if head.starts_with("GET /favicon.ico") {
            let _ = stream
                .write_all(b"HTTP/1.1 204 No Content\\r\\nConnection: close\\r\\n\\r\\n")
                .await;
            let _ = stream.flush().await;
            let _ = stream.shutdown().await;
            return;
        }

        let response = format!(
            "HTTP/1.1 200 OK\\r\\nContent-Type: text/html; charset=utf-8\\r\\nContent-Length: {}\\r\\nCache-Control: no-store\\r\\nConnection: close\\r\\n\\r\\n{}",
            EMBEDDED_WEB_CLIENT.len(),
            EMBEDDED_WEB_CLIENT
        );
        let _ = stream.write_all(response.as_bytes()).await;
        let _ = stream.flush().await;
        let _ = stream.shutdown().await;
        return;
    }

    let Ok(ws_stream) = tokio_tungstenite::accept_async(stream).await else {
        return;
    };

    hub.inc_web_clients();
    let _guard = WebClientGuard(hub.clone());

    let (mut ws_tx, mut ws_rx) = ws_stream.split();
    let mut video_rx = hub.video_tx.subscribe();
    let input_tx = hub.input_tx.clone();
    let initial_kf = hub.get_last_keyframe();
    let initial_jpeg = hub.get_last_jpeg();
    let _ = input_tx.send(InputCommand::RequestKeyframe);

    let send_loop = tokio::spawn(async move {
        if let Some(kf) = initial_kf {
            if ws_tx.send(Message::Binary(kf)).await.is_err() {
                return;
            }
        }
        if let Some(jpg) = initial_jpeg {
            if ws_tx.send(Message::Binary(jpg)).await.is_err() {
                return;
            }
        }
        loop {
            let mut latest = match video_rx.recv().await {
                Ok(frame) => frame,
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
            };
            // Bei gestauten JPEG-Frames (0x12) immer direkt zum allerneuesten Frame springen -> minimale Latenz!
            if latest.len() > 3 && latest[3] == PacketType::JpegFrame as u8 {
                while let Ok(newer) = video_rx.try_recv() {
                    latest = newer;
                }
            }
            if ws_tx.send(Message::Binary(latest)).await.is_err() {
                break;
            }
        }
    });

    while let Some(Ok(msg)) = ws_rx.next().await {
        if let Message::Binary(bin) = msg {
            if bin.len() >= HEADER_LEN {
                if let Ok(hdr) = FrameHeader::decode(&bin[..HEADER_LEN]) {
                    let payload = Bytes::copy_from_slice(&bin[HEADER_LEN..]);
                    dispatch_input_packet(hdr.packet_type, payload, &input_tx);
                }
            }
        }
    }

    send_loop.abort();
}

fn dispatch_input_packet(
    packet_type: PacketType,
    payload: Bytes,
    tx: &tokio::sync::mpsc::UnboundedSender<InputCommand>,
) {
    match packet_type {
        PacketType::TouchEvent => {
            if let Ok(t) = decode_touch_payload(payload) {
                let _ = tx.send(InputCommand::Touch(t));
            }
        }
        PacketType::NavAction if !payload.is_empty() => {
            let _ = tx.send(InputCommand::Nav(payload[0]));
        }
        PacketType::KeyframeRequest => {
            if payload.first() == Some(&2) {
                let _ = tx.send(InputCommand::SetJpegMode(true));
            } else if payload.first() == Some(&1) {
                let _ = tx.send(InputCommand::SetJpegMode(false));
            }
            let _ = tx.send(InputCommand::RequestKeyframe);
        }
        PacketType::DisplayConfig => {
            if let Ok(req) = decode_display_config_payload(payload) {
                let _ = tx.send(InputCommand::SetDisplayConfig(req));
            }
        }
        _ => {}
    }
}
`,
    },
    {
      path: 'rust/transport/src/lan_client.rs',
      name: 'lan_client.rs',
      category: 'rust-transport',
      language: 'rust',
      summary: 'Low-Latency LAN-Receiver-Client für das OnePlus Pad 3 mit sofortigem Touch-Rückkanal.',
      content: `use bytes::BytesMut;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;
use ultimatedisplay_protocol::{encode_keyframe_request, FrameHeader, PacketType, HEADER_LEN};

pub async fn connect_and_stream<F, J>(
    host_addr: &str,
    mut touch_rx: mpsc::UnboundedReceiver<Vec<u8>>,
    mut on_video_frame: F,
    mut on_jpeg_frame: J,
) -> std::io::Result<()>
where
    F: FnMut(u32, bool, bool, &[u8]) + Send + 'static,
    J: FnMut(u32, &[u8]) + Send + 'static,
{
    let stream = TcpStream::connect(host_addr).await?;
    stream.set_nodelay(true)?;
    let (mut reader, mut writer) = stream.into_split();

    let _ = writer.write_all(&encode_keyframe_request(1)).await;

    let tx_task = tokio::spawn(async move {
        while let Some(pkt) = touch_rx.recv().await {
            if writer.write_all(&pkt).await.is_err() {
                break;
            }
        }
    });

    let mut hdr_buf = [0u8; HEADER_LEN];
    let mut payload_buf = BytesMut::with_capacity(512 * 1024);

    while reader.read_exact(&mut hdr_buf).await.is_ok() {
        let Ok(hdr) = FrameHeader::decode(&hdr_buf) else {
            break;
        };
        let len = hdr.payload_len as usize;
        if len > 16 * 1024 * 1024 {
            break;
        }
        payload_buf.resize(len, 0);
        if reader.read_exact(&mut payload_buf[..len]).await.is_err() {
            break;
        }
        if hdr.packet_type == PacketType::VideoFrame && len >= 4 {
            let flags = payload_buf[0];
            let is_keyframe = (flags & 0x01) != 0;
            let is_csd = (flags & 0x02) != 0;
            on_video_frame(hdr.pts_us, is_keyframe, is_csd, &payload_buf[4..len]);
        } else if hdr.packet_type == PacketType::JpegFrame && len > 0 {
            on_jpeg_frame(hdr.pts_us, &payload_buf[..len]);
        }
    }

    tx_task.abort();
    Ok(())
}
`,
    },
    {
      path: 'rust/jni-bridge/Cargo.toml',
      name: 'Cargo.toml',
      category: 'rust-jni',
      language: 'toml',
      summary: 'cdylib Crate kompiliert zu libultimatedisplay.so für Host (Pixel 9a) & Receiver (OnePlus Pad 3).',
      content: `[package]
name = "ultimatedisplay-jni"
version.workspace = true
edition.workspace = true

[lib]
name = "ultimatedisplay"
crate-type = ["cdylib"]

[dependencies]
ultimatedisplay-protocol = { path = "../protocol" }
ultimatedisplay-transport = { path = "../transport" }
jni = "0.21"
bytes = "1.7"
tokio = { version = "1.43", features = ["rt-multi-thread", "sync"] }
android_logger = "0.14"
log = "0.4"
`,
    },
    {
      path: 'rust/jni-bridge/src/lib.rs',
      name: 'lib.rs',
      category: 'rust-jni',
      language: 'rust',
      summary: 'JNI-Brücke für Host (H.264 Zero-Copy + HTTP-JPEG-Fallback) und Receiver (LAN-Client + Touch).',
      content: `use bytes::{Bytes, BytesMut};
use jni::objects::{GlobalRef, JByteArray, JByteBuffer, JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jint, jlong};
use jni::{JNIEnv, JavaVM};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tokio::runtime::Runtime;
use tokio::sync::mpsc;
use tokio::task::JoinHandle;
use ultimatedisplay_protocol::{
    encode_display_config_packet, encode_jpeg_frame, encode_nav_packet, encode_touch_packet,
    encode_video_frame_with_prefix, ClientDisplayRequest, ToolType, TouchAction, TouchPacket,
    VideoCodec,
};
use ultimatedisplay_transport::{lan_client, lan_server, usb_aoa::UsbAoaLink, InputCommand, StreamHub};

static RUNTIME: OnceLock<Runtime> = OnceLock::new();
static HUB: OnceLock<StreamHub> = OnceLock::new();
static HOST_CALLBACK: OnceLock<Mutex<Option<GlobalRef>>> = OnceLock::new();
static FRAME_SEQ: AtomicU32 = AtomicU32::new(1);
static TOUCH_SEQ: AtomicU32 = AtomicU32::new(1);

static RECEIVER_TX: OnceLock<Mutex<Option<mpsc::UnboundedSender<Vec<u8>>>>> = OnceLock::new();
static RECEIVER_TASK: OnceLock<Mutex<Option<JoinHandle<()>>>> = OnceLock::new();

fn host_callback_slot() -> &'static Mutex<Option<GlobalRef>> {
    HOST_CALLBACK.get_or_init(|| Mutex::new(None))
}

fn runtime() -> &'static Runtime {
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("create tokio runtime")
    })
}

fn receiver_tx_slot() -> &'static Mutex<Option<mpsc::UnboundedSender<Vec<u8>>>> {
    RECEIVER_TX.get_or_init(|| Mutex::new(None))
}

fn receiver_task_slot() -> &'static Mutex<Option<JoinHandle<()>>> {
    RECEIVER_TASK.get_or_init(|| Mutex::new(None))
}

// ============================================================================
// HOST (Smartphone / Pixel 9a)
// ============================================================================

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_host_NativeBridge_startHostEngine<'local>(
    mut env: JNIEnv<'local>,
    _cls: JClass<'local>,
    native_port: jint,
    ws_port: jint,
    device_name: JString<'local>,
    callback: JObject<'local>,
) -> jboolean {
    android_logger::init_once(
        android_logger::Config::default().with_max_level(log::LevelFilter::Info),
    );

    let name: String = env
        .get_string(&device_name)
        .map(|s| s.into())
        .unwrap_or_else(|_| "Pixel-9a".to_string());

    let vm: JavaVM = match env.get_java_vm() {
        Ok(v) => v,
        Err(_) => return 0,
    };
    let cb_ref: GlobalRef = match env.new_global_ref(callback) {
        Ok(r) => r,
        Err(_) => return 0,
    };

    // Immer den aktiven HostStreamService-Callback aktualisieren (wichtig nach Stop/Neustart!)
    if let Ok(mut guard) = host_callback_slot().lock() {
        *guard = Some(cb_ref);
    }

    if let Some(existing_hub) = HUB.get() {
        existing_hub.emit_transport_status();
        return 1;
    }

    let (hub, mut input_rx) = StreamHub::new();
    let _ = HUB.set(hub.clone());

    runtime().spawn(async move {
        let _ = lan_server::start_lan_servers(native_port as u16, ws_port as u16, &name, hub).await;
    });

    std::thread::Builder::new()
        .name("db-touch-dispatch".into())
        .spawn(move || {
            let Ok(mut thread_env) = vm.attach_current_thread() else {
                return;
            };
            while let Some(cmd) = input_rx.blocking_recv() {
                let active_cb = host_callback_slot()
                    .lock()
                    .ok()
                    .and_then(|g| g.clone());
                let Some(cb_ref) = active_cb else {
                    continue;
                };
                match cmd {
                    InputCommand::Touch(t) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onRemoteTouch",
                            "(IIIIII)V",
                            &[
                                JValue::Int(t.action as jint),
                                JValue::Int(t.pointer_id as jint),
                                JValue::Int(t.tool_type as jint),
                                JValue::Int(t.norm_x as jint),
                                JValue::Int(t.norm_y as jint),
                                JValue::Int(t.pressure as jint),
                            ],
                        );
                    }
                    InputCommand::Nav(code) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onRemoteNav",
                            "(I)V",
                            &[JValue::Int(code as jint)],
                        );
                    }
                    InputCommand::RequestKeyframe => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onRequestKeyframe",
                            "()V",
                            &[],
                        );
                    }
                    InputCommand::SetJpegMode(enabled) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onSetJpegMode",
                            "(Z)V",
                            &[JValue::Bool(if enabled { 1 } else { 0 })],
                        );
                    }
                    InputCommand::SetDisplayConfig(req) => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onDisplayConfig",
                            "(IIIIII)V",
                            &[
                                JValue::Int(req.width as jint),
                                JValue::Int(req.height as jint),
                                JValue::Int(req.dpi as jint),
                                JValue::Int(req.fps as jint),
                                JValue::Int(req.quality as jint),
                                JValue::Int(req.bitrate_mbps as jint),
                            ],
                        );
                    }
                    InputCommand::TransportStatus { usb_active, lan_clients, web_clients } => {
                        let _ = thread_env.call_method(
                            cb_ref.as_obj(),
                            "onTransportStatus",
                            "(ZII)V",
                            &[
                                JValue::Bool(if usb_active { 1 } else { 0 }),
                                JValue::Int(lan_clients as jint),
                                JValue::Int(web_clients as jint),
                            ],
                        );
                    }
                    InputCommand::Key { .. } => {}
                }
                let _ = thread_env.exception_clear();
            }
        })
        .expect("spawn touch dispatch thread");

    1
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_host_NativeBridge_attachUsbFd<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    raw_fd: jint,
) {
    if let Some(hub) = HUB.get() {
        UsbAoaLink::from_raw_fd(raw_fd).spawn_host_loops(hub.clone());
    }
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_host_NativeBridge_pushEncodedFrame<'local>(
    env: JNIEnv<'local>,
    _cls: JClass<'local>,
    direct_buffer: JByteBuffer<'local>,
    offset: jint,
    length: jint,
    pts_us: jlong,
    is_keyframe: jboolean,
    is_csd: jboolean,
    codec_id: jint,
) {
    let Some(hub) = HUB.get() else { return };
    let Ok(ptr) = env.get_direct_buffer_address(&direct_buffer) else {
        return;
    };

    let nal_slice = unsafe { std::slice::from_raw_parts(ptr.add(offset as usize), length as usize) };
    let codec = match codec_id {
        2 => VideoCodec::Hevc,
        3 => VideoCodec::Av1,
        _ => VideoCodec::H264,
    };

    let key = is_keyframe != 0;
    let csd = is_csd != 0;
    let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
    let pts = (pts_us & 0xFFFF_FFFF) as u32;

    if csd {
        hub.store_raw_csd(Bytes::copy_from_slice(nal_slice));
        let mut framed = BytesMut::with_capacity(20 + nal_slice.len());
        encode_video_frame_with_prefix(seq, pts, false, true, codec, None, nal_slice, &mut framed);
        let frozen = framed.freeze();
        hub.store_framed_csd(frozen.clone());
        hub.publish_video_packet(frozen);
        return;
    }

    let cached_csd = if key { hub.get_raw_csd() } else { None };
    let prefix_ref = cached_csd.as_deref();
    let mut framed = BytesMut::with_capacity(20 + nal_slice.len() + prefix_ref.map_or(0, |p| p.len()));
    encode_video_frame_with_prefix(seq, pts, key, false, codec, prefix_ref, nal_slice, &mut framed);
    let frozen = framed.freeze();
    if key {
        hub.store_last_keyframe(frozen.clone());
    }
    hub.publish_video_packet(frozen);
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_host_NativeBridge_pushJpegFrame<'local>(
    env: JNIEnv<'local>,
    _cls: JClass<'local>,
    jpeg_array: JByteArray<'local>,
    pts_us: jlong,
) {
    let Some(hub) = HUB.get() else { return };
    let Ok(bytes) = env.convert_byte_array(jpeg_array) else {
        return;
    };
    let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
    let pts = (pts_us & 0xFFFF_FFFF) as u32;
    let mut framed = BytesMut::with_capacity(16 + bytes.len());
    encode_jpeg_frame(seq, pts, &bytes, &mut framed);
    let frozen = framed.freeze();
    hub.store_last_jpeg(frozen.clone());
    hub.publish_video_packet(frozen);
}

// ============================================================================
// RECEIVER (Tablet / OnePlus Pad 3)
// ============================================================================

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_receiver_ReceiverNativeBridge_startLanClient<'local>(
    mut env: JNIEnv<'local>,
    _cls: JClass<'local>,
    host_ip: JString<'local>,
    port: jint,
    callback: JObject<'local>,
) -> jboolean {
    android_logger::init_once(
        android_logger::Config::default().with_max_level(log::LevelFilter::Info),
    );

    let host: String = match env.get_string(&host_ip) {
        Ok(s) => s.into(),
        Err(_) => return 0,
    };
    let addr = format!("{}:{}", host.trim(), port);

    let vm = Arc::new(match env.get_java_vm() {
        Ok(v) => v,
        Err(_) => return 0,
    });
    let cb_ref: GlobalRef = match env.new_global_ref(callback) {
        Ok(r) => r,
        Err(_) => return 0,
    };

    if let Ok(mut guard) = receiver_task_slot().lock() {
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }

    let (touch_tx, touch_rx) = mpsc::unbounded_channel();
    if let Ok(mut guard) = receiver_tx_slot().lock() {
        *guard = Some(touch_tx);
    }

    let handle = runtime().spawn(async move {
        let vm_cb = Arc::clone(&vm);
        let vm_jpg = Arc::clone(&vm);
        let cb_frame = cb_ref.clone();
        let cb_jpg = cb_ref.clone();
        let res = lan_client::connect_and_stream(
            &addr,
            touch_rx,
            move |pts_us, is_key, is_csd, nal| {
                if let Ok(mut thread_env) = vm_cb.attach_current_thread() {
                    if let Ok(jarr) = thread_env.byte_array_from_slice(nal) {
                        let obj: JObject = jarr.into();
                        let _ = thread_env.call_method(
                            cb_frame.as_obj(),
                            "onVideoFrame",
                            "([BIJZZ)V",
                            &[
                                JValue::Object(&obj),
                                JValue::Int(nal.len() as jint),
                                JValue::Long(pts_us as jlong),
                                JValue::Bool(if is_key { 1 } else { 0 }),
                                JValue::Bool(if is_csd { 1 } else { 0 }),
                            ],
                        );
                    }
                }
            },
            move |pts_us, jpg| {
                if let Ok(mut thread_env) = vm_jpg.attach_current_thread() {
                    if let Ok(jarr) = thread_env.byte_array_from_slice(jpg) {
                        let obj: JObject = jarr.into();
                        let _ = thread_env.call_method(
                            cb_jpg.as_obj(),
                            "onJpegFrame",
                            "([BIJ)V",
                            &[
                                JValue::Object(&obj),
                                JValue::Int(jpg.len() as jint),
                                JValue::Long(pts_us as jlong),
                            ],
                        );
                    }
                }
            },
        )
        .await;

        if let Ok(mut thread_env) = vm.attach_current_thread() {
            let reason = match res {
                Ok(_) => "Verbindung beendet".to_string(),
                Err(e) => format!("Verbindungsfehler: {}", e),
            };
            if let Ok(jmsg) = thread_env.new_string(reason) {
                let obj: JObject = jmsg.into();
                let _ = thread_env.call_method(
                    cb_ref.as_obj(),
                    "onDisconnected",
                    "(Ljava/lang/String;)V",
                    &[JValue::Object(&obj)],
                );
            }
        }
    });

    if let Ok(mut guard) = receiver_task_slot().lock() {
        *guard = Some(handle);
    }
    1
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_receiver_ReceiverNativeBridge_stopReceiver<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
) {
    if let Ok(mut guard) = receiver_task_slot().lock() {
        if let Some(handle) = guard.take() {
            handle.abort();
        }
    }
    if let Ok(mut guard) = receiver_tx_slot().lock() {
        *guard = None;
    }
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_receiver_ReceiverNativeBridge_sendTouch<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    action: jint,
    pointer_id: jint,
    tool_type: jint,
    norm_x: jint,
    norm_y: jint,
    pressure: jint,
) {
    let tx_opt = receiver_tx_slot().lock().ok().and_then(|g| g.clone());
    let Some(tx) = tx_opt else { return };

    let act = match action {
        0 => TouchAction::Down,
        1 => TouchAction::Move,
        2 => TouchAction::Up,
        _ => TouchAction::Cancel,
    };
    let tool = match tool_type {
        2 => ToolType::Stylus,
        3 => ToolType::Mouse,
        _ => ToolType::Finger,
    };
    let seq = TOUCH_SEQ.fetch_add(1, Ordering::Relaxed);
    let pkt = encode_touch_packet(
        seq,
        0,
        TouchPacket {
            action: act,
            pointer_id: (pointer_id & 0xFF) as u8,
            tool_type: tool,
            pointer_count: 1,
            norm_x: norm_x.clamp(0, 65535) as u16,
            norm_y: norm_y.clamp(0, 65535) as u16,
            pressure: pressure.clamp(0, 65535) as u16,
            tilt: 0,
        },
    );
    let _ = tx.send(pkt);
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_receiver_ReceiverNativeBridge_sendNav<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    nav_cmd: jint,
) {
    let tx_opt = receiver_tx_slot().lock().ok().and_then(|g| g.clone());
    let Some(tx) = tx_opt else { return };
    let seq = TOUCH_SEQ.fetch_add(1, Ordering::Relaxed);
    let _ = tx.send(encode_nav_packet(seq, 0, (nav_cmd & 0xFF) as u8));
}

#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_receiver_ReceiverNativeBridge_sendDisplayConfig<'local>(
    _env: JNIEnv<'local>,
    _cls: JClass<'local>,
    width: jint,
    height: jint,
    dpi: jint,
    fps: jint,
    quality: jint,
    bitrate_mbps: jint,
) {
    let tx_opt = receiver_tx_slot().lock().ok().and_then(|g| g.clone());
    let Some(tx) = tx_opt else { return };
    let seq = TOUCH_SEQ.fetch_add(1, Ordering::Relaxed);
    let pkt = encode_display_config_packet(
        seq,
        0,
        ClientDisplayRequest {
            width: width.clamp(800, 3840) as u16,
            height: height.clamp(600, 2400) as u16,
            dpi: dpi.clamp(120, 480) as u16,
            fps: fps.clamp(30, 120) as u16,
            quality: quality.clamp(40, 95) as u8,
            bitrate_mbps: bitrate_mbps.clamp(4, 50) as u8,
        },
    );
    let _ = tx.send(pkt);
}
`,
    },
  ];
}
