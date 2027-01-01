package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.discord.Frames
import app.duskcord.xposed.phoenix.discord.MessagesGuard
import app.duskcord.xposed.phoenix.discord.OutgoingMessages
import app.duskcord.xposed.phoenix.discord.PhoenixMessages
import app.duskcord.xposed.phoenix.discord.RequestArgs
import app.duskcord.xposed.phoenix.wire.HostFrame
import java.nio.file.Files
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertSame
import kotlin.test.assertTrue

/**
 * Plugins and the messages of the user in Phoenix, from the bytes of Phoenix's request to the bytes that leave: the
 * real bundle and its layer in the engine, and the Kotlin side that stands at Phoenix's door, see [PhoenixMessages].
 * No view of Duskcord is on screen, as in a chat.
 */
class EngineMessagesTest {
    private class World(
        ownPlugins: List<Pair<Map<*, *>, String>> = emptyList(),
        withPlugins: Boolean = false,
        turnedOn: List<String> = emptyList(),
        /** Files that the app has before the scripts start, such as the settings of a plugin. */
        files: Map<String, String> = emptyMap(),
    ) {
        val app = FakeApp(withPlugins = withPlugins, ownPlugins = ownPlugins, turnedOn = turnedOn).also { it.files += files }
        val released = ArrayList<ByteArray>()
        val lines = ArrayList<String>()
        private val timers = ArrayList<Pair<Long, () -> Unit>>()
        private val dir = Files.createTempDirectory("engine-messages").toFile()

        /** The dialogs that Android showed: the title, the text and the texts of the buttons. */
        val dialogs = ArrayList<Triple<String, String, List<String>>>()

        /** The button of the next dialog that the user presses, or -1 to close it another way. */
        var press = -1

        val messages = PhoenixMessages(
            info = { lines += it },
            warn = { lines += it },
            clock = { app.now.toLong() },
            release = { released += it },
            later = { ms, work -> timers += ms to work },
            work = { it() },
        )

        init {
            app.answer = { method, args ->
                when (method) {
                    "duskcord.phoenix.discord.want" -> mapOf("result" to messages.wants(args.getOrNull(0) as? Map<*, *>))
                    "duskcord.phoenix.discord.answer" -> {
                        messages.answer((args[0] as Number).toInt(), args.getOrNull(1) as? Map<*, *>)
                        mapOf("result" to null)
                    }

                    "duskcord.phoenix.showing" -> mapOf("result" to false)
                    "duskcord.phoenix.alert" -> {
                        val buttons = (args[2] as List<*>).map { (it as Map<*, *>)["text"] as String }
                        dialogs += Triple(args[0] as String, args[1] as String, buttons)
                        mapOf("result" to press)
                    }

                    else -> null
                }
            }
            messages.start(Frames.names, MessagesGuard(dir, "1.0.0", 1) { null }.also { it.start() }) { method, args ->
                app.session.call(PhoenixMessages.MODULE, method, args)
                true
            }
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            app.settle()
        }

        /** The user sends [text]. Returns the frame of Phoenix's request and whether it waits for the scripts. */
        fun send(text: String, channel: String = "123", flags: Int = 0, nonce: String = "99"): Pair<ByteArray, Boolean> {
            val body = """{"content":${PlainJson.write(text)},"nonce":"$nonce","tts":false,"flags":$flags}"""
            val frame = Frames.request(url = "https://discord.com/api/v9/channels/$channel/messages", body = body)
            val held = messages.call(frame)
            app.settle(100.0)
            return frame to held
        }

        fun edit(text: String, message: String = "456"): Pair<ByteArray, Boolean> {
            val frame = Frames.request(method = "PATCH", url = Frames.SEND + "/" + message, body = """{"content":${PlainJson.write(text)}}""")
            val held = messages.call(frame)
            app.settle(100.0)
            return frame to held
        }

        fun gateway(text: String) {
            messages.event(Frames.names.number("@ws")!!, text.toByteArray())
            app.settle(100.0)
        }

        fun ready() = gateway(
            """{"t":"READY","s":1,"op":0,"d":{"user":{"id":"1","username":"dusk","global_name":"Dusk","discriminator":"0","avatar":null},
               "guilds":[{"id":"10","properties":{"name":"Home"},"member_count":42,"channels":[{"id":"100","type":0,"name":"general"}]}],
               "private_channels":[{"id":"200","type":1}]}}""",
        )

        /** Lets the time of Kotlin's own clocks pass, which wait this long. */
        fun ring(ms: Long) = timers.filter { it.first == ms }.also { timers.removeAll(it.toSet()) }.forEach { it.second() }

        fun text(frame: ByteArray): String =
            (PlainJson.parse(Frames.body(frame)) as Map<*, *>)["content"] as String

        fun flags(frame: ByteArray): Int = ((PlainJson.parse(Frames.body(frame)) as Map<*, *>)["flags"] as Number).toInt()

        fun url(frame: ByteArray) = RequestArgs.read(frame, HostFrame.read(frame)!!, Frames.keys)!!.url

        fun assertHealthy() {
            assertEquals(emptyList(), app.errors, "Something failed")
            assertEquals(emptySet(), app.missing, "JS called a bridge method that the test doesn't know")
            assertEquals(null, app.stoppedFor)
            assertFalse(messages.stopped)
        }
    }

