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
      summary: 'Gradle-Projektdefinition für Android Studio & Cloud-Build (OnePlus Pad 3 Receiver-App).',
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
rootProject.name = "UltimateDisplayReceiver"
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
      summary: 'Gradle-Build für die Tablet-Empfänger-App (OnePlus Pad 3, 144 Hz, USB-C Host & LAN).',
      content: `plugins {
    id("com.android.application") version "8.8.0"
    id("org.jetbrains.kotlin.android") version "2.1.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0"
}

val udKeystorePath = System.getenv("UD_KEYSTORE_PATH")
    ?: "\${System.getProperty("user.home")}/.android/ultimatedisplay.jks"
val udKeystoreFile = file(udKeystorePath)
val udVersionCodeProp = (findProperty("udVersionCode") as? String)?.toIntOrNull()

android {
    namespace = "${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 31
        targetSdk = 35
        versionCode = udVersionCodeProp ?: 9
        versionName = "2.1.0"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    if (udKeystoreFile.exists()) {
        signingConfigs {
            create("stable") {
                storeFile = udKeystoreFile
                storePassword = System.getenv("UD_KEYSTORE_PASS") ?: "ultimatedisplay-update-key"
                keyAlias = System.getenv("UD_KEY_ALIAS") ?: "ultimatedisplay"
                keyPassword = System.getenv("UD_KEY_PASS")
                    ?: System.getenv("UD_KEYSTORE_PASS")
                    ?: "ultimatedisplay-update-key"
            }
        }
    }

    buildTypes {
        getByName("debug") {
            if (udKeystoreFile.exists()) {
                signingConfig = signingConfigs.getByName("stable")
            }
        }
        getByName("release") {
            isMinifyEnabled = false
            if (udKeystoreFile.exists()) {
                signingConfig = signingConfigs.getByName("stable")
            }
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
      summary: 'USB-C Host Mode, mDNS Auto-Discovery & Immersive Fullscreen.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_WIFI_STATE" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission android:name="android.permission.CHANGE_WIFI_MULTICAST_STATE" />

    <uses-feature android:name="android.hardware.usb.host" android:required="false" />

    <application
        android:label="UltimateDisplay Monitor"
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
      path: `android-receiver/app/src/main/java/${pkgPath}/ReceiverNativeBridge.kt`,
      name: 'ReceiverNativeBridge.kt',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'JNI-Brücke für den Rust-LAN-Client & 28-Byte-Touch-Rückkanal auf dem Tablet.',
      content: `package ${pkg}

interface ReceiverStreamCallback {
    fun onVideoFrame(
        data: ByteArray,
        length: Int,
        ptsUs: Long,
        isKeyframe: Boolean,
        isCsd: Boolean
    )

    fun onJpegFrame(
        data: ByteArray,
        length: Int,
        ptsUs: Long
    )

    fun onDisconnected(reason: String)
}

object ReceiverNativeBridge {
    init {
        System.loadLibrary("ultimatedisplay")
    }

    external fun startLanClient(
        hostIp: String,
        port: Int,
        callback: ReceiverStreamCallback
    ): Boolean

    external fun stopReceiver()

    external fun sendTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    )

    external fun sendNav(navCmd: Int)

    external fun sendDisplayConfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    )
}
`,
    },
    {
      path: `android-receiver/app/src/main/java/${pkgPath}/HardwareDecoderSurface.kt`,
      name: 'HardwareDecoderSurface.kt',
      category: 'android-receiver',
      language: 'kotlin',
      summary: 'Zero-Copy Snapdragon MediaCodec Surface-Decoder mit automatischer Keyframe-Synchronisation.',
      content: `package ${pkg}

import android.media.MediaCodec
import android.media.MediaFormat
import android.view.Surface

