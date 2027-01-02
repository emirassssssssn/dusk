package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.discord.PhoenixMessages
import app.duskcord.xposed.phoenix.settings.FakePageHost
import app.duskcord.xposed.phoenix.settings.Shows
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * Runs the real bundle on the real engine against a stand-in for Phoenix: the bundle draws Duskcord's section and
 * pages, and Duskcord's screen puts them into Phoenix's settings, as in the app.
 *
 * The stand-in fails for everything that would break the real Phoenix, see [FakePhoenix]. Its phone speaks Turkish,
 * so the texts are the Turkish ones.
 */
class EnginePagesTest {
    private class World(
        withPlugins: Boolean = false,
        ownPlugins: List<Pair<Map<*, *>, String>> = emptyList(),
        files: Map<String, String> = emptyMap(),
    ) {
        val app = FakeApp(withPlugins = withPlugins, ownPlugins = ownPlugins).also { it.files += files }
        val host = FakePageHost()
        val phoenix = FakePhoenix(host, app.session)

        init {
            app.phoenix = phoenix
        }

        fun start() {
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            app.settle(6000.0)
        }

        /** Starts the bundle, then Phoenix, and opens Phoenix's settings. */
        fun startInSettings() {
            start()
            phoenix.startApp()
            phoenix.openSettings()
        }

        /** The views of Duskcord's section in the settings list: everything before the core's own section. */
        val section: List<Int> get() = phoenix.rows.takeWhile { it != FakePhoenix.SECTION }

        val sectionTexts: List<String> get() = section.flatMap(phoenix::texts)

        /** The page on top of the navigator. */
        val top: Int get() = phoenix.pages.last()

        fun pressInSection(text: String) {
            val row = section.firstOrNull { phoenix.pressable(it, text) != null } ?: error("No \"$text\" to press in $sectionTexts")
            phoenix.press(row, text)
            app.settle(500.0)
        }

        fun goBack(index: Int) {
            phoenix.goBack(index)
            app.settle(500.0)
        }

        /** Somebody writes [text], which the plugin of [asked] hears. */
        fun say(text: String) {
            app.session.call(PhoenixMessages.MODULE, "event", listOf("MESSAGE_CREATE", """{"t":"MESSAGE_CREATE","s":2,"op":0,"d":${ScreenTest.said("1", text)}}""", null))
            app.settle(500.0)
        }

        /** Phoenix tells how large the views of the section are, as it does each time they come onto the screen. */
        fun laySectionOut() {
            val size = WireValue.Obj(listOf("width" to 400.0, "height" to 600.0).map { (name, dp) -> phoenix.key(name) to WireValue.F64(dp) })
            for (view in section.flatMap(phoenix::tree)) if (phoenix.listens(view, "layout")) phoenix.event(view.id, "layout", size)
            app.settle(500.0)
        }

        /** Something the user does with a view of the page on top. */
        fun event(view: FakeView, name: String, payload: WireValue = WireValue.Null) {
            phoenix.event(view.id, name, payload)
            app.settle(500.0)
        }

        /** The cards of the plugins page, by the names of their plugins: each one has a switch. */
        val cards: Map<String, FakeView>
            get() = phoenix.tree(top)
                .filter { card -> phoenix.listens(card, "press") && phoenix.tree(card.id).any { phoenix.str(it, "role") == "switch" } }
                .mapNotNull { card -> phoenix.str(card, "accessibilityLabel")?.let { it to card } }
                .toMap()

        fun switchOf(plugin: String): FakeView =
            phoenix.tree(cards.getValue(plugin).id).single { phoenix.str(it, "role") == "switch" }

        fun isOn(switch: FakeView) = switch.props[phoenix.key("accessibilityChecked")] == WireValue.Bool(true)

        /** The view with the picture of the icon [name], and the view around it that takes its presses. */
        fun buttonWith(icon: String, root: Int = top): FakeView {
            val picture = phoenix.tree(root).first { phoenix.str(it, "uri") == FakeApp.drawableOf(icon) }
            return assertNotNull(phoenix.pressableAround(picture.id), "The icon $icon can't be pressed")
        }

        val sheets: List<FakeView> get() = phoenix.jsViews.filter { it.kind == "sheet" }

        /** Opens the settings page of the plugin [WIDGETS] and returns the page. */
        fun openWidgets(): Int {
            startInSettings()
            pressInSection("Eklentiler")
            event(buttonWith("SettingsIcon", cards.getValue("Widgets").id), "press")
            assertEquals("Widgets", phoenix.str(phoenix.views.getValue(top), "paneTitle"))
            return top
        }

        /** The view of the page on top that a screen reader calls [label]. */
        fun labelled(label: String): FakeView = phoenix.tree(top).single { phoenix.str(it, "accessibilityLabel") == label }

        fun slider(label: String): FakeView = labelled(label).also { assertEquals("slider", it.kind) }

        /** What Phoenix tells about a slider whose thumb is at [index]. */
        fun step(index: Int) = WireValue.Obj(listOf(phoenix.key("value") to WireValue.I32(index)))

        /** Nothing went wrong that the user would see or that the log would name. */
        fun assertHealthy() {
            assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
            assertEquals(emptyList(), app.troubles)
            assertEquals(emptyList(), app.alerts)
            assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
            assertEquals(emptySet(), phoenix.screen.missingProps, "JS sent props that Phoenix 361.7 lacks")
            val events = phoenix.jsViews.flatMap { view ->
                (view.props[phoenix.key("on")] as? WireValue.Arr)?.items.orEmpty().map { (it as WireValue.Str).value }
            }
            assertEquals(emptyList(), phoenix.table.missing(events.toSet()), "JS listens to events that Phoenix 361.7 lacks")
        }
    }

