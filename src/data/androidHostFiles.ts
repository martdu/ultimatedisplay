import { ProjectConfig, ProjectFile } from '../types/project';

export function buildAndroidHostFiles(cfg: ProjectConfig): ProjectFile[] {
  const pkg = `${cfg.appPackageBase}.host`;
  const pkgPath = pkg.replace(/\./g, '/');
  const mimeType =
    cfg.codec === 'hevc'
      ? 'MediaFormat.MIMETYPE_VIDEO_HEVC'
      : cfg.codec === 'av1'
      ? 'MediaFormat.MIMETYPE_VIDEO_AV1'
      : 'MediaFormat.MIMETYPE_VIDEO_AVC';
  const codecId = cfg.codec === 'hevc' ? 2 : cfg.codec === 'av1' ? 3 : 1;

  return [
    {
      path: 'android-host/settings.gradle.kts',
      name: 'settings.gradle.kts',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Gradle-Projektdefinition für Android Studio & Cloud-Build (Pixel 9a Host-App).',
      content: `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "UltimateDisplayHost"
include(":app")
`,
    },
    {
      path: 'android-host/gradle.properties',
      name: 'gradle.properties',
      category: 'android-host',
      language: 'toml',
      summary: 'AndroidX- & JVM-Speicher-Konfiguration für Gradle.',
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    },
    {
      path: 'android-host/app/build.gradle.kts',
      name: 'build.gradle.kts',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Gradle-Konfiguration für die Smartphone-Host-App (Pixel 9a, API 35, ARM64).',
      content: `plugins {
    id("com.android.application") version "8.8.0"
    id("org.jetbrains.kotlin.android") version "2.1.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0"
}

android {
    namespace = "${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 31
        targetSdk = 35
        versionCode = 3
        versionName = "1.2.0"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.1")
}
`,
    },
    {
      path: 'android-host/app/src/main/AndroidManifest.xml',
      name: 'AndroidManifest.xml',
      category: 'android-host',
      language: 'xml',
      summary: 'Foreground-Service, SecondaryDesktopActivity für Display #2, USB-C Filter & Bedienungshilfen.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <uses-feature android:name="android.hardware.usb.accessory" android:required="false" />

    <queries>
        <intent>
            <action android:name="android.intent.action.MAIN" />
            <category android:name="android.intent.category.LAUNCHER" />
        </intent>
    </queries>

    <application
        android:label="UltimateDisplay Host"
        android:supportsRtl="true"
        android:theme="@android:style/Theme.Material.Light.NoActionBar">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:launchMode="singleTask">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.hardware.usb.action.USB_ACCESSORY_ATTACHED" />
            </intent-filter>
            <meta-data
                android:name="android.hardware.usb.action.USB_ACCESSORY_ATTACHED"
                android:resource="@xml/usb_accessory_filter" />
        </activity>

        <activity
            android:name=".SecondaryDesktopActivity"
            android:exported="false"
            android:launchMode="singleTask"
            android:resizeableActivity="true"
            android:configChanges="orientation|screenSize|screenLayout|smallestScreenSize|keyboardHidden|keyboard"
            android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen" />

        <service
            android:name=".HostStreamService"
            android:exported="false"
            android:foregroundServiceType="connectedDevice" />

        <service
            android:name=".SecondaryTouchAccessibilityService"
            android:exported="false"
            android:label="UltimateDisplay Touch-Steuerung"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
            <meta-data
                android:name="android.accessibilityservice"
                android:resource="@xml/accessibility_service_config" />
        </service>
    </application>
</manifest>
`,
    },
    {
      path: 'android-host/app/src/main/res/xml/usb_accessory_filter.xml',
      name: 'usb_accessory_filter.xml',
      category: 'android-host',
      language: 'xml',
      summary: 'AOA v2 USB-Filter für automatische Kopplung per USB-C.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <usb-accessory
        manufacturer="UltimateDisplay"
        model="ExternalMonitor"
        version="1.0" />
</resources>
`,
    },
    {
      path: 'android-host/app/src/main/res/xml/accessibility_service_config.xml',
      name: 'accessibility_service_config.xml',
      category: 'android-host',
      language: 'xml',
      summary: 'Aktiviert Gesten- & Touch-Injection gezielt auf dem Sekundär-Display ohne Root.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<accessibility-service xmlns:android="http://schemas.android.com/apk/res/android"
    android:accessibilityEventTypes="typeWindowStateChanged"
    android:accessibilityFeedbackType="feedbackGeneric"
    android:accessibilityFlags="flagDefault"
    android:canPerformGestures="true"
    android:notificationTimeout="50" />
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/NativeBridge.kt`,
      name: 'NativeBridge.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'JNI-Schnittstelle zu libultimatedisplay.so (H.264 Zero-Copy, HTTP-JPEG & Touch-Callback).',
      content: `package ${pkg}

import java.nio.ByteBuffer

interface RemoteInputCallback {
    fun onRemoteTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    )

    fun onRemoteNav(navCommand: Int)
    fun onRequestKeyframe()
    fun onSetJpegMode(enabled: Boolean)
}

object NativeBridge {
    init {
        System.loadLibrary("ultimatedisplay")
    }

    external fun startHostEngine(
        nativePort: Int,
        wsPort: Int,
        deviceName: String,
        callback: RemoteInputCallback
    ): Boolean

    external fun attachUsbFd(rawFd: Int)

    external fun pushEncodedFrame(
        directBuffer: ByteBuffer,
        offset: Int,
        length: Int,
        ptsUs: Long,
        isKeyframe: Boolean,
        isCsd: Boolean,
        codecId: Int
    )

    external fun pushJpegFrame(
        jpegBytes: ByteArray,
        ptsUs: Long
    )
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/VirtualDisplayEngine.kt`,
      name: 'VirtualDisplayEngine.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Dual-Mode VirtualDisplay: Hardware H.264 für Tablet/WebCodecs + automatischer HTTP-JPEG-Stream für alle Browser.',
      content: `package ${pkg}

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
    private val width: Int = ${cfg.width},
    private val height: Int = ${cfg.height},
    private val dpi: Int = ${cfg.dpi},
    private val fps: Int = ${cfg.fps},
    private val bitrateBps: Int = ${Math.round(cfg.bitrateMbps * 1_000_000)},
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
        val mime = ${mimeType}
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
                            codecId = ${codecId}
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
                        codecId = ${codecId}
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
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/SecondaryDesktopActivity.kt`,
      name: 'SecondaryDesktopActivity.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Garantierter Zweitbildschirm-Renderer: Activity-gebundene Presentation (Android 12–16 sicher) + optionale Desktop-Activity.',
      content: `package ${pkg}

import android.app.ActivityOptions
import android.app.Presentation
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Erstellt die gemeinsame Desktop-Oberfläche für den Zweitbildschirm (Display #2)
 * inklusive Live-Uhr (100ms Takt für konstanten Frame-Fluss), Touch-Test und App-Starter.
 */
internal object SecondaryDesktopUi {
    data class Handles(
        val root: View,
        val clockView: TextView,
        val pulseView: TextView
    )

    fun build(context: Context, displayId: Int, lanUrl: String): Handles {
        var tapCount = 0

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(48, 36, 48, 36)
        }

        val topBar = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val titleCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        titleCol.addView(TextView(context).apply {
            text = "UltimateDisplay · Zweitbildschirm (Display #$displayId)"
            textSize = 22f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        titleCol.addView(TextView(context).apply {
            text = "Browser: $lanUrl  ·  ${cfg.width}×${cfg.height}"
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
        })

        val rightCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
        }
        val clock = TextView(context).apply {
            text = "00:00:00"
            textSize = 24f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setTextColor(Color.parseColor("#60A5FA"))
        }
        val pulse = TextView(context).apply {
            text = "Live · Takt #0"
            textSize = 11f
            setTypeface(Typeface.MONOSPACE, Typeface.NORMAL)
            setTextColor(Color.parseColor("#34D399"))
        }
        rightCol.addView(clock)
        rightCol.addView(pulse)

        topBar.addView(titleCol)
        topBar.addView(rightCol)
        root.addView(topBar)

        val testBtn = Button(context).apply {
            text = "Touch-Rückkanal testen (0 Tipps)"
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = roundedBg("#2563EB", 14f)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = 22
                bottomMargin = 22
            }
            setPadding(32, 18, 32, 18)
            setOnClickListener {
                tapCount++
                text = "Touch funktioniert! ($tapCount Tipps empfangen)"
            }
        }
        root.addView(testBtn)

        root.addView(TextView(context).apply {
            text = "Apps auf diesem Zweitbildschirm öffnen:"
            textSize = 15f
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(0, 6, 0, 14)
        })

        val scroll = ScrollView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        val grid = GridLayout(context).apply {
            columnCount = 4
            useDefaultMargins = true
        }

        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = pm.queryIntentActivities(mainIntent, 0)
            .filter { it.activityInfo.packageName != context.packageName }
            .sortedBy { it.loadLabel(pm).toString().lowercase(Locale.GERMANY) }
            .take(28)

        for (info in apps) {
            val label = info.loadLabel(pm).toString()
            val pkgName = info.activityInfo.packageName
            val btn = Button(context).apply {
                text = label
                isAllCaps = false
                textSize = 13f
                setTextColor(Color.parseColor("#F8FAFC"))
                background = roundedBg("#1E293B", 12f)
                setPadding(20, 22, 20, 22)
                layoutParams = GridLayout.LayoutParams().apply {
                    width = 0
                    columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                    setMargins(8, 8, 8, 8)
                }
                setOnClickListener {
                    launchAppOnDisplay(context, pkgName, displayId)
                }
            }
            grid.addView(btn)
        }

        scroll.addView(grid)
        root.addView(scroll)
        return Handles(root, clock, pulse)
    }

    private fun launchAppOnDisplay(context: Context, packageName: String, displayId: Int) {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName) ?: return
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or
                Intent.FLAG_ACTIVITY_MULTIPLE_TASK
        )
        val options = ActivityOptions.makeBasic().setLaunchDisplayId(displayId)
        try {
            context.startActivity(launchIntent, options.toBundle())
        } catch (_: Throwable) {
            // App unterstützt kein externes Display
        }
    }

    private fun roundedBg(hex: String, radius: Float): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(hex))
            cornerRadius = radius
        }
    }
}

