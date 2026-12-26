package dev.ultimatedisplay.host

import android.app.ActivityOptions
import android.content.Intent
import android.os.Bundle
import android.provider.Settings
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private var activePresentation: SecondaryDesktopPresentation? = null
    private var presentedDisplayId: Int = -1

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            var running by remember { mutableStateOf(HostStreamService.isRunning) }
            var displayId by remember { mutableStateOf(HostStreamService.activeDisplayId) }
            var sentFrames by remember { mutableStateOf(0L) }
            var isJpegMode by remember { mutableStateOf(false) }
            var touchEnabled by remember { mutableStateOf(SecondaryTouchAccessibilityService.isEnabled) }
            val localIp = remember { HostStreamService.findLanIpAddress() }

            LaunchedEffect(Unit) {
                while (true) {
                    running = HostStreamService.isRunning
                    displayId = HostStreamService.activeDisplayId
                    val engine = HostStreamService.activeEngine
                    sentFrames = engine?.sentFrames?.get() ?: 0L
                    isJpegMode = engine?.isJpegMode ?: false
                    touchEnabled = SecondaryTouchAccessibilityService.isEnabled

                    // Garantiert sofortiges Bild auf Display #2 via Activity-Presentation
                    val secDisplay = engine?.display
                    if (running && secDisplay != null && presentedDisplayId != secDisplay.displayId) {
                        showPresentationOnDisplay(secDisplay, "http://$localIp:8765")
                    } else if (!running && activePresentation != null) {
                        dismissPresentation()
                    }
                    delay(400L)
                }
            }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(14.dp)
                    ) {
                        Text(
                            text = "UltimateDisplay Host",
                            style = MaterialTheme.typography.headlineMedium
                        )

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    text = "Browser im WLAN öffnen:",
                                    style = MaterialTheme.typography.labelLarge
                                )
                                Text(
                                    text = "http://$localIp:8765",
                                    style = MaterialTheme.typography.titleMedium
                                )
                                Text(
                                    text = "Tablet-App (LAN): $localIp:8764",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                if (running) {
                                    Text(
                                        text = "Display #$displayId · $sentFrames Frames gesendet · Modus: " +
                                            if (isJpegMode) "HTTP-Browser (JPEG)" else "Hardware H264",
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                }
                            }
                        }

                        Button(
                            onClick = {
                                val intent = Intent(this@MainActivity, HostStreamService::class.java)
                                if (!running) {
                                    dismissPresentation()
                                    startForegroundService(intent)
                                    running = true
                                } else {
                                    dismissPresentation()
                                    stopService(intent)
                                    running = false
                                }
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(if (running) "Zweitbildschirm stoppen" else "Zweitbildschirm starten")
                        }

                        if (running && displayId > 0) {
                            OutlinedButton(
                                onClick = {
                                    val secDisplay = HostStreamService.activeEngine?.display
                                    if (secDisplay != null) {
                                        showPresentationOnDisplay(secDisplay, "http://$localIp:8765")
                                    }
                                },
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text("Zweitbildschirm neu zeichnen (Display #$displayId)")
                            }
                        }

                        OutlinedButton(
                            onClick = {
                                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                            },
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Text(
                                if (touchEnabled)
                                    "Touch-Steuerung aktiv (Bedienungshilfen)"
                                else
                                    "Touch-Steuerung in Bedienungshilfen aktivieren"
                            )
                        }
                    }
                }
            }
        }
    }

    private fun showPresentationOnDisplay(display: android.view.Display, lanUrl: String) {
        dismissPresentation()
        try {
            val pres = SecondaryDesktopPresentation(this, display, lanUrl)
            pres.show()
            activePresentation = pres
            presentedDisplayId = display.displayId
        } catch (_: Throwable) {
            // Fallback auf eigenständige Activity
            openDesktopActivity(display.displayId, lanUrl)
        }
    }

    private fun dismissPresentation() {
        try {
            activePresentation?.dismiss()
        } catch (_: Throwable) {
            // ignore
        } finally {
            activePresentation = null
            presentedDisplayId = -1
        }
    }

    private fun openDesktopActivity(displayId: Int, lanUrl: String) {
        val intent = Intent(this, SecondaryDesktopActivity::class.java).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_MULTIPLE_TASK)
            putExtra("lan_url", lanUrl)
            putExtra("display_id", displayId)
        }
        try {
            val opts = ActivityOptions.makeBasic().setLaunchDisplayId(displayId)
            startActivity(intent, opts.toBundle())
        } catch (_: Throwable) {
            // ignore
        }
    }

    override fun onDestroy() {
        dismissPresentation()
        super.onDestroy()
    }
}
