import { ProjectConfig, ProjectFile } from '../types/project';

export function buildAndroidReceiverFiles(cfg: ProjectConfig): ProjectFile[] {
  const pkg = `${cfg.appPackageBase}.receiver`;
  const pkgPath = pkg.replace(/\./g, '/');
  const mimeType =
    cfg.codec === 'hevc'
      ? 'MediaFormat.MIMETYPE_VIDEO_HEVC'
      : cfg.codec === 'av1'
      ? 'MediaFormat.MIMETYPE_VIDEO_AV1'
      : 'MediaFormat.MIMETYPE_VIDEO_AVC';

  return [
    {
      path: 'android-receiver/settings.gradle.kts',
      name: 'settings.gradle.kts',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Gradle-Projektdefinition für Android Studio (OnePlus Pad 3 Receiver-App).',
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
rootProject.name = "DisplayBridgeReceiver"
include(":app")
`,
    },
    {
      path: 'android-receiver/gradle.properties',
      name: 'gradle.properties',
      category: 'android-receiver',
      language: 'toml',
      summary: 'AndroidX- & JVM-Speicher-Konfiguration für Gradle.',
      content: `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`,
    },
    {
      path: 'android-receiver/app/build.gradle.kts',
      name: 'build.gradle.kts',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Gradle-Build für die Tablet-Empfänger-App (OnePlus Pad 3, 144 Hz, USB-C Host).',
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
}

dependencies {
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.activity:activity-compose:1.10.0")
    implementation(platform("androidx.compose:compose-bom:2025.02.00"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material3:material3")
}
`,
    },
    {
      path: 'android-receiver/app/src/main/AndroidManifest.xml',
      name: 'AndroidManifest.xml',
      category: 'android-receiver',
      language: 'xml',
      summary: 'USB-C Host Mode, 144 Hz Immersive Fullscreen & Netzwerk-Berechtigungen.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />

    <uses-feature android:name="android.hardware.usb.host" android:required="false" />

    <application
        android:label="DisplayBridge Monitor"
        android:hardwareAccelerated="true"
        android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen">

        <activity
            android:name=".ReceiverActivity"
            android:exported="true"
            android:configChanges="orientation|screenSize|keyboardHidden|keyboard"
            android:screenOrientation="sensorLandscape">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED" />
            </intent-filter>
        </activity>
    </application>
</manifest>
`,
    },
    {
      path: `android-receiver/app/src/main/java/${pkgPath}/HardwareDecoderSurface.kt`,
      name: 'HardwareDecoderSurface.kt',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Zero-Copy Snapdragon MediaCodec Surface-Decoder für minimale Glas-zu-Glas-Latenz.',
      content: `package ${pkg}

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
    private val width: Int = ${cfg.width},
    private val height: Int = ${cfg.height},
    private val fps: Int = ${cfg.fps},
) {
    private var decoder: MediaCodec? = null
    private val bufferInfo = MediaCodec.BufferInfo()

    fun start() {
        val mime = ${mimeType}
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
`,
    },
    {
      path: `android-receiver/app/src/main/java/${pkgPath}/UsbHostAoaManager.kt`,
      name: 'UsbHostAoaManager.kt',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Schaltet das per USB-C angeschlossene Pixel 9a per AOA v2 Handshake in den Bulk-Modus.',
      content: `package ${pkg}

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbManager

/**
 * Implementiert das Android Open Accessory (AOA v2) Host-Protokoll auf dem Tablet.
 * Vorteil: Funktioniert mit jedem Standard-USB-C-zu-USB-C-Kabel ohne ADB, ohne Root
 * und ohne USB-Debugging — bis zu 3+ Gbps über USB 3.2 Gen 1.
 */
class UsbHostAoaManager(private val usbManager: UsbManager) {

    companion object {
        private const val AOA_GET_PROTOCOL = 51
        private const val AOA_SEND_STRING = 52
        private const val AOA_START_ACCESSORY = 53

        private const val MANUFACTURER = "DisplayBridge"
        private const val MODEL = "ExternalMonitor"
        private const val DESCRIPTION = "Low-Latency Secondary Display"
        private const val VERSION = "1.0"
        private const val URI = "https://displaybridge.local"
        private const val SERIAL = "DB-PAD3-001"
    }

    fun switchPhoneToAccessoryMode(device: UsbDevice): Boolean {
        val conn: UsbDeviceConnection = usbManager.openDevice(device) ?: return false
        try {
            val protoBuf = ByteArray(2)
            val res = conn.controlTransfer(
                UsbConstants.USB_DIR_IN or UsbConstants.USB_TYPE_VENDOR,
                AOA_GET_PROTOCOL,
                0,
                0,
                protoBuf,
                protoBuf.size,
                1000
            )
            if (res < 2) return false
            val aoaVersion = (protoBuf[0].toInt() and 0xFF) or ((protoBuf[1].toInt() and 0xFF) shl 8)
            if (aoaVersion < 1) return false

            sendAoaString(conn, 0, MANUFACTURER)
            sendAoaString(conn, 1, MODEL)
            sendAoaString(conn, 2, DESCRIPTION)
            sendAoaString(conn, 3, VERSION)
            sendAoaString(conn, 4, URI)
            sendAoaString(conn, 5, SERIAL)

            // Smartphone trennt sich kurz und meldet sich mit AOA PID 0x2D00/0x2D01 neu an
            val started = conn.controlTransfer(
                UsbConstants.USB_DIR_OUT or UsbConstants.USB_TYPE_VENDOR,
                AOA_START_ACCESSORY,
                0,
                0,
                null,
                0,
                1000
            )
            return started >= 0
        } finally {
            conn.close()
        }
    }

    private fun sendAoaString(conn: UsbDeviceConnection, index: Int, value: String) {
        val bytes = (value + "\\u0000").toByteArray(Charsets.UTF_8)
        conn.controlTransfer(
            UsbConstants.USB_DIR_OUT or UsbConstants.USB_TYPE_VENDOR,
            AOA_SEND_STRING,
            0,
            index,
            bytes,
            bytes.size,
            1000
        )
    }
}
`,
    },
    {
      path: `android-receiver/app/src/main/java/${pkgPath}/TouchBackchannelView.kt`,
      name: 'TouchBackchannelView.kt',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Erfasst 10-Finger Multi-Touch, OnePlus Stylus-Druck und Maus-Events für den Rückkanal.',
      content: `package ${pkg}

import android.content.Context
import android.view.MotionEvent
import android.view.SurfaceView

/**
 * Fullscreen SurfaceView auf dem OnePlus Pad 3.
 * Normalisiert alle Finger-, Stylus- und Maus-Koordinaten exakt auf 0..65535
 * (inklusive Letterbox-Kompensation) und übergibt sie direkt an den Rust-Rückkanal.
 */
class TouchBackchannelView(
    context: Context,
    private val onTouchPacket: (action: Int, pointerId: Int, toolType: Int, nx: Int, ny: Int, pressure: Int) -> Unit
) : SurfaceView(context) {

    var remoteAspectRatio: Float = ${cfg.width}.toFloat() / ${cfg.height}.toFloat()

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val viewW = width.toFloat().coerceAtLeast(1f)
        val viewH = height.toFloat().coerceAtLeast(1f)
        val viewRatio = viewW / viewH

        // Exakte Berechnung der aktiven Video-Fläche (Letterboxing/Pillarboxing)
        val contentW: Float
        val contentH: Float
        val offsetX: Float
        val offsetY: Float
        if (viewRatio > remoteAspectRatio) {
            contentH = viewH
            contentW = viewH * remoteAspectRatio
            offsetX = (viewW - contentW) * 0.5f
            offsetY = 0f
        } else {
            contentW = viewW
            contentH = viewW / remoteAspectRatio
            offsetX = 0f
            offsetY = (viewH - contentH) * 0.5f
        }

        val masked = event.actionMasked
        val indices: IntRange = when (masked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN,
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
                event.actionIndex..event.actionIndex
            }
            else -> 0 until event.pointerCount
        }

        val wireAction = when (masked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> 0
            MotionEvent.ACTION_MOVE -> 1
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> 2
            else -> 3
        }

        for (i in indices) {
            val rawX = ((event.getX(i) - offsetX) / contentW).coerceIn(0f, 1f)
            val rawY = ((event.getY(i) - offsetY) / contentH).coerceIn(0f, 1f)
            val normX = (rawX * 65535f).toInt()
            val normY = (rawY * 65535f).toInt()
            val pressure = (event.getPressure(i).coerceIn(0f, 1f) * 65535f).toInt()

            val toolType = when (event.getToolType(i)) {
                MotionEvent.TOOL_TYPE_STYLUS -> 2
                MotionEvent.TOOL_TYPE_MOUSE -> 3
                else -> 1
            }

            onTouchPacket(wireAction, event.getPointerId(i), toolType, normX, normY, pressure)
        }
        return true
    }
}
`,
    },
    {
      path: `android-receiver/app/src/main/java/${pkgPath}/ReceiverActivity.kt`,
      name: 'ReceiverActivity.kt',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Fullscreen-Monitor-Activity für das OnePlus Pad 3 mit 144 Hz, USB-C AOA Auto-Start & Touch-Rückkanal.',
      content: `package ${pkg}

import android.hardware.usb.UsbManager
import android.os.Bundle
import android.view.SurfaceHolder
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.activity.ComponentActivity

class ReceiverActivity : ComponentActivity(), SurfaceHolder.Callback {

    private var decoderSurface: HardwareDecoderSurface? = null
    private lateinit var touchView: TouchBackchannelView
    private lateinit var aoaManager: UsbHostAoaManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        aoaManager = UsbHostAoaManager(usbManager)

        touchView = TouchBackchannelView(this) { action, pointerId, toolType, nx, ny, pressure ->
            // Übergibt 28-Byte Touch-Event sofort an den Rust-Client (USB-C oder LAN)
            sendTouchToRust(action, pointerId, toolType, nx, ny, pressure)
        }
        touchView.holder.addCallback(this)
        setContentView(touchView)

        enableImmersiveFullscreen()
        tryConnectAttachedPhone(usbManager)
    }

    private fun tryConnectAttachedPhone(usbManager: UsbManager) {
        for (device in usbManager.deviceList.values) {
            if (usbManager.hasPermission(device)) {
                aoaManager.switchPhoneToAccessoryMode(device)
            }
        }
    }

    private fun enableImmersiveFullscreen() {
        window.insetsController?.let { controller ->
            controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
            controller.systemBarsBehavior =
                WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        decoderSurface = HardwareDecoderSurface(holder.surface).also { it.start() }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        decoderSurface?.stop()
        decoderSurface = null
    }

    private external fun sendTouchToRust(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    )

    companion object {
        init {
            System.loadLibrary("displaybridge")
        }
    }
}
`,
    },
  ];
}
