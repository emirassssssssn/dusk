// How this file finds Phoenix's settings, adds rows to them and pushes pages onto their navigator, or onto the one of
// the whole app, comes from Sunbird (https://github.com/sunbird-tools/sunbird, crates/runtime-mobile/src/settings and
// crates/runtime-mobile/src/patches/pages.rs), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2.
// Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.phoenix.HiddenViews
import app.duskcord.xposed.phoenix.js.JsBatch
import app.duskcord.xposed.phoenix.js.JsLink
import app.duskcord.xposed.phoenix.js.JsOp
import app.duskcord.xposed.phoenix.js.JsProps
import app.duskcord.xposed.phoenix.js.JsSurface
import app.duskcord.xposed.phoenix.js.JsView
import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.js.eventPayload
import app.duskcord.xposed.phoenix.screens.AppPages
import app.duskcord.xposed.phoenix.screens.BackTarget
import app.duskcord.xposed.phoenix.ui.BatchBuilder
import app.duskcord.xposed.phoenix.ui.BatchOp
import app.duskcord.xposed.phoenix.ui.ChildEdit
import app.duskcord.xposed.phoenix.ui.Layouts
import app.duskcord.xposed.phoenix.ui.Node
import app.duskcord.xposed.phoenix.ui.NodeBuilder
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.PageMarks
import app.duskcord.xposed.phoenix.ui.Press
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue

/** What Duskcord does with a view event that Phoenix's Java side sends its core. */
internal sealed interface EventAction {
    /** The event belongs to Phoenix's core. */
    data object Pass : EventAction

    /** The event is Duskcord's, and needs nothing more. */
    data object Swallow : EventAction

    data class Pressed(val press: SettingsPress) : EventAction

    /** The navigator went back to the page at [index]. */
    data class NavigateTo(val index: Int) : EventAction
}

/** What of Duskcord is on screen: in Phoenix's settings, or as a page over another screen. */
internal enum class Shows {
    NOTHING,

    /** Views of Duskcord's pages that are written in Kotlin. */
    OWN,

    /** Views that Duskcord's JS engine drew. */
    JS,
}

/**
 * Duskcord's section in Phoenix's settings, and the pages it opens. See `docs/phoenix.md`.
 *
 * Phoenix's core draws its screens as batches of UI ops. [rewrite] adds Duskcord's views to the batches that draw the
 * settings, [take] picks the events on them, and [perform] answers those events with ops of its own. All of it keeps
 * one state, so every call holds one lock.
 *
 * Two things can draw Duskcord's views. With [js], the engine that runs Duskcord's bundle draws them, the same
 * section and pages as in the other client: [jsBatch] takes what it drew, and events on its views go back to it. Without
 * it, or after it failed, the pages of this package show.
 *
 * A page of JS can also open while the settings are closed, such as the window of a plugin over a chat. It goes onto the
 * navigator of the whole app then, see [AppPages], on which Phoenix opens its settings too.
 *
 * [jsViews] keeps what JS drew. It outlives this screen, as JS goes on when Phoenix's core starts again.
 *
 * [note] gets lines for Phoenix's log file: what Duskcord found of the settings, with ids and kinds of views.
 */
