package dev.ultimatedisplay.host

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.IBinder
import androidx.core.content.ContextCompat
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.DataInputStream
import java.io.DataOutputStream
import java.net.Inet4Address
import java.net.InetAddress
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.nio.ByteBuffer
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicLong

class HostStreamService : Service(), RemoteInputCallback {

    private var ipcServerSocket: ServerSocket? = null
    private var daemonSocket: Socket? = null
    private var daemonCmdOut: DataOutputStream? = null
    private val daemonWriteLock = Any()
    private val serviceRunning = AtomicBoolean(false)
    private var usbReceiverRegistered = false
    private var hostUsbBridge: HostUsbHostBridge? = null
    private val usbHandshakeInProgress = AtomicBoolean(false)

    private val usbReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            when (intent.action) {
                ACTION_USB_PERMISSION,
                UsbManager.ACTION_USB_ACCESSORY_ATTACHED,
                UsbManager.ACTION_USB_DEVICE_ATTACHED -> {
                    attachUsbAccessoryIfPresent()
                }
                UsbManager.ACTION_USB_ACCESSORY_DETACHED,
                UsbManager.ACTION_USB_DEVICE_DETACHED -> {
                    val usbMgr = getSystemService(USB_SERVICE) as UsbManager
                    val stillHasAcc = usbMgr.accessoryList?.isNotEmpty() == true
                    val stillHasAoa = hostUsbBridge?.findAoaDevice() != null
                    if (!stillHasAcc && !stillHasAoa) {
                        hostUsbBridge?.stop()
                        usbAttached = false
                        updateForegroundNotification()
                    }
                }
            }
        }
    }

    override fun onCreate() {
        super.onCreate()
        serviceRunning.set(true)
        isRunning = true
        activeInstance = this
        daemonConnected = false
        lanClientCount = 0
        webClientCount = 0
        desktopStatus = "Starte Streaming-Hub…"
        sentFrames.set(0)
        jpegFrames.set(0)
        startForegroundNotification()

        // 1. Rust-Hub ZUERST starten (LAN :8764, Browser :8765, USB-C AOA v2)
        NativeBridge.startHostEngine(
            nativePort = 8764,
            wsPort = 8765,
            deviceName = Build.MODEL ?: "Pixel-9a",
            callback = this
        )

        // 2. Dual-Role USB-C AOA v2 (sowohl Pixel=Host „Dieses Gerät“ als auch Pixel=Accessory!)
        val usbMgr = getSystemService(USB_SERVICE) as UsbManager
        hostUsbBridge = HostUsbHostBridge(usbMgr)
        val filter = IntentFilter().apply {
            addAction(ACTION_USB_PERMISSION)
            addAction(UsbManager.ACTION_USB_ACCESSORY_ATTACHED)
            addAction(UsbManager.ACTION_USB_ACCESSORY_DETACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_ATTACHED)
            addAction(UsbManager.ACTION_USB_DEVICE_DETACHED)
        }
        ContextCompat.registerReceiver(this, usbReceiver, filter, ContextCompat.RECEIVER_EXPORTED)
        usbReceiverRegistered = true
        attachUsbAccessoryIfPresent()

        // 3. Loopback-IPC-Server (127.0.0.1:18765) für den echten Android-Desktop-Daemon
        startLoopbackIpcServer()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_TOGGLE_OVERLAY -> {
                val nextVisible = !overlayVisible
                setOverlayVisibleInternal(nextVisible)
                return START_STICKY
            }
            ACTION_ATTACH_USB -> {
                attachUsbAccessoryIfPresent()
                return START_STICKY
            }
        }

        val manualPort = intent?.getIntExtra("manual_connect_port", -1)?.takeIf { it > 0 }
        val startW = intent?.getIntExtra("width", activeWidth)?.takeIf { it >= 800 } ?: activeWidth
        val startH = intent?.getIntExtra("height", activeHeight)?.takeIf { it >= 600 } ?: activeHeight
        val startDpi = intent?.getIntExtra("dpi", activeDpi)?.takeIf { it >= 120 } ?: activeDpi
        activeWidth = startW
        activeHeight = startH
        activeDpi = startDpi

        Thread({
            try {
                val adb = LocalAdbManager.getInstance(applicationContext)
                val res = adb.launchShellDesktopDaemon(
                    context = applicationContext,
                    width = startW,
                    height = startH,
                    dpi = startDpi,
                    ipcPort = IPC_PORT,
                    showOverlay = overlayVisible,
                    manualConnectPort = manualPort
                ) { line ->
                    desktopStatus = line
                }
                if (res.isFailure) {
                    desktopStatus = "Fehler: ${res.exceptionOrNull()?.message ?: "WLAN-Debugging nicht verbunden"}"
                }
            } catch (t: Throwable) {
                desktopStatus = "Startfehler: ${t.javaClass.simpleName}: ${t.message}"
            }
        }, "ud-daemon-launcher").start()
        return START_STICKY
    }

    private fun startLoopbackIpcServer() {
        Thread({
            try {
                val ss = ServerSocket(IPC_PORT, 4, InetAddress.getByName("127.0.0.1"))
                ipcServerSocket = ss
                while (serviceRunning.get()) {
                    val client = ss.accept()
                    client.tcpNoDelay = true
                    try {
                        client.receiveBufferSize = 512 * 1024
                    } catch (_: Throwable) {
                    }
                    handleDaemonConnection(client)
                }
            } catch (_: Throwable) {
            }
        }, "ud-ipc-accept").apply { isDaemon = true; start() }
    }

    private fun handleDaemonConnection(socket: Socket) {
        try {
            daemonSocket?.close()
        } catch (_: Throwable) {
        }
        daemonSocket = socket
        daemonCmdOut = DataOutputStream(BufferedOutputStream(socket.getOutputStream(), 8192))
        daemonConnected = true
        activeInstance = this

        // Falls Browser/Client bereits Modus oder Auflösung angefordert hat, sofort an den Daemon senden
        if (wantsJpegMode) {
            sendDaemonSetJpeg(true)
        }
        if (hasPendingReconfig) {
            hasPendingReconfig = false
            sendDaemonReconfig(activeWidth, activeHeight, activeDpi, activeFps, activeQuality, activeBitrateMbps)
        }

        val inStream = DataInputStream(BufferedInputStream(socket.getInputStream(), 512 * 1024))
        var directBuf = ByteBuffer.allocateDirect(1024 * 1024)

        try {
            while (serviceRunning.get()) {
                val frameType = inStream.readUnsignedByte()
                when (frameType) {
                    ShellDesktopDaemon.FRAME_H264 -> {
                        val flags = inStream.readUnsignedByte()
                        val codecId = inStream.readUnsignedByte()
                        val ptsUs = inStream.readLong()
                        val len = inStream.readInt()
                        if (len <= 0 || len > 16 * 1024 * 1024) break
                        val arr = ByteArray(len)
                        inStream.readFully(arr)
                        if (directBuf.capacity() < len) {
                            directBuf = ByteBuffer.allocateDirect(len)
                        }
                        directBuf.clear()
                        directBuf.put(arr)
                        directBuf.flip()
                        NativeBridge.pushEncodedFrame(
                            directBuffer = directBuf,
                            offset = 0,
                            length = len,
                            ptsUs = ptsUs,
                            isKeyframe = (flags and 1) != 0,
                            isCsd = (flags and 2) != 0,
                            codecId = codecId
                        )
                        sentFrames.incrementAndGet()
                    }
                    ShellDesktopDaemon.FRAME_JPEG -> {
                        val ptsUs = inStream.readLong()
                        val len = inStream.readInt()
                        if (len <= 0 || len > 16 * 1024 * 1024) break
                        val arr = ByteArray(len)
                        inStream.readFully(arr)
                        NativeBridge.pushJpegFrame(arr, ptsUs)
                        sentFrames.incrementAndGet()
                        jpegFrames.incrementAndGet()
                    }
                    ShellDesktopDaemon.FRAME_STATUS -> {
                        val len = inStream.readInt()
                        if (len in 1..4096) {
                            val arr = ByteArray(len)
                            inStream.readFully(arr)
                            desktopStatus = String(arr, Charsets.UTF_8)
                        }
                    }
                }
            }
        } catch (_: Throwable) {
        } finally {
            daemonConnected = false
            synchronized(daemonWriteLock) {
                daemonCmdOut = null
            }
            try {
                socket.close()
            } catch (_: Throwable) {
            }
        }
    }

    internal fun attachUsbAccessoryIfPresent() {
        val usbManager = getSystemService(USB_SERVICE) as UsbManager

        // Rolle A: Tablet ist USB-Host, Smartphone (Pixel 9a) ist USB-Accessory
        val accessory: UsbAccessory? = usbManager.accessoryList?.firstOrNull()
        if (accessory != null) {
            if (usbManager.hasPermission(accessory)) {
                val pfd = usbManager.openAccessory(accessory) ?: return
                NativeBridge.attachUsbFd(pfd.detachFd())
                usbAttached = true
                updateForegroundNotification()
            } else {
                val permIntent = PendingIntent.getBroadcast(
                    this,
                    303,
                    Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                usbManager.requestPermission(accessory, permIntent)
            }
            return
        }

        // Rolle B: Smartphone (Pixel 9a) ist selbst das steuernde USB-Host-Gerät („Dieses Gerät“)
        val bridge = hostUsbBridge ?: return
        val aoaTablet = bridge.findAoaDevice()
        if (aoaTablet != null) {
            if (!usbManager.hasPermission(aoaTablet)) {
                val permIntent = PendingIntent.getBroadcast(
                    this,
                    304,
                    Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                usbManager.requestPermission(aoaTablet, permIntent)
                return
            }
            if (bridge.startBridge(aoaTablet) {
                    usbAttached = false
                    updateForegroundNotification()
                }
            ) {
                usbAttached = true
                updateForegroundNotification()
            }
            return
        }

        val tabletDev = bridge.findSwitchableTablet()
        if (tabletDev != null) {
            if (!usbManager.hasPermission(tabletDev)) {
                val permIntent = PendingIntent.getBroadcast(
                    this,
                    305,
                    Intent(ACTION_USB_PERMISSION).setPackage(packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
                )
                usbManager.requestPermission(tabletDev, permIntent)
                return
            }
            if (usbHandshakeInProgress.compareAndSet(false, true)) {
                Thread({
                    try {
                        if (bridge.switchTabletToAccessoryMode(tabletDev)) {
                            val deadline = System.currentTimeMillis() + 5000L
                            while (serviceRunning.get() && System.currentTimeMillis() < deadline) {
                                Thread.sleep(350L)
                                if (bridge.findAoaDevice() != null) {
                                    attachUsbAccessoryIfPresent()
                                    break
                                }
                            }
                        }
                    } finally {
                        usbHandshakeInProgress.set(false)
                    }
                }, "ud-host-aoa-switch").apply { isDaemon = true; start() }
            }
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
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_TOUCH)
                out.writeInt(action)
                out.writeInt(pointerId)
                out.writeInt(toolType)
                out.writeInt(normX)
                out.writeInt(normY)
                out.writeInt(pressure)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onRemoteNav(navCommand: Int) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_NAV)
                out.writeInt(navCommand)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onRequestKeyframe() {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_KEYFRAME)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onSetJpegMode(enabled: Boolean) {
        wantsJpegMode = enabled
        sendDaemonSetJpeg(enabled)
    }

    override fun onDisplayConfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    ) {
        val cleanW = (((width.coerceIn(800, 3840) + 4) / 8) * 8)
        val cleanH = (((height.coerceIn(600, 2400) + 4) / 8) * 8)
        val cleanDpi = if (dpi in 120..480) dpi else ((cleanW / 1920f) * 210f).toInt().coerceIn(160, 420)
        val cleanFps = fps.coerceIn(30, 120)
        val cleanQ = if (quality in 40..95) quality else activeQuality
        val cleanBr = if (bitrateMbps in 4..50) bitrateMbps else activeBitrateMbps

        activeWidth = cleanW
        activeHeight = cleanH
        activeDpi = cleanDpi
        activeFps = cleanFps
        activeQuality = cleanQ
        activeBitrateMbps = cleanBr

        if (daemonConnected) {
            sendDaemonReconfig(cleanW, cleanH, cleanDpi, cleanFps, cleanQ, cleanBr)
        } else {
            hasPendingReconfig = true
        }
    }

    override fun onTransportStatus(usbActive: Boolean, lanClients: Int, webClients: Int) {
        usbAttached = usbActive
        lanClientCount = lanClients
        webClientCount = webClients
        updateForegroundNotification()
    }

    internal fun setOverlayVisibleInternal(visible: Boolean) {
        overlayVisible = visible
        if (daemonConnected) {
            sendDaemonSetOverlay(visible)
        }
        updateForegroundNotification()
    }

    private fun sendDaemonSetOverlay(visible: Boolean) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_SET_OVERLAY)
                out.writeByte(if (visible) 1 else 0)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    private fun sendDaemonSetJpeg(enabled: Boolean) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_SET_JPEG)
                out.writeByte(if (enabled) 1 else 0)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    private fun sendDaemonReconfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    ) {
        synchronized(daemonWriteLock) {
            val out = daemonCmdOut ?: return
            try {
                out.writeByte(ShellDesktopDaemon.CMD_RECONFIG)
                out.writeInt(width)
                out.writeInt(height)
                out.writeInt(dpi)
                out.writeInt(fps)
                out.writeInt(quality)
                out.writeInt(bitrateMbps)
                out.flush()
            } catch (_: Throwable) {
            }
        }
    }

    override fun onDestroy() {
        activeInstance = null
        serviceRunning.set(false)
        isRunning = false
        daemonConnected = false
        usbAttached = false
        lanClientCount = 0
        webClientCount = 0
        desktopStatus = "Gestoppt"

        synchronized(daemonWriteLock) {
            try {
                daemonCmdOut?.writeByte(ShellDesktopDaemon.CMD_SHUTDOWN)
                daemonCmdOut?.flush()
            } catch (_: Throwable) {
            }
            daemonCmdOut = null
        }

        if (usbReceiverRegistered) {
            try {
                unregisterReceiver(usbReceiver)
            } catch (_: Throwable) {
            }
            usbReceiverRegistered = false
        }
        hostUsbBridge?.stop()
        hostUsbBridge = null

        try {
            daemonSocket?.close()
            ipcServerSocket?.close()
        } catch (_: Throwable) {
        }

        Thread({
            try {
                LocalAdbManager.getInstance(applicationContext).stopDaemon()
            } catch (_: Throwable) {
            }
        }, "ud-daemon-stop").start()

        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun buildServiceNotification(): Notification {
        val channelId = "ultimatedisplay_stream"
        val transportLabel = buildActiveTransportSummary()
        val overlayActionLabel = if (overlayVisible) "Overlay ausblenden" else "Overlay einblenden"
        val toggleIntent = Intent(this, HostStreamService::class.java).apply {
            action = ACTION_TOGGLE_OVERLAY
        }
        val togglePi = PendingIntent.getService(
            this,
            102,
            toggleIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val openAppPi = PendingIntent.getActivity(
            this,
            103,
            Intent(this, MainActivity::class.java),
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val action = Notification.Action.Builder(
            null,
            overlayActionLabel,
            togglePi
        ).build()

        return Notification.Builder(this, channelId)
            .setContentTitle("UltimateDisplay · $transportLabel")
            .setContentText("Browser: http://${findLanIpAddress()}:8765 · Overlay: " + if (overlayVisible) "Ein" else "Aus")
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentIntent(openAppPi)
            .addAction(action)
            .setOngoing(true)
            .build()
    }

    private fun startForegroundNotification() {
        val channelId = "ultimatedisplay_stream"
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(channelId, "Android Desktop-Streaming", NotificationManager.IMPORTANCE_LOW)
        )
        startForeground(101, buildServiceNotification())
    }

    private fun updateForegroundNotification() {
        if (!serviceRunning.get()) return
        try {
            val nm = getSystemService(NotificationManager::class.java)
            nm.notify(101, buildServiceNotification())
        } catch (_: Throwable) {
        }
    }

    companion object {
        const val IPC_PORT = 18765
        private const val ACTION_USB_PERMISSION = "dev.ultimatedisplay.host.USB_PERMISSION"
        const val ACTION_TOGGLE_OVERLAY = "dev.ultimatedisplay.host.TOGGLE_OVERLAY"
        const val ACTION_ATTACH_USB = "dev.ultimatedisplay.host.ATTACH_USB"

        @Volatile
        var isRunning: Boolean = false

        @Volatile
        var daemonConnected: Boolean = false

        @Volatile
        var wantsJpegMode: Boolean = false

        @Volatile
        var usbAttached: Boolean = false

        @Volatile
        var lanClientCount: Int = 0

        @Volatile
        var webClientCount: Int = 0

        @Volatile
        var overlayVisible: Boolean = false

        @Volatile
        var desktopStatus: String = "Bereit"

        @Volatile
        var activeWidth: Int = 1920

        @Volatile
        var activeHeight: Int = 1200

        @Volatile
        var activeDpi: Int = 240

        @Volatile
        var activeFps: Int = 60

        @Volatile
        var activeQuality: Int = 80

        @Volatile
        var activeBitrateMbps: Int = 24

        @Volatile
        var hasPendingReconfig: Boolean = false

        @Volatile
        var activeInstance: HostStreamService? = null

        fun buildActiveTransportSummary(): String {
            val lanActive = lanClientCount > 0 || webClientCount > 0
            return when {
                usbAttached && lanActive -> "USB-C + WLAN aktiv"
                usbAttached -> "Verbunden über USB-C"
                lanClientCount > 0 && webClientCount > 0 -> "WLAN aktiv (App + Browser)"
                lanClientCount > 0 -> "Verbunden über WLAN (App)"
                webClientCount > 0 -> "Verbunden über WLAN (Browser)"
                else -> "Bereit (USB-C & WLAN)"
            }
        }

        fun setOverlayVisibleFromHost(visible: Boolean) {
            overlayVisible = visible
            activeInstance?.setOverlayVisibleInternal(visible)
        }

        fun attachUsbNow() {
            activeInstance?.attachUsbAccessoryIfPresent()
        }

        fun requestResolutionFromHost(width: Int, height: Int, dpi: Int) {
            activeWidth = width
            activeHeight = height
            activeDpi = dpi
            activeInstance?.onDisplayConfig(width, height, dpi, activeFps, activeQuality, activeBitrateMbps)
        }

        val sentFrames = AtomicLong(0)
        val jpegFrames = AtomicLong(0)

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
