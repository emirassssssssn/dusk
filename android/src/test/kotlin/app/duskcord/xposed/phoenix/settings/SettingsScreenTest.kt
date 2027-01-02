package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.intl.Language
import app.duskcord.xposed.network.engine.Consent
import app.duskcord.xposed.network.engine.EngineStatus
import app.duskcord.xposed.network.engine.NetworkReport
import app.duskcord.xposed.network.engine.ProxyStatus
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.ui.ChildEdit
import app.duskcord.xposed.phoenix.ui.Layouts
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireException
import app.duskcord.xposed.phoenix.wire.WireValue
import app.duskcord.xposed.updates.ChangelogEntry
import app.duskcord.xposed.updates.UpdatesState
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertIs
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** An installed plugin that came from no repository. */
internal fun pluginView(
    id: String,
    name: String,
    enabled: Boolean,
    essential: Boolean = false,
    internal: Boolean = false,
    errors: List<String> = emptyList(),
) = PluginView(
    id = id, name = name, description = "What $name does", author = "Ana", contributors = emptyList(),
    version = "1.0.0", pendingVersion = null, icon = "res://ic_mana_puzzle_piece", internal = internal,
    essential = essential, enabled = enabled, origin = PluginOrigin.SIDELOADED, repository = null, channel = null,
    hasStub = false, held = false, pendingReload = false, pendingUpdate = false, failed = false, errors = errors,
    flags = if (enabled) listOf("Enabled") else emptyList(), internalFlags = emptyList(),
    dependencies = emptyList(), unsatisfied = emptyList(), dependents = emptyList(),
)

class SettingsScreenTest {
    /** Phoenix's table with the names the layouts use, in an order of its own. */
    private val table = PropTable(
        listOf("absolute", "accessibilityKeepsChildren") + Layouts.REQUIRED + listOf(
            "align", "fontSize", "fontWeight", "lineHeight", "lineHeightExact", "radius", "clip", "flex", "minHeight",
            "accessibilityNamedByChildren", "activeBackground", "justify", "scale", "includeFontPadding", "maxLines",
            "shrink", "accessible", "hitSlop", "accessibilityHidden", "paddingBox", "gravity", "gap",
            "maxFontSizeMultiplier", "fullScreenBack", "keyboardShouldPersistTaps", "shadow", "opacity", "offsetX",
            "offsetY", "elevation",
        ),
    )
    private val host = FakePageHost()
    private val notes = mutableListOf<String>()
    private val screen = SettingsScreen(table, host, notes::add)

    private fun key(name: String) = table.key(name)

    private fun create(id: Int, kind: String, vararg props: Pair<String, WireValue>) =
        UiOp.Create(id, kind, props.map { (name, value) -> Prop(key(name), value) })

    private fun batch(vararg ops: UiOp) = UiOps.encode(ops.toList())

    private fun rewrite(vararg ops: UiOp): List<UiOp>? {
        val bytes = batch(*ops)
        return screen.rewrite(bytes, bytes.size)?.let { out -> UiOps.decode(out).map { it.op } }
    }

    private fun press(node: Int) = ViewEvent(node, key("press"), WireValue.Null)

    /** Presses the view with [accessibilityId] of [ops], and returns the ops that answer. */
    private fun pressOn(ops: List<UiOp>, accessibilityId: String) =
        screen.perform(screen.take(press(ops.idOf(accessibilityId))))

    private fun List<UiOp>.creates() = filterIsInstance<UiOp.Create>()

    private fun List<UiOp>.idOf(accessibilityId: String) = creates().single { create ->
        create.props.contains(Prop(key("accessibilityId"), WireValue.Str(accessibilityId)))
    }.id

    private fun List<UiOp>.childrenOf(id: Int) = filterIsInstance<UiOp.Children>().last { it.id == id }.ids

    private fun List<UiOp>.texts() = creates().mapNotNull { create ->
        (create.props.firstOrNull { it.key == key("text") }?.value as? WireValue.Str)?.value
    }

    private fun List<UiOp>.deleted() = filterIsInstance<UiOp.Delete>().flatMap { it.ids.toList() }

    private fun List<UiOp>.navigatorIndex(): Int {
        val update = filterIsInstance<UiOp.Update>().last { it.id == NAVIGATOR }
        return (update.props.single { it.key == key("index") }.value as WireValue.I32).value
    }

    /** A text of Phoenix, in the color of its dark theme by default. */
    private fun text(id: Int, argb: Long = 0xFFFB_FBFBL) = create(id, "text", "color" to WireValue.color(argb))

