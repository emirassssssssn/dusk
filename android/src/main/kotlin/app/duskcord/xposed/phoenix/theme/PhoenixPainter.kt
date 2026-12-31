package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.wire.WireException

/**
 * What [PhoenixPainter.paint] made of a batch: the batches that have to reach Phoenix's Java side [before] it, and the
 * batch in the colors of the theme, or null if the batch stays as it came.
 */
internal class Painted(val before: List<ByteArray>, val batch: ByteArray?)

/**
 * Shows a theme on the screens that Phoenix draws itself. See `docs/phoenix.md`.
 *
 * Phoenix's core takes its colors from tables inside its own code, where Duskcord can't change them. But every color
 * comes past Duskcord on its way to the screen, as a number in a UI batch. So the painter replaces each color that the
 * theme changes, by its value, see [PhoenixColors]. Nothing else of a batch changes, and it keeps its length.
 *
 * The core has four sets of colors, one for each of Discord's own themes, called bases. The painter tells the base
 * from colors that only one base has. Until such colors came, it takes [guess].
 *
 * A view keeps its colors, so the painter remembers the colors of all views in a [ColorMirror]. When the theme or the
 * base changes, it sends them again in the new colors.
 *
 * Views by their ids: Phoenix's own ones are painted for the base. The ones of Duskcord's pages that are written in
 * Kotlin use the colors of Phoenix's Dark or Light theme, so they are painted for that one. The ones that Duskcord's
 * scripts draw already have the colors of the theme and stay as they are.
 *
 * [paint], [flush] and [coreChanged] run on the thread of Phoenix's core. The rest can come from any thread.
 */
