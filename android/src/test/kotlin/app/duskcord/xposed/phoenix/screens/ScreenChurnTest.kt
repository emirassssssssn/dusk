package app.duskcord.xposed.phoenix.screens

import java.util.Random
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue
import kotlin.test.fail

/**
 * Many random changes by Phoenix's core and by scripts, one after the other. After each, Phoenix's Java side has to
 * show what the core and the scripts asked for, and the scripts have to know which of their views left.
 */
class ScreenChurnTest {
    @Test
    fun `random changes by the core and by scripts leave Phoenix with the right views`() {
        val seen = Seen()
        for (seed in 1L..80L) Churn(seed, seen).run(steps = 220)

        // The runs are only worth something if they met what they are for, and often
        println("ScreenChurnTest met: $seen")
        assertTrue(seen.placed >= 1500, "grafts that went in: $seen")
        assertTrue(seen.lost >= 400, "grafts that lost their place to the core: $seen")
        assertTrue(seen.refused >= 100, "places that Phoenix didn't have: $seen")
        assertTrue(seen.moved >= 50, "grafts that moved: $seen")
        assertTrue(seen.anew >= 100, "times that the core started anew: $seen")
        assertTrue(seen.late >= 100, "views that waited to be deleted: $seen")
        assertTrue(seen.rewritten >= 1500, "batches that went to Phoenix with other children: $seen")
    }

    @Test
    fun `a long run of random changes leaves Phoenix with the right views`() {
        Churn(2027, Seen()).run(steps = 6000)
    }
}

/** What the runs met, to tell whether they test what they are for. */
private class Seen {
    var placed = 0
    var lost = 0
    var refused = 0
    var moved = 0
    var anew = 0
    var late = 0
    var rewritten = 0

    override fun toString() = "placed $placed, lost $lost, refused $refused, moved $moved, anew $anew, late $late, rewritten $rewritten"
}

/** One run. What goes wrong fails with the seed and the step, so it can be run again. */
private class Churn(private val seed: Long, private val met: Seen) {
    private val random = Random(seed)
    private val rig = ScreensRig()
    private val java get() = rig.java
    private var step = 0

    // region What the core has

    /** The views of the core that are there. */
    private val living = LinkedHashSet<Int>()
    private val parentOf = HashMap<Int, Int>()
    private val nameOf = HashMap<Int, String>()
    private var top = 0
    private var nextId = 100
    private var epoch = 1

    /** The children that the core thinks a view has, without the ones it took away. */
    private fun kids(view: Int): List<Int> = rig.core.list(view).filter { it in living && parentOf[it] == view }

    /** The view with everything inside it, the view first. */
    private fun subtree(view: Int): List<Int> {
        val out = ArrayList<Int>()
        fun visit(at: Int) {
            out += at
            kids(at).forEach(::visit)
        }
        visit(view)
        return out
    }

    private fun <T> List<T>.pick(): T? = if (isEmpty()) null else this[random.nextInt(size)]

    private fun name(): String? = if (random.nextInt(3) == 0) null else NAMES[random.nextInt(NAMES.size)]

    private fun FakeCore.Batch.make(parent: Int): Int {
        val id = nextId++
        val name = name()
        if (name == null) create(id) else named(id, name)
        living += id
        parentOf[id] = parent
        if (name != null) nameOf[id] = name
        return id
    }

    /** A small screen. With [anew], the core starts its views anew first. */
    private fun scene(anew: Boolean) = rig.core {
        if (anew) {
            root(0)
            living.clear()
            parentOf.clear()
            nameOf.clear()
            epoch++
        }
        top = nextId++
        create(top)
        living += top
        val children = IntArray(3) { make(top) }
        children(top, *children)
        root(top)
    }

    private fun FakeCore.Batch.add() {
        val parent = living.toList().pick() ?: return
        val list = rig.core.list(parent).toMutableList()
        val id = make(parent)
        list.add(random.nextInt(list.size + 1), id)
        edit(parent, *list.toIntArray())
    }

