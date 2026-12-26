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
        versionCode = 2
        versionName = "1.1.0"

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
      summary: 'Foreground-Service, USB-C Accessory-Filter, App-Launcher-Query & Bedienungshilfen-Touch-Service.',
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
      summary: 'JNI-Schnittstelle zu libultimatedisplay.so (DirectByteBuffer Zero-Copy & Touch-Callback).',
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
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/VirtualDisplayEngine.kt`,
      name: 'VirtualDisplayEngine.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Erstellt Androids zweiten Bildschirm & koppelt ihn direkt an den Hardware-Encoder (Zero-Copy).',
      content: `package ${pkg}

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
    private val width: Int = ${cfg.width},
    private val height: Int = ${cfg.height},
    private val dpi: Int = ${cfg.dpi},
    private val fps: Int = ${cfg.fps},
    private val bitrateBps: Int = ${Math.round(cfg.bitrateMbps * 1_000_000)},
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
                            codecId = ${codecId}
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
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/SecondaryDesktopPresentation.kt`,
      name: 'SecondaryDesktopPresentation.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Sofort sichtbarer Desktop-Launcher auf Display #2 (verhindert Schwarzbild & startet Apps direkt auf Display #2).',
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
import android.view.ViewGroup
import android.widget.Button
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Rendert sofort eine echte Desktop-Oberfläche + App-Starter auf dem zweiten Bildschirm,
 * sodass im Browser und auf dem Tablet unmittelbar ein klares Bild erscheint und jede
 * installierte App mit einem Tipp direkt auf Display #2 geöffnet werden kann.
 */
class SecondaryDesktopPresentation(
    private val hostContext: Context,
    private val targetDisplay: Display,
    private val lanUrl: String
) : Presentation(hostContext, targetDisplay) {

    private val uiHandler = Handler(Looper.getMainLooper())
    private var clockView: TextView? = null
    private var tapCount = 0

    private val clockTicker = object : Runnable {
        override fun run() {
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.GERMANY)
            clockView?.text = fmt.format(Date())
            uiHandler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(48, 36, 48, 36)
        }

        // Top Bar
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
            text = "UltimateDisplay · Zweitbildschirm (Display #\${targetDisplay.displayId})"
            textSize = 22f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        titleCol.addView(TextView(context).apply {
            text = "LAN Browser: $lanUrl  ·  ${cfg.width}×${cfg.height} @ ${cfg.fps} Hz (${cfg.codec.toUpperCase()})"
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
        })

        val clock = TextView(context).apply {
            textSize = 24f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setTextColor(Color.parseColor("#60A5FA"))
        }
        clockView = clock

        topBar.addView(titleCol)
        topBar.addView(clock)
        root.addView(topBar)

        // Touch-Test Button
        val testBtn = Button(context).apply {
            text = "Touch-Rückkanal testen (0 Tipps)"
            setTextColor(Color.WHITE)
            background = roundedBg("#2563EB", 16f)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = 24
                bottomMargin = 24
            }
            setPadding(32, 18, 32, 18)
            setOnClickListener {
                tapCount++
                text = "Touch funktioniert! ($tapCount Tipps empfangen)"
            }
        }
        root.addView(testBtn)

        // App-Starter Überschrift
        root.addView(TextView(context).apply {
            text = "Apps direkt auf diesem Zweitbildschirm öffnen:"
            textSize = 15f
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(0, 8, 0, 16)
        })

        // Scrollbare App-Liste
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

        val pm = hostContext.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = pm.queryIntentActivities(mainIntent, 0)
            .filter { it.activityInfo.packageName != hostContext.packageName }
            .sortedBy { it.loadLabel(pm).toString().lowercase(Locale.GERMANY) }
            .take(24)

        for (info in apps) {
            val label = info.loadLabel(pm).toString()
            val pkgName = info.activityInfo.packageName
            val btn = Button(context).apply {
                text = label
                isAllCaps = false
                textSize = 13f
                setTextColor(Color.parseColor("#F8FAFC"))
                background = roundedBg("#1E293B", 14f)
                setPadding(24, 24, 24, 24)
                layoutParams = GridLayout.LayoutParams().apply {
                    width = 0
                    columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                    setMargins(10, 10, 10, 10)
                }
                setOnClickListener {
                    launchAppOnSecondaryDisplay(pkgName)
                }
            }
            grid.addView(btn)
        }

        scroll.addView(grid)
        root.addView(scroll)
        setContentView(root)
        uiHandler.post(clockTicker)
    }

    private fun launchAppOnSecondaryDisplay(packageName: String) {
        val launchIntent = hostContext.packageManager.getLaunchIntentForPackage(packageName) ?: return
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or
                Intent.FLAG_ACTIVITY_MULTIPLE_TASK
        )
        val options = ActivityOptions.makeBasic().setLaunchDisplayId(targetDisplay.displayId)
        try {
            hostContext.startActivity(launchIntent, options.toBundle())
        } catch (_: Throwable) {
            // Manche Apps verbieten Sekundärdisplays
        }
    }

    private fun roundedBg(hex: String, radius: Float): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(hex))
            cornerRadius = radius
        }
    }

    override fun onStop() {
        uiHandler.removeCallbacks(clockTicker)
        super.onStop()
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/TouchInjector.kt`,
      name: 'TouchInjector.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Volle Tap-, Scroll- & Zieh-Injection auf Display #2 via AccessibilityService (ohne Root/ADB) + InputManager.',
      content: `package ${pkg}

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.SystemClock

/**
 * Übersetzt die 28-Byte Rust-Touch-Pakete vom Browser oder Tablet in echte
 * Tipps, Zieh- und Scroll-Gesten gezielt auf dem zweiten Bildschirm (displayId).
 * Funktioniert ohne Root und ohne ADB, sobald der Bedienungshilfen-Dienst aktiv ist.
 */
class TouchInjector(
    private val displayWidth: Int,
    private val displayHeight: Int,
    private val displayIdProvider: () -> Int,
) {
    private var activePath: Path? = null
    private var downTimeMs: Long = 0L
    private var startX: Float = 0f
    private var startY: Float = 0f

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
                startX = px
                startY = py
                activePath = Path().apply { moveTo(px, py) }
            }
            1 -> { // MOVE
                activePath?.lineTo(px, py)
            }
            2 -> { // UP -> komplette Tap- oder Swipe-Geste auf Display #2 ausführen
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
      summary: 'Foreground-Service startet VirtualDisplay, Desktop-Presentation, Rust-Server & Touch-Rückkanal.',
      content: `package ${pkg}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.net.Inet4Address