/**
 * Offizieller Android-Presentation-Renderer, gebunden an den Activity-Context von MainActivity.
 * Zeichnet auf Android 12–16 garantiert direkt auf das VirtualDisplay ohne Overlay-Rechte
 * und ohne das Hauptdisplay des Smartphones zu überdecken.
 */
class SecondaryDesktopPresentation(
    activityContext: Context,
    display: Display,
    private val lanUrl: String,
) : Presentation(activityContext, display) {

    private val uiHandler = Handler(Looper.getMainLooper())
    private var handles: SecondaryDesktopUi.Handles? = null
    private var tick = 0

    private val ticker = object : Runnable {
        override fun run() {
            val h = handles ?: return
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.GERMANY)
            h.clockView.text = fmt.format(Date())
            tick++
            h.pulseView.text = "Live · Takt #$tick"
            uiHandler.postDelayed(this, 100L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val built = SecondaryDesktopUi.build(context, display.displayId, lanUrl)
        handles = built
        setContentView(built.root)
    }

    override fun onStart() {
        super.onStart()
        uiHandler.post(ticker)
    }

    override fun onStop() {
        uiHandler.removeCallbacks(ticker)
        super.onStop()
    }
}

/**
 * Optionale eigenständige Desktop-Activity für Display #2 (wenn Entwickleroption
 * „Aktivitäten auf sekundärem Display erlauben“ aktiv ist).
 */
class SecondaryDesktopActivity : ComponentActivity() {

    private val uiHandler = Handler(Looper.getMainLooper())
    private var handles: SecondaryDesktopUi.Handles? = null
    private var tick = 0

    private val ticker = object : Runnable {
        override fun run() {
            val h = handles ?: return
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.GERMANY)
            h.clockView.text = fmt.format(Date())
            tick++
            h.pulseView.text = "Live · Takt #$tick"
            uiHandler.postDelayed(this, 100L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val lanUrl = intent.getStringExtra("lan_url") ?: "http://\${HostStreamService.findLanIpAddress()}:${cfg.wsPort}"
        val targetDisplayId = display?.displayId ?: intent.getIntExtra("display_id", HostStreamService.activeDisplayId)
        val built = SecondaryDesktopUi.build(this, targetDisplayId, lanUrl)
        handles = built
        setContentView(built.root)
    }

    override fun onResume() {
        super.onResume()
        uiHandler.post(ticker)
    }

    override fun onPause() {
        uiHandler.removeCallbacks(ticker)
        super.onPause()
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/TouchInjector.kt`,
      name: 'TouchInjector.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Volle Tap-, Scroll- & Zieh-Injection auf Display #2 via AccessibilityService (ohne Root/ADB).',
      content: `package ${pkg}

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.SystemClock

class TouchInjector(
    private val displayWidth: Int,
    private val displayHeight: Int,
    private val displayIdProvider: () -> Int,
) {
    private var activePath: Path? = null
    private var downTimeMs: Long = 0L

    fun handleRemoteTouch(
        action: Int,
        @Suppress("UNUSED_PARAMETER") pointerId: Int,
        @Suppress("UNUSED_PARAMETER") toolType: Int,
        normX: Int,
        normY: Int,
        @Suppress("UNUSED_PARAMETER") normPressure: Int
    ) {
        val targetDisplayId = displayIdProvider()
        if (targetDisplayId <= 0) return

        val px = (normX / 65535f) * displayWidth
        val py = (normY / 65535f) * displayHeight
        val now = SystemClock.uptimeMillis()

        when (action) {
            0 -> { // DOWN
                downTimeMs = now
                activePath = Path().apply { moveTo(px, py) }
            }
            1 -> { // MOVE
                activePath?.lineTo(px, py)
            }
            2 -> { // UP
                val path = activePath ?: Path().apply { moveTo(px, py) }
                path.lineTo(px, py)
                val durationMs = (now - downTimeMs).coerceIn(25L, 900L)
                SecondaryTouchAccessibilityService.instance?.dispatchPathOnDisplay(
                    displayId = targetDisplayId,
                    path = path,
                    durationMs = durationMs
                )
                activePath = null
            }
            else -> {
                activePath = null
            }
        }
    }
}

class SecondaryTouchAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: android.view.accessibility.AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    fun dispatchPathOnDisplay(displayId: Int, path: Path, durationMs: Long) {
        val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
        val gesture = GestureDescription.Builder()
            .setDisplayId(displayId)
            .addStroke(stroke)
            .build()
        dispatchGesture(gesture, null, null)
    }

    companion object {
        @Volatile
        var instance: SecondaryTouchAccessibilityService? = null

        val isEnabled: Boolean
            get() = instance != null
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/HostStreamService.kt`,
      name: 'HostStreamService.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Startet zuerst den Rust-Hub (damit SPS/PPS nie verloren gehen!), dann VirtualDisplay & Desktop-Activity.',
      content: `package ${pkg}

import android.app.ActivityOptions
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.IBinder
import java.net.Inet4Address
import java.net.NetworkInterface

class HostStreamService : Service(), RemoteInputCallback {

    private var displayEngine: VirtualDisplayEngine? = null
    private var touchInjector: TouchInjector? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()

        // WICHTIG: Rust-Hub ZUERST starten, damit der allererste SPS/PPS-Header nie verworfen wird!
        NativeBridge.startHostEngine(
            nativePort = ${cfg.lanPort},
            wsPort = ${cfg.wsPort},
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
        )

        val engine = VirtualDisplayEngine(this)
        val displayId = engine.start()
        displayEngine = engine
        activeEngine = engine
        activeDisplayId = displayId
        isRunning = true

        touchInjector = TouchInjector(
            displayWidth = ${cfg.width},
            displayHeight = ${cfg.height},
            displayIdProvider = { engine.secondaryDisplayId }
        )

        attachUsbAccessoryIfPresent()
    }

    private fun attachUsbAccessoryIfPresent() {
        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        val accessory: UsbAccessory = usbManager.accessoryList?.firstOrNull() ?: return
        if (usbManager.hasPermission(accessory)) {
            val pfd = usbManager.openAccessory(accessory) ?: return
            NativeBridge.attachUsbFd(pfd.detachFd())
        }
    }

    override fun onRemoteTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    ) {
        touchInjector?.handleRemoteTouch(action, pointerId, toolType, normX, normY, pressure)
    }

    override fun onRemoteNav(navCommand: Int) {
        val svc = SecondaryTouchAccessibilityService.instance ?: return
        when (navCommand) {
            1 -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
            2 -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)
            3 -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS)
        }
    }

    override fun onRequestKeyframe() {
        displayEngine?.requestSyncFrame()
    }

    override fun onSetJpegMode(enabled: Boolean) {
        displayEngine?.setJpegMode(enabled)
    }

    override fun onDestroy() {
        isRunning = false
        activeDisplayId = -1
        activeEngine = null
        displayEngine?.stop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundNotification() {
        val channelId = "ultimatedisplay_stream"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "Zweitbildschirm-Streaming", NotificationManager.IMPORTANCE_LOW)
        )
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("UltimateDisplay aktiv")
            .setContentText("Browser: http://\${findLanIpAddress()}:${cfg.wsPort}")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .build()
        startForeground(101, notif)
    }

    companion object {
        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var activeDisplayId: Int = -1

        @Volatile
        var activeEngine: VirtualDisplayEngine? = null

        fun findLanIpAddress(): String {
            return try {
                val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "192.168.x.x"
                for (iface in interfaces.toList()) {
                    if (!iface.isUp || iface.isLoopback) continue
                    for (addr in iface.inetAddresses.toList()) {
                        if (addr is Inet4Address && !addr.isLoopbackAddress) {
                            return addr.hostAddress ?: continue
                        }
                    }
                }
                "192.168.x.x"
            } catch (_: Throwable) {
                "192.168.x.x"
            }
        }
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/MainActivity.kt`,
      name: 'MainActivity.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Pixel 9a Oberfläche mit Live-Frame-Zähler, Vordergrund-Launch für Display #2 und Touch-Freigabe.',
      content: `package ${pkg}

import android.app.ActivityOptions
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private var activePresentation: SecondaryDesktopPresentation? = null
    private var presentedDisplayId: Int = -1

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            var running by remember { mutableStateOf(HostStreamService.isRunning) }
            var displayId by remember { mutableStateOf(HostStreamService.activeDisplayId) }
            var sentFrames by remember { mutableStateOf(0L) }
            var isJpegMode by remember { mutableStateOf(false) }
            var touchEnabled by remember { mutableStateOf(SecondaryTouchAccessibilityService.isEnabled) }
            val localIp = remember { HostStreamService.findLanIpAddress() }

            LaunchedEffect(Unit) {
                while (true) {
                    running = HostStreamService.isRunning
                    displayId = HostStreamService.activeDisplayId
                    val engine = HostStreamService.activeEngine
                    sentFrames = engine?.sentFrames?.get() ?: 0L
                    isJpegMode = engine?.isJpegMode ?: false
                    touchEnabled = SecondaryTouchAccessibilityService.isEnabled

                    // Garantiert sofortiges Bild auf Display #2 via Activity-Presentation
                    val secDisplay = engine?.display
                    if (running && secDisplay != null && presentedDisplayId != secDisplay.displayId) {
                        showPresentationOnDisplay(secDisplay, "http://$localIp:${cfg.wsPort}")
                    } else if (!running && activePresentation != null) {
                        dismissPresentation()
                    }
                    delay(400L)
                }
            }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        Text(
                            text = "UltimateDisplay Host",
                            style = MaterialTheme.typography.headlineMedium
                        )

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = "Browser im WLAN öffnen:",
                                    style = MaterialTheme.typography.labelLarge
                                )
                                Text(
                                    text = "http://$localIp:${cfg.wsPort}",
                                    style = MaterialTheme.typography.titleMedium
                                )
                                Text(
                                    text = "Tablet-App (LAN): $localIp:${cfg.lanPort}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                if (running) {
                                    Text(
                                        text = "Display #$displayId · $sentFrames Frames gesendet · Modus: " +
                                            if (isJpegMode) "HTTP-Browser (JPEG)" else "Hardware ${cfg.codec.toUpperCase()}",
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }

                        Button(
                            onClick = {
                                val intent = Intent(this@MainActivity, HostStreamService::class.java)
                                if (!running) {
                                    dismissPresentation()
                                    startForegroundService(intent)
                                    running = true
                                } else {
                                    dismissPresentation()
                                    stopService(intent)
                                    running = false
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(if (running) "Zweitbildschirm stoppen" else "Zweitbildschirm starten")
                        }

                        if (running && displayId > 0) {
                            OutlinedButton(
                                onClick = {
                                    val secDisplay = HostStreamService.activeEngine?.display
                                    if (secDisplay != null) {
                                        showPresentationOnDisplay(secDisplay, "http://$localIp:${cfg.wsPort}")
                                    }
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Zweitbildschirm neu zeichnen (Display #$displayId)")
                            }
                        }

                        OutlinedButton(
                            onClick = {
                                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                if (touchEnabled)
                                    "Touch-Steuerung aktiv (Bedienungshilfen)"
                                else
                                    "Touch-Steuerung in Bedienungshilfen aktivieren"
                            )
                        }
                    }
                }
            }
        }
    }

    private fun showPresentationOnDisplay(display: android.view.Display, lanUrl: String) {
        dismissPresentation()
        try {
            val pres = SecondaryDesktopPresentation(this, display, lanUrl)
            pres.show()
            activePresentation = pres
            presentedDisplayId = display.displayId
        } catch (_: Throwable) {
            // Fallback auf eigenständige Activity
            openDesktopActivity(display.displayId, lanUrl)
        }
    }

    private fun dismissPresentation() {
        try {
            activePresentation?.dismiss()
        } catch (_: Throwable) {
            // ignore
        } finally {
            activePresentation = null
            presentedDisplayId = -1
        }
    }

    private fun openDesktopActivity(displayId: Int, lanUrl: String) {
        val intent = Intent(this, SecondaryDesktopActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
            putExtra("lan_url", lanUrl)
            putExtra("display_id", displayId)
        }
        try {
            val opts = ActivityOptions.makeBasic().setLaunchDisplayId(displayId)
            startActivity(intent, opts.toBundle())
        } catch (_: Throwable) {
            // ignore
        }
    }

    override fun onDestroy() {
        dismissPresentation()
        super.onDestroy()
    }
}
`,
    },
  ];
}
