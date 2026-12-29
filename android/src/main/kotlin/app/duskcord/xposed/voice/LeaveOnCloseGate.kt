package app.duskcord.xposed.voice

import java.lang.ref.WeakReference
import java.util.concurrent.atomic.AtomicLong
import java.util.concurrent.atomic.AtomicReference

/**
 * Decides whether a swipe of the app from the recent apps is told to JS, which then leaves voice.
 *
 * JS turns the feature on, and only the JS that did so is told. A new JS reads the switch of
 * the user by itself and turns the feature on again.
 */
class LeaveOnCloseGate(private val now: () -> Long = System::currentTimeMillis) {
    private val owner = AtomicReference<WeakReference<Any>?>(null)
    private val lastTold = AtomicLong(NEVER)

    /** Whether the feature is on for any JS. */
    val isOn: Boolean get() = owner.get()?.get() != null

    /**
     * Turns the feature on or off for the JS of [instance].
     * Stays off without an instance, as nobody could be told.
     */
    fun set(enabled: Boolean, instance: Any?) {
        owner.set(if (enabled && instance != null) WeakReference(instance) else null)
    }

    /**
     * Returns whether to tell JS now. Every service of the app hears of one swipe, so only the
     * first one within [WINDOW_MS] tells.
     *
     * @param current The JS that runs now.
     */
    fun shouldTell(current: Any?): Boolean {
        val told = owner.get()?.get() ?: return false
        if (told !== current) return false

        val time = now()
        val last = lastTold.get()
        if (last != NEVER && time - last in 0 until WINDOW_MS) return false

        return lastTold.compareAndSet(last, time)
    }

    companion object {
        /** Calls closer together than this belong to one swipe. */
        const val WINDOW_MS = 2_000L

        private const val NEVER = Long.MIN_VALUE
    }
}
