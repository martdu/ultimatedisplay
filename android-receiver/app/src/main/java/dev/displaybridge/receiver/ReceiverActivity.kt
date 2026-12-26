package dev.displaybridge.receiver

import android.hardware.usb.UsbManager
import android.os.Bundle
import android.view.SurfaceHolder
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import androidx.activity.ComponentActivity

class ReceiverActivity : ComponentActivity(), SurfaceHolder.Callback {

    private var decoderSurface: HardwareDecoderSurface? = null
    private lateinit var touchView: TouchBackchannelView
    private lateinit var aoaManager: UsbHostAoaManager

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        val usbManager = getSystemService(USB_SERVICE) as UsbManager
        aoaManager = UsbHostAoaManager(usbManager)

        touchView = TouchBackchannelView(this) { action, pointerId, toolType, nx, ny, pressure ->
            // Übergibt 28-Byte Touch-Event sofort an den Rust-Client (USB-C oder LAN)
            sendTouchToRust(action, pointerId, toolType, nx, ny, pressure)
        }
        touchView.holder.addCallback(this)
        setContentView(touchView)

        enableImmersiveFullscreen()
        tryConnectAttachedPhone(usbManager)
    }

    private fun tryConnectAttachedPhone(usbManager: UsbManager) {
        for (device in usbManager.deviceList.values) {
            if (usbManager.hasPermission(device)) {
                aoaManager.switchPhoneToAccessoryMode(device)
            }
        }
    }

    private fun enableImmersiveFullscreen() {
        window.insetsController?.let { controller ->
            controller.hide(WindowInsets.Type.statusBars() or WindowInsets.Type.navigationBars())
            controller.systemBarsBehavior =
                WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    override fun surfaceCreated(holder: SurfaceHolder) {
        decoderSurface = HardwareDecoderSurface(holder.surface).also { it.start() }
    }

    override fun surfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) = Unit

    override fun surfaceDestroyed(holder: SurfaceHolder) {
        decoderSurface?.stop()
        decoderSurface = null
    }

    private external fun sendTouchToRust(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        pressure: Int
    )

    companion object {
        init {
            System.loadLibrary("displaybridge")
        }
    }
}
