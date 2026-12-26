use bytes::BytesMut;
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