    private fun FakeCore.Batch.remove() {
        val victim = living.filter { it != top }.pick() ?: return
        val parent = parentOf.getValue(victim)
        val gone = subtree(victim)
        val without = (rig.core.list(parent) - victim).toIntArray()
        when (random.nextInt(4)) {
            // The core takes the view away and leaves the list of its parent for later, as Phoenix allows
            0 -> delete(*gone.toIntArray())
            1 -> {
                delete(*gone.toIntArray())
                edit(parent, *without)
            }

            else -> {
                edit(parent, *without)
                delete(*gone.toIntArray())
            }
        }
        for (id in gone) {
            living -= id
            parentOf -= id
            nameOf -= id
        }
    }

    private fun FakeCore.Batch.move() {
        val victim = living.filter { it != top }.pick() ?: return
        val from = parentOf.getValue(victim)
        val inside = subtree(victim).toSet()
        val to = living.filter { it !in inside && it != from }.pick() ?: return
        val without = (rig.core.list(from) - victim).toIntArray()
        val with = rig.core.list(to).toMutableList().also { it.add(random.nextInt(it.size + 1), victim) }.toIntArray()
        if (random.nextBoolean()) {
            edit(from, *without)
            edit(to, *with)
        } else {
            edit(to, *with)
            edit(from, *without)
        }
        parentOf[victim] = to
    }

    private fun FakeCore.Batch.rename() {
        val view = living.toList().pick() ?: return
        val name = name()
        rename(view, name)
        if (name == null) nameOf -= view else nameOf[view] = name
    }

    /** The core sends a whole list: the children that are there, in another order. */
    private fun FakeCore.Batch.replace() {
        val parent = living.toList().pick() ?: return
        val list = kids(parent).toMutableList()
        list.shuffle(random)
        children(parent, *list.toIntArray())
    }

    private fun coreStep() {
        if (random.nextInt(70) == 0) {
            scene(anew = true)
            met.anew++
            for (script in scripts.values) if (script.state != State.GONE) script.state = State.GONE
            return
        }
        rig.core {
            repeat(1 + random.nextInt(3)) {
                val many = living.size > 45
                when (random.nextInt(11)) {
                    0, 1, 2 -> if (many) remove() else add()
                    3, 4 -> remove()
                    5, 6 -> move()
                    7, 8 -> rename()
                    9 -> replace()
                    else -> frame()
                }
            }
        }
        // What the core changed can take the place of a graft away
        for (script in scripts.values) {
            if (script.state != State.PLACED || holds(script)) continue
            script.state = State.GONE
            met.lost++
        }
    }

    // endregion

    // region What scripts draw

    private enum class State { WAITING, PLACED, GONE }

    private class Script(val surface: Int) {
        var state = State.WAITING

        var parent = 0
        var anchor = 0
        var side = "end"

        /** The names that the script says it saw, which Duskcord checks, or null. */
        var parentName: String? = null
        var anchorName: String? = null

        /** Which time of the core's views the script meant when it chose the place. */
        var epoch = 0

        /** The names that the views had when the graft went in. */
        var placedParentName: String? = null
        var placedAnchorName: String? = null

        /** The views on top. Each is a text, or a box with one text in it, which is the view after it. */
        val roots = ArrayList<Int>()
        val boxes = HashSet<Int>()
        var nextView = 1

        fun views(): Int = roots.size + boxes.size

        fun place(): String {
            val fields = ArrayList<String>()
            fields += "\"p\":$parent"
            if (anchor != 0) fields += "\"a\":$anchor"
            fields += "\"w\":\"$side\""
            parentName?.let { fields += "\"pn\":\"$it\"" }
            anchorName?.let { fields += "\"an\":\"$it\"" }
            return fields.joinToString(",")
        }
    }

    private val scripts = LinkedHashMap<Int, Script>()
    private var nextSurface = 1

    /** What the text of a view of a script says: whose it is. */
    private fun label(script: Script, view: Int) = "g${script.surface}-$view"