    @Test
    fun `messages don't wait while no plugin looks at them`() = FakeApp.onEngineThread {
        val world = World()

        assertFalse(world.messages.takesCalls)
        val (_, held) = world.send("hello")
        assertFalse(held)
        // The gateway is listened to from the start
        assertTrue(world.messages.takesEvents)
        world.assertHealthy()
    }

    @Test
    fun `a plugin changes a message before Phoenix sends it`() = FakeApp.onEngineThread {
        val world = World(listOf(ROLLER))

        assertTrue(world.messages.takesCalls)
        val (frame, held) = world.send("I got /roll")

        assertTrue(held)
        val out = world.released.single()
        assertEquals("I got rolled 4", world.text(out))
        assertEquals(Frames.SEND, world.url(out))
        // Everything else of the request leaves as it came, the sign-in included
        assertTrue(Frames.contains(out, Frames.secret))
        assertTrue(Frames.contains(frame, Frames.secret))
        world.assertHealthy()
    }

    @Test
    fun `a message that the plugins leave alone leaves as the frame that came`() = FakeApp.onEngineThread {
        val world = World(listOf(ROLLER, EDITOR))

        val (frame, held) = world.send("nothing to do")

        assertTrue(held)
        assertSame(frame, world.released.single())
        world.assertHealthy()
    }

    @Test
    fun `plugins run in a row, each on what the one before made`() = FakeApp.onEngineThread {
        val world = World(listOf(ROLLER, QUIET))
        world.ready()

        world.send("/roll", channel = "200")

        val out = world.released.single()
        assertEquals("rolled 4", world.text(out))
        assertEquals(4096, world.flags(out))
        world.assertHealthy()
    }

    @Test
    fun `a plugin asks the channel store, which knows what the gateway told`() = FakeApp.onEngineThread {
        val world = World(listOf(QUIET))
        world.ready()

        // A channel of a server: nothing changes
        val (frame, _) = world.send("hello", channel = "100")
        assertSame(frame, world.released.single())

        // A chat with one person: the message leaves without a notification
        world.send("hello", channel = "200", nonce = "100")
        assertEquals(4096, world.flags(world.released.last()))
        assertEquals("hello", world.text(world.released.last()))
        world.assertHealthy()
    }

    @Test
    fun `a message that the user made quiet stays quiet, and a plugin sees the word`() = FakeApp.onEngineThread {
        val world = World(listOf(SHOUTER))

        // Phoenix's core took the word off and set the flag
        world.send("hello", flags = 4096)

        val out = world.released.single()
        assertEquals("HELLO", world.text(out))
        assertEquals(4096, world.flags(out))
        // The plugin saw the text as the user typed it
        assertEquals(listOf("saw @silent hello"), world.app.toasts)
        world.assertHealthy()
    }

    @Test
    fun `a plugin changes an edit`() = FakeApp.onEngineThread {
        val world = World(listOf(EDITOR))

        val (_, held) = world.edit("fixed")

        assertTrue(held)
        assertEquals("fixed (edited)", world.text(world.released.single()))
        // A message that is sent is none of this plugin's
        val (_, sent) = world.send("new")
        assertFalse(sent)
        world.assertHealthy()
    }

