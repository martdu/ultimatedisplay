package dev.ultimatedisplay.host

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import androidx.core.app.NotificationCompat
import androidx.core.app.RemoteInput

object PairingNotificationHelper {
    const val CHANNEL_ID = "ultimatedisplay_pairing"
    const val NOTIF_ID = 202
    const val KEY_PAIRING_CODE = "ud_pairing_code"

    @Volatile
    var discoveredPairingPort: Int = -1

    @Volatile
    var lastPairingStatus: String = ""

    private var activeNsd: NsdManager? = null
    private var activeListener: NsdManager.DiscoveryListener? = null

    fun startPairingSearchAndNotify(context: Context) {
        stopPairingSearch()
        discoveredPairingPort = -1
        lastPairingStatus = "Suche WLAN-Debugging-Pairing-Dienst…"

        val nsd = context.getSystemService(Context.NSD_SERVICE) as? NsdManager
        if (nsd != null) {
            val listener = object : NsdManager.DiscoveryListener {
                override fun onDiscoveryStarted(regType: String) = Unit
                override fun onServiceFound(serviceInfo: NsdServiceInfo) {
                    @Suppress("DEPRECATION")
                    nsd.resolveService(serviceInfo, object : NsdManager.ResolveListener {
                        override fun onResolveFailed(si: NsdServiceInfo, errorCode: Int) = Unit
                        override fun onServiceResolved(resolved: NsdServiceInfo) {
                            if (resolved.port > 0) {
                                discoveredPairingPort = resolved.port
                                lastPairingStatus = "Pairing-Dienst gefunden (Port ${resolved.port}) — Code eingeben!"
                                showReplyNotification(
                                    context,
                                    "Pairing-Dienst bereit (Port ${resolved.port})",
                                    "Tippe hier auf „Code eingeben“ und gib den 6-stelligen Code ein."
                                )
                            }
                        }
                    })
                }
                override fun onServiceLost(serviceInfo: NsdServiceInfo) = Unit
                override fun onDiscoveryStopped(serviceType: String) = Unit
                override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
                override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) = Unit
            }
            try {
                nsd.discoverServices("_adb-tls-pairing._tcp.", NsdManager.PROTOCOL_DNS_SD, listener)
                activeNsd = nsd
                activeListener = listener
            } catch (_: Throwable) {
            }
        }

        showReplyNotification(
            context,
            "UltimateDisplay koppeln",
            "Öffne WLAN-Debugging → „Gerät mit Pairing-Code koppeln“ und gib den Code hier ein."
        )
    }

    fun stopPairingSearch() {
        val nsd = activeNsd
        val listener = activeListener
        activeNsd = null
        activeListener = null
        if (nsd != null && listener != null) {
            try {
                nsd.stopServiceDiscovery(listener)
            } catch (_: Throwable) {
            }
        }
    }

    fun showReplyNotification(context: Context, title: String, text: String) {
        val nm = context.getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(
            NotificationChannel(CHANNEL_ID, "WLAN-Debugging Kopplung", NotificationManager.IMPORTANCE_HIGH)
        )

        val remoteInput = RemoteInput.Builder(KEY_PAIRING_CODE)
            .setLabel("6-stelliger Pairing-Code")
            .build()

        val replyIntent = Intent(context, PairingReplyReceiver::class.java)
        val replyPendingIntent = PendingIntent.getBroadcast(
            context,
            202,
            replyIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE
        )

        val action = NotificationCompat.Action.Builder(
            android.R.drawable.ic_menu_send,
            "Code eingeben",
            replyPendingIntent
        ).addRemoteInput(remoteInput).build()

        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle(title)
            .setContentText(text)
            .setOngoing(true)
            .addAction(action)
            .build()

        nm.notify(NOTIF_ID, notif)
    }

    fun showResultNotification(context: Context, title: String, text: String) {
        val nm = context.getSystemService(NotificationManager::class.java)
        val notif = NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_sys_data_bluetooth)
            .setContentTitle(title)
            .setContentText(text)
            .setAutoCancel(true)
            .build()
        nm.notify(NOTIF_ID, notif)
    }
}

class PairingReplyReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val results = RemoteInput.getResultsFromIntent(intent) ?: return
        val code = results.getCharSequence(PairingNotificationHelper.KEY_PAIRING_CODE)?.toString()?.trim() ?: return
        val pendingResult = goAsync()

        Thread({
            try {
                var port = PairingNotificationHelper.discoveredPairingPort
                if (port <= 0) {
                    port = LocalAdbManager.discoverLocalServicePort(context, "_adb-tls-pairing._tcp.", 3000L)
                }
                if (port <= 0) {
                    PairingNotificationHelper.lastPairingStatus =
                        "Pairing-Port nicht erkannt — bitte „Gerät mit Pairing-Code koppeln“ offen lassen."
                    PairingNotificationHelper.showReplyNotification(
                        context,
                        "Pairing-Port nicht gefunden",
                        "Bitte Pairing-Dialog offen lassen und Code erneut eingeben."
                    )
                    return@Thread
                }

                val res = runCatching {
                    LocalAdbManager.getInstance(context).pairLocal(context, port, code).getOrThrow()
                }
                if (res.isSuccess) {
                    PairingNotificationHelper.stopPairingSearch()
                    PairingNotificationHelper.lastPairingStatus = "Erfolgreich gekoppelt! Bereit für Android-Desktop."
                    PairingNotificationHelper.showResultNotification(
                        context,
                        "UltimateDisplay gekoppelt!",
                        "Zurück zur App wechseln und „Echten Android-Desktop starten“ tippen."
                    )
                } else {
                    val e = res.exceptionOrNull()
                    val err = "${e?.javaClass?.simpleName}: ${e?.message ?: "Unbekannter Fehler"}"
                    PairingNotificationHelper.lastPairingStatus = "Kopplung fehlgeschlagen: $err"
                    PairingNotificationHelper.showReplyNotification(
                        context,
                        "Kopplung fehlgeschlagen",
                        "$err — Code erneut eingeben."
                    )
                }
            } finally {
                pendingResult.finish()
            }
        }, "ud-pairing-reply").start()
    }
}
