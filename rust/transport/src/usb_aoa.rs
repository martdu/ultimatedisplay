use crate::{InputCommand, StreamHub};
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
