pub mod lan_client;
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
