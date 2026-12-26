package dev.ultimatedisplay.receiver

import android.media.MediaCodec
import android.media.MediaFormat
import android.view.Surface

class HardwareDecoderSurface(
    private val surface: Surface,
    private val width: Int = 1920,
    private val height: Int = 1200,
    private val fps: Int = 60,
) {
    private var decoder: MediaCodec? = null
    private val bufferInfo = MediaCodec.BufferInfo()
    private val lock = Any()
    private var syncedToKeyframe = false

    fun start() {
        synchronized(lock) {
            val mime = MediaFormat.MIMETYPE_VIDEO_AVC
            val format = MediaFormat.createVideoFormat(mime, width, height).apply {
                setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
                setInteger(MediaFormat.KEY_PRIORITY, 0)
                setInteger(MediaFormat.KEY_OPERATING_RATE, fps)
            }
            val mc = MediaCodec.createDecoderByType(mime)
            mc.configure(format, surface, null, 0)
            mc.start()
            decoder = mc
            syncedToKeyframe = false
        }
    }

    fun feedNalUnit(nalData: ByteArray, length: Int, ptsUs: Long, isKeyframe: Boolean, isCsd: Boolean) {
        synchronized(lock) {
            val mc = decoder ?: return
            if (!isCsd && !syncedToKeyframe) {
                if (!isKeyframe) return
                syncedToKeyframe = true
            }

            try {
                val inIndex = mc.dequeueInputBuffer(8_000)
                if (inIndex >= 0) {
                    val dst = mc.getInputBuffer(inIndex) ?: return
                    dst.clear()
                    val copyLen = length.coerceAtMost(dst.capacity())
                    dst.put(nalData, 0, copyLen)
                    val flags = if (isCsd) MediaCodec.BUFFER_FLAG_CODEC_CONFIG else 0
                    mc.queueInputBuffer(inIndex, 0, copyLen, ptsUs, flags)
                }

                while (true) {
                    val outIndex = mc.dequeueOutputBuffer(bufferInfo, 0)
                    if (outIndex >= 0) {
                        mc.releaseOutputBuffer(outIndex, true)
                    } else {
                        break
                    }
                }
            } catch (_: Throwable) {
                syncedToKeyframe = false
            }
        }
    }

    fun stop() {
        synchronized(lock) {
            try {
                decoder?.stop()
                decoder?.release()
            } catch (_: Throwable) {
                // ignore
            } finally {
                decoder = null
                syncedToKeyframe = false
            }
        }
    }
}
