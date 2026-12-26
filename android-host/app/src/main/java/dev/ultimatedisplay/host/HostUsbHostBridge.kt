package dev.ultimatedisplay.host

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.util.concurrent.atomic.AtomicBoolean

/**
 * Ermöglicht USB-C AOA v2 auch dann, wenn das Smartphone (Pixel 9a) selbst
 * das steuernde USB-Host-Gerät („Dieses Gerät“) ist und das Tablet das angeschlossene Gerät.
 * Koppelt die Bulk-IN/OUT-Endpunkte über ein lokales SocketPair direkt an Rusts attachUsbFd().
 */
class HostUsbHostBridge(private val usbManager: UsbManager) {

    companion object {
        private const val GOOGLE_VID = 0x18D1
        private const val AOA_PID_MIN = 0x2D00
        private const val AOA_PID_MAX = 0x2D05
        private const val MAX_CHUNK = 16 * 1024

        private const val AOA_GET_PROTOCOL = 51
        private const val AOA_SEND_STRING = 52
        private const val AOA_START_ACCESSORY = 53

        private const val MANUFACTURER = "UltimateDisplay"
        private const val MODEL = "ExternalMonitor"
        private const val DESCRIPTION = "Low-Latency Secondary Display"
        private const val VERSION = "1.0"
        private const val URI = "https://ultimatedisplay.local"
        private const val SERIAL = "DB-HOST-001"
    }

    private val running = AtomicBoolean(false)
    @Volatile
    private var activeDeviceName: String? = null
    private var activeConn: UsbDeviceConnection? = null
    private var activeInterface: UsbInterface? = null
    private var localSidePfd: ParcelFileDescriptor? = null

    fun isAoaDevice(device: UsbDevice): Boolean {
        return device.vendorId == GOOGLE_VID && device.productId in AOA_PID_MIN..AOA_PID_MAX
    }

    fun findAoaDevice(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { isAoaDevice(it) }
    }

    fun findSwitchableTablet(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { dev ->
            !isAoaDevice(dev) && dev.deviceClass != UsbConstants.USB_CLASS_HUB
        }
    }

    fun isStreamingDevice(deviceName: String): Boolean {
        return running.get() && activeDeviceName == deviceName
    }

    fun switchTabletToAccessoryMode(device: UsbDevice): Boolean {
        val conn = usbManager.openDevice(device) ?: return false
        try {
            val protoBuf = ByteArray(2)
            val res = conn.controlTransfer(
                UsbConstants.USB_DIR_IN or UsbConstants.USB_TYPE_VENDOR,
                AOA_GET_PROTOCOL,
                0,
                0,
                protoBuf,
                protoBuf.size,
                1000
            )
            if (res < 2) return false
            val aoaVersion = (protoBuf[0].toInt() and 0xFF) or ((protoBuf[1].toInt() and 0xFF) shl 8)
            if (aoaVersion < 1) return false

            sendAoaString(conn, 0, MANUFACTURER)
            sendAoaString(conn, 1, MODEL)
            sendAoaString(conn, 2, DESCRIPTION)
            sendAoaString(conn, 3, VERSION)
            sendAoaString(conn, 4, URI)
            sendAoaString(conn, 5, SERIAL)

            val started = conn.controlTransfer(
                UsbConstants.USB_DIR_OUT or UsbConstants.USB_TYPE_VENDOR,
                AOA_START_ACCESSORY,
                0,
                0,
                null,
                0,
                1000
            )
            return started >= 0
        } finally {
            conn.close()
        }
    }

