package dev.ultimatedisplay.receiver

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
    private var activeHostPort by mutableStateOf(8764)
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
        return ResolutionPreset("Exakt Tablet (${w}×${h})", w, h, dpi, br)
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
            "v${info.versionName} (Build ${info.longVersionCode})"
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
                                        text = "Gewählt: ${selectedWidth}×${selectedHeight} @ ${selectedDpi} DPI · ${selectedBitrate} Mbit/s",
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
                                        Text("${host.name} verbinden (${host.ip}:${host.port})")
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
                                onClick = { connectToHost(manualIp.trim(), 8764) },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Per WLAN verbinden (Port 8764)")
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
                                    Text("${selectedWidth}×${selectedHeight}")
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
        // Falls aus Versehen der Browser-Port (8765) eingegeben wurde -> automatisch nativen Port (8764) nutzen
        val finalPort = when {
            parsedPort == null || parsedPort <= 0 -> defaultPort
            parsedPort == 8765 -> 8764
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
