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
import android.view.ViewGroup
import android.widget.Button
import android.widget.GridLayout
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * Rendert sofort eine echte Desktop-Oberfläche + App-Starter auf dem zweiten Bildschirm,
 * sodass im Browser und auf dem Tablet unmittelbar ein klares Bild erscheint und jede
 * installierte App mit einem Tipp direkt auf Display #2 geöffnet werden kann.
 */
class SecondaryDesktopPresentation(
    private val hostContext: Context,
    private val targetDisplay: Display,
    private val lanUrl: String
) : Presentation(hostContext, targetDisplay) {

    private val uiHandler = Handler(Looper.getMainLooper())
    private var clockView: TextView? = null
    private var tapCount = 0

    private val clockTicker = object : Runnable {
        override fun run() {
            val fmt = SimpleDateFormat("HH:mm:ss", Locale.GERMANY)
            clockView?.text = fmt.format(Date())
            uiHandler.postDelayed(this, 1000L)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(context).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#0F172A"))
            setPadding(48, 36, 48, 36)
        }

        // Top Bar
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
            text = "UltimateDisplay · Zweitbildschirm (Display #${targetDisplay.displayId})"
            textSize = 22f
            setTypeface(Typeface.SANS_SERIF, Typeface.BOLD)
            setTextColor(Color.WHITE)
        })
        titleCol.addView(TextView(context).apply {
            text = "LAN Browser: $lanUrl  ·  1920×1200 @ 60 Hz (H264)"
            textSize = 13f
            setTextColor(Color.parseColor("#94A3B8"))
        })

        val clock = TextView(context).apply {
            textSize = 24f
            setTypeface(Typeface.MONOSPACE, Typeface.BOLD)
            setTextColor(Color.parseColor("#60A5FA"))
        }
        clockView = clock

        topBar.addView(titleCol)
        topBar.addView(clock)
        root.addView(topBar)

        // Touch-Test Button
        val testBtn = Button(context).apply {
            text = "Touch-Rückkanal testen (0 Tipps)"
            setTextColor(Color.WHITE)
            background = roundedBg("#2563EB", 16f)
            layoutParams = LinearLayout.LayoutParams(
                ViewGroup.LayoutParams.WRAP_CONTENT,
                ViewGroup.LayoutParams.WRAP_CONTENT
            ).apply {
                topMargin = 24
                bottomMargin = 24
            }
            setPadding(32, 18, 32, 18)
            setOnClickListener {
                tapCount++
                text = "Touch funktioniert! ($tapCount Tipps empfangen)"
            }
        }
        root.addView(testBtn)

        // App-Starter Überschrift
        root.addView(TextView(context).apply {
            text = "Apps direkt auf diesem Zweitbildschirm öffnen:"
            textSize = 15f
            setTextColor(Color.parseColor("#CBD5E1"))
            setPadding(0, 8, 0, 16)
        })

        // Scrollbare App-Liste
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

        val pm = hostContext.packageManager
        val mainIntent = Intent(Intent.ACTION_MAIN, null).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }
        val apps = pm.queryIntentActivities(mainIntent, 0)
            .filter { it.activityInfo.packageName != hostContext.packageName }
            .sortedBy { it.loadLabel(pm).toString().lowercase(Locale.GERMANY) }
            .take(24)

        for (info in apps) {
            val label = info.loadLabel(pm).toString()
            val pkgName = info.activityInfo.packageName
            val btn = Button(context).apply {
                text = label
                isAllCaps = false
                textSize = 13f
                setTextColor(Color.parseColor("#F8FAFC"))
                background = roundedBg("#1E293B", 14f)
                setPadding(24, 24, 24, 24)
                layoutParams = GridLayout.LayoutParams().apply {
                    width = 0
                    columnSpec = GridLayout.spec(GridLayout.UNDEFINED, 1f)
                    setMargins(10, 10, 10, 10)
                }
                setOnClickListener {
                    launchAppOnSecondaryDisplay(pkgName)
                }
            }
            grid.addView(btn)
        }

        scroll.addView(grid)
        root.addView(scroll)
        setContentView(root)
        uiHandler.post(clockTicker)
    }

    private fun launchAppOnSecondaryDisplay(packageName: String) {
        val launchIntent = hostContext.packageManager.getLaunchIntentForPackage(packageName) ?: return
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK or
                Intent.FLAG_ACTIVITY_LAUNCH_ADJACENT or
                Intent.FLAG_ACTIVITY_MULTIPLE_TASK
        )
        val options = ActivityOptions.makeBasic().setLaunchDisplayId(targetDisplay.displayId)
        try {
            hostContext.startActivity(launchIntent, options.toBundle())
        } catch (_: Throwable) {
            // Manche Apps verbieten Sekundärdisplays
        }
    }

    private fun roundedBg(hex: String, radius: Float): GradientDrawable {
        return GradientDrawable().apply {
            setColor(Color.parseColor(hex))
            cornerRadius = radius
        }
    }

    override fun onStop() {
        uiHandler.removeCallbacks(clockTicker)
        super.onStop()
    }
}
