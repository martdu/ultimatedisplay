package dev.ultimatedisplay.host

import android.content.Context
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.MediaCodec
import android.media.MediaCodecInfo
import android.media.MediaFormat
import android.os.Bundle
import android.os.Handler
import android.os.HandlerThread
import android.os.SystemClock
import android.view.Display
import android.view.Surface
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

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
    private var encoderSurface: Surface? = null
    private var imageReader: ImageReader? = null

    private val encoderThread = HandlerThread("ud-hw-encoder").apply { start() }
    private val encoderHandler = Handler(encoderThread.looper)
    private val jpegThread = HandlerThread("ud-jpeg-stream").apply { start() }
    private val jpegHandler = Handler(jpegThread.looper)

    private val jpegModeActive = AtomicBoolean(false)
    private var lastJpegEncodeMs = 0L
    private val jpegBaos = ByteArrayOutputStream(96 * 1024)

    val sentFrames = AtomicLong(0)

    val isJpegMode: Boolean
        get() = jpegModeActive.get()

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
                if (info.size > 0 && !jpegModeActive.get()) {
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
                        sentFrames.incrementAndGet()
                    }
                }
                mc.releaseOutputBuffer(index, false)
            }

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) = Unit

            override fun onOutputFormatChanged(mc: MediaCodec, fmt: MediaFormat) {
                // SPS/PPS auch explizit aus MediaFormat an Rust senden
                val csd0 = fmt.getByteBuffer("csd-0")
                val csd1 = fmt.getByteBuffer("csd-1")
                if (csd0 != null) {
                    val total = csd0.remaining() + (csd1?.remaining() ?: 0)
                    val combined = ByteBuffer.allocateDirect(total)
                    combined.put(csd0.duplicate())
                    if (csd1 != null) combined.put(csd1.duplicate())
                    combined.flip()
                    NativeBridge.pushEncodedFrame(
                        directBuffer = combined,
                        offset = 0,
                        length = total,
                        ptsUs = 0L,
                        isKeyframe = false,
                        isCsd = true,
                        codecId = 1
                    )
                }
            }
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
        encoderSurface = surface
        return secondaryDisplayId
    }

    /**
     * Schaltet das VirtualDisplay nahtlos zwischen Hardware-H.264 (Tablet / WebCodecs)
     * und universellem HTTP-JPEG-Stream (jeder Browser über unverschlüsseltes LAN-HTTP) um.
     */
    fun setJpegMode(enabled: Boolean) {
        if (jpegModeActive.getAndSet(enabled) == enabled) return
        jpegHandler.post {
            val vd = virtualDisplay ?: return@post
            if (enabled) {
                if (imageReader == null) {
                    val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
                    reader.setOnImageAvailableListener({ ir ->
                        val img = try {
                            ir.acquireLatestImage()
                        } catch (_: Throwable) {
                            null
                        } ?: return@setOnImageAvailableListener

                        try {
                            val now = SystemClock.uptimeMillis()
                            if (now - lastJpegEncodeMs < 30L) return@setOnImageAvailableListener // ~33 FPS flüssig
                            lastJpegEncodeMs = now

                            val plane = img.planes[0]
                            val buffer = plane.buffer
                            buffer.rewind()
                            val pixelStride = plane.pixelStride
                            val rowStride = plane.rowStride
                            val rowPadding = rowStride - pixelStride * width
                            val paddedWidth = width + rowPadding / pixelStride

                            val fullBmp = Bitmap.createBitmap(paddedWidth, height, Bitmap.Config.ARGB_8888)
                            fullBmp.copyPixelsFromBuffer(buffer)
                            val cropped = if (paddedWidth != width) {
                                Bitmap.createBitmap(fullBmp, 0, 0, width, height)
                            } else {
                                fullBmp
                            }

                            // Leicht auf 1280px Breite skalieren für extrem geringe Latenz im WLAN
                            val targetW = width.coerceAtMost(1280)
                            val targetH = ((height.toLong() * targetW) / width).toInt().coerceAtLeast(1)
                            val scaled = if (targetW != width) {
                                Bitmap.createScaledBitmap(cropped, targetW, targetH, false)
                            } else {
                                cropped
                            }

                            jpegBaos.reset()
                            scaled.compress(Bitmap.CompressFormat.JPEG, 72, jpegBaos)
                            val bytes = jpegBaos.toByteArray()

                            if (scaled !== cropped) scaled.recycle()
                            if (cropped !== fullBmp) cropped.recycle()
                            fullBmp.recycle()

                            NativeBridge.pushJpegFrame(bytes, now * 1000L)
                            sentFrames.incrementAndGet()
                        } catch (_: Throwable) {
                            // einzelnes Frame überspringen
                        } finally {
                            img.close()
                        }
                    }, jpegHandler)
                    imageReader = reader
                }
                vd.surface = imageReader?.surface
            } else {
                vd.surface = encoderSurface
                requestSyncFrame()
            }
        }
    }

    fun requestSyncFrame() {
        val params = Bundle().apply {
            putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0)
        }
        try {
            codec?.setParameters(params)
        } catch (_: Throwable) {
            // ignore
        }
    }

    fun stop() {
        jpegModeActive.set(false)
        try {
            virtualDisplay?.release()
            imageReader?.close()
            codec?.stop()
            codec?.release()
            encoderSurface?.release()
        } catch (_: Throwable) {
            // ignore
        } finally {
            virtualDisplay = null
            imageReader = null
            codec = null
            encoderSurface = null
            encoderThread.quitSafely()
            jpegThread.quitSafely()
        }
    }
}
