import { ProjectConfig, ProjectFile } from '../types/project';
import { buildShellDesktopHostFiles } from './androidShellDesktopFiles';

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
        maven { url = uri("https://jitpack.io") }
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
      content: `import java.util.Base64

plugins {
    id("com.android.application") version "8.8.0"
    id("org.jetbrains.kotlin.android") version "2.1.0"
    id("org.jetbrains.kotlin.plugin.compose") version "2.1.0"
}

val udKeystoreFile = run {
    val envPath = System.getenv("UD_KEYSTORE_PATH")?.takeIf { it.isNotBlank() }
    if (envPath != null && file(envPath).exists()) {
        file(envPath)
    } else {
        val repoP12 = rootProject.file("../android-signing/ultimatedisplay-signing.p12")
        if (repoP12.exists()) {
            repoP12
        } else {
            val repoB64 = rootProject.file("../android-signing/ultimatedisplay-signing.p12.b64")
            if (repoB64.exists()) {
                val outFile = layout.buildDirectory.file("signing/ultimatedisplay-signing.p12").get().asFile
                outFile.parentFile.mkdirs()
                outFile.writeBytes(Base64.getMimeDecoder().decode(repoB64.readText()))
                outFile
            } else {
                file("\${System.getProperty("user.home")}/.android/ultimatedisplay-signing.p12")
            }
        }
    }
}
val udVersionCodeProp = providers.gradleProperty("udVersionCode").orNull?.toIntOrNull()

android {
    namespace = "${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 31
        targetSdk = 35
        versionCode = udVersionCodeProp ?: 200
        versionName = "2.3.1"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }
    }

    signingConfigs {
        getByName("debug") {
            if (udKeystoreFile.exists()) {
                storeFile = udKeystoreFile
                storeType = "PKCS12"
                storePassword = System.getenv("UD_KEYSTORE_PASS")?.ifBlank { null } ?: "ultimatedisplay-update-key"
                keyAlias = System.getenv("UD_KEY_ALIAS")?.ifBlank { null } ?: "ultimatedisplay"
                keyPassword = System.getenv("UD_KEY_PASS")?.ifBlank { null }
                    ?: System.getenv("UD_KEYSTORE_PASS")?.ifBlank { null }
                    ?: "ultimatedisplay-update-key"
                enableV1Signing = true
                enableV2Signing = true
                enableV3Signing = true
            }
        }
    }

    buildTypes {
        getByName("debug") {
            signingConfig = signingConfigs.getByName("debug")
        }
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("debug")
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

    // Integriertes lokales WLAN-Debugging (ersetzt Shizuku vollständig)
    implementation("com.github.MuntashirAkon:libadb-android:3.1.1")
    implementation("org.conscrypt:conscrypt-android:2.5.3")
    implementation("org.lsposed.hiddenapibypass:hiddenapibypass:4.3")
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
    <uses-feature android:name="android.hardware.usb.host" android:required="false" />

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
            <intent-filter>
                <action android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED" />
            </intent-filter>
            <meta-data
                android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED"
                android:resource="@xml/usb_device_filter" />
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

        <receiver
            android:name=".PairingReplyReceiver"
            android:exported="false" />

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
      summary: 'AOA v2 USB-Filter für automatische Kopplung per USB-C (Pixel als Accessory).',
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
      path: 'android-host/app/src/main/res/xml/usb_device_filter.xml',
      name: 'usb_device_filter.xml',
      category: 'android-host',
      language: 'xml',
      summary: 'AOA v2 USB-Host-Filter wenn das Pixel 9a selbst das steuernde USB-C-Gerät ist.',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <usb-device vendor-id="6353" product-id="11520" />
    <usb-device vendor-id="6353" product-id="11521" />
    <usb-device vendor-id="6353" product-id="11522" />
    <usb-device vendor-id="6353" product-id="11523" />
    <usb-device vendor-id="6353" product-id="11524" />
    <usb-device vendor-id="6353" product-id="11525" />
</resources>
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/HostUsbHostBridge.kt`,
      name: 'HostUsbHostBridge.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Dual-Role USB-C Host-Brücke: funktioniert direkt wenn das Pixel 9a „Dieses Gerät“ (steuerndes USB-Gerät) ist.',
      content: `package ${pkg}

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Ermöglicht USB-C AOA v2 auch dann, wenn das Smartphone (Pixel 9a) selbst
 * das steuernde USB-Host-Gerät („Dieses Gerät“) ist und das Tablet das angeschlossene Gerät.
 * Koppelt die Bulk-IN/OUT-Endpunkte über ein lokales SocketPair direkt an Rusts attachUsbFd().
 */
class HostUsbHostBridge(private val usbManager: UsbManager) {

    companion object {
        private const val GOOGLE_VID = 0x18D1
        private const val AOA_PID_MIN = 0x2D00
        private const val AOA_PID_MAX = 0x2D05
        private const val MAX_CHUNK = 16 * 1024

        private const val AOA_GET_PROTOCOL = 51
        private const val AOA_SEND_STRING = 52
        private const val AOA_START_ACCESSORY = 53

        private const val MANUFACTURER = "UltimateDisplay"
        private const val MODEL = "ExternalMonitor"
        private const val DESCRIPTION = "Low-Latency Secondary Display"
        private const val VERSION = "1.0"
        private const val URI = "https://ultimatedisplay.local"
        private const val SERIAL = "DB-HOST-001"
    }

    private val running = AtomicBoolean(false)
    @Volatile
    private var activeDeviceName: String? = null
    private var activeConn: UsbDeviceConnection? = null
    private var activeInterface: UsbInterface? = null
    private var localSidePfd: ParcelFileDescriptor? = null

    fun isAoaDevice(device: UsbDevice): Boolean {
        return device.vendorId == GOOGLE_VID && device.productId in AOA_PID_MIN..AOA_PID_MAX
    }

    fun findAoaDevice(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { isAoaDevice(it) }
    }

    fun findSwitchableTablet(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { dev ->
            !isAoaDevice(dev) && dev.deviceClass != UsbConstants.USB_CLASS_HUB
        }
    }

    fun isStreamingDevice(deviceName: String): Boolean {
        return running.get() && activeDeviceName == deviceName
    }

    fun switchTabletToAccessoryMode(device: UsbDevice): Boolean {
        val conn = usbManager.openDevice(device) ?: return false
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

    fun startBridge(device: UsbDevice, onDisconnected: () -> Unit): Boolean {
        if (isStreamingDevice(device.deviceName)) return true
        stop()

        val conn = usbManager.openDevice(device) ?: return false
        var chosenIntf: UsbInterface? = null
        var epIn: UsbEndpoint? = null
        var epOut: UsbEndpoint? = null

        for (i in 0 until device.interfaceCount) {
            val intf = device.getInterface(i)
            var foundIn: UsbEndpoint? = null
            var foundOut: UsbEndpoint? = null
            for (e in 0 until intf.endpointCount) {
                val ep = intf.getEndpoint(e)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.direction == UsbConstants.USB_DIR_IN && foundIn == null) foundIn = ep
                    else if (ep.direction == UsbConstants.USB_DIR_OUT && foundOut == null) foundOut = ep
                }
            }
            if (foundIn != null && foundOut != null) {
                if (conn.claimInterface(intf, true)) {
                    chosenIntf = intf
                    epIn = foundIn
                    epOut = foundOut
                    break
                }
            }
        }

        if (chosenIntf == null || epIn == null || epOut == null) {
            conn.close()
            return false
        }

        val pair = try {
            ParcelFileDescriptor.createSocketPair()
        } catch (_: Throwable) {
            conn.releaseInterface(chosenIntf)
            conn.close()
            return false
        }

        val rustFd = pair[0].detachFd()
        val bridgePfd = pair[1]

        activeConn = conn
        activeInterface = chosenIntf
        localSidePfd = bridgePfd
        activeDeviceName = device.deviceName
        running.set(true)

        NativeBridge.attachUsbFd(rustFd)

        val bulkOut = epOut
        val bulkIn = epIn

        // Thread 1: Rust StreamHub -> SocketPair -> USB Bulk OUT -> Tablet
        Thread({
            val buf = ByteArray(MAX_CHUNK)
            try {
                val fis = FileInputStream(bridgePfd.fileDescriptor)
                while (running.get()) {
                    val read = fis.read(buf)
                    if (read <= 0) break
                    var pos = 0
                    while (pos < read && running.get()) {
                        val sent = conn.bulkTransfer(bulkOut, buf, pos, read - pos, 500)
                        if (sent < 0) {
                            if (!usbManager.deviceList.containsKey(device.deviceName)) {
                                running.set(false)
                            }
                            break
                        }
                        pos += sent
                    }
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                cleanupInternal()
                if (wasRunning) onDisconnected()
            }
        }, "ud-host-usb-out").apply { isDaemon = true; start() }

        // Thread 2: Tablet -> USB Bulk IN -> SocketPair -> Rust StreamHub (Touch/Nav/Config)
        Thread({
            val buf = ByteArray(MAX_CHUNK)
            try {
                val fos = FileOutputStream(bridgePfd.fileDescriptor)
                while (running.get()) {
                    val n = conn.bulkTransfer(bulkIn, buf, buf.size, 250)
                    if (n > 0) {
                        fos.write(buf, 0, n)
                    } else if (n < 0) {
                        if (!usbManager.deviceList.containsKey(device.deviceName)) {
                            break
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                cleanupInternal()
                if (wasRunning) onDisconnected()
            }
        }, "ud-host-usb-in").apply { isDaemon = true; start() }

        return true
    }

    fun stop() {
        running.set(false)
        cleanupInternal()
    }

    private fun cleanupInternal() {
        activeDeviceName = null
        try {
            localSidePfd?.close()
        } catch (_: Throwable) {
        }
        localSidePfd = null
        try {
            activeInterface?.let { activeConn?.releaseInterface(it) }
        } catch (_: Throwable) {
        }
        activeInterface = null
        try {
            activeConn?.close()
        } catch (_: Throwable) {
        }
        activeConn = null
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
    fun onDisplayConfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    )
    fun onTransportStatus(usbActive: Boolean, lanClients: Int, webClients: Int)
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
        val mime = ${mimeType}
        val surface: Surface = try {
            val hwCodec = createAndStartEncoder(mime)
            codec = hwCodec
            hwCodec.createInputSurface().also { encoderSurface = it }
        } catch (e: Throwable) {
            lastError = "H.264-Fallback auf JPEG: \${e.message}"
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
                            codecId = ${codecId}
                        )
                        sentFrames.incrementAndGet()
                    }
                }
                mc.releaseOutputBuffer(index, false)
            }

            override fun onError(mc: MediaCodec, e: MediaCodec.CodecException) {
                lastError = "Encoder: \${e.diagnosticInfo}"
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
                        codecId = ${codecId}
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
                lastError = "JPEG-Frame: \${e.javaClass.simpleName}: \${e.message}"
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
        val targetDisplayId = display?.displayId ?: intent.getIntExtra("display_id", 0)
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
      summary: 'Zentraler Host-Service: Rust-Hub (USB-C AOA v2 + LAN + Browser) + Loopback-IPC zum echten Android-Desktop-Daemon.',
      content: `package ${pkg}

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class HostStreamService : Service(), RemoteInputCallback {

    private var ipcServerSocket: ServerSocket? = null
    private var daemonSocket: Socket? = null
    private var daemonCmdOut: DataOutputStream? = null
    private val daemonWriteLock = Any()
    private val serviceRunning = AtomicBoolean(false)
    private var usbReceiverRegistered = false
    private var hostUsbBridge: HostUsbHostBridge? = null
    private val usbHandshakeInProgress = AtomicBoolean(false)

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                ACTION_USB_PERMISSION,
                UsbManager.ACTION_USB_ACCESSORY_ATTACHED,
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    attachUsbAccessoryIfPresent()
                }
                UsbManager.ACTION_USB_ACCESSORY_DETACHED,
                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    val usbMgr = getSystemService(USB_SERVICE) as UsbManager
                    val stillHasAcc = usbMgr.accessoryList?.isNotEmpty() == true
                    val stillHasAoa = hostUsbBridge?.findAoaDevice() != null
                    if (!stillHasAcc && !stillHasAoa) {
                        hostUsbBridge?.stop()
                        usbAttached = false
                        updateForegroundNotification()
                    }
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        serviceRunning.set(true)
        isRunning = true
        activeInstance = this
        daemonConnected = false
        lanClientCount = 0
        webClientCount = 0
        desktopStatus = "Starte Streaming-Hub…"
        sentFrames.set(0)
        jpegFrames.set(0)
        startForegroundNotification()

        // 1. Rust-Hub ZUERST starten (LAN :${cfg.lanPort}, Browser :${cfg.wsPort}, USB-C AOA v2)
        NativeBridge.startHostEngine(
            nativePort = ${cfg.lanPort},
            wsPort = ${cfg.wsPort},
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
        )

        // 2. Dual-Role USB-C AOA v2 (sowohl Pixel=Host „Dieses Gerät“ als auch Pixel=Accessory!)
        val usbMgr = getSystemService(USB_SERVICE) as UsbManager
        hostUsbBridge = HostUsbHostBridge(usbMgr)
        val filter = IntentFilter().apply {
            addAction(ACTION_USB_PERMISSION)
            addAction(UsbManager.ACTION_USB_ACCESSORY_ATTACHED)
            addAction(UsbManager.ACTION_USB_ACCESSORY_DETACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        ContextCompat.registerReceiver(this, usbReceiver, filter, ContextCompat.RECEIVER_EXPORTED)
        usbReceiverRegistered = true
        attachUsbAccessoryIfPresent()

        // 3. Loopback-IPC-Server (127.0.0.1:18765) für den echten Android-Desktop-Daemon
        startLoopbackIpcServer()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE_OVERLAY -> {
                val nextVisible = !overlayVisible
                setOverlayVisibleInternal(nextVisible)
                return START_STICKY
            }
            ACTION_ATTACH_USB -> {
                attachUsbAccessoryIfPresent()
                return START_STICKY
            }
        }

        val manualPort = intent?.getIntExtra("manual_connect_port", -1)?.takeIf { it > 0 }
        val startW = intent?.getIntExtra("width", activeWidth)?.takeIf { it >= 800 } ?: activeWidth
        val startH = intent?.getIntExtra("height", activeHeight)?.takeIf { it >= 600 } ?: activeHeight
        val startDpi = intent?.getIntExtra("dpi", activeDpi)?.takeIf { it >= 120 } ?: activeDpi
        activeWidth = startW
        activeHeight = startH
        activeDpi = startDpi

        Thread({
            try {
                val adb = LocalAdbManager.getInstance(applicationContext)
                val res = adb.launchShellDesktopDaemon(
                    context = applicationContext,
                    width = startW,
                    height = startH,
                    dpi = startDpi,
                    ipcPort = IPC_PORT,
                    showOverlay = overlayVisible,
                    manualConnectPort = manualPort
                ) { line ->
                    desktopStatus = line
                }
                if (res.isFailure) {
                    desktopStatus = "Fehler: \${res.exceptionOrNull()?.message ?: "WLAN-Debugging nicht verbunden"}"
                }
            } catch (t: Throwable) {
                desktopStatus = "Startfehler: \${t.javaClass.simpleName}: \${t.message}"
            }
        }, "ud-daemon-launcher").start()
        return START_STICKY
    }

    private fun startLoopbackIpcServer() {
        Thread({
            try {
                val ss = ServerSocket(IPC_PORT, 4, InetAddress.getByName("127.0.0.1"))
                ipcServerSocket = ss
                while (serviceRunning.get()) {
                    val client = ss.accept()
                    client.tcpNoDelay = true
                    try {
                        client.receiveBufferSize = 512 * 1024
                    } catch (_: Throwable) {
                    }
                    handleDaemonConnection(client)
                }
            } catch (_: Throwable) {
            }
        }, "ud-ipc-accept").apply { isDaemon = true; start() }
    }

    private fun handleDaemonConnection(socket: Socket) {
        try {
            daemonSocket?.close()
        } catch (_: Throwable) {
        }
        daemonSocket = socket
        daemonCmdOut = DataOutputStream(BufferedOutputStream(socket.getOutputStream(), 8192))
        daemonConnected = true
        activeInstance = this

        // Falls Browser/Client bereits Modus oder Auflösung angefordert hat, sofort an den Daemon senden
        if (wantsJpegMode) {
            sendDaemonSetJpeg(true)
        }
        if (hasPendingReconfig) {
            hasPendingReconfig = false
            sendDaemonReconfig(activeWidth, activeHeight, activeDpi, activeFps, activeQuality, activeBitrateMbps)
        }

        val inStream = DataInputStream(BufferedInputStream(socket.getInputStream(), 512 * 1024))
        var directBuf = ByteBuffer.allocateDirect(1024 * 1024)

        try {
            while (serviceRunning.get()) {
                val frameType = inStream.readUnsignedByte()
                when (frameType) {
                    ShellDesktopDaemon.FRAME_H264 -> {
                        val flags = inStream.readUnsignedByte()
                        val codecId = inStream.readUnsignedByte()
                        val ptsUs = inStream.readLong()
                        val len = inStream.readInt()
                        if (len <= 0 || len > 16 * 1024 * 1024) break
                        val arr = ByteArray(len)
                        inStream.readFully(arr)
                        if (directBuf.capacity() < len) {
                            directBuf = ByteBuffer.allocateDirect(len)
                        }
                        directBuf.clear()
                        directBuf.put(arr)
                        directBuf.flip()
                        NativeBridge.pushEncodedFrame(
                            directBuffer = directBuf,
                            offset = 0,
                            length = len,
                            ptsUs = ptsUs,
                            isKeyframe = (flags and 1) != 0,
                            isCsd = (flags and 2) != 0,
                            codecId = codecId
                        )
                        sentFrames.incrementAndGet()
                    }
                    ShellDesktopDaemon.FRAME_JPEG -> {
                        val ptsUs = inStream.readLong()
                        val len = inStream.readInt()
                        if (len <= 0 || len > 16 * 1024 * 1024) break
                        val arr = ByteArray(len)
                        inStream.readFully(arr)
                        NativeBridge.pushJpegFrame(arr, ptsUs)
                        sentFrames.incrementAndGet()
                        jpegFrames.incrementAndGet()
                    }
                    ShellDesktopDaemon.FRAME_STATUS -> {
                        val len = inStream.readInt()
                        if (len in 1..4096) {
                            val arr = ByteArray(len)
                            inStream.readFully(arr)
                            desktopStatus = String(arr, Charsets.UTF_8)
                        }
                    }
                }
            }
        } catch (_: Throwable) {
        } finally {
            daemonConnected = false
            synchronized(daemonWriteLock) {
                daemonCmdOut = null
            }
            try {
                socket.close()
            } catch (_: Throwable) {
            }
        }
    }

    internal fun attachUsbAccessoryIfPresent() {
        val usbManager = getSystemService(USB_SERVICE) as UsbManager

        // Rolle A: Tablet ist USB-Host, Smartphone (Pixel 9a) ist USB-Accessory
        val accessory: UsbAccessory? = usbManager.accessoryList?.firstOrNull()
        if (accessory != null) {
            if (usbManager.hasPermission(accessory)) {
                val pfd = usbManager.openAccessory(accessory) ?: return
                NativeBridge.attachUsbFd(pfd.detachFd())
                usbAttached = true
                updateForegroundNotification()
            } else {
                val permIntent = PendingIntent.getBroadcast(
                    this,
                    303,
                    Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                usbManager.requestPermission(accessory, permIntent)
            }
            return
        }

        // Rolle B: Smartphone (Pixel 9a) ist selbst das steuernde USB-Host-Gerät („Dieses Gerät“)
        val bridge = hostUsbBridge ?: return
        val aoaTablet = bridge.findAoaDevice()
        if (aoaTablet != null) {
            if (!usbManager.hasPermission(aoaTablet)) {
                val permIntent = PendingIntent.getBroadcast(
                    this,
                    304,
                    Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                usbManager.requestPermission(aoaTablet, permIntent)
                return
            }
            if (bridge.startBridge(aoaTablet) {
                    usbAttached = false
                    updateForegroundNotification()
                }
            ) {
                usbAttached = true
                updateForegroundNotification()
            }
            return
        }

        val tabletDev = bridge.findSwitchableTablet()
        if (tabletDev != null) {
            if (!usbManager.hasPermission(tabletDev)) {
                val permIntent = PendingIntent.getBroadcast(
                    this,
                    305,
                    Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                usbManager.requestPermission(tabletDev, permIntent)
                return
            }
            if (usbHandshakeInProgress.compareAndSet(false, true)) {
                Thread({
                    try {
                        if (bridge.switchTabletToAccessoryMode(tabletDev)) {
                            val deadline = System.currentTimeMillis() + 5000L
                            while (serviceRunning.get() && System.currentTimeMillis() < deadline) {
                                Thread.sleep(350L)
                                if (bridge.findAoaDevice() != null) {
                                    attachUsbAccessoryIfPresent()
                                    break
                                }
                            }
                        }
                    } finally {
                        usbHandshakeInProgress.set(false)
                    }
                }, "ud-host-aoa-switch").apply { isDaemon = true; start() }
            }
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
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_TOUCH)
                out.writeInt(action)
                out.writeInt(pointerId)
                out.writeInt(toolType)
                out.writeInt(normX)
                out.writeInt(normY)
                out.writeInt(pressure)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onRemoteNav(navCommand: Int) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_NAV)
                out.writeInt(navCommand)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onRequestKeyframe() {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_KEYFRAME)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onSetJpegMode(enabled: Boolean) {
        wantsJpegMode = enabled
        sendDaemonSetJpeg(enabled)
    }

    override fun onDisplayConfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    ) {
        val cleanW = (((width.coerceIn(800, 3840) + 4) / 8) * 8)
        val cleanH = (((height.coerceIn(600, 2400) + 4) / 8) * 8)
        val cleanDpi = if (dpi in 120..480) dpi else ((cleanW / 1920f) * 210f).toInt().coerceIn(160, 420)
        val cleanFps = fps.coerceIn(30, 120)
        val cleanQ = if (quality in 40..95) quality else activeQuality
        val cleanBr = if (bitrateMbps in 4..50) bitrateMbps else activeBitrateMbps

        activeWidth = cleanW
        activeHeight = cleanH
        activeDpi = cleanDpi
        activeFps = cleanFps
        activeQuality = cleanQ
        activeBitrateMbps = cleanBr

        if (daemonConnected) {
            sendDaemonReconfig(cleanW, cleanH, cleanDpi, cleanFps, cleanQ, cleanBr)
        } else {
            hasPendingReconfig = true
        }
    }

    override fun onTransportStatus(usbActive: Boolean, lanClients: Int, webClients: Int) {
        usbAttached = usbActive
        lanClientCount = lanClients
        webClientCount = webClients
        updateForegroundNotification()
    }

    internal fun setOverlayVisibleInternal(visible: Boolean) {
        overlayVisible = visible
        if (daemonConnected) {
            sendDaemonSetOverlay(visible)
        }
        updateForegroundNotification()
    }

    private fun sendDaemonSetOverlay(visible: Boolean) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_SET_OVERLAY)
                out.writeByte(if (visible) 1 else 0)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    private fun sendDaemonSetJpeg(enabled: Boolean) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_SET_JPEG)
                out.writeByte(if (enabled) 1 else 0)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    private fun sendDaemonReconfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    ) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_RECONFIG)
                out.writeInt(width)
                out.writeInt(height)
                out.writeInt(dpi)
                out.writeInt(fps)
                out.writeInt(quality)
                out.writeInt(bitrateMbps)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onDestroy() {
        activeInstance = null
        serviceRunning.set(false)
        isRunning = false
        daemonConnected = false
        usbAttached = false
        lanClientCount = 0
        webClientCount = 0
        desktopStatus = "Gestoppt"

        synchronized(daemonWriteLock) {
            try {
                daemonCmdOut?.writeByte(ShellDesktopDaemon.CMD_SHUTDOWN)
                daemonCmdOut?.flush()
            } catch (_: Throwable) {
            }
            daemonCmdOut = null
        }

        if (usbReceiverRegistered) {
            try {
                unregisterReceiver(usbReceiver)
            } catch (_: Throwable) {
            }
            usbReceiverRegistered = false
        }
        hostUsbBridge?.stop()
        hostUsbBridge = null

        try {
            daemonSocket?.close()
            ipcServerSocket?.close()
        } catch (_: Throwable) {
        }

        Thread({
            try {
                LocalAdbManager.getInstance(applicationContext).stopDaemon()
            } catch (_: Throwable) {
            }
        }, "ud-daemon-stop").start()

        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun buildServiceNotification(): Notification {
        val channelId = "ultimatedisplay_stream"
        val transportLabel = buildActiveTransportSummary()
        val overlayActionLabel = if (overlayVisible) "Overlay ausblenden" else "Overlay einblenden"
        val toggleIntent = Intent(this, HostStreamService::class.java).apply {
            action = ACTION_TOGGLE_OVERLAY
        }
        val togglePi = PendingIntent.getService(
            this,
            102,
            toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val openAppPi = PendingIntent.getActivity(
            this,
            103,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val action = Notification.Action.Builder(
            null,
            overlayActionLabel,
            togglePi
        ).build()

        return Notification.Builder(this, channelId)
            .setContentTitle("UltimateDisplay · $transportLabel")
            .setContentText("Browser: http://\${findLanIpAddress()}:${cfg.wsPort} · Overlay: " + if (overlayVisible) "Ein" else "Aus")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentIntent(openAppPi)
            .addAction(action)
            .setOngoing(true)
            .build()
    }

    private fun startForegroundNotification() {
        val channelId = "ultimatedisplay_stream"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "Android Desktop-Streaming", NotificationManager.IMPORTANCE_LOW)
        )
        startForeground(101, buildServiceNotification())
    }

    private fun updateForegroundNotification() {
        if (!serviceRunning.get()) return
        try {
            val nm = getSystemService(NotificationManager::class.java)
            nm.notify(101, buildServiceNotification())
        } catch (_: Throwable) {
        }
    }

    companion object {
        const val IPC_PORT = 18765
        private const val ACTION_USB_PERMISSION = "${pkg}.USB_PERMISSION"
        const val ACTION_TOGGLE_OVERLAY = "${pkg}.TOGGLE_OVERLAY"
        const val ACTION_ATTACH_USB = "${pkg}.ATTACH_USB"

        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var daemonConnected: Boolean = false

        @Volatile
        var wantsJpegMode: Boolean = false

        @Volatile
        var usbAttached: Boolean = false

        @Volatile
        var lanClientCount: Int = 0

        @Volatile
        var webClientCount: Int = 0

        @Volatile
        var overlayVisible: Boolean = false

        @Volatile
        var desktopStatus: String = "Bereit"

        @Volatile
        var activeWidth: Int = ${cfg.width}

        @Volatile
        var activeHeight: Int = ${cfg.height}

        @Volatile
        var activeDpi: Int = ${cfg.dpi}

        @Volatile
        var activeFps: Int = ${cfg.fps}

        @Volatile
        var activeQuality: Int = 80

        @Volatile
        var activeBitrateMbps: Int = 24

        @Volatile
        var hasPendingReconfig: Boolean = false

        @Volatile
        var activeInstance: HostStreamService? = null

        fun buildActiveTransportSummary(): String {
            val lanActive = lanClientCount > 0 || webClientCount > 0
            return when {
                usbAttached && lanActive -> "USB-C + WLAN aktiv"
                usbAttached -> "Verbunden über USB-C"
                lanClientCount > 0 && webClientCount > 0 -> "WLAN aktiv (App + Browser)"
                lanClientCount > 0 -> "Verbunden über WLAN (App)"
                webClientCount > 0 -> "Verbunden über WLAN (Browser)"
                else -> "Bereit (USB-C & WLAN)"
            }
        }

        fun setOverlayVisibleFromHost(visible: Boolean) {
            overlayVisible = visible
            activeInstance?.setOverlayVisibleInternal(visible)
        }

        fun attachUsbNow() {
            activeInstance?.attachUsbAccessoryIfPresent()
        }

        fun requestResolutionFromHost(width: Int, height: Int, dpi: Int) {
            activeWidth = width
            activeHeight = height
            activeDpi = dpi
            activeInstance?.onDisplayConfig(width, height, dpi, activeFps, activeQuality, activeBitrateMbps)
        }

        val sentFrames = AtomicLong(0)
        val jpegFrames = AtomicLong(0)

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
      summary: 'v2.0.0 Pixel 9a Oberfläche: Integrierte WLAN-Debugging-Kopplung (ohne Shizuku), echter Android-Desktop über USB-C & WLAN.',
      content: `package ${pkg}

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.core.content.ContextCompat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : ComponentActivity() {

    private val notifPermLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { _ -> }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (HostStreamService.isRunning) {
            HostStreamService.attachUsbNow()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        if (Build.VERSION.SDK_INT >= 33 &&
            ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED
        ) {
            notifPermLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }

        val prevHandler = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try {
                getSharedPreferences("ud_crash", MODE_PRIVATE).edit()
                    .putString("last_crash", "\${throwable.javaClass.simpleName}: \${throwable.message}")
                    .commit()
            } catch (_: Throwable) {
            }
            prevHandler?.uncaughtException(thread, throwable)
        }

        val lastCrash = getSharedPreferences("ud_crash", MODE_PRIVATE)
            .getString("last_crash", "") ?: ""

        val versionLabel = try {
            val info = packageManager.getPackageInfo(packageName, 0)
            "v\${info.versionName} (Build \${info.longVersionCode})"
        } catch (_: Throwable) {
            "v2.3.1"
        }

        setContent {
            val scope = rememberCoroutineScope()

            var running by remember { mutableStateOf(HostStreamService.isRunning) }
            var daemonConnected by remember { mutableStateOf(HostStreamService.daemonConnected) }
            var usbAttached by remember { mutableStateOf(HostStreamService.usbAttached) }
            var lanClients by remember { mutableStateOf(HostStreamService.lanClientCount) }
            var webClients by remember { mutableStateOf(HostStreamService.webClientCount) }
            var overlayVisible by remember { mutableStateOf(HostStreamService.overlayVisible) }
            var transportSummary by remember { mutableStateOf(HostStreamService.buildActiveTransportSummary()) }
            var sentFrames by remember { mutableStateOf(0L) }
            var jpegFrames by remember { mutableStateOf(0L) }
            var wantsJpeg by remember { mutableStateOf(false) }
            var statusText by remember { mutableStateOf(HostStreamService.desktopStatus) }
            var activeResText by remember {
                mutableStateOf("\${HostStreamService.activeWidth}×\${HostStreamService.activeHeight} (\${HostStreamService.activeDpi} DPI)")
            }
            var pairingStatus by remember {
                mutableStateOf(
                    if (LocalAdbManager.hasPairedBefore(applicationContext))
                        "Bereits gekoppelt ✓"
                    else
                        "Noch nicht gekoppelt"
                )
            }

            var manualPortText by remember { mutableStateOf("") }
            var manualCodeText by remember { mutableStateOf("") }
            var showManualPair by remember { mutableStateOf(false) }
            val localIp = remember { HostStreamService.findLanIpAddress() }

            LaunchedEffect(Unit) {
                while (true) {
                    running = HostStreamService.isRunning
                    daemonConnected = HostStreamService.daemonConnected
                    usbAttached = HostStreamService.usbAttached
                    lanClients = HostStreamService.lanClientCount
                    webClients = HostStreamService.webClientCount
                    overlayVisible = HostStreamService.overlayVisible
                    transportSummary = HostStreamService.buildActiveTransportSummary()
                    sentFrames = HostStreamService.sentFrames.get()
                    jpegFrames = HostStreamService.jpegFrames.get()
                    wantsJpeg = HostStreamService.wantsJpegMode
                    statusText = HostStreamService.desktopStatus
                    activeResText = "\${HostStreamService.activeWidth}×\${HostStreamService.activeHeight} (\${HostStreamService.activeDpi} DPI)"

                    val latestPair = PairingNotificationHelper.lastPairingStatus
                    if (latestPair.isNotBlank()) {
                        pairingStatus = latestPair
                    } else if (LocalAdbManager.hasPairedBefore(applicationContext)) {
                        pairingStatus = "Bereits gekoppelt ✓"
                    }
                    delay(400L)
                }
            }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .safeDrawingPadding()
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = 20.dp, vertical = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(
                                text = "UltimateDisplay Host",
                                style = MaterialTheme.typography.headlineSmall
                            )
                            Text(
                                text = versionLabel,
                                style = MaterialTheme.typography.labelMedium,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }

                        if (lastCrash.isNotBlank()) {
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(modifier = Modifier.padding(12.dp)) {
                                    Text(
                                        text = "Letzter Fehler: $lastCrash",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.error
                                    )
                                }
                            }
                        }

                        // Verbindungs- & Live-Status-Karte
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                // Klare Live-Verbindungsanzeige (USB-C vs. WLAN)
                                val hasClient = usbAttached || lanClients > 0 || webClients > 0
                                Text(
                                    text = (if (hasClient) "● " else "○ ") + transportSummary,
                                    style = MaterialTheme.typography.titleMedium,
                                    color = if (hasClient)
                                        MaterialTheme.colorScheme.primary
                                    else
                                        MaterialTheme.colorScheme.onSurfaceVariant
                                )

                                HorizontalDivider()

                                // Desktop-Overlay direkt auf dem Handy ein- & ausblenden
                                Row(
                                    modifier = Modifier.fillMaxWidth(),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column(modifier = Modifier.weight(1f).padding(end = 12.dp)) {
                                        Text(
                                            text = "Desktop-Overlay auf Handy",
                                            style = MaterialTheme.typography.titleSmall
                                        )
                                        Text(
                                            text = if (overlayVisible)
                                                "Eingeblendet (Vorschau auf dem Smartphone)"
                                            else
                                                "Ausgeblendet — Handy normal nutzbar",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Switch(
                                        checked = overlayVisible,
                                        onCheckedChange = { checked ->
                                            overlayVisible = checked
                                            HostStreamService.setOverlayVisibleFromHost(checked)
                                        }
                                    )
                                }

                                HorizontalDivider()

                                Text(
                                    text = "Browser: http://$localIp:${cfg.wsPort}  ·  App: $localIp:${cfg.lanPort}",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                Text(
                                    text = "Auflösung: $activeResText (auch am Client änderbar)",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                Text(
                                    text = "Status: $statusText",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = if (daemonConnected)
                                        MaterialTheme.colorScheme.primary
                                    else
                                        MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                if (running) {
                                    Text(
                                        text = "$sentFrames Frames ($jpegFrames JPEG) · " +
                                            if (wantsJpeg) "Full-Res JPEG" else "Hardware ${cfg.codec.toUpperCase()}",
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }

                        // Schnellwahl Auflösung direkt am Host (Client kann jederzeit live überschreiben)
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedButton(
                                onClick = { HostStreamService.requestResolutionFromHost(1920, 1200, 210) },
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp)
                            ) { Text("FHD+") }
                            OutlinedButton(
                                onClick = { HostStreamService.requestResolutionFromHost(2560, 1600, 280) },
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp)
                            ) { Text("QHD+") }
                            OutlinedButton(
                                onClick = { HostStreamService.requestResolutionFromHost(3392, 2400, 360) },
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp)
                            ) { Text("3.4K") }
                            OutlinedButton(
                                onClick = { HostStreamService.requestResolutionFromHost(3840, 2160, 420) },
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 8.dp)
                            ) { Text("4K") }
                        }

                        // Hauptschalter: Echter Android-Desktop-Modus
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
                            Text(
                                if (running)
                                    "Android-Desktop stoppen"
                                else
                                    "Echten Android-Desktop starten"
                            )
                        }

                        // Integrierte WLAN-Debugging-Kopplung (ohne Shizuku-App!)
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(10.dp)
                            ) {
                                Text(
                                    text = "Einmalige lokale Freigabe (nur für Android-Desktop-Rechte — ohne Shizuku & ohne Root)",
                                    style = MaterialTheme.typography.titleSmall
                                )
                                Text(
                                    text = "Kopplungsstatus: $pairingStatus",
                                    style = MaterialTheme.typography.bodySmall,
                                    color = MaterialTheme.colorScheme.primary
                                )
                                Text(
                                    text = "Android erlaubt den echten Desktop-Modus ohne PC nur nach einmaliger lokaler Kopplung auf diesem Handy (127.0.0.1). Der eigentliche Bild- & Touch-Stream läuft anschließend direkt per USB-C (in beide Richtungen — auch mit dem Pixel als steuerndem Gerät) oder über WLAN.",
                                    style = MaterialTheme.typography.bodySmall
                                )

                                OutlinedButton(
                                    onClick = {
                                        PairingNotificationHelper.startPairingSearchAndNotify(this@MainActivity)
                                        try {
                                            startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
                                        } catch (_: Throwable) {
                                            startActivity(Intent(Settings.ACTION_SETTINGS))
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("1. Kopplung starten & Entwickleroptionen öffnen")
                                }

                                TextButton(
                                    onClick = { showManualPair = !showManualPair },
                                    modifier = Modifier.align(Alignment.End)
                                ) {
                                    Text(if (showManualPair) "Manuelle Eingabe ausblenden" else "Port & Code manuell eingeben (Splitscreen)")
                                }

                                if (showManualPair) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedTextField(
                                            value = manualPortText,
                                            onValueChange = { manualPortText = it.filter { c -> c.isDigit() } },
                                            label = { Text("Pairing-Port") },
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                        OutlinedTextField(
                                            value = manualCodeText,
                                            onValueChange = { manualCodeText = it.filter { c -> c.isDigit() }.take(6) },
                                            label = { Text("6-stell. Code") },
                                            singleLine = true,
                                            modifier = Modifier.weight(1f)
                                        )
                                    }
                                    Button(
                                        onClick = {
                                            val p = manualPortText.toIntOrNull() ?: -1
                                            val c = manualCodeText
                                            pairingStatus = "Koppelt mit 127.0.0.1:$p…"
                                            scope.launch {
                                                val res = withContext(Dispatchers.IO) {
                                                    runCatching {
                                                        LocalAdbManager.getInstance(applicationContext)
                                                            .pairLocal(applicationContext, p, c)
                                                            .getOrThrow()
                                                    }
                                                }
                                                pairingStatus = if (res.isSuccess) {
                                                    "Erfolgreich gekoppelt! Jetzt oben „Echten Android-Desktop starten“ tippen."
                                                } else {
                                                    val e = res.exceptionOrNull()
                                                    "Fehler: \${e?.javaClass?.simpleName}: \${e?.message}"
                                                }
                                            }
                                        },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("Manuell koppeln")
                                    }
                                }
                            }
                        }

                        // Hinweis zu USB-C & Touch
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = "Touch, Maus & USB-C automatisch aktiv",
                                    style = MaterialTheme.typography.titleSmall
                                )
                                Text(
                                    text = "Über den integrierten Shell-Desktop-Daemon funktionieren Touch, Mausklicks, Taskleiste, freie Fenster und Zurück/Home komplett ohne Bedienungshilfen. Für USB-C einfach Pixel 9a & Tablet per Kabel verbinden — der Stream schaltet sofort mit Hardware-H.264 durch.",
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
`,
    },
    ...buildShellDesktopHostFiles(cfg, pkg, pkgPath),
  ];
}
