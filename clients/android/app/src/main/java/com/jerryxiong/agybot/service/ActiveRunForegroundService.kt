package com.jerryxiong.agybot.service

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import com.jerryxiong.agybot.MainActivity
import com.jerryxiong.agybot.R

/**
 * Smart on-demand foreground service:
 * - Idle background: NEVER runs (zero battery / zero notification clutter).
 * - Active streaming run or pending remote tool approval while app is backgrounded:
 *   keeps SSE alive briefly with a live status/approval notification and stops itself immediately once done.
 */
class ActiveRunForegroundService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }

        ensureChannels(this)
        val botName = intent?.getStringExtra(EXTRA_BOT_NAME).orEmpty().ifBlank { "Agy Bot" }
        val isApproval = intent?.getBooleanExtra(EXTRA_IS_APPROVAL, false) == true

        val notification = buildNotification(botName = botName, isApproval = isApproval)
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC,
                )
            } else {
                startForeground(NOTIFICATION_ID, notification)
            }
        } catch (_: Exception) {
            stopSelf()
        }
        return START_NOT_STICKY
    }

    private fun buildNotification(botName: String, isApproval: Boolean): Notification {
        val launchIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )

        val channelId = if (isApproval) CHANNEL_APPROVAL else CHANNEL_ACTIVE_RUN
        val title = if (isApproval) {
            getString(R.string.notif_approval_title)
        } else {
            getString(R.string.notif_running_title, botName)
        }
        val body = if (isApproval) {
            getString(R.string.notif_approval_body, botName)
        } else {
            getString(R.string.notif_running_body)
        }

        return NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_launcher_foreground)
            .setContentTitle(title)
            .setContentText(body)
            .setOngoing(!isApproval)
            .setOnlyAlertOnce(!isApproval)
            .setContentIntent(pendingIntent)
            .setPriority(if (isApproval) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_LOW)
            .build()
    }

    companion object {
        private const val CHANNEL_ACTIVE_RUN = "agy_active_run"
        private const val CHANNEL_APPROVAL = "agy_tool_approval"
        private const val NOTIFICATION_ID = 87901
        private const val ACTION_START = "com.jerryxiong.agybot.action.START_GUARD"
        private const val ACTION_STOP = "com.jerryxiong.agybot.action.STOP_GUARD"
        private const val EXTRA_BOT_NAME = "extra_bot_name"
        private const val EXTRA_IS_APPROVAL = "extra_is_approval"

        fun ensureChannels(context: Context) {
            val nm = context.getSystemService(NotificationManager::class.java) ?: return
            val runChannel = NotificationChannel(
                CHANNEL_ACTIVE_RUN,
                context.getString(R.string.notif_channel_active_run),
                NotificationManager.IMPORTANCE_LOW,
            ).apply {
                description = context.getString(R.string.notif_channel_active_run_desc)
            }
            val approvalChannel = NotificationChannel(
                CHANNEL_APPROVAL,
                context.getString(R.string.notif_channel_approval),
                NotificationManager.IMPORTANCE_HIGH,
            ).apply {
                description = context.getString(R.string.notif_channel_approval_desc)
            }
            nm.createNotificationChannel(runChannel)
            nm.createNotificationChannel(approvalChannel)
        }

        fun startOrUpdate(context: Context, botName: String, isApproval: Boolean) {
            val intent = Intent(context, ActiveRunForegroundService::class.java).apply {
                action = ACTION_START
                putExtra(EXTRA_BOT_NAME, botName)
                putExtra(EXTRA_IS_APPROVAL, isApproval)
            }
            runCatching {
                context.startForegroundService(intent)
            }
        }

        fun stop(context: Context) {
            val intent = Intent(context, ActiveRunForegroundService::class.java).apply {
                action = ACTION_STOP
            }
            runCatching {
                context.stopService(intent)
            }
        }
    }
}
