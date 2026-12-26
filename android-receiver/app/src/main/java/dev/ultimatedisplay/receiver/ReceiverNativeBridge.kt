package dev.ultimatedisplay.receiver

interface ReceiverStreamCallback {
    fun onVideoFrame(
        data: ByteArray,
        length: Int,
        ptsUs: Long,
        isKeyframe: Boolean,
        isCsd: Boolean
    )

    fun onDisconnected(reason: String)
}

object ReceiverNativeBridge {
    init {
        System.loadLibrary("ultimatedisplay")
    }

    external fun startLanClient(
        hostIp: String,
        port: Int,
        callback: ReceiverStreamCallback
    ): Boolean

    external fun stopReceiver()

    external fun sendTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    )

    external fun sendNav(navCmd: Int)
}
