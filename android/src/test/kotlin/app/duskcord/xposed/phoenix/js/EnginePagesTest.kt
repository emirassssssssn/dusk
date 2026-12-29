package app.duskcord.xposed.phoenix.js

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
    private class World(withPlugins: Boolean = false) {
        val app = FakeApp(withPlugins = withPlugins)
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
    fun `the rows about React Native and Hermes stay away, as Phoenix has neither`() = FakeApp.onEngineThread {
        val world = World()
        world.startInSettings()
        world.pressInSection("Duskcord")

        val texts = world.phoenix.texts(world.top)
        assertTrue("React" in texts, "the row of React, which Duskcord brings: $texts")
        assertFalse("React Native" in texts || "Hermes" in texts, "$texts")
        assertEquals(emptyList(), texts.filter { "undefined" in it || it == "0.0.0" })
        world.assertHealthy()
    }

    private companion object {
        /** What a page shows in place of a part that failed. */
        val FAILURE = Regex("went wrong|TypeError|ReferenceError|undefined is not|is not a function", RegexOption.IGNORE_CASE)
    }
}
