package app.duskcord.xposed.phoenix.js

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** What plugins add to Phoenix's menu of a message, and the sheets that they open over a chat. */
internal class EngineMenuTest : ScreenTest() {
    /** A chat with two messages on screen that Phoenix loaded. */
    private fun chat(world: World) {
        world.ready()
        world.chat()
        world.hint("typing", "100")
        world.load("100", said("901", "first"), said("902", "second"))
        world.rows("901", "902")
        // The core hears it on its own thread, a moment later
        world.onInject = { event ->
            if (event.node == SHEET && world.table.name(event.event) == "dismiss") world.soon { world.closeMenu() }
        }
    }

    @Test
    fun `what a plugin adds to the menu of a message shows below Phoenix's own rows`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        assertEquals(emptyList(), world.java.own, "Nothing of the plugin shows before the menu opens")

        world.hold(1)
        assertEquals(listOf("add to 902 second in general"), world.ownTexts)
        val groups = world.java.children(MENU_GROUPS)
        assertEquals(listOf(MENU_GROUP, MENU_GROUP2), groups.take(2), "Phoenix's own groups stay first")
        assertEquals(3, groups.size, "The plugin's group is one more in the same column")
        assertEquals(emptyList(), world.errors)

        world.closeMenu()
        world.settle(1000)
        assertEquals(emptyList(), world.java.own, "It leaves with the menu")

        world.hold(0)
        assertEquals(listOf("add to 901 first in general"), world.ownTexts, "The next menu is the one of its own message")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a menu that leaves before the scripts come to it leaves nothing behind`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.brush(1)
        assertFalse(world.java.has(SHEET))
        assertEquals(emptyList(), world.java.own, "The rows of the plugin don't come in a sheet of Duskcord")

        world.hold(1)
        assertEquals(listOf("add to 902 second in general"), world.ownTexts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `without a plugin the menu stays as Phoenix draws it`() = FakeApp.onEngineThread {
        val world = World()
        chat(world)
        world.hold(1)

        assertEquals(emptyList(), world.java.own)
        assertEquals(listOf(MENU_GROUP, MENU_GROUP2), world.java.children(MENU_GROUPS))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a message that Duskcord doesn't know gets nothing from a plugin`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.moreRows("901", "902", "903")
        world.hold(2)

        assertEquals(emptyList(), world.java.own)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin that fails in the menu leaves Phoenix's menu as it is`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(menuPlugin("test.broken", "throw new Error('for the test');")))
        chat(world)
        world.hold(1)

