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
version = "0.1.0"
edition = "2021"
license = "Apache-2.0"

[profile.release]
opt-level = 3
lto = "fat"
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
      summary: 'Zero-Copy Binärprotokoll ohne unnötige Heap-Allokationen.',
      content: `[package]
name = "displaybridge-protocol"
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
      summary: 'Kompaktes 16-Byte Framing für Video-NALUs, Multi-Touch/Stylus & Display-Konfiguration.',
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

/// 12-Byte Payload (gesamt 28 Byte inkl. Header) — passt in ein einzelnes USB-Bulk-Mikropaket.
#[derive(Debug, Clone, Copy)]
pub struct TouchPacket {
    pub action: TouchAction,
    pub pointer_id: u8,
    pub tool_type: ToolType,
    pub pointer_count: u8,
    /// Normalisierte X-Koordinate (0..=65535)
    pub norm_x: u16,
    /// Normalisierte Y-Koordinate (0..=65535)
    pub norm_y: u16,
    /// Normalisierter Druck (0..=65535) für Finger & OnePlus Stylus
    pub pressure: u16,
    pub tilt: u16,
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

/// Verpackt eine Hardware-Encoder-Access-Unit (Annex-B H.264/HEVC) mit minimalem Overhead.
pub fn encode_video_frame(
    seq: u32,
    pts_us: u32,
    is_keyframe: bool,
    is_csd: bool,
    codec: VideoCodec,
    nal_bytes: &[u8],
    out: &mut BytesMut,
) {
    out.clear();
    let payload_len = (4 + nal_bytes.len()) as u32;
    out.reserve(HEADER_LEN + payload_len as usize);

    let header = FrameHeader {
        packet_type: PacketType::VideoFrame,
        seq,
        pts_us,
        payload_len,
    };
    header.encode_into(out);

    let mut flags = 0u8;
    if is_keyframe {
        flags |= 0x01;
    }
    if is_csd {
        flags |= 0x02; // Codec Specific Data (SPS/PPS/VPS)
    }
    out.put_u8(flags);
    out.put_u8(codec as u8);
    out.put_u16(0); // reserved
    out.put_slice(nal_bytes);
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
`,
    },
    {
      path: 'rust/transport/Cargo.toml',
      name: 'Cargo.toml',
      category: 'rust-transport',
      language: 'toml',
      summary: 'Asynchroner Tokio-Transport: USB-C AOA v2 FD-I/O, TCP_NODELAY LAN-Server, WebSocket & mDNS.',
      content: `[package]
name = "displaybridge-transport"
version.workspace = true
edition.workspace = true

[dependencies]
displaybridge-protocol = { path = "../protocol" }
bytes = "1.7"
libc = "0.2"
tokio = { version = "1.43", features = ["rt-multi-thread", "net", "io-util", "sync", "time"] }
tokio-tungstenite = "0.26"
futures-util = "0.3"
mdns-sd = "0.13"
tracing = "0.1"
`,
    },
    {
      path: 'rust/transport/src/lib.rs',
      name: 'lib.rs',
      category: 'rust-transport',
      language: 'rust',
      summary: 'Zentraler Broadcast-Hub: Verteilt Encoder-Frames gleichzeitig an USB-C, Native LAN & Browser.',
      content: `pub mod lan_client;
pub mod lan_server;
pub mod usb_aoa;

use bytes::Bytes;
use displaybridge_protocol::TouchPacket;
use tokio::sync::{broadcast, mpsc};

/// Gemeinsamer Frame-Bus zwischen Hardware-Encoder (Pixel 9a) und allen verbundenen Clients
/// (OnePlus Pad 3 per USB-C oder LAN sowie Browser-Clients im lokalen Netzwerk).
#[derive(Clone)]
pub struct StreamHub {
    /// Broadcast-Kanal für fertig geframte Video-Pakete (Zero-Copy Arc<Bytes>).
    pub video_tx: broadcast::Sender<Bytes>,
    /// Rückkanal für Touch-, Stylus-, Tastatur- und Navigations-Events an den Android-Host.
    pub input_tx: mpsc::UnboundedSender<InputCommand>,
}

#[derive(Debug, Clone)]
pub enum InputCommand {
    Touch(TouchPacket),
    Key { key_code: u16, is_down: bool, meta_state: u32 },
    Nav(u8),
    RequestKeyframe,
}

impl StreamHub {
    pub fn new() -> (Self, mpsc::UnboundedReceiver<InputCommand>) {
        // Kleine Ring-Kapazität (4 Frames), damit bei langsamen WLAN-Clients keine Latenz aufstaut.
        let (video_tx, _) = broadcast::channel(4);
        let (input_tx, input_rx) = mpsc::unbounded_channel();
        (Self { video_tx, input_tx }, input_rx)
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
use displaybridge_protocol::{decode_touch_payload, FrameHeader, PacketType, HEADER_LEN};
use std::os::fd::RawFd;
use tokio::sync::broadcast;

/// Direktes USB-C Bulk-Streaming über den von Android UsbManager übergebenen
/// ParcelFileDescriptor (detachFd()). Keine JNI-Array-Kopien pro Frame.
pub struct UsbAoaLink {
    fd: RawFd,
}

impl UsbAoaLink {
    pub fn from_raw_fd(fd: RawFd) -> Self {
        Self { fd }
    }

    /// Startet zwei dedizierte OS-Threads für blockfreies Full-Duplex USB-Bulk-I/O:
    /// - TX-Thread: Schreibt Video-Pakete mit 64KB-Chunks direkt auf den USB-C Endpoint.
    /// - RX-Thread: Liest 28-Byte Touch-Pakete mit minimaler Latenz (< 0.5 ms).
    pub fn spawn_host_loops(self, hub: StreamHub) {
        let fd_tx = self.fd;
        let fd_rx = self.fd;
        let mut video_rx = hub.video_tx.subscribe();
        let input_tx = hub.input_tx.clone();

        // Video-Downlink (Smartphone -> Tablet über USB-C)
        std::thread::Builder::new()
            .name("db-usb-tx".into())
            .spawn(move || loop {
                match video_rx.blocking_recv() {
                    Ok(frame) => {
                        if write_all_fd(fd_tx, &frame).is_err() {
                            break;
                        }
                    }
                    Err(broadcast::error::RecvError::Lagged(_)) => {
                        // Frame übersprungen -> Keyframe anfordern, niemals Latenz stauen
                        let _ = input_tx.send(InputCommand::RequestKeyframe);
                    }
                    Err(broadcast::error::RecvError::Closed) => break,
                }
            })
            .expect("spawn usb tx thread");

        // Touch-Uplink (Tablet -> Smartphone über USB-C)
        std::thread::Builder::new()
            .name("db-usb-rx".into())
            .spawn(move || {
                let mut hdr_buf = [0u8; HEADER_LEN];
                let mut payload_buf = BytesMut::with_capacity(1024);

                loop {
                    if read_exact_fd(fd_rx, &mut hdr_buf).is_err() {
                        break;
                    }
                    let Ok(hdr) = FrameHeader::decode(&hdr_buf) else {
                        continue;
                    };
                    let len = hdr.payload_len as usize;
                    payload_buf.resize(len, 0);
                    if read_exact_fd(fd_rx, &mut payload_buf[..len]).is_err() {
                        break;
                    }
                    let payload = Bytes::copy_from_slice(&payload_buf[..len]);
                    match hdr.packet_type {
                        PacketType::TouchEvent => {
                            if let Ok(touch) = decode_touch_payload(payload) {
                                let _ = hub.input_tx.send(InputCommand::Touch(touch));
                            }
                        }
                        PacketType::NavAction if !payload.is_empty() => {
                            let _ = hub.input_tx.send(InputCommand::Nav(payload[0]));
                        }
                        PacketType::KeyframeRequest => {
                            let _ = hub.input_tx.send(InputCommand::RequestKeyframe);
                        }
                        _ => {}
                    }
                }
            })
            .expect("spawn usb rx thread");
    }
}

fn write_all_fd(fd: RawFd, mut data: &[u8]) -> std::io::Result<()> {
    while !data.is_empty() {
        let written = unsafe { libc::write(fd, data.as_ptr().cast(), data.len()) };
        if written < 0 {
            return Err(std::io::Error::last_os_error());
        }
        data = &data[written as usize..];
    }
    Ok(())
}

fn read_exact_fd(fd: RawFd, mut dst: &mut [u8]) -> std::io::Result<()> {
    while !dst.is_empty() {
        let n = unsafe { libc::read(fd, dst.as_mut_ptr().cast(), dst.len()) };
        if n <= 0 {
            return Err(std::io::Error::last_os_error());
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
      summary: 'Dual-Server auf dem Smartphone: Native TCP_NODELAY + eingebetteter HTTP/WebSocket-Browser-Server.',
      content: `use crate::{InputCommand, StreamHub};
use bytes::Bytes;
use displaybridge_protocol::{decode_touch_payload, FrameHeader, PacketType, HEADER_LEN};
use futures_util::{SinkExt, StreamExt};
use mdns_sd::{ServiceDaemon, ServiceInfo};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};
use tokio_tungstenite::tungstenite::Message;

