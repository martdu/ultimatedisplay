import { ProjectConfig, ProjectFile } from '../types/project';

export function buildShellDesktopHostFiles(
  cfg: ProjectConfig,
  pkg: string,
  pkgPath: string
): ProjectFile[] {
  const codecId = cfg.codec === 'hevc' ? 2 : cfg.codec === 'av1' ? 3 : 1;
  const mimeType =
    cfg.codec === 'hevc'
      ? 'MediaFormat.MIMETYPE_VIDEO_HEVC'
      : cfg.codec === 'av1'
      ? 'MediaFormat.MIMETYPE_VIDEO_AV1'
      : 'MediaFormat.MIMETYPE_VIDEO_AVC';

  return [
    {
      path: `android-host/app/src/main/java/${pkgPath}/LocalAdbManager.kt`,
      name: 'LocalAdbManager.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Integrierter lokaler WLAN-Debugging-Client (SPAKE2+ TLS-Pairing & Shell-Daemon-Start ohne Shizuku-App).',
      content: `package ${pkg}

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import io.github.muntashirakon.adb.AdbStream
import org.lsposed.hiddenapibypass.HiddenApiBypass
import java.io.BufferedReader
import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.InputStreamReader
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPair
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.Signature
import java.security.cert.Certificate
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * Minimaler, 100% abhängigkeitsfreier X.509-v3-Zertifikats-Generator (reines ASN.1 DER + Android JDK).
 * Vermeidet sämtliche BouncyCastle-Provider-Konflikte auf Android 14–16.
 */
private object SimpleX509CertBuilder {
    private val SHA256_WITH_RSA_ALG_ID = byteArrayOf(
        0x30, 0x0D,
        0x06, 0x09, 0x2A, 0x86.toByte(), 0x48, 0x86.toByte(), 0xF7.toByte(), 0x0D, 0x01, 0x01, 0x0B,
        0x05, 0x00
    )

    fun generateSelfSigned(pair: KeyPair, cn: String = "UltimateDisplay"): Certificate {
        val version = byteArrayOf(0xA0.toByte(), 0x03, 0x02, 0x01, 0x02) // [0] EXPLICIT INTEGER 2 (v3)
        val serialBytes = BigInteger(63, SecureRandom()).add(BigInteger.ONE).toByteArray()
        val serial = derTlv(0x02, serialBytes)

        val cnOid = byteArrayOf(0x06, 0x03, 0x55, 0x04, 0x03) // 2.5.4.3 (commonName)
        val cnVal = derTlv(0x0C, cn.toByteArray(Charsets.UTF_8))
        val atv = derTlv(0x30, cnOid + cnVal)
        val rdn = derTlv(0x31, atv)
        val name = derTlv(0x30, rdn)

        val notBefore = derTlv(0x17, "240101000000Z".toByteArray(Charsets.US_ASCII))
        val notAfter = derTlv(0x17, "450101000000Z".toByteArray(Charsets.US_ASCII))
        val validity = derTlv(0x30, notBefore + notAfter)

        val spki = pair.public.encoded

        val tbsContent = ByteArrayOutputStream().apply {
            write(version)
            write(serial)
            write(SHA256_WITH_RSA_ALG_ID)
            write(name)
            write(validity)
            write(name)
            write(spki)
        }.toByteArray()
        val tbsDer = derTlv(0x30, tbsContent)

        val sig = Signature.getInstance("SHA256withRSA").apply {
            initSign(pair.private)
            update(tbsDer)
        }.sign()
        val sigBitString = derTlv(0x03, byteArrayOf(0x00) + sig)

        val certContent = ByteArrayOutputStream().apply {
            write(tbsDer)
            write(SHA256_WITH_RSA_ALG_ID)
            write(sigBitString)
        }.toByteArray()
        val certDer = derTlv(0x30, certContent)

        return CertificateFactory.getInstance("X.509")
            .generateCertificate(ByteArrayInputStream(certDer))
    }

    private fun derTlv(tag: Int, value: ByteArray): ByteArray {
        val out = ByteArrayOutputStream(value.size + 6)
        out.write(tag)
        val len = value.size
        when {
            len < 0x80 -> out.write(len)
            len <= 0xFF -> {
                out.write(0x81)
                out.write(len)
            }
            len <= 0xFFFF -> {
                out.write(0x82)
                out.write((len shr 8) and 0xFF)
                out.write(len and 0xFF)
            }
            else -> {
                out.write(0x83)
                out.write((len shr 16) and 0xFF)
                out.write((len shr 8) and 0xFF)
                out.write(len and 0xFF)
            }
        }
        out.write(value)
        return out.toByteArray()
    }
}

/**
 * Integrierte Shizuku-freie WLAN-Debugging-Engine direkt in UltimateDisplay.
 * Koppelt sich lokal über 127.0.0.1 (TLS 1.3 + SPAKE2+) mit Androids adbd und
 * startet unseren eigenen ShellDesktopDaemon (UID 2000) für den echten Android-Desktop-Modus.
 */
class LocalAdbManager private constructor(appContext: Context) : AbsAdbConnectionManager() {

    private val privateKeyFile = File(appContext.filesDir, "ud_adb_key.pk8")
    private val certFile = File(appContext.filesDir, "ud_adb_cert.der")
    private val mPrivateKey: PrivateKey
    private val mCertificate: Certificate

    @Volatile
    private var activeDaemonStream: AdbStream? = null

    init {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                HiddenApiBypass.addHiddenApiExemptions("")
            }
        } catch (_: Throwable) {
        }
        setApi(Build.VERSION.SDK_INT)
        val (key, cert) = loadOrGenerateCredentials()
        mPrivateKey = key
        mCertificate = cert
    }

    override fun getPrivateKey(): PrivateKey = mPrivateKey

    override fun getCertificate(): Certificate = mCertificate

    override fun getDeviceName(): String = "UltimateDisplay"

    private fun loadOrGenerateCredentials(): Pair<PrivateKey, Certificate> {
        if (privateKeyFile.exists() && certFile.exists()) {
            try {
                val keySpec = PKCS8EncodedKeySpec(privateKeyFile.readBytes())
                val key = KeyFactory.getInstance("RSA").generatePrivate(keySpec)
                val cert = certFile.inputStream().use {
                    CertificateFactory.getInstance("X.509").generateCertificate(it)
                }
                return key to cert
            } catch (_: Throwable) {
                privateKeyFile.delete()
                certFile.delete()
            }
        }

        val kpg = KeyPairGenerator.getInstance("RSA")
        kpg.initialize(2048, SecureRandom())
        val pair = kpg.generateKeyPair()
        val cert = SimpleX509CertBuilder.generateSelfSigned(pair, "UltimateDisplay")

        privateKeyFile.writeBytes(pair.private.encoded)
        certFile.writeBytes(cert.encoded)
        return pair.private to cert
    }

    private fun markPaired(context: Context) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(KEY_PAIRED, true)
            .apply()
    }

    fun pairLocal(context: Context, pairingPort: Int, pairingCode: String): Result<Unit> {
        return runCatching {
            val cleanCode = pairingCode.filter { it.isDigit() }
            require(cleanCode.length == 6) { "Pairing-Code muss genau 6 Ziffern haben." }
            require(pairingPort in 1..65535) { "Ungültiger Pairing-Port ($pairingPort)." }
            val ok = pair("127.0.0.1", pairingPort, cleanCode)
            if (!ok) {
                error("Pairing abgelehnt — bitte Code & Port prüfen.")
            }
            markPaired(context)
        }
    }

    private fun connectLocal(context: Context, manualConnectPort: Int? = null): Boolean {
        try {
            if (isConnected) return true
        } catch (_: Throwable) {
        }

        if (manualConnectPort != null && manualConnectPort in 1..65535) {
            try {
                if (connect("127.0.0.1", manualConnectPort)) return true
            } catch (_: Throwable) {
            }
        }

        try {
            if (autoConnect(context, 4500L)) return true
        } catch (_: Throwable) {
        }

        val discoveredPort = discoverLocalServicePort(context, "_adb-tls-connect._tcp.", 3500L)
        if (discoveredPort > 0) {
            try {
                if (connect("127.0.0.1", discoveredPort)) return true
            } catch (_: Throwable) {
            }
        }
        return false
    }

    fun launchShellDesktopDaemon(
        context: Context,
        width: Int,
        height: Int,
        dpi: Int,
        ipcPort: Int,
        showOverlay: Boolean = false,
        manualConnectPort: Int? = null,
        onStatus: (String) -> Unit
    ): Result<Unit> {
        return runCatching {
            onStatus("Verbinde mit lokalem WLAN-Debugging…")
            val connected = connectLocal(context, manualConnectPort)
            if (!connected) {
                error("WLAN-Debugging nicht erreichbar. Bitte in den Entwickleroptionen einschalten & einmalig koppeln.")
            }
            markPaired(context)

            stopDaemon()
            onStatus("Starte Android Desktop-Daemon (Shell)…")

            val apkPath = context.applicationInfo.sourceDir
            val overlayArg = if (showOverlay) "1" else "0"
            val cmd = "CLASSPATH=\\"$apkPath\\" app_process / ${pkg}.ShellDesktopDaemon $width $height $dpi $ipcPort $overlayArg"
            val stream = openStream("shell:$cmd")
            activeDaemonStream = stream

            Thread({
                try {
                    BufferedReader(InputStreamReader(stream.openInputStream())).use { reader ->
                        while (true) {
                            val line = reader.readLine() ?: break
                            if (line.isNotBlank()) {
                                onStatus(line.take(140))
                            }
                        }
                    }
                } catch (_: Throwable) {
                }
            }, "ud-shell-stdout").apply { isDaemon = true; start() }
        }
    }

    fun cleanupOverlayDisplay() {
        try {
            if (isConnected) {
                openStream("shell:settings put global overlay_display_devices none").use { s ->
                    try {
                        s.openInputStream().read()
                    } catch (_: Throwable) {
                    }
                }
            }
        } catch (_: Throwable) {
        }
    }

    fun stopDaemon() {
        val prev = activeDaemonStream
        activeDaemonStream = null
        try {
            prev?.close()
        } catch (_: Throwable) {
        }
        cleanupOverlayDisplay()
    }

    companion object {
        private const val PREFS_NAME = "ud_adb_prefs"
        private const val KEY_PAIRED = "paired_once"

        @Volatile
        private var INSTANCE: LocalAdbManager? = null

        fun hasPairedBefore(context: Context): Boolean {
            return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getBoolean(KEY_PAIRED, false)
        }

        fun getInstance(context: Context): LocalAdbManager {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: LocalAdbManager(context.applicationContext).also { INSTANCE = it }
            }
        }

        fun discoverLocalServicePort(context: Context, serviceType: String, timeoutMs: Long): Int {
            val nsd = context.getSystemService(Context.NSD_SERVICE) as? NsdManager ?: return -1
            val latch = CountDownLatch(1)
            var foundPort = -1

            val listener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) = Unit
                override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                    if (!serviceInfo.serviceType.contains(serviceType.trimEnd('.'))) return
                    @Suppress("DEPRECATION")
                    nsd.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(si: NsdServiceInfo, errorCode: Int) = Unit
                        override fun onServiceResolved(resolved: NsdServiceInfo) {
                            if (resolved.port > 0) {
                                foundPort = resolved.port
                                latch.countDown()
                            }
                        }
                    })
                }
                override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
                override fun onDiscoveryStopped(serviceType: String) = Unit
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) { latch.countDown() }
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            }

            try {
                nsd.discoverServices(serviceType, NsdManager.PROTOCOL_DNS_SD, listener)
                latch.await(timeoutMs, TimeUnit.MILLISECONDS)
            } catch (_: Throwable) {
            } finally {
                try {
                    nsd.stopServiceDiscovery(listener)
                } catch (_: Throwable) {
                }
            }
            return foundPort
        }
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/PairingReplyReceiver.kt`,
      name: 'PairingReplyReceiver.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Direktantwort-Benachrichtigung für den 6-stelligen WLAN-Debugging-Code (ohne das Pairing-Fenster zu verlassen).',
      content: `package ${pkg}

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput

object PairingNotificationHelper {
    const val CHANNEL_ID = "ultimatedisplay_pairing"
    const val NOTIF_ID = 202
    const val KEY_PAIRING_CODE = "ud_pairing_code"

    @Volatile
    var discoveredPairingPort: Int = -1

    @Volatile
    var lastPairingStatus: String = ""

    private var activeNsd: NsdManager? = null
    private var activeListener: NsdManager.DiscoveryListener? = null

    fun startPairingSearchAndNotify(context: Context) {
        stopPairingSearch()
        discoveredPairingPort = -1
        lastPairingStatus = "Suche WLAN-Debugging-Pairing-Dienst…"

        val nsd = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
        if (nsd != null) {
            val listener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) = Unit
                override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                    @Suppress("DEPRECATION")
                    nsd.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(si: NsdServiceInfo, errorCode: Int) = Unit
                        override fun onServiceResolved(resolved: NsdServiceInfo) {
                            if (resolved.port > 0) {
                                discoveredPairingPort = resolved.port
                                lastPairingStatus = "Pairing-Dienst gefunden (Port \${resolved.port}) — Code eingeben!"
                                showReplyNotification(
                                    context,
                                    "Pairing-Dienst bereit (Port \${resolved.port})",
                                    "Tippe hier auf „Code eingeben“ und gib den 6-stelligen Code ein."
                                )
                            }
                        }
                    })
                }
                override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
                override fun onDiscoveryStopped(serviceType: String) = Unit
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            }
            try {
                nsd.discoverServices("_adb-tls-pairing._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
                activeNsd = nsd
                activeListener = listener
            } catch (_: Throwable) {
            }
        }

        showReplyNotification(
            context,
            "UltimateDisplay koppeln",
            "Öffne WLAN-Debugging → „Gerät mit Pairing-Code koppeln“ und gib den Code hier ein."
        )
    }

    fun stopPairingSearch() {
        val nsd = activeNsd
        val listener = activeListener
        activeNsd = null
        activeListener = null
        if (nsd != null && listener != null) {
            try {
                nsd.stopServiceDiscovery(listener)
            } catch (_: Throwable) {
            }
        }
    }

    fun showReplyNotification(context: Context, title: String, text: String) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "WLAN-Debugging Kopplung", NotificationManager.IMPORTANCE_HIGH)
        )

        val remoteInput = RemoteInput.Builder(KEY_PAIRING_CODE)
            .setLabel("6-stelliger Pairing-Code")
            .build()

        val replyIntent = Intent(context, PairingReplyReceiver::class.java)
        val replyPendingIntent = PendingIntent.getBroadcast(
            context,
            202,
            replyIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )

        val action = NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_send,
            "Code eingeben",
            replyPendingIntent
        ).addRemoteInput(remoteInput).build()

        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .addAction(action)
            .build()

        nm.notify(NOTIF_ID, notif)
    }

    fun showResultNotification(context: Context, title: String, text: String) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .build()
        nm.notify(NOTIF_ID, notif)
    }
}

class PairingReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val results = RemoteInput.getResultsFromIntent(intent) ?: return
        val code = results.getCharSequence(PairingNotificationHelper.KEY_PAIRING_CODE)?.toString()?.trim() ?: return
        val pendingResult = goAsync()

        Thread({
            try {
                var port = PairingNotificationHelper.discoveredPairingPort
                if (port <= 0) {
                    port = LocalAdbManager.discoverLocalServicePort(context, "_adb-tls-pairing._tcp.", 3000L)
                }
                if (port <= 0) {
                    PairingNotificationHelper.lastPairingStatus =
                        "Pairing-Port nicht erkannt — bitte „Gerät mit Pairing-Code koppeln“ offen lassen."
                    PairingNotificationHelper.showReplyNotification(
                        context,
                        "Pairing-Port nicht gefunden",
                        "Bitte Pairing-Dialog offen lassen und Code erneut eingeben."
                    )
                    return@Thread
                }

                val res = runCatching {
                    LocalAdbManager.getInstance(context).pairLocal(context, port, code).getOrThrow()
                }
                if (res.isSuccess) {
                    PairingNotificationHelper.stopPairingSearch()
                    PairingNotificationHelper.lastPairingStatus = "Erfolgreich gekoppelt! Bereit für Android-Desktop."
                    PairingNotificationHelper.showResultNotification(
                        context,
                        "UltimateDisplay gekoppelt!",
                        "Zurück zur App wechseln und „Echten Android-Desktop starten“ tippen."
                    )
                } else {
                    val e = res.exceptionOrNull()
                    val err = "\${e?.javaClass?.simpleName}: \${e?.message ?: "Unbekannter Fehler"}"
                    PairingNotificationHelper.lastPairingStatus = "Kopplung fehlgeschlagen: $err"
                    PairingNotificationHelper.showReplyNotification(
                        context,
                        "Kopplung fehlgeschlagen",
                        "$err — Code erneut eingeben."
                    )
                }
            } finally {
                pendingResult.finish()
            }
        }, "ud-pairing-reply").start()
    }
}
`,
    },
    {
      path: `android-host/app/src/main/java/${pkgPath}/ShellDesktopDaemon.kt`,
      name: 'ShellDesktopDaemon.kt',
      category: 'android-host',
      language: 'kotlin',
      summary: 'Läuft im Shell-Prozess (UID 2000): Aktiviert den echten Android-Desktop-Modus, spiegelt Display #2 per H.264/JPEG & injiziert nativen Touch/Maus.',
      content: `package ${pkg}

import android.content.AttributionSource
import android.content.Context
import android.content.ContextWrapper
import android.graphics.Bitmap
import android.graphics.BitmapFactory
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
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.view.Display
import android.view.InputDevice
import android.view.InputEvent
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.ByteArrayOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.InetSocketAddress
import java.net.Socket
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

/**
 * Minimaler Context für app_process (UID 2000 = com.android.shell),
 * damit AppOpsManager.checkPackage(2000, "com.android.shell") auf Android 14–16 besteht.
 */
private class ShellContext : ContextWrapper(null) {
    override fun getPackageName(): String = "com.android.shell"
    override fun getOpPackageName(): String = "com.android.shell"
    override fun getAttributionTag(): String? = null
    override fun getApplicationContext(): Context = this
    override fun getAttributionSource(): AttributionSource {
        return AttributionSource.Builder(Process.myUid())
            .setPackageName("com.android.shell")
            .build()
    }
}

/**
 * Privilegierter Shell-Desktop-Daemon (gestartet über integriertes WLAN-Debugging).
 *
 * 1. Aktiviert Androids echten Desktop-Modus (force_desktop_mode_on_external_displays + freeform).
 * 2. Erstellt über Androids System-Server ein vertrauenswürdiges Desktop-Zweitdisplay
 *    (overlay_display_devices) -> Android 15/16 startet darauf den ECHTEN Desktop-Modus
 *    mit Taskleiste, Hintergrundbild und echten verschiebbaren Fenstern!
 * 3. Spiegelt genau dieses Desktop-Display via Hardware-H.264 (USB-C / Tablet) oder
 *    RowStride-sicherem JPEG (HTTP-Browser) über Loopback-TCP direkt in den Rust-Hub.
 * 4. Injiziert Touch & Navigation nativ via InputManagerGlobal direkt auf das Desktop-Display
 *    — komplett ohne Bedienungshilfen!
 */
object ShellDesktopDaemon {
    const val FRAME_H264 = 1
    const val FRAME_JPEG = 2
    const val FRAME_STATUS = 3

    const val CMD_TOUCH = 1
    const val CMD_NAV = 2
    const val CMD_SET_JPEG = 3
    const val CMD_KEYFRAME = 4
    const val CMD_SHUTDOWN = 5
    const val CMD_RECONFIG = 6
    const val CMD_SET_OVERLAY = 7

    private const val VD_FLAG_PUBLIC = 1 shl 0
    private const val VD_FLAG_OWN_CONTENT_ONLY = 1 shl 3
    private const val VD_FLAG_SUPPORTS_TOUCH = 1 shl 6
    private const val VD_FLAG_ROTATES_WITH_CONTENT = 1 shl 7
    private const val VD_FLAG_DESTROY_CONTENT_ON_REMOVAL = 1 shl 8
    private const val VD_FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS = 1 shl 9
    private const val VD_FLAG_TRUSTED = 1 shl 10
    private const val VD_FLAG_OWN_DISPLAY_GROUP = 1 shl 11
    private const val VD_FLAG_ALWAYS_UNLOCKED = 1 shl 12
    private const val VD_FLAG_TOUCH_FEEDBACK_DISABLED = 1 shl 13
    private const val VD_FLAG_OWN_FOCUS = 1 shl 14

    private val running = AtomicBoolean(true)
    private val jpegMode = AtomicBoolean(false)
    private val framesSent = AtomicBoolean(false)
    private val fallbackActive = AtomicBoolean(false)
    private val overlayVisible = AtomicBoolean(false)
    private val captureGen = AtomicInteger(0)
    private val writeLock = Any()
    private val captureLock = Any()

    private var outStream: DataOutputStream? = null
    private var codec: MediaCodec? = null
    private var encoderSurface: Surface? = null
    private var imageReader: ImageReader? = null
    private var mirrorVirtualDisplay: VirtualDisplay? = null
    private var headlessDesktopDisplay: VirtualDisplay? = null
    private var desktopDisplayId: Int = -1
    private var createdOverlayDisplay = false

    private var sharedEncoderHandler: Handler? = null
    private var sharedJpegHandler: Handler? = null

    @Volatile private var capWidth = 1920
    @Volatile private var capHeight = 1200
    @Volatile private var capDpi = 240
    @Volatile private var capFps = 60
    @Volatile private var jpegQuality = 80
    @Volatile private var bitrateBps = 24_000_000

    private var lastJpegMs = 0L
    private val jpegBaos = ByteArrayOutputStream(256 * 1024)
    private var reusableBitmap: Bitmap? = null
    private var reusableRowBuf: ByteArray? = null
    private var reusableTightBuf: ByteBuffer? = null
    private var touchDownTimeMs = 0L
    private var activeTouchPointerId = -1
    private var touchDownX = 0f
    private var touchDownY = 0f
    private var directTouchFailed = AtomicBoolean(false)
    private var cachedSetDisplayId: java.lang.reflect.Method? = null
    private var cachedInputObj: Any? = null
    private var cachedInjectMethod: java.lang.reflect.Method? = null
    private val inputFallbackExecutor = java.util.concurrent.Executors.newSingleThreadExecutor()

    private fun enableHiddenApiAccess() {
        try {
            val hab = Class.forName("org.lsposed.hiddenapibypass.HiddenApiBypass")
            hab.getMethod("addHiddenApiExemptions", Array<String>::class.java)
                .invoke(null, arrayOf(""))
        } catch (_: Throwable) {
        }
        try {
            val vmCls = Class.forName("dalvik.system.VMRuntime")
            val runtime = vmCls.getDeclaredMethod("getRuntime").invoke(null)
            vmCls.getDeclaredMethod("setHiddenApiExemptions", Array<String>::class.java)
                .invoke(runtime, arrayOf("L"))
        } catch (_: Throwable) {
        }
    }

    @JvmStatic
    fun main(args: Array<String>) {
        enableHiddenApiAccess()
        capWidth = args.getOrNull(0)?.toIntOrNull() ?: ${cfg.width}
        capHeight = args.getOrNull(1)?.toIntOrNull() ?: ${cfg.height}
        capDpi = args.getOrNull(2)?.toIntOrNull() ?: ${cfg.dpi}
        val ipcPort = args.getOrNull(3)?.toIntOrNull() ?: 18765
        val startWithOverlay = args.getOrNull(4) == "1"
        overlayVisible.set(startWithOverlay)

        Looper.prepareMainLooper()
        Runtime.getRuntime().addShutdownHook(Thread { cleanup() })

        val socket = Socket()
        try {
            socket.tcpNoDelay = true
            try {
                socket.sendBufferSize = 512 * 1024
            } catch (_: Throwable) {
            }
            socket.connect(InetSocketAddress("127.0.0.1", ipcPort), 5000)
            outStream = DataOutputStream(BufferedOutputStream(socket.getOutputStream(), 256 * 1024))
            val inStream = DataInputStream(BufferedInputStream(socket.getInputStream()))

            sendStatus("Shell-Daemon verbunden (UID \${Process.myUid()})")

            // 1. Echten Android-Desktop-Modus + Freeform aktivieren
            execCmd("settings put global force_desktop_mode_on_external_displays 1")
            execCmd("settings put global enable_freeform_support 1")
            execCmd("settings put global enable_non_resizable_multi_window 1")

            // 2. Dedicated Capture-Threads initialisieren
            val encoderThread = HandlerThread("ud-shell-enc").apply { start() }
            val encoderHandler = Handler(encoderThread.looper)
            val jpegThread = HandlerThread("ud-shell-jpg").apply { start() }
            val jpegHandler = Handler(jpegThread.looper)
            sharedEncoderHandler = encoderHandler
            sharedJpegHandler = jpegHandler

            // 3. Input- & Steuer-Rückkanal vom Rust-Hub starten
            val cmdThread = Thread({ readCommandsLoop(inStream) }, "ud-daemon-cmd")
            cmdThread.isDaemon = true
            cmdThread.start()

            // 4. Desktop-Display starten (standardmäßig OHNE Overlay auf dem Handy!)
            startDesktopSession(showOverlay = startWithOverlay, encoderHandler = encoderHandler, jpegHandler = jpegHandler)
            Looper.loop()
        } catch (t: Throwable) {
            sendStatus("Daemon-Fehler: \${t.javaClass.simpleName}: \${t.message}")
            t.printStackTrace()
        } finally {
            cleanup()
            try {
                socket.close()
            } catch (_: Throwable) {
            }
        }
    }

    private fun launchCapturePipeline(
        targetDisplayId: Int,
        encoderHandler: Handler,
        jpegHandler: Handler
    ) {
        val myGen = captureGen.incrementAndGet()
        framesSent.set(false)
        fallbackActive.set(false)

        val mirrorStarted = synchronized(captureLock) {
            startMirrorCapture(targetDisplayId, encoderHandler, jpegHandler)
        }
        if (mirrorStarted) {
            sendStatus("Stream aktiv: \${capWidth}x\${capHeight} @ \${capDpi} DPI (Display #$targetDisplayId)")
            jpegHandler.postDelayed({
                if (running.get() && captureGen.get() == myGen && !framesSent.get() && fallbackActive.compareAndSet(false, true)) {
                    sendStatus("Schalte auf schnellen Direkt-Capture um (\${capWidth}x\${capHeight})…")
                    synchronized(captureLock) {
                        try {
                            mirrorVirtualDisplay?.release()
                            mirrorVirtualDisplay = null
                        } catch (_: Throwable) {
                        }
                    }
                    Thread({ runScreencapFallbackLoop(targetDisplayId, myGen) }, "ud-sf-fallback-$myGen").apply {
                        isDaemon = true
                        start()
                    }
                }
            }, 2200L)
        } else {
            fallbackActive.set(true)
            sendStatus("Direkt-Capture aktiv: \${capWidth}x\${capHeight} (Display #$targetDisplayId)")
            Thread({ runScreencapFallbackLoop(targetDisplayId, myGen) }, "ud-sf-fallback-$myGen").apply {
                isDaemon = true
                start()
            }
        }
    }

    private fun prepareInitialSurface(encoderHandler: Handler, jpegHandler: Handler): Surface {
        return if (jpegMode.get()) {
            ensureImageReader(jpegHandler).surface
        } else {
            try {
                val mc = createEncoder(encoderHandler)
                codec = mc
                mc.createInputSurface().also { encoderSurface = it }
            } catch (_: Throwable) {
                jpegMode.set(true)
                ensureImageReader(jpegHandler).surface
            }
        }
    }

    private fun startDesktopSession(
        showOverlay: Boolean,
        encoderHandler: Handler,
        jpegHandler: Handler
    ) {
        overlayVisible.set(showOverlay)
        captureGen.incrementAndGet()
        releaseCaptureResources()

        if (!showOverlay) {
            if (createdOverlayDisplay) {
                createdOverlayDisplay = false
                execCmd("settings put global overlay_display_devices none")
                Thread.sleep(250L)
            }
            sendStatus("Starte unsichtbaren Android-Desktop (\${capWidth}x\${capHeight}/\${capDpi})…")
            val headlessStarted = startHeadlessDesktopPipeline(encoderHandler, jpegHandler)
            if (headlessStarted) {
                return
            }
            sendStatus("Headless-Modus blockiert — nutze Overlay-Vorschau…")
            overlayVisible.set(true)
        }

        // Sichtbarer Overlay-Desktop-Modus (overlay_display_devices)
        val oldId = desktopDisplayId
        createdOverlayDisplay = true
        execCmd("settings put global overlay_display_devices \${capWidth}x\${capHeight}/\${capDpi},own_content_only,should_show_system_decorations")
        val newId = waitForSecondaryDisplayAfter(oldId, 4500L)
        if (newId <= 0) {
            sendStatus("FEHLER: Sekundär-Display konnte nicht erstellt werden.")
            return
        }
        desktopDisplayId = newId
        sendStatus("Desktop aktiv (Overlay sichtbar): \${capWidth}x\${capHeight} @ \${capDpi} DPI (Display #$desktopDisplayId)")
        launchCapturePipeline(desktopDisplayId, encoderHandler, jpegHandler)
    }

    private fun startHeadlessDesktopPipeline(
        encoderHandler: Handler,
        jpegHandler: Handler
    ): Boolean {
        val myGen = captureGen.incrementAndGet()
        framesSent.set(false)
        fallbackActive.set(false)

        val surface = synchronized(captureLock) {
            prepareInitialSurface(encoderHandler, jpegHandler)
        }
        val vd = createHeadlessDesktopVirtualDisplay(surface) ?: return false
        synchronized(captureLock) {
            headlessDesktopDisplay = vd
        }
        val id = try {
            vd.display?.displayId ?: -1
        } catch (_: Throwable) {
            -1
        }
        if (id <= 0) {
            releaseCaptureResources()
            return false
        }
        desktopDisplayId = id
        sendStatus("Desktop aktiv (Handy frei · kein Overlay): \${capWidth}x\${capHeight} @ \${capDpi} DPI (Display #$id)")

        // Desktop-Home auf das unsichtbare Zweitdisplay starten, damit Taskleiste & Hintergrund sofort erscheinen
        Thread({
            try {
                Thread.sleep(250L)
                execCmd("am start -a android.intent.action.MAIN -c android.intent.category.HOME --display $id")
            } catch (_: Throwable) {
            }
        }, "ud-home-boot").apply { isDaemon = true; start() }

        // Falls nach 2.5s kein Frame ankommt (z.B. GPU-Surface-Rebind nötig), Surface kurz neu anbinden
        jpegHandler.postDelayed({
            if (running.get() && captureGen.get() == myGen && !framesSent.get()) {
                synchronized(captureLock) {
                    try {
                        val activeVd = headlessDesktopDisplay ?: return@postDelayed
                        val surf = if (jpegMode.get()) imageReader?.surface else encoderSurface
                        if (surf != null) {
                            activeVd.surface = null
                            activeVd.surface = surf
                        }
                    } catch (_: Throwable) {
                    }
                }
            }
        }, 600L)
        return true
    }

    private fun createHeadlessDesktopVirtualDisplay(surface: Surface): VirtualDisplay? {
        val baseFlags = VD_FLAG_PUBLIC or
            VD_FLAG_OWN_CONTENT_ONLY or
            VD_FLAG_SUPPORTS_TOUCH or
            VD_FLAG_ROTATES_WITH_CONTENT or
            VD_FLAG_DESTROY_CONTENT_ON_REMOVAL
        val flagCandidates = intArrayOf(
            baseFlags or VD_FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS or VD_FLAG_TRUSTED or VD_FLAG_OWN_DISPLAY_GROUP or VD_FLAG_ALWAYS_UNLOCKED or VD_FLAG_TOUCH_FEEDBACK_DISABLED or VD_FLAG_OWN_FOCUS,
            baseFlags or VD_FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS or VD_FLAG_TRUSTED or VD_FLAG_ALWAYS_UNLOCKED,
            baseFlags or VD_FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS or VD_FLAG_TRUSTED,
            baseFlags or VD_FLAG_SHOULD_SHOW_SYSTEM_DECORATIONS,
            baseFlags
        )

        return try {
            val builderCls = Class.forName("android.hardware.display.VirtualDisplayConfig\\$Builder")
            val ctor = builderCls.getConstructor(
                String::class.java,
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType
            )
            val dmgCls = Class.forName("android.hardware.display.DisplayManagerGlobal")
            val dmg = dmgCls.getMethod("getInstance").invoke(null)
            val configCls = Class.forName("android.hardware.display.VirtualDisplayConfig")
            val shellCtx = ShellContext()

            for (flags in flagCandidates) {
                try {
                    val builder = ctor.newInstance("UltimateDisplay-Desktop", capWidth, capHeight, capDpi)
                    builderCls.getMethod("setSurface", Surface::class.java).invoke(builder, surface)
                    builderCls.getMethod("setFlags", Int::class.javaPrimitiveType).invoke(builder, flags)
                    val config = builderCls.getMethod("build").invoke(builder)

                    for (m in dmgCls.declaredMethods) {
                        if (m.name != "createVirtualDisplay") continue
                        val p = m.parameterTypes
                        if (!p.contains(configCls)) continue
                        m.isAccessible = true
                        val args = arrayOfNulls<Any>(p.size)
                        for (i in p.indices) {
                            args[i] = when {
                                p[i] == configCls -> config
                                p[i] == Context::class.java -> shellCtx
                                else -> null
                            }
                        }
                        val res = m.invoke(dmg, *args)
                        if (res is VirtualDisplay) {
                            return res
                        }
                    }
                } catch (_: Throwable) {
                    // Nächstes Flag-Profil versuchen (Android 15/16 Security-Kaskade)
                }
            }
            null
        } catch (_: Throwable) {
            null
        }
    }

    private fun releaseCaptureResources() {
        synchronized(captureLock) {
            try {
                mirrorVirtualDisplay?.release()
            } catch (_: Throwable) {
            }
            mirrorVirtualDisplay = null
            try {
                headlessDesktopDisplay?.release()
            } catch (_: Throwable) {
            }
            headlessDesktopDisplay = null
            try {
                imageReader?.close()
            } catch (_: Throwable) {
            }
            imageReader = null
            try {
                codec?.stop()
                codec?.release()
            } catch (_: Throwable) {
            }
            codec = null
            try {
                encoderSurface?.release()
            } catch (_: Throwable) {
            }
            encoderSurface = null
        }
    }

    private fun handleSetOverlayVisible(visible: Boolean) {
        if (overlayVisible.get() == visible && desktopDisplayId > 0) return
        val encH = sharedEncoderHandler ?: return
        val jpgH = sharedJpegHandler ?: return
        startDesktopSession(showOverlay = visible, encoderHandler = encH, jpegHandler = jpgH)
    }

    private fun handleReconfig(
        reqWidth: Int,
        reqHeight: Int,
        reqDpi: Int,
        reqFps: Int,
        reqQuality: Int,
        reqBitrateMbps: Int
    ) {
        val newW = (((reqWidth.coerceIn(800, 3840) + 4) / 8) * 8)
        val newH = (((reqHeight.coerceIn(600, 2400) + 4) / 8) * 8)
        val newDpi = if (reqDpi in 120..480) reqDpi else ((newW / 1920f) * 210f).toInt().coerceIn(160, 420)
        val newFps = reqFps.coerceIn(30, 120)
        val newQ = if (reqQuality in 40..95) reqQuality else jpegQuality
        val autoBitrateMbps = when {
            newW >= 3200 -> 36
            newW >= 2400 -> 28
            else -> 20
        }
        val newBitrate = (if (reqBitrateMbps in 4..50) reqBitrateMbps else autoBitrateMbps) * 1_000_000

        val resChanged = (newW != capWidth || newH != capHeight || newDpi != capDpi)
        val bitrateChanged = (newBitrate != bitrateBps)
        jpegQuality = newQ
        capFps = newFps
        bitrateBps = newBitrate

        if (!resChanged) {
            if (bitrateChanged) {
                try {
                    val b = Bundle().apply {
                        putInt(MediaCodec.PARAMETER_KEY_VIDEO_BITRATE, bitrateBps)
                    }
                    codec?.setParameters(b)
                } catch (_: Throwable) {
                }
            }
            sendStatus("Qualität aktualisiert: \${capWidth}x\${capHeight} · Q=$jpegQuality% · \${bitrateBps / 1_000_000} Mbit/s")
            return
        }

        val encH = sharedEncoderHandler ?: return
        val jpgH = sharedJpegHandler ?: return

        sendStatus("Ändere Desktop-Auflösung auf \${newW}x\${newH} @ \${newDpi} DPI…")
        capWidth = newW
        capHeight = newH
        capDpi = newDpi

        if (!overlayVisible.get() && headlessDesktopDisplay != null) {
            // Im Headless-Modus Display-Geometrie direkt & sauber neu starten (ohne Overlay!)
            startDesktopSession(showOverlay = false, encoderHandler = encH, jpegHandler = jpgH)
            return
        }

        val oldDisplayId = desktopDisplayId
        captureGen.incrementAndGet()
        releaseCaptureResources()

        if (createdOverlayDisplay) {
            execCmd("settings put global overlay_display_devices \${capWidth}x\${capHeight}/\${capDpi},own_content_only,should_show_system_decorations")
            val nextId = waitForSecondaryDisplayAfter(oldDisplayId, 4000L)
            if (nextId > 0) {
                desktopDisplayId = nextId
            }
        } else if (desktopDisplayId > 0) {
            execCmd("wm size \${capWidth}x\${capHeight} -d \${desktopDisplayId}")
            execCmd("wm density \${capDpi} -d \${desktopDisplayId}")
        }

        if (desktopDisplayId > 0) {
            launchCapturePipeline(desktopDisplayId, encH, jpgH)
        }
    }

    private fun startMirrorCapture(
        targetDisplayId: Int,
        encoderHandler: Handler,
        jpegHandler: Handler
    ): Boolean {
        val initialSurface = if (jpegMode.get()) {
            ensureImageReader(jpegHandler).surface
        } else {
            try {
                val mc = createEncoder(encoderHandler)
                codec = mc
                mc.createInputSurface().also { encoderSurface = it }
            } catch (_: Throwable) {
                jpegMode.set(true)
                ensureImageReader(jpegHandler).surface
            }
        }

        val vd = createMirrorVirtualDisplay(targetDisplayId, initialSurface)
        if (vd != null) {
            mirrorVirtualDisplay = vd
            if (jpegMode.get() && initialSurface !== imageReader?.surface) {
                val ir = ensureImageReader(jpegHandler)
                vd.surface = ir.surface
            }
            jpegHandler.postDelayed({
                try {
                    val activeVd = mirrorVirtualDisplay ?: return@postDelayed
                    val surf = if (jpegMode.get()) imageReader?.surface else encoderSurface
                    if (surf != null) {
                        activeVd.surface = null
                        activeVd.surface = surf
                    }
                } catch (_: Throwable) {
                }
            }, 350L)
            return true
        }

        return false
    }

    private fun createMirrorVirtualDisplay(targetDisplayId: Int, surface: Surface): VirtualDisplay? {
        // Methode A (scrcpy v3.1 / Android 14-16): DisplayManager.createVirtualDisplay(name, w, h, displayIdToMirror, surface)
        try {
            val dmCls = DisplayManager::class.java
            val staticCreate = dmCls.getDeclaredMethod(
                "createVirtualDisplay",
                String::class.java,
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType,
                Surface::class.java
            )
            staticCreate.isAccessible = true
            val res = staticCreate.invoke(
                null,
                "UltimateDisplay-Mirror",
                capWidth,
                capHeight,
                targetDisplayId,
                surface
            )
            if (res is VirtualDisplay) {
                sendStatus("Mirror aktiv via DisplayManager (Display #$targetDisplayId)")
                return res
            }
        } catch (t: Throwable) {
            val cause = t.cause ?: t
            sendStatus("DisplayManager-Mirror: \${cause.javaClass.simpleName}: \${cause.message}")
        }

        // Methode B: VirtualDisplayConfig.Builder.setDisplayIdToMirror + DisplayManagerGlobal
        return try {
            val builderCls = Class.forName("android.hardware.display.VirtualDisplayConfig\\$Builder")
            val ctor = builderCls.getConstructor(
                String::class.java,
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType,
                Int::class.javaPrimitiveType
            )
            val builder = ctor.newInstance("UltimateDisplay-Mirror", capWidth, capHeight, capDpi)
            builderCls.getMethod("setSurface", Surface::class.java).invoke(builder, surface)
            builderCls.getMethod("setFlags", Int::class.javaPrimitiveType)
                .invoke(builder, DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR)
            builderCls.getMethod("setDisplayIdToMirror", Int::class.javaPrimitiveType)
                .invoke(builder, targetDisplayId)

            val config = builderCls.getMethod("build").invoke(builder)
            val dmgCls = Class.forName("android.hardware.display.DisplayManagerGlobal")
            val dmg = dmgCls.getMethod("getInstance").invoke(null)
            val configCls = Class.forName("android.hardware.display.VirtualDisplayConfig")
            val shellCtx = ShellContext()

            for (m in dmgCls.declaredMethods) {
                if (m.name != "createVirtualDisplay") continue
                val p = m.parameterTypes
                if (!p.contains(configCls)) continue
                m.isAccessible = true
                val args = arrayOfNulls<Any>(p.size)
                for (i in p.indices) {
                    args[i] = when {
                        p[i] == configCls -> config
                        p[i] == Context::class.java -> shellCtx
                        else -> null
                    }
                }
                val res = m.invoke(dmg, *args)
                if (res is VirtualDisplay) {
                    sendStatus("Mirror aktiv via DisplayManagerGlobal (Display #$targetDisplayId)")
                    return res
                }
            }
            null
        } catch (t: Throwable) {
            val cause = t.cause ?: t
            sendStatus("Mirror-Fallback: \${cause.javaClass.simpleName}: \${cause.message}")
            null
        }
    }

    private fun createEncoder(handler: Handler): MediaCodec {
        val mime = ${mimeType}
        val mc = MediaCodec.createEncoderByType(mime)
        mc.setCallback(object : MediaCodec.Callback() {
            override fun onInputBufferAvailable(c: MediaCodec, index: Int) = Unit

            override fun onOutputBufferAvailable(c: MediaCodec, index: Int, info: MediaCodec.BufferInfo) {
                if (info.size > 0 && !jpegMode.get()) {
                    val buf = c.getOutputBuffer(index)
                    if (buf != null) {
                        val bytes = ByteArray(info.size)
                        buf.position(info.offset)
                        buf.get(bytes, 0, info.size)
                        val isKey = (info.flags and MediaCodec.BUFFER_FLAG_KEY_FRAME) != 0
                        val isCsd = (info.flags and MediaCodec.BUFFER_FLAG_CODEC_CONFIG) != 0
                        val flags = (if (isKey) 1 else 0) or (if (isCsd) 2 else 0)
                        sendH264Frame(flags, info.presentationTimeUs, bytes)
                    }
                }
                c.releaseOutputBuffer(index, false)
            }

            override fun onError(c: MediaCodec, e: MediaCodec.CodecException) {
                sendStatus("Encoder: \${e.message}")
            }

            override fun onOutputFormatChanged(c: MediaCodec, fmt: MediaFormat) {
                val csd0 = fmt.getByteBuffer("csd-0")
                val csd1 = fmt.getByteBuffer("csd-1")
                if (csd0 != null) {
                    val len0 = csd0.remaining()
                    val len1 = csd1?.remaining() ?: 0
                    val combined = ByteArray(len0 + len1)
                    csd0.duplicate().get(combined, 0, len0)
                    csd1?.duplicate()?.get(combined, len0, len1)
                    sendH264Frame(2, 0L, combined)
                }
            }
        }, handler)

        try {
            val fmt = MediaFormat.createVideoFormat(mime, capWidth, capHeight).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, capFps)
                setInteger(MediaFormat.KEY_OPERATING_RATE, capFps.coerceAtLeast(60))
                setInteger(MediaFormat.KEY_PRIORITY, 0)
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
                setInteger(MediaFormat.KEY_LOW_LATENCY, 1)
                setInteger(MediaFormat.KEY_BITRATE_MODE, MediaCodecInfo.EncoderCapabilities.BITRATE_MODE_CBR)
                setInteger(MediaFormat.KEY_REPEAT_PREVIOUS_FRAME_AFTER, 80_000)
            }
            mc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        } catch (_: Throwable) {
            val fmt = MediaFormat.createVideoFormat(mime, capWidth, capHeight).apply {
                setInteger(MediaFormat.KEY_COLOR_FORMAT, MediaCodecInfo.CodecCapabilities.COLOR_FormatSurface)
                setInteger(MediaFormat.KEY_BIT_RATE, bitrateBps)
                setInteger(MediaFormat.KEY_FRAME_RATE, capFps.coerceAtMost(60))
                setInteger(MediaFormat.KEY_I_FRAME_INTERVAL, 1)
            }
            mc.configure(fmt, null, null, MediaCodec.CONFIGURE_FLAG_ENCODE)
        }
        mc.start()
        return mc
    }

    private fun obtainReusableBitmap(w: Int, h: Int): Bitmap {
        val existing = reusableBitmap
        if (existing != null && !existing.isRecycled && existing.width == w && existing.height == h) {
            return existing
        }
        try {
            existing?.recycle()
        } catch (_: Throwable) {
        }
        return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { reusableBitmap = it }
    }

    private fun ensureImageReader(handler: Handler): ImageReader {
        imageReader?.let { return it }
        val reader = ImageReader.newInstance(capWidth, capHeight, PixelFormat.RGBA_8888, 3)
        reader.setOnImageAvailableListener({ ir ->
            val img = try {
                ir.acquireLatestImage()
            } catch (_: Throwable) {
                null
            } ?: return@setOnImageAvailableListener

            try {
                val now = SystemClock.uptimeMillis()
                val minInterval = (1000L / capFps.coerceIn(30, 60)).coerceAtLeast(16L)
                if (now - lastJpegMs < minInterval) return@setOnImageAvailableListener
                lastJpegMs = now

                val plane = img.planes[0]
                val buffer = plane.buffer
                buffer.rewind()
                val pixelStride = plane.pixelStride
                val rowStride = plane.rowStride
                val imgW = img.width
                val imgH = img.height
                val rowBytes = imgW * pixelStride

                // Zero-GC & volle native Client-Auflösung (bis 4K, kein 1280px-Downscale!)
                val bmp = obtainReusableBitmap(imgW, imgH)
                if (rowStride == rowBytes && buffer.remaining() >= rowBytes * imgH) {
                    bmp.copyPixelsFromBuffer(buffer)
                } else {
                    val total = rowBytes * imgH
                    val rowBuf = reusableRowBuf?.takeIf { it.size == rowBytes }
                        ?: ByteArray(rowBytes).also { reusableRowBuf = it }
                    val tight = reusableTightBuf?.takeIf { it.capacity() == total }
                        ?: ByteBuffer.allocate(total).also { reusableTightBuf = it }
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

                jpegBaos.reset()
                bmp.compress(Bitmap.CompressFormat.JPEG, jpegQuality, jpegBaos)
                sendJpegFrame(now * 1000L, jpegBaos.toByteArray())
            } catch (_: Throwable) {
            } finally {
                img.close()
            }
        }, handler)
        imageReader = reader
        return reader
    }

    private fun resolveSurfaceFlingerSecondaryId(logicalDisplayId: Int): String {
        try {
            val proc = ProcessBuilder("dumpsys", "SurfaceFlinger", "--display-id").start()
            val out = proc.inputStream.bufferedReader().readText()
            proc.waitFor()
            val ids = Regex("""Display\\s+(\\d+)""").findAll(out).map { it.groupValues[1] }.toList()
            if (ids.size >= 2) return ids.last()
        } catch (_: Throwable) {
        }
        return logicalDisplayId.toString()
    }

    private fun runScreencapFallbackLoop(targetDisplayId: Int, myGen: Int) {
        val baos = ByteArrayOutputStream(256 * 1024)
        val sfId = resolveSurfaceFlingerSecondaryId(targetDisplayId)
        sendStatus("Direkt-Capture aktiv: \${capWidth}x\${capHeight} (SF-Display $sfId)")
        var rawSupported = true
        while (running.get() && captureGen.get() == myGen) {
            try {
                if (rawSupported) {
                    // Schnelles RAW-RGBA ohne langsames PNG-Deflate (4-6x schneller!)
                    val proc = ProcessBuilder("screencap", "-d", sfId).start()
                    val raw = proc.inputStream.readBytes()
                    proc.waitFor()
                    if (raw.size > 16) {
                        val hdr = ByteBuffer.wrap(raw, 0, 16).order(ByteOrder.LITTLE_ENDIAN)
                        val w = hdr.int
                        val h = hdr.int
                        val fmt = hdr.int
                        val expectedBytes = w.toLong() * h.toLong() * 4L
                        if (w in 128..4096 && h in 128..4096 && fmt == 1 && raw.size - 16 >= expectedBytes) {
                            val bmp = obtainReusableBitmap(w, h)
                            bmp.copyPixelsFromBuffer(ByteBuffer.wrap(raw, 16, expectedBytes.toInt()))
                            baos.reset()
                            bmp.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos)
                            sendJpegFrame(SystemClock.uptimeMillis() * 1000L, baos.toByteArray())
                            continue
                        } else {
                            rawSupported = false
                        }
                    } else {
                        Thread.sleep(100L)
                        continue
                    }
                }

                // PNG-Notfall-Fallback nur falls RAW-Header abweicht
                val proc = ProcessBuilder("screencap", "-d", sfId, "-p").start()
                val pngBytes = proc.inputStream.readBytes()
                proc.waitFor()
                if (pngBytes.size > 128) {
                    val bmp = BitmapFactory.decodeByteArray(pngBytes, 0, pngBytes.size)
                    if (bmp != null) {
                        baos.reset()
                        bmp.compress(Bitmap.CompressFormat.JPEG, jpegQuality, baos)
                        sendJpegFrame(SystemClock.uptimeMillis() * 1000L, baos.toByteArray())
                        bmp.recycle()
                    }
                } else {
                    Thread.sleep(150L)
                }
            } catch (_: Throwable) {
                Thread.sleep(150L)
            }
        }
    }

    private fun readCommandsLoop(inStream: DataInputStream) {
        val jpgThread = HandlerThread("ud-cmd-jpg").apply { start() }
        val jpgHandler = Handler(jpgThread.looper)

        try {
            while (running.get()) {
                val cmd = inStream.readUnsignedByte()
                when (cmd) {
                    CMD_TOUCH -> {
                        val action = inStream.readInt()
                        val pointerId = inStream.readInt()
                        val toolType = inStream.readInt()
                        val normX = inStream.readInt()
                        val normY = inStream.readInt()
                        val pressure = inStream.readInt()
                        injectNativeTouch(action, pointerId, toolType, normX, normY, pressure)
                    }
                    CMD_NAV -> {
                        val navCode = inStream.readInt()
                        injectNativeNav(navCode)
                    }
                    CMD_SET_JPEG -> {
                        val enabled = inStream.readUnsignedByte() != 0
                        jpegMode.set(enabled)
                        val activeVd = headlessDesktopDisplay ?: mirrorVirtualDisplay
                        if (activeVd != null) {
                            jpgHandler.post {
                                synchronized(captureLock) {
                                    val vd = headlessDesktopDisplay ?: mirrorVirtualDisplay ?: return@post
                                    try {
                                        val targetSurface: Surface? = if (enabled) {
                                            ensureImageReader(sharedJpegHandler ?: jpgHandler).surface
                                        } else {
                                            encoderSurface ?: run {
                                                val encH = sharedEncoderHandler ?: jpgHandler
                                                val mc = createEncoder(encH)
                                                codec = mc
                                                mc.createInputSurface().also { encoderSurface = it }
                                            }
                                        }
                                        if (targetSurface != null) {
                                            vd.surface = null
                                            vd.surface = targetSurface
                                            if (!enabled) {
                                                val params = Bundle().apply {
                                                    putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0)
                                                }
                                                codec?.setParameters(params)
                                            }
                                        }
                                    } catch (_: Throwable) {
                                        // Falls H.264-Switch fehlschlägt, nahtlos im JPEG-Modus bleiben
                                        jpegMode.set(true)
                                        try {
                                            vd.surface = ensureImageReader(sharedJpegHandler ?: jpgHandler).surface
                                        } catch (_: Throwable) {
                                        }
                                    }
                                }
                            }
                        }
                    }
                    CMD_KEYFRAME -> {
                        val params = Bundle().apply {
                            putInt(MediaCodec.PARAMETER_KEY_REQUEST_SYNC_FRAME, 0)
                        }
                        try {
                            codec?.setParameters(params)
                        } catch (_: Throwable) {
                        }
                    }
                    CMD_RECONFIG -> {
                        val rw = inStream.readInt()
                        val rh = inStream.readInt()
                        val rdpi = inStream.readInt()
                        val rfps = inStream.readInt()
                        val rq = inStream.readInt()
                        val rbr = inStream.readInt()
                        handleReconfig(rw, rh, rdpi, rfps, rq, rbr)
                    }
                    CMD_SET_OVERLAY -> {
                        val show = inStream.readUnsignedByte() != 0
                        handleSetOverlayVisible(show)
                    }
                    CMD_SHUTDOWN -> {
                        running.set(false)
                        Looper.getMainLooper().quitSafely()
                        break
                    }
                }
            }
        } catch (_: Throwable) {
            running.set(false)
            Looper.getMainLooper().quitSafely()
        } finally {
            jpgThread.quitSafely()
        }
    }

    private fun injectNativeTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    ) {
        if (desktopDisplayId <= 0) return
        val x = ((normX / 65535f) * capWidth).coerceIn(0f, (capWidth - 1).coerceAtLeast(1).toFloat())
        val y = ((normY / 65535f) * capHeight).coerceIn(0f, (capHeight - 1).coerceAtLeast(1).toFloat())
        val now = SystemClock.uptimeMillis()

        when (action) {
            0 -> {
                activeTouchPointerId = pointerId
                touchDownTimeMs = now
                touchDownX = x
                touchDownY = y
            }
            1 -> {
                if (activeTouchPointerId != -1 && pointerId != activeTouchPointerId) return
                if (touchDownTimeMs == 0L) {
                    touchDownTimeMs = now
                    touchDownX = x
                    touchDownY = y
                }
            }
            2, 3 -> {
                if (activeTouchPointerId != -1 && pointerId != activeTouchPointerId) return
            }
        }

        val motionAction = when (action) {
            0 -> MotionEvent.ACTION_DOWN
            1 -> MotionEvent.ACTION_MOVE
            2 -> MotionEvent.ACTION_UP
            else -> MotionEvent.ACTION_CANCEL
        }

        val props = arrayOf(MotionEvent.PointerProperties().apply {
            id = 0
            this.toolType = when (toolType) {
                2 -> MotionEvent.TOOL_TYPE_STYLUS
                3 -> MotionEvent.TOOL_TYPE_MOUSE
                else -> MotionEvent.TOOL_TYPE_FINGER
            }
        })
        val coords = arrayOf(MotionEvent.PointerCoords().apply {
            this.x = x
            this.y = y
            this.pressure = if (action == 2 || action == 3) 0f else (pressure / 65535f).coerceIn(0.1f, 1f)
            this.size = 1f
        })
        val source = if (toolType == 3) InputDevice.SOURCE_MOUSE else InputDevice.SOURCE_TOUCHSCREEN
        val buttonState = if (toolType == 3 && action != 2 && action != 3) MotionEvent.BUTTON_PRIMARY else 0
        val ev = MotionEvent.obtain(
            touchDownTimeMs,
            now,
            motionAction,
            1,
            props,
            coords,
            0,
            buttonState,
            1f,
            1f,
            0,
            0,
            source,
            0
        )
        var injected = false
        try {
            setEventDisplayId(ev, desktopDisplayId)
            injected = injectInputEvent(ev)
        } finally {
            ev.recycle()
        }

        // Zuverlässiger System-Shell-Fallback für Android 15/16 falls InputDispatcher direkte Injektion abweist
        if (!injected) {
            if (directTouchFailed.compareAndSet(false, true)) {
                sendStatus("Touch-Fallback (Shell-Input) aktiv für Display #$desktopDisplayId")
            }
            if (action == 2) {
                val targetId = desktopDisplayId
                val sx = touchDownX.toInt()
                val sy = touchDownY.toInt()
                val ex = x.toInt()
                val ey = y.toInt()
                val dx = ex - sx
                val dy = ey - sy
                val distSq = dx * dx + dy * dy
                val dur = (now - touchDownTimeMs).coerceIn(80L, 600L)
                inputFallbackExecutor.execute {
                    if (distSq < 400) {
                        execCmd("input -d $targetId tap $ex $ey")
                    } else {
                        execCmd("input -d $targetId swipe $sx $sy $ex $ey $dur")
                    }
                }
            }
        }

        if (action == 2 || action == 3) {
            activeTouchPointerId = -1
        }
    }

    private fun injectNativeNav(navCode: Int) {
        if (desktopDisplayId <= 0) return
        val keyCode = when (navCode) {
            1 -> KeyEvent.KEYCODE_BACK
            2 -> KeyEvent.KEYCODE_HOME
            3 -> KeyEvent.KEYCODE_APP_SWITCH
            else -> return
        }
        val now = SystemClock.uptimeMillis()
        val down = KeyEvent(now, now, KeyEvent.ACTION_DOWN, keyCode, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_KEYBOARD)
        val up = KeyEvent(now, now + 20L, KeyEvent.ACTION_UP, keyCode, 0, 0, KeyCharacterMap.VIRTUAL_KEYBOARD, 0, 0, InputDevice.SOURCE_KEYBOARD)
        setEventDisplayId(down, desktopDisplayId)
        setEventDisplayId(up, desktopDisplayId)
        val okDown = injectInputEvent(down)
        val okUp = injectInputEvent(up)
        if (!okDown || !okUp) {
            val targetId = desktopDisplayId
            inputFallbackExecutor.execute {
                execCmd("input -d $targetId keyevent $keyCode")
            }
        }
    }

    private fun setEventDisplayId(event: InputEvent, displayId: Int) {
        try {
            val m = cachedSetDisplayId ?: run {
                val found = try {
                    InputEvent::class.java.getDeclaredMethod("setDisplayId", Int::class.javaPrimitiveType)
                } catch (_: Throwable) {
                    event.javaClass.getMethod("setDisplayId", Int::class.javaPrimitiveType)
                }
                found.isAccessible = true
                cachedSetDisplayId = found
                found
            }
            m.invoke(event, displayId)
        } catch (_: Throwable) {
        }
    }

    private fun resolveInputInjector(): Pair<Any, java.lang.reflect.Method>? {
        val existingObj = cachedInputObj
        val existingMethod = cachedInjectMethod
        if (existingObj != null && existingMethod != null) {
            return existingObj to existingMethod
        }

        // 1. InputManagerGlobal (Android 14–16 Standard)
        try {
            val imgCls = Class.forName("android.hardware.input.InputManagerGlobal")
            val inst = imgCls.getDeclaredMethod("getInstance").apply { isAccessible = true }.invoke(null)
            if (inst != null) {
                val m = imgCls.getDeclaredMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType)
                    .apply { isAccessible = true }
                cachedInputObj = inst
                cachedInjectMethod = m
                return inst to m
            }
        } catch (_: Throwable) {
        }

        // 2. Direkter Binder-Dienst IInputManager über ServiceManager
        try {
            val smCls = Class.forName("android.os.ServiceManager")
            val binder = smCls.getDeclaredMethod("getService", String::class.java).invoke(null, "input")
            if (binder != null) {
                val stubCls = Class.forName("android.hardware.input.IInputManager\\$Stub")
                val iim = stubCls.getDeclaredMethod("asInterface", android.os.IBinder::class.java).invoke(null, binder)
                if (iim != null) {
                    val m = iim.javaClass.getMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType)
                    cachedInputObj = iim
                    cachedInjectMethod = m
                    return iim to m
                }
            }
        } catch (_: Throwable) {
        }

        // 3. Klassischer InputManager Fallback
        try {
            val imCls = Class.forName("android.hardware.input.InputManager")
            val inst = imCls.getDeclaredMethod("getInstance").apply { isAccessible = true }.invoke(null)
            if (inst != null) {
                val m = imCls.getDeclaredMethod("injectInputEvent", InputEvent::class.java, Int::class.javaPrimitiveType)
                    .apply { isAccessible = true }
                cachedInputObj = inst
                cachedInjectMethod = m
                return inst to m
            }
        } catch (_: Throwable) {
        }
        return null
    }

    private fun injectInputEvent(event: InputEvent): Boolean {
        return try {
            val (inst, method) = resolveInputInjector() ?: return false
            (method.invoke(inst, event, 0) as? Boolean) == true
        } catch (_: Throwable) {
            false
        }
    }

    private fun getDisplayIds(): IntArray {
        return try {
            val dmgCls = Class.forName("android.hardware.display.DisplayManagerGlobal")
            val dmg = dmgCls.getMethod("getInstance").invoke(null)
            (dmgCls.getMethod("getDisplayIds").invoke(dmg) as? IntArray) ?: IntArray(0)
        } catch (_: Throwable) {
            IntArray(0)
        }
    }

    private fun waitForSecondaryDisplay(timeoutMs: Long): Int {
        val deadline = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < deadline) {
            val ids = getDisplayIds().filter { it != Display.DEFAULT_DISPLAY }
            if (ids.isNotEmpty()) return ids.last()
            Thread.sleep(150L)
        }
        return -1
    }

    private fun waitForSecondaryDisplayAfter(oldDisplayId: Int, timeoutMs: Long): Int {
        val deadline = SystemClock.uptimeMillis() + timeoutMs
        while (SystemClock.uptimeMillis() < deadline) {
            val ids = getDisplayIds().filter { it != Display.DEFAULT_DISPLAY && it != oldDisplayId }
            if (ids.isNotEmpty()) return ids.last()
            Thread.sleep(120L)
        }
        val fallback = getDisplayIds().filter { it != Display.DEFAULT_DISPLAY }
        return fallback.lastOrNull() ?: oldDisplayId
    }

    private fun execCmd(cmd: String) {
        try {
            val p = ProcessBuilder("sh", "-c", cmd).start()
            p.waitFor()
        } catch (_: Throwable) {
        }
    }

    private fun sendH264Frame(flags: Int, ptsUs: Long, bytes: ByteArray) {
        framesSent.set(true)
        synchronized(writeLock) {
            val out = outStream ?: return
            out.writeByte(FRAME_H264)
            out.writeByte(flags)
            out.writeByte(${codecId})
            out.writeLong(ptsUs)
            out.writeInt(bytes.size)
            out.write(bytes)
            out.flush()
        }
    }

    private fun sendJpegFrame(ptsUs: Long, bytes: ByteArray) {
        framesSent.set(true)
        synchronized(writeLock) {
            val out = outStream ?: return
            out.writeByte(FRAME_JPEG)
            out.writeLong(ptsUs)
            out.writeInt(bytes.size)
            out.write(bytes)
            out.flush()
        }
    }

    private fun sendStatus(msg: String) {
        println(msg)
        synchronized(writeLock) {
            val out = outStream ?: return
            try {
                val bytes = msg.toByteArray(Charsets.UTF_8)
                out.writeByte(FRAME_STATUS)
                out.writeInt(bytes.size)
                out.write(bytes)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    private fun cleanup() {
        running.set(false)
        captureGen.incrementAndGet()
        releaseCaptureResources()
        try {
            reusableBitmap?.recycle()
            reusableBitmap = null
        } catch (_: Throwable) {
        }
        if (createdOverlayDisplay) {
            createdOverlayDisplay = false
            execCmd("settings put global overlay_display_devices none")
        }
    }
}
`,
    },
  ];
}
