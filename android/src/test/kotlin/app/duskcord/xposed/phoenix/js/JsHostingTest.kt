package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.screens.AppPages
import app.duskcord.xposed.phoenix.screens.BackTarget
import app.duskcord.xposed.phoenix.settings.FakePageHost
import app.duskcord.xposed.phoenix.settings.Shows
import app.duskcord.xposed.phoenix.ui.ChildEdit
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** How Duskcord's screen puts the views of JS into Phoenix, with batches that the test writes by hand. */
class JsHostingTest {
    /** Stands in for the engine: keeps what the screen tells it. */
    private class Link : JsLink {
        override var failed = false
        val events = ArrayList<Triple<Int, String, String?>>()
        val backs = ArrayList<List<Int>>()
        val gone = ArrayList<Int>()
        val themes = ArrayList<Boolean>()

        override fun event(view: Int, name: String, payload: String?) {
            events += Triple(view, name, payload)
        }

        override fun back(surfaces: List<Int>) {
            backs += surfaces
        }

        override fun gone(surfaces: List<Int>) {
            gone += surfaces
        }

        override fun theme(light: Boolean) {
            themes += light
        }

        override fun broke(reason: String) {
            failed = true
        }
    }

    private val link = Link()
    private val jsViews = JsViews()
    private val host = FakePageHost()
    private var phoenix = FakePhoenix(host, link, jsViews = jsViews)

    /** A batch for the section, which is surface 1. */
    private fun entry(vararg ops: String) = phoenix.batch(JsBatch.parse("""{"s":1,"k":"entry","o":[${ops.joinToString(",")}]}"""))

    private fun page(surface: Int, vararg ops: String) =
        phoenix.batch(JsBatch.parse("""{"s":$surface,"k":"page","o":[${ops.joinToString(",")}]}"""))

    private fun end(surface: Int, vararg ops: String) =
        phoenix.batch(JsBatch.parse("""{"s":$surface,"k":"page","o":[${ops.joinToString(",")}],"x":true}"""))

    /** A section of a row with a text in it: the views 1, 2 and 3 of JS. */
    private fun drawSection() = entry(
        """["c",1,"view",{"direction":"column"}]""",
        """["c",2,"view",{"on":["press"],"accessibilityLabel":"Plugins"}]""",
        """["c",3,"text",{"text":"Plugins","color":4294967295}]""",
        """["k",2,[3]]""",
        """["k",1,[2]]""",
        """["r",[1]]""",
    )

    /** A page with a title: the views 10 and 11 of JS, in [surface]. */
    private fun drawPage(surface: Int, title: String = "A page") = page(
        surface,
        """["c",${surface * 10},"view",{"uikitPush":true,"paneTitle":"$title"}]""",
        """["c",${surface * 10 + 1},"text",{"text":"$title"}]""",
        """["k",${surface * 10},[${surface * 10 + 1}]]""",
        """["r",[${surface * 10}]]""",
    )

    private fun openSettings() {
        phoenix.startApp()
        phoenix.openSettings()
    }

    private val section: List<Int> get() = phoenix.rows.takeWhile { it != FakePhoenix.SECTION }
    private val sectionTexts: List<String> get() = section.flatMap(phoenix::texts)

    /** The view of Phoenix that shows [text]. */
    private fun viewOf(text: String) = phoenix.views.values.single { phoenix.text(it) == text }

    @Test
    fun `the section that JS drew before the settings opened goes into the list`() {
        drawSection()
        assertEquals(emptyMap(), phoenix.views, "nothing goes to Phoenix without a place for it")
        assertEquals(Shows.NOTHING, phoenix.screen.shows)

        openSettings()

        assertEquals(listOf("Plugins"), sectionTexts)
        assertEquals(1, section.size)
        assertEquals(FakePhoenix.SECTION, phoenix.rows.last())
        assertEquals(Shows.JS, phoenix.screen.shows)
        assertEquals(3, phoenix.jsViews.size)
    }

