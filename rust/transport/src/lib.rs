pub mod lan_client;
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
