package dev.ultimatedisplay.receiver

import android.hardware.usb.UsbAccessory
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import android.os.ParcelFileDescriptor
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

interface UsbStreamHandle {
    fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int)
    fun sendNav(navCmd: Int)
    fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int)
    fun sendKeyframeRequest(mode: Int)
    fun stop()
}

internal class UsbFrameAccumulator(private val callback: ReceiverStreamCallback) {
    private var acc = ByteArray(256 * 1024)
    private var accLen = 0

    companion object {
        const val MAGIC_0: Byte = 0x44 // 'D'
        const val MAGIC_1: Byte = 0x42 // 'B'
        const val PROTO_VER: Byte = 0x01
        const val HEADER_LEN = 16
        const val MAX_CHUNK = 16 * 1024

        const val PKT_DISPLAY_CONFIG = 0x02
        const val PKT_VIDEO_FRAME = 0x10
        const val PKT_KEYFRAME_REQ = 0x11
        const val PKT_JPEG_FRAME = 0x12
        const val PKT_TOUCH_EVENT = 0x20
        const val PKT_NAV_ACTION = 0x22

        fun buildHeader(buf: ByteBuffer, seq: Int, packetType: Int, payloadLen: Int) {
            buf.put(MAGIC_0)
            buf.put(MAGIC_1)
            buf.put(PROTO_VER)
            buf.put(packetType.toByte())
            buf.putInt(seq)
            buf.putInt(0)
            buf.putInt(payloadLen)
        }

        fun encodeKeyframe(seq: Int, mode: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 1).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_KEYFRAME_REQ, 1)
            buf.put(mode.toByte())
            return buf.array()
        }

        fun encodeTouch(seq: Int, action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 12).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_TOUCH_EVENT, 12)
            buf.put(action.toByte())
            buf.put((pointerId and 0xFF).toByte())
            buf.put(toolType.toByte())
            buf.put(1.toByte())
            buf.putShort(normX.coerceIn(0, 65535).toShort())
            buf.putShort(normY.coerceIn(0, 65535).toShort())
            buf.putShort(pressure.coerceIn(0, 65535).toShort())
            buf.putShort(0)
            return buf.array()
        }

        fun encodeNav(seq: Int, navCmd: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 4).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_NAV_ACTION, 4)
            buf.put((navCmd and 0xFF).toByte())
            buf.put(0)
            buf.putShort(0)
            return buf.array()
        }

        fun encodeDisplayConfig(seq: Int, width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int): ByteArray {
            val buf = ByteBuffer.allocate(HEADER_LEN + 12).order(ByteOrder.BIG_ENDIAN)
            buildHeader(buf, seq, PKT_DISPLAY_CONFIG, 12)
            buf.putShort(width.coerceIn(800, 3840).toShort())
            buf.putShort(height.coerceIn(600, 2400).toShort())
            buf.putShort(dpi.coerceIn(120, 480).toShort())
            buf.putShort(fps.coerceIn(30, 120).toShort())
            buf.put(quality.coerceIn(40, 95).toByte())
            buf.put(bitrateMbps.coerceIn(4, 50).toByte())
            buf.putShort(0)
            return buf.array()
        }
    }

    fun feed(chunk: ByteArray, length: Int) {
        if (length <= 0) return
        if (accLen + length > acc.size) {
            val nextSize = maxOf(acc.size * 2, accLen + length + 65536).coerceAtMost(18 * 1024 * 1024)
            if (accLen + length > nextSize) {
                accLen = 0
                return
            }
            acc = acc.copyOf(nextSize)
        }
        System.arraycopy(chunk, 0, acc, accLen, length)
        accLen += length

        var offset = 0
        while (accLen - offset >= HEADER_LEN) {
            if (acc[offset] != MAGIC_0 || acc[offset + 1] != MAGIC_1 || acc[offset + 2] != PROTO_VER) {
                offset++
                continue
            }
            val pktType = acc[offset + 3].toInt() and 0xFF
            val ptsUs = readBeUint32(acc, offset + 8)
            val payloadLen = readBeInt(acc, offset + 12)
            if (payloadLen < 0 || payloadLen > 16 * 1024 * 1024) {
                offset += 2
                continue
            }
            if (accLen - offset < HEADER_LEN + payloadLen) {
                break
            }

            val payloadStart = offset + HEADER_LEN
            if (pktType == PKT_VIDEO_FRAME && payloadLen >= 4) {
                val flags = acc[payloadStart].toInt() and 0xFF
                val isKey = (flags and 0x01) != 0
                val isCsd = (flags and 0x02) != 0
                val nalLen = payloadLen - 4
                val nal = ByteArray(nalLen)
                System.arraycopy(acc, payloadStart + 4, nal, 0, nalLen)
                callback.onVideoFrame(nal, nalLen, ptsUs, isKey, isCsd)
            } else if (pktType == PKT_JPEG_FRAME && payloadLen > 0) {
                val jpg = ByteArray(payloadLen)
                System.arraycopy(acc, payloadStart, jpg, 0, payloadLen)
                callback.onJpegFrame(jpg, payloadLen, ptsUs)
            }
            offset += HEADER_LEN + payloadLen
        }

        if (offset > 0) {
            val remaining = accLen - offset
            if (remaining > 0) {
                System.arraycopy(acc, offset, acc, 0, remaining)
            }
            accLen = remaining
        }
    }

    private fun readBeInt(arr: ByteArray, off: Int): Int {
        return ((arr[off].toInt() and 0xFF) shl 24) or
            ((arr[off + 1].toInt() and 0xFF) shl 16) or
            ((arr[off + 2].toInt() and 0xFF) shl 8) or
            (arr[off + 3].toInt() and 0xFF)
    }

    private fun readBeUint32(arr: ByteArray, off: Int): Long {
        return readBeInt(arr, off).toLong() and 0xFFFF_FFFFL
    }
}