    @Test
    fun `the section comes when JS draws it while the settings are open`() {
        openSettings()
        assertEquals(emptyList(), section)

        drawSection()

        assertEquals(listOf("Plugins"), sectionTexts)
        assertEquals(Shows.JS, phoenix.screen.shows)
    }

    @Test
    fun `Phoenix knows the views of JS by ids of its own`() {
        drawSection()
        openSettings()

        assertEquals(3, phoenix.jsViews.size)
        // The text is the view 3 of JS. That number means nothing to Phoenix.
        assertNull(phoenix.views[3])
        assertTrue(JsViews.isShown(viewOf("Plugins").id))
    }

    @Test
    fun `props get the types that Phoenix sends them with`() {
        entry(
            """["c",1,"view",{"padding":[1,2,3,4],"background":268435456,"radius":8,"shadow":{"color":4278190080,"radius":2.5}}]""",
            """["c",2,"text",{"text":7,"fontWeight":600,"fontSize":16,"color":4294967295,"maxLines":1}]""",
            """["c",3,"image",{"uri":"DATA:image/PNG;base64,iVBORw0KGgo","tint":4294901760}]""",
            """["c",4,"image",{"uri":"data:image/png;base64,A"}]""",
            """["c",5,"oddKind",{"noSuchProp":1}]""",
            """["k",1,[2,3,4,5]]""",
            """["r",[1]]""",
        )
        openSettings()
        val views = phoenix.tree(section.single())
        fun prop(index: Int, name: String) = views[index].props[phoenix.key(name)]

        assertEquals(WireValue.Rect(1f, 2f, 3f, 4f), prop(0, "padding"))
        // A color with little alpha fits 32 bits with a sign, an opaque one needs 64
        assertEquals(WireValue.I32(0x1000_0000), prop(0, "background"))
        assertEquals(WireValue.F64(8.0), prop(0, "radius"))
        val shadow = prop(0, "shadow") as WireValue.Obj
        assertEquals(listOf(phoenix.key("color") to WireValue.I64(0xFF00_0000L), phoenix.key("radius") to WireValue.F64(2.5)), shadow.fields)

        assertEquals(WireValue.Str("7"), prop(1, "text"))
        assertEquals(WireValue.I32(600), prop(1, "fontWeight"))
        assertEquals(WireValue.F64(16.0), prop(1, "fontSize"))
        assertEquals(WireValue.I64(0xFFFF_FFFFL), prop(1, "color"))
        assertEquals(WireValue.I32(1), prop(1, "maxLines"))

        // A picture that JS carries in its address goes on in the form that Phoenix reads
        assertEquals(WireValue.Str("data:image/png;base64,iVBORw0KGgo="), prop(2, "uri"))
        assertEquals(WireValue.I64(0xFFFF_0000L), prop(2, "tint"))
        assertNull(prop(3, "uri"), "an address that holds no picture is left out")

        assertEquals("view", views[4].kind, "a kind that Phoenix lacks becomes a plain view")
        assertEquals(setOf("noSuchProp"), phoenix.screen.missingProps)
    }

    @Test
    fun `a changed prop reaches the view, and a null takes it off`() {
        drawSection()
        openSettings()
        val text = viewOf("Plugins")

        entry("""["u",3,{"text":"Eklentiler","color":null,"maxLines":2}]""")

        assertEquals("Eklentiler", phoenix.text(text))
        assertNull(text.props[phoenix.key("color")])
        assertEquals(WireValue.I32(2), text.props[phoenix.key("maxLines")])
        // The settings stay as they are
        assertEquals(1, section.size)
    }

