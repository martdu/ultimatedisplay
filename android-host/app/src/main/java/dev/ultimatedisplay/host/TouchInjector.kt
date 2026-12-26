package dev.ultimatedisplay.host

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.graphics.Path
import android.os.SystemClock

/**
 * Übersetzt die 28-Byte Rust-Touch-Pakete vom Browser oder Tablet in echte
 * Tipps, Zieh- und Scroll-Gesten gezielt auf dem zweiten Bildschirm (displayId).
 * Funktioniert ohne Root und ohne ADB, sobald der Bedienungshilfen-Dienst aktiv ist.
 */
class TouchInjector(
    private val displayWidth: Int,
    private val displayHeight: Int,
    private val displayIdProvider: () -> Int,
) {
    private var activePath: Path? = null
    private var downTimeMs: Long = 0L
    private var startX: Float = 0f
    private var startY: Float = 0f

    fun handleRemoteTouch(
        action: Int,
        @Suppress("UNUSED_PARAMETER") pointerId: Int,
        @Suppress("UNUSED_PARAMETER") toolType: Int,
        normX: Int,
        normY: Int,
        @Suppress("UNUSED_PARAMETER") normPressure: Int
    ) {
        val targetDisplayId = displayIdProvider()
        if (targetDisplayId <= 0) return

        val px = (normX / 65535f) * displayWidth
        val py = (normY / 65535f) * displayHeight
        val now = SystemClock.uptimeMillis()

        when (action) {
            0 -> { // DOWN
                downTimeMs = now
                startX = px
                startY = py
                activePath = Path().apply { moveTo(px, py) }
            }
            1 -> { // MOVE
                activePath?.lineTo(px, py)
            }
            2 -> { // UP -> komplette Tap- oder Swipe-Geste auf Display #2 ausführen
                val path = activePath ?: Path().apply { moveTo(px, py) }
                path.lineTo(px, py)
                val durationMs = (now - downTimeMs).coerceIn(25L, 900L)
                SecondaryTouchAccessibilityService.instance?.dispatchPathOnDisplay(
                    displayId = targetDisplayId,
                    path = path,
                    durationMs = durationMs
                )
                activePath = null
            }
            else -> {
                activePath = null
            }
        }
    }
}

class SecondaryTouchAccessibilityService : AccessibilityService() {
    override fun onServiceConnected() {
        instance = this
    }

    override fun onDestroy() {
        if (instance === this) instance = null
        super.onDestroy()
    }

    override fun onAccessibilityEvent(event: android.view.accessibility.AccessibilityEvent?) = Unit
    override fun onInterrupt() = Unit

    fun dispatchPathOnDisplay(displayId: Int, path: Path, durationMs: Long) {
        val stroke = GestureDescription.StrokeDescription(path, 0L, durationMs)
        val gesture = GestureDescription.Builder()
            .setDisplayId(displayId)
            .addStroke(stroke)
            .build()
        dispatchGesture(gesture, null, null)
    }

    companion object {
        @Volatile
        var instance: SecondaryTouchAccessibilityService? = null

        val isEnabled: Boolean
            get() = instance != null
    }
}
