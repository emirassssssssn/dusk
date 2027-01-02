package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/** What plugins put on the messages of Phoenix's chat: a color behind one, a line at its side, a word and an icon. */
internal class EngineMarksTest : ScreenTest() {
    /** A chat with three messages on screen that Phoenix loaded. */
    private fun chat(world: World) {
        world.ready()
        world.chat()
        world.load("100", said("901", "first"), said("902", "second"), said("903", "third"))
        world.rows("901", "902", "903")
        world.onInject = { event ->
            if (event.node == SHEET && world.table.name(event.event) == "dismiss") world.soon { world.closeMenu() }
        }
    }

    private fun World.deleted(id: String) = gateway("MESSAGE_DELETE", """{"id":"$id","channel_id":"100","guild_id":"10"}""")

    private fun World.background(index: Int) = number(java.prop(rowOf(index), "background"))

    /** The color of the line at the left side of a row, or null without one. */
    private fun World.edge(index: Int): Long? {
        val sides = (java.prop(rowOf(index), "borderSides") as? WireValue.Arr)?.items?.map(::number) ?: return null
        assertEquals(listOf<Long?>(0, 0, 0), sides.take(3), "Only the left side has a line")
        assertTrue(sides[3]!! > 0)
        return number(java.prop(rowOf(index), "borderColor"))
    }

    private fun number(value: WireValue?): Long? = when (value) {
        is WireValue.I32 -> value.value.toLong()
        is WireValue.I64 -> value.value
        is WireValue.F64 -> value.value.toLong()
        else -> null
    }

    /** The words of Duskcord in the row [index], each with the view of the row that it is in. */
    private fun World.placedWords(index: Int) =
        java.tree(rowOf(index)).filter { it.id >= OWN }.mapNotNull { view -> java.text(view.id)?.let { it to view.parent!! - rowOf(index) } }

    private fun World.words(index: Int) = placedWords(index).map { it.first }

