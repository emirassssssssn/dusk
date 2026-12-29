package app.duskcord.xposed.phoenix

/**
 * Follows the start of the app and tells when Discord's Phoenix client starts in this process.
 *
 * Phoenix is the client of Discord without React Native. It runs in the app's usual process, with the app's own
 * application, so Duskcord's parts get their context there as in the other client. Discord's launcher activity decides
 * which client starts, and then starts Phoenix's host and Phoenix's main activity. Each of three signs shows that
 * Phoenix runs, as Discord never runs both clients in one process. See `docs/phoenix.md`.
 *
 * The signs can come from different threads, so they all hold one lock. [C] is the context and [A] the activity, so
 * the tests can use other types.
 */
internal class PhoenixStartup<C : Any, A : Any>(
    private val onStart: (context: C, sign: String) -> Unit,
    private val onActivity: (A) -> Unit,
) {
    private val lock = Any()

    /** True once a sign showed that Phoenix runs in this process. It stays true until the process ends. */
    @Volatile
    var active = false
        private set

    private var started = false

    /** Discord starts Phoenix's host. This comes before Phoenix's core and its activities. */
    fun hostStarts(application: C) = runs(application, "Discord starts Phoenix's host")

    /** Phoenix made the bridge to its core. Every start of Phoenix does so, also one for a notification. */
    fun bridgeCreated(context: C) = runs(context, "Phoenix made the bridge to its core")

    /** An activity of the app was created. Only Phoenix's activities are a sign. Only its main activity is given. */
    fun activityCreated(activity: A, className: String, application: C) {
        if (className !in ACTIVITIES) return
        runs(application, "Phoenix's activity $className was created")
        if (className == MAIN_ACTIVITY) onActivity(activity)
    }

    private fun runs(context: C, sign: String) {
        synchronized(lock) {
            active = true
            if (started) return
            started = true
        }
        onStart(context, sign)
    }

    companion object {
        /** Phoenix's main activity in Discord 360.9 and 361.7. Discord's launcher activity starts it. */
        const val MAIN_ACTIVITY = "com.discord.nativeapp.MainActivity"

        /** Phoenix's activities that only Discord's choice of Phoenix starts. */
        val ACTIVITIES = setOf(MAIN_ACTIVITY, "com.discord.nativeapp.ShareActivity")
    }
}
