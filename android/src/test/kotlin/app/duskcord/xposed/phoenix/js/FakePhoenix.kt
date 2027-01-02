package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.screens.AppPages
import app.duskcord.xposed.phoenix.settings.EventAction
import app.duskcord.xposed.phoenix.settings.PageHost
import app.duskcord.xposed.phoenix.settings.SettingsScreen
import app.duskcord.xposed.phoenix.settings.Shows
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireValue

/** A view as Phoenix's Java side keeps it. */
internal class FakeView(val id: Int, val kind: String) {
    val props = HashMap<Int, WireValue>()
    var children = IntArray(0)
}

/**
 * Stands in for Phoenix around Duskcord's screen: the core that sends its settings, and the Java side that keeps the
 * views. It does what `PhoenixBridge` does in the app, on the thread of the test.
 *
 * It fails for everything that would break the real Phoenix: a view that is created twice, a view that is named
 * before it exists or after it was deleted, and a view that is deleted twice. Only a list may go on naming a view that
 * the core took away. Phoenix leaves it out of what shows, and the core's edits still count it.
 */
internal class FakePhoenix(
    host: PageHost,
    private val js: JsLink? = null,
    val table: PropTable = phoenixTable(),
    jsViews: JsViews = JsViews(),
) : ViewSink {
    val views = HashMap<Int, FakeView>()
    val notes = ArrayList<String>()

    /** Ids of all views that were ever deleted. Phoenix's own views never get an id again, and neither may Duskcord's. */
    val deleted = HashSet<Int>()

    /** Events that Duskcord left to Phoenix's core. */
    val passed = ArrayList<ViewEvent>()

    val screen = SettingsScreen(table, host, notes::add, js, jsViews)

    /** Where a page opens while the settings are closed, as `PhoenixScreens` tells it in the app. */
    var app: AppPages? = null

    /** The view that got the focus last, if none took it away. */
    var focused: Int? = null

    /** Every time that a view was told to scroll: its id, and where to. */
    val scrolls = ArrayList<Pair<Int, Map<String, Any?>>>()

    fun key(name: String) = table.key(name)

    private var showed = false

    /** Applies ops as Phoenix's Java side does. Before that, the scripts hear whether their views come or left, as in the app. */
    fun apply(ops: List<UiOp>) {
        val shows = screen.shows == Shows.JS
        if (shows != showed) js?.showing(shows)
        showed = shows

        for (op in ops) {
            when (op) {
                is UiOp.Create -> {
                    check(op.id !in views) { "View ${op.id} is created twice" }
                    // The core of this test counts its few views by hand. Duskcord's own never come twice.
                    check(op.id !in deleted || !NodeIds.isOurs(op.id)) { "View ${op.id} is created again after it was deleted" }
                    val view = FakeView(op.id, op.kind)
                    for (prop in op.props) view.props[prop.key] = prop.value
                    views[op.id] = view
                }

                is UiOp.Update -> {
                    val view = views[op.id] ?: error("View ${op.id} gets props, but doesn't exist")
                    for (prop in op.props) if (prop.value == WireValue.Null) view.props.remove(prop.key) else view.props[prop.key] = prop.value
                }

                is UiOp.Children -> {
                    val view = views[op.id] ?: error("View ${op.id} gets children, but doesn't exist")
                    for (child in op.ids) check(mayName(child)) { "View ${op.id} gets the child $child, which doesn't exist" }
                    check(op.ids.toSet().size == op.ids.size) { "View ${op.id} gets a child twice" }
                    view.children = op.ids
                }

                is UiOp.ChildEdits -> {
                    val view = views[op.id] ?: error("View ${op.id} gets edits, but doesn't exist")
                    view.children = SettingsScreen.applyEdits(view.children, op.edits)
                }

                is UiOp.Delete -> for (id in op.ids) {
                    check(views.remove(id) != null) { "View $id is deleted, but doesn't exist" }
                    deleted += id
                }

                is UiOp.Focus -> {
                    op.id?.let { check(it in views) { "View $it gets the focus, but doesn't exist" } }
                    focused = op.id
                }

                is UiOp.Scroll -> {
                    check(op.id in views) { "View ${op.id} is told to scroll, but doesn't exist" }
                    scrolls += op.id to target(op.target)
                }

                is UiOp.BackEntries, is UiOp.Other -> Unit
            }
        }
        // A deleted view may not stay the child of a view that lives on
        for (view in views.values) for (child in view.children) check(mayName(child)) { "View ${view.id} keeps the deleted child $child" }
    }

    private fun mayName(child: Int) = child in views || !NodeIds.isOurs(child) && child in deleted

    /** Where a view is told to scroll, by the names of the fields. */
    private fun target(value: WireValue): Map<String, Any?> = (value as WireValue.Obj).fields.associate { (key, field) ->
        checkNotNull(table.name(key)) to when (field) {
            is WireValue.I32 -> field.value
            is WireValue.F64 -> field.value
            is WireValue.Str -> field.value
            is WireValue.Bool -> field.value
            else -> error("A target has no field like $field")
        }
    }

    /** A batch of Phoenix's core. Duskcord's screen changes it first, as in the app. */
    fun core(vararg ops: UiOp) {
        val bytes = UiOps.encode(ops.toList())
        val out = screen.rewrite(bytes, bytes.size)
        apply(UiOps.decode(out ?: bytes).map { it.op })
    }

    fun create(id: Int, kind: String, vararg props: Pair<String, WireValue>) =
        UiOp.Create(id, kind, props.map { (name, value) -> Prop(key(name), value) })

    /** The navigator comes first, with the core's main page on it. */
    fun startApp() = core(create(NAVIGATOR, "navigator"), create(MAIN_PAGE, "view"), UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE)))

    /** The core pushes its settings: a list, a section, a group and the logout row, on a page of the navigator. */
    fun openSettings(vararg extra: UiOp) = core(
        *extra,
        create(LOGOUT, "view", "accessibilityId" to WireValue.Str(SettingsScreen.LOGOUT_ROW)),
        create(GROUP, "view"),
        UiOp.Children(GROUP, intArrayOf(LOGOUT)),
        create(SECTION, "view"),
        UiOp.Children(SECTION, intArrayOf(GROUP)),
        create(LIST, "scroll"),
        UiOp.Children(LIST, intArrayOf(SECTION)),
        create(SETTINGS_PAGE, "view", "uikitPush" to WireValue.Bool(true)),
        UiOp.Children(SETTINGS_PAGE, intArrayOf(LIST)),
        UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE, SETTINGS_PAGE)),
        UiOp.Update(NAVIGATOR, listOf(Prop(key("index"), WireValue.I32(1)))),
    )

    /** The core takes its settings off the navigator and deletes them. */
    fun closeSettings() = core(
        UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE)),
        UiOp.Update(NAVIGATOR, listOf(Prop(key("index"), WireValue.I32(0)))),
        UiOp.Delete(intArrayOf(SETTINGS_PAGE, LIST, SECTION, GROUP, LOGOUT)),
    )

    // region What JS draws, as `PhoenixBridge` passes it on

    override fun batch(batch: JsBatch) = apply(screen.jsBatch(batch, app?.takeIf { batch.page && screen.wantsApp }))

    override fun settled() = apply(screen.jsSettled())

    override fun failed() = apply(screen.jsFailed())

    // endregion

    /** Something the user does with a view, as Phoenix's Java side tells it. */
    fun event(node: Int, name: String, payload: WireValue = WireValue.Null) {
        val event = ViewEvent(node, key(name), payload)
        when (val action = screen.take(event)) {
            EventAction.Pass -> passed += event
            EventAction.Swallow -> Unit
            else -> apply(screen.perform(action))
        }
    }

    /** The user goes back to the page at [index] with the button of the phone, which Phoenix tells its navigator. */
    fun goBack(index: Int) = event(NAVIGATOR, "navigate", WireValue.Obj(listOf(key("index") to WireValue.I32(index))))

    // region What shows

    /** The view that the navigator shows. */
    val shownPage: Int get() = pages[pageIndex]

    /** The pages on the navigator, the one on top last. */
    val pages: IntArray get() = counted.filter(views::containsKey).toIntArray()

    /** The same with the ones that the core took away and still counts. */
    val counted: IntArray get() = views.getValue(NAVIGATOR).children

    val pageIndex: Int get() = (views.getValue(NAVIGATOR).props[key("index")] as WireValue.I32).value

    /** The views of the settings list, in order. */
    val rows: IntArray get() = views.getValue(LIST).children

    /** All views below [root], with it, the outer ones first. */
    fun tree(root: Int): List<FakeView> {
        val out = ArrayList<FakeView>()
        fun visit(id: Int) {
            val view = views[id] ?: return
            out += view
            view.children.forEach(::visit)
        }
        visit(root)
        return out
    }

    fun text(view: FakeView): String? = (view.props[key("text")] as? WireValue.Str)?.value

    /** The texts that show below [root], in order. */
    fun texts(root: Int): List<String> = tree(root).mapNotNull(::text)

    /** Whether [view] tells Phoenix that it wants the event [name]. */
    fun listens(view: FakeView, name: String): Boolean =
        (view.props[key("on")] as? WireValue.Arr)?.items?.any { (it as? WireValue.Str)?.value == name } == true

    /**
     * The view to press for the text [text] below [root]: the nearest view around the text that listens to presses.
     * Null if there is none.
     */
    fun pressable(root: Int, text: String): FakeView? {
        var found: FakeView? = null
        fun visit(id: Int, press: FakeView?) {
            val view = views[id] ?: return
            val mine = if (listens(view, "press")) view else press
            if (found == null && text(view) == text) found = mine
            view.children.forEach { visit(it, mine) }
        }
        visit(root, null)
        return found
    }

    /** Presses the row with [text] below [root]. Fails if nothing there can be pressed. */
    fun press(root: Int, text: String) {
        val view = pressable(root, text) ?: error("Nothing to press for \"$text\" in ${texts(root)}")
        event(view.id, "press")
    }

    /** The text of the prop [name] of [view], if it has one. */
    fun str(view: FakeView, name: String): String? = (view.props[key(name)] as? WireValue.Str)?.value

    /** The nearest view around [id], or the view itself, that listens to presses. */
    fun pressableAround(id: Int): FakeView? {
        val parents = HashMap<Int, Int>()
        for (view in views.values) for (child in view.children) parents[child] = view.id
        return generateSequence(id) { parents[it] }.mapNotNull(views::get).firstOrNull { listens(it, "press") }
    }

    /** The views of Duskcord that Phoenix has: the ones of JS, and the ones of the pages that are written in Kotlin. */
    val jsViews: List<FakeView> get() = views.values.filter { JsViews.isShown(it.id) }
    val ownViews: List<FakeView> get() = views.values.filter { NodeIds.isOurs(it.id) && !JsViews.isShown(it.id) }

    // endregion

    companion object {
        const val NAVIGATOR = 1
        const val MAIN_PAGE = 5
        const val SETTINGS_PAGE = 2
        const val LOGOUT = 10
        const val GROUP = 11
        const val SECTION = 12
        const val LIST = 13

        /** The prop names of Discord 361.7, in the order of its table. */
        fun phoenixTable(): PropTable {
            val stream = FakePhoenix::class.java.getResourceAsStream("/phoenix/props-361.7.txt") ?: error("The test has no prop table")
            return PropTable(stream.bufferedReader().readLines().filter(String::isNotEmpty))
        }
    }
}
