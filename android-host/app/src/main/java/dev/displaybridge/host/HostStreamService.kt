package dev.displaybridge.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.IBinder

class HostStreamService : Service(), RemoteInputCallback {

    private var displayEngine: VirtualDisplayEngine? = null
    private var touchInjector: TouchInjector? = null

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()

        val engine = VirtualDisplayEngine(this)
        val displayId = engine.start()
        displayEngine = engine

        touchInjector = TouchInjector(
            displayWidth = 2400,
            displayHeight = 1714,
            displayIdProvider = { engine.secondaryDisplayId }
        )

        // Startet Rust LAN-Server (Native Port 8764 + Browser HTTP/WS Port 8765)
        NativeBridge.startHostEngine(
            nativePort = 8764,
            wsPort = 8765,
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
        )

        // Falls bereits per USB-C AOA mit OnePlus Pad 3 verbunden, FD direkt an Rust übergeben
        attachUsbAccessoryIfPresent()
    }

    private fun attachUsbAccessoryIfPresent() {
        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        val accessory: UsbAccessory = usbManager.accessoryList?.firstOrNull() ?: return
        if (usbManager.hasPermission(accessory)) {
            val pfd = usbManager.openAccessory(accessory) ?: return
            // detachFd() übergibt den Besitz des File-Descriptors direkt an Rust (Zero-Copy I/O)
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
        touchInjector?.handleRemoteTouch(action, pointerId, toolType, normX, normY, pressure)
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

    override fun onDestroy() {
        displayEngine?.stop()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun startForegroundNotification() {
        val channelId = "displaybridge_stream"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "Zweitbildschirm-Streaming", NotificationManager.IMPORTANCE_LOW)
        )
        val notif = Notification.Builder(this, channelId)
            .setContentTitle("DisplayBridge aktiv")
            .setContentText("Zweitbildschirm (2400×1714 @ 120 Hz) über USB-C & LAN:8765")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .build()
        startForeground(101, notif)
    }
}
