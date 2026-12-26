package dev.ultimatedisplay.host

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

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        setContent {
            var running by remember { mutableStateOf(HostStreamService.isRunning) }
            var touchEnabled by remember { mutableStateOf(SecondaryTouchAccessibilityService.isEnabled) }
            val localIp = remember { HostStreamService.findLanIpAddress() }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text(
                            text = "UltimateDisplay Host",
                            style = MaterialTheme.typography.headlineMedium
                        )
                        Text(
                            text = "Profil: 1920×1200 @ 60 Hz (H264)",
                            style = MaterialTheme.typography.bodyMedium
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
                            }
                        }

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
                            Text(if (running) "Zweitbildschirm stoppen" else "Zweitbildschirm starten")
                        }

                        OutlinedButton(
                            onClick = {
                                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                                touchEnabled = SecondaryTouchAccessibilityService.isEnabled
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
}
