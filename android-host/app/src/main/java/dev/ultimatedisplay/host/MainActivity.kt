package dev.ultimatedisplay.host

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
                    .putString("last_crash", "${throwable.javaClass.simpleName}: ${throwable.message}")
                    .commit()
            } catch (_: Throwable) {
            }
            prevHandler?.uncaughtException(thread, throwable)
        }

        val lastCrash = getSharedPreferences("ud_crash", MODE_PRIVATE)
            .getString("last_crash", "") ?: ""

        val versionLabel = try {
            val info = packageManager.getPackageInfo(packageName, 0)
            "v${info.versionName} (Build ${info.longVersionCode})"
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
                mutableStateOf("${HostStreamService.activeWidth}×${HostStreamService.activeHeight} (${HostStreamService.activeDpi} DPI)")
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
                    activeResText = "${HostStreamService.activeWidth}×${HostStreamService.activeHeight} (${HostStreamService.activeDpi} DPI)"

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
                                    text = "Browser: http://$localIp:8765  ·  App: $localIp:8764",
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
                                            if (wantsJpeg) "Full-Res JPEG" else "Hardware H264",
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
                                                    "Fehler: ${e?.javaClass?.simpleName}: ${e?.message}"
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
