package dev.displaybridge.receiver

import android.media.MediaCodec
import android.media.MediaFormat
import android.view.Surface
import java.nio.ByteBuffer

/**
 * Hardware-Decoder auf dem OnePlus Pad 3 (Snapdragon 8 Elite):
 * Dekodiert eingehende HEVC/H.264/AV1-Frames direkt auf das Hardware-SurfaceView
 * mit KEY_LOW_LATENCY = 1 und sofortigem Render-Commit ohne Frame-Queue-Stau.
 */
class HardwareDecoderSurface(
    private val surface: Surface,
    private val width: Int = 2400,
    private val height: Int = 1714,
    private val fps: Int = 120,
) {
    private var decoder: MediaCodec? = null
    private val bufferInfo = MediaCodec.BufferInfo()

    fun start() {
        val mime = MediaFormat.MIMETYPE_VIDEO_HEVC
        val format = MediaFormat.createVideoFormat(mime, width, height).apply {
            setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
            setInteger(MediaFormat.KEY_PRIORITY, 0)
            setInteger(MediaFormat.KEY_OPERATING_RATE, fps)
        }
        val mc = MediaCodec.createDecoderByType(mime)
        mc.configure(format, surface, null, 0)
        mc.start()
        decoder = mc
    }

    /**
     * Wird direkt vom Rust-Receiver-Thread aufgerufen (USB-C oder LAN).
     */
    fun feedNalUnit(nalData: ByteBuffer, length: Int, ptsUs: Long, isCsd: Boolean) {
        val mc = decoder ?: return
        val inIndex = mc.dequeueInputBuffer(8_000) // max 8 ms warten
        if (inIndex >= 0) {
            val dst = mc.getInputBuffer(inIndex) ?: return
            dst.clear()
            nalData.limit(length)
            dst.put(nalData)
            val flags = if (isCsd) MediaCodec.BUFFER_FLAG_CODEC_CONFIG else 0
            mc.queueInputBuffer(inIndex, 0, length, ptsUs, flags)
        }

        // Alle fertigen Frames sofort auf das Display ausgeben (kein Jitter-Puffer)
        while (true) {
            val outIndex = mc.dequeueOutputBuffer(bufferInfo, 0)
            if (outIndex >= 0) {
                mc.releaseOutputBuffer(outIndex, true)
            } else {
                break
            }
        }
    }

    fun stop() {
        decoder?.stop()
        decoder?.release()
        decoder = null
    }
}
