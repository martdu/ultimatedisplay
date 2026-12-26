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
    <uses-feature android:name="android.hardware.usb.accessory" android:required="false" />

    <application
        android:label="UltimateDisplay Monitor"
        android:hardwareAccelerated="true"
        android:theme="@android:style/Theme.Material.NoActionBar.Fullscreen">

        <activity
            android:name=".ReceiverActivity"
            android:exported="true"
            android:launchMode="singleTask"
            android:configChanges="orientation|screenSize|keyboardHidden|keyboard"
            android:screenOrientation="sensorLandscape">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED" />
            </intent-filter>
            <meta-data
                android:name="android.hardware.usb.action.USB_DEVICE_ATTACHED"
                android:resource="@xml/usb_device_filter" />
            <intent-filter>
                <action android:name="android.hardware.usb.action.USB_ACCESSORY_ATTACHED" />
            </intent-filter>
            <meta-data
                android:name="android.hardware.usb.action.USB_ACCESSORY_ATTACHED"
                android:resource="@xml/usb_accessory_filter" />
        </activity>
    </application>
</manifest>
`,
    },
    {
      path: 'android-receiver/app/src/main/res/xml/usb_device_filter.xml',
      name: 'usb_device_filter.xml',
      category: 'android-receiver',
      language: 'xml',
      summary: 'USB-C AOA v2 Gerätefilter (wenn Tablet der USB-Host ist).',
      content: `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <!-- Google AOA v2 Accessory Mode (0x18D1:0x2D00..0x2D05) -->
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
      path: 'android-receiver/app/src/main/res/xml/usb_accessory_filter.xml',
      name: 'usb_accessory_filter.xml',
      category: 'android-receiver',
      language: 'xml',
      summary: 'USB-C AOA v2 Accessory-Filter (wenn das Smartphone/Pixel 9a das steuernde USB-Gerät ist).',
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
      summary: 'Dual-Role USB-C AOA v2 Client (funktioniert sowohl mit Smartphone als auch Tablet als steuerndem USB-Gerät).',
      content: `package ${pkg}

import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

interface UsbStreamHandle {
    fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int)
    fun sendNav(navCmd: Int)
    fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int)
    fun sendKeyframeRequest(mode: Int)
    fun stop()
}

internal class UsbFrameAccumulator(private val callback: ReceiverStreamCallback) {
    private var acc = ByteArray(256 * 1024)
    private var accLen = 0

    companion object {
        const val MAGIC_0: Byte = 0x44 // 'D'
        const val MAGIC_1: Byte = 0x42 // 'B'
        const val PROTO_VER: Byte = 0x01
        const val HEADER_LEN = 16
        const val MAX_CHUNK = 16 * 1024

        const val PKT_DISPLAY_CONFIG = 0x02
        const val PKT_VIDEO_FRAME = 0x10
        const val PKT_KEYFRAME_REQ = 0x11
        const val PKT_JPEG_FRAME = 0x12
        const val PKT_TOUCH_EVENT = 0x20
        const val PKT_NAV_ACTION = 0x22

        fun buildHeader(buf: ByteBuffer, seq: Int, packetType: Int, payloadLen: Int) {
            buf.put(MAGIC_0)
            buf.put(MAGIC_1)
            buf.put(PROTO_VER)
            buf.put(packetType.toByte())
            buf.putInt(seq)
            buf.putInt(0)
            buf.putInt(payloadLen)
        }

        fun encodeKeyframe(seq: Int, mode: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 1).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_KEYFRAME_REQ, 1)
            buf.put(mode.toByte())
            return buf.array()
        }

        fun encodeTouch(seq: Int, action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 12).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_TOUCH_EVENT, 12)
            buf.put(action.toByte())
            buf.put((pointerId and 0xFF).toByte())
            buf.put(toolType.toByte())
            buf.put(1.toByte())
            buf.putShort(normX.coerceIn(0, 65535).toShort())
            buf.putShort(normY.coerceIn(0, 65535).toShort())
            buf.putShort(pressure.coerceIn(0, 65535).toShort())
            buf.putShort(0)
            return buf.array()
        }

        fun encodeNav(seq: Int, navCmd: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 4).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_NAV_ACTION, 4)
            buf.put((navCmd and 0xFF).toByte())
            buf.put(0)
            buf.putShort(0)
            return buf.array()
        }

        fun encodeDisplayConfig(seq: Int, width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 12).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_DISPLAY_CONFIG, 12)
            buf.putShort(width.coerceIn(800, 3840).toShort())
            buf.putShort(height.coerceIn(600, 2400).toShort())
            buf.putShort(dpi.coerceIn(120, 480).toShort())
            buf.putShort(fps.coerceIn(30, 120).toShort())
            buf.put(quality.coerceIn(40, 95).toByte())
            buf.put(bitrateMbps.coerceIn(4, 50).toByte())
            buf.putShort(0)
            return buf.array()
        }
    }

    fun feed(chunk: ByteArray, length: Int) {
        if (length <= 0) return
        if (accLen + length > acc.size) {
            val nextSize = maxOf(acc.size * 2, accLen + length + 65536).coerceAtMost(18 * 1024 * 1024)
            if (accLen + length > nextSize) {
                accLen = 0
                return
            }
            acc = acc.copyOf(nextSize)
        }
        System.arraycopy(chunk, 0, acc, accLen, length)
        accLen += length

        var offset = 0
        while (accLen - offset >= HEADER_LEN) {
            if (acc[offset] != MAGIC_0 || acc[offset + 1] != MAGIC_1 || acc[offset + 2] != PROTO_VER) {
                offset++
                continue
            }
            val pktType = acc[offset + 3].toInt() and 0xFF
            val ptsUs = readBeUint32(acc, offset + 8)
            val payloadLen = readBeInt(acc, offset + 12)
            if (payloadLen < 0 || payloadLen > 16 * 1024 * 1024) {
                offset += 2
                continue
            }
            if (accLen - offset < HEADER_LEN + payloadLen) {
                break
            }

            val payloadStart = offset + HEADER_LEN
            if (pktType == PKT_VIDEO_FRAME && payloadLen >= 4) {
                val flags = acc[payloadStart].toInt() and 0xFF
                val isKey = (flags and 0x01) != 0
                val isCsd = (flags and 0x02) != 0
                val nalLen = payloadLen - 4
                val nal = ByteArray(nalLen)
                System.arraycopy(acc, payloadStart + 4, nal, 0, nalLen)
                callback.onVideoFrame(nal, nalLen, ptsUs, isKey, isCsd)
            } else if (pktType == PKT_JPEG_FRAME && payloadLen > 0) {
                val jpg = ByteArray(payloadLen)
                System.arraycopy(acc, payloadStart, jpg, 0, payloadLen)
                callback.onJpegFrame(jpg, payloadLen, ptsUs)
            }
            offset += HEADER_LEN + payloadLen
        }

        if (offset > 0) {
            val remaining = accLen - offset
            if (remaining > 0) {
                System.arraycopy(acc, offset, acc, 0, remaining)
            }
            accLen = remaining
        }
    }

    private fun readBeInt(arr: ByteArray, off: Int): Int {
        return ((arr[off].toInt() and 0xFF) shl 24) or
            ((arr[off + 1].toInt() and 0xFF) shl 16) or
            ((arr[off + 2].toInt() and 0xFF) shl 8) or
            (arr[off + 3].toInt() and 0xFF)
    }

    private fun readBeUint32(arr: ByteArray, off: Int): Long {
        return readBeInt(arr, off).toLong() and 0xFFFF_FFFFL
    }
}

/**
 * Rolle A: Tablet ist USB-Host, Smartphone ist USB-Accessory (Bulk IN/OUT).
 */
class UsbAoaStreamSession(
    private val usbManager: UsbManager,
    val device: UsbDevice,
    private val conn: UsbDeviceConnection,
    private val usbInterface: UsbInterface,
    private val epIn: UsbEndpoint,
    private val epOut: UsbEndpoint,
    private val callback: ReceiverStreamCallback
) : UsbStreamHandle {
    private val running = AtomicBoolean(true)
    private val txQueue = LinkedBlockingQueue<ByteArray>(128)
    private val txSeq = AtomicInteger(1)

    fun start() {
        sendKeyframeRequest(1)

        Thread({
            val chunk = ByteArray(UsbFrameAccumulator.MAX_CHUNK)
            val parser = UsbFrameAccumulator(callback)
            try {
                while (running.get()) {
                    val n = conn.bulkTransfer(epIn, chunk, chunk.size, 250)
                    if (n > 0) {
                        parser.feed(chunk, n)
                    } else if (n < 0) {
                        if (!usbManager.deviceList.containsKey(device.deviceName)) {
                            break
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                closeInternal()
                if (wasRunning) callback.onDisconnected("USB-C getrennt")
            }
        }, "ud-usb-host-rx").apply { isDaemon = true; start() }

        Thread({
            try {
                while (running.get()) {
                    val pkt = txQueue.poll(200L, TimeUnit.MILLISECONDS) ?: continue
                    var pos = 0
                    while (pos < pkt.size && running.get()) {
                        val len = minOf(UsbFrameAccumulator.MAX_CHUNK, pkt.size - pos)
                        val sent = conn.bulkTransfer(epOut, pkt, pos, len, 500)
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
            }
        }, "ud-usb-host-tx").apply { isDaemon = true; start() }
    }

    override fun sendKeyframeRequest(mode: Int) = enqueue(UsbFrameAccumulator.encodeKeyframe(txSeq.getAndIncrement(), mode))
    override fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int) =
        enqueue(UsbFrameAccumulator.encodeTouch(txSeq.getAndIncrement(), action, pointerId, toolType, normX, normY, pressure))
    override fun sendNav(navCmd: Int) = enqueue(UsbFrameAccumulator.encodeNav(txSeq.getAndIncrement(), navCmd))
    override fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int) =
        enqueue(UsbFrameAccumulator.encodeDisplayConfig(txSeq.getAndIncrement(), width, height, dpi, fps, quality, bitrateMbps))

    override fun stop() {
        running.set(false)
        closeInternal()
    }

    private fun closeInternal() {
        try { conn.releaseInterface(usbInterface) } catch (_: Throwable) {}
        try { conn.close() } catch (_: Throwable) {}
    }

    private fun enqueue(packet: ByteArray) {
        if (!running.get()) return
        if (!txQueue.offer(packet)) {
            txQueue.poll()
            txQueue.offer(packet)
        }
    }
}

/**
 * Rolle B: Smartphone (Pixel 9a) ist das steuernde USB-Gerät („Dieses Gerät“), Tablet ist USB-Accessory.
 */
class UsbAccessoryStreamSession(
    private val pfd: ParcelFileDescriptor,
    private val callback: ReceiverStreamCallback
) : UsbStreamHandle {
    private val running = AtomicBoolean(true)
    private val txQueue = LinkedBlockingQueue<ByteArray>(128)
    private val txSeq = AtomicInteger(1)

    fun start() {
        sendKeyframeRequest(1)

        Thread({
            val chunk = ByteArray(UsbFrameAccumulator.MAX_CHUNK)
            val parser = UsbFrameAccumulator(callback)
            try {
                val fis = FileInputStream(pfd.fileDescriptor)
                while (running.get()) {
                    val n = fis.read(chunk)
                    if (n <= 0) break
                    parser.feed(chunk, n)
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                closeInternal()
                if (wasRunning) callback.onDisconnected("USB-C getrennt")
            }
        }, "ud-usb-acc-rx").apply { isDaemon = true; start() }

        Thread({
            try {
                val fos = FileOutputStream(pfd.fileDescriptor)
                while (running.get()) {
                    val pkt = txQueue.poll(200L, TimeUnit.MILLISECONDS) ?: continue
                    var pos = 0
                    while (pos < pkt.size && running.get()) {
                        val len = minOf(UsbFrameAccumulator.MAX_CHUNK, pkt.size - pos)
                        fos.write(pkt, pos, len)
                        pos += len
                    }
                    fos.flush()
                }
            } catch (_: Throwable) {
                running.set(false)
            }
        }, "ud-usb-acc-tx").apply { isDaemon = true; start() }
    }

    override fun sendKeyframeRequest(mode: Int) = enqueue(UsbFrameAccumulator.encodeKeyframe(txSeq.getAndIncrement(), mode))
    override fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int) =
        enqueue(UsbFrameAccumulator.encodeTouch(txSeq.getAndIncrement(), action, pointerId, toolType, normX, normY, pressure))
    override fun sendNav(navCmd: Int) = enqueue(UsbFrameAccumulator.encodeNav(txSeq.getAndIncrement(), navCmd))
    override fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int) =
        enqueue(UsbFrameAccumulator.encodeDisplayConfig(txSeq.getAndIncrement(), width, height, dpi, fps, quality, bitrateMbps))

    override fun stop() {
        running.set(false)
        closeInternal()
    }

    private fun closeInternal() {
        try { pfd.close() } catch (_: Throwable) {}
    }

    private fun enqueue(packet: ByteArray) {
        if (!running.get()) return
        if (!txQueue.offer(packet)) {
            txQueue.poll()
            txQueue.offer(packet)
        }
    }
}

class UsbHostAoaManager(private val usbManager: UsbManager) {

    companion object {
        private const val GOOGLE_VID = 0x18D1
        private const val AOA_PID_MIN = 0x2D00
        private const val AOA_PID_MAX = 0x2D05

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

    fun findAttachedAccessory(): UsbAccessory? {
        return usbManager.accessoryList?.firstOrNull()
    }

    fun openAccessoryStream(accessory: UsbAccessory, callback: ReceiverStreamCallback): UsbStreamHandle? {
        val pfd = usbManager.openAccessory(accessory) ?: return null
        return UsbAccessoryStreamSession(pfd, callback).also { it.start() }
    }

    fun isAoaAccessoryDevice(device: UsbDevice): Boolean {
        return device.vendorId == GOOGLE_VID && device.productId in AOA_PID_MIN..AOA_PID_MAX
    }

    fun findAoaAccessoryDevice(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { isAoaAccessoryDevice(it) }
    }

    fun findSwitchableAndroidDevice(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { dev ->
            !isAoaAccessoryDevice(dev) && dev.deviceClass != UsbConstants.USB_CLASS_HUB
        }
    }

    fun openBulkStream(device: UsbDevice, callback: ReceiverStreamCallback): UsbStreamHandle? {
        val conn = usbManager.openDevice(device) ?: return null
        for (i in 0 until device.interfaceCount) {
            val intf = device.getInterface(i)
            var epIn: UsbEndpoint? = null
            var epOut: UsbEndpoint? = null
            for (e in 0 until intf.endpointCount) {
                val ep = intf.getEndpoint(e)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.direction == UsbConstants.USB_DIR_IN && epIn == null) {
                        epIn = ep
                    } else if (ep.direction == UsbConstants.USB_DIR_OUT && epOut == null) {
                        epOut = ep
                    }
                }
            }
            if (epIn != null && epOut != null) {
                if (conn.claimInterface(intf, true)) {
                    return UsbAoaStreamSession(usbManager, device, conn, intf, epIn, epOut, callback).also {
                        it.start()
                    }
                }
            }
        }
        conn.close()
        return null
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
    private var activePointerId: Int = MotionEvent.INVALID_POINTER_ID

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
        val targetIndex: Int = when (masked) {
            MotionEvent.ACTION_DOWN -> {
                activePointerId = event.getPointerId(0)
                0
            }
            MotionEvent.ACTION_MOVE -> {
                val idx = if (activePointerId != MotionEvent.INVALID_POINTER_ID) {
                    event.findPointerIndex(activePointerId)
                } else 0
                if (idx < 0) return true
                idx
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                val idx = if (activePointerId != MotionEvent.INVALID_POINTER_ID) {
                    event.findPointerIndex(activePointerId).takeIf { it >= 0 } ?: event.actionIndex
                } else event.actionIndex
                activePointerId = MotionEvent.INVALID_POINTER_ID
                idx
            }
            MotionEvent.ACTION_POINTER_UP -> {
                val upId = event.getPointerId(event.actionIndex)
                if (upId != activePointerId) return true
                activePointerId = MotionEvent.INVALID_POINTER_ID
                event.actionIndex
            }
            else -> return true
        }

        val wireAction = when (masked) {
            MotionEvent.ACTION_DOWN -> 0
            MotionEvent.ACTION_MOVE -> 1
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> 2
            else -> 3
        }

        val rawX = ((event.getX(targetIndex) - offsetX) / contentW).coerceIn(0f, 1f)
        val rawY = ((event.getY(targetIndex) - offsetY) / contentH).coerceIn(0f, 1f)
        val normX = (rawX * 65535f).toInt()
        val normY = (rawY * 65535f).toInt()
        val pressure = (event.getPressure(targetIndex).coerceIn(0f, 1f) * 65535f).toInt()

        val toolType = when (event.getToolType(targetIndex)) {
            MotionEvent.TOOL_TYPE_STYLUS -> 2
            MotionEvent.TOOL_TYPE_MOUSE -> 3
            else -> 1
        }

        onTouchPacket(wireAction, event.getPointerId(targetIndex), toolType, normX, normY, pressure)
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
      summary: 'Plug-and-Play Tablet-App mit Live USB-C ↔ WLAN Umschaltung, unauffälliger Status-Pille & Auto-Fallback.',
      content: `package ${pkg}

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.BitmapFactory
import android.graphics.Color as AndroidColor
import android.graphics.Paint
import android.graphics.RectF
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.SurfaceHolder
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import kotlinx.coroutines.delay
import java.util.concurrent.atomic.AtomicBoolean