        assertEquals(emptyList(), world.java.own)
        assertEquals(listOf(MENU_GROUP, MENU_GROUP2), world.java.children(MENU_GROUPS))
        assertEquals(1, world.errors.count { it.startsWith("A plugin failed in the menu of a message") }, "${world.errors}")
    }

    @Test
    fun `a sheet of a plugin opens over the chat and closes with the phone's back button`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.hold(1)
        val row = world.java.own.first { world.java.text(it.id) == "add to 902 second in general" }

        assertTrue(world.press(row.id))
        world.settle(300)
        assertFalse(world.java.has(SHEET), "The plugin closed Phoenix's menu")
        val sheet = world.sheets.single()
        assertEquals(ROOT, sheet.parent, "The sheet hangs above every screen of Phoenix")
        assertEquals(listOf(CHAT, sheet.id), world.java.children(ROOT))
        assertTrue("sheet of the plugin" in world.textsIn(sheet))

        assertEquals("sheet", world.back())
        assertEquals(emptyList(), world.sheets)
        // What was in Phoenix's menu leaves after the menu slid away
        world.settle(1000)
        assertEquals(emptyList(), world.java.own, "Nothing of the sheet stays")
        assertEquals(listOf(CHAT), world.java.children(ROOT))
        assertEquals(emptyList(), world.java.back, "The button closes what the core says again")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a sheet over the chat leaves after a swipe`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.openSheet()

        world.swipeAway(world.sheets.single().id)
        assertEquals(emptyList(), world.sheets)
        world.settle(1000)
        assertEquals(emptyList(), world.java.own)
        assertEquals(listOf(CHAT), world.java.children(ROOT))
        assertEquals(emptyList(), world.java.back)

        // The next one opens as the first one did
        world.openSheet()
        assertEquals(1, world.sheets.size)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a sheet over the chat leaves when its own code closes it`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.openSheet()

        val close = world.java.own.single { world.java.text(it.id) == "close the sheet" }
        assertTrue(world.press(close.id))
        assertEquals(emptyList(), world.sheets)
        world.settle(1000)
        assertEquals(emptyList(), world.java.own)
        assertEquals(listOf(CHAT), world.java.children(ROOT))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a sheet that fails closes alone, and the next one opens`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(SHEETS_PLUGIN, SECTION_ROW))
        chat(world)
        assertEquals(listOf("the row came"), world.app.toasts, "Duskcord's section waits for Phoenix's settings")

        world.pressMenuRow("open broken")
        world.settle(1000)
        assertEquals(emptyList(), world.sheets)
        assertEquals(emptyList(), world.java.own, "Nothing of the sheet stays")
        assertEquals(listOf(CHAT), world.java.children(ROOT))
        assertEquals(emptyList(), world.java.back)
        val error = world.failures.single()
        assertTrue(error.startsWith("The sheet broken failed and closes: ") && "for the test" in error, error)
        assertEquals(listOf("the row came"), world.app.toasts, "The section is still there")

        world.pressMenuRow("open told")
        assertTrue("a sheet that tells" in world.textsIn(world.sheets.single()))
        assertEquals(1, world.failures.size)
    }

    @Test
    fun `a sheet over the chat tells once that it is gone, after it closed`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(SHEETS_PLUGIN))
        chat(world)
        world.pressMenuRow("open told")
        world.settle(1000)
        assertEquals(1, world.sheets.size)
        assertEquals(listOf("drawn"), world.app.toasts, "The sheet is drawn once, and nothing says that it is gone")

        assertEquals("sheet", world.back())
        world.settle(1000)
        assertEquals(listOf("drawn", "the sheet is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a sheet stays when the chat below it leaves`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.jumptotop"), ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        assertNotNull(world.labelled("Jump to the first message"))
        world.openSheet()

        world.leaveChat()
        world.settle(2000)
        assertEquals(world.sheets.single().id, world.java.own.first { it.kind == "sheet" }.id)
        assertTrue("sheet of the plugin" in world.textsIn(world.sheets.single()))
        assertEquals("sheet", world.back(), "The back button still closes it")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `an open sheet closes for good when plugins have to leave Phoenix's screens`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(SHEETS_PLUGIN, SECTION_ROW))
        chat(world)
        world.pressMenuRow("open told")
        assertEquals(listOf("the row came", "drawn"), world.app.toasts)

        world.screens.failed(IllegalStateException("for the test"))
        world.settle(1000)
        assertEquals(emptyList(), world.java.own)
        assertEquals(listOf(CHAT), world.java.children(ROOT))
        // It would come back out of nowhere with the next page of Duskcord
        assertEquals(listOf("the row came", "drawn", "the sheet is gone"), world.app.toasts)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `an open sheet comes along when Phoenix builds its screens anew`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.openSheet()

        world.core {
            root(0)
            create(ROOT)
            root(ROOT)
        }
        world.settle(1000)
        val sheet = world.sheets.single()
        assertEquals(listOf(sheet.id), world.java.children(ROOT))
        assertEquals("sheet", world.back(), "The back button still closes it")
        world.settle(1000)
        assertEquals(emptyList(), world.java.own, "Nothing of the old screens stays")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `an item that a plugin adds with Duskcord's menus shows in Phoenix's menu`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(ITEM_PLUGIN))
        chat(world)
        world.hold(1)

        val labels = world.ownIn(MENU_GROUPS).mapNotNull { world.java.text(it.id) }
        assertEquals(listOf("Say 902"), labels, "An item that is not for this message stays away")
        assertTrue(world.press(world.java.own.first { world.java.text(it.id) == "Say 902" }.id))
        world.settle(300)

        assertFalse(world.java.has(SHEET), "The menu closes before the item runs")
        assertEquals(listOf("902 second in 100 of 10"), world.app.toasts)
        world.settle(1000)
        assertEquals(emptyList(), world.java.own)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a sheet hangs on a view of Duskcord while one shows`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MENU_PLUGIN))
        chat(world)
        world.hold(1)
        world.showing = true
        val row = world.java.own.first { world.java.text(it.id) == "add to 902 second in general" }
        world.press(row.id)
        world.settle(300)

        assertEquals(emptyList(), world.sheets, "Duskcord's own page shows it, not the chat")
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `Message Logger shows the edits of a message from Phoenix's menu`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf("emirassn.message-logger"))
        chat(world)
        world.hold(1)
        assertEquals(emptyList(), world.java.own, "A message without edits has nothing to show")
        world.closeMenu()

        world.gateway("MESSAGE_UPDATE", said("902", "second, but better", edited = "2027-01-02T00:05:00.000000+00:00"))
        world.hold(1)
        val labels = world.ownIn(MENU_GROUPS).mapNotNull { world.java.text(it.id) }
        assertTrue("Edit history" in labels, "The row of the plugin is in the menu: $labels")
        assertTrue("1 edit saved" in labels)

        val row = assertNotNull(world.java.own.firstOrNull { world.java.text(it.id) == "Edit history" })
        world.press(row.id)
        world.settle(300)
        val texts = world.textsIn(world.sheets.single())
        assertTrue("second" in texts && "second, but better" in texts, "The sheet has both versions: $texts")

        assertEquals("sheet", world.back())
        world.settle(1000)
        assertEquals(emptyList(), world.java.own)
        assertEquals(emptyList(), world.errors)
    }

    /** The user holds the second message and presses the row of a plugin with this text. */
    private fun World.pressMenuRow(text: String) {
        hold(1)
        assertTrue(press(java.own.first { java.text(it.id) == text }.id))
        settle(300)
    }

    /** The user holds the second message and presses the row of [MENU_PLUGIN], which opens a sheet. */
    private fun World.openSheet() {
        hold(1)
        assertTrue(press(java.own.first { java.text(it.id) == "add to 902 second in general" }.id))
        settle(300)
        assertEquals(1, sheets.size)
    }

    private companion object {
        /** A plugin that changes Discord's menu of a message as plugins of the other client do. [body] has the menu as `menu`. */
        fun menuPlugin(id: String, body: String): Pair<Map<*, *>, String> = mapOf(
            "id" to id,
            "name" to id,
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            var finders = duskcord.discord.utils.modules.finders;
            var React = duskcord.react.React;
            var Native = duskcord.react.ReactNative;
            function Sheet() {
                return React.createElement(React.Fragment, null,
                    React.createElement(Native.Text, null, "sheet of the plugin"),
                    React.createElement(Native.Text, {
                        onPress: function () { duskcord.discord.actions.ActionSheetActionCreators.hideActionSheet("test-sheet"); }
                    }, "close the sheet"));
            }
            exports.default = plugin({
                start: function (api) {
                    var path = "modules/messages/native/long_press/LongPressMessageActionSheet.tsx";
                    api.cleanup(finders.getModuleWithImportedPath(path, function (module) {
                        api.cleanup(duskcord.patcher.instead(module, "default", function (args, original) {
                            var menu = original.apply(undefined, args);
                            var message = args[0].message;
                            var channel = args[0].channel;
                            $body
                        }));
                    }));
                }
            });
            return exports;
            })()
        """.trimIndent()

        /** Adds items with the menus of Duskcord's plugin API, without a patch of its own. */
        val ITEM_PLUGIN = mapOf(
            "id" to "test.items",
            "name" to "Items",
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            exports.default = plugin({
                start: function (api) {
                    api.menus.message.add({
                        id: "say",
                        label: function (context) { return "Say " + context.messageId; },
                        onPress: function (context) {
                            duskcord.discord.actions.ToastActionCreators.open({
                                key: "say",
                                content: context.messageId + " " + context.content + " in " + context.channelId + " of " + context.guildId,
                            });
                        },
                    });
                    api.menus.message.add({
                        id: "never",
                        label: "For another message",
                        isVisible: function (context) { return context.messageId === "1"; },
                        onPress: function () {},
                    });
                }
            });
            return exports;
            })()
        """.trimIndent()

        /** Adds two rows: one opens a sheet that fails, the other one a sheet that tells when it is drawn and when it is gone. */
        val SHEETS_PLUGIN = menuPlugin(
            "test.sheets",
            """
            function toast(text) { duskcord.discord.actions.ToastActionCreators.open({ key: text, content: text }); }
            function row(key, Component) {
                return React.createElement(Native.Text, {
                    key: key,
                    onPress: function () {
                        var sheets = duskcord.discord.actions.ActionSheetActionCreators;
                        sheets.hideActionSheet();
                        sheets.openLazy(Promise.resolve({ default: Component }), key);
                    }
                }, "open " + key);
            }
            function Broken() { throw new Error("for the test"); }
            function Told() {
                React.useEffect(function () { toast("drawn"); }, []);
                var Frame = duskcord.discord.design.Design.ActionSheet;
                return React.createElement(Frame, { onDismiss: function () { toast("the sheet is gone"); } },
                    React.createElement(Native.Text, null, "a sheet that tells"));
            }
            return React.cloneElement.apply(React, [menu, undefined].concat(menu.props.children, [row("broken", Broken), row("told", Told)]));
            """,
        )

        /** Adds a row that tells the message, and that opens a sheet. */
        val MENU_PLUGIN = menuPlugin(
            "test.menu",
            """
            var where = channel ? channel.name : "nowhere";
            var row = React.createElement(Native.Text, {
                key: "mine",
                onPress: function () {
                    var sheets = duskcord.discord.actions.ActionSheetActionCreators;
                    sheets.hideActionSheet();
                    sheets.openLazy(Promise.resolve({ default: Sheet }), "test-sheet");
                }
            }, "add to " + message.id + " " + message.content + " in " + where);
            return React.cloneElement.apply(React, [menu, undefined].concat(menu.props.children, [row]));
            """,
        )
    }
}
