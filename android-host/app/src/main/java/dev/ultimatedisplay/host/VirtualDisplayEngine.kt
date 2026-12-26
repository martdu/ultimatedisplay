package dev.ultimatedisplay.host

import android.content.Context
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.view.Display
import android.view.Surface

class VirtualDisplayEngine(
    private val context: Context,
    private val width: Int = 1920,
    private val height: Int = 1200,
    private val dpi: Int = 240,
    private val fps: Int = 60,
    private val bitrateBps: Int = 16000000,
) {
    private var codec: MediaCodec? = null
    private var virtualDisplay: VirtualDisplay? = null
    private var inputSurface: Surface? = null
    private val encoderThread = HandlerThread("db-hw-encoder").apply { start() }
    private val encoderHandler = Handler(encoderThread.looper)

    val display: Display?
        get() = virtualDisplay?.display

    val secondaryDisplayId: Int
        get() = virtualDisplay?.display?.displayId ?: -1

    fun start(): Int {
        val mime = MediaFormat.MIMETYPE_VIDEO_AVC
        val format = MediaFormat.createVideoFormat(mime, width, height).apply {
            setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
            setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
            setInteger(MediaFormat.KEY_FRAME_RATE, fps)
            setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)
            setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
            setInteger(MediaFormat.KEY_PRIORITY, 0)
            setInteger(MediaFormat.KEY_OPERATING_RATE, fps)
            setInteger(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000)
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
                            codecId = 1
                        )
                    }
                }
                mc.releaseOutputBuffer(index, false)
            }

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) = Unit
            override fun onOutputFormatChanged(mc: MediaCodec, fmt: MediaFormat) = Unit
        }, encoderHandler)

        hwCodec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        val surface = hwCodec.createInputSurface()
        hwCodec.start()

        val displayManager = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val flags = DisplayManager.VIRTUAL_DISPLAY_FLAG_PUBLIC or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY

        virtualDisplay = displayManager.createVirtualDisplay(
            "UltimateDisplay-Secondary",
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
        try {
            codec?.setParameters(params)
        } catch (_: Throwable) {
            // ignore if codec stopped
        }
    }

    fun stop() {
        try {
            virtualDisplay?.release()
            codec?.stop()
            codec?.release()
            inputSurface?.release()
        } catch (_: Throwable) {
            // ignore cleanup errors
        } finally {
            virtualDisplay = null
            codec = null
            inputSurface = null
            encoderThread.quitSafely()
        }
    }
}
