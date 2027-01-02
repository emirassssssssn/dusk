// What a held row of a list tells about its message, [PhoenixScreens.messageOf], and how a text is put into the
// message box, [PhoenixScreens.setText], come from Sunbird (https://github.com/sunbird-tools/sunbird,
// crates/runtime-mobile/src/patches), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2. Duskcord
// distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.screens

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.ScreenSurvey
import app.duskcord.xposed.phoenix.js.JsBatch
import app.duskcord.xposed.phoenix.js.JsLink
import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.js.eventPayload
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.phoenix.wire.WireWriter
import java.util.concurrent.atomic.AtomicLong

/**
 * Phoenix's own screens for Duskcord's scripts. See `docs/phoenix.md`.
 *
 * In the other client a plugin changes Discord's screens by changing what Discord's components draw. Phoenix draws
 * its screens in its core, out of reach of scripts. What Duskcord can do is what this class offers to the layer that
 * stands in for Discord, `bundle/phoenix/screens`:
 *
 * - It keeps a small copy of every view of the core, see [CoreTree], and tells scripts which views with a name are on
 *   screen.
 * - It puts views that scripts drew among the children of a view of the core, see [Grafts]. The phone's back button
 *   closes a window among them, see [BackStack].
 * - It tells where a full page of Duskcord goes while Phoenix's settings are closed, see [appPages].
 * - It hides views of the core, see [Hides].
 * - It tells scripts some events of the core's views, such as a press on a named button, and hands the core an event
 *   as if the user did it. A double tap on a message is the scripts' own while one asks for it, see [RowTaps].
 *
 * Three threads meet here. Batches come on the thread of Phoenix's core, events on its main thread, and the questions
 * of scripts on the thread of the JS engine. One lock is around all of it. Ops only leave on the thread of the core,
 * where they come in order with the core's own batches.
 *
 * Nothing here throws into Phoenix. After a failure the scripts leave Phoenix's screens: every view gets back the
 * children that the core gave it, the views of scripts are deleted, and what was hidden shows.
 *
 * What goes to the log holds kinds and names of views, which come out of Discord's code, with every long number as
 * `#`. Never a text that a view shows, and never what the user types.
 */
