package dev.ultimatedisplay.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.IBinder
import java.net.Inet4Address
import java.net.NetworkInterface

class HostStreamService : Service(), RemoteInputCallback {

    private var displayEngine: VirtualDisplayEngine? = null
    private var touchInjector: TouchInjector? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()

        // WICHTIG: Rust-Hub ZUERST starten, damit der allererste SPS/PPS-Header nie verworfen wird!
        NativeBridge.startHostEngine(
            nativePort = 8764,
            wsPort = 8765,
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
        )

        val engine = VirtualDisplayEngine(this)
        val displayId = engine.start()
        displayEngine = engine
        activeEngine = engine
        activeDisplayId = displayId
        isRunning = true

        touchInjector = TouchInjector(
            displayWidth = 1920,
            displayHeight = 1200,
            displayIdProvider = { engine.secondaryDisplayId }
        )

        attachUsbAccessoryIfPresent()
    }

    private fun attachUsbAccessoryIfPresent() {
        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        val accessory: UsbAccessory = usbManager.accessoryList?.firstOrNull() ?: return
        if (usbManager.hasPermission(accessory)) {
            val pfd = usbManager.openAccessory(accessory) ?: return
            NativeBridge.attachUsbFd(pfd.detachFd())
        }
    }

    override fun onRemoteTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    ) {
        if (SecondaryTouchAccessibilityService.isEnabled) {
            touchInjector?.handleRemoteTouch(action, pointerId, toolType, normX, normY, pressure)
        } else {
            // Direkt-Touch im eigenen Desktop-Launcher ohne Bedienungshilfen!
            onPresentationTouch?.invoke(action, normX, normY)
        }
    }

    override fun onRemoteNav(navCommand: Int) {
        val svc = SecondaryTouchAccessibilityService.instance ?: return
        when (navCommand) {
            1 -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_BACK)
            2 -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_HOME)
            3 -> svc.performGlobalAction(android.accessibilityservice.AccessibilityService.GLOBAL_ACTION_RECENTS)
        }
    }

    override fun onRequestKeyframe() {
        displayEngine?.requestSyncFrame()
    }

    override fun onSetJpegMode(enabled: Boolean) {
        displayEngine?.setJpegMode(enabled)
    }

    override fun onDestroy() {
        isRunning = false
        activeDisplayId = -1
        activeEngine = null
        displayEngine?.stop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundNotification() {
        val channelId = "ultimatedisplay_stream"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "Zweitbildschirm-Streaming", NotificationManager.IMPORTANCE_LOW)
        )
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("UltimateDisplay aktiv")
            .setContentText("Browser: http://${findLanIpAddress()}:8765")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .build()
        startForeground(101, notif)
    }

    companion object {
        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var activeDisplayId: Int = -1

        @Volatile
        var activeEngine: VirtualDisplayEngine? = null

        @Volatile
        var onPresentationTouch: ((action: Int, normX: Int, normY: Int) -> Unit)? = null

        fun findLanIpAddress(): String {
            return try {
                val interfaces = NetworkInterface.getNetworkInterfaces() ?: return "192.168.x.x"
                for (iface in interfaces.toList()) {
                    if (!iface.isUp || iface.isLoopback) continue
                    for (addr in iface.inetAddresses.toList()) {
                        if (addr is Inet4Address && !addr.isLoopbackAddress) {
                            return addr.hostAddress ?: continue
                        }
                    }
                }
                "192.168.x.x"
            } catch (_: Throwable) {
                "192.168.x.x"
            }
        }
    }
}
