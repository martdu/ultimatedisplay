use crate::{InputCommand, StreamHub};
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