/**
 * Rolle A: Tablet ist USB-Host, Smartphone ist USB-Accessory (Bulk IN/OUT).
 */
class UsbAoaStreamSession(
    private val usbManager: UsbManager,
    val device: UsbDevice,
    private val conn: UsbDeviceConnection,
    private val usbInterface: UsbInterface,
    private val epIn: UsbEndpoint,
    private val epOut: UsbEndpoint,
    private val callback: ReceiverStreamCallback
) : UsbStreamHandle {
    private val running = AtomicBoolean(true)
    private val txQueue = LinkedBlockingQueue<ByteArray>(128)
    private val txSeq = AtomicInteger(1)

    fun start() {
        sendKeyframeRequest(1)

        Thread({
            val chunk = ByteArray(UsbFrameAccumulator.MAX_CHUNK)
            val parser = UsbFrameAccumulator(callback)
            try {
                while (running.get()) {
                    val n = conn.bulkTransfer(epIn, chunk, chunk.size, 250)
                    if (n > 0) {
                        parser.feed(chunk, n)
                    } else if (n < 0) {
                        if (!usbManager.deviceList.containsKey(device.deviceName)) {
                            break
                        }
                    }
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                closeInternal()
                if (wasRunning) callback.onDisconnected("USB-C getrennt")
            }
        }, "ud-usb-host-rx").apply { isDaemon = true; start() }

        Thread({
            try {
                while (running.get()) {
                    val pkt = txQueue.poll(200L, TimeUnit.MILLISECONDS) ?: continue
                    var pos = 0
                    while (pos < pkt.size && running.get()) {
                        val len = minOf(UsbFrameAccumulator.MAX_CHUNK, pkt.size - pos)
                        val sent = conn.bulkTransfer(epOut, pkt, pos, len, 500)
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
            }
        }, "ud-usb-host-tx").apply { isDaemon = true; start() }
    }

    override fun sendKeyframeRequest(mode: Int) = enqueue(UsbFrameAccumulator.encodeKeyframe(txSeq.getAndIncrement(), mode))
    override fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int) =
        enqueue(UsbFrameAccumulator.encodeTouch(txSeq.getAndIncrement(), action, pointerId, toolType, normX, normY, pressure))
    override fun sendNav(navCmd: Int) = enqueue(UsbFrameAccumulator.encodeNav(txSeq.getAndIncrement(), navCmd))
    override fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int) =
        enqueue(UsbFrameAccumulator.encodeDisplayConfig(txSeq.getAndIncrement(), width, height, dpi, fps, quality, bitrateMbps))

    override fun stop() {
        running.set(false)
        closeInternal()
    }

    private fun closeInternal() {
        try { conn.releaseInterface(usbInterface) } catch (_: Throwable) {}
        try { conn.close() } catch (_: Throwable) {}
    }

    private fun enqueue(packet: ByteArray) {
        if (!running.get()) return
        if (!txQueue.offer(packet)) {
            txQueue.poll()
            txQueue.offer(packet)
        }
    }
}

/**
 * Rolle B: Smartphone (Pixel 9a) ist das steuernde USB-Gerät („Dieses Gerät“), Tablet ist USB-Accessory.
 */
class UsbAccessoryStreamSession(
    private val pfd: ParcelFileDescriptor,
    private val callback: ReceiverStreamCallback
) : UsbStreamHandle {
    private val running = AtomicBoolean(true)
    private val txQueue = LinkedBlockingQueue<ByteArray>(128)
    private val txSeq = AtomicInteger(1)

    fun start() {
        sendKeyframeRequest(1)

        Thread({
            val chunk = ByteArray(UsbFrameAccumulator.MAX_CHUNK)
            val parser = UsbFrameAccumulator(callback)
            try {
                val fis = FileInputStream(pfd.fileDescriptor)
                while (running.get()) {
                    val n = fis.read(chunk)
                    if (n <= 0) break
                    parser.feed(chunk, n)
                }
            } catch (_: Throwable) {
            } finally {
                val wasRunning = running.getAndSet(false)
                closeInternal()
                if (wasRunning) callback.onDisconnected("USB-C getrennt")
            }
        }, "ud-usb-acc-rx").apply { isDaemon = true; start() }

        Thread({
            try {
                val fos = FileOutputStream(pfd.fileDescriptor)
                while (running.get()) {
                    val pkt = txQueue.poll(200L, TimeUnit.MILLISECONDS) ?: continue
                    var pos = 0
                    while (pos < pkt.size && running.get()) {
                        val len = minOf(UsbFrameAccumulator.MAX_CHUNK, pkt.size - pos)
                        fos.write(pkt, pos, len)
                        pos += len
                    }
                    fos.flush()
                }
            } catch (_: Throwable) {
                running.set(false)
            }
        }, "ud-usb-acc-tx").apply { isDaemon = true; start() }
    }

    override fun sendKeyframeRequest(mode: Int) = enqueue(UsbFrameAccumulator.encodeKeyframe(txSeq.getAndIncrement(), mode))
    override fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int) =
        enqueue(UsbFrameAccumulator.encodeTouch(txSeq.getAndIncrement(), action, pointerId, toolType, normX, normY, pressure))
    override fun sendNav(navCmd: Int) = enqueue(UsbFrameAccumulator.encodeNav(txSeq.getAndIncrement(), navCmd))
    override fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int) =
        enqueue(UsbFrameAccumulator.encodeDisplayConfig(txSeq.getAndIncrement(), width, height, dpi, fps, quality, bitrateMbps))

    override fun stop() {
        running.set(false)
        closeInternal()
    }

    private fun closeInternal() {
        try { pfd.close() } catch (_: Throwable) {}
    }

    private fun enqueue(packet: ByteArray) {
        if (!running.get()) return
        if (!txQueue.offer(packet)) {
            txQueue.poll()
            txQueue.offer(packet)
        }
    }
}