    @Test
    fun `a plugin asks before a message leaves, and a yes sends it`() = FakeApp.onEngineThread {
        val world = World(listOf(GUARD))
        world.press = 1

        val (frame, held) = world.send("my secret")

        assertTrue(held)
        val (title, text, buttons) = world.dialogs.single()
        assertEquals("Send it?", title)
        assertEquals("It has a secret.", text)
        assertEquals(listOf("Don't send", "Send anyway"), buttons)
        assertSame(frame, world.released.single())
        world.assertHealthy()
    }

    @Test
    fun `a no keeps the message back, and it fails for Phoenix without the sign-in`() = FakeApp.onEngineThread {
        val world = World(listOf(GUARD))
        world.press = 0

        world.send("my secret")
        world.app.settle(1000.0)

        val out = world.released.single()
        assertEquals(RequestArgs.NOWHERE, world.url(out))
        assertFalse(Frames.contains(out, Frames.secret))
        assertFalse(Frames.contains(out, "my secret"))
        world.assertHealthy()
    }

    @Test
    fun `a dialog that the user closes another way keeps the message back too`() = FakeApp.onEngineThread {
        val world = World(listOf(GUARD))
        world.press = -1

        world.send("my secret")
        world.app.settle(1000.0)

        assertEquals(RequestArgs.NOWHERE, world.url(world.released.single()))
        // The next message is asked about again, and a message without a secret is not
        world.press = 1
        val (frame, _) = world.send("fine", nonce = "100")
        assertSame(frame, world.released.last())
        assertEquals(1, world.dialogs.size)
        world.assertHealthy()
    }

    @Test
    fun `a question that Android can't show waits for a view of Duskcord, and the message waits with it`() = FakeApp.onEngineThread {
        val world = World(listOf(GUARD))
        // What the app answers for a dialog that it couldn't show, see `PhoenixMethods`
        world.press = -2

        world.send("my secret")
        world.app.settle(2000.0)
        assertTrue(world.released.isEmpty())

        // Nobody answered in the time that a question gets
        world.ring(OutgoingMessages.ASKING_MS)
        assertEquals(RequestArgs.NOWHERE, world.url(world.released.single()))
        world.assertHealthy()
    }

    @Test
    fun `a plugin that drops a message keeps it back`() = FakeApp.onEngineThread {
        val world = World(listOf(BLOCKER))

        world.send("drop this")
        assertEquals(RequestArgs.NOWHERE, world.url(world.released.single()))

        val (frame, _) = world.send("keep this", nonce = "100")
        assertSame(frame, world.released.last())
        world.assertHealthy()
    }

    @Test
    fun `a plugin that works on a message for a while sends it later`() = FakeApp.onEngineThread {
        val world = World(listOf(SLOW))

        val frame = Frames.request(body = """{"content":"slow","nonce":"99","tts":false,"flags":0}""")
        assertTrue(world.messages.call(frame))
        world.app.settle(100.0)
        assertTrue(world.released.isEmpty())
        // Kotlin's first clock gives way, as the plugin said that it works
        world.ring(OutgoingMessages.ANSWER_MS)
        assertTrue(world.released.isEmpty())

        world.app.settle(2000.0)
        assertEquals("slow, but there", world.text(world.released.single()))
        world.assertHealthy()
    }

    @Test
    fun `a plugin that fails doesn't stand in the way of a message`() = FakeApp.onEngineThread {
        val world = World(listOf(BROKEN))

        val (frame, held) = world.send("boom")

        assertTrue(held)
        assertSame(frame, world.released.single())
        assertTrue(world.app.errors.any { "leaves as it came" in it }, "${world.app.errors}")
    }

