package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.wire.WireException

/**
 * The style sheets on Phoenix's own screens, from the first batch of Phoenix's core on.
 *
 * The bundle hands the rules over with [show], from its own thread. [restyle], [refresh] and [coreChanged] run on
 * the thread of Phoenix's core. Batches that come before Duskcord knows Phoenix's props are kept and read once it
 * does, as the styler has to know every view.
 *
 * The notes for the log count views and rules. They hold nothing of a view and nothing of a sheet.
 */
internal class PhoenixStyles(
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    @Volatile
    private var styler: PhoenixStyler? = null

    @Volatile
    private var guard: StyleGuard? = null

    /** What the bundle asked for last. */
    @Volatile
    private var asked = StyleSet.NONE

    /** What the views follow: [asked], or no rules where the guard keeps them off. */
    @Volatile
    private var shown = StyleSet.NONE

    /** The set of rules that the log already says is off. */
    @Volatile
    private var toldOff: String? = null

    /** True if styles change nothing until the next start. */
    @Volatile
    var stopped = false
        private set

    /** Batches that came before the prop table was read. Guarded by itself. */
    private val early = ArrayList<ByteArray>()
    private var earlyBytes = 0
    private var earlyLost = false

    /** The set of rules on trial, when it first changed a view, and the batches since. */
    private var trial: String? = null
    private var trialStart = 0L
    private var trialBatches = 0

    /** Whether rules show, or will once the bundle hands some over. */
    val ready: Boolean get() = !stopped && styler != null

    /** How many views of Phoenix have a prop from a style. For tests and the log. */
    val styledViews: Int get() = styler?.styledViews ?: 0

    /** Lets styles read batches. Until then they are only kept. With [guard], a crash counts against rules that are new. */
    fun start(table: PropTable, guard: StyleGuard? = null) {
        this.guard = guard
        val styler = PhoenixStyler(table) { shown }
        this.styler = styler
        choose()
        info("Duskcord knows ${styler.props} props of Phoenix that a style can set, so style sheets can change Phoenix's screens")
    }

    /** Styles stay off Phoenix's screens until the next start. */
    fun stop() {
        stopped = true
        synchronized(early) {
            early.clear()
            earlyBytes = 0
        }
    }

    /** The rules of the style sheets changed. The views get them with the next [restyle] or [refresh]. */
    fun show(rules: StyleSet) {
        asked = rules
        choose()
    }

    private fun choose() {
        val asked = asked
        val allowed = asked.rules.isEmpty() || guard?.allows(asked.signature) != false
        val next = if (allowed) asked else StyleSet.NONE
        if (next === shown && allowed) return
        shown = next
        if (!allowed && toldOff != asked.signature) {
            toldOff = asked.signature
            warn("Phoenix closed by a crash while these ${asked.rules.size} style rules were new on its screens, so they stay off them. Other rules show")
        }
    }

    /** A new core of Phoenix starts, and its views start from nothing. */
    fun coreChanged() {
        styler?.reset()
        synchronized(early) {
            early.clear()
            earlyBytes = 0
            earlyLost = false
        }
    }

    /**
     * Reads a batch of Phoenix's core, the first [length] bytes. Returns the ops that go behind it, or null if the
     * batch stays as it came.
     */
    fun restyle(bytes: ByteArray, length: Int): ByteArray? {
        if (stopped) return null
        val styler = styler
        if (styler == null) {
            keepEarly(bytes, length)
            return null
        }
        return try {
            if (!replayEarly(styler)) return null
            styler.restyle(bytes, length).also(::count)
        } catch (e: WireException) {
            giveUp(e.message)
        }
    }

    /** A batch that brings the views on screen up to the rules, or null if no view changes. */
    fun refresh(): ByteArray? {
        if (stopped) return null
        val styler = styler ?: return null
        return try {
            if (!replayEarly(styler)) return null
            styler.refresh().also(::count)
        } catch (e: WireException) {
            giveUp(e.message)
        }
    }

    /** A batch that Duskcord can't read leaves the styler without the views it brought. */
    private fun giveUp(reason: String?): ByteArray? {
        stop()
        guard?.leave()
        warn("Duskcord couldn't read a batch of Phoenix's core for the style sheets, so they change nothing more until the next start: $reason")
        return null
    }

    /** Counts a batch for the trial of rules that are new. [ops] is what the styles added to it. */
    private fun count(ops: ByteArray?) {
        val guard = guard ?: return
        val shown = shown
        if (shown.rules.isEmpty()) {
            if (trial != null) {
                trial = null
                guard.leave()
            }
            return
        }

        if (trial != shown.signature) {
            // The rules of before show no more, so what comes isn't theirs
            if (trial != null) {
                trial = null
                guard.leave()
            }
            // Rules count from the first view that they change
            if (ops == null || guard.isProven(shown.signature)) return
            trial = shown.signature
            trialStart = clock()
            trialBatches = 0
            guard.enter(shown.signature)
            info("${shown.rules.size} style rules change Phoenix's screens for the first time")
            return
        }

        trialBatches++
        if (trialBatches >= TRIAL_BATCHES && clock() - trialStart >= TRIAL_MS) {
            guard.prove(shown.signature)
            // Trusted from here on. The same signature never goes on trial again in this run.
            trial = null
            info("The style rules showed on Phoenix's screens without a crash")
        }
    }

    private fun replayEarly(styler: PhoenixStyler): Boolean {
        val batches: List<ByteArray>
        synchronized(early) {
            if (earlyLost) {
                earlyLost = false
                stopped = true
                warn("Phoenix drew more than Duskcord keeps before it knew Phoenix's props, so style sheets change nothing until the next start")
                return false
            }
            if (early.isEmpty()) return true
            batches = ArrayList(early)
            early.clear()
            earlyBytes = 0
        }
        for (batch in batches) styler.learn(batch, batch.size)
        return true
    }

    private fun keepEarly(bytes: ByteArray, length: Int) {
        if (length < 0 || length > bytes.size) return
        synchronized(early) {
            if (earlyLost) return
            if (earlyBytes + length > EARLY_BYTES) {
                // What is on screen can't be told from a part of the batches
                early.clear()
                earlyBytes = 0
                earlyLost = true
                return
            }
            early += bytes.copyOf(length)
            earlyBytes += length
        }
    }

    companion object {
        private const val EARLY_BYTES = 6 * 1024 * 1024

        /** How long rules that are new have to show, and over how many batches, before a crash isn't theirs. */
        const val TRIAL_MS = 15_000L
        const val TRIAL_BATCHES = 20
    }
}
