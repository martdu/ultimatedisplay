package dev.ultimatedisplay.receiver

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
        private const val ACTION_USB_PERMISSION = "dev.ultimatedisplay.receiver.USB_HOST_PERMISSION"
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
    private var activeHostPort by mutableStateOf(8764)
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
        return ResolutionPreset("Exakt Tablet (${w}×${h})", w, h, dpi, br)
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
            "v${info.versionName} (Build ${info.longVersionCode})"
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
                                        onClick = { connectToLanHost(host.ip, host.port) },
                                        modifier = Modifier.fillMaxWidth()
                                    ) {
                                        Text("${host.name} per WLAN verbinden (${host.ip}:${host.port})")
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
                                onClick = { connectToLanHost(manualIp.trim(), 8764) },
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
                                                usbCableState != UsbCableState.NONE -> "Aktiv: WLAN (${activeHostIp ?: ""}) · USB-C bereit"
                                                else -> "Aktiv: WLAN (${activeHostIp ?: ""}) · kein Kabel"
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
                                                text = "Auflösung: ${selectedWidth}×${selectedHeight}",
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
            parsedPort == 8765 -> 8764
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