    @Test
    fun `a plugin hears of the messages that the gateway tells, and knows the user`() = FakeApp.onEngineThread {
        val world = World(listOf(COUNTER))
        world.ready()

        world.gateway("""{"t":"MESSAGE_CREATE","s":2,"op":0,"d":{"id":"5","channel_id":"100","guild_id":"10","content":"hi","author":{"id":"1","username":"dusk"}}}""")
        world.gateway("""{"t":"MESSAGE_CREATE","s":3,"op":0,"d":{"id":"6","channel_id":"100","guild_id":"10","content":"yo","author":{"id":"2","username":"other"}}}""")
        world.gateway("""{"t":"MESSAGE_DELETE","s":4,"op":0,"d":{"id":"6","channel_id":"100","guild_id":"10"}}""")
        world.gateway("""{"t":"TYPING_START","s":5,"op":0,"d":{"channel_id":"100","user_id":"2"}}""")

        assertEquals(listOf("own 5 in general of Home with 42", "theirs 6 by other", "deleted 6 in 100"), world.app.toasts)
        world.assertHealthy()
    }

    @Test
    fun `Duskcord's own cleaner of links works on a message in Phoenix`() = FakeApp.onEngineThread {
        val world = World(turnedOn = listOf("duskcord.clean-links"))

        world.send("look https://example.com/page?utm_source=x&id=7")
        assertEquals("look https://example.com/page?id=7", world.text(world.released.single()))

        world.edit("and https://example.com/?fbclid=abc")
        assertEquals("and https://example.com/", world.text(world.released.last()))
        world.assertHealthy()
    }

    @Test
    fun `the plugins that Duskcord builds start with the door open, and a plain message passes them`() = FakeApp.onEngineThread {
        val world = World(withPlugins = true)

        // Text Replace has a patch on the function, without rules yet
        assertTrue(world.messages.takesCalls)
        val (frame, held) = world.send("hello there")

        assertTrue(held)
        assertSame(frame, world.released.single())
        assertEquals(emptySet(), world.app.missing)
        assertFalse(world.messages.stopped)
    }

    @Test
    fun `Text Replace, as Duskcord builds it, replaces a word of a message in Phoenix`() = FakeApp.onEngineThread {
        val settings = "/data/files/duskcord/plugins/storage/emirassn.text-replace/storage.json"
        val world = World(withPlugins = true, files = mapOf(settings to """{"rules":[{"from":"brb","to":"be right back"}]}"""))

        world.send("ok brb, wait")

        assertEquals("ok be right back, wait", world.text(world.released.single()))
        assertEquals(emptySet(), world.app.missing)
        assertFalse(world.messages.stopped)
    }

    @Test
    fun `nothing of a message comes into the lines for the log file`() = FakeApp.onEngineThread {
        val world = World(listOf(ROLLER, COUNTER))
        world.ready()

        world.send("private words /roll")
        world.gateway("""{"t":"MESSAGE_CREATE","s":2,"op":0,"d":{"id":"5","channel_id":"100","content":"other words","author":{"id":"2","username":"someone"}}}""")

        val all = world.lines.joinToString("\n")
        for (private in listOf("private words", "rolled", "other words", "someone", "dusk", "Home", "general", Frames.secret)) {
            assertFalse(private in all, private)
        }
        world.assertHealthy()
    }

