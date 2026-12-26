package dev.ultimatedisplay.receiver

import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbEndpoint
import android.hardware.usb.UsbInterface
import android.hardware.usb.UsbManager
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger

class UsbAoaStreamSession(
    private val usbManager: UsbManager,
    val device: UsbDevice,
    private val conn: UsbDeviceConnection,
    private val usbInterface: UsbInterface,
    private val epIn: UsbEndpoint,
    private val epOut: UsbEndpoint,
    private val callback: ReceiverStreamCallback
) {
    private val running = AtomicBoolean(true)
    private val txQueue = LinkedBlockingQueue<ByteArray>(128)
    private val txSeq = AtomicInteger(1)

    companion object {
        private const val MAGIC_0: Byte = 0x44 // 'D'
        private const val MAGIC_1: Byte = 0x42 // 'B'
        private const val PROTO_VER: Byte = 0x01
        private const val HEADER_LEN = 16
        private const val MAX_CHUNK = 16 * 1024

        private const val PKT_DISPLAY_CONFIG = 0x02
        private const val PKT_VIDEO_FRAME = 0x10
        private const val PKT_KEYFRAME_REQ = 0x11
        private const val PKT_JPEG_FRAME = 0x12
        private const val PKT_TOUCH_EVENT = 0x20
        private const val PKT_NAV_ACTION = 0x22
    }

    fun start() {
        sendKeyframeRequest(1)

        Thread({
            val chunk = ByteArray(MAX_CHUNK)
            var acc = ByteArray(256 * 1024)
            var accLen = 0

            try {
                while (running.get()) {
                    val n = conn.bulkTransfer(epIn, chunk, chunk.size, 250)
                    if (n > 0) {
                        if (accLen + n > acc.size) {
                            val nextSize = maxOf(acc.size * 2, accLen + n + 65536).coerceAtMost(18 * 1024 * 1024)
                            if (accLen + n > nextSize) {
                                accLen = 0
                                continue
                            }
                            acc = acc.copyOf(nextSize)
                        }
                        System.arraycopy(chunk, 0, acc, accLen, n)
                        accLen += n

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
                if (wasRunning) {
                    callback.onDisconnected("USB-C getrennt")
                }
            }
        }, "ud-usb-rx").apply { isDaemon = true; start() }

        Thread({
            try {
                while (running.get()) {
                    val pkt = txQueue.poll(200L, TimeUnit.MILLISECONDS) ?: continue
                    var pos = 0
                    while (pos < pkt.size && running.get()) {
                        val len = minOf(MAX_CHUNK, pkt.size - pos)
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
        }, "ud-usb-tx").apply { isDaemon = true; start() }
    }

    fun sendKeyframeRequest(mode: Int) {
        val buf = ByteBuffer.allocate(HEADER_LEN + 1).order(ByteOrder.BIG_ENDIAN)
        writeHeader(buf, PKT_KEYFRAME_REQ, 1)
        buf.put(mode.toByte())
        enqueue(buf.array())
    }

    fun sendTouch(action: Int, pointerId: Int, toolType: Int, normX: Int, normY: Int, pressure: Int) {
        val buf = ByteBuffer.allocate(HEADER_LEN + 12).order(ByteOrder.BIG_ENDIAN)
        writeHeader(buf, PKT_TOUCH_EVENT, 12)
        buf.put(action.toByte())
        buf.put((pointerId and 0xFF).toByte())
        buf.put(toolType.toByte())
        buf.put(1.toByte())
        buf.putShort(normX.coerceIn(0, 65535).toShort())
        buf.putShort(normY.coerceIn(0, 65535).toShort())
        buf.putShort(pressure.coerceIn(0, 65535).toShort())
        buf.putShort(0)
        enqueue(buf.array())
    }

    fun sendNav(navCmd: Int) {
        val buf = ByteBuffer.allocate(HEADER_LEN + 4).order(ByteOrder.BIG_ENDIAN)
        writeHeader(buf, PKT_NAV_ACTION, 4)
        buf.put((navCmd and 0xFF).toByte())
        buf.put(0)
        buf.putShort(0)
        enqueue(buf.array())
    }

    fun sendDisplayConfig(width: Int, height: Int, dpi: Int, fps: Int, quality: Int, bitrateMbps: Int) {
        val buf = ByteBuffer.allocate(HEADER_LEN + 12).order(ByteOrder.BIG_ENDIAN)
        writeHeader(buf, PKT_DISPLAY_CONFIG, 12)
        buf.putShort(width.coerceIn(800, 3840).toShort())
        buf.putShort(height.coerceIn(600, 2400).toShort())
        buf.putShort(dpi.coerceIn(120, 480).toShort())
        buf.putShort(fps.coerceIn(30, 120).toShort())
        buf.put(quality.coerceIn(40, 95).toByte())
        buf.put(bitrateMbps.coerceIn(4, 50).toByte())
        buf.putShort(0)
        enqueue(buf.array())
    }

    fun stop() {
        running.set(false)
        closeInternal()
    }

    private fun closeInternal() {
        try {
            conn.releaseInterface(usbInterface)
        } catch (_: Throwable) {
        }
        try {
            conn.close()
        } catch (_: Throwable) {
        }
    }

    private fun enqueue(packet: ByteArray) {
        if (!running.get()) return
        if (!txQueue.offer(packet)) {
            txQueue.poll()
            txQueue.offer(packet)
        }
    }

    private fun writeHeader(buf: ByteBuffer, packetType: Int, payloadLen: Int) {
        buf.put(MAGIC_0)
        buf.put(MAGIC_1)
        buf.put(PROTO_VER)
        buf.put(packetType.toByte())
        buf.putInt(txSeq.getAndIncrement())
        buf.putInt(0)
        buf.putInt(payloadLen)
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

    fun openBulkStream(device: UsbDevice, callback: ReceiverStreamCallback): UsbAoaStreamSession? {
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
