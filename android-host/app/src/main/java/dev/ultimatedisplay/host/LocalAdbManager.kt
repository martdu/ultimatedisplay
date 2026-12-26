package dev.ultimatedisplay.host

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
            val cmd = "CLASSPATH=\"$apkPath\" app_process / dev.ultimatedisplay.host.ShellDesktopDaemon $width $height $dpi $ipcPort $overlayArg"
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