    private companion object {
        fun plugin(id: String, body: String): Pair<Map<*, *>, String> = mapOf(
            "id" to "test.$id",
            "name" to id,
            "description" to "A plugin of the tests",
            "author" to "Test",
            "version" to "1.0.0",
            "dependencies" to mapOf("duskcord.api" to mapOf("version" to ">=1.1 <2"), "discord" to mapOf("version" to "*")),
        ) to """
            (function () {
            "use strict";
            var exports = {};
            function actions() {
                var filters = duskcord.modules.finders.filters;
                return duskcord.utils.modules.lazy.lazyModule(filters.withProps("sendMessage", "editMessage"));
            }
            function withText(args, text) {
                return [args[0], Object.assign({}, args[1], { content: text })].concat(args.slice(2));
            }
            function toast(text) {
                duskcord.discord.actions.ToastActionCreators.open({ key: "TEST", content: text });
            }
            exports.default = plugin({
                start: function (api) {
                    $body
                }
            });
            return exports;
            })()
        """.trimIndent()

        /** Changes the text of a message, the way Dice Roller does. */
        val ROLLER = plugin(
            "roller",
            """
            api.cleanup(actions().before("sendMessage", function (args) {
                var text = args[1].content;
                return text ? withText(args, text.replace("/roll", "rolled 4")) : args;
            }));
            """,
        )

        /** Sends without a notification in a chat with one person, the way Quiet Messages does. It runs last. */
        val QUIET = plugin(
            "quiet",
            """
            api.cleanup(actions().before("sendMessage", function (args) {
                var channel = duskcord.discord.flux.Stores.ChannelStore.getChannel(args[0]);
                return channel && channel.isPrivate() ? withText(args, "@silent " + args[1].content) : args;
            }, { priority: 1000 }));
            """,
        )

        /** Tells what it saw and makes the text loud, but leaves Discord's word for a quiet message alone. */
        val SHOUTER = plugin(
            "shouter",
            """
            api.cleanup(actions().before("sendMessage", function (args) {
                var text = args[1].content;
                toast("saw " + text);
                return withText(args, text.indexOf("@silent ") === 0 ? "@silent " + text.slice(8).toUpperCase() : text.toUpperCase());
            }));
            """,
        )

        val EDITOR = plugin(
            "editor",
            """
            api.cleanup(actions().before("editMessage", function (args) {
                return [args[0], args[1], Object.assign({}, args[2], { content: args[2].content + " (edited)" })];
            }));
            """,
        )

        /**
         * Asks before a message with a secret leaves, the way Leak Guard does: an alert of Discord's parts inside a
         * component of its own, and a promise that never settles when the user says no.
         */
        val GUARD = plugin(
            "guard",
            """
            var count = 0;
            api.cleanup(actions().instead("sendMessage", function (args, original) {
                var self = this;
                var send = function () { return Reflect.apply(original, self, args); };
                if ((args[1].content || "").indexOf("secret") === -1) return send();

                var React = duskcord.react.React;
                var Design = duskcord.discord.design.Design;
                var h = React.createElement;
                function Warning(props) {
                    return h(Design.AlertModal, {
                        title: "Send it?",
                        content: "It has a secret.",
                        actions: h(React.Fragment, null,
                            h(Design.AlertActionButton, { text: "Don't send", variant: "primary" }),
                            h(Design.AlertActionButton, { text: "Send anyway", variant: "destructive", onPress: props.onSend })
                        ),
                    });
                }
                return new Promise(function (resolve, reject) {
                    duskcord.discord.actions.AlertActionCreators.openAlert(
                        "TEST_GUARD_" + count++,
                        h(Warning, { onSend: function () { send().then(resolve, reject); } })
                    );
                });
            }));
            """,
        )

        val BLOCKER = plugin(
            "blocker",
            """
            api.cleanup(actions().instead("sendMessage", function (args, original) {
                if (args[1].content.indexOf("drop") === 0) return;
                return Reflect.apply(original, this, args);
            }));
            """,
        )

        val SLOW = plugin(
            "slow",
            """
            api.cleanup(actions().instead("sendMessage", function (args, original) {
                var self = this;
                return new Promise(function (resolve) { setTimeout(resolve, 1000); }).then(function () {
                    return Reflect.apply(original, self, withText(args, args[1].content + ", but there"));
                });
            }));
            """,
        )

        val BROKEN = plugin(
            "broken",
            """
            api.cleanup(actions().before("sendMessage", function (args) {
                throw new Error("This plugin is broken");
            }));
            """,
        )

        /** Listens to Discord's actions and asks the stores, the way Message Stats and Keyword Alerts do. */
        val COUNTER = plugin(
            "counter",
            """
            var flux = duskcord.discord.flux;
            api.cleanup(flux.onFluxEventDispatched("MESSAGE_CREATE", function (event) {
                var Stores = flux.Stores;
                var message = event.message;
                var me = Stores.UserStore.getCurrentUser();
                if (me && message.author.id === me.id) {
                    var channel = Stores.ChannelStore.getChannel(event.channelId);
                    var guild = Stores.GuildStore.getGuild(event.guildId);
                    toast("own " + message.id + " in " + channel.name + " of " + guild.name + " with "
                        + Stores.GuildMemberCountStore.getMemberCount(event.guildId));
                } else {
                    toast("theirs " + message.id + " by " + Stores.UserStore.getUser(message.author.id).username);
                }
                return event;
            }));
            api.cleanup(flux.onFluxEventDispatched("MESSAGE_DELETE", function (event) {
                toast("deleted " + event.id + " in " + event.channelId);
                return event;
            }));
            """,
        )
    }
}