internal class SettingsScreen(
    private val table: PropTable,
    private val host: PageHost,
    private val note: (String) -> Unit = {},
    private val js: JsLink? = null,
    private val jsViews: JsViews = JsViews(),
) {
    /** A screen that comes after this one for the same JS shares its views, so they share the lock. */
    private val lock: Any = jsViews
    private val jsProps = JsProps(table)

    /**
     * The surfaces of JS whose views Phoenix has, each with the id that Phoenix knows every view by. A view gets a new
     * id each time Phoenix gets it, see [JsViews.takeId].
     */
    private val drawn = HashMap<Int, HashMap<Int, Int>>()

    /** The view of JS behind each id that Phoenix has. */
    private val jsViewOf = HashMap<Int, Int>()

    private val accessibilityId = table.key("accessibilityId")
    private val presentation = table.key("presentation")
    private val uikitPush = table.key("uikitPush")
    private val stackHeader = table.key("stackHeader")
    private val navigate = table.key("navigate")
    private val appeared = table.keyOrNull("appeared")
    private val indexKey = table.key("index")
    private val pressKey = table.key("press")
    private val padding = table.key("padding")
    private val height = table.key("height")
    private val textKey = table.key("text")
    private val paneTitle = table.key("paneTitle")
    private val color = table.key("color")

    private val ids = NodeIds()
    private val presses = HashMap<Int, Press>()
    private val navigators = HashSet<Int>()
    private var screen: Screen? = null

    /** The bar of Phoenix's own settings, as it was last seen. It stays known after they close. */
    private var knownHeader: List<Prop>? = null

    /** The windows of JS that Phoenix has open, such as sheets, by their ids there, with their kinds. The last one is on top. */
    private val windows = LinkedHashMap<Int, String>()

    /** Batches that came to [rewrite], how many of them [note] got the settings ids of, and the ids it got last. */
    private var batches = 0
    private var settingsNotes = 0
    private var notedIds = emptyList<String>()

    /** Whether Phoenix shows its light theme, as far as the colors of its texts tell. */
    var light = false
        private set

    /** Whether the colors of Phoenix's texts told the theme yet. Until then [light] is a guess. */
    private var themeSeen = false

    /** Prop names that Phoenix lacks, so Duskcord's views go without them. */
    val missingProps = LinkedHashSet<String>()

    /** Duskcord's section in the settings list. */
    private sealed interface Entry {
        /** The views that go into the list. */
        val roots: List<Int>

        /** All views of the section. */
        fun ids(): List<Int>
    }

    /** The section that this package draws, and what it showed when it was drawn. */
    private class OwnEntry(root: Int, private val all: List<Int>, val shown: Any) : Entry {
        override val roots = listOf(root)
        override fun ids() = all
    }

    /** The section that JS draws. [shown] holds the id that Phoenix knows each of its views by. */
    private class JsEntry(val surface: JsSurface, private val shown: Map<Int, Int>) : Entry {
        override val roots get() = surface.roots.asList().mapNotNull { shown[it] }
        override fun ids() = shown.values.toList()
    }

    /**
     * The children that Phoenix's core gave a view. One that the core deletes stays among them until the core sends the
     * list again, as the core's edits still count it. But Phoenix has it no more, so Duskcord leaves it out while it
     * writes the list. The last list before the core's own edits go on has to be the one that the core counts.
     */
    private class CoreList {
        private var all = IntArray(0)
        private val gone = HashSet<Int>()

        /** The children as the core counts them. */
        val counted: IntArray get() = all

        /** The children that Phoenix has. */
        val there: IntArray get() = if (gone.isEmpty()) all else all.filterNot(gone::contains).toIntArray()

        fun set(ids: IntArray) {
            all = ids
            gone.clear()
        }

        fun edit(edits: List<ChildEdit>) {
            all = applyEdits(all, edits)
            if (gone.isEmpty()) return
            for (edit in edits) edit.ins.forEach(gone::remove)
            gone.retainAll(all.toHashSet())
        }

        fun deleted(ids: Set<Int>) {
            all.filterTo(gone) { it in ids }
        }
    }

    /** The settings list: the core's rows, and Duskcord's section if it is drawn. */
    private class Rows {
        val rust = CoreList()
        var search: Int? = null
        var entry: Entry? = null
    }

    /** A page of Duskcord on the navigator. */
    private sealed interface Page {
        val root: Int?
        fun allIds(): List<Int>
    }

    /** A page that this package draws. */
    private class OwnPage(
        val id: PageId,
        override val root: Int,
        /** The page's own views, without the ones in its content. */
        val frame: List<Int>,
        val content: Int,
        val title: Int,
        var contentIds: List<Int>,
        /** What the page showed when it was drawn, to tell when it needs drawing again. */
        var shown: Any?,
    ) : Page {
        override fun allIds() = frame + contentIds
    }

    /** A page that JS draws. [shown] holds the id that Phoenix knows each of its views by. */
    private class JsPage(val surface: JsSurface, private val shown: Map<Int, Int>) : Page {
        override val root get() = surface.roots.asList().firstNotNullOfOrNull { shown[it] }
        override fun allIds() = shown.values.toList()
    }

    /** [list] is null while the settings aren't on screen and only a page of JS is open, over another screen. */
    private class Screen(var list: Int?, var navigator: Int?, var header: List<Prop>?) {
        var rows: Rows? = null

        /** The core's pages on the navigator. Null until the core named them. */
        var rustPages: CoreList? = null

        /** The place of the page that the core turned the navigator to, among its own. Null while nothing told. */
        var index: Int? = null
        val stack = ArrayList<Page>()
    }

    init {
        // Pages that JS opened on a core before this one have no navigator anymore
        synchronized(lock) { leave(jsViews.pages) }
    }

    /** Whether JS draws Duskcord's views. */
    private fun usesJs() = js != null && !js.failed

    /**
     * Whether this screen writes the children of the view [view] of the core itself: the settings list and its
     * navigator. Nothing else of Duskcord may put views into them.
     */
    fun keeps(view: Int): Boolean = synchronized(lock) { screen?.let { it.list == view || it.navigator == view } == true }

    /** Whether Duskcord's views are on screen: its section in Phoenix's settings, or one of its pages. */
    val showing: Boolean
        get() = shows != Shows.NOTHING

    /** Whether a page of JS that opens now needs to know where the pages of the whole app are, see [jsBatch]. */
    val wantsApp: Boolean
        get() = synchronized(lock) { screen.let { it?.navigator == null || it.rustPages == null } }

    /**
     * What of Duskcord's pages the phone's back button closes, the lowest first: the page on top, then the windows on
     * the pages. Phoenix's core knows nothing of them, so Duskcord has to tell Phoenix's Java side.
     */
    val open: List<BackTarget>
        get() = synchronized(lock) {
            val s = screen ?: return emptyList()
            val page = s.stack.lastOrNull()?.root
            val navigator = s.navigator
            if (page == null && windows.isEmpty()) return emptyList()
            buildList {
                if (page != null && navigator != null) add(BackTarget(page, PAGE, navigator))
                windows.mapTo(this) { (id, kind) -> BackTarget(id, kind) }
            }
        }

    /** Whose views are on screen. A crash of Phoenix counts against the one that drew them. */
    val shows: Shows
        get() = synchronized(lock) {
            when {
                drawn.isNotEmpty() -> Shows.JS
                screen?.let { it.rows?.entry != null || it.stack.isNotEmpty() } == true -> Shows.OWN
                else -> Shows.NOTHING
            }
        }

    /**
     * Whether views of this package are in the settings, so [tick] has work: what they show can change by itself, such
     * as the network engine's state, or the result of work that a press started. JS draws its views again by itself.
     */
    val wantsTicks: Boolean
        get() = synchronized(lock) { screen?.let { it.rows?.entry is OwnEntry || it.stack.any { page -> page is OwnPage } } == true }

    /** The padding and the height of the bar on top of Phoenix's own pages, which the pages of JS copy. */
    val headerMeasures: Pair<List<Float>, Double>?
        get() = synchronized(lock) {
            val header = screen?.header ?: knownHeader ?: return null
            val insets = header.firstOrNull { it.key == padding }?.value as? WireValue.Rect ?: return null
            val tall = decimal(header.firstOrNull { it.key == height }?.value) ?: return null
            listOf(insets.left, insets.top, insets.right, insets.bottom) to tall
        }

    // region Batches of Phoenix's core

    /**
     * Adds Duskcord's views to a batch of [length] bytes. Null if the batch stays as it is.
     *
     * Throws [app.duskcord.xposed.phoenix.wire.WireException] if the batch is not one Duskcord can read.
     */
    fun rewrite(bytes: ByteArray, length: Int): ByteArray? = synchronized(lock) { rewriteLocked(bytes, length) }

    private fun rewriteLocked(bytes: ByteArray, length: Int): ByteArray? {
        batches++
        if (settingsNotes < MAX_SETTINGS_NOTES && contains(bytes, length, SETTINGS_IDS)) noteSettingsIds(bytes, length)

        // Most batches draw neither the settings nor a navigator, so they pass without being read.
        if (screen == null && !contains(bytes, length, LOGOUT_ROW) && !contains(bytes, length, NAVIGATOR)) return null

        val ops = UiOps.decode(bytes, length)
        // Not from a chat below a page: the colors of names there say nothing of the theme
        val themeChanged = screen.let { it == null || it.list != null } && observeTheme(ops)

        val creates = HashMap<Int, UiOp.Create>()
        val parents = HashMap<Int, Int>()
        for (op in ops) {
            when (val o = op.op) {
                is UiOp.Create -> {
                    if (o.kind == NAVIGATOR) navigators += o.id
                    creates[o.id] = o
                }

                is UiOp.Children -> o.ids.forEach { parents[it] = o.id }
                else -> Unit
            }
        }

        val drawnBefore = screen?.let { it.rows?.entry != null || it.stack.isNotEmpty() } == true
        val retired = ArrayList<Int>()
        findScreen(creates, parents, retired)
        if (screen == null) return null
        val stacks = creates.values.filter { it.kind == "stack" }.mapTo(HashSet()) { it.id }

        // Phoenix's Java side still has the pages that left, so the core's edits of its own pages don't fit there
        val left = screen?.takeIf { opensOwnPage(it, ops) }?.let(::leavePages).orEmpty()
        retired += left

        val out = BatchBuilder(bytes)
        var changed = false
        var pagesMoved = false
        for (batchOp in ops) {
            val s = screen
            if (s == null) {
                out.keep(batchOp)
                continue
            }
            val op = batchOp.op
            val rows = s.rows
            val rustPages = s.rustPages
            when {
                op is UiOp.Update && op.id == s.navigator -> op.props
                op is UiOp.Create && op.id == s.navigator -> op.props
                else -> null
            }?.firstOrNull { it.key == indexKey }?.let { index -> number(index.value)?.let { s.index = it } }
            when {
                op is UiOp.Children && op.id == s.list -> {
                    val known = rows ?: Rows().also { s.rows = it }
                    known.rust.set(op.ids)
                    changed = listChanged(op.id, known, batchOp, op.ids.firstOrNull()?.takeIf { it in stacks }, out) || changed
                }

                op is UiOp.ChildEdits && op.id == s.list && rows != null -> {
                    rows.rust.edit(op.edits)
                    changed = listChanged(op.id, rows, batchOp, rows.search, out) || changed
                }

                op is UiOp.Children && op.id == s.navigator -> {
                    (rustPages ?: CoreList().also { s.rustPages = it }).set(op.ids)
                    pagesMoved = true
                    changed = navigatorChanged(s, batchOp, left.isNotEmpty(), out) || changed
                }

                op is UiOp.ChildEdits && op.id == s.navigator && rustPages != null -> {
                    rustPages.edit(op.edits)
                    pagesMoved = true
                    changed = navigatorChanged(s, batchOp, left.isNotEmpty(), out) || changed
                }

                op is UiOp.Update && op.id == s.navigator && s.stack.isNotEmpty() && op.props.any { it.key == indexKey } -> {
                    // The core turned to another of its pages below Duskcord's, which stays on top, see below
                    val rest = op.props.filterNot { it.key == indexKey }
                    if (rest.isNotEmpty()) out.add(UiOp.Update(op.id, rest))
                    pagesMoved = true
                    changed = true
                }

                op is UiOp.Delete && listOfNotNull(s.list, s.navigator).any { it in op.ids } -> {
                    val deleted = op.ids.toMutableList()
                    deleteScreenNodes(deleted)
                    out.add(UiOp.Delete(deleted.toIntArray()))
                    changed = true
                }

                op is UiOp.Delete -> {
                    forgetCoreViews(s, op.ids.asList())
                    out.keep(batchOp)
                }

                else -> out.keep(batchOp)
            }
        }

        // The core counts its own pages only, so the page of Duskcord on top has another place now
        screen?.takeIf { pagesMoved && it.stack.isNotEmpty() }?.let { s ->
            out.add(indexOp(s))
            changed = true
        }

        if (retired.isNotEmpty()) {
            forget(retired)
            out.add(UiOp.Delete(retired.toIntArray()))
            changed = true
        }

        // JS draws its views again in the new colors by itself, see [observeTheme]
        if (themeChanged && drawnBefore) {
            val redrawn = replaceEntry() + rebuildPages()
            redrawn.forEach(out::add)
            changed = changed || redrawn.isNotEmpty()
        }
        missingProps += jsProps.missing
        leaveIfEmpty()

        return if (changed) out.build() else null
    }

    /** Without the settings and without a page there is nothing to follow, so batches pass unread again. */
    private fun leaveIfEmpty() {
        if (screen?.let { it.list == null && it.stack.isEmpty() } == true) screen = null
    }

    /**
     * Whether the core opens a page of its own in this batch, while pages of Duskcord are on top. Then that is the page
     * to see, as in the other client, where a page opens above the ones before it.
     */
    private fun opensOwnPage(s: Screen, ops: List<BatchOp>): Boolean {
        val before = s.rustPages?.counted ?: return false
        if (s.stack.isEmpty()) return false
        var pages = before
        var index: Int? = null
        for (batchOp in ops) {
            val op = batchOp.op
            when {
                op is UiOp.Children && op.id == s.navigator -> pages = op.ids
                op is UiOp.ChildEdits && op.id == s.navigator -> pages = applyEdits(pages, op.edits)
                op is UiOp.Update && op.id == s.navigator -> number(op.props.firstOrNull { it.key == indexKey }?.value)?.let { index = it }
            }
        }
        val shown = pages.getOrNull(index ?: return false) ?: return false
        return shown !in before
    }

    /** Every page of Duskcord leaves. Returns the views that have to leave Phoenix. */
    private fun leavePages(s: Screen): List<Int> {
        note("Phoenix opened a page of its own, so Duskcord's pages close")
        val gone = s.stack.flatMap { it.allIds() }
        leave(s.stack.filterIsInstance<JsPage>().map { it.surface })
        s.stack.clear()
        return gone
    }

    /** Learns the settings list from its logout row, which sits 3 views below it, and the navigator above it. */
    private fun findScreen(creates: Map<Int, UiOp.Create>, parents: Map<Int, Int>, retired: MutableList<Int>) {
        for ((id, create) in creates) {
            val isLogout = create.props.any { it.key == accessibilityId && (it.value as? WireValue.Str)?.value == LOGOUT_ROW }
            if (!isLogout) continue
            val above = generateSequence(parents[id]) { parents[it] }.take(MAX_NOTED_PARENTS).toList()
            val named = above.joinToString { "${creates[it]?.kind ?: "?"} $it" }
            note("The logout row came. Views above it in the batch: ${named.ifEmpty { "none" }}")
            val list = parents[id]?.let(parents::get)?.let(parents::get)
            if (list == null) {
                note("So the settings list wasn't found, as it sits 3 views above the logout row")
                continue
            }
            if (screen?.list == list) continue

            val presented = { node: Int ->
                creates[node]?.props?.any { it.key == presentation || it.key == uikitPush } == true
            }
            var navigator: Int? = null
            var cursor: Int? = list
            while (cursor != null) {
                if (cursor in navigators) {
                    navigator = cursor
                    break
                }
                if (presented(cursor)) {
                    navigator = parents[cursor]
                    break
                }
                cursor = parents[cursor]
            }
            val header = creates.values.firstOrNull { c -> c.props.any { it.key == stackHeader } }?.props
            if (header != null) knownHeader = header
            val on = navigator?.let { "on navigator $it" } ?: "on no navigator that Duskcord knows"
            note("The settings list is ${creates[list]?.kind ?: "?"} $list, $on")

            // A new list can come without its navigator in the batch. The pages above it still belong to that navigator.
            val current = screen
            if (current != null && (navigator == current.navigator || navigator == null)) {
                current.rows?.entry?.let { retired += retire(it) }
                current.rows = null
                current.list = list
                if (header != null) current.header = header
                continue
            }
            if (current != null) abandon(current)
            screen = Screen(list, navigator, header)
        }
    }

    /**
     * Forgets what Duskcord drew on [s], whose settings Phoenix replaced by settings on another navigator. The views
     * stay in Phoenix: the core may delete their list in this very batch, so nothing here may name them again.
     */
    private fun abandon(s: Screen) {
        note("Phoenix's settings moved to another navigator, so Duskcord leaves its views on the one before")
        s.rows?.entry?.let { forget(retire(it)) }
        s.rows = null
        s.stack.forEach { forget(it.allIds()) }
        leave(s.stack.filterIsInstance<JsPage>().map { it.surface })
        s.stack.clear()
    }

    /**
     * The core changed the [rows] of the settings list [list]. Writes them with Duskcord's section, or keeps [original]
     * while there is no section to show. Returns whether it wrote something else than [original].
     */
    private fun listChanged(list: Int, rows: Rows, original: BatchOp, search: Int?, out: BatchBuilder): Boolean {
        if (rows.search == null) rows.search = search
        if (rows.entry == null) {
            val (entry, ops) = newEntry()
            ops.forEach(out::add)
            rows.entry = entry
            if (entry != null) note("Duskcord's section goes into the settings list. Views of the core in the list: ${rows.rust.there.size}")
        }
        if (rows.entry == null) {
            out.keep(original)
            return false
        }
        out.add(UiOp.Children(list, withEntry(rows)))
        return true
    }

    /** The children of the list with Duskcord's section first, after the search field if there is one. */
    private fun withEntry(rows: Rows): IntArray {
        val entry = rows.entry ?: return rows.rust.counted
        val ids = rows.rust.there.toMutableList()
        val at = if (rows.search != null && ids.firstOrNull() == rows.search) 1 else 0
        ids.addAll(at, entry.roots)
        return ids.toIntArray()
    }

    /** The section that shows now, with the ops that create its views. None while JS hasn't drawn its section yet. */
    private fun newEntry(): Pair<Entry?, List<UiOp>> {
        if (!usesJs()) return entryOps()
        val surface = jsViews.entry?.takeIf { it.hasRoots } ?: return null to emptyList()
        val ops = draw(surface)
        return JsEntry(surface, drawn.getValue(surface.id)) to ops
    }

    /** The views of [entry], which leave Phoenix now. */
    private fun retire(entry: Entry): List<Int> {
        val ids = entry.ids()
        if (entry is JsEntry) hide(entry.surface)
        return ids
    }

    /**
     * The core changed its pages on the navigator. While Duskcord has pages open, they stay on top of the core's. With
     * [full], they just left, and Phoenix's Java side gets the core's pages by their names and not by the core's edits.
     */
    private fun navigatorChanged(s: Screen, original: BatchOp, full: Boolean, out: BatchBuilder): Boolean {
        val navigator = s.navigator
        if (navigator == null || s.stack.isEmpty() && !full) {
            out.keep(original)
            return false
        }
        out.add(UiOp.Children(navigator, pagesOf(s)))
        return true
    }

    /** Phoenix deletes only the views it names. A list can go away under a page that is still on the navigator. */
    private fun deleteScreenNodes(deleted: MutableList<Int>) {
        val s = screen ?: return
        screen = null
        if (s.list?.let { it in deleted } == true) note("The settings list went away")
        forgetCoreViews(s, deleted)
        val start = deleted.size
        s.rows?.entry?.let { deleted += retire(it) }
        s.rows = null
        s.list = null
        if (s.stack.isNotEmpty()) {
            if (s.navigator?.let { it !in deleted } == true) {
                screen = s
            } else {
                s.stack.forEach { deleted += it.allIds() }
                leave(s.stack.filterIsInstance<JsPage>().map { it.surface })
                s.stack.clear()
            }
        }
        forget(deleted.subList(start, deleted.size).toList())
    }

    /**
     * Phoenix stopped showing the pages of [surfaces], or can't show them, so JS has to close them. JS may still draw
     * into them until it does. None of that shows anymore.
     */
    private fun leave(surfaces: List<JsSurface>) {
        if (surfaces.isEmpty()) return
        for (surface in surfaces) {
            hide(surface)
            surface.leaving = true
        }
        js?.gone(surfaces.map { it.id })
    }

    /** The core deletes views that can be among its rows of the list or its pages on the navigator. */
    private fun forgetCoreViews(s: Screen, deleted: Collection<Int>) {
        val gone = deleted.toHashSet()
        s.rows?.rust?.deleted(gone)
        s.rustPages?.deleted(gone)
    }

    private fun observeTheme(ops: List<BatchOp>): Boolean {
        var lightText = 0
        var darkText = 0
        for (op in ops) {
            val props = when (val o = op.op) {
                is UiOp.Create -> if (o.kind == "text") o.props else continue
                is UiOp.Update -> o.props
                else -> continue
            }
            val argb = when (val value = props.firstOrNull { it.key == color }?.value) {
                is WireValue.I32 -> value.value.toLong()
                is WireValue.I64 -> value.value
                else -> continue
            }
            val luminance = luminance(argb)
            if (luminance < 0.35) lightText++ else if (luminance > 0.65) darkText++
        }
        val next = when {
            lightText >= 3 && lightText >= darkText + 2 -> true
            darkText >= 3 && darkText >= lightText + 2 -> false
            else -> return false
        }
        val changed = next != light
        light = next
        // Also the first time, as JS started with a guess of its own
        if (changed || !themeSeen) js?.theme(next)
        themeSeen = true
        return changed
    }

    // endregion

    // region Events of Phoenix's Java side

    /** Whether Duskcord takes [event]. Runs on Phoenix's main thread, so the work comes later in [perform]. */
    fun take(event: ViewEvent): EventAction = synchronized(lock) { takeLocked(event) }

    private fun takeLocked(event: ViewEvent): EventAction {
        val s = screen
        if (s != null && event.node == s.navigator && s.stack.isEmpty()) {
            // Phoenix went back by itself on the core's own pages, and the core hears of it
            if (event.event == navigate) number(event.payload.field(indexKey))?.let { s.index = it }
        } else if (s != null && event.node == s.navigator) {
            val page = number(event.payload.field(indexKey))
            if (event.event == navigate) {
                val index = page ?: (pageIndex(s) - 1)
                note("Phoenix goes back to page $index")
                return EventAction.NavigateTo(index)
            }
            // A page of Duskcord is on screen now. The core counts its own pages only, and has none at that place.
            if (event.event == appeared && page != null && page >= (s.rustPages?.there?.size ?: 0)) return EventAction.Swallow
        }
        // The core doesn't know Duskcord's views, so no event on them may reach it.
        if (!NodeIds.isOurs(event.node)) return EventAction.Pass
        if (JsViews.isShown(event.node)) {
            tellJs(event)
            return EventAction.Swallow
        }
        val press = presses[event.node] as? SettingsPress
        if (press == null || event.event != pressKey) return EventAction.Swallow
        note("A press on Duskcord's view: $press")
        return EventAction.Pressed(press)
    }

    /** Gives JS an event on one of its views that Phoenix shows. An event of a view that is gone finds nothing. */
    private fun tellJs(event: ViewEvent) {
        val name = table.name(event.event) ?: return
        val view = jsViewOf[event.node] ?: return
        js?.event(view, name, eventPayload(event.payload, table))
    }

    /** The ops that answer [action]. Runs on the thread of Phoenix's core, so no batch of the core comes in between. */
    fun perform(action: EventAction): List<UiOp> = synchronized(lock) {
        val ops = when (action) {
            is EventAction.Pressed -> press(action.press)
            is EventAction.NavigateTo -> wentBack(action.index)
            EventAction.Pass, EventAction.Swallow -> emptyList()
        }
        leaveIfEmpty()
        ops
    }

    /**
     * Phoenix went back to the page at [index]. The pages of this package above it close here. JS is asked about its
     * own: it closes them and tells with new views, or keeps one that took the press, see [jsSettled].
     */
    private fun wentBack(index: Int): List<UiOp> {
        val s = screen ?: return emptyList()
        val ops = ArrayList<UiOp>()
        while (s.stack.lastOrNull() is OwnPage && pageIndex(s) > index) ops += closeTop()

        val above = pageIndex(s) - index
        if (above > 0) {
            val asked = s.stack.asReversed().take(above).takeWhile { it is JsPage }.map { (it as JsPage).surface.id }
            if (asked.isNotEmpty()) js?.back(asked)
        }
        return ops
    }

    /** Draws Duskcord's section and the pages that changed by themselves again, such as the network engine's. */
    fun tick(): List<UiOp> = synchronized(lock) { refreshStale() }

    private fun press(press: SettingsPress): List<UiOp> = when (press) {
        is SettingsPress.Open -> openPage(press.page)
        SettingsPress.Back -> closeTop()
        is SettingsPress.Do -> {
            host.act(press.action)
            refreshStale()
        }
    }

    // endregion

    // region Pages

    /** The pages on the navigator: the core's, then Duskcord's on top of them. */
    private fun pagesOf(s: Screen): IntArray {
        val core = s.rustPages ?: CoreList()
        return if (s.stack.isEmpty()) core.counted else core.there + s.stack.mapNotNull { it.root }
    }

    /** The place of the page that the navigator shows: Duskcord's on top, else the page that the core turned to. */
    private fun pageIndex(s: Screen): Int {
        val last = (s.rustPages?.there?.size ?: 0) + s.stack.count { it.root != null } - 1
        val wanted = s.index?.takeIf { s.stack.isEmpty() } ?: last
        return wanted.coerceIn(0, last.coerceAtLeast(0))
    }

    private fun navigatorOps(s: Screen): List<UiOp> {
        val navigator = s.navigator ?: return emptyList()
        return listOf(UiOp.Children(navigator, pagesOf(s)), indexOp(s))
    }

    /** Lets the navigator show the page on top. */
    private fun indexOp(s: Screen): UiOp =
        UiOp.Update(checkNotNull(s.navigator), listOf(Prop(indexKey, WireValue.I32(pageIndex(s)))))

    private fun openPage(id: PageId): List<UiOp> {
        val s = screen ?: return emptyList()
        if ((s.stack.lastOrNull() as? OwnPage)?.id == id) return emptyList()
        // Without the core's pages, Duskcord's page would replace them.
        if (s.navigator == null || s.rustPages == null) {
            val unknown = if (s.navigator == null) "the navigator isn't" else "the core's pages aren't"
            note("Duskcord's page can't open, as $unknown known")
            return emptyList()
        }
        host.opened(id)
        return buildPage(s, id) + navigatorOps(s)
    }

    private fun buildPage(s: Screen, id: PageId): List<UiOp> {
        val (title, sections) = render(id)
        val header = s.header ?: knownHeader
        val headerPadding = header?.firstOrNull { it.key == padding }?.value
        val headerHeight = header?.firstOrNull { it.key == height }?.value
        val page = Layouts(table, light).page(title, host.texts.back, sections, SettingsPress.Back, headerPadding, headerHeight)

        val ops = ArrayList<UiOp>()
        val builder = NodeBuilder(table, ids)
        val root = builder.build(page, ops)
        remember(builder)

        val content = page.find(PageMarks.CONTENT) ?: error("The page layout has no content")
        val titleNode = page.find(PageMarks.TITLE) ?: error("The page layout has no title")
        val contentIds = content.kids.flatMap { it.ids() }
        val inContent = contentIds.toHashSet()
        val frame = page.ids().filterNot { it in inContent }
        s.stack += OwnPage(id, root, frame, content.id, titleNode.id, contentIds, Pages.shown(host, id))
        return ops
    }

    private fun closeTop(): List<UiOp> {
        val s = screen ?: return emptyList()
        val page = s.stack.removeLastOrNull() ?: return emptyList()
        val gone = page.allIds()
        if (page is JsPage) leave(listOf(page.surface)) else forget(gone)
        return navigatorOps(s) + UiOp.Delete(gone.toIntArray())
    }

    /**
     * Draws Duskcord's section and the open pages again where what they show changed. A page of something that is gone
     * closes, with the pages above it.
     */
    private fun refreshStale(): List<UiOp> {
        val s = screen ?: return emptyList()
        val ops = ArrayList<UiOp>()
        val gone = s.stack.indexOfFirst { it is OwnPage && host.gone(it.id) }
        if (gone >= 0) while (s.stack.size > gone) ops += closeTop()
        val entry = s.rows?.entry
        if (entry is OwnEntry && entry.shown != Pages.entryShown(host)) ops += replaceEntry()
        for (page in s.stack) {
            if (page !is OwnPage) continue
            val shown = Pages.shown(host, page.id)
            if (page.shown != shown) ops += refreshPage(page, shown)
        }
        return ops
    }

    /** Draws the content of [page] again, in place. */
    private fun refreshPage(page: OwnPage, shown: Any): List<UiOp> {
        val ops = ArrayList<UiOp>()
        val (title, sections) = render(page.id)
        val builder = NodeBuilder(table, ids)
        val kids = sections.map { builder.build(it, ops) }
        remember(builder)
        ops += UiOp.Children(page.content, kids.toIntArray())
        ops += UiOp.Update(page.title, listOf(Prop(textKey, WireValue.Str(title))))
        ops += UiOp.Update(page.root, listOf(Prop(paneTitle, WireValue.Str(title))))
        ops += UiOp.Delete(page.contentIds.toIntArray())
        forget(page.contentIds)
        page.contentIds = sections.flatMap { it.ids() }
        page.shown = shown
        return ops
    }

    /** Builds every open page of this package again, as when the theme changes and their frames need new colors. */
    private fun rebuildPages(): List<UiOp> {
        val s = screen ?: return emptyList()
        val old = s.stack.toList()
        val own = old.filterIsInstance<OwnPage>()
        if (own.isEmpty()) return emptyList()
        s.stack.clear()
        val ops = ArrayList<UiOp>()
        for (page in old) {
            if (page !is OwnPage) {
                s.stack += page
                continue
            }
            forget(page.allIds())
            ops += buildPage(s, page.id)
        }
        ops += navigatorOps(s)
        own.forEach { ops += UiOp.Delete(it.allIds().toIntArray()) }
        return ops
    }

    /** Draws the section of this package again. The one of JS draws itself. */
    private fun replaceEntry(): List<UiOp> {
        val s = screen ?: return emptyList()
        val list = s.list ?: return emptyList()
        val rows = s.rows ?: return emptyList()
        val current = rows.entry as? OwnEntry ?: return emptyList()
        val (entry, made) = entryOps()
        val ops = made.toMutableList()
        val old = current.ids()
        rows.entry = entry
        ops += UiOp.Children(list, withEntry(rows))
        forget(old)
        ops += UiOp.Delete(old.toIntArray())
        return ops
    }

    private fun entryOps(): Pair<Entry, List<UiOp>> {
        val shown = Pages.entryShown(host)
        val section = Pages(host, Layouts(table, light)).entry()
        val ops = ArrayList<UiOp>()
        val builder = NodeBuilder(table, ids)
        val root = builder.build(section, ops)
        remember(builder)
        return OwnEntry(root, section.ids(), shown) to ops
    }

    private fun render(id: PageId): Pair<String, List<Node>> {
        val pages = Pages(host, Layouts(table, light))
        return pages.title(id) to pages.sections(id)
    }

    // endregion

    // region Views of JS

    /**
     * Views that JS drew or changed. Runs on the thread of Phoenix's core. Returns the ops that show the change, none
     * while the place of the views isn't on screen. [app] is where a page opens while the settings are closed. It only
     * counts while [wantsApp] is true.
     */
    fun jsBatch(batch: JsBatch, app: AppPages? = null): List<UiOp> = synchronized(lock) {
        val surface = jsViews.surfaceOf(batch)
        // Null while Phoenix has nothing of the surface. Then the batch only changes what is kept of it.
        val shown = drawn[surface.id]
        val out = ArrayList<UiOp>()
        val deleted = ArrayList<Int>()
        var newRoots = false

        for (op in batch.ops) {
            // Before the op, as it may take away the view that it names
            val kind = (op as? JsOp.Update)?.let { surface.views[it.id]?.kind }
            jsViews.apply(surface, op)
            if (op is JsOp.Roots) newRoots = true
            if (shown == null) continue
            when (op) {
                is JsOp.Create -> {
                    // JS never makes a view twice. If it did, Phoenix would keep the first one forever.
                    shown[op.id]?.let { old ->
                        drop(old)
                        deleted += old
                    }
                    out += UiOp.Create(show(shown, op.id, op.kind), jsProps.kind(op.kind), jsProps.create(op.kind, op.props))
                }

                is JsOp.Update -> {
                    val id = shown[op.id]
                    if (id != null && kind != null) out += UiOp.Update(id, jsProps.update(kind, op.props))
                }

                is JsOp.Children -> shown[op.id]?.let { id -> out += UiOp.Children(id, known(shown, op.ids)) }
                is JsOp.Delete -> shown.remove(op.id)?.let { id ->
                    drop(id)
                    deleted += id
                }

                is JsOp.Roots -> Unit
                is JsOp.Scroll -> shown[op.id]?.let { id -> out += UiOp.Scroll(id, jsProps.record(op.target)) }
                is JsOp.Focus -> focus(shown, op)?.let(out::add)
            }
        }

        if (newRoots || shown == null) out += if (surface.page) placePage(surface, app) else placeEntry(surface)
        if (deleted.isNotEmpty()) out += UiOp.Delete(deleted.toIntArray())
        if (batch.closed) out += closeSurface(surface)

        missingProps += jsProps.missing
        leaveIfEmpty()
        out
    }

    /** JS kept a page that [JsLink.back] asked about. Phoenix shows the page on top again. */
    fun jsSettled(): List<UiOp> = synchronized(lock) {
        val s = screen ?: return emptyList()
        if (s.stack.none { it is JsPage }) emptyList() else navigatorOps(s)
    }

    /**
     * JS started to fail, see [JsLink.failed]. Its views leave Phoenix, and the section of this package takes the place
     * of the one that JS drew.
     */
    fun jsFailed(): List<UiOp> = synchronized(lock) {
        val ops = ArrayList<UiOp>()
        val s = screen
        if (s != null) {
            val pages = s.stack.filterIsInstance<JsPage>()
            if (pages.isNotEmpty()) {
                val gone = pages.flatMap { it.allIds() }
                pages.forEach { hide(it.surface) }
                s.stack.removeAll(pages.toSet())
                ops += navigatorOps(s)
                if (gone.isNotEmpty()) ops += UiOp.Delete(gone.toIntArray())
            }
            ops += syncEntry(s)
        }
        // What is left hangs nowhere, such as the views of a page that JS was about to close
        val loose = drawn.values.flatMap { it.values }
        if (loose.isNotEmpty()) ops += UiOp.Delete(loose.toIntArray())
        drawn.clear()
        jsViewOf.clear()
        windows.clear()
        jsViews.clear()
        leaveIfEmpty()
        ops
    }

    /** Gives the view [view] of JS an id for Phoenix, in [shown], the ids of its surface. */
    private fun show(shown: HashMap<Int, Int>, view: Int, kind: String): Int {
        val id = jsViews.takeId()
        shown[view] = id
        jsViewOf[id] = view
        if (kind in HiddenViews.WINDOW_KINDS) windows[id] = kind
        return id
    }

    /** Phoenix has the view [id] of JS no more. */
    private fun drop(id: Int) {
        jsViewOf -= id
        windows -= id
    }

    /** Phoenix has the views of [surface] no more. */
    private fun hide(surface: JsSurface) {
        drawn.remove(surface.id)?.values?.forEach(::drop)
    }

    /** The op that moves the focus. None for a view that Phoenix doesn't have. */
    private fun focus(shown: Map<Int, Int>, op: JsOp.Focus): UiOp? {
        val view = op.id ?: return UiOp.Focus(null)
        return shown[view]?.let { UiOp.Focus(it) }
    }

    /** The ids that Phoenix knows [views] by, without the ones it doesn't have. */
    private fun known(shown: Map<Int, Int>, views: IntArray): IntArray {
        val ids = IntArray(views.size)
        var count = 0
        for (view in views) shown[view]?.let { ids[count++] = it }
        return if (count == views.size) ids else ids.copyOf(count)
    }

    /** The ops that create the views of [surface], each after the views inside it. */
    private fun draw(surface: JsSurface): List<UiOp> {
        hide(surface)
        val shown = HashMap<Int, Int>()
        drawn[surface.id] = shown

        val ops = ArrayList<UiOp>()
        val reached = surface.inOrder()
        val reachedIds = reached.mapTo(HashSet()) { it.id }
        // Views that hang nowhere yet. JS may still name them, so Phoenix has to know them.
        val loose = surface.views.values.filter { it.id !in reachedIds }
        for (view in loose) show(shown, view.id, view.kind)
        for (view in reached) show(shown, view.id, view.kind)

        fun create(view: JsView) {
            ops += UiOp.Create(shown.getValue(view.id), jsProps.kind(view.kind), jsProps.create(view.kind, view.props))
        }

        fun children(view: JsView) {
            if (view.children.isNotEmpty()) ops += UiOp.Children(shown.getValue(view.id), known(shown, view.children))
        }
        loose.forEach(::create)
        for (view in reached) {
            create(view)
            children(view)
        }
        loose.forEach(::children)
        return ops
    }

    /** JS drew its section, or changed the views on top of it. */
    private fun placeEntry(surface: JsSurface): List<UiOp> {
        val s = screen ?: return emptyList()
        val list = s.list ?: return emptyList()
        val rows = s.rows ?: return emptyList()
        val current = rows.entry
        if (current is JsEntry && current.surface === surface && surface.hasRoots) {
            return listOf(UiOp.Children(list, withEntry(rows)))
        }
        return syncEntry(s)
    }

    /** Makes Duskcord's section the one that should show now: the one of JS while JS runs, else the one of this package. */
    private fun syncEntry(s: Screen): List<UiOp> {
        val list = s.list ?: return emptyList()
        val rows = s.rows ?: return emptyList()
        val current = rows.entry
        val wanted = if (usesJs()) jsViews.entry?.takeIf { it.hasRoots } else null
        val fits = when {
            !usesJs() -> current is OwnEntry
            wanted == null -> current == null
            else -> current is JsEntry && current.surface === wanted
        }
        if (fits) return emptyList()

        val ops = ArrayList<UiOp>()
        val old = current?.let(::retire).orEmpty()
        rows.entry = when {
            wanted != null -> {
                ops += draw(wanted)
                JsEntry(wanted, drawn.getValue(wanted.id))
            }

            usesJs() -> null
            else -> entryOps().let { (entry, made) ->
                ops += made
                entry
            }
        }
        if (current == null && rows.entry != null) {
            note("Duskcord's section goes into the settings list. Views of the core in the list: ${rows.rust.there.size}")
        }
        ops += UiOp.Children(list, withEntry(rows))
        if (old.isNotEmpty()) {
            forget(old)
            ops += UiOp.Delete(old.toIntArray())
        }
        return ops
    }

    /** JS opened a page, changed the view on top of one, or took the views of one away. */
    private fun placePage(surface: JsSurface, app: AppPages?): List<UiOp> {
        // JS was told to close the page, and nothing of it shows until it does
        if (surface.leaving) return emptyList()
        val s = screen
        val page = s?.stack?.firstOrNull { it is JsPage && it.surface === surface }
        if (!surface.hasRoots) {
            if (s == null || page == null) return emptyList()
            s.stack.remove(page)
            return navigatorOps(s)
        }
        if (s != null && page != null) return navigatorOps(s)

        val place = if (usesJs()) placeFor(app) else null
        if (place == null) {
            note("A page of Duskcord can't open, as the pages of Phoenix below it aren't known")
            leave(listOf(surface))
            return emptyList()
        }
        val ops = if (surface.id in drawn) emptyList() else draw(surface)
        place.stack += JsPage(surface, drawn.getValue(surface.id))
        return ops + navigatorOps(place)
    }

    /**
     * Where a page of JS opens: on the navigator of Phoenix's settings, or on the one of the whole app, [app], while
     * the settings are closed. Null while the core's pages there aren't known, as Duskcord's page would replace them.
     */
    private fun placeFor(app: AppPages?): Screen? {
        screen?.let { if (it.navigator != null && it.rustPages != null) return it }
        if (app == null || screen?.navigator.let { it != null && it != app.navigator }) return null

        val s = screen ?: Screen(null, app.navigator, knownHeader).also { screen = it }
        s.navigator = app.navigator
        s.index = app.index
        s.rustPages = CoreList().apply {
            set(app.pages)
            deleted(app.gone)
        }
        note("A page of Duskcord opens on the navigator of the app, ${app.navigator}. Pages of the core on it: ${app.pages.size}")
        return s
    }

    /** JS ended [surface]. It deleted the views before, so only what it left goes here. */
    private fun closeSurface(surface: JsSurface): List<UiOp> {
        val ops = ArrayList<UiOp>()
        val shown = drawn[surface.id]
        if (shown != null) {
            val left = shown.values.toIntArray()
            val s = screen
            if (s != null) {
                val page = s.stack.firstOrNull { it is JsPage && it.surface === surface }
                if (page != null) {
                    s.stack.remove(page)
                    ops += navigatorOps(s)
                }
                val rows = s.rows
                val list = s.list
                if (rows != null && list != null && (rows.entry as? JsEntry)?.surface === surface) {
                    rows.entry = null
                    ops += UiOp.Children(list, withEntry(rows))
                }
            }
            if (left.isNotEmpty()) ops += UiOp.Delete(left)
            hide(surface)
        }
        jsViews.remove(surface.id)
        return ops
    }

    // endregion

    private fun remember(builder: NodeBuilder) {
        presses.putAll(builder.presses)
        missingProps += builder.missing
    }

    private fun forget(gone: Collection<Int>) {
        gone.forEach(presses::remove)
    }

    private fun noteSettingsIds(bytes: ByteArray, length: Int) {
        val found = settingsIds(bytes, length, accessibilityId)
        if (found.isEmpty() || found == notedIds) return
        notedIds = found
        settingsNotes++
        note("Batch $batches ($length bytes) names these settings ids: ${found.joinToString()}")
    }

    companion object {
        const val LOGOUT_ROW = "settings.row.logout"
        const val NAVIGATOR = "navigator"

        /** What the page of Duskcord on top is called among what the back button closes. */
        private const val PAGE = "page"

        /** What the ids of the settings' views start with. */
        private const val SETTINGS_IDS = "settings."

        /** Batches whose settings ids [note] gets. Enough for the settings and their pages to open and close. */
        private const val MAX_SETTINGS_NOTES = 12

        private const val MAX_NOTED_PARENTS = 8

        /** Most ids that a note names, and the longest id it takes. */
        private const val MAX_NOTED_IDS = 30
        private const val MAX_ID_LENGTH = 80

        /**
         * The accessibility ids in [bytes] that start with `settings.` and hold only small letters, digits, dots,
         * dashes and underscores. Runs of 4 digits or more become `#`.
         *
         * In a batch, a prop is its key, then its value. A text value is its tag 6 and its length, then its bytes. So
         * only texts after the key [accessibilityId] count, and never a text that the user wrote or sees.
         */
        fun settingsIds(bytes: ByteArray, length: Int, accessibilityId: Int): List<String> {
            val needle = SETTINGS_IDS.toByteArray(Charsets.US_ASCII)
            val found = LinkedHashSet<String>()
            var at = 7
            while (at + needle.size <= length && found.size < MAX_NOTED_IDS) {
                val key = (bytes[at - 7].toInt() and 0xFF) or ((bytes[at - 6].toInt() and 0xFF) shl 8)
                if (!startsAt(bytes, at, needle) || bytes[at - 5] != 6.toByte() || key != accessibilityId) {
                    at++
                    continue
                }
                val size = (bytes[at - 4].toInt() and 0xFF) or
                    ((bytes[at - 3].toInt() and 0xFF) shl 8) or
                    ((bytes[at - 2].toInt() and 0xFF) shl 16) or
                    ((bytes[at - 1].toInt() and 0xFF) shl 24)
                if (size in needle.size..MAX_ID_LENGTH && at + size <= length) {
                    val text = String(bytes, at, size, Charsets.US_ASCII)
                    if (text.all { it in 'a'..'z' || it in '0'..'9' || it == '.' || it == '-' || it == '_' }) {
                        found += text.replace(LONG_NUMBER, "#")
                    }
                }
                at += needle.size
            }
            return found.toList()
        }

        private val LONG_NUMBER = Regex("[0-9]{4,}")

        private fun startsAt(bytes: ByteArray, at: Int, needle: ByteArray): Boolean {
            for (i in needle.indices) if (bytes[at + i] != needle[i]) return false
            return true
        }

        private fun contains(bytes: ByteArray, length: Int, text: String): Boolean {
            val needle = text.toByteArray(Charsets.UTF_8)
            val last = length - needle.size
            var at = 0
            outer@ while (at <= last) {
                for (i in needle.indices) {
                    if (bytes[at + i] != needle[i]) {
                        at++
                        continue@outer
                    }
                }
                return true
            }
            return false
        }

        private fun decimal(value: WireValue?): Double? = when (value) {
            is WireValue.I32 -> value.value.toDouble()
            is WireValue.I64 -> value.value.toDouble()
            is WireValue.F64 -> value.value
            else -> null
        }

        private fun number(value: WireValue?): Int? = when (value) {
            is WireValue.I32 -> value.value
            is WireValue.I64 -> value.value.toInt()
            is WireValue.F64 -> value.value.toInt()
            else -> null
        }

        private fun luminance(argb: Long): Double {
            val red = (argb shr 16 and 0xFF).toDouble()
            val green = (argb shr 8 and 0xFF).toDouble()
            val blue = (argb and 0xFF).toDouble()
            return (0.2126 * red + 0.7152 * green + 0.0722 * blue) / 255.0
        }

        /** Applies [edits] to the children [old], as Phoenix does. */
        fun applyEdits(old: IntArray, edits: List<ChildEdit>): IntArray {
            val out = ArrayList<Int>()
            var cursor = 0
            for (edit in edits) {
                val keep = edit.keep.coerceAtLeast(0)
                val del = edit.del.coerceAtLeast(0)
                for (i in cursor until minOf(cursor + keep, old.size)) out += old[i]
                cursor += keep + del
                edit.ins.forEach { out += it }
            }
            for (i in cursor until old.size) out += old[i]
            return out.toIntArray()
        }
    }
}
