package dev.ultimatedisplay.receiver

import android.content.Context
import android.view.MotionEvent
import android.view.SurfaceView

class TouchBackchannelView(
    context: Context,
    private val onTouchPacket: (action: Int, pointerId: Int, toolType: Int, nx: Int, ny: Int, pressure: Int) -> Unit
) : SurfaceView(context) {

    var remoteAspectRatio: Float = 1920.toFloat() / 1200.toFloat()
    private var activePointerId: Int = MotionEvent.INVALID_POINTER_ID

    override fun onTouchEvent(event: MotionEvent): Boolean {
        val viewW = width.toFloat().coerceAtLeast(1f)
        val viewH = height.toFloat().coerceAtLeast(1f)
        val viewRatio = viewW / viewH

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
        val targetIndex: Int = when (masked) {
            MotionEvent.ACTION_DOWN -> {
                activePointerId = event.getPointerId(0)
                0
            }
            MotionEvent.ACTION_MOVE -> {
                val idx = if (activePointerId != MotionEvent.INVALID_POINTER_ID) {
                    event.findPointerIndex(activePointerId)
                } else 0
                if (idx < 0) return true
                idx
            }
            MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                val idx = if (activePointerId != MotionEvent.INVALID_POINTER_ID) {
                    event.findPointerIndex(activePointerId).takeIf { it >= 0 } ?: event.actionIndex
                } else event.actionIndex
                activePointerId = MotionEvent.INVALID_POINTER_ID
                idx
            }
            MotionEvent.ACTION_POINTER_UP -> {
                val upId = event.getPointerId(event.actionIndex)
                if (upId != activePointerId) return true
                activePointerId = MotionEvent.INVALID_POINTER_ID
                event.actionIndex
            }
            else -> return true
        }

        val wireAction = when (masked) {
            MotionEvent.ACTION_DOWN -> 0
            MotionEvent.ACTION_MOVE -> 1
            MotionEvent.ACTION_UP, MotionEvent.ACTION_POINTER_UP -> 2
            else -> 3
        }

        val rawX = ((event.getX(targetIndex) - offsetX) / contentW).coerceIn(0f, 1f)
        val rawY = ((event.getY(targetIndex) - offsetY) / contentH).coerceIn(0f, 1f)
        val normX = (rawX * 65535f).toInt()
        val normY = (rawY * 65535f).toInt()
        val pressure = (event.getPressure(targetIndex).coerceIn(0f, 1f) * 65535f).toInt()

        val toolType = when (event.getToolType(targetIndex)) {
            MotionEvent.TOOL_TYPE_STYLUS -> 2
            MotionEvent.TOOL_TYPE_MOUSE -> 3
            else -> 1
        }

        onTouchPacket(wireAction, event.getPointerId(targetIndex), toolType, normX, normY, pressure)
        return true
    }
}