internal class PhoenixScreens(
    private val info: (String) -> Unit,
    private val warn: (String) -> Unit,
    private val hidden: HiddenViews = HiddenViews(),
    private val clock: () -> Long = System::currentTimeMillis,
) {
    /** What the screens need of the bridge to Phoenix around them. */
    interface Host {
        /** Gives Phoenix a batch of Duskcord's own ops. Only called on the thread of Phoenix's core. */
        fun send(ops: List<UiOp>)

        /** Runs [work] on the thread of Phoenix's core, in [delayMs]. */
        fun later(delayMs: Long, work: () -> Unit)

        /** Hands Phoenix's core an event of a view, as its Java side does. Returns whether it went out. */
        fun inject(body: ByteArray): Boolean

        /** Whether another part of Duskcord keeps the children of this view of the core. */
        fun reserved(view: Int): Boolean
    }

    /**
     * What becomes of a batch of the core: a batch of Duskcord's own that goes first, the batch itself if it
     * changed, and ops that go behind everything else in it.
     */
    class Rewrite(val before: ByteArray?, val batch: ByteArray?, val after: ByteArray?)

    private enum class State {
        /** Before [start]. Batches are kept until Duskcord knows Phoenix's props. */
        WAITING,
        ON,

        /** This Phoenix, or a crash at an earlier start, keeps scripts off its screens. */
        OFF,

        /** Something failed. Nothing of scripts is on Phoenix's screens anymore. */
        STOPPED,
    }

    private class Parts(val table: PropTable, ids: JsViews, hidden: HiddenViews, clock: () -> Long, reserved: (Int) -> Boolean) {
        val tree = CoreTree(table)
        val grafts = Grafts(tree, ids, table, reserved)
        val hides = Hides(tree, table, hidden, clock)
        val taps = RowTaps(tree, table)
        val back = BackStack()

        val text = table.keyOrNull("text")
        val index = table.keyOrNull("index")
        val forceValue = table.keyOrNull("forceValue")
        val seq = table.keyOrNull("seq")
        val eventCount = table.keyOrNull("eventCount")
        val start = table.keyOrNull("start")
        val end = table.keyOrNull("end")
        val navigate = table.keyOrNull("navigate")
        val changeText = table.keyOrNull(ListenRule.TEXT)

        init {
            tree.tracked = { id -> grafts.tracks(id) || hides.tracks(id) || taps.tracks(id) }
        }
    }

    /** A double tap on the row [index] of the list [list], which showed the message [message]. A script took it. */
    private class Tap(val list: Int, val index: Int, val message: String, val payload: WireValue, val at: Long) {
        /** The events that the core got for it. */
        val passed = HashSet<String>()
    }

    private val lock = Any()

    @Volatile
    private var state = State.WAITING

    @Volatile
    private var parts: Parts? = null

    /** The JS engine that hears what changes. Null while none runs. */
    @Volatile
    var js: JsLink? = null

    @Volatile
    var host: Host? = null

    private var guard: ScreensGuard? = null

    /** Whether what scripts change showed without a crash before, so a crash isn't counted against it anymore. */
    private var proven = false

    /** Batches that came before [start]. Guarded by itself. */
    private val early = ArrayList<ByteArray>()
    private var earlyBytes = 0
    private var earlyLost = false

    private val changes = TreeChanges()

    /** What is open of Duskcord's pages, the lowest first, as [pagesOpen] was told. */
    private var pages: List<BackTarget> = emptyList()

    /** The names that scripts want to hear of. */
    private var watched = NamePatterns.NONE

    /** The events that scripts want to hear of, by their kind. Read without the lock, so it is never changed in place. */
    @Volatile
    private var listens: Map<String, NamePatterns> = emptyMap()

    /** Rules that scripts gave and that wait for the thread of Phoenix's core. */
    private var wantedRules: List<HideRule>? = null

    /** Whether scripts want to hear of double taps, if that waits for the thread of Phoenix's core. */
    private var wantedTaps: Boolean? = null

    /** The last double tap that went to the scripts, until they pass it on. */
    private var tap: Tap? = null

    /** After a failure: the ops that take everything of scripts out of Phoenix, until the core's thread sent them. */
    private var retreat: List<UiOp>? = null

    /**
     * Counts the times that the core started its views anew. The ids of an earlier time mean nothing, so JS says
     * which time it means when it names a place.
     */
    private var epoch = 1

    /** The view around all of Phoenix's screens that JS knows of. */
    private var toldRoot = CoreTree.NONE

    /** When the next view that waits hidden for a script shows by itself, if that is scheduled. */
    private var expiryAt = 0L

    /** Whether a crash counts against the scripts right now, since when, and over how many batches. */
    private var onTrial = false
    private var trialStart = 0L
    private var trialBatches = 0

    private var notes = 0
    private var noPlace = 0
    private var toldRevived = false
    private var toldGraft = false
    private var toldHidden = false

    /** Whether scripts can change Phoenix's screens. */
    val on: Boolean get() = state == State.ON

    /** How many views Duskcord keeps of the core, has of scripts, and hides. For tests and the log. */
    val coreViews: Int get() = synchronized(lock) { parts?.tree?.size ?: 0 }
    val graftViews: Int get() = synchronized(lock) { parts?.grafts?.views ?: 0 }
    val hiddenViews: Int get() = synchronized(lock) { parts?.hides?.hidden ?: 0 }

    // region Start and stop

    /**
     * Lets scripts change Phoenix's screens from the next batch on. [ids] gives the views of scripts their ids, the
     * same one as for Duskcord's pages. With [off], a crash at an earlier start keeps the scripts away.
     */
    fun start(table: PropTable, ids: JsViews, guard: ScreensGuard? = null, off: Boolean = false) {
        synchronized(lock) {
            if (state != State.WAITING) return
            this.guard = guard
            val missing = REQUIRED.filter { table.keyOrNull(it) == null }
            val kept = leaveWaiting(if (off || missing.isNotEmpty()) State.OFF else State.ON)
            when {
                off -> Unit
                missing.isNotEmpty() -> warn("Phoenix lacks ${missing.joinToString()}, so plugins can't change its own screens")
                kept == null -> {
                    // What is on screen can't be told from a part of the batches
                    state = State.OFF
                    warn("Phoenix drew more than Duskcord keeps before it knew Phoenix's props, so plugins can't change its own screens until the next start")
                }

                else -> {
                    // What Phoenix drew so far, so a script finds the views that are on screen right away
                    val parts = Parts(table, ids, hidden, clock) { view -> host?.reserved(view) == true }
                    try {
                        for (batch in kept) {
                            changes.clear()
                            parts.tree.scan(batch, batch.size, changes)
                            if (changes.reset) parts.back.reset()
                            changes.back?.let(parts.back::changed)
                        }
                    } catch (e: Throwable) {
                        state = State.STOPPED
                        warn("Duskcord couldn't read what Phoenix drew before (${reason(e)}), so plugins can't change its own screens until the next start")
                        return
                    } finally {
                        changes.clear()
                    }
                    proven = guard?.proven == true
                    this.parts = parts
                    info("Duskcord follows the views of Phoenix's own screens, so plugins can change them")
                }
            }
        }
    }

    /** No scripts run in this start, so nothing of Phoenix's screens is followed for them. */
    fun stop() {
        synchronized(lock) {
            if (state == State.WAITING) leaveWaiting(State.OFF)
        }
    }

    /**
     * Ends the wait for [start]: the state is [next], and no batch is kept from here on. Returns the batches that
     * were kept, in the order they came, or null if they were too many to keep.
     */
    private fun leaveWaiting(next: State): List<ByteArray>? = synchronized(early) {
        state = next
        val kept = if (earlyLost) null else ArrayList(early)
        early.clear()
        earlyBytes = 0
        earlyLost = false
        kept
    }

    /** A new core of Phoenix starts, and its views start from nothing. */
    fun coreChanged() {
        synchronized(lock) {
            synchronized(early) {
                early.clear()
                earlyBytes = 0
                earlyLost = false
            }
            // The views of the old core went with it
            retreat = null
            val parts = parts ?: return
            if (state != State.ON) return
            parts.tree.clear()
            startedAnew(parts)
        }
    }

    /** Phoenix dropped every view, also the ones of scripts. JS hears that everything it knew of is gone. */
    private fun startedAnew(parts: Parts) {
        epoch++
        toldRoot = CoreTree.NONE
        expiryAt = 0
        val gone = parts.grafts.reset()
        parts.hides.reset()
        parts.taps.reset()
        parts.back.reset()
        tap = null
        if (gone.isNotEmpty()) js?.gone(gone)
        js?.views(listOf(listOf("r", epoch)))
        leaveTrial()
    }

    /**
     * The JS engine stopped. What its scripts had on Phoenix's screens leaves. Runs on the thread of Phoenix's core
     * and returns the ops for it.
     */
    fun jsStopped(): List<UiOp> = synchronized(lock) {
        watched = NamePatterns.NONE
        listens = emptyMap()
        wantedRules = null
        wantedTaps = null
        tap = null
        val parts = parts ?: return emptyList()
        parts.tree.wantNames = false
        if (state != State.ON) return takeRetreat().orEmpty()
        val ops = parts.grafts.clear() + parts.hides.clear() + parts.taps.clear() + listOfNotNull(parts.back.clear())
        leaveTrial()
        ops
    }

    /**
     * Something failed in a use of this class that the caller guards, on any thread. The scripts leave Phoenix's
     * screens and stay away until the next start.
     */
    fun failed(error: Throwable) {
        synchronized(lock) {
            val parts = parts
            if (parts == null || state != State.ON) {
                if (state == State.WAITING) leaveWaiting(State.STOPPED)
                return
            }
            giveUp(parts, parts.grafts.parentLists(), error)
        }
        host?.later(0, ::flush)
    }

    /**
     * Stops after a failure. [lists] are the children that the core gave each view with a graft, as Phoenix's Java
     * side has them now. What takes the scripts out of Phoenix waits in [retreat] for the thread of the core.
     */
    private fun giveUp(parts: Parts, lists: Map<Int, IntArray>, error: Throwable) {
        if (state != State.ON) return
        state = State.STOPPED
        warn("Duskcord couldn't follow Phoenix's own screens (${reason(error)}), so plugins change nothing of them until the next start")
        retreat = try {
            parts.grafts.retreat(lists) + parts.hides.clear() + parts.taps.clear() + listOfNotNull(parts.back.clear())
        } catch (e: Throwable) {
            null
        }
        wantedRules = null
        wantedTaps = null
        tap = null
        listens = emptyMap()
        leaveTrial()
        val surfaces = parts.grafts.surfaces()
        if (surfaces.isNotEmpty()) js?.gone(surfaces)
        js?.views(listOf(listOf("x")))
    }

    /** What the log says of an error: only its kind and its place in Duskcord's code. It holds nothing of a view. */
    private fun reason(error: Throwable): String? {
        if (error is WireException) return error.message
        val place = error.stackTrace.firstOrNull { it.className.startsWith("app.duskcord") }
        return "${error.javaClass.simpleName} at $place"
    }

    private fun takeRetreat(): List<UiOp>? = retreat?.also { retreat = null }?.takeIf { it.isNotEmpty() }

    /** On the thread of Phoenix's core: what waited for it goes to Phoenix. */
    private fun flush() {
        val host = host ?: return
        val ops = synchronized(lock) {
            takeRetreat() ?: run {
                val parts = parts ?: return
                if (state != State.ON) return
                try {
                    takeWanted(parts)
                } catch (e: Throwable) {
                    giveUp(parts, parts.grafts.parentLists(), e)
                    takeRetreat() ?: return
                }
            }
        }
        if (ops.isNotEmpty()) host.send(ops)
    }

    /** What scripts asked for meanwhile holds from now on. Returns the ops for the views on screen. */
    private fun takeWanted(parts: Parts): List<UiOp> {
        val ops = ArrayList<UiOp>()
        wantedRules?.let { rules ->
            wantedRules = null
            ops += applyRules(parts, rules)
        }
        wantedTaps?.let { taps ->
            wantedTaps = null
            ops += parts.taps.want(taps)
            wantNames(parts)
        }
        return ops
    }

    /** The tree only tells every name while something here looks at them. */
    private fun wantNames(parts: Parts) {
        parts.tree.wantNames = !watched.isEmpty || parts.hides.hasRules || wantedRules?.isNotEmpty() == true ||
            parts.taps.wanted || wantedTaps == true
    }

    // endregion

    // region Batches of Phoenix's core

    /**
     * Reads a batch of Phoenix's core, the first [length] bytes. Returns what changes of it, or null if it stays as
     * it came. Never throws: after a failure the scripts leave Phoenix's screens.
     */
    fun read(bytes: ByteArray, length: Int): Rewrite? {
        if (state == State.WAITING && keepEarly(bytes, length)) return null
        synchronized(lock) {
            if (state != State.ON) return takeRetreat()?.let { Rewrite(UiOps.encode(it), null, null) }
            val parts = parts ?: return null
            val lists = parts.grafts.parentLists()
            return try {
                // Rules that waited hide what is on screen before this batch
                val first = takeWanted(parts)
                val rewrite = readLocked(parts, bytes, length, lists)
                if (first.isEmpty()) rewrite else Rewrite(UiOps.encode(first), rewrite?.batch, rewrite?.after)
            } catch (e: Throwable) {
                giveUp(parts, lists, e)
                takeRetreat()?.let { Rewrite(UiOps.encode(it), null, null) }
            }
        }
    }

    private fun readLocked(parts: Parts, bytes: ByteArray, length: Int, lists: Map<Int, IntArray>): Rewrite? {
        val tree = parts.tree
        val grafts = parts.grafts
        changes.clear()
        tree.scan(bytes, length, changes)
        if (changes.revived > 0 && !toldRevived) {
            toldRevived = true
            info("Phoenix's core took a view back after it had taken it away. Plugins can't change such a view")
        }
        val anew = changes.reset
        if (anew) {
            startedAnew(parts)
            // From here on the changes are what the batch made after it started anew
            changes.reset = false
        }

        val settled = grafts.settle(changes)
        val after = ArrayList<UiOp>()

        // Phoenix's Java side has other children for a view with a graft than the core thinks, so it gets them whole
        var batch: ByteArray? = null
        val written = HashSet<Int>()
        if (!anew && lists.isNotEmpty()) {
            val replaced = changes.childOps.filter { it.parent in lists }
            if (replaced.isNotEmpty()) {
                batch = splice(bytes, length, replaced) { op -> UiOp.Children(op.parent, grafts.merged(op.parent, op.list)) }
                replaced.mapTo(written) { it.parent }
            }
        }
        for (parent in settled.parents) {
            if (parent !in written && tree[parent] != null) after += UiOp.Children(parent, grafts.merged(parent))
        }
        settled.deleteNow.mapTo(after) { UiOp.Delete(it) }
        if (settled.deleteLater.isNotEmpty()) deleteLater(settled.deleteLater)
        if (settled.gone.isNotEmpty()) js?.gone(settled.gone)

        // The core's list of what the back button closes has nothing of Duskcord
        changes.back?.let(parts.back::changed)
        parts.back.settle(open(parts))?.let { after += it }

        after += parts.hides.settle(changes)
        after += parts.taps.settle(changes)
        if (parts.hides.hidden > 0) {
            enterTrial()
            scheduleExpiry(parts)
            if (!toldHidden) {
                toldHidden = true
                info("Duskcord hid a view of one of Phoenix's own screens for a plugin for the first time")
            }
        }

        tell(parts)
        for ((id, doubt) in changes.doubts) host?.later(DOUBT_MS) { settleText(id, doubt) }
        countTrial(parts)
        if (batch == null && after.isEmpty()) return null
        return Rewrite(null, batch, if (after.isEmpty()) null else UiOps.encodeMore(after))
    }

    /** Writes the batch again with each op of [ops] replaced by what [with] makes of it. Every other byte stays. */
    private fun splice(bytes: ByteArray, length: Int, ops: List<ChildOp>, with: (ChildOp) -> UiOp): ByteArray {
        val writer = WireWriter(length + ops.size * 64)
        var at = 0
        for (op in ops) {
            writer.bytes(bytes, at, op.start)
            UiOps.write(writer, with(op))
            at = op.end
        }
        writer.bytes(bytes, at, length)
        return writer.toByteArray()
    }

    /**
     * The views of a graft whose parent the core took away. Phoenix may still show that parent while it fades out,
     * so they leave a little later.
     */
    private fun deleteLater(groups: List<IntArray>) {
        val host = host ?: return
        val from = epoch
        host.later(EXIT_MS) {
            // After the core started anew, Phoenix has none of them anymore
            val current = synchronized(lock) { epoch == from }
            if (current) host.send(groups.map { UiOp.Delete(it) })
        }
    }

    /** Tells JS which names came and went, what the core wrote into the message box, and that Phoenix has screens. */
    private fun tell(parts: Parts) {
        val js = js ?: return
        val watched = watched
        var message: ArrayList<Any?>? = null
        fun add(item: List<Any?>) {
            (message ?: ArrayList<Any?>().also { message = it }).add(item)
        }

        if (!watched.isEmpty) {
            for (change in changes.named) {
                change.before?.let { if (watched.matches(it)) add(listOf("-", change.id, it)) }
                change.after?.let { if (watched.matches(it)) add(listOf("+", change.id, it)) }
            }
        }
        if (listens.containsKey(ListenRule.TEXT)) {
            for ((id, text) in changes.texts) add(coreText(id, text))
        }
        val root = parts.tree.root
        if (root != toldRoot) {
            toldRoot = root
            if (root != CoreTree.NONE) add(listOf("o"))
        }
        message?.let(js::views)
    }

    /** What JS hears when the message box [id] holds another text that isn't the user's. */
    private fun coreText(id: Int, text: String) =
        listOf("e", ListenRule.TEXT, id, CoreTree.COMPOSER, mapOf("text" to text, "core" to true))

    /** The core told nothing more after the text of [doubt], so the message box [id] holds that one. */
    private fun settleText(id: Int, doubt: BoxTexts.Doubt) = synchronized(lock) {
        val text = parts?.tree?.settle(id, doubt) ?: return
        if (state == State.ON && listens.containsKey(ListenRule.TEXT)) js?.views(listOf(coreText(id, text)))
    }

    /**
     * Keeps a batch that came before [start], which reads it. Returns false if [start] ran in the meantime, so the
     * batch is one to read now.
     */
    private fun keepEarly(bytes: ByteArray, length: Int): Boolean = synchronized(early) {
        if (state != State.WAITING) return false
        if (length < 0 || length > bytes.size || earlyLost) return true
        if (earlyBytes + length > EARLY_BYTES) {
            // What is on screen can't be told from a part of the batches
            early.clear()
            earlyBytes = 0
            earlyLost = true
            return true
        }
        early += bytes.copyOf(length)
        earlyBytes += length
        true
    }

    // endregion

    // region Views of JS

    /**
     * Views that JS drew or changed in a graft. Runs on the thread of Phoenix's core. Returns the ops that show the
     * change.
     */
    fun jsBatch(batch: JsBatch): List<UiOp> = synchronized(lock) {
        val parts = parts
        if (parts == null || state != State.ON) {
            // Nothing of it shows. JS ends the graft, so it doesn't draw into nothing.
            if (!batch.closed) js?.gone(listOf(batch.surface))
            return takeRetreat().orEmpty()
        }
        val lists = parts.grafts.parentLists()
        try {
            val gone = ArrayList<Int>()
            val ops = parts.grafts.batch(batch, epoch) { gone += it }
            if (gone.isNotEmpty()) {
                js?.gone(gone)
                if (noPlace++ < MAX_NO_PLACE) info("A place that a plugin chose for its views in Phoenix's own screens wasn't there")
            }
            if (parts.grafts.views > 0) {
                enterTrial()
                if (!toldGraft) {
                    toldGraft = true
                    info("A plugin put views into one of Phoenix's own screens for the first time")
                }
            } else if (parts.hides.hidden == 0) {
                leaveTrial()
            }
            ops + listOfNotNull(parts.back.settle(open(parts)))
        } catch (e: Throwable) {
            giveUp(parts, lists, e)
            takeRetreat().orEmpty()
        }
    }

    // endregion

    // region Duskcord's pages

    /**
     * The navigator of the whole app, on which Duskcord opens a page while Phoenix's settings are closed, and the
     * core's pages on it. Null while scripts can't change Phoenix's screens, as nothing is known of them then.
     */
    fun appPages(): AppPages? = synchronized(lock) { if (state == State.ON) parts?.tree?.appPages() else null }

    /**
     * Duskcord's pages have [open] open now, the lowest first: the page on top and the windows on it. Runs on the
     * thread of Phoenix's core and returns the op that tells Phoenix what its back button closes, if that changed.
     */
    fun pagesOpen(open: List<BackTarget>): List<UiOp> = synchronized(lock) {
        if (open == pages) return emptyList()
        pages = open
        val parts = parts
        if (parts == null || state != State.ON) return emptyList()
        listOfNotNull(parts.back.settle(open(parts)))
    }

    /** Everything of Duskcord that the back button closes, the lowest first. A window of a script is above every page. */
    private fun open(parts: Parts): List<BackTarget> = pages + parts.grafts.windows()

    // endregion

    // region Events of Phoenix's Java side

    /**
     * Looks at an event that Phoenix's Java side sends the core. Returns true if the event may not reach the core:
     * it is on a view of a graft, which the core doesn't know, or it is a double tap that a script took. JS gets it
     * then. Runs on Phoenix's main thread, for every event, so most events leave without the lock.
     */
    fun take(event: ViewEvent): Boolean {
        val parts = parts ?: return false
        if (state != State.ON) return false
        if (NodeIds.isOurs(event.node)) {
            val view = synchronized(lock) { parts.grafts.jsView(event.node) } ?: return false
            val name = parts.table.name(event.event) ?: return true
            js?.event(view, name, eventPayload(event.payload, parts.table))
            return true
        }
        if (event.event == parts.navigate) turned(parts, event)
        if (event.event == parts.changeText) typed(parts, event)
        val listens = listens
        if (listens.isEmpty()) return false
        val kind = parts.table.name(event.event) ?: return false
        val names = listens[kind] ?: return false
        return synchronized(lock) { state == State.ON && hear(parts, event, kind, names) }
    }

    /**
     * Phoenix went back to another page by itself, as it does for its back button. The core hears of it after that,
     * and a page of Duskcord that opens now has to know which page shows. While Duskcord has pages on the navigator,
     * it answers for them itself.
     */
    private fun turned(parts: Parts, event: ViewEvent) {
        val index = whole(event.payload.field(parts.index ?: return)) ?: return
        if (host?.reserved(event.node) == true) return
        synchronized(lock) { parts.tree.turned(event.node, index) }
    }

    /** The user typed. Only the text of the message box is kept, so scripts that start later find it. */
    private fun typed(parts: Parts, event: ViewEvent) {
        val text = (event.payload.field(parts.text ?: return) as? WireValue.Str)?.value ?: return
        val count = parts.eventCount?.let(event.payload::field)?.whole()
        synchronized(lock) { parts.tree.typed(event.node, text, count) }
    }

    /**
     * Tells JS an event of a view of the core. A script asked for its kind, for the views named [names]. Returns
     * whether the event is the script's alone.
     */
    private fun hear(parts: Parts, event: ViewEvent, kind: String, names: NamePatterns): Boolean {
        val js = js ?: return false
        val view = parts.tree[event.node] ?: return false
        val name = view.name

        when {
            kind == ListenRule.TEXT -> {
                // Only the message box. What the user types anywhere else stays with Phoenix.
                if (name != CoreTree.COMPOSER) return false
                val text = (event.payload.field(parts.text ?: return false) as? WireValue.Str)?.value ?: return false
                js.views(listOf(listOf("e", kind, event.node, name, mapOf("text" to text))))
            }

            kind == ListenRule.CARET -> {
                if (name != CoreTree.COMPOSER) return false
                val start = whole(event.payload.field(parts.start ?: return false)) ?: return false
                val end = whole(event.payload.field(parts.end ?: return false)) ?: return false
                js.views(listOf(listOf("e", kind, event.node, name, mapOf("start" to start, "end" to end))))
            }

            kind in ListenRule.ROWS -> {
                if (!names.isEmpty && (name == null || !names.matches(name))) return false
                val index = whole(event.payload.field(parts.index ?: return false)) ?: return false
                val row = parts.tree.rowAt(event.node, index)
                val message = row?.let { messageOf(parts.tree, it) }
                val isTap = kind == RowTaps.TAP
                // Without a message there is nothing that a script could do with it
                if (isTap && message == null) return false
                if (isTap) tap = Tap(event.node, index, message!!, event.payload, clock())

                val detail = HashMap<String, Any?>()
                detail["index"] = index
                if (row != null) detail["row"] = row
                if (message != null) detail["message"] = message
                js.views(listOf(listOf("e", kind, event.node, name, detail)))
                return isTap
            }

            else -> {
                // Only for views that a script named, as a screen has many views that can be pressed
                if (name == null || !names.matches(name)) return false
                // Numbers only, such as the size that a view got
                val numbers = HashMap<String, Any?>()
                for ((key, value) in (event.payload as? WireValue.Obj)?.fields.orEmpty()) {
                    val field = parts.table.name(key) ?: continue
                    when (value) {
                        is WireValue.I32 -> numbers[field] = value.value
                        is WireValue.F64 -> numbers[field] = value.value
                        else -> Unit
                    }
                }
                js.views(listOf(listOf("e", kind, event.node, name, numbers)))
            }
        }
        return false
    }

    private fun whole(value: WireValue?): Int? = when (value) {
        is WireValue.I32 -> value.value
        is WireValue.F64 -> value.value.takeIf { it == Math.rint(it) && Math.abs(it) < Int.MAX_VALUE }?.toInt()
        else -> null
    }

    /**
     * The id of the message that the row [row] of a list shows: Phoenix names the parts of a message with the id of
     * the message, such as `message.content:` and the id.
     */
    private fun messageOf(tree: CoreTree, row: Int): String? {
        val part = tree.findDown(row, MESSAGE_DEPTH) { name -> messageId(name) != null } ?: return null
        return tree[part]?.name?.let(::messageId)
    }

    // endregion

    // region What scripts ask

    /** Whether scripts can change Phoenix's screens, which time of the core's views it is, and the view on top. */
    fun status(): Map<String, Any?> = synchronized(lock) {
        val parts = parts
        val on = state == State.ON
        mapOf(
            "on" to on,
            "epoch" to epoch,
            "root" to (parts?.tree?.root?.takeIf { it != CoreTree.NONE && on }),
            "views" to (if (on) parts?.tree?.size ?: 0 else 0),
        )
    }

    /**
     * The names that scripts want to hear of from now on, in place of the ones before. Returns the views that have
     * such a name now, each as its id and its name.
     */
    fun watch(specs: Any?): List<List<Any?>> = synchronized(lock) {
        val parts = parts ?: return emptyList()
        if (state != State.ON) return emptyList()
        watched = NamePatterns.parse(specs)
        wantNames(parts)
        if (watched.isEmpty) return emptyList()
        parts.tree.named(watched::matches).take(MAX_ANSWER).map { (id, name) -> listOf(id, name) }
    }

    /** The events that scripts want to hear of from now on, in place of the ones before. Returns how many kinds. */
    fun listen(specs: Any?): Int = synchronized(lock) {
        val parts = parts ?: return 0
        if (state != State.ON) return 0
        val next = HashMap<String, NamePatterns>()
        for ((kind, same) in ListenRule.parse(specs).groupBy { it.event }) {
            val names = NamePatterns.join(same.map { it.names })
            when {
                // The text and the caret are only told for the message box
                kind == ListenRule.TEXT || kind == ListenRule.CARET -> next[kind] = NamePatterns.NONE
                // A list needs no name: asked for once without names, the rows of every list are told
                kind in ListenRule.ROWS -> next[kind] = if (same.any { it.names.isEmpty }) NamePatterns.NONE else names
                // Only for views that a script named, as a screen has many views that can be pressed
                !names.isEmpty -> next[kind] = names
            }
        }
        listens = next
        // The lists of messages get the event on the thread of Phoenix's core
        val taps = next.containsKey(RowTaps.TAP)
        if (taps != (wantedTaps ?: parts.taps.wanted)) {
            wantedTaps = taps
            host?.later(0, ::flush)
        }
        if (!taps) tap = null
        wantNames(parts)
        next.size
    }

    /**
     * The views of Phoenix that scripts want hidden from now on, in place of the ones before. Returns how many
     * rules Duskcord took. The views change on the thread of Phoenix's core.
     */
    fun hide(specs: Any?): Int {
        val rules = HideRule.parse(specs)
        synchronized(lock) {
            val parts = parts ?: return 0
            if (state != State.ON || !parts.hides.works) return 0
            wantedRules = rules
            // From now on, so the tree tells a view that comes before the rules are in
            if (rules.isNotEmpty()) parts.tree.wantNames = true
        }
        host?.later(0, ::flush)
        return rules.size
    }

    private fun applyRules(parts: Parts, rules: List<HideRule>): List<UiOp> {
        val ops = parts.hides.setRules(rules)
        wantNames(parts)
        if (parts.hides.hidden > 0) enterTrial() else if (parts.grafts.views == 0) leaveTrial()
        scheduleExpiry(parts)
        return ops
    }

    /**
     * A script decided about the named view [id] that waited hidden for it: with [show] it shows now, else it stays
     * hidden for as long as the rule stands. A window only stays hidden for a while more, see [Hides.decide].
     */
    fun decide(id: Int, show: Boolean): Boolean {
        val host = host ?: return false
        if (state != State.ON) return false
        host.later(0) {
            val ops = synchronized(lock) {
                val parts = parts ?: return@later
                if (state != State.ON) return@later
                parts.hides.decide(id, show).also { scheduleExpiry(parts) }
            }
            if (ops.isNotEmpty()) host.send(ops)
        }
        return true
    }

    /** A view that waited hidden for a script shows when its time ran out. */
    private fun scheduleExpiry(parts: Parts) {
        val host = host ?: return
        val due = parts.hides.nextExpiry ?: return
        if (expiryAt != 0L && expiryAt <= due) return
        expiryAt = due
        val from = epoch
        host.later((due - clock()).coerceAtLeast(0) + 1) {
            val ops = synchronized(lock) {
                if (expiryAt == due) expiryAt = 0
                if (epoch != from || state != State.ON) return@later
                val ops = parts.hides.expire()
                scheduleExpiry(parts)
                ops
            }
            if (ops.isNotEmpty()) host.send(ops)
        }
    }

    /**
     * The views at and below [id], [depth] levels down: for each its id, its parent, its kind, its name and its
     * children. Nothing that a view shows.
     */
    fun describe(id: Int, depth: Int): List<Map<String, Any?>> = synchronized(lock) {
        val parts = parts ?: return emptyList()
        if (state != State.ON) return emptyList()
        val tree = parts.tree
        val out = ArrayList<Map<String, Any?>>()
        fun visit(at: Int, levels: Int) {
            if (out.size >= MAX_DESCRIBED) return
            val view = tree[at] ?: return
            out += entry(tree, at, view)
            if (levels <= 0) return
            for (child in view.children) {
                if (tree[child]?.parent == at) visit(child, levels - 1)
            }
        }
        visit(id, depth.coerceIn(0, MAX_DEPTH))
        out
    }

    /** The view [id] and the views above it, at most [up] of them, from the view upward. */
    fun path(id: Int, up: Int): List<Map<String, Any?>> = synchronized(lock) {
        val parts = parts ?: return emptyList()
        if (state != State.ON) return emptyList()
        val out = ArrayList<Map<String, Any?>>()
        var at = id
        for (step in 0..up.coerceIn(0, MAX_UP)) {
            val view = parts.tree[at] ?: break
            out += entry(parts.tree, at, view)
            at = view.parent
        }
        out
    }

    private fun entry(tree: CoreTree, id: Int, view: CoreView): Map<String, Any?> {
        val entry = HashMap<String, Any?>(8)
        entry["i"] = id
        entry["k"] = view.kind
        if (view.parent != CoreTree.NONE) entry["p"] = view.parent
        view.name?.let { entry["n"] = it }
        if (view.hidden) entry["h"] = true
        if (view.windowed) entry["w"] = true
        // Without a view that the core took away, which its list names until the core sends the list again
        val children = view.children.filter { tree[it]?.parent == id }
        if (children.isNotEmpty()) entry["c"] = children
        return entry
    }

    /**
     * Hands the core the event [kind] on its view [id], as if the user did it: a press, a long press, or the
     * closing of a window. [name] is the name that the script knows the view by. The view has to have it still, as
     * Phoenix can use a view again for something else. A press needs a name, so a script can only press what it can
     * tell apart.
     */
    fun send(id: Int, name: String?, kind: String): Boolean {
        val host = host ?: return false
        val body = synchronized(lock) {
            val parts = parts ?: return false
            if (state != State.ON || kind !in SENDABLE) return false
            val view = parts.tree[id] ?: return false
            if (view.name != name) return false
            if (name == null && !(kind == DISMISS && view.kind in HiddenViews.WINDOW_KINDS)) return false
            val key = parts.table.keyOrNull(kind) ?: return false
            ViewEvent.encode(id, key, WireValue.Obj(emptyList()))
        }
        return host.inject(body)
    }

    /**
     * Hands the core the double tap on the list [id] that the scripts took last: as it was, or with [asHold] as if the
     * user had held the row, which opens the menu of its message.
     *
     * Each of the two goes once, for a moment after the tap, and only while the row still shows that message. The core
     * gets no event that it didn't ask the list for. So nothing comes of a double tap as it was while the user doesn't
     * let Discord react to one.
     */
    fun passTap(id: Int, asHold: Boolean): Boolean {
        val host = host ?: return false
        val body = synchronized(lock) {
            val parts = parts ?: return false
            val last = tap?.takeIf { it.list == id && clock() - it.at <= TAP_MS } ?: return false
            if (state != State.ON) return false
            val row = parts.tree.rowAt(id, last.index) ?: return false
            if (messageOf(parts.tree, row) != last.message) return false
            val kind = if (asHold) RowTaps.HOLD else RowTaps.TAP
            if (parts.tree[id]?.events?.contains(WireValue.Str(kind)) != true) return false
            val key = parts.table.keyOrNull(kind) ?: return false
            if (!last.passed.add(kind)) return false
            ViewEvent.encode(id, key, last.payload)
        }
        return host.inject(body)
    }

    /**
     * Puts [text] into the message box [id], as when a plugin of the other client sets the text of the chat input.
     * The core hears of it as of typing, and Phoenix's field shows it with the caret at [caret].
     */
    fun setText(id: Int, text: String, caret: Int = text.length): Boolean {
        val host = host ?: return false
        if (text.length > MAX_TEXT || caret !in 0..text.length) return false
        val (body, op) = synchronized(lock) {
            val parts = parts ?: return false
            if (state != State.ON) return false
            if (parts.tree[id]?.name != CoreTree.COMPOSER) return false
            val changeText = parts.changeText ?: return false
            val textKey = parts.text ?: return false
            val forceValue = parts.forceValue ?: return false
            val seq = parts.seq ?: return false
            // Phoenix counts the caret in the units of a Java text, as Kotlin does
            val at = WireValue.I32(caret)
            val fields = ArrayList<Pair<Int, WireValue>>(4)
            fields += seq to WireValue.I64(sequence.getAndIncrement())
            fields += textKey to WireValue.Str(text)
            parts.start?.let { fields += it to at }
            parts.end?.let { fields += it to at }
            ViewEvent.encode(id, changeText, WireValue.Obj(listOf(textKey to WireValue.Str(text)))) to
                UiOp.Update(id, listOf(Prop(forceValue, WireValue.Obj(fields))))
        }
        if (!host.inject(body)) return false
        val from = synchronized(lock) {
            parts?.tree?.typed(id, text)
            epoch
        }
        host.later(0) {
            if (synchronized(lock) { epoch == from && isComposer(id) }) host.send(listOf(op))
        }
        return true
    }

    /** Puts the caret into the message box [id], which opens the keyboard, as when the user taps the box. */
    fun focus(id: Int): Boolean {
        val host = host ?: return false
        val from = synchronized(lock) { epoch.takeIf { isComposer(id) } } ?: return false
        host.later(0) {
            if (synchronized(lock) { epoch == from && isComposer(id) }) host.send(listOf(UiOp.Focus(id)))
        }
        return true
    }

    private fun isComposer(id: Int) = state == State.ON && parts?.tree?.get(id)?.name == CoreTree.COMPOSER

    /** The text of the message box [id], as far as Duskcord saw it. Null for any other view. */
    fun textOf(id: Int): String? = synchronized(lock) {
        val parts = parts ?: return null
        if (state != State.ON || parts.tree[id]?.name != CoreTree.COMPOSER) return null
        parts.tree.textOf(id)
    }

    /**
     * Writes the views around [id] to the log, for when a plugin finds no place on a screen: kinds and names, a few
     * levels up and down. What a view holds stands in brackets behind it, or as a number where the note ends. [label]
     * says which place was looked for.
     */
    fun note(id: Int, label: String): Boolean = synchronized(lock) {
        val parts = parts ?: return false
        if (state != State.ON || notes >= MAX_NOTES) return false
        val tree = parts.tree
        if (tree[id] == null) return false
        notes++

        val above = ArrayList<String>()
        var at = tree[id]?.parent ?: CoreTree.NONE
        for (step in 0 until NOTE_UP) {
            val view = tree[at] ?: break
            above += brief(view) + if (view.children.size > 1) " (${view.children.size})" else ""
            at = view.parent
        }
        val below = StringBuilder()
        var named = 0
        fun visit(view: Int, levels: Int) {
            val here = tree[view] ?: return
            named++
            below.append(brief(here))
            val inside = here.children.filter { tree[it]?.parent == view }
            if (inside.isEmpty()) return
            if (levels == 0 || named >= NOTE_VIEWS) {
                below.append(" (").append(inside.size).append(')')
                return
            }
            below.append(" [")
            for ((place, child) in inside.withIndex()) {
                if (place > 0) below.append(", ")
                if (named >= NOTE_VIEWS) {
                    below.append(inside.size - place).append(" more")
                    break
                }
                visit(child, levels - 1)
            }
            below.append(']')
        }
        visit(id, NOTE_DOWN)
        val what = label.filter { it in 'a'..'z' || it in '0'..'9' || it == '.' || it == '-' }.take(32)
        info("Phoenix's views around a place for plugins ($what). Above: ${above.joinToString(" < ").ifEmpty { "none" }}. Here: $below")
        true
    }

    private fun brief(view: CoreView): String {
        // A name that could be a text of the user is left out, as in the list of names
        val name = view.name?.let { " ${ScreenSurvey.printable(it) ?: "(named)"}" } ?: ""
        return "${view.kind}$name"
    }

    // endregion

    // region The crash guard

    /** Something of scripts is on Phoenix's screens. A crash counts against it while that is new. */
    private fun enterTrial() {
        val guard = guard ?: return
        if (onTrial || proven) return
        onTrial = true
        trialStart = clock()
        trialBatches = 0
        guard.enter()
    }

    private fun leaveTrial() {
        if (!onTrial) return
        onTrial = false
        guard?.leave()
    }

    private fun countTrial(parts: Parts) {
        if (!onTrial) return
        if (parts.grafts.views == 0 && parts.hides.hidden == 0) {
            leaveTrial()
            return
        }
        trialBatches++
        if (trialBatches >= TRIAL_BATCHES && clock() - trialStart >= TRIAL_MS) {
            onTrial = false
            proven = true
            guard?.prove()
            info("What plugins changed of Phoenix's own screens showed without a crash")
        }
    }

    // endregion

    companion object {
        /** Without these props of Phoenix nothing here works: the name of a view, and the prop that hides one. */
        private val REQUIRED = listOf("accessibilityId", "hidden")

        private const val EARLY_BYTES = 6 * 1024 * 1024

        /** How long Phoenix may show a view that its core took away, while it fades out. */
        const val EXIT_MS = 600L

        /** How long the core may take for the next text that it tells back. */
        const val DOUBT_MS = 500L

        /** How long what scripts changed has to show, and over how many batches, before a crash isn't theirs. */
        const val TRIAL_MS = 15_000L
        const val TRIAL_BATCHES = 20

        /** The events that a script may hand to the core. */
        private const val DISMISS = "dismiss"
        private val SENDABLE = setOf("press", "longPress", DISMISS)

        private const val MAX_TEXT = 8000
        private const val MAX_ANSWER = 2000
        private const val MAX_DESCRIBED = 400
        private const val MAX_DEPTH = 12

        /** How many views around one a script gets. Each step adds only one, so this can be more. */
        private const val MAX_UP = 32

        /** How far below a row its message is looked for. */
        private const val MESSAGE_DEPTH = 8

        /** How long after a double tap a script can pass it on. */
        const val TAP_MS = 3000L

        private const val MAX_NOTES = 24
        private const val MAX_NO_PLACE = 5
        private const val NOTE_UP = 6

        /** Deep enough for a bar whose buttons sit in views of their own inside a frame inside a row. */
        private const val NOTE_DOWN = 6
        private const val NOTE_VIEWS = 60

        /** Counted from far above what the core counts, so it never equals one of the core's. */
        private val sequence = AtomicLong(1L shl 40)

        /** The id of the message in a name such as `message.content:123`, or null for any other name. */
        fun messageId(name: String): String? {
            if (!name.startsWith("message.")) return null
            val colon = name.indexOf(':')
            if (colon < 0 || colon == name.length - 1) return null
            val id = name.substring(colon + 1)
            return id.takeIf { it.length <= 24 && it.all { char -> char in '0'..'9' } }
        }
    }
}
