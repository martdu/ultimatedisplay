package dev.displaybridge.receiver

import android.content.Context
import android.view.MotionEvent
import android.view.SurfaceView

/**
 * Fullscreen SurfaceView auf dem OnePlus Pad 3.
 * Normalisiert alle Finger-, Stylus- und Maus-Koordinaten exakt auf 0..65535
 * (inklusive Letterbox-Kompensation) und übergibt sie direkt an den Rust-Rückkanal.
 */
class TouchBackchannelView(
    context: Context,
    private val onTouchPacket: (action: Int, pointerId: Int, toolType: Int, nx: Int, ny: Int, pressure: Int) -> Unit
) : SurfaceView(context) {

    var remoteAspectRatio: Float = 2400.toFloat() / 1714.toFloat()

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val viewW = width.toFloat().coerceAtLeast(1f)
        val viewH = height.toFloat().coerceAtLeast(1f)
        val viewRatio = viewW / viewH

        // Exakte Berechnung der aktiven Video-Fläche (Letterboxing/Pillarboxing)
        val contentW: Float
        val contentH: Float
        val offsetX: Float
        val offsetY: Float
        if (viewRatio > remoteAspectRatio) {
            contentH = viewH
            contentW = viewH * remoteAspectRatio
            offsetX = (viewW - contentW) * 0.5f
            offsetY = 0f
        } else {
            contentW = viewW
            contentH = viewW / remoteAspectRatio
            offsetX = 0f
            offsetY = (viewH - contentH) * 0.5f
        }

        val masked = event.actionMasked
        val indices: IntRange = when (masked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN,
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> {
                event.actionIndex..event.actionIndex
            }
            else -> 0 until event.pointerCount
        }

        val wireAction = when (masked) {
            MotionEvent.ACTION_DOWN, MotionEvent.ACTION_POINTER_DOWN -> 0
            MotionEvent.ACTION_MOVE -> 1
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> 2
            else -> 3
        }

        for (i in indices) {
            val rawX = ((event.getX(i) - offsetX) / contentW).coerceIn(0f, 1f)
            val rawY = ((event.getY(i) - offsetY) / contentH).coerceIn(0f, 1f)
            val normX = (rawX * 65535f).toInt()
            val normY = (rawY * 65535f).toInt()
            val pressure = (event.getPressure(i).coerceIn(0f, 1f) * 65535f).toInt()

            val toolType = when (event.getToolType(i)) {
                MotionEvent.TOOL_TYPE_STYLUS -> 2
                MotionEvent.TOOL_TYPE_MOUSE -> 3
                else -> 1
            }

            onTouchPacket(wireAction, event.getPointerId(i), toolType, normX, normY, pressure)
        }
        return true
    }
}