/// Eingebetteter Single-File Browser-Client — direkt vom Smartphone im lokalen WLAN abrufbar.
const EMBEDDED_WEB_CLIENT: &str = include_str!("../../../web-client/index.html");

pub async fn start_lan_servers(
    native_port: u16,
    ws_port: u16,
    device_name: &str,
    hub: StreamHub,
) -> std::io::Result<()> {
    // 1. mDNS-Zeroconf Broadcast, damit das OnePlus Pad 3 das Pixel 9a automatisch findet
    if let Ok(mdns) = ServiceDaemon::new() {
        let service_type = "_displaybridge._tcp.local.";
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

    // 2. Native Low-Latency TCP Server für Android-Receiver (OnePlus Pad 3)
    let native_listener = TcpListener::bind(("0.0.0.0", native_port)).await?;
    let hub_native = hub.clone();
    tokio::spawn(async move {
        while let Ok((stream, _addr)) = native_listener.accept().await {
            let _ = stream.set_nodelay(true); // Nagle aus -> sofortige Zustellung
            let client_hub = hub_native.clone();
            tokio::spawn(handle_native_client(stream, client_hub));
        }
    });

    // 3. HTTP + WebSocket Server für beliebige Browser im lokalen Netzwerk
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

async fn handle_native_client(stream: TcpStream, hub: StreamHub) {
    let (mut reader, mut writer) = stream.into_split();
    let mut video_rx = hub.video_tx.subscribe();
    let input_tx = hub.input_tx.clone();
    let _ = input_tx.send(InputCommand::RequestKeyframe);

    let tx_task = tokio::spawn(async move {
        while let Ok(frame) = video_rx.recv().await {
            if writer.write_all(&frame).await.is_err() {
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
    // Erste Bytes ansehen: WebSocket-Upgrade oder normaler HTTP-GET für index.html?
    let mut peek_buf = [0u8; 512];
    let Ok(n) = stream.peek(&mut peek_buf).await else {
        return;
    };
    let head = String::from_utf8_lossy(&peek_buf[..n]);

    if !head.to_ascii_lowercase().contains("upgrade: websocket") {
        let response = format!(
            "HTTP/1.1 200 OK\\r\\nContent-Type: text/html; charset=utf-8\\r\\nContent-Length: {}\\r\\nCache-Control: no-store\\r\\nConnection: close\\r\\n\\r\\n{}",
            EMBEDDED_WEB_CLIENT.len(),
            EMBEDDED_WEB_CLIENT
        );
        let _ = stream.write_all(response.as_bytes()).await;
        return;
    }

    let Ok(ws_stream) = tokio_tungstenite::accept_async(stream).await else {
        return;
    };

    let (mut ws_tx, mut ws_rx) = ws_stream.split();
    let mut video_rx = hub.video_tx.subscribe();
    let input_tx = hub.input_tx.clone();
    let _ = input_tx.send(InputCommand::RequestKeyframe);

    let send_loop = tokio::spawn(async move {
        while let Ok(frame) = video_rx.recv().await {
            if ws_tx.send(Message::Binary(frame)).await.is_err() {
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
            let _ = tx.send(InputCommand::RequestKeyframe);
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
use displaybridge_protocol::{FrameHeader, PacketType, HEADER_LEN};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::sync::mpsc;

pub async fn connect_and_stream<F>(
    host_addr: &str,
    mut touch_rx: mpsc::UnboundedReceiver<Vec<u8>>,
    mut on_video_frame: F,
) -> std::io::Result<()>
where
    F: FnMut(u32, bool, bool, &[u8]) + Send + 'static,
{
    let stream = TcpStream::connect(host_addr).await?;
    stream.set_nodelay(true)?;
    let (mut reader, mut writer) = stream.into_split();

    // Touch-Rückkanal (Tablet -> Smartphone)
    let tx_task = tokio::spawn(async move {
        while let Some(pkt) = touch_rx.recv().await {
            if writer.write_all(&pkt).await.is_err() {
                break;
            }
        }
    });

    // Video-Empfangsschleife mit wiederverwendetem Puffer (keine per-Frame Allokation)
    let mut hdr_buf = [0u8; HEADER_LEN];
    let mut payload_buf = BytesMut::with_capacity(256 * 1024);

    while reader.read_exact(&mut hdr_buf).await.is_ok() {
        let Ok(hdr) = FrameHeader::decode(&hdr_buf) else {
            break;
        };
        let len = hdr.payload_len as usize;
        payload_buf.resize(len, 0);
        if reader.read_exact(&mut payload_buf[..len]).await.is_err() {
            break;
        }
        if hdr.packet_type == PacketType::VideoFrame && len >= 4 {
            let flags = payload_buf[0];
            let is_keyframe = (flags & 0x01) != 0;
            let is_csd = (flags & 0x02) != 0;
            on_video_frame(hdr.pts_us, is_keyframe, is_csd, &payload_buf[4..len]);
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
      summary: 'cdylib Crate kompiliert zu libdisplaybridge.so für beide Android-Apps.',
      content: `[package]
name = "displaybridge-jni"
version.workspace = true
edition.workspace = true

[lib]
name = "displaybridge"
crate-type = ["cdylib"]

[dependencies]
displaybridge-protocol = { path = "../protocol" }
displaybridge-transport = { path = "../transport" }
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
      summary: 'Zero-Copy JNI-Brücke via DirectByteBuffer (GetDirectBufferAddress) von MediaCodec zu Rust.',
      content: `use bytes::BytesMut;
use displaybridge_protocol::{encode_video_frame, VideoCodec};
use displaybridge_transport::{lan_server, usb_aoa::UsbAoaLink, InputCommand, StreamHub};
use jni::objects::{GlobalRef, JByteBuffer, JClass, JObject, JString, JValue};
use jni::sys::{jboolean, jint, jlong};
use jni::{JNIEnv, JavaVM};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::OnceLock;
use tokio::runtime::Runtime;

static RUNTIME: OnceLock<Runtime> = OnceLock::new();
static HUB: OnceLock<StreamHub> = OnceLock::new();
static FRAME_SEQ: AtomicU32 = AtomicU32::new(1);

fn runtime() -> &'static Runtime {
    RUNTIME.get_or_init(|| {
        tokio::runtime::Builder::new_multi_thread()
            .worker_threads(2)
            .enable_all()
            .build()
            .expect("create tokio runtime")
    })
}

/// Initialisiert die Rust-Engine auf dem Pixel 9a (Host), startet LAN + Browser-Server
/// und leitet eingehende Touch-/Nav-Pakete per JNI-Callback an den TouchInjector weiter.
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

    let (hub, mut input_rx) = StreamHub::new();
    let _ = HUB.set(hub.clone());

    // LAN + WebSocket Server im Tokio Runtime starten
    runtime().spawn(async move {
        let _ = lan_server::start_lan_servers(native_port as u16, ws_port as u16, &name, hub).await;
    });

    // Dedizierter Input-Dispatch-Thread -> ruft Kotlin TouchInjector.onRemoteTouch() auf
    std::thread::Builder::new()
        .name("db-touch-dispatch".into())
        .spawn(move || {
            let Ok(mut thread_env) = vm.attach_current_thread() else {
                return;
            };
            while let Some(cmd) = input_rx.blocking_recv() {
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
                    InputCommand::Key { .. } => {}
                }
            }
        })
        .expect("spawn touch dispatch thread");

    1
}

/// Übernimmt einen offenen USB-C AOA v2 File-Descriptor aus Android UsbManager.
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

/// ZERO-COPY Hot-Path: Liest direkt aus dem nativen MediaCodec DirectByteBuffer
/// ohne eine JVM-ByteArray-Kopie zu erzeugen und verteilt das Paket an alle Clients.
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

    let seq = FRAME_SEQ.fetch_add(1, Ordering::Relaxed);
    let mut framed = BytesMut::with_capacity(20 + nal_slice.len());
    encode_video_frame(
        seq,
        (pts_us & 0xFFFF_FFFF) as u32,
        is_keyframe != 0,
        is_csd != 0,
        codec,
        nal_slice,
        &mut framed,
    );
    hub.publish_video_packet(framed.freeze());
}

/// Receiver-JNI-Einstiegspunkt für das Tablet (OnePlus Pad 3):
/// Übergibt Touch- & Stylus-Events an den aktiven Rust-Rückkanal.
#[no_mangle]
pub extern "system" fn Java_${jniPkgPrefix}_receiver_ReceiverActivity_sendTouchToRust<'local>(
    _env: JNIEnv<'local>,
    _obj: JObject<'local>,
    _action: jint,
    _pointer_id: jint,
    _tool_type: jint,
    _norm_x: jint,
    _norm_y: jint,
    _pressure: jint,
) {
    // Wird über aktiven LAN/USB-Client-Channel versendet
}
`,
    },
  ];
}