    /** The navigator comes first, with the core's main page on it. */
    private fun startApp() {
        assertNull(rewrite(create(NAVIGATOR, "navigator"), UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE))))
    }

    /** The core pushes its settings: a list, a section, a group and the logout row, on a page of the navigator. */
    private fun settingsOps(vararg extra: UiOp, listKids: IntArray = intArrayOf(SECTION)) = listOf(
        *extra,
        create(LOGOUT, "view", "accessibilityId" to WireValue.Str(SettingsScreen.LOGOUT_ROW)),
        create(GROUP, "view"),
        UiOp.Children(GROUP, intArrayOf(LOGOUT)),
        create(SECTION, "view"),
        UiOp.Children(SECTION, intArrayOf(GROUP)),
        create(LIST, "scroll"),
        UiOp.Children(LIST, listKids),
        create(SETTINGS_PAGE, "view", "uikitPush" to WireValue.Bool(true)),
        UiOp.Children(SETTINGS_PAGE, intArrayOf(LIST)),
        UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE, SETTINGS_PAGE)),
        UiOp.Update(NAVIGATOR, listOf(Prop(key("index"), WireValue.I32(1)))),
    )

    private fun openSettings(vararg extra: UiOp): List<UiOp> {
        startApp()
        return assertNotNull(rewrite(*settingsOps(*extra).toTypedArray()))
    }

    /** Asserts that [expected] come in [texts] in this order, maybe with others between them. */
    private fun assertInOrder(expected: List<String>, texts: List<String>) {
        var from = 0
        for (text in expected) {
            val at = texts.subList(from, texts.size).indexOf(text)
            assertTrue(at >= 0, "\"$text\" is missing after index $from in $texts")
            from += at + 1
        }
    }

    @Test
    fun `leaves batches without the settings alone`() {
        assertNull(rewrite(create(40, "text"), UiOp.Children(41, intArrayOf(40))))
        // Not even read
        assertNull(screen.rewrite(byteArrayOf(9, 9, 9), 3))
        startApp()
        assertNull(rewrite(create(40, "text")))
    }

    @Test
    fun `adds Duskcord's section at the top of the settings`() {
        val out = openSettings()

        val kids = out.childrenOf(LIST)
        assertEquals(2, kids.size)
        assertTrue(NodeIds.isOurs(kids[0]))
        assertEquals(SECTION, kids[1])
        // The rows of Duskcord's section in the other client, with what they show on the right
        val rows = listOf(
            "Duskcord", "Duskcord", "1.17.5-abc1234", "Plugins", "4 enabled", "Themes", "Styles", "Network", "Language",
            "Same as Discord",
        )
        assertInOrder(rows, out.texts())
        for (row in listOf("main", "plugins", "themes", "styles", "network", "language")) {
            out.idOf("duskcord-entry-$row")
        }

        // The section's views come before the list that shows them.
        val section = out.indexOfFirst { it is UiOp.Create && it.id == kids[0] }
        val list = out.indexOfLast { it is UiOp.Children && it.id == LIST }
        assertTrue(section in 0 until list)

        // Phoenix's own ops stay as they were.
        val core = out.filterNot {
            it is UiOp.Create && NodeIds.isOurs(it.id) || it is UiOp.Children && NodeIds.isOurs(it.id)
        }
        assertEquals(settingsOps().size, core.size)
        assertContentEquals(intArrayOf(MAIN_PAGE, SETTINGS_PAGE), out.childrenOf(NAVIGATOR))
    }

    @Test
    fun `the section shows recovery mode`() {
        host.recovery = true
        assertTrue("4 enabled (recovery)" in openSettings().texts())
    }

    @Test
    fun `the section has no row about the plugins while they run`() {
        val running = openSettings()
        assertTrue(running.creates().none { create ->
            create.props.contains(Prop(key("accessibilityId"), WireValue.Str("duskcord-entry-engine")))
        })
    }

    @Test
    fun `after a crash turned the plugins off, a row of the section turns them on again`() {
        host.engineOff = true

        val out = openSettings()

        assertInOrder(listOf("Language", "Plugins are off in Phoenix"), out.texts())
        assertTrue(pressOn(out, "duskcord-entry-engine").isEmpty(), "the row opens no page")
        assertEquals(listOf<PageAction>(PageAction.TurnEngineOn), host.actions)
    }

    @Test
    fun `puts the section below the search field`() {
        startApp()
        val ops = settingsOps(create(SEARCH, "stack"), listKids = intArrayOf(SEARCH, SECTION))
        val out = assertNotNull(rewrite(*ops.toTypedArray()))
        val kids = out.childrenOf(LIST)
        assertEquals(SEARCH, kids[0])
        assertTrue(NodeIds.isOurs(kids[1]))
        assertEquals(SECTION, kids[2])
    }

    @Test
    fun `keeps the section when the core edits the list`() {
        val entry = openSettings().childrenOf(LIST)[0]
        val out = assertNotNull(rewrite(create(50, "view"), UiOp.ChildEdits(LIST, listOf(ChildEdit(1, 0, intArrayOf(50))))))
        assertContentEquals(intArrayOf(entry, SECTION, 50), out.childrenOf(LIST))
        assertTrue(out.none { it is UiOp.ChildEdits })
    }

    @Test
    fun `never names a view that the core deleted`() {
        startApp()
        val out = assertNotNull(rewrite(*settingsOps(create(51, "view"), listKids = intArrayOf(51, SECTION)).toTypedArray()))
        assertContentEquals(intArrayOf(out.childrenOf(LIST)[0], 51, SECTION), out.childrenOf(LIST))

        // The core deletes a view of the list without telling the list.
        assertNull(rewrite(UiOp.Delete(intArrayOf(51))))
        val opened = pressOn(out, "duskcord-entry-language")
        val chosen = pressOn(opened, "duskcord-language-tr")
        assertContentEquals(intArrayOf(SECTION), chosen.childrenOf(LIST).drop(1).toIntArray())
    }

    @Test
    fun `a row opens its page on the navigator and back closes it`() {
        val out = openSettings()

        val action = screen.take(press(out.idOf("duskcord-entry-network")))
        assertEquals(EventAction.Pressed(SettingsPress.Open(PageId.Network)), action)
        val opened = screen.perform(action)
        val pages = opened.childrenOf(NAVIGATOR)
        assertEquals(listOf(MAIN_PAGE, SETTINGS_PAGE), pages.take(2))
        assertTrue(opened.creates().any { it.id == pages[2] && it.props.contains(Prop(key("uikitPush"), WireValue.Bool(true))) })
        assertEquals(2, opened.navigatorIndex())
        assertTrue(host.texts.connectOnBlocked in opened.texts())
        assertTrue(screen.wantsTicks)
        assertEquals(listOf<PageId>(PageId.Network), host.opened)

        // Opening it again does nothing.
        assertTrue(pressOn(out, "duskcord-entry-network").isEmpty())

        val back = screen.take(press(opened.idOf("Back")))
        assertEquals(EventAction.Pressed(SettingsPress.Back), back)
        val closed = screen.perform(back)
        assertContentEquals(intArrayOf(MAIN_PAGE, SETTINGS_PAGE), closed.childrenOf(NAVIGATOR))
        assertEquals(1, closed.navigatorIndex())
        assertEquals(opened.creates().map { it.id }.toSet(), closed.deleted().toSet())
    }

    @Test
    fun `the navigator's back gesture closes Duskcord's page`() {
        val out = openSettings()
        // Without a page of Duskcord, the event is the core's.
        val navigate = ViewEvent(NAVIGATOR, key("navigate"), WireValue.Obj(listOf(key("index") to WireValue.I32(1))))
        assertEquals(EventAction.Pass, screen.take(navigate))

        pressOn(out, "duskcord-entry-language")
        val action = screen.take(navigate)
        assertEquals(EventAction.NavigateTo(1), action)
        val closed = screen.perform(action)
        assertEquals(1, closed.navigatorIndex())
        assertContentEquals(intArrayOf(MAIN_PAGE, SETTINGS_PAGE), closed.childrenOf(NAVIGATOR))

        // Without an index, it goes one page back.
        pressOn(out, "duskcord-entry-themes")
        assertEquals(EventAction.NavigateTo(1), screen.take(ViewEvent(NAVIGATOR, key("navigate"), WireValue.Null)))
    }

    @Test
    fun `the core's pages stay below Duskcord's`() {
        val out = openSettings()
        val opened = pressOn(out, "duskcord-entry-main")
        val page = opened.childrenOf(NAVIGATOR)[2]

        val changed = assertNotNull(rewrite(UiOp.ChildEdits(NAVIGATOR, listOf(ChildEdit(2, 0, intArrayOf(60))))))
        assertContentEquals(intArrayOf(MAIN_PAGE, SETTINGS_PAGE, 60, page), changed.childrenOf(NAVIGATOR))

        val closed = pressOn(opened, "Back")
        assertContentEquals(intArrayOf(MAIN_PAGE, SETTINGS_PAGE, 60), closed.childrenOf(NAVIGATOR))
        assertEquals(1, closed.navigatorIndex(), "The core didn't turn to its new page")
    }

    private fun turnTo(index: Int) = UiOp.Update(NAVIGATOR, listOf(Prop(key("index"), WireValue.I32(index))))

    @Test
    fun `Duskcord's last page closes to the page that the core turned to below it`() {
        val opened = pressOn(openSettings(), "duskcord-entry-main")

        assertEquals(2, assertNotNull(rewrite(turnTo(0))).navigatorIndex(), "Duskcord's page stays on top")

        assertEquals(0, pressOn(opened, "Back").navigatorIndex())
    }

    @Test
    fun `after Duskcord's last page, Phoenix has the list that the core's edits count on`() {
        val out = openSettings()
        rewrite(create(60, "view"), UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE, 60, SETTINGS_PAGE)), turnTo(2))
        val opened = pressOn(out, "duskcord-entry-main")
        assertEquals(3, opened.navigatorIndex())

        // The core takes a page away, and says so of its list only later
        assertNull(rewrite(UiOp.Delete(intArrayOf(60))))
        val closed = pressOn(opened, "Back")
        assertContentEquals(intArrayOf(MAIN_PAGE, 60, SETTINGS_PAGE), closed.childrenOf(NAVIGATOR))
        assertEquals(1, closed.navigatorIndex(), "Phoenix has only two of the pages")
        assertNull(rewrite(UiOp.ChildEdits(NAVIGATOR, listOf(ChildEdit(1, 1, IntArray(0))))), "The edit passes as it came")
    }

    @Test
    fun `a page that Phoenix left by itself doesn't come back after Duskcord's`() {
        val out = openSettings()
        rewrite(create(60, "view"), UiOp.Children(NAVIGATOR, intArrayOf(MAIN_PAGE, SETTINGS_PAGE, 60)), turnTo(2))
        // The back button, which Phoenix answers before its core does
        val navigate = ViewEvent(NAVIGATOR, key("navigate"), WireValue.Obj(listOf(key("index") to WireValue.I32(1))))
        assertEquals(EventAction.Pass, screen.take(navigate))

        val opened = pressOn(out, "duskcord-entry-main")
        assertEquals(1, pressOn(opened, "Back").navigatorIndex())
    }

    @Test
    fun `takes every event on Duskcord's views, and none of the core's`() {
        val out = openSettings()
        assertEquals(EventAction.Pass, screen.take(press(LOGOUT)))
        // The section itself can't be pressed.
        assertEquals(EventAction.Swallow, screen.take(press(out.childrenOf(LIST)[0])))
        // Other events on a row
        val event = ViewEvent(out.idOf("duskcord-entry-network"), key("navigate"), WireValue.Null)
        assertEquals(EventAction.Swallow, screen.take(event))
    }

    @Test
    fun `presses that only do something pass to the app`() {
        val out = openSettings()
        val network = pressOn(out, "duskcord-entry-network")
        for (id in listOf("duskcord-network-engine", "duskcord-network-recheck", "duskcord-network-copy")) {
            assertTrue(pressOn(network, id).isEmpty())
        }
        val main = pressOn(out, "duskcord-entry-main")
        assertTrue(pressOn(main, "duskcord-discord-server").isEmpty())
        assertEquals(
            listOf(
                PageAction.SetEngine(false),
                PageAction.RecheckEngine,
                PageAction.CopyDiagnostics,
                PageAction.OpenUrl("https://discord.gg/example"),
            ),
            host.actions,
        )
    }

    @Test
    fun `a switch draws its page again`() {
        val out = openSettings()
        val main = pressOn(out, "duskcord-entry-main")
        val changed = pressOn(main, "duskcord-preference-saveLogs")
        assertEquals(PageAction.SetPreference(Preference.SAVE_LOGS, true), host.actions.single())
        assertTrue(main.idOf("duskcord-preference-saveLogs") in changed.deleted())
        assertTrue(pressOn(changed, "duskcord-preference-saveLogs").isNotEmpty())
        assertEquals(false, host.preferences[Preference.SAVE_LOGS])
    }

    @Test
    fun `draws the network page again when the engine changes`() {
        val out = openSettings()
        val opened = pressOn(out, "duskcord-entry-network")
        assertTrue(screen.tick().isEmpty())

        host.engine = NetworkView(report(EngineStatus.PERMISSION_REQUIRED, Consent.UNASKED))
        val again = screen.tick()
        assertTrue(host.texts.engineStatus(EngineStatus.PERMISSION_REQUIRED) in again.texts())
        // The old rows go, the frame of the page stays.
        val old = opened.idOf("duskcord-network-engine")
        assertTrue(old in again.deleted())
        assertTrue(opened.idOf("Back") !in again.deleted())
        assertTrue(screen.tick().isEmpty())

        host.engine = null
        assertTrue(host.texts.engineNotRunning in screen.tick().texts())
    }

    @Test
    fun `choosing a language draws the section and the page in it`() {
        val out = openSettings()
        val opened = pressOn(out, "duskcord-entry-language")
        assertTrue("Türkçe" in opened.texts())

        val chosen = pressOn(opened, "duskcord-language-tr")
        assertEquals(Language.TR, host.chosen)
        assertTrue("Ağ" in chosen.texts())
        assertTrue("Eklentiler" in chosen.texts())
        val entry = chosen.childrenOf(LIST)
        assertTrue(NodeIds.isOurs(entry[0]) && entry[0] != out.childrenOf(LIST)[0])
        assertTrue(out.childrenOf(LIST)[0] in chosen.deleted())
        assertTrue(chosen.filterIsInstance<UiOp.Update>().any { update -> update.props.any { it.value == WireValue.Str("Dil") } })
    }

    @Test
    fun `a page closes when what it shows is gone`() {
        val logFile = LogFileView(LOG_NAME, 2048, 0, current = false)
        host.logFiles = Loaded.Ready(LogFilesView(listOf(logFile), saving = true))
        val out = openSettings()
        val main = pressOn(out, "duskcord-entry-main")
        val files = pressOn(main, "duskcord-log-files")
        val file = pressOn(files, "duskcord-log-$LOG_NAME")
        assertTrue("2026-12-29 10:15:00" in file.texts())
        assertTrue("A line of $LOG_NAME" in file.texts())
        val pages = file.childrenOf(NAVIGATOR)
        assertEquals(5, pages.size)
        assertEquals(listOf(PageId.Main, PageId.LogFiles, PageId.LogFile(LOG_NAME)), host.opened)

        // The user deleted the file
        assertTrue(pressOn(file, "duskcord-log-delete").isEmpty())
        assertEquals(PageAction.DeleteLogFile(LOG_NAME), host.actions.last())
        host.logFiles = Loaded.Ready(LogFilesView(emptyList(), saving = true))
        host.gone += PageId.LogFile(LOG_NAME)
        val closed = screen.tick()
        assertContentEquals(pages.copyOf(4), closed.childrenOf(NAVIGATOR))
        assertEquals(3, closed.navigatorIndex())
        assertTrue(file.creates().map { it.id }.filter(NodeIds::isOurs).all { it in closed.deleted() })
        // The list below it shows that the file is gone
        assertTrue(host.texts.noLogFiles in closed.texts())
    }

    @Test
    fun `a gone page closes the pages above it`() {
        host.plugins = Loaded.Ready(PluginsView(listOf(pluginView("one", "Message Logger", enabled = true)), 0, 0))
        val out = openSettings()
        val plugins = pressOn(out, "duskcord-entry-plugins")
        val options = pressOn(plugins, "duskcord-plugin-one")
        pressOn(options, "Back")
        val again = pressOn(plugins, "duskcord-plugin-one")
        assertEquals(4, again.childrenOf(NAVIGATOR).size)

        host.plugins = Loaded.Ready(PluginsView(emptyList(), 0, 0))
        host.gone += PageId.Plugin("one")
        val closed = screen.tick()
        assertEquals(3, closed.childrenOf(NAVIGATOR).size)
        assertTrue(host.texts.noPluginsFound in closed.texts())
    }

    @Test
    fun `the plugins page lists the plugins as the other client does`() {
        host.plugins = Loaded.Ready(
            PluginsView(
                listOf(
                    pluginView("one", "Message Logger", enabled = true),
                    pluginView("two", "Account Switcher", enabled = false),
                    pluginView("api", "Assets API", enabled = true, essential = true, internal = true),
                ),
                updates = 0,
                changes = 1,
            ),
        )
        val out = openSettings()
        val page = pressOn(out, "duskcord-entry-plugins")
        val texts = page.texts()
        // By name, and without the plugins that can't be turned off, as the filter of the other client starts
        assertInOrder(listOf("Account Switcher", "Message Logger"), texts)
        assertFalse("Assets API" in texts)
        assertTrue(host.texts.pendingChangesInPhoenix(0, 1) in texts)

        assertTrue(pressOn(page, "duskcord-plugin-switch-two").isEmpty())
        assertEquals(PageAction.SetPluginEnabled("two", true), host.actions.last())

        val action = screen.take(press(page.idOf("duskcord-plugin-one")))
        assertEquals(EventAction.Pressed(SettingsPress.Open(PageId.Plugin("one"))), action)
        val options = screen.perform(action)
        assertInOrder(listOf("Message Logger", "by Ana \u2022 1.0.0", "What Message Logger does"), options.texts())
        assertTrue(host.texts.clearData in options.texts())
        assertTrue(host.texts.uninstall in options.texts())
        assertTrue("Enabled" in options.texts())

        pressOn(options, "duskcord-plugin-clear-data")
        pressOn(options, "duskcord-plugin-uninstall")
        pressOn(options, "duskcord-plugin-enabled")
        assertEquals(
            listOf(
                PageAction.ClearPluginData("one"),
                PageAction.UninstallPlugin("one"),
                PageAction.SetPluginEnabled("one", false),
            ),
            host.actions.takeLast(3),
        )
    }

    @Test
    fun `the filter page changes the list of plugins`() {
        val api = pluginView("api", "Assets API", enabled = true, essential = true, internal = true)
        host.plugins = Loaded.Ready(PluginsView(listOf(api), 0, 0))
        val out = openSettings()
        val page = pressOn(out, "duskcord-entry-plugins")
        assertTrue(host.texts.noPluginsFound in page.texts())

        val filters = pressOn(page, "duskcord-plugins-filter")
        val changed = pressOn(filters, "duskcord-plugins-filter-configurable")
        assertEquals(PageAction.SetPluginFilter(PluginFilter(kinds = emptySet())), host.actions.last())
        // Both pages show the new filter
        assertTrue("Assets API" in changed.texts())
        assertTrue(filters.idOf("duskcord-plugins-filter-configurable") in changed.deleted())

        pressOn(changed, "duskcord-plugins-filter-internal")
        assertEquals(PluginFilter(kinds = setOf(PluginFilterKind.INTERNAL)), host.filter)
    }

    @Test
    fun `follows the theme of Phoenix`() {
        val light = 0xFF1E_1F22L
        val out = openSettings(text(70, light), text(71, light), text(72, light))
        assertTrue(screen.light)
        val label = out.creates().first { it.props.contains(Prop(key("text"), WireValue.Str("Network"))) }
        assertEquals(WireValue.color(light), label.props.single { it.key == key("color") }.value)

        // Phoenix turns dark again.
        val dark = listOf(70, 71, 72).map { UiOp.Update(it, listOf(Prop(key("color"), WireValue.color(0xFFFB_FBFBL)))) }
        val redrawn = assertNotNull(rewrite(*dark.toTypedArray()))
        assertTrue(!screen.light)
        val newLabel = redrawn.creates().first { it.props.contains(Prop(key("text"), WireValue.Str("Network"))) }
        assertEquals(WireValue.color(0xFFFB_FBFBL), newLabel.props.single { it.key == key("color") }.value)
        assertTrue(out.childrenOf(LIST)[0] in redrawn.deleted())
    }

    @Test
    fun `a few texts don't change the theme`() {
        openSettings()
        assertTrue(!screen.light)
        val light = 0xFF1E_1F22L
        assertNull(rewrite(text(80, light), text(81, light), text(82)))
        assertTrue(!screen.light)
    }

    @Test
    fun `deletes Duskcord's views with the settings`() {
        val out = openSettings()
        val ours = out.creates().map { it.id }.filter(NodeIds::isOurs)

        val deleted = assertNotNull(rewrite(UiOp.Delete(intArrayOf(LOGOUT, GROUP, SECTION, LIST, SETTINGS_PAGE)))).deleted()
        assertEquals(listOf(LOGOUT, GROUP, SECTION, LIST, SETTINGS_PAGE), deleted.take(5))
        assertEquals(ours.toSet(), deleted.drop(5).toSet())

        // The settings are gone, so batches pass again and the old rows do nothing.
        assertNull(rewrite(create(90, "text")))
        assertEquals(EventAction.Swallow, screen.take(press(out.idOf("duskcord-entry-network"))))
    }

    @Test
    fun `a page stays while its navigator does`() {
        val out = openSettings()
        val opened = pressOn(out, "duskcord-entry-main")
        val page = opened.childrenOf(NAVIGATOR)[2]

        // The list goes, the navigator and Duskcord's page stay.
        val deleted = assertNotNull(rewrite(UiOp.Delete(intArrayOf(LIST)))).deleted()
        assertTrue(page !in deleted)

        // The core draws its list again. The section comes back, and the page is still Duskcord's.
        val list = settingsOps().filterNot {
            it is UiOp.Children && it.id == NAVIGATOR || it is UiOp.Update && it.id == NAVIGATOR
        }
        val again = assertNotNull(rewrite(*list.toTypedArray()))
        assertTrue(NodeIds.isOurs(again.childrenOf(LIST)[0]))
        val closed = pressOn(opened, "Back")
        assertTrue(page in closed.deleted())
    }

    @Test
    fun `says when its views are in the settings`() {
        assertFalse(screen.showing)
        val out = openSettings()
        assertTrue(screen.showing)

        val opened = pressOn(out, "duskcord-entry-main")
        assertNotNull(rewrite(UiOp.Delete(intArrayOf(LIST))))
        // The page is still on the navigator.
        assertTrue(screen.showing)

        pressOn(opened, "Back")
        assertFalse(screen.showing)
    }

    @Test
    fun `a page goes with its navigator`() {
        val out = openSettings()
        val opened = pressOn(out, "duskcord-entry-main")
        val deleted = assertNotNull(rewrite(UiOp.Delete(intArrayOf(NAVIGATOR, LIST)))).deleted()
        assertTrue(opened.creates().all { it.id in deleted })
        assertTrue(!screen.wantsTicks)
    }

    @Test
    fun `refuses a broken batch of the settings`() {
        val bytes = batch(create(LOGOUT, "view", "accessibilityId" to WireValue.Str(SettingsScreen.LOGOUT_ROW)))
        assertFailsWith<WireException> { screen.rewrite(bytes + byteArrayOf(77), bytes.size + 1) }
    }

    @Test
    fun `applies the core's edits as Phoenix does`() {
        val old = intArrayOf(1, 2, 3, 4)
        assertContentEquals(intArrayOf(1, 9, 3, 4), SettingsScreen.applyEdits(old, listOf(ChildEdit(1, 1, intArrayOf(9)))))
        assertContentEquals(intArrayOf(8, 1, 2, 3, 4), SettingsScreen.applyEdits(old, listOf(ChildEdit(0, 0, intArrayOf(8)))))
        assertContentEquals(
            intArrayOf(1, 3, 7),
            SettingsScreen.applyEdits(old, listOf(ChildEdit(1, 1, intArrayOf()), ChildEdit(1, 1, intArrayOf(7)))),
        )
        assertContentEquals(intArrayOf(1, 2, 3, 4, 5), SettingsScreen.applyEdits(old, listOf(ChildEdit(9, 0, intArrayOf(5)))))
        assertContentEquals(intArrayOf(6), SettingsScreen.applyEdits(old, listOf(ChildEdit(-1, 9, intArrayOf(6)))))
    }

    @Test
    fun `tells the log file what it finds of the settings`() {
        val out = openSettings()
        assertEquals(
            listOf(
                "Batch 2 (${batch(*settingsOps().toTypedArray()).size} bytes) names these settings ids: settings.row.logout",
                "The logout row came. Views above it in the batch: view 11, view 12, scroll 13, view 2, ? 1",
                "The settings list is scroll 13, on navigator 1",
                "Duskcord's section goes into the settings list. Views of the core in the list: 1",
            ),
            notes,
        )

        notes.clear()
        pressOn(out, "duskcord-entry-network")
        screen.take(ViewEvent(NAVIGATOR, key("navigate"), WireValue.Obj(listOf(key("index") to WireValue.I32(1)))))
        rewrite(UiOp.Delete(intArrayOf(LIST)))
        assertEquals(
            listOf(
                "A press on Duskcord's view: Open(page=Network)",
                "Phoenix goes back to page 1",
                "The settings list went away",
            ),
            notes,
        )
    }

    @Test
    fun `tells the log file why the settings list wasn't found`() {
        startApp()
        val logout = create(LOGOUT, "view", "accessibilityId" to WireValue.Str(SettingsScreen.LOGOUT_ROW))
        assertNull(rewrite(logout, create(GROUP, "view"), UiOp.Children(GROUP, intArrayOf(LOGOUT))))
        assertEquals(
            listOf(
                "The logout row came. Views above it in the batch: view 11",
                "So the settings list wasn't found, as it sits 3 views above the logout row",
            ),
            notes.drop(1),
        )
    }

    @Test
    fun `tells the log file when a page can't open`() {
        startApp()
        // The settings come without the navigator's ops, so the navigator stays unknown.
        val out = assertNotNull(rewrite(*settingsOps().dropLast(2).toTypedArray()))
        assertTrue(notes.contains("The settings list is scroll 13, on no navigator that Duskcord knows"))
        assertTrue(pressOn(out, "duskcord-entry-network").isEmpty())
        assertEquals("Duskcord's page can't open, as the navigator isn't known", notes.last())
        assertTrue(host.opened.isEmpty())
    }

    @Test
    fun `the settings ids of a batch keep no numbers and no other texts`() {
        val bytes = batch(
            create(30, "view", "accessibilityId" to WireValue.Str("settings.row.account")),
            create(31, "view", "accessibilityId" to WireValue.Str("settings.row.guild.123456789")),
            create(32, "view", "accessibilityId" to WireValue.Str("settings.Look Here")),
            create(33, "view", "accessibilityId" to WireValue.Str("my settings.row.copy")),
            create(34, "view", "accessibilityId" to WireValue.Str("settings.row.account")),
            // A key of a dictionary is no text value, so it has no tag
            create(35, "view", "padding" to WireValue.Dict(listOf("settings.key" to WireValue.Null))),
            // A text that the user sees is no accessibility id, even when it looks like one
            create(36, "text", "text" to WireValue.Str("settings.json")),
            create(37, "view", "accessibilityLabel" to WireValue.Str("settings.row.label")),
        )
        val ids = key("accessibilityId")
        assertEquals(listOf("settings.row.account", "settings.row.guild.#"), SettingsScreen.settingsIds(bytes, bytes.size, ids))
        // Only the bytes of the batch count. The first id starts at byte 21, so a batch of 33 bytes cuts it.
        assertEquals(emptyList<String>(), SettingsScreen.settingsIds(bytes, 33, ids))
        assertEquals(listOf("settings.row.account"), SettingsScreen.settingsIds(bytes, 41, ids))
    }

    @Test
    fun `tells the log file the same settings ids once`() {
        val ids = create(30, "view", "accessibilityId" to WireValue.Str("settings.row.account"))
        repeat(3) { rewrite(ids) }
        rewrite(create(31, "view", "accessibilityId" to WireValue.Str("settings.row.social")))
        assertEquals(2, notes.size)
        assertTrue(notes[1].endsWith("names these settings ids: settings.row.social"), notes[1])
    }

    @Test
    fun `the console page pauses, filters and opens a line as the other client does`() {
        val warning = PhoenixLog.Line(0L, PhoenixLog.Level.WARN, "A warning")
        val info = PhoenixLog.Line(1L, PhoenixLog.Level.INFO, "Some news")
        host.console = ConsoleView(listOf(warning, info), version = 2)
        val main = pressOn(openSettings(), "duskcord-entry-main")
        val page = pressOn(main, "duskcord-console")
        assertEquals(PageId.Console, host.opened.last())
        val t = host.texts
        // The newest line first, as the other client's list
        val filters = listOf(t.withCount(t.allLevels, 2), t.withCount(t.errors, 0))
        assertInOrder(listOf(t.pause, t.copyShown) + filters + listOf("Some news", "A warning"), page.texts())

        pressOn(page, "duskcord-console-pause")
        pressOn(page, "duskcord-console-level-warn")
        pressOn(page, "duskcord-console-line-0")
        val expected = listOf(
            PageAction.SetConsolePaused(true),
            PageAction.ShowConsoleFilter(ConsoleFilter.WARN),
            PageAction.ShowConsoleLine(info),
        )
        assertEquals(expected, host.actions.takeLast(3))

        host.console = ConsoleView(
            listOf(warning, info), version = 2, filter = ConsoleFilter.ERROR, paused = true, waiting = 3,
            fileFailure = "No space left on device",
        )
        val paused = screen.tick().texts()
        assertTrue(t.resume in paused)
        assertTrue(t.paused(3) in paused)
        assertTrue(t.consoleFileFailed("No space left on device") in paused)
        assertTrue(t.noMatch in paused)
        assertFalse("A warning" in paused)

        host.console = ConsoleView(emptyList(), version = 3)
        assertTrue(t.nothingLogged in screen.tick().texts())
    }

    @Test
    fun `the styles page shows the rules as the other client does`() {
        host.recovery = true
        host.styles = Loaded.Ready(StylesView(enabled = true, sheet = ""))
        val page = pressOn(openSettings(), "duskcord-entry-styles")
        val t = host.texts
        assertTrue(t.stylesRecovery in page.texts())
        // An example while there are no rules, then the buttons in the other client's order
        assertInOrder(
            listOf(t.yourRules, "View { margin: 4 }", t.pickPart, t.addExample, t.copy, t.paste, t.clear),
            page.texts(),
        )
        // Nothing to clear
        assertTrue(pressOn(page, "duskcord-styles-clear").isEmpty())
        assertTrue(host.actions.isEmpty())

        host.styles = Loaded.Ready(StylesView(enabled = false, sheet = "Text { color: red }"))
        val rules = screen.tick()
        assertTrue("Text { color: red }" in rules.texts())
        assertFalse("View { margin: 4 }" in rules.texts())
        pressOn(rules, "duskcord-styles-copy")
        pressOn(rules, "duskcord-styles-clear")
        assertEquals(listOf(PageAction.CopyStyles, PageAction.ClearStyles), host.actions)
    }

    @Test
    fun `the themes page copies any theme that is on, and removes only added ones`() {
        val origin = ThemeOrigin("repository", "https://example.com/themes", repositoryName = "Ana's themes")
        val added = ThemeView(
            "sunset", "Sunset", "Ana", "1.2.0", null, builtIn = false, origin = origin, hasStyles = false,
            hasSettings = true,
        )
        host.styles = Loaded.Ready(StylesView(enabled = true, sheet = ""))
        host.themes = Loaded.Ready(ThemesView("duskcord", BUILT_IN_THEMES, listOf(added)))
        val page = pressOn(openSettings(), "duskcord-entry-themes")
        val t = host.texts
        assertTrue(t.copy in page.texts())
        assertFalse(t.remove in page.texts())
        pressOn(page, "duskcord-theme-copy")
        assertEquals(PageAction.CopyTheme("duskcord"), host.actions.last())

        host.themes = Loaded.Ready(ThemesView("sunset", BUILT_IN_THEMES, listOf(added)))
        val again = screen.tick().texts()
        val byline = listOf(t.themeBy("Ana"), t.themeVersion("1.2.0"), t.fromRepository("Ana's themes"))
        assertInOrder(
            listOf("Sunset", byline.joinToString(" · "), t.settings, t.copy, t.remove, t.themeSettingsInOtherClient),
            again,
        )
    }

    @Test
    fun `every page opens in every language`() {
        host.plugins = Loaded.Ready(PluginsView(listOf(pluginView("one", "Message Logger", enabled = true)), 0, 0))
        val pages = listOf(
            PageId.Main, PageId.Plugins, PageId.Plugin("one"), PageId.PluginRelations("one", dependents = false),
            PageId.PluginRelations("one", dependents = true), PageId.PluginFilters, PageId.Themes, PageId.Styles,
            PageId.Network, PageId.LanguageChoice, PageId.Updates, PageId.CrashLog,
            PageId.CrashEntry("none"), PageId.LogFiles, PageId.LogFile(LOG_NAME), PageId.License, PageId.Console,
        )
        for (language in Language.entries) {
            host.chosen = language
            val drawn = Pages(host, Layouts(table, light = false))
            for (page in pages) {
                assertTrue(drawn.title(page).isNotBlank(), "$language $page")
                assertTrue(drawn.sections(page).isNotEmpty(), "$language $page")
            }
        }
        assertIs<PageTexts>(Language.TR.pageTexts)
        assertEquals("Ağ", Language.TR.pageTexts.network)
    }

    private companion object {
        const val NAVIGATOR = 1
        const val MAIN_PAGE = 5
        const val SETTINGS_PAGE = 2
        const val LOGOUT = 10
        const val GROUP = 11
        const val SECTION = 12
        const val LIST = 13
        const val SEARCH = 20
        const val LOG_NAME = "duskcord-20261229-101500-1234.log"
    }
}