internal class PhoenixPainter(
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
    private val clock: () -> Long = System::currentTimeMillis,
    mirror: ColorMirror = ColorMirror(),
) {
    @Volatile
    private var props: ColorProps? = null

    @Volatile
    private var guard: PaintGuard? = null

    /** The colors that should show. The views on screen get them with the next [paint] or [flush]. */
    @Volatile
    var colors: PhoenixColors = PhoenixColors.NONE

    /** Hears the base that Phoenix shows, once it is known and when it changes. Runs on the core's thread. */
    @Volatile
    var onBase: (String) -> Unit = {}

    /** The base to paint for until the colors of a batch tell it. */
    @Volatile
    var guess: String = PhoenixColors.DEFAULT_BASE

    /** Whether Duskcord's pages that are written in Kotlin use the colors of Phoenix's Light theme. */
    @Volatile
    var lightPages = false

    /** True if nothing gets painted until the next start: after [stop], or after a batch that Duskcord can't read. */
    @Volatile
    var stopped = false
        private set

    /** The base that the colors of Phoenix's batches told, or null before any did. */
    @Volatile
    var base: String? = null
        private set

    private val scan = BatchScan()
    private val mirror = mirror
    private var hits = IntArray(0)

    /** What the views on screen show: the colors, and what they were painted for. */
    private var shown = PhoenixColors.NONE
    private var shownBase: String? = null
    private var shownGuess = guess
    private var shownLightPages = false

    /** Batches that came before the prop table was read. They go into the mirror once it is. Guarded by itself. */
    private val early = ArrayList<ByteArray>()
    private var earlyBytes = 0
    private var earlyLost = false

    private var toldFull = false
    private var proven = true
    private var trialStart = 0L
    private var trialBatches = 0

    /**
     * Lets the painter read batches. Until then it only keeps them. With [guard], a crash of Phoenix counts against
     * themes while they are new on this phone.
     */
    fun start(table: PropTable, guard: PaintGuard? = null) {
        val props = ColorProps(table)
        this.guard = guard
        proven = guard?.proven != false
        this.props = props
        info("Duskcord knows ${props.size} props of Phoenix that hold colors, so themes can show on Phoenix's screens")
    }

    /** Themes stay off Phoenix's screens until the next start. */
    fun stop() {
        stopped = true
        synchronized(early) {
            early.clear()
            earlyBytes = 0
        }
    }

    /** Whether [paint] changes batches, now or once the colors of a theme come. */
    val ready: Boolean get() = !stopped && props != null

    /** A new core of Phoenix starts, and its views start from nothing. */
    fun coreChanged() {
        mirror.clear()
        synchronized(early) {
            early.clear()
            earlyBytes = 0
            earlyLost = false
        }
    }

    /** The batches that bring the views on screen up to the colors that should show. Empty if they already do. */
    fun flush(): List<ByteArray> {
        if (stopped) return emptyList()
        val props = props ?: return emptyList()
        return try {
            sync(props).also { countForTrial(it.isNotEmpty()) }
        } catch (e: WireException) {
            giveUp(e.message)
        }
    }

    /**
     * Paints the batch in the first [length] bytes. Returns null if nothing has to change and nothing has to come
     * before it.
     */
    fun paint(bytes: ByteArray, length: Int): Painted? {
        if (stopped) return null
        val props = props
        if (props == null) {
            keepEarly(bytes, length)
            return null
        }

        return try {
            val before = ArrayList<ByteArray>()
            before += sync(props)

            scan.scan(bytes, length, props)
            // The views from before this batch change to the new base first
            if (detect()) before += sync(props)
            mirror.apply(scan, bytes, ::isKept)
            if (mirror.overflowed && !toldFull) {
                toldFull = true
                warn("Phoenix shows more views than Duskcord keeps the colors of, so a change of the theme can miss some of them")
            }

            val batch = build(bytes, length)
            countForTrial(batch != null || before.isNotEmpty())
            if (batch == null && before.isEmpty()) null else Painted(before, batch)
        } catch (e: WireException) {
            giveUp(e.message).takeIf { it.isNotEmpty() }?.let { Painted(it, null) }
        }
    }

    // region The colors that show

    private fun isKept(node: Int) = node < JS_FIRST

    /** The palette for a view while [colors] show, or null if the view keeps the colors it came with. */
    private fun paletteFor(colors: PhoenixColors, node: Int, base: String?, guess: String, lightPages: Boolean): Palette? = when {
        !colors.paints || node >= JS_FIRST -> null
        node >= OWN_FIRST -> colors.palette(if (lightPages) PhoenixColors.LIGHT_BASE else PhoenixColors.DEFAULT_BASE)
        else -> colors.palette(base ?: guess)
    }

    /** Sends the kept views again if the colors that should show, or what they are painted for, changed. */
    private fun sync(props: ColorProps): List<ByteArray> {
        replayEarly(props)

        val wanted = colors
        // The colors came after the views that are on screen, as on the first start with a theme
        if (base == null && wanted !== shown) detectKept(wanted)
        val base = base
        val guess = guess
        val lightPages = lightPages
        if (wanted === shown && base == shownBase && guess == shownGuess && lightPages == shownLightPages) return emptyList()

        val old = shown
        val oldBase = shownBase
        val oldGuess = shownGuess
        val oldLightPages = shownLightPages
        shown = wanted
        shownBase = base
        shownGuess = guess
        shownLightPages = lightPages
        if (!old.paints && !wanted.paints) return emptyList()

        val batches = mirror.repaint(
            before = { node -> paletteFor(old, node, oldBase, oldGuess, oldLightPages) },
            after = { node -> paletteFor(wanted, node, base, guess, lightPages) },
        )
        if (wanted !== old) {
            val what = if (wanted.paints) "a theme" else "Discord's own colors"
            info("Phoenix's screens show $what now. ${mirror.views} views on them hold colors")
        }
        return batches
    }

    private fun replayEarly(props: ColorProps) {
        val batches: List<ByteArray>
        val lost: Boolean
        synchronized(early) {
            if (early.isEmpty() && !earlyLost) return
            batches = ArrayList(early)
            lost = earlyLost
            early.clear()
            earlyBytes = 0
            earlyLost = false
        }
        for (batch in batches) {
            scan.scan(batch, batch.size, props)
            detect()
            mirror.apply(scan, batch, ::isKept)
        }
        val count = if (batches.size == 1) "the batch" else "the ${batches.size} batches"
        val more = if (lost) ", but not the ones before them, which were too many to keep" else ""
        info("Duskcord read $count that came before it knew Phoenix's props$more")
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

    /**
     * Tells the base from the colors of Phoenix's own views in the scanned batch. Returns whether it changed.
     *
     * A base wins with [MIN_HITS] of the colors that only it has, and against the base from before only with clearly
     * more of them than that one has in the batch.
     */
    private fun detect(): Boolean {
        val colors = colors
        val bases = colors.bases
        if (bases.isEmpty()) return false
        if (hits.size != bases.size) hits = IntArray(bases.size) else hits.fill(0)

        for (e in 0 until scan.events) {
            if (scan.eventKind[e] != BatchScan.PROP || scan.eventNode[e] >= OWN_FIRST) continue
            val first = scan.eventSite[e]
            for (i in first until first + scan.eventSites[e]) {
                val color = scan.siteColor[i]
                for (b in bases.indices) if (colors.isMark(b, color)) hits[b]++
            }
        }
        return decide(bases)
    }

    /** Tells the base from the colors of Phoenix's own views that are on screen. Returns whether it changed. */
    private fun detectKept(colors: PhoenixColors): Boolean {
        val bases = colors.bases
        if (bases.isEmpty()) return false
        if (hits.size != bases.size) hits = IntArray(bases.size) else hits.fill(0)

        mirror.eachColor({ it < OWN_FIRST }) { color ->
            for (b in bases.indices) if (colors.isMark(b, color)) hits[b]++
        }
        return decide(bases)
    }

    /** Takes the base with the most [hits], if they are enough. */
    private fun decide(bases: List<BaseColors>): Boolean {
        var best = 0
        for (b in bases.indices) if (hits[b] > hits[best]) best = b
        if (hits[best] < MIN_HITS) return false

        val current = bases.indexOfFirst { it.name == base }
        if (current == best) return false
        if (current >= 0 && hits[best] < hits[current] * 2 + MIN_HITS) return false

        val name = bases[best].name
        base = name
        info("Phoenix shows Discord's theme $name")
        onBase(name)
        return true
    }

    /** The scanned batch in the colors that show, or null if it has none of the colors that change. */
    private fun build(bytes: ByteArray, length: Int): ByteArray? {
        val colors = shown
        if (!colors.paints) return null

        var out: ByteArray? = null
        for (e in 0 until scan.events) {
            if (scan.eventKind[e] != BatchScan.PROP) continue
            val count = scan.eventSites[e]
            if (count == 0) continue
            val palette = paletteFor(colors, scan.eventNode[e], shownBase, shownGuess, shownLightPages) ?: continue

            val first = scan.eventSite[e]
            for (i in first until first + count) {
                val color = scan.siteColor[i]
                val new = palette.paint(USES[scan.siteUse[i].toInt()], color)
                if (new == color) continue
                val target = out ?: bytes.copyOf(length).also { out = it }
                BatchPaint.put(target, scan.siteAt[i], new)
            }
        }
        return out
    }

    // endregion

    /**
     * A batch came that Duskcord can't read, so it can't tell anymore which views are on screen. Returns the batches
     * that give the views it knows Discord's own colors back.
     */
    private fun giveUp(reason: String?): List<ByteArray> {
        val undo = try {
            val old = shown
            mirror.repaint(
                before = { node -> paletteFor(old, node, shownBase, shownGuess, shownLightPages) },
                after = { null },
            )
        } catch (_: RuntimeException) {
            emptyList()
        }
        stop()
        mirror.clear()
        warn("Phoenix sent a UI batch that Duskcord can't read ($reason), so Phoenix's screens keep Discord's own colors until the next start")
        return undo
    }

    /**
     * A crash of Phoenix counts against the painter while it is new on this phone: from the first batch it changed
     * until it changed [TRIAL_BATCHES] of them over [TRIAL_MS].
     */
    private fun countForTrial(painted: Boolean) {
        val guard = guard ?: return
        if (proven || !painted) return

        if (trialStart == 0L) {
            trialStart = clock()
            guard.enter()
            return
        }
        trialBatches++
        if (trialBatches >= TRIAL_BATCHES && clock() - trialStart >= TRIAL_MS) {
            proven = true
            guard.prove()
            info("Themes showed on Phoenix's screens without a crash, so Duskcord trusts them on this phone")
        }
    }

    companion object {
        /** The ids of Duskcord's views that are written in Kotlin start here, and the ones its scripts draw above them. */
        private const val OWN_FIRST = NodeIds.FIRST
        private const val JS_FIRST = JsViews.FIRST_ID

        private val USES = ColorUse.entries.toTypedArray()

        private const val MIN_HITS = 3
        private const val EARLY_BYTES = 6 * 1024 * 1024
        const val TRIAL_BATCHES = 40
        const val TRIAL_MS = 30_000L
    }
}
