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
    private var reusableRowBuf: ByteArray? = null
    private var reusableTightBuf: ByteBuffer? = null

    val sentFrames = AtomicLong(0)
    val jpegFrames = AtomicLong(0)

    @Volatile
    var lastError: String = ""

    val isJpegMode: Boolean
        get() = jpegModeActive.get()

    val display: Display?
        get() = virtualDisplay?.display

    val secondaryDisplayId: Int
        get() = virtualDisplay?.display?.displayId ?: -1

    fun start(): Int {
        val mime = MediaFormat.MIMETYPE_VIDEO_AVC
        val surface: Surface = try {
            val hwCodec = createAndStartEncoder(mime)
            codec = hwCodec
            hwCodec.createInputSurface().also { encoderSurface = it }
        } catch (e: Throwable) {
            lastError = "H.264-Fallback auf JPEG: ${e.message}"
            jpegModeActive.set(true)
            ensureImageReader().surface
        }

        val displayManager = context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val primaryFlags = DisplayManager.VIRTUAL_DISPLAY_FLAG_PUBLIC or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY
        val fallbackFlags = DisplayManager.VIRTUAL_DISPLAY_FLAG_PRESENTATION or
            DisplayManager.VIRTUAL_DISPLAY_FLAG_OWN_CONTENT_ONLY

        virtualDisplay = try {
            displayManager.createVirtualDisplay(
                "UltimateDisplay-Secondary",
                width,
                height,
                dpi,
                surface,
                primaryFlags
            )
        } catch (_: SecurityException) {
            displayManager.createVirtualDisplay(
                "UltimateDisplay-Secondary",
                width,
                height,
                dpi,
                surface,
                fallbackFlags
            )
        }

        if (jpegModeActive.get()) {
            jpegHandler.post {
                val reader = ensureImageReader()
                virtualDisplay?.surface = reader.surface
                try {
                    virtualDisplay?.resize(width, height, dpi)
                } catch (_: Throwable) {
                }
            }
        }
        return secondaryDisplayId
    }

    private fun createAndStartEncoder(mime: String): MediaCodec {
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

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) {
                lastError = "Encoder: ${e.diagnosticInfo}"
            }

            override fun onOutputFormatChanged(mc: MediaCodec, fmt: MediaFormat) {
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

        try {
            val format = MediaFormat.createVideoFormat(mime, width, height).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, fps)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)
                setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
                setInteger(MediaFormat.KEY_PRIORITY, 0)
                setInteger(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 100_000)
            }
            hwCodec.configure(format, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        } catch (_: Throwable) {
            // Minimal-Format für maximale Gerätekompatibilität (z.B. Tensor / Exynos)
            val fallbackFormat = MediaFormat.createVideoFormat(mime, width, height).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, fps)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            hwCodec.configure(fallbackFormat, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        }
        hwCodec.start()
        return hwCodec
    }

    private fun ensureImageReader(): ImageReader {
        imageReader?.let { return it }
        val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 3)
        reader.setOnImageAvailableListener({ ir ->
            val img = try {
                ir.acquireLatestImage()
            } catch (_: Throwable) {
                null
            } ?: return@setOnImageAvailableListener

            try {
                val now = SystemClock.uptimeMillis()
                if (now - lastJpegEncodeMs < 33L) return@setOnImageAvailableListener // ~30 FPS
                lastJpegEncodeMs = now

                val plane = img.planes[0]
                val buffer = plane.buffer
                buffer.rewind()
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val imgW = img.width
                val imgH = img.height
                val rowBytes = imgW * pixelStride

                val bmp = Bitmap.createBitmap(imgW, imgH, Bitmap.Config.ARGB_8888)
                if (rowStride == rowBytes && buffer.remaining() >= rowBytes * imgH) {
                    bmp.copyPixelsFromBuffer(buffer)
                } else {
                    // Row-by-row Copy: 100% sicher bei GPU-Row-Padding (Google Tensor G4 / Mali)
                    val totalBytes = rowBytes * imgH
                    val rowBuf = reusableRowBuf?.takeIf { it.size == rowBytes }
                        ?: ByteArray(rowBytes).also { reusableRowBuf = it }
                    val tight = reusableTightBuf?.takeIf { it.capacity() == totalBytes }
                        ?: ByteBuffer.allocate(totalBytes).also { reusableTightBuf = it }
                    tight.clear()
                    val limit = buffer.limit()
                    for (y in 0 until imgH) {
                        val pos = y * rowStride
                        if (pos + rowBytes > limit) break
                        buffer.position(pos)
                        buffer.get(rowBuf, 0, rowBytes)
                        tight.put(rowBuf)
                    }
                    tight.rewind()
                    bmp.copyPixelsFromBuffer(tight)
                }

                val targetW = imgW.coerceAtMost(1280)
                val targetH = ((imgH.toLong() * targetW) / imgW).toInt().coerceAtLeast(1)
                val scaled = if (targetW != imgW) {
                    Bitmap.createScaledBitmap(bmp, targetW, targetH, false)
                } else {
                    bmp
                }

                jpegBaos.reset()
                scaled.compress(Bitmap.CompressFormat.JPEG, 72, jpegBaos)
                val bytes = jpegBaos.toByteArray()

                if (scaled !== bmp) scaled.recycle()
                bmp.recycle()

                NativeBridge.pushJpegFrame(bytes, now * 1000L)
                sentFrames.incrementAndGet()
                jpegFrames.incrementAndGet()
                lastError = ""
            } catch (e: Throwable) {
                lastError = "JPEG-Frame: ${e.javaClass.simpleName}: ${e.message}"
            } finally {
                img.close()
            }
        }, jpegHandler)
        imageReader = reader
        return reader
    }

    /**
     * Schaltet das VirtualDisplay nahtlos zwischen Hardware-H.264 (Tablet / WebCodecs)
     * und universellem HTTP-JPEG-Stream (jeder Browser über unverschlüsseltes LAN-HTTP) um.
     */
    fun setJpegMode(enabled: Boolean) {
        jpegModeActive.set(enabled)
        jpegHandler.post {
            val vd = virtualDisplay ?: return@post
            if (enabled) {
                val reader = ensureImageReader()
                vd.surface = reader.surface
                try {
                    // Erzwingt sofortiges SurfaceFlinger-Rebinding auf Pixel / Android 15–16
                    vd.resize(width, height, dpi)
                } catch (_: Throwable) {
                }
            } else {
                val encSurf = encoderSurface ?: return@post
                vd.surface = encSurf
                try {
                    vd.resize(width, height, dpi)
                } catch (_: Throwable) {
                }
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
            reusableRowBuf = null
            reusableTightBuf = null
            encoderThread.quitSafely()
            jpegThread.quitSafely()
        }
    }
}