data class DiscoveredHost(val name: String, val ip: String, val port: Int)
data class ResolutionPreset(val label: String, val width: Int, val height: Int, val dpi: Int, val bitrateMbps: Int)

enum class ActiveTransport { NONE, WLAN, USB_C }
enum class UsbCableState { NONE, PHONE_DETECTED, AOA_READY, SWITCHING }

class ReceiverActivity : ComponentActivity(), ReceiverStreamCallback {

    companion object {
        private const val ACTION_USB_PERMISSION = "${pkg}.USB_HOST_PERMISSION"
        private const val PREFS_NAME = "ud_receiver_prefs"
        private const val KEY_LAST_IP = "last_lan_ip"
    }

    private var decoderSurface: HardwareDecoderSurface? = null
    private var surfaceHolderRef: SurfaceHolder? = null
    private var touchViewRef: TouchBackchannelView? = null
    private val renderLock = Any()
    private val hasFirstFrame = AtomicBoolean(false)
    private val bitmapPaint = Paint(Paint.FILTER_BITMAP_FLAG)
    private val mainHandler = Handler(Looper.getMainLooper())

    private lateinit var usbManager: UsbManager
    private lateinit var aoaManager: UsbHostAoaManager
    private var usbSession: UsbStreamHandle? = null
    private var usbReceiverRegistered = false
    private var nsdManager: NsdManager? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null