    /** The ops that make a new view on top of [script], and the view. */
    private fun grow(script: Script, ops: ArrayList<String>): Int {
        val root = script.nextView++
        if (random.nextInt(3) == 0) {
            val text = script.nextView++
            ops += """["c",$root,"view",{}]"""
            ops += """["c",$text,"text",{"text":"${label(script, text)}"}]"""
            ops += """["k",$root,[$text]]"""
            script.boxes += root
        } else {
            ops += """["c",$root,"text",{"text":"${label(script, root)}"}]"""
        }
        script.roots += root
        return root
    }

    /** The ops that delete the view [root] on top of [script]. */
    private fun shrink(script: Script, root: Int, ops: ArrayList<String>) {
        script.roots -= root
        ops += """["d",$root]"""
        if (script.boxes.remove(root)) ops += """["d",${root + 1}]"""
    }

    /** Chooses a place for [script], mostly one that is there. */
    private fun choose(script: Script) {
        val parent = living.toList().pick()!!
        val children = kids(parent)
        script.parent = parent
        script.side = listOf("start", "end", "before", "after")[random.nextInt(4)]
        script.anchor = 0
        val beside = script.side == "before" || script.side == "after"
        if (beside || random.nextInt(3) == 0) script.anchor = children.pick() ?: 0
        if (beside && script.anchor == 0) script.side = "end"
        script.parentName = if (random.nextBoolean()) nameOf[parent] else null
        script.anchorName = if (script.anchor != 0 && random.nextBoolean()) nameOf[script.anchor] else null
        script.epoch = epoch

        // Now and then a place that Phoenix doesn't have
        when (random.nextInt(40)) {
            0 -> script.parentName = "another.name"
            1 -> if (script.anchor != 0) script.anchorName = "another.name"
            2 -> script.parent = 999_999
            3 -> script.anchor = top
            4 -> script.epoch = epoch - 1
            5 -> if (!beside) script.side = "before".also { script.anchor = 0 }
        }
    }

    /** Whether Phoenix has the place that [script] names, as Duskcord judges it when the graft goes in. */
    private fun fits(script: Script): Boolean {
        if (script.epoch != epoch) return false
        if (script.parent !in living) return false
        if (script.parentName != null && nameOf[script.parent] != script.parentName) return false
        if (script.anchor == 0) return script.side == "start" || script.side == "end"
        if (script.anchor !in living) return false
        if (script.anchorName != null && nameOf[script.anchor] != script.anchorName) return false
        return parentOf[script.anchor] == script.parent && script.anchor in rig.core.list(script.parent)
    }

    /** Whether a graft that is in still has its place. */
    private fun holds(script: Script): Boolean {
        if (script.parent !in living || nameOf[script.parent] != script.placedParentName) return false
        if (script.anchor == 0) return true
        if (script.anchor !in living || nameOf[script.anchor] != script.placedAnchorName) return false
        return parentOf[script.anchor] == script.parent && script.anchor in rig.core.list(script.parent)
    }

    /** What becomes of [script] when Duskcord tries to put it in. */
    private fun settle(script: Script) {
        if (script.roots.isEmpty()) {
            script.state = State.WAITING
        } else if (fits(script)) {
            script.state = State.PLACED
            script.placedParentName = nameOf[script.parent]
            script.placedAnchorName = if (script.anchor != 0) nameOf[script.anchor] else null
            met.placed++
        } else {
            script.state = State.GONE
            met.refused++
        }
    }

    private fun send(script: Script, ops: List<String>, place: Boolean = false, closed: Boolean = false) {
        rig.graft(script.surface, ops.joinToString(","), if (place) script.place() else null, script.epoch, closed)
    }

    private fun draw() {
        val script = Script(nextSurface++)
        scripts[script.surface] = script
        choose(script)
        val ops = ArrayList<String>()
        val roots = ArrayList<Int>()
        // Now and then a graft that has nothing to show yet
        repeat(random.nextInt(3)) { roots += grow(script, ops) }
        ops += """["r",[${roots.joinToString(",")}]]"""
        send(script, ops, place = true)
        settle(script)
    }

