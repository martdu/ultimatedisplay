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
      summary: 'Gradle-Projektdefinition für Android Studio (Pixel 9a Host-App).',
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
rootProject.name = "DisplayBridgeHost"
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
        minSdk = 31 // Android 12+ (optimal: Android 15/16 auf Pixel 9a)
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"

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
    // Optional für Zero-Latency Multi-Touch-Injection ohne Root auf Sekundär-Display:
    implementation("dev.rikka.shizuku:api:13.1.5")
    implementation("dev.rikka.shizuku:provider:13.1.5")
}
`,
    },
    {
      path: 'android-host/app/src/main/AndroidManifest.xml',
      name: 'AndroidManifest.xml',
      category: 'android-host',
      language: 'xml',
      summary: 'Foreground-Service, USB-C Accessory-Filter und Accessibility-Touch-Fallback.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_CONNECTED_DEVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PROJECTION" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />

    <uses-feature android:name="android.hardware.usb.accessory" android:required="false" />

    <application
        android:label="DisplayBridge Host"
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
            android:foregroundServiceType="connectedDevice|mediaProjection" />

        <service
            android:name=".SecondaryTouchAccessibilityService"
            android:exported="false"
            android:permission="android.permission.BIND_ACCESSIBILITY_SERVICE">
            <intent-filter>
                <action android:name="android.accessibilityservice.AccessibilityService" />
            </intent-filter>
        </service>
    </application>
</manifest>
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/NativeBridge.kt`,
      name: 'NativeBridge.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'JNI-Schnittstelle zu libdisplaybridge.so (DirectByteBuffer Zero-Copy & Touch-Callback).',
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
        System.loadLibrary("displaybridge")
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

    val secondaryDisplayId: Int
        get() = virtualDisplay?.display?.displayId ?: -1

    fun start(): Int {
        val mime = ${mimeType}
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
                            codecId = ${codecId}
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
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/TouchInjector.kt`,
      name: 'TouchInjector.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Injiziert Multi-Touch & Stylus präzise auf die secondaryDisplayId (Shizuku/ADB oder Accessibility).',
      content: `package ${pkg}

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.hardware.input.InputManager
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent

/**
 * Übersetzt die 28-Byte Rust-Touch-Pakete vom OnePlus Pad 3 oder Browser
 * in native Android-Eingaben gezielt auf dem zweiten Bildschirm (displayId).
 *
 * Primär-Modus (empfohlen, volle Multi-Touch/Drag/Stylus-Performance, kein Root nötig):
 *   Über Shizuku / ADB-Shell-Privilegien (INJECT_EVENTS) wird MotionEvent.setDisplayId(displayId)
 *   direkt in InputManager.injectInputEvent() übergeben.
 *
 * Fallback-Modus (ohne Shizuku/ADB):
 *   Android AccessibilityService.dispatchGesture() mit DisplayId-Targeting (API 30+).
 */
class TouchInjector(
    private val displayWidth: Int,
    private val displayHeight: Int,
    private val displayIdProvider: () -> Int,
) {
    private var downTimeMs: Long = 0L
    private val activePointers = LinkedHashMap<Int, PointerState>()

    data class PointerState(
        val id: Int,
        var x: Float,
        var y: Float,
        var pressure: Float,
        val toolType: Int
    )

    fun handleRemoteTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        normPressure: Int
    ) {
        val targetDisplayId = displayIdProvider()
        if (targetDisplayId <= 0) return

        val px = (normX / 65535f) * displayWidth
        val py = (normY / 65535f) * displayHeight
        val pressure = (normPressure / 65535f).coerceIn(0.05f, 1f)
        val now = SystemClock.uptimeMillis()

        val androidTool = when (toolType) {
            2 -> MotionEvent.TOOL_TYPE_STYLUS
            3 -> MotionEvent.TOOL_TYPE_MOUSE
            else -> MotionEvent.TOOL_TYPE_FINGER
        }

        val motionAction = when (action) {
            0 -> { // DOWN
                if (activePointers.isEmpty()) downTimeMs = now
                activePointers[pointerId] = PointerState(pointerId, px, py, pressure, androidTool)
                if (activePointers.size == 1) {
                    MotionEvent.ACTION_DOWN
                } else {
                    val idx = activePointers.keys.indexOf(pointerId)
                    MotionEvent.ACTION_POINTER_DOWN or (idx shl MotionEvent.ACTION_POINTER_INDEX_SHIFT)
                }
            }
            1 -> { // MOVE
                activePointers[pointerId]?.apply {
                    x = px
                    y = py
                    this.pressure = pressure
                }
                MotionEvent.ACTION_MOVE
            }
            2 -> { // UP
                val idx = activePointers.keys.indexOf(pointerId).coerceAtLeast(0)
                val act = if (activePointers.size <= 1) {
                    MotionEvent.ACTION_UP
                } else {
                    MotionEvent.ACTION_POINTER_UP or (idx shl MotionEvent.ACTION_POINTER_INDEX_SHIFT)
                }
                dispatchToSystem(targetDisplayId, act, now)
                activePointers.remove(pointerId)
                return
            }
            else -> {
                activePointers.clear()
                MotionEvent.ACTION_CANCEL
            }
        }

        dispatchToSystem(targetDisplayId, motionAction, now)
    }

    private fun dispatchToSystem(displayId: Int, action: Int, eventTime: Long) {
        if (activePointers.isEmpty()) return
        val count = activePointers.size
        val props = Array(count) { MotionEvent.PointerProperties() }
        val coords = Array(count) { MotionEvent.PointerCoords() }

        activePointers.values.forEachIndexed { idx, p ->
            props[idx].id = p.id
            props[idx].toolType = p.toolType
            coords[idx].x = p.x
            coords[idx].y = p.y
            coords[idx].pressure = p.pressure
            coords[idx].size = 0.25f
        }

        val event = MotionEvent.obtain(
            downTimeMs,
            eventTime,
            action,
            count,
            props,
            coords,
            0,
            0,
            1.0f,
            1.0f,
            0,
            0,
            InputDevice.SOURCE_TOUCHSCREEN,
            0
        )

        try {
            // Hidden API via Shizuku/HiddenApiBypass: setzt gezielt das Sekundär-Display!
            val setDisplayId = MotionEvent::class.java.getMethod("setDisplayId", Int::class.javaPrimitiveType)
            setDisplayId.invoke(event, displayId)

            val injectMethod = InputManager::class.java.getMethod(
                "injectInputEvent",
                android.view.InputEvent::class.java,
                Int::class.javaPrimitiveType
            )
            val im = InputManager::class.java.getMethod("getInstance").invoke(null)
            injectMethod.invoke(im, event, 0) // INJECT_INPUT_EVENT_MODE_ASYNC = 0
        } catch (_: Throwable) {
            // Fallback: AccessibilityService Tap/Swipe wenn Shizuku nicht aktiv ist
            SecondaryTouchAccessibilityService.instance?.dispatchTapFallback(
                displayId = displayId,
                x = coords[0].x,
                y = coords[0].y
            )
        } finally {
            event.recycle()
        }
    }
}

class SecondaryTouchAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        instance = this
    }

    override fun onAccessibilityEvent(event: android.view.accessibility.AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    fun dispatchTapFallback(displayId: Int, x: Float, y: Float) {
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0, 24)
        val gesture = GestureDescription.Builder()
            .setDisplayId(displayId)
            .addStroke(stroke)
            .build()
        dispatchGesture(gesture, null, null)
    }

    companion object {
        @Volatile
        var instance: SecondaryTouchAccessibilityService? = null
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/HostStreamService.kt`,
      name: 'HostStreamService.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Foreground-Service verbindet VirtualDisplay, Rust-Engine, USB-C AOA v2 und LAN-Browser-Server.',
      content: `package ${pkg}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.IBinder

class HostStreamService : Service(), RemoteInputCallback {

    private var displayEngine: VirtualDisplayEngine? = null
    private var touchInjector: TouchInjector? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()

        val engine = VirtualDisplayEngine(this)
        val displayId = engine.start()
        displayEngine = engine

        touchInjector = TouchInjector(
            displayWidth = ${cfg.width},
            displayHeight = ${cfg.height},
            displayIdProvider = { engine.secondaryDisplayId }
        )

        // Startet Rust LAN-Server (Native Port ${cfg.lanPort} + Browser HTTP/WS Port ${cfg.wsPort})
        NativeBridge.startHostEngine(
            nativePort = ${cfg.lanPort},
            wsPort = ${cfg.wsPort},
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
        )

        // Falls bereits per USB-C AOA mit OnePlus Pad 3 verbunden, FD direkt an Rust übergeben
        attachUsbAccessoryIfPresent()
    }

    private fun attachUsbAccessoryIfPresent() {
        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        val accessory: UsbAccessory = usbManager.accessoryList?.firstOrNull() ?: return
        if (usbManager.hasPermission(accessory)) {
            val pfd = usbManager.openAccessory(accessory) ?: return
            // detachFd() übergibt den Besitz des File-Descriptors direkt an Rust (Zero-Copy I/O)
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
        displayEngine?.stop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundNotification() {
        val channelId = "displaybridge_stream"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "Zweitbildschirm-Streaming", NotificationManager.IMPORTANCE_LOW)
        )
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("DisplayBridge aktiv")
            .setContentText("Zweitbildschirm (${cfg.width}×${cfg.height} @ ${cfg.fps} Hz) über USB-C & LAN:${cfg.wsPort}")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .build()
        startForeground(101, notif)
    }
}
`,
    },
    {
      path: 'android-host/app/src/main/res/xml/usb_accessory_filter.xml',
      name: 'usb_accessory_filter.xml',
      category: 'android-host',
      language: 'xml',
      summary: 'AOA v2 USB-Filter, damit das Pixel 9a beim Anstecken an das OnePlus Pad 3 sofort koppelt.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <usb-accessory
        manufacturer="DisplayBridge"
        model="ExternalMonitor"
        version="1.0" />
</resources>
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/MainActivity.kt`,
      name: 'MainActivity.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Jetpack-Compose-UI für das Pixel 9a: Stream starten/stoppen & lokale Browser-URL anzeigen.',
      content: `package ${pkg}

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.net.Inet4Address
import java.net.NetworkInterface

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val localIp = findLanIpAddress()

        setContent {
            var running by remember { mutableStateOf(false) }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text(
                            text = "DisplayBridge Host",
                            style = MaterialTheme.typography.headlineMedium
                        )
                        Text(
                            text = "Zweitbildschirm: ${cfg.width}×${cfg.height} @ ${cfg.fps} Hz (${cfg.codec.toUpperCase()})",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        Text(
                            text = "Browser-Zugriff im WLAN: http://$localIp:${cfg.wsPort}",
                            style = MaterialTheme.typography.bodyMedium
                        )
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
                    }
                }
            }
        }
    }

    private fun findLanIpAddress(): String {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "192.168.x.x"
        for (iface in interfaces.toList()) {
            if (!iface.isUp || iface.isLoopback) continue
            for (addr in iface.inetAddresses.toList()) {
                if (addr is Inet4Address && !addr.isLoopbackAddress) {
                    return addr.hostAddress ?: continue
                }
            }
        }
        return "192.168.x.x"
    }
}
`,
    },
  ];
}
