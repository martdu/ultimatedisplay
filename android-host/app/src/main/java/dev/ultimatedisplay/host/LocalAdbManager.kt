package dev.ultimatedisplay.host

import android.content.Context
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import io.github.muntashirakon.adb.AbsAdbConnectionManager
import io.github.muntashirakon.adb.AdbStream
import org.bouncycastle.asn1.x500.X500Name
import org.bouncycastle.cert.jcajce.JcaX509CertificateConverter
import org.bouncycastle.cert.jcajce.JcaX509v3CertificateBuilder
import org.bouncycastle.operator.jcajce.JcaContentSignerBuilder
import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.math.BigInteger
import java.security.KeyFactory
import java.security.KeyPairGenerator
import java.security.PrivateKey
import java.security.SecureRandom
import java.security.cert.Certificate
import java.security.cert.CertificateFactory
import java.security.spec.PKCS8EncodedKeySpec
import java.util.Date
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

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

        val now = System.currentTimeMillis()
        val notBefore = Date(now - 86_400_000L)
        val notAfter = Date(now + 10L * 365L * 86_400_000L)
        val subject = X500Name("CN=UltimateDisplay")
        val serial = BigInteger(64, SecureRandom()).abs()

        val certBuilder = JcaX509v3CertificateBuilder(
            subject,
            serial,
            notBefore,
            notAfter,
            subject,
            pair.public
        )
        val signer = JcaContentSignerBuilder("SHA256withRSA").build(pair.private)
        val cert = JcaX509CertificateConverter().getCertificate(certBuilder.build(signer))

        privateKeyFile.writeBytes(pair.private.encoded)
        certFile.writeBytes(cert.encoded)
        return pair.private to cert
    }

    fun hasPairedBefore(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean(KEY_PAIRED, false)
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
            val cmd = "CLASSPATH=\"$apkPath\" app_process / dev.ultimatedisplay.host.ShellDesktopDaemon $width $height $dpi $ipcPort"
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