    @Test
    fun `JS scrolls a row and moves the focus, once each`() {
        openSettings()
        page(
            2,
            """["c",20,"view",{}]""",
            """["c",21,"hscroll",{}]""",
            """["c",22,"input",{"placeholder":"Name"}]""",
            """["k",20,[21,22]]""",
            """["r",[20]]""",
        )
        val row = phoenix.views.values.single { it.kind == "hscroll" }.id
        val field = phoenix.views.values.single { it.kind == "input" }.id

        page(2, """["s",21,{"index":0,"align":"start","offset":-12.5,"animated":true}]""", """["f",22]""")
        assertEquals(listOf(row to mapOf<String, Any?>("index" to 0, "align" to "start", "offset" to -12.5, "animated" to true)), phoenix.scrolls.toList())
        assertEquals(field, phoenix.focused)

        page(2, """["f",null]""")
        assertNull(phoenix.focused)
        assertEquals(1, phoenix.scrolls.size)
    }

    @Test
    fun `a view that Phoenix doesn't show is not told to scroll and gets no focus`() {
        drawSection()
        entry("""["s",2,{"index":0}]""", """["f",2]""")
        openSettings()
        // Neither the one before the section showed, nor one for a view that JS never made
        entry("""["s",99,{"index":0}]""", """["f",99]""")

        assertEquals(emptyList(), phoenix.scrolls.toList())
        assertNull(phoenix.focused)
    }

    @Test
    fun `the parts of a text get their colors and weights as whole numbers`() {
        entry(
            """["c",1,"text",{"text":"a b","spans":[{"text":"a ","color":4294901760,"bg":4278190335,"weight":700,"scale":1.5},{"text":"b","link":"1"}]}]""",
            """["r",[1]]""",
        )
        openSettings()

        val (first, second) = (viewOf("a b").props.getValue(phoenix.key("spans")) as WireValue.Arr).items.map { (it as WireValue.Obj).fields.toMap() }
        assertEquals(WireValue.Str("a "), first[phoenix.key("text")])
        assertEquals(WireValue.I64(4294901760), first[phoenix.key("color")])
        assertEquals(WireValue.I64(4278190335), first[phoenix.key("bg")])
        assertEquals(WireValue.I32(700), first[phoenix.key("weight")])
        assertEquals(WireValue.F64(1.5), first[phoenix.key("scale")])
        assertEquals(WireValue.Str("1"), second[phoenix.key("link")])
    }

    @Test
    fun `views that JS deletes leave Phoenix`() {
        drawSection()
        openSettings()
        val text = viewOf("Plugins").id

        entry("""["k",2,[]]""", """["d",3]""")

        assertNull(phoenix.views[text])
        assertEquals(2, phoenix.jsViews.size)
        assertEquals(emptyList(), sectionTexts)
    }

    @Test
    fun `views that JS adds later hang where JS puts them`() {
        drawSection()
        openSettings()

        entry("""["c",4,"text",{"text":"9 on"}]""", """["k",2,[3,4]]""")

        assertEquals(listOf("Plugins", "9 on"), sectionTexts)
    }

    @Test
    fun `children that Phoenix doesn't have are left out`() {
        drawSection()
        openSettings()

        entry("""["k",2,[3,99]]""")

        assertEquals(listOf("Plugins"), sectionTexts)
    }

    @Test
    fun `a view that JS makes twice replaces the first one`() {
        drawSection()
        openSettings()
        val first = viewOf("Plugins").id

        entry("""["c",3,"text",{"text":"Again"}]""", """["k",2,[3]]""")

        assertNull(phoenix.views[first])
        assertEquals(listOf("Again"), sectionTexts)
        assertEquals(3, phoenix.jsViews.size)
    }

    @Test
    fun `the section follows the views that JS puts on top of it`() {
        drawSection()
        openSettings()

        entry("""["c",5,"text",{"text":"A notice"}]""", """["r",[5,1]]""")
        assertEquals(listOf("A notice", "Plugins"), sectionTexts)
        assertEquals(2, section.size)

        // And it leaves when JS takes everything away
        entry("""["r",[]]""", """["d",1]""", """["d",2]""", """["d",3]""", """["d",5]""")
        assertEquals(emptyList(), section)
        assertEquals(emptyList(), phoenix.jsViews)
        assertEquals(Shows.NOTHING, phoenix.screen.shows)

        // And comes back when JS draws it again
        drawSection()
        assertEquals(listOf("Plugins"), sectionTexts)
    }

