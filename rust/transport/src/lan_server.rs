use crate::{InputCommand, StreamHub};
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
                .write_all(b"HTTP/1.1 204 No Content\r\nConnection: close\r\n\r\n")
                .await;
            let _ = stream.flush().await;
            let _ = stream.shutdown().await;
            return;
        }

        let response = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{}",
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
