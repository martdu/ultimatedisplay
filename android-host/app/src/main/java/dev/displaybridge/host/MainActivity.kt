package dev.displaybridge.host

import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import java.net.Inet4Address
import java.net.NetworkInterface

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val localIp = findLanIpAddress()

        setContent {
            var running by remember { mutableStateOf(false) }

            MaterialTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier
                            .fillMaxSize()
                            .padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp)
                    ) {
                        Text(
                            text = "DisplayBridge Host",
                            style = MaterialTheme.typography.headlineMedium
                        )
                        Text(
                            text = "Zweitbildschirm: 2400×1714 @ 120 Hz (HEVC)",
                            style = MaterialTheme.typography.bodyMedium
                        )
                        Text(
                            text = "Browser-Zugriff im WLAN: http://$localIp:8765",
                            style = MaterialTheme.typography.bodyMedium
                        )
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
                    }
                }
            }
        }
    }

    private fun findLanIpAddress(): String {
        val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "192.168.x.x"
        for (iface in interfaces.toList()) {
            if (!iface.isUp || iface.isLoopback) continue
            for (addr in iface.inetAddresses.toList()) {
                if (addr is Inet4Address && !addr.isLoopbackAddress) {
                    return addr.hostAddress ?: continue
                }
            }
        }
        return "192.168.x.x"
    }
}