    private fun change() {
        val script = scripts.values.toList().pick() ?: return
        val ops = ArrayList<String>()
        when (random.nextInt(3)) {
            0 -> grow(script, ops)
            1 -> script.roots.toList().pick()?.let { shrink(script, it, ops) } ?: grow(script, ops)
            else -> script.roots.toList().forEach { shrink(script, it, ops) }
        }
        // The views on top in the order that the script has them now. Mostly first, as the layer does.
        val roots = """["r",[${script.roots.joinToString(",")}]]"""
        if (random.nextInt(4) == 0) ops += roots else ops.add(0, roots)
        // A view on top that is made behind the list of them is named before it is there
        val before = script.state
        send(script, ops)
        if (before == State.WAITING) settle(script) else if (before == State.PLACED && script.roots.isEmpty()) script.state = State.WAITING
    }

    private fun move() {
        val script = scripts.values.filter { it.state != State.GONE }.pick() ?: return
        val before = script.state
        val old = script.place()
        choose(script)
        send(script, emptyList(), place = true)
        if (before == State.PLACED && old == script.place()) return
        settle(script)
        if (before == State.PLACED && script.state == State.PLACED) met.moved++
    }

    private fun close() {
        val script = scripts.values.toList().pick() ?: return
        val ops = ArrayList<String>()
        if (random.nextBoolean()) script.roots.toList().forEach { shrink(script, it, ops) }
        send(script, ops, closed = true)
        scripts -= script.surface
        closed += script.surface
    }

    private val closed = HashSet<Int>()

    /** The surfaces that the model expects to have left, with the ones that a script ended after that. */
    private val left = LinkedHashSet<Int>()

    private fun jsStep() {
        when (random.nextInt(9)) {
            0, 1, 2 -> draw()
            3, 4 -> change()
            5 -> move()
            6 -> close()
            // The layer ends a graft when it hears that the graft left
            7 -> scripts.values.filter { it.state == State.GONE }.pick()?.let { script ->
                send(script, emptyList(), closed = true)
                scripts -= script.surface
                closed += script.surface
            }

            else -> Unit
        }
    }

    // endregion

    // region What a script knows of the names on screen

    private val watching = seed % 3 == 0L
    private val hiding = seed % 2 == 0L
    private val seen = HashMap<Int, String>()
    private var heardSoFar = 0
    private var rooted = 0

    private fun follow() {
        while (heardSoFar < rig.heard.size) {
            val item = rig.heard[heardSoFar++]
            when (item[0]) {
                "o" -> assertEquals(1, ++rooted, at("the script heard twice that there are screens"))
                "r" -> {
                    seen.clear()
                    rooted = 0
                }

                "+" -> assertNull(seen.put(item[1] as Int, item[2] as String), at("a name came twice for ${item[1]}"))
                "-" -> assertEquals(item[2], seen.remove(item[1] as Int), at("a name left that wasn't there for ${item[1]}"))
                else -> fail(at("the script heard $item"))
            }
        }
    }

    // endregion

    private fun at(what: String) = "Seed $seed, step $step: $what"

    fun run(steps: Int) {
        if (watching) assertEquals(emptyList(), rig.screens.watch(listOf(WATCHED, "$WATCHED_START*")))
        if (hiding) {
            rig.screens.hide(listOf(mapOf("n" to HIDDEN, "r" to "view")))
            rig.advance()
        }
        scene(anew = false)
        check()

        while (step++ < steps) {
            if (random.nextInt(5) < 3) coreStep() else jsStep()
            // The views of a graft whose parent went leave a little later
            if (random.nextInt(4) == 0) rig.advance(PhoenixScreens.EXIT_MS)
            check()
        }

        rig.advance(PhoenixScreens.EXIT_MS)
        check()
        val mine = scripts.values.filter { it.state == State.PLACED }.sumOf { it.views() }
        assertEquals(mine, java.own.size, at("views of scripts that Phoenix still has"))
        met.rewritten += rig.rewritten
    }