import java.net.NetworkInterface

class HostStreamService : Service(), RemoteInputCallback {

    private var displayEngine: VirtualDisplayEngine? = null
    private var touchInjector: TouchInjector? = null
    private var presentation: SecondaryDesktopPresentation? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()

        val engine = VirtualDisplayEngine(this)
        val displayId = engine.start()
        displayEngine = engine
        activeDisplayId = displayId
        isRunning = true

        touchInjector = TouchInjector(
            displayWidth = ${cfg.width},
            displayHeight = ${cfg.height},
            displayIdProvider = { engine.secondaryDisplayId }
        )

        val lanUrl = "http://\${findLanIpAddress()}:${cfg.wsPort}"
        engine.display?.let { secondaryDisplay ->
            mainHandler.post {
                presentation = SecondaryDesktopPresentation(this, secondaryDisplay, lanUrl).apply {
                    show()
                }
            }
        }

        NativeBridge.startHostEngine(
            nativePort = ${cfg.lanPort},
            wsPort = ${cfg.wsPort},
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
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

    override fun onDestroy() {
        isRunning = false
        activeDisplayId = -1
        mainHandler.post {
            presentation?.dismiss()
            presentation = null
        }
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
      summary: 'Plug-and-Play Oberfläche für das Pixel 9a mit Live-Browser-URL und 1-Klick Touch-Freigabe.',
      content: `package ${pkg}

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

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            var running by remember { mutableStateOf(HostStreamService.isRunning) }
            var touchEnabled by remember { mutableStateOf(SecondaryTouchAccessibilityService.isEnabled) }
            val localIp = remember { HostStreamService.findLanIpAddress() }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text(
                            text = "UltimateDisplay Host",
                            style = MaterialTheme.typography.headlineMedium
                        )
                        Text(
                            text = "Profil: ${cfg.width}×${cfg.height} @ ${cfg.fps} Hz (${cfg.codec.toUpperCase()})",
                            style = MaterialTheme.typography.bodyMedium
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
                            }
                        }

                        Button(
                            onClick = {
                                val intent = Intent(this@MainActivity, HostStreamService::class.java)
                                if (!running) {
                                    startForegroundService(intent)
                                    running = true
                                } else {
                                    stopService(intent)
                                    running = false
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(if (running) "Zweitbildschirm stoppen" else "Zweitbildschirm starten")
                        }

                        OutlinedButton(
                            onClick = {
                                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                                touchEnabled = SecondaryTouchAccessibilityService.isEnabled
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
}
`,
    },
  ];
}
