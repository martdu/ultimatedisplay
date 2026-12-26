package dev.displaybridge.host

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.hardware.input.InputManager
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent

/**
 * Übersetzt die 28-Byte Rust-Touch-Pakete vom OnePlus Pad 3 oder Browser
 * in native Android-Eingaben gezielt auf dem zweiten Bildschirm (displayId).
 *
 * Primär-Modus (empfohlen, volle Multi-Touch/Drag/Stylus-Performance, kein Root nötig):
 *   Über Shizuku / ADB-Shell-Privilegien (INJECT_EVENTS) wird MotionEvent.setDisplayId(displayId)
 *   direkt in InputManager.injectInputEvent() übergeben.
 *
 * Fallback-Modus (ohne Shizuku/ADB):
 *   Android AccessibilityService.dispatchGesture() mit DisplayId-Targeting (API 30+).
 */
class TouchInjector(
    private val displayWidth: Int,
    private val displayHeight: Int,
    private val displayIdProvider: () -> Int,
) {
    private var downTimeMs: Long = 0L
    private val activePointers = LinkedHashMap<Int, PointerState>()

    data class PointerState(
        val id: Int,
        var x: Float,
        var y: Float,
        var pressure: Float,
        val toolType: Int
    )

    fun handleRemoteTouch(
        action: Int,
        pointerId: Int,
        toolType: Int,
        normX: Int,
        normY: Int,
        normPressure: Int
    ) {
        val targetDisplayId = displayIdProvider()
        if (targetDisplayId <= 0) return

        val px = (normX / 65535f) * displayWidth
        val py = (normY / 65535f) * displayHeight
        val pressure = (normPressure / 65535f).coerceIn(0.05f, 1f)
        val now = SystemClock.uptimeMillis()

        val androidTool = when (toolType) {
            2 -> MotionEvent.TOOL_TYPE_STYLUS
            3 -> MotionEvent.TOOL_TYPE_MOUSE
            else -> MotionEvent.TOOL_TYPE_FINGER
        }

        val motionAction = when (action) {
            0 -> { // DOWN
                if (activePointers.isEmpty()) downTimeMs = now
                activePointers[pointerId] = PointerState(pointerId, px, py, pressure, androidTool)
                if (activePointers.size == 1) {
                    MotionEvent.ACTION_DOWN
                } else {
                    val idx = activePointers.keys.indexOf(pointerId)
                    MotionEvent.ACTION_POINTER_DOWN or (idx shl MotionEvent.ACTION_POINTER_INDEX_SHIFT)
                }
            }
            1 -> { // MOVE
                activePointers[pointerId]?.apply {
                    x = px
                    y = py
                    this.pressure = pressure
                }
                MotionEvent.ACTION_MOVE
            }
            2 -> { // UP
                val idx = activePointers.keys.indexOf(pointerId).coerceAtLeast(0)
                val act = if (activePointers.size <= 1) {
                    MotionEvent.ACTION_UP
                } else {
                    MotionEvent.ACTION_POINTER_UP or (idx shl MotionEvent.ACTION_POINTER_INDEX_SHIFT)
                }
                dispatchToSystem(targetDisplayId, act, now)
                activePointers.remove(pointerId)
                return
            }
            else -> {
                activePointers.clear()
                MotionEvent.ACTION_CANCEL
            }
        }

        dispatchToSystem(targetDisplayId, motionAction, now)
    }

    private fun dispatchToSystem(displayId: Int, action: Int, eventTime: Long) {
        if (activePointers.isEmpty()) return
        val count = activePointers.size
        val props = Array(count) { MotionEvent.PointerProperties() }
        val coords = Array(count) { MotionEvent.PointerCoords() }

        activePointers.values.forEachIndexed { idx, p ->
            props[idx].id = p.id
            props[idx].toolType = p.toolType
            coords[idx].x = p.x
            coords[idx].y = p.y
            coords[idx].pressure = p.pressure
            coords[idx].size = 0.25f
        }

        val event = MotionEvent.obtain(
            downTimeMs,
            eventTime,
            action,
            count,
            props,
            coords,
            0,
            0,
            1.0f,
            1.0f,
            0,
            0,
            InputDevice.SOURCE_TOUCHSCREEN,
            0
        )

        try {
            // Hidden API via Shizuku/HiddenApiBypass: setzt gezielt das Sekundär-Display!
            val setDisplayId = MotionEvent::class.java.getMethod("setDisplayId", Int::class.javaPrimitiveType)
            setDisplayId.invoke(event, displayId)

            val injectMethod = InputManager::class.java.getMethod(
                "injectInputEvent",
                android.view.InputEvent::class.java,
                Int::class.javaPrimitiveType
            )
            val im = InputManager::class.java.getMethod("getInstance").invoke(null)
            injectMethod.invoke(im, event, 0) // INJECT_INPUT_EVENT_MODE_ASYNC = 0
        } catch (_: Throwable) {
            // Fallback: AccessibilityService Tap/Swipe wenn Shizuku nicht aktiv ist
            SecondaryTouchAccessibilityService.instance?.dispatchTapFallback(
                displayId = displayId,
                x = coords[0].x,
                y = coords[0].y
            )
        } finally {
            event.recycle()
        }
    }
}

class SecondaryTouchAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        instance = this
    }

    override fun onAccessibilityEvent(event: android.view.accessibility.AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    fun dispatchTapFallback(displayId: Int, x: Float, y: Float) {
        val path = Path().apply { moveTo(x, y) }
        val stroke = GestureDescription.StrokeDescription(path, 0, 24)
        val gesture = GestureDescription.Builder()
            .setDisplayId(displayId)
            .addStroke(stroke)
            .build()
        dispatchGesture(gesture, null, null)
    }

    companion object {
        @Volatile
        var instance: SecondaryTouchAccessibilityService? = null
    }
}