    private val discoveredHosts = mutableStateListOf<DiscoveredHost>()
    private var activeTransport by mutableStateOf(ActiveTransport.NONE)
    private var usbCableState by mutableStateOf(UsbCableState.NONE)
    private var activeHostIp by mutableStateOf<String?>(null)
    private var lastLanHostIp by mutableStateOf<String?>(null)
    private var activeHostPort by mutableStateOf(${cfg.lanPort})
    private var statusMessage by mutableStateOf("Suche Smartphone im WLAN oder per USB-C…")
    private var streamFrames by mutableStateOf(0L)
    private var streamModeLabel by mutableStateOf("Verbinde…")
    private var transientNotice by mutableStateOf<String?>(null)
    private var usbPromptDismissed by mutableStateOf(false)
    private var pendingSwitchToUsb = false
    private var lastInteractionMs by mutableStateOf(System.currentTimeMillis())

    private var selectedWidth by mutableStateOf(2560)
    private var selectedHeight by mutableStateOf(1600)
    private var selectedDpi by mutableStateOf(280)
    private var selectedBitrate by mutableStateOf(28)

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                UsbManager.ACTION_USB_DEVICE_ATTACHED,
                UsbManager.ACTION_USB_ACCESSORY_ATTACHED -> {
                    usbPromptDismissed = false
                    refreshUsbState()
                    if (pendingSwitchToUsb) {
                        attemptUsbSwitch()
                    } else if (intent.action == UsbManager.ACTION_USB_ACCESSORY_ATTACHED &&
                        activeTransport == ActiveTransport.NONE
                    ) {
                        connectOverUsbC()
                    }
                }
                UsbManager.ACTION_USB_DEVICE_DETACHED,
                UsbManager.ACTION_USB_ACCESSORY_DETACHED -> {
                    refreshUsbState()
                    val hasAnyUsb = aoaManager.findAttachedAccessory() != null ||
                        aoaManager.findAoaAccessoryDevice() != null
                    if (activeTransport == ActiveTransport.USB_C && !hasAnyUsb) {
                        handleUsbDetachedWhileStreaming()
                    }
                }
                ACTION_USB_PERMISSION -> {
                    val granted = intent.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)
                    refreshUsbState()
                    if (granted && pendingSwitchToUsb) {
                        attemptUsbSwitch()
                    } else if (!granted && pendingSwitchToUsb) {
                        pendingSwitchToUsb = false
                        refreshUsbState()
                        showNotice("USB-Freigabe abgelehnt")
                    }
                }
            }
        }
    }

    private fun showNotice(msg: String) {
        runOnUiThread {
            transientNotice = msg
            mainHandler.removeCallbacksAndMessages("notice_token")
            mainHandler.postAtTime({ transientNotice = null }, "notice_token", android.os.SystemClock.uptimeMillis() + 3600L)
        }
    }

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

    private fun dispatchTouch(action: Int, pointerId: Int, toolType: Int, nx: Int, ny: Int, pressure: Int) {
        if (activeTransport == ActiveTransport.USB_C) {
            usbSession?.sendTouch(action, pointerId, toolType, nx, ny, pressure)
        } else if (activeTransport == ActiveTransport.WLAN) {
            ReceiverNativeBridge.sendTouch(action, pointerId, toolType, nx, ny, pressure)
        }
    }

    private fun dispatchNav(navCmd: Int) {
        if (activeTransport == ActiveTransport.USB_C) {
            usbSession?.sendNav(navCmd)
        } else if (activeTransport == ActiveTransport.WLAN) {
            ReceiverNativeBridge.sendNav(navCmd)
        }
    }

    private fun dispatchDisplayConfig(w: Int, h: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int) {
        if (activeTransport == ActiveTransport.USB_C) {
            usbSession?.sendDisplayConfig(w, h, dpi, fps, quality, bitrateMbps)
        } else if (activeTransport == ActiveTransport.WLAN) {
            ReceiverNativeBridge.sendDisplayConfig(w, h, dpi, fps, quality, bitrateMbps)
        }
    }

    private fun applyResolutionToHost(w: Int, h: Int, dpi: Int, bitrateMbps: Int) {
        selectedWidth = w
        selectedHeight = h
        selectedDpi = dpi
        selectedBitrate = bitrateMbps
        touchViewRef?.remoteAspectRatio = w.toFloat() / h.toFloat()
        if (activeTransport != ActiveTransport.NONE) {
            dispatchDisplayConfig(w, h, dpi, 60, 82, bitrateMbps)
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        usbPromptDismissed = false
        refreshUsbState()
        if (pendingSwitchToUsb) {
            attemptUsbSwitch()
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

        val savedIp = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .getString(KEY_LAST_IP, null)
            ?.takeIf { it.isNotBlank() }
        lastLanHostIp = savedIp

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
            "v2.3.1"
        }

        usbManager = getSystemService(USB_SERVICE) as UsbManager
        aoaManager = UsbHostAoaManager(usbManager)

        val usbFilter = IntentFilter().apply {
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
            addAction(UsbManager.ACTION_USB_ACCESSORY_ATTACHED)
            addAction(UsbManager.ACTION_USB_ACCESSORY_DETACHED)
            addAction(ACTION_USB_PERMISSION)
        }
        ContextCompat.registerReceiver(this, usbReceiver, usbFilter, ContextCompat.RECEIVER_EXPORTED)
        usbReceiverRegistered = true
        refreshUsbState()
        startMdnsDiscovery()

        // Falls das Smartphone beim Start bereits per USB-C (Accessory) verbunden ist -> sofort starten
        if (aoaManager.findAttachedAccessory() != null) {
            connectOverUsbC()
        }

        setContent {
            var manualIp by remember { mutableStateOf(savedIp ?: "192.168.178.42") }
            var showControlDrawer by remember { mutableStateOf(false) }
            var showResOptions by remember { mutableStateOf(false) }
            var pillDimmed by remember { mutableStateOf(false) }

            LaunchedEffect(activeTransport, showControlDrawer, lastInteractionMs) {
                if (activeTransport != ActiveTransport.NONE && !showControlDrawer) {
                    pillDimmed = false
                    delay(4000L)
                    if (!showControlDrawer) {
                        pillDimmed = true
                    }
                } else {
                    pillDimmed = false
                }
            }

            MaterialTheme {
                if (activeTransport == ActiveTransport.NONE) {
                    Surface(modifier = Modifier.fillMaxSize()) {
                        Column(
                            modifier = Modifier
                                .fillMaxSize()
                                .safeDrawingPadding()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 24.dp, vertical = 20.dp),
                            verticalArrangement = Arrangement.spacedBy(14.dp)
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

                            // USB-C Direktverbindung (erscheint prominent sobald Kabel erkannt wird)
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(
                                    modifier = Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth(),
                                        horizontalArrangement = Arrangement.SpaceBetween,
                                        verticalAlignment = Alignment.CenterVertically
                                    ) {
                                        Text(
                                            text = "USB-C Direktverbindung",
                                            style = MaterialTheme.typography.titleSmall
                                        )
                                        Text(
                                            text = when (usbCableState) {
                                                UsbCableState.AOA_READY -> "● Bereit (AOA)"
                                                UsbCableState.PHONE_DETECTED -> "● Kabel erkannt"
                                                UsbCableState.SWITCHING -> "Verbinde USB-C…"
                                                UsbCableState.NONE -> "Kein Kabel"
                                            },
                                            style = MaterialTheme.typography.labelMedium,
                                            color = if (usbCableState != UsbCableState.NONE)
                                                Color(0xFF16A34A)
                                            else
                                                MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    if (usbCableState != UsbCableState.NONE) {
                                        Button(
                                            onClick = { connectOverUsbC() },
                                            modifier = Modifier.fillMaxWidth()
                                        ) {
                                            Text(
                                                if (usbCableState == UsbCableState.SWITCHING)
                                                    "Wechsle auf USB-C…"
                                                else
                                                    "Per USB-C verbinden (niedrigste Latenz)"
                                            )
                                        }
                                    } else {
                                        Text(
                                            text = "Stecke ein USB-C-Kabel ein — du kannst auch während einer WLAN-Sitzung jederzeit live umschalten.",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }
                            }

                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(
                                    modifier = Modifier.padding(14.dp),
                                    verticalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Text(
                                        text = "Ziel-Auflösung (wird automatisch ans Smartphone gesendet):",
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
                                        onClick = { connectToLanHost(host.ip, host.port) },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("\${host.name} per WLAN verbinden (\${host.ip}:\${host.port})")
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
                                onClick = { connectToLanHost(manualIp.trim(), ${cfg.lanPort}) },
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
                                    dispatchTouch(action, pointerId, toolType, nx, ny, pressure)
                                }.also { view ->
                                    touchViewRef = view
                                    view.remoteAspectRatio = selectedWidth.toFloat() / selectedHeight.toFloat()
                                    view.holder.addCallback(object : SurfaceHolder.Callback {
                                        override fun surfaceCreated(holder: SurfaceHolder) {
                                            surfaceHolderRef = holder
                                            startActiveTransportOnSurface()
                                        }

                                        override fun surfaceChanged(
                                            holder: SurfaceHolder,
                                            format: Int,
                                            width: Int,
                                            height: Int
                                        ) = Unit

                                        override fun surfaceDestroyed(holder: SurfaceHolder) {
                                            stopAllTransportStreams()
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
                                    text = "Tipp: Stelle sicher, dass auf dem Host „Echten Android-Desktop starten“ aktiv ist.",
                                    color = Color.LightGray,
                                    style = MaterialTheme.typography.bodySmall
                                )
                            }
                        }

                        // Dezente, nicht störende Eck-Pille oben rechts + Live-Umschalter
                        Column(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .safeDrawingPadding()
                                .padding(10.dp),
                            horizontalAlignment = Alignment.End,
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                // Sanfter Einmal-Hinweis wenn USB-C während WLAN eingesteckt wird
                                if (activeTransport == ActiveTransport.WLAN &&
                                    usbCableState != UsbCableState.NONE &&
                                    !usbPromptDismissed &&
                                    !showControlDrawer
                                ) {
                                    Surface(
                                        shape = RoundedCornerShape(16.dp),
                                        color = Color(0xCC064E3B),
                                        border = BorderStroke(1.dp, Color(0xFF34D399))
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            Text(
                                                text = if (usbCableState == UsbCableState.SWITCHING)
                                                    "Wechsle auf USB-C…"
                                                else
                                                    "USB-C erkannt · Wechseln",
                                                color = Color.White,
                                                fontSize = 12.sp,
                                                modifier = Modifier.clickable {
                                                    lastInteractionMs = System.currentTimeMillis()
                                                    switchToUsbOnTheFly()
                                                }
                                            )
                                            Text(
                                                text = "×",
                                                color = Color(0xFFA7F3D0),
                                                fontSize = 14.sp,
                                                modifier = Modifier.clickable { usbPromptDismissed = true }
                                            )
                                        }
                                    }
                                }

                                // Kurz-Hinweis (z.B. nach Auto-Wechsel)
                                val notice = transientNotice
                                if (notice != null && !showControlDrawer) {
                                    Surface(
                                        shape = RoundedCornerShape(16.dp),
                                        color = Color(0xCC0F172A),
                                        border = BorderStroke(1.dp, Color(0x5594A3B8))
                                    ) {
                                        Text(
                                            text = notice,
                                            color = Color(0xFFE2E8F0),
                                            fontSize = 11.sp,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp)
                                        )
                                    }
                                }

                                // Kompakte Status-Pille (zeigt jederzeit USB-C vs. WLAN, dimmt sanft ab)
                                val isUsb = activeTransport == ActiveTransport.USB_C
                                val dotColor = if (isUsb) Color(0xFF22C55E) else Color(0xFF38BDF8)
                                Surface(
                                    modifier = Modifier
                                        .alpha(if (pillDimmed) 0.45f else 0.92f)
                                        .clickable {
                                            lastInteractionMs = System.currentTimeMillis()
                                            showControlDrawer = !showControlDrawer
                                            if (!showControlDrawer) showResOptions = false
                                        },
                                    shape = RoundedCornerShape(16.dp),
                                    color = Color(0xB80F172A),
                                    border = BorderStroke(1.dp, Color(0x44FFFFFF))
                                ) {
                                    Row(
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        Box(
                                            modifier = Modifier
                                                .size(7.dp)
                                                .background(dotColor, CircleShape)
                                        )
                                        Text(
                                            text = if (isUsb) "USB-C" else "WLAN",
                                            color = Color.White,
                                            fontSize = 12.sp
                                        )
                                        Text(
                                            text = if (showControlDrawer) "▴" else "▾",
                                            color = Color(0xFF94A3B8),
                                            fontSize = 11.sp
                                        )
                                    }
                                }
                            }

                            // Aufklappbares Kompakt-Menü (nur bei Bedarf sichtbar)
                            if (showControlDrawer) {
                                Surface(
                                    shape = RoundedCornerShape(14.dp),
                                    color = Color(0xE80F172A),
                                    border = BorderStroke(1.dp, Color(0x4494A3B8)),
                                    modifier = Modifier.width(272.dp)
                                ) {
                                    Column(
                                        modifier = Modifier.padding(12.dp),
                                        verticalArrangement = Arrangement.spacedBy(10.dp)
                                    ) {
                                        Text(
                                            text = "Verbindung (Live wechseln)",
                                            color = Color(0xFF94A3B8),
                                            fontSize = 11.sp
                                        )
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            val usbSelected = activeTransport == ActiveTransport.USB_C
                                            val usbReady = usbCableState != UsbCableState.NONE
                                            val lanTarget = resolveLanIp()
                                            Button(
                                                onClick = {
                                                    switchToUsbOnTheFly()
                                                    showControlDrawer = false
                                                },
                                                enabled = usbReady || usbSelected,
                                                modifier = Modifier.weight(1f),
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = if (usbSelected) Color(0xFF16A34A) else Color(0xFF1E293B),
                                                    contentColor = Color.White
                                                ),
                                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                                            ) {
                                                Text(
                                                    if (usbCableState == UsbCableState.SWITCHING) "USB-C…"
                                                    else if (usbSelected) "● USB-C"
                                                    else "USB-C",
                                                    fontSize = 12.sp
                                                )
                                            }
                                            Button(
                                                onClick = {
                                                    switchToLanOnTheFly()
                                                    showControlDrawer = false
                                                },
                                                enabled = lanTarget != null || !usbSelected,
                                                modifier = Modifier.weight(1f),
                                                colors = ButtonDefaults.buttonColors(
                                                    containerColor = if (!usbSelected) Color(0xFF0284C7) else Color(0xFF1E293B),
                                                    contentColor = Color.White
                                                ),
                                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 6.dp)
                                            ) {
                                                Text(if (!usbSelected) "● WLAN" else "WLAN", fontSize = 12.sp)
                                            }
                                        }
                                        Text(
                                            text = when {
                                                activeTransport == ActiveTransport.USB_C -> "Aktiv: USB-C Direktkabel · $streamModeLabel"
                                                usbCableState != UsbCableState.NONE -> "Aktiv: WLAN (\${activeHostIp ?: ""}) · USB-C bereit"
                                                else -> "Aktiv: WLAN (\${activeHostIp ?: ""}) · kein Kabel"
                                            },
                                            color = Color(0xFFCBD5E1),
                                            fontSize = 11.sp
                                        )

                                        HorizontalDivider(color = Color(0x3394A3B8))

                                        // Auflösung kompakt
                                        Row(
                                            modifier = Modifier
                                                .fillMaxWidth()
                                                .clickable { showResOptions = !showResOptions },
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(
                                                text = "Auflösung: \${selectedWidth}×\${selectedHeight}",
                                                color = Color.White,
                                                fontSize = 12.sp
                                            )
                                            Text(
                                                text = if (showResOptions) "Ausblenden ▴" else "Ändern ▾",
                                                color = Color(0xFF38BDF8),
                                                fontSize = 11.sp
                                            )
                                        }
                                        if (showResOptions) {
                                            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                presets.forEach { p ->
                                                    val active = selectedWidth == p.width && selectedHeight == p.height
                                                    Text(
                                                        text = (if (active) "✓ " else "  ") + p.label,
                                                        color = if (active) Color(0xFF38BDF8) else Color(0xFFE2E8F0),
                                                        fontSize = 12.sp,
                                                        modifier = Modifier
                                                            .fillMaxWidth()
                                                            .clickable {
                                                                applyResolutionToHost(p.width, p.height, p.dpi, p.bitrateMbps)
                                                                showResOptions = false
                                                                showControlDrawer = false
                                                            }
                                                            .padding(vertical = 4.dp)
                                                    )
                                                }
                                            }
                                        }

                                        HorizontalDivider(color = Color(0x3394A3B8))

                                        // Kompakte Navigation
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            OutlinedButton(
                                                onClick = { dispatchNav(1) },
                                                modifier = Modifier.weight(1f),
                                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)
                                            ) { Text("Zurück", color = Color.White, fontSize = 11.sp) }
                                            OutlinedButton(
                                                onClick = { dispatchNav(2) },
                                                modifier = Modifier.weight(1f),
                                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)
                                            ) { Text("Home", color = Color.White, fontSize = 11.sp) }
                                            OutlinedButton(
                                                onClick = { dispatchNav(3) },
                                                modifier = Modifier.weight(1f),
                                                contentPadding = PaddingValues(horizontal = 4.dp, vertical = 4.dp)
                                            ) { Text("Apps", color = Color.White, fontSize = 11.sp) }
                                        }

                                        Button(
                                            onClick = {
                                                showControlDrawer = false
                                                disconnect()
                                            },
                                            modifier = Modifier.fillMaxWidth(),
                                            colors = ButtonDefaults.buttonColors(containerColor = Color(0xFF991B1B)),
                                            contentPadding = PaddingValues(vertical = 6.dp)
                                        ) {
                                            Text("Verbindung trennen", color = Color.White, fontSize = 12.sp)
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

    private fun refreshUsbState() {
        if (aoaManager.findAttachedAccessory() != null || aoaManager.findAoaAccessoryDevice() != null) {
            usbCableState = UsbCableState.AOA_READY
            return
        }
        val phoneDev = aoaManager.findSwitchableAndroidDevice()
        if (phoneDev != null) {
            if (usbCableState != UsbCableState.SWITCHING) {
                usbCableState = UsbCableState.PHONE_DETECTED
            }
            return
        }
        if (usbCableState != UsbCableState.SWITCHING) {
            usbCableState = UsbCableState.NONE
        }
    }

    private fun resolveLanIp(): String? {
        return activeHostIp ?: lastLanHostIp ?: discoveredHosts.firstOrNull()?.ip
    }

    private fun connectOverUsbC() {
        pendingSwitchToUsb = true
        enableImmersiveFullscreen()
        attemptUsbSwitch()
    }

    private fun switchToUsbOnTheFly() {
        if (activeTransport == ActiveTransport.USB_C) return
        pendingSwitchToUsb = true
        attemptUsbSwitch()
    }

    private fun switchToLanOnTheFly() {
        if (activeTransport == ActiveTransport.WLAN) return
        val ip = resolveLanIp()
        if (ip.isNullOrBlank()) {
            showNotice("Keine WLAN-IP bekannt — bitte zuerst im WLAN verbinden")
            return
        }
        pendingSwitchToUsb = false
        stopAllTransportStreams()
        resetDecoderForTransportSwitch()
        activeHostIp = ip
        activeTransport = ActiveTransport.WLAN
        streamModeLabel = "Verbinde per WLAN ($ip:$activeHostPort)…"
        if (surfaceHolderRef != null) {
            startLanStreamInternal(ip, activeHostPort)
        }
        showNotice("Auf WLAN gewechselt")
    }

    private fun attemptUsbSwitch() {
        // Rolle B: Smartphone (Pixel 9a) ist das steuernde USB-Gerät, Tablet ist USB-Accessory
        val acc = aoaManager.findAttachedAccessory()
        if (acc != null) {
            if (!usbManager.hasPermission(acc)) {
                requestUsbAccessoryPermission(acc)
                return
            }
            pendingSwitchToUsb = false
            usbCableState = UsbCableState.AOA_READY
            startUsbCTransport(accessory = acc, aoaDevice = null)
            return
        }

        // Rolle A: Tablet ist USB-Host, Smartphone ist bereits im AOA-Modus
        val aoaDev = aoaManager.findAoaAccessoryDevice()
        if (aoaDev != null) {
            if (!usbManager.hasPermission(aoaDev)) {
                requestUsbPermission(aoaDev)
                return
            }
            pendingSwitchToUsb = false
            usbCableState = UsbCableState.AOA_READY
            startUsbCTransport(accessory = null, aoaDevice = aoaDev)
            return
        }

        // Rolle A: Tablet ist USB-Host, Smartphone erst per AOA-Handshake umschalten
        val phoneDev = aoaManager.findSwitchableAndroidDevice()
        if (phoneDev == null) {
            pendingSwitchToUsb = false
            usbCableState = UsbCableState.NONE
            showNotice("Kein USB-C-Kabel erkannt")
            return
        }
        if (!usbManager.hasPermission(phoneDev)) {
            requestUsbPermission(phoneDev)
            return
        }

        usbCableState = UsbCableState.SWITCHING
        showNotice("Schalte Smartphone auf USB-C um…")
        Thread({
            val ok = aoaManager.switchPhoneToAccessoryMode(phoneDev)
            if (!ok) {
                runOnUiThread {
                    pendingSwitchToUsb = false
                    refreshUsbState()
                    showNotice("USB-C AOA-Handshake fehlgeschlagen")
                }
                return@Thread
            }
            val deadline = System.currentTimeMillis() + 5000L
            while (pendingSwitchToUsb && System.currentTimeMillis() < deadline) {
                Thread.sleep(350L)
                if (aoaManager.findAttachedAccessory() != null || aoaManager.findAoaAccessoryDevice() != null) {
                    runOnUiThread {
                        if (pendingSwitchToUsb) {
                            attemptUsbSwitch()
                        }
                    }
                    return@Thread
                }
            }
            runOnUiThread {
                if (pendingSwitchToUsb) {
                    pendingSwitchToUsb = false
                    refreshUsbState()
                    showNotice("USB-C Zeitüberschreitung — bleibe im WLAN")
                }
            }
        }, "ud-usb-handshake").apply { isDaemon = true; start() }
    }

    private fun requestUsbPermission(device: UsbDevice) {
        val pi = PendingIntent.getBroadcast(
            this,
            404,
            Intent(ACTION_USB_PERMISSION).setPackage(packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )
        usbManager.requestPermission(device, pi)
    }

    private fun requestUsbAccessoryPermission(accessory: UsbAccessory) {
        val pi = PendingIntent.getBroadcast(
            this,
            405,
            Intent(ACTION_USB_PERMISSION).setPackage(packageName),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )
        usbManager.requestPermission(accessory, pi)
    }

    private fun startUsbCTransport(accessory: UsbAccessory?, aoaDevice: UsbDevice?) {
        val wasAlreadyStreaming = (activeTransport != ActiveTransport.NONE && surfaceHolderRef != null)
        stopAllTransportStreams()
        resetDecoderForTransportSwitch()
        enableImmersiveFullscreen()
        activeTransport = ActiveTransport.USB_C
        streamModeLabel = "Verbinde über USB-C…"
        statusMessage = "Verbunden über USB-C"
        if (wasAlreadyStreaming) {
            openUsbSessionInternal(accessory, aoaDevice)
            showNotice("Auf USB-C gewechselt")
        }
    }

    private fun startActiveTransportOnSurface() {
        when (activeTransport) {
            ActiveTransport.WLAN -> {
                val ip = activeHostIp ?: return
                startLanStreamInternal(ip, activeHostPort)
            }
            ActiveTransport.USB_C -> {
                val acc = aoaManager.findAttachedAccessory()
                if (acc != null && usbManager.hasPermission(acc)) {
                    openUsbSessionInternal(acc, null)
                    return
                }
                val aoa = aoaManager.findAoaAccessoryDevice()
                if (aoa != null && usbManager.hasPermission(aoa)) {
                    openUsbSessionInternal(null, aoa)
                    return
                }
                pendingSwitchToUsb = true
                attemptUsbSwitch()
            }
            ActiveTransport.NONE -> Unit
        }
    }

    private fun startLanStreamInternal(ip: String, port: Int) {
        hasFirstFrame.set(false)
        streamFrames = 0L
        streamModeLabel = "Verbinde mit $ip:$port…"
        ReceiverNativeBridge.startLanClient(ip, port, this)
        mainHandler.postDelayed({
            if (activeTransport == ActiveTransport.WLAN) {
                ReceiverNativeBridge.sendDisplayConfig(
                    selectedWidth,
                    selectedHeight,
                    selectedDpi,
                    60,
                    82,
                    selectedBitrate
                )
            }
        }, 350L)
    }

    private fun openUsbSessionInternal(accessory: UsbAccessory?, aoaDevice: UsbDevice?) {
        hasFirstFrame.set(false)
        streamFrames = 0L
        streamModeLabel = "USB-C Stream startet…"
        val session = when {
            accessory != null -> aoaManager.openAccessoryStream(accessory, this)
            aoaDevice != null -> aoaManager.openBulkStream(aoaDevice, this)
            else -> null
        }
        if (session == null) {
            showNotice("USB-C Port konnte nicht geöffnet werden")
            handleUsbDetachedWhileStreaming()
            return
        }
        usbSession = session
        mainHandler.postDelayed({
            if (activeTransport == ActiveTransport.USB_C) {
                session.sendDisplayConfig(
                    selectedWidth,
                    selectedHeight,
                    selectedDpi,
                    60,
                    82,
                    selectedBitrate
                )
            }
        }, 300L)
    }

    private fun handleUsbDetachedWhileStreaming() {
        stopAllTransportStreams()
        val fallbackIp = resolveLanIp()
        if (fallbackIp != null) {
            resetDecoderForTransportSwitch()
            activeHostIp = fallbackIp
            activeTransport = ActiveTransport.WLAN
            showNotice("USB-C getrennt · auf WLAN gewechselt")
            if (surfaceHolderRef != null) {
                startLanStreamInternal(fallbackIp, activeHostPort)
            }
        } else {
            disconnect()
            statusMessage = "USB-C Kabel getrennt."
        }
    }

    private fun resetDecoderForTransportSwitch() {
        synchronized(renderLock) {
            decoderSurface?.stop()
            decoderSurface = null
        }
        hasFirstFrame.set(false)
        streamFrames = 0L
    }

    private fun stopAllTransportStreams() {
        ReceiverNativeBridge.stopReceiver()
        usbSession?.stop()
        usbSession = null
    }

    private fun connectToLanHost(rawInput: String, defaultPort: Int) {
        val cleaned = rawInput
            .trim()
            .removePrefix("http://")
            .removePrefix("https://")
            .substringBefore("/")
        if (cleaned.isBlank()) return

        val parts = cleaned.split(":")
        val hostIp = parts[0].trim()
        val parsedPort = parts.getOrNull(1)?.toIntOrNull()
        val finalPort = when {
            parsedPort == null || parsedPort <= 0 -> defaultPort
            parsedPort == ${cfg.wsPort} -> ${cfg.lanPort}
            else -> parsedPort
        }

        getSharedPreferences(PREFS_NAME, MODE_PRIVATE).edit().putString(KEY_LAST_IP, hostIp).apply()
        lastLanHostIp = hostIp

        enableImmersiveFullscreen()
        pendingSwitchToUsb = false
        activeHostPort = finalPort
        activeHostIp = hostIp
        hasFirstFrame.set(false)
        streamFrames = 0L
        streamModeLabel = "Verbinde mit $hostIp:$finalPort…"
        statusMessage = "Verbinde mit $hostIp:$finalPort…"
        activeTransport = ActiveTransport.WLAN
    }

    private fun disconnect() {
        pendingSwitchToUsb = false
        stopAllTransportStreams()
        resetDecoderForTransportSwitch()
        activeTransport = ActiveTransport.NONE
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
            if (activeTransport == ActiveTransport.USB_C && reason.contains("USB-C")) {
                handleUsbDetachedWhileStreaming()
            } else if (activeTransport != ActiveTransport.NONE && !pendingSwitchToUsb) {
                statusMessage = reason
                activeTransport = ActiveTransport.NONE
            }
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
                                if (lastLanHostIp == null) lastLanHostIp = ip
                                statusMessage = "Smartphone gefunden — tippe zum Verbinden."
                            }
                        }
                    }
                })
            }

            override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
            override fun onDiscoveryStopped(serviceType: String) = Unit
            override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
        }
        discoveryListener = listener
        try {
            mgr.discoverServices("_ultimatedisplay._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
        } catch (_: Throwable) {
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
        if (usbReceiverRegistered) {
            try {
                unregisterReceiver(usbReceiver)
            } catch (_: Throwable) {
            }
            usbReceiverRegistered = false
        }
        discoveryListener?.let {
            try {
                nsdManager?.stopServiceDiscovery(it)
            } catch (_: Throwable) {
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