    @Test
    fun `a deleted message that Message Logger keeps is red in Phoenix's chat, with a word below it`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf(LOGGER))
        chat(world)
        assertEquals(listOf(null, null, null), (0..2).map { world.background(it) })

        world.deleted("902")
        world.settle(200)

        assertEquals(RED, world.background(1)!! and 0xFFFFFF, "The row of the deleted message is red")
        assertTrue(world.background(1)!! ushr 24 in 1..254, "The chat shows through")
        assertEquals(listOf("(deleted)" to CONTENT), world.placedWords(1))
        assertEquals(listOf(rowOf(1) + TEXT), world.java.children(rowOf(1) + CONTENT).filter { it < OWN }, "Phoenix's own text stays")
        assertEquals(rowOf(1) + TEXT, world.java.children(rowOf(1) + CONTENT).first(), "The word is below the text")
        assertEquals(listOf(null, null), listOf(world.background(0), world.background(2)), "The others stay as they are")
        assertEquals(emptyList(), world.words(0) + world.words(2))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a row of a kept message that comes back is red at once`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf(LOGGER))
        chat(world)
        world.deleted("903")
        world.settle(200)
        assertNotNull(world.background(2))

        // The user scrolls away and back
        world.rowLeaves(2)
        world.settle(1000)
        assertEquals(emptyList(), world.java.own, "The word leaves with its row")
        world.moreRows("901", "902", "903")
        assertNotNull(world.background(2), "The color comes with the row")
        assertEquals(listOf("(deleted)"), world.words(2))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a kept message leaves the chat when the user removes it in the menu`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf(LOGGER))
        chat(world)
        world.deleted("902")
        world.settle(200)

        world.hold(1)
        val remove = world.ownIn(MENU_GROUPS).first { world.java.text(it.id) == "Remove from chat" }
        assertTrue(world.press(remove.id))
        world.settle(300)

        val (kind, data) = world.dispatched.single()
        assertEquals("MESSAGE_DELETE", kind)
        assertEquals("902", (PlainJson.parse(data) as Map<*, *>)["id"])
        // Phoenix's core takes the row away now, and nothing of Duskcord stays
        world.rowLeaves(1)
        world.settle(1000)
        assertEquals(emptyList(), world.java.own)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `an edited message has no word of its own, as Phoenix shows that itself`() = FakeApp.onEngineThread {
        val world = World(plugins = listOf(LOGGER))
        chat(world)
        world.gateway("MESSAGE_UPDATE", said("901", "first, but better", edited = "2027-01-02T00:05:00.000000+00:00"))
        world.settle(200)

        assertEquals(emptyList(), world.java.own)
        assertEquals(null, world.background(0))
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin marks messages with a color, a line and an icon, and takes it all back when it stops`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MARKER))
        chat(world)

        assertEquals(listOf(null, 0x330000FFL, null), (0..2).map { world.background(it) })
        assertEquals(listOf(null, 0xFF0000FF, null), (0..2).map { world.edge(it) })
        val icon = world.ownIn(rowOf(1) + COLUMN).single { it.kind == "image" }
        val line = world.java.children(rowOf(1) + COLUMN)
        assertEquals(line.indexOf(rowOf(1) + AUTHOR) + 1, line.indexOf(icon.id), "The icon is right after the name")

        // A new message that the plugin marks as well, and one that it doesn't
        world.gateway("MESSAGE_CREATE", said("904", "the second one again"))
        world.moreRows("901", "902", "903", "904")
        world.settle(200)
        assertEquals(0x330000FFL, world.background(3))

        // The plugin turns itself off when it hears this
        world.gateway("MESSAGE_CREATE", said("905", "off"))
        world.settle(1000)
        assertEquals(listOf(null, null, null, null), (0..3).map { world.background(it) })
        assertEquals(listOf(null, null, null, null), (0..3).map { world.edge(it) })
        assertEquals(emptyList(), world.java.own)
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a message that Duskcord learns of later is marked then`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(MARKER))
        world.ready()
        world.chat()
        world.hint("typing", "100")
        world.rows("901", "902")
        assertEquals(listOf(null, null), (0..1).map { world.background(it) })

        world.load("100", said("901", "first"), said("902", "second"))
        assertEquals(listOf(null, 0x330000FFL), (0..1).map { world.background(it) })
        assertEquals(emptyList(), world.errors)
    }

    @Test
    fun `a plugin that fails on a message is told once, and the chat stays as it is`() = FakeApp.onEngineThread {
        val world = World(ownPlugins = listOf(marker("throw new Error('for the test');", "throw new Error('for the test');")))
        chat(world)
        world.settle(500)

        assertEquals(listOf(null, null, null), (0..2).map { world.background(it) })
        assertEquals(emptyList(), world.java.own)
        assertEquals(
            listOf("A plugin failed on the background of a message", "A plugin failed on the content of a message"),
            world.errors.map { it.substringBefore(": Error") },
        )
    }

    /** The pictures that Duskcord put behind the name of the author in the row [index], by what a screen reader says. */
    private fun icons(world: World, index: Int): List<String?> {
        val after = world.java.children(rowOf(index) + COLUMN).dropWhile { it != rowOf(index) + AUTHOR }.drop(1)
        return after.filter { it >= OWN }.flatMap(world.java::tree).filter { it.kind == "image" }.onEach {
            val address = (it.props[world.table.key("uri")] as WireValue.Str).value
            assertTrue(address.startsWith("data:image/png;base64,iVBORw0KGgo"), address.take(60))
        }.map(world::label)
    }

    @Test
    fun `Platform Indicators shows on which device the author of a message is online`() = FakeApp.onEngineThread {
        val world = World(listOf("emirassn.platform-indicators"))
        world.ready()
        world.online("2", "desktop" to "online", "mobile" to "idle")
        world.chat()
        world.hint("typing", "100")
        world.load("100", said("901", "first"), said("902", "mine", author = "1"))
        world.rows("901", "902")
        world.settle()

        assertEquals(listOf<String?>("Desktop (online), Mobile (idle)"), icons(world, 0))
        assertEquals(emptyList(), icons(world, 1), "Nothing told where the user is online")

        world.ownDevices("mobile" to "online")
        world.online("2", "mobile" to "dnd")
        assertEquals(listOf<String?>("Mobile (do not disturb)"), icons(world, 0))
        assertEquals(listOf<String?>("Mobile (online)"), icons(world, 1))

        world.online("2")
        assertEquals(emptyList(), icons(world, 0))
        assertEquals(emptyList(), world.errors)
    }

    private companion object {
        const val LOGGER = "emirassn.message-logger"

        /** The red of Message Logger. */
        const val RED = 0xF23F43L

        /**
         * A plugin that changes what Discord's code answers about a message, as plugins of the other client do.
         * [highlight] and [content] run for each message, with it as `message` and Discord's answer as `answer`.
         */
        fun marker(highlight: String, content: String): Pair<Map<*, *>, String> = mapOf(
            "id" to "test.marker",
            "name" to "Marker",
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            var finders = duskcord.discord.utils.modules.finders;
            exports.default = plugin({
                start: function (api) {
                    var self = this;
                    var instead = duskcord.patcher.instead;
                    var withProps = duskcord.modules.finders.filters.withProps;
                    api.cleanup(
                        duskcord.modules.finders.getModules(withProps("createBackgroundHighlight", "createSwipeActions"), function (module) {
                            api.cleanup(instead(module, "createBackgroundHighlight", function (args, original) {
                                var message = args[0].message;
                                var answer = original.apply(undefined, args);
                                $highlight
                                return answer;
                            }));
                        }, { max: 1 }),
                        finders.getModuleWithImportedPath("modules/messages/native/renderer/createMessageContent.tsx", function (module) {
                            api.cleanup(instead(module, "default", function (args, original) {
                                var message = args[0].message;
                                var answer = original.apply(undefined, args);
                                $content
                                return answer;
                            }));
                        }),
                        duskcord.discord.flux.onFluxEventDispatched("MESSAGE_CREATE", function (event) {
                            if (event.message.content === "off") setTimeout(function () { self.disable(); }, 0);
                            return event;
                        })
                    );
                }
            });
            return exports;
            })()
        """.trimIndent()

        val MARKER = marker(
            highlight = "if (/second/.test(message.content)) return { backgroundColor: 0x330000ff, gutterColor: 0xff0000ff | 0 };",
            content = """
                if (args[0].isFirst && /second/.test(message.content))
                    answer.roleIcon = { source: { uri: "https://cdn.discordapp.com/role-icons/1/a.png" }, size: 18, name: "Phone", alt: "On a phone" };
            """.trimIndent(),
        )
    }
}