    @Test
    fun `the section that the bundle draws shows in Phoenix's settings`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()

        assertContentEquals(
            listOf("Duskcord", "Duskcord", "Eklentiler", "Temalar", "Stiller", "Ağ", "Dil", "Discord ile aynı"),
            world.sectionTexts.filterNot { it.startsWith("1.") || it.endsWith("etkin") },
        )
        assertEquals(FakePhoenix.SECTION, world.phoenix.rows.last(), "the core's own section stays below")
        assertEquals(Shows.JS, world.phoenix.screen.shows)
        assertEquals(emptyList(), world.phoenix.ownViews, "nothing of the pages that are written in Kotlin")
        world.assertHealthy()
    }

    @Test
    fun `a row of a plugin that fails is left out, and the rest of the section stays`() = FakeApp.onEngineThread {
        val broken = ScreenTest.plugin("test.broken", """addRow(api, "TEST_BROKEN", function () { throw new Error("for the test"); });""")
        val world = World(ownPlugins = listOf(broken, ScreenTest.SECTION_ROW))
        world.startInSettings()

        assertTrue("Eklentiler" in world.sectionTexts, "${world.sectionTexts}")
        assertTrue("A row of the tests" in world.sectionTexts, "${world.sectionTexts}")
        val error = world.app.errors.single { !it.startsWith("A view failed to render: ") }
        assertTrue(error.startsWith("A row of the settings failed and is left out: ") && "for the test" in error, error)
        world.pressInSection("Eklentiler")
        assertEquals(3, world.phoenix.pages.size)
        world.assertHealthy()
    }

    @Test
    fun `a row of a plugin whose data comes late is there when the settings open`() = FakeApp.onEngineThread {
        val late = ScreenTest.plugin(
            "test.late",
            """
            var data;
            setTimeout(function () { data = { title: "The late row" }; }, 3000);
            addRow(api, "TEST_LATE", function () { return data.title; });
            """,
        )
        val world = World(ownPlugins = listOf(late))
        world.startInSettings()
        assertFalse("The late row" in world.sectionTexts, "The section was drawn before the data came")

        world.laySectionOut()

        assertTrue("The late row" in world.sectionTexts, "${world.sectionTexts}")
        assertEquals(1, world.app.errors.count { "A row of the settings failed" in it }, "${world.app.errors}")
        world.assertHealthy()
    }

    @Test
    fun `a row that fails when it is asked whether it shows takes no other row with it`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(asked("""api.cleanup(settings.addSettingsItemToSection("DUSKCORD", "TEST_ASKED"));""")))
        world.startInSettings()

        assertTrue("Eklentiler" in world.sectionTexts, "${world.sectionTexts}")
        assertFalse("The asked row" in world.sectionTexts)
        assertEquals(1, world.app.errors.count { "A row of the settings failed" in it }, "${world.app.errors}")

        world.say("yes")
        assertTrue("The asked row" in world.sectionTexts, "${world.sectionTexts}")
        world.say("no")
        assertFalse("The asked row" in world.sectionTexts)
        world.assertHealthy()
    }

    @Test
    fun `a section hides while none of its rows shows`() = FakeApp.onEngineThread {
        val world = World(
            ownPlugins = listOf(
                asked("""api.cleanup(settings.registerSettingsSection("TESTS", { label: "A section of the tests", settings: ["TEST_ASKED"] }));"""),
            ),
        )
        world.startInSettings()
        fun hidden() = world.section.flatMap(world.phoenix::tree)
            .filter { it.props[world.phoenix.key("hidden")] == WireValue.Bool(true) }
            .map { world.phoenix.texts(it.id) }

        world.say("no")
        assertEquals(listOf(listOf("A section of the tests")), hidden())
        world.say("yes")
        assertEquals(emptyList(), hidden())
        assertTrue("The asked row" in world.sectionTexts, "${world.sectionTexts}")
        world.assertHealthy()
    }

    @Test
    fun `the section comes when the bundle draws it after the settings opened`() = FakeApp.onEngineThread {
        val world = World()
        world.phoenix.startApp()
        world.phoenix.openSettings()
        assertEquals(emptyList(), world.section, "no section while the bundle starts")
        assertEquals(Shows.NOTHING, world.phoenix.screen.shows)

        world.start()

        assertTrue("Eklentiler" in world.sectionTexts, "the section came: ${world.sectionTexts}")
        assertEquals(Shows.JS, world.phoenix.screen.shows)
        world.assertHealthy()
    }

    @Test
    fun `a row opens its page on the navigator, and the phone's back button closes it`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        val inSection = world.phoenix.jsViews.size

        world.pressInSection("Eklentiler")

        assertEquals(3, world.phoenix.pages.size, "the page is on the navigator")
        assertEquals(2, world.phoenix.pageIndex)
        val page = world.phoenix.views.getValue(world.top)
        assertEquals("Eklentiler", world.phoenix.str(page, "paneTitle"))
        assertEquals(WireValue.Bool(true), page.props[world.phoenix.key("uikitPush")])
        assertTrue(world.phoenix.jsViews.size > inSection)

        world.goBack(1)

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), world.phoenix.pages)
        assertEquals(1, world.phoenix.pageIndex)
        assertEquals(inSection, world.phoenix.jsViews.size, "every view of the page is deleted")
        assertEquals(0, world.app.settled, "the page didn't keep the press")
        world.assertHealthy()
    }

    @Test
    fun `the back button in the bar of a page closes it`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")
        assertEquals(3, world.phoenix.pages.size)

        val back = world.phoenix.tree(world.top).first { world.phoenix.str(it, "accessibilityId") == "Back" }
        world.phoenix.event(assertNotNull(world.phoenix.pressableAround(back.id)).id, "press")
        world.app.settle(500.0)

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), world.phoenix.pages)
        assertEquals(1, world.phoenix.pageIndex)
        world.assertHealthy()
    }

    @Test
    fun `the Duskcord page looks as in the other client`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")
        val phoenix = world.phoenix
        val views = phoenix.tree(world.top)
        fun prop(view: FakeView, name: String) = view.props[phoenix.key(name)]

        // The title in the bar is a text with a look of its own, as large and as bold as the titles of Discord's bars
        val titles = views.filter { phoenix.text(it) == "Duskcord" && prop(it, "fontWeight") == WireValue.I32(700) }
        assertEquals(1, titles.size)
        assertEquals(WireValue.F64(20.0), prop(titles[0], "fontSize"))
        assertNotNull(prop(titles[0], "color"))
        assertTrue(views.none { it.kind == "text" && prop(it, "fontSize") == null }, "no text is left without a look")

        // The bar and the page below it share the color of Discord's settings
        val bar = views.first { prop(it, "stackHeader") == WireValue.Bool(true) }
        val surface = assertNotNull(prop(bar, "background"))
        assertTrue(views.count { prop(it, "background") == surface } >= 2, "the page has the color of its bar")

        // Duskcord's icon and logo go on inside their addresses, which Phoenix reads by itself. It reads no file.
        val pictures = views.mapNotNull { phoenix.str(it, "uri") }
        assertTrue(pictures.count { it.startsWith("data:image/") && ";base64," in it } >= 2, pictures.map { it.take(24) }.toString())
        assertTrue(pictures.none { it.startsWith("file:") }, pictures.map { it.take(24) }.toString())

        // The card at the top runs from one color into another, from left to right
        val run = views.firstNotNullOf { prop(it, "backgroundGradient") as? WireValue.Arr }
        assertEquals(listOf<WireValue>(WireValue.I32(0x54C9BFE6), WireValue.I64(0x80F3C3ACL)), run.items)
        assertTrue(views.none { prop(it, "backgroundGradientAxis") != null })
        world.assertHealthy()
    }

    @Test
    fun `pages open on top of each other and close one by one`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")
        val first = world.top

        world.phoenix.press(first, "Güncellemeler")
        world.app.settle(500.0)

        assertEquals(4, world.phoenix.pages.size)
        assertEquals(3, world.phoenix.pageIndex)
        assertEquals(first, world.phoenix.pages[2], "the first page stays below")

        world.goBack(2)
        assertEquals(first, world.top)
        assertEquals(2, world.phoenix.pageIndex)

        world.goBack(1)
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), world.phoenix.pages)
        world.assertHealthy()
    }

    @Test
    fun `the section leaves with the settings and comes back with them`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        val before = world.phoenix.jsViews.map { it.id }.toSet()
        assertTrue(before.isNotEmpty())

        world.phoenix.closeSettings()

        assertEquals(emptyList(), world.phoenix.jsViews, "the views went with the list")
        assertEquals(Shows.NOTHING, world.phoenix.screen.shows)

        world.phoenix.openSettings()

        val after = world.phoenix.jsViews.map { it.id }.toSet()
        assertEquals(before.size, after.size)
        assertTrue(before.intersect(after).isEmpty(), "every view got a new id")
        assertEquals(Shows.JS, world.phoenix.screen.shows)

        // The new views work like the old ones
        world.pressInSection("Temalar")
        assertEquals("Temalar", world.phoenix.str(world.phoenix.views.getValue(world.top), "paneTitle"))
        world.assertHealthy()
    }

    @Test
    fun `an open page closes when Phoenix's settings go away`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Eklentiler")
        val surface = world.app.batches.last { it.page }.surface

        // The whole navigator goes, as when the user leaves the settings from a page of them
        world.phoenix.core(
            app.duskcord.xposed.phoenix.ui.UiOp.Delete(
                intArrayOf(
                    FakePhoenix.NAVIGATOR, FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE, FakePhoenix.LIST,
                    FakePhoenix.SECTION, FakePhoenix.GROUP, FakePhoenix.LOGOUT,
                ),
            ),
        )
        assertEquals(emptyList(), world.phoenix.jsViews)
        world.app.settle(500.0)

        assertTrue(world.app.batches.any { it.surface == surface && it.closed }, "JS closed the page")
        assertEquals(Shows.NOTHING, world.phoenix.screen.shows)

        // The settings open again without the page
        world.phoenix.startApp()
        world.phoenix.openSettings()
        assertEquals(2, world.phoenix.pages.size)
        assertTrue("Eklentiler" in world.sectionTexts)
        world.assertHealthy()
    }

    @Test
    fun `follows the theme of Phoenix`() = FakeApp.onEngineThread {
        val world = World()
        world.start()
        world.phoenix.startApp()
        val dark = 0xFF10_1010L
        // Phoenix draws its settings with dark texts, so it shows its light theme
        world.phoenix.openSettings(
            world.phoenix.create(101, "text", "color" to WireValue.color(dark)),
            world.phoenix.create(102, "text", "color" to WireValue.color(dark)),
            world.phoenix.create(103, "text", "color" to WireValue.color(dark)),
        )
        fun titleColor() = world.section.flatMap(world.phoenix::tree).first { world.phoenix.text(it) == "Eklentiler" }.props[world.phoenix.key("color")]
        val before = titleColor()

        world.app.settle(500.0)

        assertEquals(listOf(true), world.app.themes)
        assertNotEquals(before, titleColor(), "the section was drawn again in the colors of the light theme")
        world.assertHealthy()
    }

    @Test
    fun `Duskcord's own pages take over when the engine stops`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Eklentiler")
        assertEquals(3, world.phoenix.pages.size)

        world.app.session.broke("the test says so")
        world.app.settle(500.0)

        assertTrue(world.app.session.failed)
        assertEquals("the test says so", world.app.stoppedFor)
        assertEquals(emptyList(), world.phoenix.jsViews, "every view of JS left Phoenix")
        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), world.phoenix.pages)
        assertEquals(1, world.phoenix.pageIndex)
        assertEquals(Shows.OWN, world.phoenix.screen.shows)
        assertTrue("Plugins" in world.sectionTexts, "the section that is written in Kotlin shows: ${world.sectionTexts}")

        // And its rows open the pages that are written in Kotlin
        world.pressInSection("Plugins")
        assertEquals(3, world.phoenix.pages.size)
        assertEquals(listOf<Any>(app.duskcord.xposed.phoenix.settings.PageId.Plugins), world.host.opened)
    }

    @Test
    fun `nothing of the engine shows after it stopped before the settings opened`() = FakeApp.onEngineThread {
        val world = World()
        world.start()
        world.app.session.broke("the test says so")
        world.app.settle(100.0)

        world.phoenix.startApp()
        world.phoenix.openSettings()

        assertEquals(Shows.OWN, world.phoenix.screen.shows)
        assertEquals(emptyList(), world.phoenix.jsViews)
        assertTrue("Plugins" in world.sectionTexts)
    }

    @Test
    fun `the settings page of every plugin opens`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)
        world.startInSettings()
        world.pressInSection("Eklentiler")
        val list = world.top
        assertEquals("Eklentiler", world.phoenix.str(world.phoenix.views.getValue(list), "paneTitle"))

        // A card of a plugin with settings has a button with a gear
        val gears = world.phoenix.tree(list).filter { world.phoenix.str(it, "uri") == FakeApp.drawableOf("SettingsIcon") }
        assertTrue(gears.size >= 5, "Only ${gears.size} plugins have a settings button")

        val opened = ArrayList<String>()
        for (gear in gears) {
            val button = assertNotNull(world.phoenix.pressableAround(gear.id), "A gear can't be pressed")
            world.phoenix.event(button.id, "press")
            world.app.settle(300.0)

            assertEquals(4, world.phoenix.pages.size, "A settings page didn't open")
            val page = world.phoenix.views.getValue(world.top)
            val texts = world.phoenix.texts(page.id)
            opened += world.phoenix.str(page, "paneTitle").orEmpty()
            assertTrue(texts.size >= 2, "The settings page ${opened.last()} is empty: $texts")
            assertNull(texts.firstOrNull { FAILURE.containsMatchIn(it) }, "The settings page ${opened.last()} shows an error: $texts")

            world.goBack(2)
            assertEquals(list, world.top, "The settings page ${opened.last()} didn't close")
        }
        println("Settings pages: $opened")
        world.assertHealthy()
    }

    @Test
    fun `an entry of Keyword Alerts opens its message, and the plugin's page closes`() = FakeApp.onEngineThread {
        val settings = "/data/files/duskcord/plugins/storage/emirassn.keyword-alerts/storage.json"
        val world = World(withPlugins = true, files = mapOf(settings to """{"words":"pizza","withBots":false}"""))
        world.startInSettings()
        val message = """{"id":"500","channel_id":"900","guild_id":"10","content":"who wants pizza","author":{"id":"2","username":"other"}}"""
        world.app.session.call(PhoenixMessages.MODULE, "event", listOf("MESSAGE_CREATE", """{"t":"MESSAGE_CREATE","s":2,"op":0,"d":$message}""", null))
        world.app.settle(500.0)
        world.pressInSection("Eklentiler")
        world.event(world.buttonWith("SettingsIcon", world.cards.getValue("Keyword Alerts").id), "press")
        assertEquals(4, world.phoenix.pages.size)

        world.phoenix.press(world.top, "other: who wants pizza")
        world.app.settle(500.0)

        assertEquals(listOf("https://discord.com/channels/10/900/500"), world.app.links)
        // The chat would open below them
        assertEquals(2, world.phoenix.pages.size, "Duskcord's pages closed")
        assertEquals(1, world.app.toasts.size, "Only the one that tells of the word: ${world.app.toasts}")
        world.assertHealthy()
    }

    @Test
    fun `typing into the search field of the plugins page filters its list`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)
        world.startInSettings()
        world.pressInSection("Eklentiler")
        val all = world.cards.keys
        assertTrue(all.containsAll(listOf("Voice Timer", "Char Counter", "Message Logger")), "The list lacks plugins: $all")

        val field = world.phoenix.tree(world.top).single { it.kind == "input" }
        assertEquals("Ara", world.phoenix.str(field, "placeholder"))
        world.event(field, "changeText", WireValue.Str("voice"))

        assertEquals(setOf("Voice Timer"), world.cards.keys)

        // Phoenix may also send the text inside an object
        world.event(field, "changeText", WireValue.Obj(listOf(world.phoenix.key("text") to WireValue.Str("logger"))))
        assertEquals(setOf("Message Logger"), world.cards.keys)

        world.event(field, "changeText", WireValue.Str(""))
        assertEquals(all, world.cards.keys)
        world.assertHealthy()
    }

    @Test
    fun `the switch of a plugin turns it off and on again`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)
        world.startInSettings()
        world.pressInSection("Eklentiler")
        val enabled = world.app.enabledPlugins
        val stops = world.app.calls["duskcord.plugins.stop"] ?: 0
        assertTrue(world.isOn(world.switchOf("Char Counter")))

        world.event(world.switchOf("Char Counter"), "press")

        assertFalse(world.isOn(world.switchOf("Char Counter")), "the switch shows that the plugin is off")
        val off = enabled - world.app.enabledPlugins
        assertEquals(1, off.size, "the app keeps one plugin as turned off: $off")
        assertTrue("char" in off.single(), "the plugin that the app turned off: $off")
        assertEquals(stops + 1, world.app.calls["duskcord.plugins.stop"], "the app was told to stop the plugin")
        assertTrue(world.isOn(world.switchOf("Voice Timer")), "the other plugins stay on")

        world.event(world.switchOf("Char Counter"), "press")

        assertTrue(world.isOn(world.switchOf("Char Counter")))
        assertEquals(enabled, world.app.enabledPlugins)
        world.assertHealthy()
    }

    @Test
    fun `a sheet opens over its page, and the phone's back button closes the sheet first`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Eklentiler")
        val page = world.top

        world.event(world.buttonWith("FiltersHorizontalIcon"), "press")

        val sheet = world.sheets.single()
        assertTrue("Filtrele ve Sırala" in world.phoenix.texts(sheet.id), "The sheet shows ${world.phoenix.texts(sheet.id)}")
        assertTrue(world.phoenix.listens(sheet, "dismiss"), "the sheet hears when the user pulls it down")
        assertEquals(3, world.phoenix.pages.size, "a sheet is no page of the navigator")

        world.goBack(1)

        assertEquals(1, world.app.settled, "JS kept the press for its sheet")
        assertEquals(emptyList(), world.sheets, "the sheet closed")
        assertEquals(page, world.top, "the page stays")
        assertEquals(2, world.phoenix.pageIndex)

        world.goBack(1)

        assertContentEquals(intArrayOf(FakePhoenix.MAIN_PAGE, FakePhoenix.SETTINGS_PAGE), world.phoenix.pages)
        assertEquals(1, world.app.settled)
        world.assertHealthy()
    }

    @Test
    fun `a sheet closes when the user pulls it down, and a row of it does its work`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)
        world.startInSettings()
        world.pressInSection("Eklentiler")
        world.event(world.switchOf("Char Counter"), "press")
        val all = world.cards.keys
        val off = all.filterNot { world.isOn(world.switchOf(it)) }.toSet()
        assertTrue("Char Counter" in off && "Voice Timer" !in off, "The plugins that are off: $off")

        world.event(world.buttonWith("FiltersHorizontalIcon"), "press")
        world.event(world.sheets.single(), "dismiss")

        assertEquals(emptyList(), world.sheets)
        assertEquals(all, world.cards.keys, "the page below is as before")

        // The row that shows only the plugins that are turned off
        world.event(world.buttonWith("FiltersHorizontalIcon"), "press")
        world.phoenix.press(world.sheets.single().id, "Devre dışı")
        world.app.settle(500.0)
        if (world.sheets.isNotEmpty()) world.event(world.sheets.single(), "dismiss")

        assertEquals(off, world.cards.keys)
        world.assertHealthy()
    }

    @Test
    fun `the setup guide opens as a page of its own, and its buttons lead through it`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")
        val below = world.phoenix.pages.size

        world.event(assertNotNull(world.phoenix.pressable(world.top, "Kurulum Rehberi")), "press")

        assertEquals(below + 1, world.phoenix.pages.size, "the guide is one more page: ${world.app.toasts}")
        val guide = world.top
        assertEquals("Duskcord'u kur", world.phoenix.str(world.phoenix.views.getValue(guide), "paneTitle"))
        assertTrue("Duskcord'a hoş geldin" in world.phoenix.texts(guide), "the first step: ${world.phoenix.texts(guide)}")
        assertNull(world.phoenix.pressable(guide, "Geç"), "the bar of the first step has no button that skips")

        world.event(assertNotNull(world.phoenix.pressable(guide, "Başla")), "press")

        assertEquals(guide, world.top, "the next step is the same page")
        assertTrue("Bir tema seç" in world.phoenix.texts(guide), "the second step: ${world.phoenix.texts(guide)}")
        assertFalse("Duskcord'a hoş geldin" in world.phoenix.texts(guide))

        // The button in the bar ends the guide, and a toast says where it opens again
        world.event(assertNotNull(world.phoenix.pressable(guide, "Geç")), "press")

        assertEquals(below, world.phoenix.pages.size, "the guide closed")
        assertTrue(world.app.toasts.last().startsWith("Kurulum rehberini şuradan yeniden açabilirsin"), "${world.app.toasts}")
        world.assertHealthy()
    }

    @Test
    fun `the setup guide goes on to its last step, where it ends`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")
        val below = world.phoenix.pages.size
        world.event(assertNotNull(world.phoenix.pressable(world.top, "Kurulum Rehberi")), "press")
        val guide = world.top

        world.event(assertNotNull(world.phoenix.pressable(guide, "Başla")), "press")
        var steps = 1
        while (world.phoenix.pressable(guide, "Bitti") == null) {
            world.event(assertNotNull(world.phoenix.pressable(guide, "Devam"), "${world.phoenix.texts(guide)}"), "press")
            assertTrue(++steps < 6, "The guide has no end: ${world.phoenix.texts(guide)}")
        }

        assertTrue("Her şey hazır" in world.phoenix.texts(guide), "the last step: ${world.phoenix.texts(guide)}")
        assertNull(world.phoenix.pressable(guide, "Geç"), "the last step has nothing to skip")

        world.event(assertNotNull(world.phoenix.pressable(guide, "Bitti")), "press")

        assertEquals(below, world.phoenix.pages.size, "the guide closed")
        world.assertHealthy()
    }

    @Test
    fun `the rows about React Native and Hermes say what Duskcord runs on in Phoenix`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")

        // The same rows as in the other client
        val texts = world.phoenix.texts(world.top)
        assertTrue("React" in texts, "the row of React, which Duskcord brings: $texts")
        assertTrue("React Native" in texts && "Hermes" in texts, "$texts")
        assertEquals(1, texts.count { it == "Duskcord'un Phoenix katmanı" }, "$texts")
        assertEquals(1, texts.count { it == "QuickJS, Duskcord'un kendi motoru" }, "$texts")
        assertEquals(emptyList(), texts.filter { "undefined" in it || it == "0.0.0" })
        world.assertHealthy()
    }

    @Test
    fun `a slider is Phoenix's own one and tells every step of a finger`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        val page = world.openWidgets()
        val slider = world.slider("Controlled")

        // Phoenix counts whole steps from 0, and both numbers are whole ones
        assertEquals(WireValue.I32(10), slider.props[world.phoenix.key("steps")])
        assertEquals(WireValue.I32(3), slider.props[world.phoenix.key("value")])
        assertTrue(world.phoenix.listens(slider, "move"), "A finger that drags the thumb tells `move`")
        assertTrue(world.phoenix.listens(slider, "change"), "A finger that lets go tells `change`")
        for (tint in listOf("minTrackTint", "maxTrackTint", "thumbTint")) {
            val color = slider.props[world.phoenix.key(tint)]
            assertTrue(color is WireValue.I32 || color is WireValue.I64, "$tint is no color: $color")
        }

        world.event(slider, "move", world.step(5))
        assertTrue("Value 5" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        world.event(slider, "move", world.step(7))
        assertTrue("Value 7" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        assertTrue("Slides start 5 " in world.phoenix.texts(page), "The slide began once: ${world.phoenix.texts(page)}")

        world.event(slider, "change", world.step(7))
        assertTrue("Value 7" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        assertTrue("Slides start 5 end 7 " in world.phoenix.texts(page), "${world.phoenix.texts(page)}")

        // The thumb moved by itself under the finger. The same value back would only disturb it.
        assertEquals(slider.id, world.slider("Controlled").id)
        assertEquals(WireValue.I32(3), slider.props[world.phoenix.key("value")])
        world.assertHealthy()
    }

    @Test
    fun `a slider tells a step that comes without a finger as a whole slide`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        val page = world.openWidgets()

        // The keys of a keyboard, or a screen reader
        world.event(world.slider("Controlled"), "change", world.step(4))
        assertTrue("Value 4" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        assertTrue("Slides start 4 end 4 " in world.phoenix.texts(page), "${world.phoenix.texts(page)}")

        // What is no step changes nothing
        world.event(world.slider("Controlled"), "change")
        world.event(world.slider("Controlled"), "move", WireValue.Str("far"))
        assertTrue("Value 4" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")

        // Steps outside the slider stop at its ends
        world.event(world.slider("Controlled"), "change", world.step(99))
        assertTrue("Value 10" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        world.event(world.slider("Controlled"), "change", world.step(-5))
        assertTrue("Value 0" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        world.assertHealthy()
    }

    @Test
    fun `a slider takes a value from outside when that value changes`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        val page = world.openWidgets()
        val slider = world.slider("Controlled")

        world.phoenix.press(page, "Top")
        world.app.settle(500.0)
        assertTrue("Value 10" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        assertEquals(slider.id, world.slider("Controlled").id, "The same slider moves its thumb")
        assertEquals(WireValue.I32(10), slider.props[world.phoenix.key("value")])
        world.assertHealthy()
    }

    @Test
    fun `a slider goes back to where it started after a finger moved it away`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        val page = world.openWidgets()
        val slider = world.slider("Controlled")

        world.event(slider, "move", world.step(8))
        world.event(slider, "change", world.step(8))
        assertTrue("Value 8" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")

        // Phoenix still has the 3 that the slider began with, so the same 3 again would change nothing there
        world.phoenix.press(page, "Reset")
        world.app.settle(500.0)
        assertTrue("Value 3" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        val again = world.slider("Controlled")
        assertNotEquals(slider.id, again.id, "A new slider shows the 3")
        assertNull(world.phoenix.views[slider.id], "The old slider is gone")
        assertEquals(WireValue.I32(3), again.props[world.phoenix.key("value")])

        // The new one works like the first
        world.event(again, "move", world.step(6))
        assertTrue("Value 6" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        world.assertHealthy()
    }

    @Test
    fun `a slider with a fine step tells round values`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        val page = world.openWidgets()
        val slider = world.slider("Fine")

        // From 1 to 2 in tenths: ten steps, and 1.5 is the fifth
        assertEquals(WireValue.I32(10), slider.props[world.phoenix.key("steps")])
        assertEquals(WireValue.I32(5), slider.props[world.phoenix.key("value")])

        world.event(slider, "move", world.step(7))
        assertTrue("Fine 1.7" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        world.event(slider, "change", world.step(3))
        assertTrue("Fine 1.3" in world.phoenix.texts(page), "${world.phoenix.texts(page)}")
        world.assertHealthy()
    }

    @Test
    fun `a view that takes no touches tells Phoenix so`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        world.openWidgets()
        val touches = world.phoenix.key("pointerEvents")

        assertEquals(WireValue.Str("none"), world.labelled("Off by style").props[touches])
        assertEquals(WireValue.Str("none"), world.labelled("Off by prop").props[touches])
        assertEquals(WireValue.Str("box-only"), world.labelled("Box").props[touches])
        // Phoenix has no word for a view that lets touches through to the views in it. It does that anyway.
        assertNull(world.labelled("Open").props[touches])

        // A slider that is off sits in a view that takes no touches
        val off = world.slider("Off")
        val around = world.phoenix.views.values.single { off.id in it.children }
        assertEquals(WireValue.Str("none"), around.props[touches])
        assertEquals(WireValue.F64(0.5), around.props[world.phoenix.key("opacity")])
        assertNull(world.phoenix.views.values.single { world.slider("Controlled").id in it.children }.props[touches])
        world.assertHealthy()
    }

    @Test
    fun `a row that wraps is Phoenix's flow, with the gap of its rows`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        world.openWidgets()

        val tags = world.labelled("Tags")
        assertEquals("flow", tags.kind)
        assertEquals(WireValue.F64(4.0), tags.props[world.phoenix.key("gapX")])
        assertEquals(WireValue.F64(12.0), tags.props[world.phoenix.key("gapY")])
        assertNull(tags.props[world.phoenix.key("gap")])
        assertEquals(listOf("One", "Two", "Three"), world.phoenix.texts(tags.id))

        val even = world.labelled("Even tags")
        assertEquals("flow", even.kind)
        assertEquals(WireValue.F64(6.0), even.props[world.phoenix.key("gap")])

        // A row that keeps one line stays a plain view
        val line = world.labelled("Line")
        assertEquals("view", line.kind)
        assertEquals(WireValue.F64(6.0), line.props[world.phoenix.key("gap")])
        world.assertHealthy()
    }

    @Test
    fun `a view takes its width as a share of the view around it`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(WIDGETS))
        world.openWidgets()
        val width = world.phoenix.key("width")

        assertEquals(WireValue.Str("48.5%"), world.labelled("Half").props[width])
        assertEquals(WireValue.Str("fill"), world.labelled("Whole").props[width])
        // Phoenix knows no height like that
        assertNull(world.labelled("Half").props[world.phoenix.key("height")])
        world.assertHealthy()
    }

    @Test
    fun `the themes of the setup guide stand in rows of two`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")
        world.event(assertNotNull(world.phoenix.pressable(world.top, "Kurulum Rehberi")), "press")
        val guide = world.top
        world.event(assertNotNull(world.phoenix.pressable(guide, "Başla")), "press")
        assertTrue("Bir tema seç" in world.phoenix.texts(guide), "${world.phoenix.texts(guide)}")

        val grid = world.phoenix.tree(guide).single { it.kind == "flow" }
        assertEquals(WireValue.F64(12.0), grid.props[world.phoenix.key("gapY")], "The rows stand 12 apart")
        assertTrue(grid.children.size >= 4, "Only ${grid.children.size} themes")
        for (card in grid.children.map(world.phoenix.views::getValue)) {
            assertEquals(WireValue.Str("48.5%"), card.props[world.phoenix.key("width")], "Two cards fill a row")
            assertTrue(world.phoenix.listens(card, "press"), "A card picks its theme")
        }
        world.assertHealthy()
    }

    private companion object {
        /** What a page shows in place of a part that failed. */
        val FAILURE = Regex("went wrong|TypeError|ReferenceError|undefined is not|is not a function", RegexOption.IGNORE_CASE)

        /**
         * A plugin with a row that asks the last message whether it shows: `yes` or `no`. It fails before the first one.
         * [place] puts the row into a section.
         */
        fun asked(place: String) = ScreenTest.plugin(
            "test.asked",
            """
            var settings = duskcord.discord.modules.settings;
            var answer;
            api.cleanup(settings.onSettingsModulesLoaded(function () {
                api.cleanup(settings.registerSettingsItem("TEST_ASKED", {
                    type: "static",
                    parent: null,
                    useTitle: function () { return "The asked row"; },
                    usePredicate: function () { return answer.text === "yes"; },
                }));
                $place
                settings.refreshSettings();
            }));
            api.cleanup(duskcord.discord.flux.onFluxEventDispatched("MESSAGE_CREATE", function (event) {
                answer = { text: event.message.content };
                settings.refreshSettings();
                return event;
            }));
            """,
        )

        /**
         * A plugin whose settings page shows the parts that Phoenix draws in its own way: sliders, views that take
         * no touches, and rows that wrap. It has the shape of a plugin that `:bundle` builds.
         */
        val WIDGETS: Pair<Map<*, *>, String> = mapOf(
            "id" to "test.widgets",
            "name" to "Widgets",
            "description" to "Parts for the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";

            function Page() {
                // Discord's parts are ready when a page draws, not when the script loads
                var React = duskcord.react.React;
                var Native = duskcord.react.ReactNative;
                var Design = duskcord.discord.design.Design;
                var h = React.createElement;

                var chosen = React.useState(3);
                var slides = React.useState("");
                var fine = React.useState(1.5);
                function slide(word) {
                    return function (at) { slides[1](function (log) { return log + word + " " + at + " "; }); };
                }

                return h(Native.View, { style: { gap: 8 } },
                    h(Design.Slider, {
                        accessibilityLabel: "Controlled", minValue: 0, maxValue: 10, step: 1, value: chosen[0],
                        onChange: chosen[1], onSlidingStart: slide("start"), onSlidingComplete: slide("end"),
                    }),
                    h(Native.Text, null, "Value " + chosen[0]),
                    h(Native.Text, null, "Slides " + slides[0]),
                    h(Design.Button, { text: "Reset", onPress: function () { chosen[1](3); } }),
                    h(Design.Button, { text: "Top", onPress: function () { chosen[1](10); } }),
                    h(Design.Slider, {
                        accessibilityLabel: "Fine", minimumValue: 1, maximumValue: 2, step: 0.1, value: 1.5,
                        onValueChange: fine[1],
                    }),
                    h(Native.Text, null, "Fine " + fine[0]),
                    h(Design.Slider, { accessibilityLabel: "Off", minValue: 0, maxValue: 4, step: 1, value: 2, disabled: true }),
                    h(Native.View, { accessibilityLabel: "Off by style", style: { opacity: 0.5, pointerEvents: "none" } }),
                    h(Native.View, { accessibilityLabel: "Off by prop", pointerEvents: "none" }),
                    h(Native.View, { accessibilityLabel: "Box", pointerEvents: "box-only" }),
                    h(Native.View, { accessibilityLabel: "Open", pointerEvents: "box-none" }),
                    h(Native.View, { accessibilityLabel: "Tags", style: { flexDirection: "row", flexWrap: "wrap", columnGap: 4, rowGap: 12 } },
                        h(Native.Text, null, "One"), h(Native.Text, null, "Two"), h(Native.Text, null, "Three")),
                    h(Native.View, { accessibilityLabel: "Even tags", style: { flexDirection: "row", flexWrap: "wrap", gap: 6 } }),
                    h(Native.View, { accessibilityLabel: "Line", style: { flexDirection: "row", gap: 6 } }),
                    h(Native.View, { accessibilityLabel: "Half", style: { width: "48.5%", height: "50%" } }),
                    h(Native.View, { accessibilityLabel: "Whole", style: { width: "100%" } })
                );
            }

            var exports = {};
            exports.default = plugin({ start: function () {}, SettingsComponent: Page });
            return exports;
            })()
        """.trimIndent()
    }
}
