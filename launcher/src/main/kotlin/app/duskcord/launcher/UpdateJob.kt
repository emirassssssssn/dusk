package app.duskcord.launcher

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.job.JobInfo
import android.app.job.JobParameters
import android.app.job.JobScheduler
import android.app.job.JobService
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.util.Log
import app.duskcord.launcher.ui.UpdatesActivity
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/** Looks for updates once a day, and tells the user about new ones. Only if they turned that on. */
class UpdateJob : JobService() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)

    override fun onStartJob(parameters: JobParameters): Boolean {
        val model = (application as LauncherApp).model
        scope.launch {
            try {
                // A new Duskcord comes with the Discord that the user follows, so it says enough.
                val update = quietly("Duskcord") { model.findUpdateQuietly() }
                val discord = if (update == null) quietly("Discord") { model.findDiscordQuietly() } else null
                val version = update?.let { "${it.javaClass.simpleName} ${it.versionName}" }
                    ?: discord?.let { "Discord ${it.code}" }
                model.journal.add("Daily update check: ${version ?: "nothing new"}")
                if (version != null && version != model.preferences.notifiedVersion) {
                    val context = Language.wrap(this@UpdateJob, model.preferences)
                    val isTest = update?.channel == Channel.TEST
                    val title = when (update) {
                        is Update.Parts -> context.getString(
                            if (isTest) R.string.notification_duskcord_test else R.string.notification_duskcord,
                            update.versionName,
                        )
                        is Update.Launcher -> context.getString(
                            if (isTest) R.string.notification_launcher_test else R.string.notification_launcher,
                            update.versionName,
                        )
                        null -> context.getString(R.string.notification_discord, discord!!.label)
                    }
                    notify(context, title)
                    model.preferences.notifiedVersion = version
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                // Tomorrow is another day.
                Log.i("Duskcord", "Couldn't look for updates", e)
            }
            jobFinished(parameters, false)
        }
        return true
    }

    override fun onStopJob(parameters: JobParameters): Boolean {
        scope.cancel()
        return true
    }

    override fun onDestroy() {
        scope.cancel()
        super.onDestroy()
    }

    /** One of the checks. If its server can't be reached, the other one can still find something. */
    private suspend fun <T> quietly(what: String, check: suspend () -> T?): T? = try {
        check()
    } catch (e: CancellationException) {
        throw e
    } catch (e: Exception) {
        Log.i("Duskcord", "Couldn't look for a new $what", e)
        null
    }

    private fun notify(context: Context, title: String) {
        val notifications = getSystemService(NotificationManager::class.java)
        val updates = Intent(this, UpdatesActivity::class.java).putExtra(UpdatesActivity.EXTRA_CHECK, true)
        val screens = arrayOf(Intent(this, MainActivity::class.java), updates)
        screens.first().addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        notifications.createNotificationChannel(
            NotificationChannel(
                CHANNEL,
                context.getString(R.string.notification_channel),
                NotificationManager.IMPORTANCE_DEFAULT,
            ),
        )
        notifications.notify(
            JOB,
            Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_mark)
                .setColor(getColor(R.color.lavender))
                .setContentTitle(title)
                .setContentText(context.getString(R.string.notification_body))
                .setContentIntent(PendingIntent.getActivities(this, 0, screens, PendingIntent.FLAG_IMMUTABLE))
                .setAutoCancel(true)
                .build(),
        )
    }

    companion object {
        private const val JOB = 1
        private const val CHANNEL = "updates"

        /** Turns the daily check on or off, as the user wants it. Doesn't disturb one that is planned already. */
        internal fun schedule(context: Context, model: LauncherModel) {
            val isWanted = model.canUpdate && model.preferences.notify && mayNotify(context)
            val jobs = context.getSystemService(JobScheduler::class.java)
            if (!isWanted) return jobs.cancel(JOB)
            if (jobs.getPendingJob(JOB) != null) return
            jobs.schedule(
                JobInfo.Builder(JOB, ComponentName(context, UpdateJob::class.java))
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                    .setPeriodic(TimeUnit.DAYS.toMillis(1))
                    .setPersisted(true)
                    .build(),
            )
        }

        /** Whether Android lets the launcher show notifications. */
        fun mayNotify(context: Context): Boolean {
            val isGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
                context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            return isGranted && context.getSystemService(NotificationManager::class.java).areNotificationsEnabled()
        }
    }
}
