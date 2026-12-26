package dev.displaybridge.host

import android.content.Context
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.view.Surface

/**
 * Kernkomponente auf dem Pixel 9a:
 * 1. Konfiguriert den Tensor-G4 Hardware-Video-Encoder (HEVC/H.264/AV1) im Low-Latency-Modus.
 * 2. Bindet das Encoder-Input-Surface direkt an ein Android VirtualDisplay (zweiter Bildschirm).
 *    -> Kein GPU-Readback, kein CPU-Copy, volle 60–144 FPS Hardware-Pipeline.
 * 3. Schiebt fertige NALUs per DirectByteBuffer Zero-Copy an den Rust-Transport.
 */
class VirtualDisplayEngine(
    private val context: Context,
    private val width: Int = 2400,
    private val height: Int = 1714,
    private val dpi: Int = 280,
    private val fps: Int = 120,
    private val bitrateBps: Int = 24000000,
) {
    private var codec: MediaCodec? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var inputSurface: Surface? = null
    private val encoderThread = HandlerThread("db-hw-encoder").apply { start() }
    private val encoderHandler = Handler(encoderThread.looper)

    val secondaryDisplayId: Int
        get() = virtualDisplay?.display?.displayId ?: -1

    fun start(): Int {
        val mime = MediaFormat.MIMETYPE_VIDEO_HEVC
        val format = MediaFormat.createVideoFormat(mime, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 2)
            setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)
            // Kritisch für interaktives Touch-Feedback unter 15 ms:
            setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
            setInteger(MediaFormat.KEY_PRIORITY, 0) // Realtime Priority
            setInteger(MediaFormat.KEY_OPERATING_RATE, fps)
            setInteger(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000) // 100 ms
        }

        val hwCodec = MediaCodec.createEncoderByType(mime)
        hwCodec.setCallback(object : MediaCodec.Callback() {
            override fun onInputBufferAvailable(mc: MediaCodec, index: Int) = Unit

            override fun onOutputBufferAvailable(
                mc: MediaCodec,
                index: Int,
                info: MediaCodec.BufferInfo
            ) {
                if (info.size > 0) {
                    val outBuf = mc.getOutputBuffer(index)
                    if (outBuf != null && outBuf.isDirect) {
                        val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0
                        val isCsd = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
                        NativeBridge.pushEncodedFrame(
                            directBuffer = outBuf,
                            offset = info.offset,
                            length = info.size,
                            ptsUs = info.presentationTimeUs,
                            isKeyframe = isKey,
                            isCsd = isCsd,
                            codecId = 2
                        )
                    }
                }
                mc.releaseOutputBuffer(index, false)
            }

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) {
                // Bei Hardware-Reset Keyframe neu triggern
            }

            override fun onOutputFormatChanged(mc: MediaCodec, fmt: MediaFormat) = Unit
        }, encoderHandler)

        hwCodec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val surface = hwCodec.createInputSurface()
        hwCodec.start()

        val displayManager = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        // Flags aktivieren echten, bedienbaren Zweitbildschirm (Desktop/Secondary Display)
        val flags = DisplayManager.VIRTUAL_DISPLAY_FLAG_PUBLIC or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY

        virtualDisplay = displayManager.createVirtualDisplay(
            "DisplayBridge-Secondary",
            width,
            height,
            dpi,
            surface,
            flags
        )
        codec = hwCodec
        inputSurface = surface
        return secondaryDisplayId
    }

    fun requestSyncFrame() {
        val params = Bundle().apply {
            putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0)
        }
        codec?.setParameters(params)
    }

    fun stop() {
        virtualDisplay?.release()
        virtualDisplay = null
        codec?.stop()
        codec?.release()
        codec = null
        inputSurface?.release()
        inputSurface = null
        encoderThread.quitSafely()
    }
}