    private fun check() {
        assertEquals(emptyList(), java.rejected, at("Phoenix refused a batch"))
        assertEquals(emptyList(), java.problems, at("Phoenix shows something wrong"))
        assertEquals(emptyList(), rig.warnings, at("Duskcord gave up"))
        assertTrue(rig.screens.on, at("the screens are off"))
        assertEquals(epoch, rig.epoch, at("the time of the core's views"))

        // The views that the core asked for, in its order
        for (view in living) {
            assertEquals(kids(view), java.children(view).filter { it < OWN }, at("the core's children of $view"))
            if (hiding) assertEquals(nameOf[view] == HIDDEN, java.hidden(view), at("whether $view is hidden"))
        }
        assertEquals(living.size, rig.screens.coreViews, at("the views that Duskcord follows"))

        // The scripts heard of exactly the grafts that lost their place
        for (script in scripts.values) if (script.state == State.GONE) left += script.surface
        assertEquals(left, rig.gone.toSet(), at("the grafts that left"))
        assertEquals(rig.gone.size, rig.gone.toSet().size, at("a graft left twice"))

        // Every graft that is in shows at its place, and nothing else of a script shows anywhere
        val texts = HashMap<String, Int>()
        for (view in java.own) java.text(view.id)?.let { texts[it] = view.id }
        val expected = HashSet<Int>()
        for (script in scripts.values) {
            if (script.state != State.PLACED) continue
            val shown = java.children(script.parent)
            val roots = script.roots.map { root ->
                if (root in script.boxes) {
                    val text = texts[label(script, root + 1)] ?: fail(at("no text in a box of graft ${script.surface}"))
                    expected += text
                    java.views.getValue(text).parent ?: fail(at("a text of graft ${script.surface} hangs nowhere"))
                } else {
                    texts[label(script, root)] ?: fail(at("no view $root of graft ${script.surface}"))
                }
            }
            expected += roots
            val first = shown.indexOf(roots[0])
            assertTrue(first >= 0, at("graft ${script.surface} isn't in ${script.parent}"))
            assertEquals(roots, shown.drop(first).take(roots.size), at("the views on top of graft ${script.surface}"))
            val coreBefore = shown.take(first).lastOrNull { it < OWN }
            val coreAfter = shown.drop(first + roots.size).firstOrNull { it < OWN }
            when (script.side) {
                "start" -> assertNull(coreBefore, at("graft ${script.surface} at the start"))
                "end" -> assertNull(coreAfter, at("graft ${script.surface} at the end"))
                "before" -> assertEquals(script.anchor, coreAfter, at("graft ${script.surface} before its view"))
                else -> assertEquals(script.anchor, coreBefore, at("graft ${script.surface} after its view"))
            }
        }
        // A view of a graft whose parent the core took away stays with Phoenix for a moment, but off the screen
        val onScreen = java.tree(top).map { it.id }.filter { it >= OWN }
        assertEquals(expected.sorted(), onScreen.sorted(), at("the views of scripts on screen"))
        if (java.own.size > onScreen.size) met.late++
        val mine = scripts.values.filter { it.state == State.PLACED }.sumOf { it.views() }
        assertEquals(mine, rig.screens.graftViews, at("the views of scripts that Duskcord has"))

        if (watching) {
            follow()
            val named = living.filter { nameOf[it] == WATCHED || nameOf[it]?.startsWith(WATCHED_START) == true }.associateWith { nameOf.getValue(it) }
            assertEquals(named, seen, at("the names that the script knows"))
        }
    }

    private companion object {
        const val OWN = 0x5000_0000
        val NAMES = listOf("n.one", "n.two", "n.three", "m.four:12345", "m.five")
        const val HIDDEN = "n.three"
        const val WATCHED = "n.one"
        const val WATCHED_START = "m."
    }
}
