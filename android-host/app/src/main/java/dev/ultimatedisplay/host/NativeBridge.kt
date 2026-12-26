package dev.ultimatedisplay.host

import java.nio.ByteBuffer

interface RemoteInputCallback {
    fun onRemoteTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    )

    fun onRemoteNav(navCommand: Int)
    fun onRequestKeyframe()
    fun onSetJpegMode(enabled: Boolean)
    fun onDisplayConfig(
        width: Int,
        height: Int,
        dpi: Int,
        fps: Int,
        quality: Int,
        bitrateMbps: Int
    )
    fun onTransportStatus(usbActive: Boolean, lanClients: Int, webClients: Int)
}

object NativeBridge {
    init {
        System.loadLibrary("ultimatedisplay")
    }

    external fun startHostEngine(
        nativePort: Int,
        wsPort: Int,
        deviceName: String,
        callback: RemoteInputCallback
    ): Boolean

    external fun attachUsbFd(rawFd: Int)

    external fun pushEncodedFrame(
        directBuffer: ByteBuffer,
        offset: Int,
        length: Int,
        ptsUs: Long,
        isKeyframe: Boolean,
        isCsd: Boolean,
        codecId: Int
    )

    external fun pushJpegFrame(
        jpegBytes: ByteArray,
        ptsUs: Long
    )
}
