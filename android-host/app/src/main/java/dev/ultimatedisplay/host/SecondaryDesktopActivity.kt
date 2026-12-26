package dev.ultimatedisplay.host

import android.app.ActivityOptions
import android.app.Presentation
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.Button
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import androidx.activity.ComponentActivity
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Erstellt die gemeinsame Desktop-Oberfläche für den Zweitbildschirm (Display #2)
 * inklusive Live-Uhr (100ms Takt für konstanten Frame-Fluss), Touch-Test und App-Starter.
 */
internal object SecondaryDesktopUi {
    data class Handles(
        val root: View,
        val clockView: TextView,
        val pulseView: TextView
    )

    fun build(context: Context, displayId: Int, lanUrl: String): Handles {
        var tapCount = 0

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(48, 36, 48, 36)
        }

        val topBar = LinearLayout(context).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            )
        }

        val titleCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
        }
        titleCol.addView(TextView(context).apply {
            text = "UltimateDisplay · Zweitbildschirm (Display #$displayId)"
            textSize = 22f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        titleCol.addView(TextView(context).apply {
            text = "Browser: $lanUrl  ·  1920×1200"
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
        })

        val rightCol = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.END
        }
        val clock = TextView(context).apply {
            text = "00:00:00"
            textSize = 24f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setTextColor(Color.parseColor("#60A5FA"))
        }
        val pulse = TextView(context).apply {
            text = "Live · Takt #0"
            textSize = 11f
            setTypeface(Typeface.MONOSPACE, Typeface.NORMAL)
            setTextColor(Color.parseColor("#34D399"))
        }
        rightCol.addView(clock)
        rightCol.addView(pulse)

        topBar.addView(titleCol)
        topBar.addView(rightCol)
        root.addView(topBar)

        val testBtn = Button(context).apply {
            text = "Touch-Rückkanal testen (0 Tipps)"
            isAllCaps = false
            setTextColor(Color.WHITE)
            background = roundedBg("#2563EB", 14f)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = 22
                bottomMargin = 22
            }
            setPadding(32, 18, 32, 18)
            setOnClickListener {
                tapCount++
                text = "Touch funktioniert! ($tapCount Tipps empfangen)"
            }
        }
        root.addView(testBtn)

        root.addView(TextView(context).apply {
            text = "Apps auf diesem Zweitbildschirm öffnen:"
            textSize = 15f
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(0, 6, 0, 14)
        })

        val scroll = ScrollView(context).apply {
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        val grid = GridLayout(context).apply {
            columnCount = 4
            useDefaultMargins = true
        }

        val pm = context.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = pm.queryIntentActivities(mainIntent, 0)
            .filter { it.activityInfo.packageName != context.packageName }
            .sortedBy { it.loadLabel(pm).toString().lowercase(Locale.GERMANY) }
            .take(28)

        for (info in apps) {
            val label = info.loadLabel(pm).toString()
            val pkgName = info.activityInfo.packageName
            val btn = Button(context).apply {
                text = label
                isAllCaps = false
                textSize = 13f
                setTextColor(Color.parseColor("#F8FAFC"))
                background = roundedBg("#1E293B", 12f)
                setPadding(20, 22, 20, 22)
                layoutParams = GridLayout.LayoutParams().apply {
                    width = 0
                    columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                    setMargins(8, 8, 8, 8)
                }
                setOnClickListener {
                    launchAppOnDisplay(context, pkgName, displayId)
                }
            }
            grid.addView(btn)
        }

        scroll.addView(grid)
        root.addView(scroll)
        return Handles(root, clock, pulse)
    }

    private fun launchAppOnDisplay(context: Context, packageName: String, displayId: Int) {
        val launchIntent = context.packageManager.getLaunchIntentForPackage(packageName) ?: return
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or
                Intent.FLAG_ACTIVITY_MULTIPLE_TASK
        )
        val options = ActivityOptions.makeBasic().setLaunchDisplayId(displayId)
        try {
            context.startActivity(launchIntent, options.toBundle())
        } catch (_: Throwable) {
            // App unterstützt kein externes Display
        }
    }

    private fun roundedBg(hex: String, radius: Float): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(hex))
            cornerRadius = radius
        }
    }
}

/**
 * Offizieller Android-Presentation-Renderer, gebunden an den Activity-Context von MainActivity.
 * Zeichnet auf Android 12–16 garantiert direkt auf das VirtualDisplay ohne Overlay-Rechte
 * und ohne das Hauptdisplay des Smartphones zu überdecken.
 */
class SecondaryDesktopPresentation(
    activityContext: Context,
    display: Display,
    private val lanUrl: String,
) : Presentation(activityContext, display) {

    private val uiHandler = Handler(Looper.getMainLooper())
    private var handles: SecondaryDesktopUi.Handles? = null
    private var tick = 0

    private val ticker = object : Runnable {
        override fun run() {
            val h = handles ?: return
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.GERMANY)
            h.clockView.text = fmt.format(Date())
            tick++
            h.pulseView.text = "Live · Takt #$tick"
            uiHandler.postDelayed(this, 100L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val built = SecondaryDesktopUi.build(context, display.displayId, lanUrl)
        handles = built
        setContentView(built.root)
    }

    override fun onStart() {
        super.onStart()
        uiHandler.post(ticker)
    }

    override fun onStop() {
        uiHandler.removeCallbacks(ticker)
        super.onStop()
    }
}

/**
 * Optionale eigenständige Desktop-Activity für Display #2 (wenn Entwickleroption
 * „Aktivitäten auf sekundärem Display erlauben“ aktiv ist).
 */
class SecondaryDesktopActivity : ComponentActivity() {

    private val uiHandler = Handler(Looper.getMainLooper())
    private var handles: SecondaryDesktopUi.Handles? = null
    private var tick = 0

    private val ticker = object : Runnable {
        override fun run() {
            val h = handles ?: return
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.GERMANY)
            h.clockView.text = fmt.format(Date())
            tick++
            h.pulseView.text = "Live · Takt #$tick"
            uiHandler.postDelayed(this, 100L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val lanUrl = intent.getStringExtra("lan_url") ?: "http://${HostStreamService.findLanIpAddress()}:8765"
        val targetDisplayId = display?.displayId ?: intent.getIntExtra("display_id", HostStreamService.activeDisplayId)
        val built = SecondaryDesktopUi.build(this, targetDisplayId, lanUrl)
        handles = built
        setContentView(built.root)
    }

    override fun onResume() {
        super.onResume()
        uiHandler.post(ticker)
    }

    override fun onPause() {
        uiHandler.removeCallbacks(ticker)
        super.onPause()
    }
}
