package dev.ultimatedisplay.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import java.net.Inet4Address
import java.net.NetworkInterface

class HostStreamService : Service(), RemoteInputCallback {

    private var displayEngine: VirtualDisplayEngine? = null
    private var touchInjector: TouchInjector? = null
    private var presentation: SecondaryDesktopPresentation? = null
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun onCreate() {
        super.onCreate()
        startForegroundNotification()

        val engine = VirtualDisplayEngine(this)
        val displayId = engine.start()
        displayEngine = engine
        activeDisplayId = displayId
        isRunning = true

        touchInjector = TouchInjector(
            displayWidth = 1920,
            displayHeight = 1200,
            displayIdProvider = { engine.secondaryDisplayId }
        )

        val lanUrl = "http://${findLanIpAddress()}:8765"
        engine.display?.let { secondaryDisplay ->
            mainHandler.post {
                presentation = SecondaryDesktopPresentation(this, secondaryDisplay, lanUrl).apply {
                    show()
                }
            }
        }

        NativeBridge.startHostEngine(
            nativePort = 8764,
            wsPort = 8765,
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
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
        isRunning = false
        activeDisplayId = -1
        mainHandler.post {
            presentation?.dismiss()
            presentation = null
        }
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