class UsbHostAoaManager(private val usbManager: UsbManager) {

    companion object {
        private const val GOOGLE_VID = 0x18D1
        private const val AOA_PID_MIN = 0x2D00
        private const val AOA_PID_MAX = 0x2D05

        private const val AOA_GET_PROTOCOL = 51
        private const val AOA_SEND_STRING = 52
        private const val AOA_START_ACCESSORY = 53

        private const val MANUFACTURER = "UltimateDisplay"
        private const val MODEL = "ExternalMonitor"
        private const val DESCRIPTION = "Low-Latency Secondary Display"
        private const val VERSION = "1.0"
        private const val URI = "https://ultimatedisplay.local"
        private const val SERIAL = "DB-PAD3-001"
    }

    fun findAttachedAccessory(): UsbAccessory? {
        return usbManager.accessoryList?.firstOrNull()
    }

    fun openAccessoryStream(accessory: UsbAccessory, callback: ReceiverStreamCallback): UsbStreamHandle? {
        val pfd = usbManager.openAccessory(accessory) ?: return null
        return UsbAccessoryStreamSession(pfd, callback).also { it.start() }
    }

    fun isAoaAccessoryDevice(device: UsbDevice): Boolean {
        return device.vendorId == GOOGLE_VID && device.productId in AOA_PID_MIN..AOA_PID_MAX
    }

    fun findAoaAccessoryDevice(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { isAoaAccessoryDevice(it) }
    }

    fun findSwitchableAndroidDevice(): UsbDevice? {
        return usbManager.deviceList.values.firstOrNull { dev ->
            !isAoaAccessoryDevice(dev) && dev.deviceClass != UsbConstants.USB_CLASS_HUB
        }
    }

    fun openBulkStream(device: UsbDevice, callback: ReceiverStreamCallback): UsbStreamHandle? {
        val conn = usbManager.openDevice(device) ?: return null
        for (i in 0 until device.interfaceCount) {
            val intf = device.getInterface(i)
            var epIn: UsbEndpoint? = null
            var epOut: UsbEndpoint? = null
            for (e in 0 until intf.endpointCount) {
                val ep = intf.getEndpoint(e)
                if (ep.type == UsbConstants.USB_ENDPOINT_XFER_BULK) {
                    if (ep.direction == UsbConstants.USB_DIR_IN && epIn == null) {
                        epIn = ep
                    } else if (ep.direction == UsbConstants.USB_DIR_OUT && epOut == null) {
                        epOut = ep
                    }
                }
            }
            if (epIn != null && epOut != null) {
                if (conn.claimInterface(intf, true)) {
                    return UsbAoaStreamSession(usbManager, device, conn, intf, epIn, epOut, callback).also {
                        it.start()
                    }
                }
            }
        }
        conn.close()
        return null
    }

    fun switchPhoneToAccessoryMode(device: UsbDevice): Boolean {
        val conn: UsbDeviceConnection = usbManager.openDevice(device) ?: return false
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