class HardwareDecoderSurface(
    private val surface: Surface,
    private val width: Int = ${cfg.width},
    private val height: Int = ${cfg.height},
    private val fps: Int = ${cfg.fps},
) {
    private var decoder: MediaCodec? = null
    private val bufferInfo = MediaCodec.BufferInfo()
    private val lock = Any()
    private var syncedToKeyframe = false

    fun start() {
        synchronized(lock) {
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

class UsbHostAoaManager(private val usbManager: UsbManager) {

    companion object {
        private const val AOA_GET_PROTOCOL = 51
        private const val AOA_SEND_STRING = 52
        private const val AOA_START_ACCESSORY = 53

        private const val MANUFACTURER = "UltimateDisplay"
        private const val MODEL = "ExternalMonitor"
        private const val DESCRIPTION = "Low-Latency Secondary Display"
        private const val VERSION = "1.0"
        private const val URI = "https://ultimatedisplay.local"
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
      summary: 'Erfasst Multi-Touch, OnePlus Stylus-Druck und Maus-Events für den Rust-Rückkanal.',
      content: `package ${pkg}

import android.content.Context
import android.view.MotionEvent
import android.view.SurfaceView

class TouchBackchannelView(
    context: Context,
    private val onTouchPacket: (action: Int, pointerId: Int, toolType: Int, nx: Int, ny: Int, pressure: Int) -> Unit
) : SurfaceView(context) {

    var remoteAspectRatio: Float = ${cfg.width}.toFloat() / ${cfg.height}.toFloat()

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val viewW = width.toFloat().coerceAtLeast(1f)
        val viewH = height.toFloat().coerceAtLeast(1f)
        val viewRatio = viewW / viewH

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
      summary: 'Plug-and-Play Tablet-App mit automatischer WLAN-Erkennung (mDNS), IP-Eingabe & Fullscreen-Monitor.',
      content: `package ${pkg}

import android.content.Context
import android.graphics.BitmapFactory
import android.graphics.Color as AndroidColor
import android.graphics.Paint
import android.graphics.RectF
import android.hardware.usb.UsbManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Bundle
import android.view.SurfaceHolder
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.viewinterop.AndroidView
import java.util.concurrent.atomic.AtomicBoolean

data class DiscoveredHost(val name: String, val ip: String, val port: Int)
data class ResolutionPreset(val label: String, val width: Int, val height: Int, val dpi: Int, val bitrateMbps: Int)

class ReceiverActivity : ComponentActivity(), ReceiverStreamCallback {

    private var decoderSurface: HardwareDecoderSurface? = null
    private var surfaceHolderRef: SurfaceHolder? = null
    private var touchViewRef: TouchBackchannelView? = null
    private val renderLock = Any()
    private val hasFirstFrame = AtomicBoolean(false)
    private val bitmapPaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private lateinit var aoaManager: UsbHostAoaManager
    private var nsdManager: NsdManager? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null

    private val discoveredHosts = mutableStateListOf<DiscoveredHost>()
    private var activeHostIp by mutableStateOf<String?>(null)
    private var activeHostPort by mutableStateOf(${cfg.lanPort})
    private var statusMessage by mutableStateOf("Suche Pixel-Host im lokalen WLAN…")
    private var streamFrames by mutableStateOf(0L)
    private var streamModeLabel by mutableStateOf("Verbinde…")

    private var selectedWidth by mutableStateOf(2560)
    private var selectedHeight by mutableStateOf(1600)
    private var selectedDpi by mutableStateOf(280)
    private var selectedBitrate by mutableStateOf(28)

    private fun detectNativeScreenPreset(): ResolutionPreset {
        val bounds = windowManager.currentWindowMetrics.bounds
        val rawW = maxOf(bounds.width(), bounds.height()).coerceIn(1280, 3840)
        val rawH = minOf(bounds.width(), bounds.height()).coerceIn(720, 2400)
        val w = ((rawW + 4) / 8) * 8
        val h = ((rawH + 4) / 8) * 8
        val dpi = resources.displayMetrics.densityDpi.coerceIn(160, 440)
        val br = when {
            w >= 3200 -> 36
            w >= 2400 -> 28
            else -> 20
        }
        return ResolutionPreset("Exakt Tablet (\${w}×\${h})", w, h, dpi, br)
    }

    private fun applyResolutionToHost(w: Int, h: Int, dpi: Int, bitrateMbps: Int) {
        selectedWidth = w
        selectedHeight = h
        selectedDpi = dpi
        selectedBitrate = bitrateMbps
        touchViewRef?.remoteAspectRatio = w.toFloat() / h.toFloat()
        if (activeHostIp != null) {
            ReceiverNativeBridge.sendDisplayConfig(w, h, dpi, 60, 82, bitrateMbps)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val nativePreset = detectNativeScreenPreset()
        selectedWidth = nativePreset.width
        selectedHeight = nativePreset.height
        selectedDpi = nativePreset.dpi
        selectedBitrate = nativePreset.bitrateMbps

        val presets = listOf(
            nativePreset,
            ResolutionPreset("FHD+ (1920×1200)", 1920, 1200, 210, 20),
            ResolutionPreset("QHD+ (2560×1600)", 2560, 1600, 280, 28),
            ResolutionPreset("3K (3000×2000)", 3000, 2000, 330, 32),
            ResolutionPreset("Pad 3 (3392×2400)", 3392, 2400, 360, 36),
            ResolutionPreset("4K UHD (3840×2160)", 3840, 2160, 420, 40)
        )

        val versionLabel = try {
            val info = packageManager.getPackageInfo(packageName, 0)
            "v\${info.versionName} (Build \${info.longVersionCode})"
        } catch (_: Throwable) {
            "v2.1.0"
        }

        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        aoaManager = UsbHostAoaManager(usbManager)
        tryConnectAttachedPhone(usbManager)
        startMdnsDiscovery()

        setContent {
            var manualIp by remember { mutableStateOf("192.168.178.42") }
            var showResMenu by remember { mutableStateOf(false) }

            MaterialTheme {
                val connectedIp = activeHostIp
                if (connectedIp == null) {
                    Surface(modifier = Modifier.fillMaxSize()) {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .safeDrawingPadding()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 24.dp, vertical = 20.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = "UltimateDisplay Monitor",
                                    style = MaterialTheme.typography.headlineSmall
                                )
                                Text(
                                    text = versionLabel,
                                    style = MaterialTheme.typography.labelMedium,
                                    color = MaterialTheme.colorScheme.primary
                                )
                            }
                            Text(
                                text = statusMessage,
                                style = MaterialTheme.typography.bodyMedium
                            )

                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(
                                    modifier = Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = "Ziel-Auflösung (wird automatisch ans Pixel gesendet):",
                                        style = MaterialTheme.typography.titleSmall
                                    )
                                    Text(
                                        text = "Gewählt: \${selectedWidth}×\${selectedHeight} @ \${selectedDpi} DPI · \${selectedBitrate} Mbit/s",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.primary
                                    )
                                    presets.chunked(2).forEach { pair ->
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            pair.forEach { p ->
                                                val active = selectedWidth == p.width && selectedHeight == p.height
                                                if (active) {
                                                    Button(
                                                        onClick = { applyResolutionToHost(p.width, p.height, p.dpi, p.bitrateMbps) },
                                                        modifier = Modifier.weight(1f)
                                                    ) { Text(p.label) }
                                                } else {
                                                    OutlinedButton(
                                                        onClick = { applyResolutionToHost(p.width, p.height, p.dpi, p.bitrateMbps) },
                                                        modifier = Modifier.weight(1f)
                                                    ) { Text(p.label) }
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            if (discoveredHosts.isNotEmpty()) {
                                Text(
                                    text = "Gefundene Smartphones im WLAN:",
                                    style = MaterialTheme.typography.titleSmall
                                )
                                discoveredHosts.forEach { host ->
                                    Button(
                                        onClick = { connectToHost(host.ip, host.port) },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("\${host.name} verbinden (\${host.ip}:\${host.port})")
                                    }
                                }
                            }

                            HorizontalDivider()

                            OutlinedTextField(
                                value = manualIp,
                                onValueChange = { manualIp = it },
                                label = { Text("Smartphone IP-Adresse (WLAN)") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )

                            Button(
                                onClick = { connectToHost(manualIp.trim(), ${cfg.lanPort}) },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Per WLAN verbinden (Port ${cfg.lanPort})")
                            }
                        }
                    }
                } else {
                    Box(modifier = Modifier.fillMaxSize().background(Color.Black)) {
                        AndroidView(
                            modifier = Modifier.fillMaxSize(),
                            factory = { ctx ->
                                TouchBackchannelView(ctx) { action, pointerId, toolType, nx, ny, pressure ->
                                    ReceiverNativeBridge.sendTouch(action, pointerId, toolType, nx, ny, pressure)
                                }.also { view ->
                                    touchViewRef = view
                                    view.remoteAspectRatio = selectedWidth.toFloat() / selectedHeight.toFloat()
                                    view.holder.addCallback(object : SurfaceHolder.Callback {
                                        override fun surfaceCreated(holder: SurfaceHolder) {
                                            surfaceHolderRef = holder
                                            streamFrames = 0L
                                            streamModeLabel = "Verbinde mit $connectedIp:$activeHostPort…"
                                            synchronized(renderLock) {
                                                decoderSurface?.stop()
                                                decoderSurface = null
                                            }
                                            ReceiverNativeBridge.startLanClient(
                                                connectedIp,
                                                activeHostPort,
                                                this@ReceiverActivity
                                            )
                                            // Exakte Tablet-Auflösung automatisch nach Verbindungsaufbau ans Pixel senden
                                            view.postDelayed({
                                                ReceiverNativeBridge.sendDisplayConfig(
                                                    selectedWidth,
                                                    selectedHeight,
                                                    selectedDpi,
                                                    60,
                                                    82,
                                                    selectedBitrate
                                                )
                                            }, 350L)
                                        }

                                        override fun surfaceChanged(
                                            holder: SurfaceHolder,
                                            format: Int,
                                            width: Int,
                                            height: Int
                                        ) = Unit

                                        override fun surfaceDestroyed(holder: SurfaceHolder) {
                                            ReceiverNativeBridge.stopReceiver()
                                            synchronized(renderLock) {
                                                decoderSurface?.stop()
                                                decoderSurface = null
                                                surfaceHolderRef = null
                                            }
                                        }
                                    })
                                }
                            }
                        )

                        if (streamFrames == 0L) {
                            Column(
                                modifier = Modifier.align(Alignment.Center).padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                CircularProgressIndicator()
                                Text(
                                    text = streamModeLabel,
                                    color = Color.White,
                                    style = MaterialTheme.typography.titleMedium
                                )
                                Text(
                                    text = "Tipp: Stelle sicher, dass auf dem Pixel 9a „Echten Android-Desktop starten“ aktiv ist.",
                                    color = Color.LightGray,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }

                        // Dezente Navigations-, Auflösungs- & Trennleiste oben rechts
                        Column(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .safeDrawingPadding()
                                .padding(12.dp),
                            horizontalAlignment = Alignment.End,
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                FilledTonalButton(onClick = { showResMenu = !showResMenu }) {
                                    Text("\${selectedWidth}×\${selectedHeight}")
                                }
                                FilledTonalButton(onClick = { ReceiverNativeBridge.sendNav(1) }) {
                                    Text("Zurück")
                                }
                                FilledTonalButton(onClick = { ReceiverNativeBridge.sendNav(2) }) {
                                    Text("Home")
                                }
                                FilledTonalButton(onClick = { ReceiverNativeBridge.sendNav(3) }) {
                                    Text("Übersicht")
                                }
                                Button(onClick = { disconnect() }) {
                                    Text("Trennen")
                                }
                            }
                            if (showResMenu) {
                                Card {
                                    Column(
                                        modifier = Modifier.padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        presets.forEach { p ->
                                            TextButton(
                                                onClick = {
                                                    applyResolutionToHost(p.width, p.height, p.dpi, p.bitrateMbps)
                                                    showResMenu = false
                                                }
                                            ) {
                                                Text(p.label)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun connectToHost(rawInput: String, defaultPort: Int) {
        val cleaned = rawInput
            .trim()
            .removePrefix("http://")
            .removePrefix("https://")
            .substringBefore("/")
        if (cleaned.isBlank()) return

        val parts = cleaned.split(":")
        val hostIp = parts[0].trim()
        val parsedPort = parts.getOrNull(1)?.toIntOrNull()
        // Falls aus Versehen der Browser-Port (${cfg.wsPort}) eingegeben wurde -> automatisch nativen Port (${cfg.lanPort}) nutzen
        val finalPort = when {
            parsedPort == null || parsedPort <= 0 -> defaultPort
            parsedPort == ${cfg.wsPort} -> ${cfg.lanPort}
            else -> parsedPort
        }

        enableImmersiveFullscreen()
        activeHostPort = finalPort
        hasFirstFrame.set(false)
        streamFrames = 0L
        streamModeLabel = "Verbinde mit $hostIp:$finalPort…"
        statusMessage = "Verbinde mit $hostIp:$finalPort…"
        activeHostIp = hostIp
    }

    private fun disconnect() {
        ReceiverNativeBridge.stopReceiver()
        synchronized(renderLock) {
            decoderSurface?.stop()
            decoderSurface = null
        }
        hasFirstFrame.set(false)
        activeHostIp = null
        streamFrames = 0L
        statusMessage = "Verbindung getrennt."
    }

    override fun onVideoFrame(
        data: ByteArray,
        length: Int,
        ptsUs: Long,
        isKeyframe: Boolean,
        isCsd: Boolean
    ) {
        synchronized(renderLock) {
            val holder = surfaceHolderRef ?: return
            val dec = decoderSurface ?: try {
                HardwareDecoderSurface(holder.surface, selectedWidth, selectedHeight, 60).also {
                    it.start()
                    decoderSurface = it
                }
            } catch (_: Throwable) {
                return
            }
            dec.feedNalUnit(data, length, ptsUs, isKeyframe, isCsd)
        }
        if (!isCsd && hasFirstFrame.compareAndSet(false, true)) {
            runOnUiThread {
                streamFrames = 1L
                streamModeLabel = "Hardware H.264"
            }
        }
    }

    override fun onJpegFrame(
        data: ByteArray,
        length: Int,
        ptsUs: Long
    ) {
        val bmp = BitmapFactory.decodeByteArray(data, 0, length) ?: return
        try {
            synchronized(renderLock) {
                val holder = surfaceHolderRef ?: return
                // Falls vorher MediaCodec gebunden war, Surface sauber freigeben
                if (decoderSurface != null) {
                    decoderSurface?.stop()
                    decoderSurface = null
                }
                val canvas = try {
                    holder.lockHardwareCanvas()
                } catch (_: Throwable) {
                    holder.lockCanvas()
                } ?: return

                try {
                    canvas.drawColor(AndroidColor.BLACK)
                    val cw = canvas.width.toFloat()
                    val ch = canvas.height.toFloat()
                    val ratio = bmp.width.toFloat() / bmp.height.coerceAtLeast(1).toFloat()
                    touchViewRef?.remoteAspectRatio = ratio
                    val dst = if (cw / ch > ratio) {
                        val w = ch * ratio
                        val left = (cw - w) * 0.5f
                        RectF(left, 0f, left + w, ch)
                    } else {
                        val h = cw / ratio
                        val top = (ch - h) * 0.5f
                        RectF(0f, top, cw, top + h)
                    }
                    canvas.drawBitmap(bmp, null, dst, bitmapPaint)
                } finally {
                    holder.unlockCanvasAndPost(canvas)
                }
            }
            if (hasFirstFrame.compareAndSet(false, true)) {
                runOnUiThread {
                    streamFrames = 1L
                    streamModeLabel = "Full-Res JPEG"
                }
            }
        } finally {
            bmp.recycle()
        }
    }

    override fun onDisconnected(reason: String) {
        runOnUiThread {
            statusMessage = reason
            activeHostIp = null
        }
    }

    @Suppress("DEPRECATION")
    private fun startMdnsDiscovery() {
        val mgr = getSystemService(Context.NSD_SERVICE) as NsdManager
        nsdManager = mgr
        val listener = object : NsdManager.DiscoveryListener {
            override fun onDiscoveryStarted(regType: String) = Unit
            override fun onServiceFound(service: NsdServiceInfo) {
                mgr.resolveService(service, object : NsdManager.ResolveListener {
                    override fun onResolveFailed(serviceInfo: NsdServiceInfo, errorCode: Int) = Unit
                    override fun onServiceResolved(serviceInfo: NsdServiceInfo) {
                        val ip = serviceInfo.host?.hostAddress ?: return
                        val host = DiscoveredHost(serviceInfo.serviceName, ip, serviceInfo.port)
                        runOnUiThread {
                            if (discoveredHosts.none { it.ip == ip }) {
                                discoveredHosts.add(host)
                                statusMessage = "Host gefunden — tippe zum Verbinden."
                            }
                        }
                    }
                })
            }

            override fun onServiceLost(service: NsdServiceInfo) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        discoveryListener = listener
        try {
            mgr.discoverServices("_ultimatedisplay._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Throwable) {
            // ignore
        }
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

    override fun onDestroy() {
        discoveryListener?.let {
            try {
                nsdManager?.stopServiceDiscovery(it)
            } catch (_: Throwable) {
                // ignore
            }
        }
        disconnect()
        super.onDestroy()
    }
}
`,
    },
  ];
}
