package dev.ultimatedisplay.receiver

import android.content.Context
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

data class DiscoveredHost(val name: String, val ip: String, val port: Int)

class ReceiverActivity : ComponentActivity(), ReceiverStreamCallback {

    private var decoderSurface: HardwareDecoderSurface? = null
    private lateinit var aoaManager: UsbHostAoaManager
    private var nsdManager: NsdManager? = null
    private var discoveryListener: NsdManager.DiscoveryListener? = null

    private val discoveredHosts = mutableStateListOf<DiscoveredHost>()
    private var activeHostIp by mutableStateOf<String?>(null)
    private var statusMessage by mutableStateOf("Suche Pixel-Host im lokalen WLAN…")

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val versionLabel = try {
            val info = packageManager.getPackageInfo(packageName, 0)
            "v${info.versionName} (Build ${info.longVersionCode})"
        } catch (_: Throwable) {
            "v1.3.0"
        }

        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        aoaManager = UsbHostAoaManager(usbManager)
        tryConnectAttachedPhone(usbManager)
        startMdnsDiscovery()

        setContent {
            var manualIp by remember { mutableStateOf("192.168.178.42") }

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
                                    view.holder.addCallback(object : SurfaceHolder.Callback {
                                        override fun surfaceCreated(holder: SurfaceHolder) {
                                            decoderSurface = HardwareDecoderSurface(holder.surface).also { it.start() }
                                            ReceiverNativeBridge.startLanClient(
                                                connectedIp,
                                                8764,
                                                this@ReceiverActivity
                                            )
                                        }

                                        override fun surfaceChanged(
                                            holder: SurfaceHolder,
                                            format: Int,
                                            width: Int,
                                            height: Int
                                        ) = Unit

                                        override fun surfaceDestroyed(holder: SurfaceHolder) {
                                            ReceiverNativeBridge.stopReceiver()
                                            decoderSurface?.stop()
                                            decoderSurface = null
                                        }
                                    })
                                }
                            }
                        )

                        // Dezente Navigations- & Trennleiste oben rechts (mit Safe-Area für Cutout)
                        Row(
                            modifier = Modifier
                                .align(Alignment.TopEnd)
                                .safeDrawingPadding()
                                .padding(12.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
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
                    }
                }
            }
        }
    }

    private fun connectToHost(ip: String, @Suppress("UNUSED_PARAMETER") port: Int) {
        if (ip.isBlank()) return
        enableImmersiveFullscreen()
        statusMessage = "Verbinde mit $ip…"
        activeHostIp = ip
    }

    private fun disconnect() {
        ReceiverNativeBridge.stopReceiver()
        decoderSurface?.stop()
        decoderSurface = null
        activeHostIp = null
        statusMessage = "Verbindung getrennt."
    }

    override fun onVideoFrame(
        data: ByteArray,
        length: Int,
        ptsUs: Long,
        isKeyframe: Boolean,
        isCsd: Boolean
    ) {
        decoderSurface?.feedNalUnit(data, length, ptsUs, isKeyframe, isCsd)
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
