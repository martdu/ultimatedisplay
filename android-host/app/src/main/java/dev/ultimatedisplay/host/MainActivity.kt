package dev.ultimatedisplay.host

import android.app.ActivityOptions
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.MotionEvent
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay

class MainActivity : ComponentActivity() {
    private var activePresentation: SecondaryDesktopPresentation? = null
    private var presentedDisplayId: Int = -1
    private var presentationStatus by mutableStateOf("Bereit")
    private var touchDownTimeMs: Long = 0L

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

        HostStreamService.onPresentationTouch = { action, normX, normY ->
            runOnUiThread {
                dispatchDirectPresentationTouch(action, normX, normY)
            }
        }

        setContent {
            var running by remember { mutableStateOf(HostStreamService.isRunning) }
            var displayId by remember { mutableStateOf(HostStreamService.activeDisplayId) }
            var sentFrames by remember { mutableStateOf(0L) }
            var jpegFrames by remember { mutableStateOf(0L) }
            var isJpegMode by remember { mutableStateOf(false) }
            var engineError by remember { mutableStateOf("") }
            var touchEnabled by remember { mutableStateOf(SecondaryTouchAccessibilityService.isEnabled) }
            val localIp = remember { HostStreamService.findLanIpAddress() }

            LaunchedEffect(Unit) {
                while (true) {
                    running = HostStreamService.isRunning
                    displayId = HostStreamService.activeDisplayId
                    val engine = HostStreamService.activeEngine
                    sentFrames = engine?.sentFrames?.get() ?: 0L
                    jpegFrames = engine?.jpegFrames?.get() ?: 0L
                    isJpegMode = engine?.isJpegMode ?: false
                    engineError = engine?.lastError ?: ""
                    touchEnabled = SecondaryTouchAccessibilityService.isEnabled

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
                                    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                                    Text(
                                        text = "Display #$displayId · $sentFrames Frames ($jpegFrames JPEG) · Modus: " +
                                            if (isJpegMode) "HTTP-Browser (JPEG)" else "Hardware H264",
                                        style = MaterialTheme.typography.bodySmall
                                    )
                                    Text(
                                        text = "Zweitbildschirm: $presentationStatus",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.secondary
                                    )
                                    if (engineError.isNotBlank()) {
                                        Text(
                                            text = "Hinweis: $engineError",
                                            style = MaterialTheme.typography.bodySmall,
                                            color = MaterialTheme.colorScheme.error
                                        )
                                    }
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
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                OutlinedButton(
                                    onClick = {
                                        val secDisplay = HostStreamService.activeEngine?.display
                                        if (secDisplay != null) {
                                            showPresentationOnDisplay(secDisplay, "http://$localIp:8765")
                                        }
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text("Desktop neu laden")
                                }
                                OutlinedButton(
                                    onClick = {
                                        HostStreamService.activeEngine?.setJpegMode(true)
                                    },
                                    modifier = Modifier.weight(1f)
                                ) {
                                    Text("Browser-JPEG aktivieren")
                                }
                            }
                        }

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = if (touchEnabled)
                                        "Touch-Steuerung (alle Apps): Aktiv"
                                    else
                                        "Touch-Steuerung freischalten (falls ausgegraut)",
                                    style = MaterialTheme.typography.titleSmall
                                )
                                Text(
                                    text = "Im eigenen Desktop-Launcher klappt Touch sofort. Für alle anderen Apps blockiert Android bei Sideload-APKs erst die Bedienungshilfen:",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                OutlinedButton(
                                    onClick = {
                                        val intent = Intent(
                                            Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                                            Uri.parse("package:$packageName")
                                        )
                                        startActivity(intent)
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("1. App-Info öffnen (oben rechts ⋮ → Eingeschränkte Einstellungen)")
                                }
                                OutlinedButton(
                                    onClick = {
                                        startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text(
                                        if (touchEnabled)
                                            "2. Bedienungshilfen öffnen (aktiv)"
                                        else
                                            "2. Bedienungshilfen öffnen & UltimateDisplay aktivieren"
                                    )
                                }
                            }
                        }

                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(
                                modifier = Modifier.padding(16.dp),
                                verticalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Text(
                                    text = "Apps auf dem Zweitbildschirm starten",
                                    style = MaterialTheme.typography.titleSmall
                                )
                                Text(
                                    text = "Tippe im Browser auf eine App im UltimateDisplay-Desktop. Damit Android beliebige Apps auf Display #2 erlaubt, in den Entwickleroptionen „Aktivitäten auf sekundärem Display erlauben“ einschalten:",
                                    style = MaterialTheme.typography.bodySmall
                                )
                                OutlinedButton(
                                    onClick = {
                                        try {
                                            startActivity(Intent(Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS))
                                        } catch (_: Throwable) {
                                            startActivity(Intent(Settings.ACTION_SETTINGS))
                                        }
                                    },
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Text("Entwickleroptionen öffnen")
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    private fun dispatchDirectPresentationTouch(action: Int, normX: Int, normY: Int) {
        val decorView = activePresentation?.window?.decorView ?: return
        val w = decorView.width.toFloat()
        val h = decorView.height.toFloat()
        if (w <= 0f || h <= 0f) return

        val x = (normX / 65535f) * w
        val y = (normY / 65535f) * h
        val now = SystemClock.uptimeMillis()
        val motionAction = when (action) {
            0 -> {
                touchDownTimeMs = now
                MotionEvent.ACTION_DOWN
            }
            1 -> MotionEvent.ACTION_MOVE
            2 -> MotionEvent.ACTION_UP
            else -> MotionEvent.ACTION_CANCEL
        }
        val ev = MotionEvent.obtain(touchDownTimeMs, now, motionAction, x, y, 0)
        try {
            decorView.dispatchTouchEvent(ev)
        } finally {
            ev.recycle()
        }
    }

    private fun showPresentationOnDisplay(display: android.view.Display, lanUrl: String) {
        dismissPresentation()
        try {
            val pres = SecondaryDesktopPresentation(this, display, lanUrl)
            pres.show()
            activePresentation = pres
            presentedDisplayId = display.displayId
            presentationStatus = "Desktop-Launcher aktiv (Display #${display.displayId})"
        } catch (e: Throwable) {
            presentationStatus = "Fallback-Activity (${e.javaClass.simpleName})"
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
        HostStreamService.onPresentationTouch = null
        dismissPresentation()
        super.onDestroy()
    }
}