    @Test
    fun `an event goes to JS with the id that JS counts`() {
        drawSection()
        openSettings()
        val row = phoenix.pressable(section.single(), "Plugins")!!

        phoenix.event(row.id, "press")
        phoenix.event(row.id, "layout", WireValue.Obj(listOf(phoenix.key("width") to WireValue.F64(320.0))))

        assertEquals(listOf(Triple(2, "press", null), Triple(2, "layout", """{"width":320}""")), link.events)
        assertEquals(emptyList(), phoenix.passed, "the core never hears of Duskcord's views")
    }

    @Test
    fun `an event on a view that left finds nothing`() {
        drawSection()
        openSettings()
        val row = phoenix.pressable(section.single(), "Plugins")!!.id
        phoenix.closeSettings()

        // Phoenix can still send what the user did a moment before
        phoenix.event(row, "press")

        assertEquals(emptyList(), link.events)
        assertEquals(emptyList(), phoenix.passed)
    }

    @Test
    fun `a page of JS goes on top of the navigator`() {
        drawSection()
        openSettings()

        drawPage(2)

        assertEquals(3, phoenix.pages.size)
        assertEquals(2, phoenix.pageIndex)
        assertEquals(listOf("A page"), phoenix.texts(phoenix.pages.last()))
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), phoenix.pages.copyOf(2))
    }

    @Test
    fun `the page leaves when JS takes its views away, and ends`() {
        drawSection()
        openSettings()
        drawPage(2)
        val inSection = 3

        page(2, """["r",[]]""", """["d",20]""", """["d",21]""")

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), phoenix.pages)
        assertEquals(1, phoenix.pageIndex)
        assertEquals(inSection, phoenix.jsViews.size)

        end(2)
        assertNull(jsViews[2])
    }

    @Test
    fun `a page that ends with views left loses them`() {
        drawSection()
        openSettings()
        drawPage(2)

        end(2)

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), phoenix.pages)
        assertEquals(3, phoenix.jsViews.size)
        assertNull(jsViews[2])
    }

    @Test
    fun `the core's pages stay below the pages of JS`() {
        drawSection()
        openSettings()
        drawPage(2)
        val page = phoenix.pages.last()

        // The core changes its pages while Duskcord's page is open
        phoenix.core(UiOp.Children(FakePhoenix.NAVIGATOR, intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE)))

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE, page), phoenix.pages)
    }

    @Test
    fun `going back asks JS about its pages, the one on top first`() {
        drawSection()
        openSettings()
        drawPage(2)
        drawPage(3, "On top")
        assertEquals(3, phoenix.pageIndex)

        phoenix.goBack(2)
        assertEquals(listOf(listOf(3)), link.backs)
        assertEquals(4, phoenix.pages.size, "the page stays until JS closes it")

        phoenix.goBack(1)
        assertEquals(listOf(3, 2), link.backs.last())
        assertEquals(emptyList(), phoenix.passed)
    }

    @Test
    fun `a page that JS keeps shows on top again`() {
        drawSection()
        openSettings()
        drawPage(2)
        // Phoenix went back by itself
        phoenix.views.getValue(FakePhoenix.NAVIGATOR).props[phoenix.key("index")] = WireValue.I32(1)

        phoenix.settled()

        assertEquals(2, phoenix.pageIndex)
        assertEquals(3, phoenix.pages.size)
    }

    @Test
    fun `a page that JS opens while the settings are closed is told to close, once`() {
        drawSection()

        drawPage(2)
        page(2, """["u",21,{"text":"Still drawing"}]""")

        assertEquals(listOf(2), link.gone)
        assertEquals(emptyMap(), phoenix.views)

        // It doesn't show when the settings open before JS got to closing it
        openSettings()
        page(2, """["u",21,{"text":"And again"}]""")
        assertEquals(2, phoenix.pages.size)
        assertEquals(listOf(2), link.gone)

        // A page that JS opens now shows
        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        drawPage(3)
        assertEquals(3, phoenix.pages.size)
    }

    // region Pages over another screen, while the settings are closed

    /** The app with a chat, and what the screens engine tells of its navigator. */
    private fun openChat() {
        drawSection()
        phoenix.startApp()
        phoenix.app = AppPages(FakePhoenix.NAVIGATOR, intArrayOf(FakePhoenix.MAIN_PAGE), emptySet(), 0)
    }

    /** What Duskcord makes of a batch of the core that only brings a text. Null if the batch passed unread. */
    private fun readsTexts(): Boolean {
        val bytes = UiOps.encode(listOf(phoenix.create(900, "text")))
        val before = phoenix.notes.size
        // A batch that can't be read only fails where somebody reads it
        bytes[1] = 99
        val failed = runCatching { phoenix.screen.rewrite(bytes, bytes.size) }.isFailure
        assertEquals(before, phoenix.notes.size)
        return failed
    }

    private fun turnTo(index: Int) = UiOp.Update(FakePhoenix.NAVIGATOR, listOf(Prop(phoenix.key("index"), WireValue.I32(index))))

    @Test
    fun `a page of JS opens over a chat, on the navigator of the app`() {
        openChat()
        assertEquals(Shows.NOTHING, phoenix.screen.shows)
        assertFalse(readsTexts(), "Without a page, the batches of a chat pass unread")

        drawPage(2, "A file")

        val page = phoenix.pages.last()
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, page), phoenix.pages)
        assertEquals(page, phoenix.shownPage)
        assertEquals(listOf("A file"), phoenix.texts(page))
        assertEquals(Shows.JS, phoenix.screen.shows)
        assertEquals(emptyList(), link.gone)
        assertTrue(readsTexts())

        // An event on its views goes to JS, as in the settings
        phoenix.event(page, "press")
        assertEquals(20, link.events.single().first)

        // The next page opens on top of it, and both close one by one
        drawPage(3, "Its details")
        assertEquals(listOf("Its details"), phoenix.texts(phoenix.shownPage))
        end(3, """["r",[]]""", """["d",30]""", """["d",31]""")
        assertEquals(page, phoenix.shownPage)
        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE), phoenix.pages)
        assertEquals(0, phoenix.pageIndex)
        assertEquals(emptyList(), phoenix.jsViews)
        assertEquals(Shows.NOTHING, phoenix.screen.shows)
        assertFalse(readsTexts(), "After the last page closed, the batches pass unread again")

        // And it opens again
        drawPage(4)
        assertEquals(2, phoenix.pages.size)
    }

    @Test
    fun `a page over a chat closes to the page that showed before, not to one that the core only keeps`() {
        openChat()
        phoenix.core(
            phoenix.create(61, "view"),
            phoenix.create(62, "view"),
            UiOp.Children(FakePhoenix.NAVIGATOR, intArrayOf(FakePhoenix.MAIN_PAGE, 62, 61)),
            turnTo(0),
        )
        phoenix.core(UiOp.Delete(intArrayOf(62)))
        phoenix.app = AppPages(FakePhoenix.NAVIGATOR, intArrayOf(FakePhoenix.MAIN_PAGE, 62, 61), setOf(62), 0)

        drawPage(2)
        val page = phoenix.pages.last()
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, 61, page), phoenix.pages)
        assertEquals(page, phoenix.shownPage)

        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        assertEquals(0, phoenix.pageIndex)
        // The core's next edit counts the page that is gone
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, 62, 61), phoenix.counted)
    }

    @Test
    fun `the back button asks JS to close the page over a chat`() {
        openChat()
        // Nothing of Duskcord is open, so going back is for the core
        phoenix.goBack(0)
        assertEquals(1, phoenix.passed.size)

        drawPage(2)
        val page = phoenix.pages.last()
        assertEquals(listOf(BackTarget(page, "page", FakePhoenix.NAVIGATOR)), phoenix.screen.open)

        phoenix.goBack(0)
        assertEquals(listOf(listOf(2)), link.backs)
        assertEquals(1, phoenix.passed.size, "The core hears nothing of a page that it doesn't know")

        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        assertEquals(emptyList(), phoenix.screen.open)
        phoenix.goBack(0)
        assertEquals(2, phoenix.passed.size)
    }

    @Test
    fun `a sheet on a page closes before the page`() {
        openChat()
        drawPage(2)
        val page = phoenix.pages.last()
        page(2, """["c",22,"sheet",{"on":["dismiss"]}]""", """["k",20,[21,22]]""")
        val sheet = phoenix.jsViews.single { it.kind == "sheet" }.id

        assertEquals(listOf(BackTarget(page, "page", FakePhoenix.NAVIGATOR), BackTarget(sheet, "sheet")), phoenix.screen.open)

        page(2, """["k",20,[21]]""", """["d",22]""")
        assertEquals(listOf(BackTarget(page, "page", FakePhoenix.NAVIGATOR)), phoenix.screen.open)
    }

    @Test
    fun `a sheet over the settings closes before they do`() {
        drawSection()
        openSettings()
        assertEquals(emptyList(), phoenix.screen.open, "The core knows its settings itself")

        entry("""["c",4,"sheet",{"on":["dismiss"]}]""", """["k",1,[2,4]]""")
        val sheet = phoenix.jsViews.single { it.kind == "sheet" }.id
        assertEquals(listOf(BackTarget(sheet, "sheet")), phoenix.screen.open)

        phoenix.closeSettings()
        assertEquals(emptyList(), phoenix.screen.open)
    }

    @Test
    fun `the core hears when one of its own pages appears, and never of Duskcord's`() {
        openChat()
        drawPage(2)
        fun appeared(index: Int) = phoenix.event(
            FakePhoenix.NAVIGATOR, "appeared", WireValue.Obj(listOf(phoenix.key("index") to WireValue.I32(index))),
        )

        appeared(1)
        assertEquals(emptyList(), phoenix.passed)

        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        appeared(0)
        assertEquals(1, phoenix.passed.size)
    }

    @Test
    fun `when Phoenix opens a page of its own over a chat, Duskcord's pages close`() {
        openChat()
        drawPage(2)
        drawPage(3)
        assertEquals(3, phoenix.pages.size)

        phoenix.core(
            phoenix.create(60, "view"),
            turnTo(1),
            UiOp.ChildEdits(FakePhoenix.NAVIGATOR, listOf(ChildEdit(1, 0, intArrayOf(60)))),
        )

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, 60), phoenix.pages)
        assertEquals(60, phoenix.shownPage)
        assertEquals(emptyList(), phoenix.jsViews)
        assertEquals(listOf(2, 3), link.gone)
        assertEquals(Shows.NOTHING, phoenix.screen.shows)

        // JS closes them too, and nothing of that reaches Phoenix
        end(3, """["r",[]]""", """["d",30]""", """["d",31]""")
        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        assertEquals(60, phoenix.shownPage)
    }

    @Test
    fun `a page stays on top when the core turns to another of its own pages below it`() {
        drawSection()
        openSettings()
        drawPage(2)
        val page = phoenix.pages.last()
        assertEquals(page, phoenix.shownPage)

        // The settings close below the page, in the steps that the core takes: first it turns back, then it takes them away
        phoenix.core(turnTo(0))
        assertEquals(page, phoenix.shownPage)

        phoenix.core(
            UiOp.ChildEdits(FakePhoenix.NAVIGATOR, listOf(ChildEdit(1, 1, IntArray(0)))),
            UiOp.Delete(
                intArrayOf(FakePhoenix.SETTINGS_PAGE, FakePhoenix.LIST, FakePhoenix.SECTION, FakePhoenix.GROUP, FakePhoenix.LOGOUT),
            ),
        )
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, page), phoenix.pages)
        assertEquals(page, phoenix.shownPage)
        assertEquals(2, phoenix.jsViews.size, "The section went with the list")
        assertEquals(emptyList(), link.gone)

        // The chat is below the page now
        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE), phoenix.pages)
        assertEquals(0, phoenix.pageIndex)
        assertFalse(readsTexts())
    }

    @Test
    fun `a page that the core deleted before it changed its list is never named again`() {
        drawSection()
        openSettings()
        drawPage(2)

        // The edit comes after the delete and still counts the page that is gone
        phoenix.views.getValue(FakePhoenix.NAVIGATOR).children = intArrayOf(FakePhoenix.MAIN_PAGE, phoenix.pages.last())
        phoenix.core(
            UiOp.Delete(
                intArrayOf(FakePhoenix.SETTINGS_PAGE, FakePhoenix.LIST, FakePhoenix.SECTION, FakePhoenix.GROUP, FakePhoenix.LOGOUT),
            ),
        )
        page(2, """["u",21,{"text":"Again"}]""", """["r",[20]]""")
        assertEquals(2, phoenix.pages.size)
        assertEquals(1, phoenix.pageIndex)

        phoenix.core(
            phoenix.create(60, "view"),
            UiOp.ChildEdits(FakePhoenix.NAVIGATOR, listOf(ChildEdit(1, 1, intArrayOf(60)))),
        )
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, 60), phoenix.pages.copyOf(2))
        assertEquals(phoenix.pages.last(), phoenix.shownPage, "The core didn't turn to its new page, so Duskcord's stays on top")
    }

    @Test
    fun `a page over a chat goes when JS fails, and when the app's navigator goes`() {
        openChat()
        drawPage(2)
        link.failed = true
        phoenix.failed()
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE), phoenix.pages)
        assertEquals(0, phoenix.pageIndex)
        assertEquals(emptyList(), phoenix.jsViews)
        assertEquals(Shows.NOTHING, phoenix.screen.shows)

        link.failed = false
        drawPage(3)
        phoenix.core(UiOp.Delete(intArrayOf(FakePhoenix.NAVIGATOR, FakePhoenix.MAIN_PAGE)))
        assertEquals(emptyMap(), phoenix.views)
        assertEquals(listOf(3), link.gone)
    }

    @Test
    fun `texts of a chat below a page say nothing of the theme`() {
        openChat()
        drawPage(2)

        phoenix.core(*Array(5) { phoenix.create(100 + it, "text", "color" to WireValue.color(0xFF11_1111)) })

        assertEquals(emptyList(), link.themes)
        assertFalse(phoenix.screen.light)
    }

    @Test
    fun `the bar of Phoenix's settings stays known after they close`() {
        drawSection()
        phoenix.startApp()
        assertNull(phoenix.screen.headerMeasures)
        phoenix.openSettings(
            phoenix.create(
                70, "view", "stackHeader" to WireValue.Bool(true), "padding" to WireValue.Rect(6f, 44f, 6f, 0f), "height" to WireValue.F64(100.0),
            ),
        )
        val bar = listOf(6f, 44f, 6f, 0f) to 100.0
        assertEquals(bar, phoenix.screen.headerMeasures)

        phoenix.closeSettings()
        assertEquals(bar, phoenix.screen.headerMeasures)
    }

    // endregion

    @Test
    fun `pages close when the settings go away with their navigator`() {
        drawSection()
        openSettings()
        drawPage(2)
        drawPage(3)

        phoenix.core(
            UiOp.Delete(
                intArrayOf(
                    FakePhoenix.NAVIGATOR, FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE, FakePhoenix.LIST,
                    FakePhoenix.SECTION, FakePhoenix.GROUP, FakePhoenix.LOGOUT,
                ),
            ),
        )

        assertEquals(emptyMap(), phoenix.views)
        assertEquals(listOf(2, 3), link.gone)
        assertEquals(Shows.NOTHING, phoenix.screen.shows)

        // What JS still draws into them shows nowhere
        page(3, """["u",31,{"text":"Late"}]""")
        end(3, """["r",[]]""", """["d",30]""", """["d",31]""")
        end(2, """["r",[]]""", """["d",20]""", """["d",21]""")
        assertEquals(emptyMap(), phoenix.views)
        assertEquals(emptyList(), jsViews.pages)
    }

    @Test
    fun `a page stays while its navigator does, when only the list goes`() {
        drawSection()
        openSettings()
        drawPage(2)
        val page = phoenix.pages.last()

        phoenix.core(
            UiOp.Children(FakePhoenix.SETTINGS_PAGE, IntArray(0)),
            UiOp.Delete(intArrayOf(FakePhoenix.LIST, FakePhoenix.SECTION, FakePhoenix.GROUP, FakePhoenix.LOGOUT)),
        )

        assertEquals(page, phoenix.pages.last())
        assertEquals(emptyList(), link.gone)
        assertEquals(2, phoenix.jsViews.size, "the views of the section went with the list")
    }

    @Test
    fun `a new core gets the section again, and pages of the old one close`() {
        drawSection()
        openSettings()
        drawPage(2)
        val before = phoenix.jsViews.map { it.id }.toSet()

        // The core starts again: new views from nothing, and a new screen of Duskcord for them
        phoenix = FakePhoenix(host, link, jsViews = jsViews)
        assertEquals(listOf(2), link.gone)
        openSettings()

        assertEquals(listOf("Plugins"), sectionTexts)
        assertEquals(2, phoenix.pages.size)
        assertTrue(phoenix.jsViews.none { it.id in before })
    }

    @Test
    fun `tells JS the theme when Phoenix shows it first, and when it changes`() {
        drawSection()
        phoenix.startApp()
        fun texts(first: Int, color: Long) = Array(3) { phoenix.create(first + it, "text", "color" to WireValue.color(color)) }

        // Light texts, so the dark theme, which is what JS guessed. It still hears it.
        phoenix.openSettings(*texts(100, 0xFFEE_EEEE))
        assertEquals(listOf(false), link.themes)

        phoenix.core(*texts(200, 0xFFEE_EEEE))
        assertEquals(listOf(false), link.themes)

        phoenix.core(*texts(300, 0xFF11_1111))
        assertEquals(listOf(false, true), link.themes)
        assertTrue(phoenix.screen.light)
    }

    @Test
    fun `when JS fails, its views leave and Duskcord's own section shows`() {
        drawSection()
        openSettings()
        drawPage(2)

        link.failed = true
        phoenix.failed()

        assertEquals(emptyList(), phoenix.jsViews)
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), phoenix.pages)
        assertEquals(Shows.OWN, phoenix.screen.shows)
        assertTrue("Plugins" in sectionTexts)
        assertTrue(jsViews.isEmpty)

        // The settings open with Duskcord's own section from now on
        phoenix.closeSettings()
        assertEquals(Shows.NOTHING, phoenix.screen.shows)
        phoenix.openSettings()
        assertEquals(Shows.OWN, phoenix.screen.shows)
    }

    @Test
    fun `a section of JS that the theme changes under stays as it is`() {
        drawSection()
        openSettings()
        val before = phoenix.jsViews.map { it.id }.toSet()

        phoenix.core(*Array(3) { phoenix.create(300 + it, "text", "color" to WireValue.color(0xFF11_1111)) })

        // JS draws its views again in the new colors by itself
        assertEquals(before, phoenix.jsViews.map { it.id }.toSet())
        assertEquals(listOf(true), link.themes)
    }

    @Test
    fun `the ids of Phoenix never come twice`() {
        drawSection()
        openSettings()
        val first = phoenix.jsViews.map { it.id }.toSet()

        phoenix.closeSettings()
        phoenix.openSettings()
        val second = phoenix.jsViews.map { it.id }.toSet()

        assertEquals(first.size, second.size)
        assertTrue(first.intersect(second).isEmpty())
        assertNotEquals(first, second)
    }
}