    fun startBridge(device: UsbDevice, onDisconnected: () -> Unit): Boolean {
        if (isStreamingDevice(device.deviceName)) return true
        stop()

        val conn = usbManager.openDevice(device) ?: return false
        var chosenIntf: UsbInterface? = null
        var epIn: UsbEndpoint? = null
        var epOut: UsbEndpoint? = null

        for (i in 0 until device.interfaceCount) {
            val intf = device.getInterface(i)
            var foundIn: UsbEndpoint? = null
            var foundOut: UsbEndpoint? = null
            for (e in 0 until intf.endpointCount) {
                val ep = intf.getEndpoint(e)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.direction == UsbConstants.USB_DIR_IN && foundIn == null) foundIn = ep
                    else if (ep.direction == UsbConstants.USB_DIR_OUT && foundOut == null) foundOut = ep
                }
            }
            if (foundIn != null && foundOut != null) {
                if (conn.claimInterface(intf, true)) {
                    chosenIntf = intf
                    epIn = foundIn
                    epOut = foundOut
                    break
                }
            }
        }

        if (chosenIntf == null || epIn == null || epOut == null) {
            conn.close()
            return false
        }

        val pair = try {
            ParcelFileDescriptor.createSocketPair()
        } catch (_: Throwable) {
            conn.releaseInterface(chosenIntf)
            conn.close()
            return false
        }

        val rustFd = pair[0].detachFd()
        val bridgePfd = pair[1]

        activeConn = conn
        activeInterface = chosenIntf
        localSidePfd = bridgePfd
        activeDeviceName = device.deviceName
        running.set(true)

        NativeBridge.attachUsbFd(rustFd)

        val bulkOut = epOut
        val bulkIn = epIn

        // Thread 1: Rust StreamHub -> SocketPair -> USB Bulk OUT -> Tablet
        Thread({
            val buf = ByteArray(MAX_CHUNK)
            try {
                val fis = FileInputStream(bridgePfd.fileDescriptor)
                while (running.get()) {
                    val read = fis.read(buf)
                    if (read <= 0) break
                    var pos = 0
                    while (pos < read && running.get()) {
                        val sent = conn.bulkTransfer(bulkOut, buf, pos, read - pos, 500)
                        if (sent < 0) {
                            if (!usbManager.deviceList.containsKey(device.deviceName)) {
                                running.set(false)
                            }
                            break
                        }
                        pos += sent
                    }
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                cleanupInternal()
                if (wasRunning) onDisconnected()
            }
        }, "ud-host-usb-out").apply { isDaemon = true; start() }

        // Thread 2: Tablet -> USB Bulk IN -> SocketPair -> Rust StreamHub (Touch/Nav/Config)
        Thread({
            val buf = ByteArray(MAX_CHUNK)
            try {
                val fos = FileOutputStream(bridgePfd.fileDescriptor)
                while (running.get()) {
                    val n = conn.bulkTransfer(bulkIn, buf, buf.size, 250)
                    if (n > 0) {
                        fos.write(buf, 0, n)
                    } else if (n < 0) {
                        if (!usbManager.deviceList.containsKey(device.deviceName)) {
                            break
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                cleanupInternal()
                if (wasRunning) onDisconnected()
            }
        }, "ud-host-usb-in").apply { isDaemon = true; start() }

        return true
    }

    fun stop() {
        running.set(false)
        cleanupInternal()
    }

    private fun cleanupInternal() {
        activeDeviceName = null
        try {
            localSidePfd?.close()
        } catch (_: Throwable) {
        }
        localSidePfd = null
        try {
            activeInterface?.let { activeConn?.releaseInterface(it) }
        } catch (_: Throwable) {
        }
        activeInterface = null
        try {
            activeConn?.close()
        } catch (_: Throwable) {
        }
        activeConn = null
    }

    private fun sendAoaString(conn: UsbDeviceConnection, index: Int, value: String) {
        val bytes = (value + "\u0000").toByteArray(Charsets.UTF_8)
        conn.controlTransfer(
            UsbConstants.USB_DIR_OUT or UsbConstants.USB_TYPE_VENDOR,
            AOA_SEND_STRING,
            0,
            index,
            bytes,
            bytes.size,
            1000
        )
    }
}
