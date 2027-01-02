package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.discord.MessageFact
import app.duskcord.xposed.phoenix.discord.MessageFacts
import app.duskcord.xposed.phoenix.settings.FakePageHost
import app.duskcord.xposed.phoenix.style.PhoenixStyles
import app.duskcord.xposed.phoenix.style.StyleRules
import app.duskcord.xposed.phoenix.ui.Prop
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.WireValue
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

/**
 * The Styles page of the real bundle in Phoenix's settings, with the loader's own styles behind it: what the user
 * taps there, and what it changes on a chat that Phoenix draws itself.
 */
class EngineStylesPageTest {
    private class World(sheet: String? = null) {
        val app = FakeApp()
        val phoenix = FakePhoenix(FakePageHost(), app.session)
        val facts = MessageFacts()
        val warnings = ArrayList<String>()
        val styles = PhoenixStyles({}, { warnings += it })

        /** What `styles.state` answers in the place of the loader's styles, if the test says so. */
        var state: Map<String, Any?>? = null

        /** The views of the chat, by their ids, with the props that Phoenix's Java side would show. */
        private val chat = HashMap<Int, HashMap<Int, WireValue>>()

        init {
            app.phoenix = phoenix
            if (sheet != null) {
                app.files[FILE] = """{"format":1,"enabled":true,"sheet":"${sheet.replace("\"", "\\\"").replace("\n", "\\n")}"}"""
            }
            styles.start(phoenix.table, facts = facts)
            app.answer = { method, args ->
                when (method) {
                    "duskcord.phoenix.styles.set" -> {
                        val set = StyleRules.read(args[0])
                        styles.show(set)
                        styles.refresh()?.let(::show)
                        mapOf("result" to set.rules.size)
                    }

                    "duskcord.phoenix.styles.state" -> mapOf("result" to (state ?: styles.state()))
                    "duskcord.phoenix.styles.names" -> mapOf("result" to styles.names())
                    else -> null
                }
            }
            assertTrue(app.start(), "The scripts failed: ${app.errors}")
            app.settle(6000.0)
            draw(chat())
            phoenix.startApp()
            phoenix.openSettings()
            val row = phoenix.rows.first { it != FakePhoenix.SECTION && phoenix.pressable(it, "Stiller") != null }
            phoenix.press(row, "Stiller")
            app.settle(1500.0)
        }

        private fun create(id: Int, kind: String = "view", name: String? = null) = UiOp.Create(
            id,
            kind,
            listOfNotNull(name?.let { Prop(phoenix.key("accessibilityId"), WireValue.Str(it)) }),
        )

        /** A message of the user, one of a bot, one that mentions the user, and the chat box below them. */
        private fun chat(): List<UiOp> = message(OWN, 1100) + message(BOT, 1200) + message(MENTION, 1300) + listOf(
            create(GIFT, name = "composer.gift"),
            create(CHAT_BAR, name = "chat-input-container"),
            UiOp.Children(CHAT_BAR, intArrayOf(GIFT)),
        )

        private fun message(row: Int, id: Long) = listOf(
            create(row, name = "message-row"),
            create(row + AUTHOR, "text", "message.author:$id"),
            create(row + CONTENT, name = "message.content:$id"),
            create(row + LETTERS, "markup"),
            UiOp.Children(row + CONTENT, intArrayOf(row + LETTERS)),
            UiOp.Children(row, intArrayOf(row + AUTHOR, row + CONTENT)),
        )

        /** A batch of Phoenix's core, with what the styles put behind it. */
        fun draw(ops: List<UiOp>) {
            val batch = UiOps.encode(ops)
            show(batch + (styles.restyle(batch, batch.size) ?: ByteArray(0)))
        }

        private fun show(batch: ByteArray) {
            for (op in UiOps.decode(batch).map { it.op }) {
                when (op) {
                    is UiOp.Create -> chat[op.id] = op.props.associateTo(HashMap()) { it.key to it.value }
                    is UiOp.Update -> {
                        val props = chat.getValue(op.id)
                        for (prop in op.props) if (prop.value == WireValue.Null) props.remove(prop.key) else props[prop.key] = prop.value
                    }

                    else -> Unit
                }
            }
        }

        fun prop(view: Int, name: String): WireValue? = chat.getValue(view)[phoenix.key(name)]

        /** What the styles gave the views of the chat, apart from their names. */
        val styled: Set<Int> get() = chat.filterValues { props -> props.keys.any { it != phoenix.key("accessibilityId") } }.keys

        val page: Int get() = phoenix.pages.last()
        val texts: List<String> get() = phoenix.texts(page)

        fun press(text: String) {
            phoenix.press(page, text)
            app.settle(1500.0)
        }

        fun type(field: FakeView, text: String) {
            phoenix.event(field.id, "changeText", WireValue.Str(text))
            app.settle(1500.0)
        }

        /** The field for the rules, which takes more than one line, and the one for the search. */
        val editor: FakeView get() = inputs.first { it.props[phoenix.key("multiline")] == WireValue.Bool(true) }
        val search: FakeView get() = inputs.first { it.props[phoenix.key("multiline")] != WireValue.Bool(true) }
        private val inputs: List<FakeView> get() = phoenix.tree(page).filter { it.kind == "input" }

        /** The text that the page put into the field for the rules. */
        val rules: String
            get() {
                val forced = editor.props[phoenix.key("forceValue")] as WireValue.Obj
                return (forced.fields.first { it.first == phoenix.key("text") }.second as WireValue.Str).value
            }

        fun knowMessages() {
            facts.signedIn(ME)
            facts.put(1100, MessageFact(ME, 56, bot = false, everyone = false, mentions = longArrayOf()))
            facts.put(1200, MessageFact(8, 56, bot = true, everyone = false, mentions = longArrayOf()))
            facts.put(1300, MessageFact(9, 56, bot = false, everyone = false, mentions = longArrayOf(ME)))
        }

        fun assertHealthy() {
            assertFalse(app.session.failed, "The engine stopped: ${app.troubles}")
            assertEquals(emptyList(), app.errors.map { it.take(300) }, "JS reported errors")
            assertEquals(emptyList(), app.alerts)
            assertEquals(emptySet(), app.missing, "JS called methods that the test doesn't know")
            assertEquals(emptyList(), warnings)
        }
    }

    @Test
    fun `the example of the page shows on Phoenix's chat at once`() = FakeApp.onEngineThread {
        val world = World()
        world.knowMessages()
        assertEquals(emptySet(), world.styled)

        world.press("Örnek ekle")

        assertEquals(WireValue.Bool(true), world.prop(GIFT, "hidden"))
        assertNotNull(world.prop(OWN, "background"), "The user's own message has a background")
        assertNotNull(world.prop(BOT + AUTHOR, "color"), "The name of a bot has a color")
        assertEquals(WireValue.color(0xFFF0B232), world.prop(MENTION, "borderColor"), "A mention has the line at its side")
        assertEquals(
            listOf(0, 0, 0, 2),
            (world.prop(MENTION, "borderSides") as WireValue.Arr).items.map { if (it is WireValue.I32) it.value else (it as WireValue.F64).value.toInt() },
        )
        assertEquals(setOf(GIFT, OWN, BOT + AUTHOR, MENTION), world.styled)
        assertTrue("Phoenix'in ekranlarındaki kural: 4" in world.texts, world.texts.toString())
        assertTrue("Şu an stilli öğe: 4" in world.texts, world.texts.toString())

        world.press("Geri al")
        assertEquals(emptySet(), world.styled)
        assertTrue(world.texts.none { it.startsWith("Şu an stilli") })
        world.assertHealthy()
    }

    @Test
    fun `the page tells that messages wait until something tells who wrote them`() = FakeApp.onEngineThread {
        val world = World()
        world.press("Örnek ekle")
        assertEquals(setOf(GIFT), world.styled)
        assertTrue("Şu an stilli öğe: 1" in world.texts, world.texts.toString())
        assertTrue(world.texts.any { it.startsWith("Bazı mesajlar stilini bekliyor") }, world.texts.toString())

        world.knowMessages()
        world.draw(emptyList())
        world.app.settle(1500.0)

        assertEquals(setOf(GIFT, OWN, BOT + AUTHOR, MENTION), world.styled)
        assertTrue("Şu an stilli öğe: 4" in world.texts, world.texts.toString())
        assertTrue(world.texts.none { it.startsWith("Bazı mesajlar") })
        world.assertHealthy()
    }

    @Test
    fun `the user keeps the styles on the page, and they are in the file`() = FakeApp.onEngineThread {
        val world = World()
        world.press("Örnek ekle")
        assertNull(world.app.files[FILE])

        world.press("Kaydet")
        world.press(world.texts.first { it.startsWith("Kaydet (") })

        assertTrue("Stiller kaydedildi" in world.app.toasts, world.app.toasts.toString())
        assertTrue("composer.gift" in world.app.files.getValue(FILE))
        assertTrue("Geri al" !in world.texts)

        // Nothing is left to remind of
        world.phoenix.goBack(1)
        world.app.settle(500.0)
        assertEquals(listOf("Stiller kaydedildi"), world.app.toasts)
        world.assertHealthy()
    }

    @Test
    fun `leaving the page tells that the styles are not kept`() = FakeApp.onEngineThread {
        val world = World()
        world.press("Örnek ekle")

        world.phoenix.goBack(1)
        world.app.settle(500.0)

        assertEquals(1, world.app.toasts.size, world.app.toasts.toString())
        assertTrue("Kaydet'e dokun" in world.app.toasts.single(), world.app.toasts.single())
        // They show until the next start
        assertEquals(WireValue.Bool(true), world.prop(GIFT, "hidden"))
        world.assertHealthy()
    }

    @Test
    fun `the user picks a part of Phoenix's screens from their names`() = FakeApp.onEngineThread {
        val world = World()
        world.press("Öğe seç")

        assertTrue(listOf("chat-input-container", "composer.gift", "message-row", "message.author:…").all { it in world.texts }, world.texts.toString())
        assertTrue("Tür: text" in world.texts)

        world.type(world.search, "gift")
        assertTrue("composer.gift" in world.texts)
        assertFalse("message-row" in world.texts)
        world.type(world.search, "nothing of that name")
        assertTrue("Öğe bulunamadı." in world.texts, world.texts.toString())
        world.type(world.search, "gift comp")

        world.press("composer.gift")

        assertEquals(setOf(GIFT), world.styled)
        assertEquals(WireValue.F64(2.0), world.prop(GIFT, "borderWidth"))
        assertEquals(WireValue.color(0xFFF23F43), world.prop(GIFT, "borderColor"))
        assertFalse("composer.gift" in world.texts, "The list closes")
        assertTrue("""[accessibilityId="composer.gift"] {""" in world.rules, world.rules)
        assertEquals(1, world.app.toasts.size)
        world.assertHealthy()
    }

    @Test
    fun `a name with the id of a message takes that part of every message`() = FakeApp.onEngineThread {
        val world = World()
        world.press("Öğe seç")
        world.press("message.author:…")

        assertEquals(setOf(OWN + AUTHOR, BOT + AUTHOR, MENTION + AUTHOR), world.styled)
        assertEquals(WireValue.color(0xFFF23F43), world.prop(OWN + AUTHOR, "color"))
        world.assertHealthy()
    }

    @Test
    fun `rules that the user types show on Phoenix's chat`() = FakeApp.onEngineThread {
        val world = World()
        world.knowMessages()

        world.type(world.editor, "message:not(:self) { color: #112233 }\n[accessibilityId=\"chat-input-container\"] { border-radius: 4 }")

        assertEquals(setOf(BOT + LETTERS, MENTION + LETTERS, CHAT_BAR), world.styled)
        assertEquals(WireValue.color(0xFF112233), world.prop(BOT + LETTERS, "color"))
        assertEquals(WireValue.F64(4.0), world.prop(CHAT_BAR, "radius"))
        world.assertHealthy()
    }

    @Test
    fun `the page names what Phoenix has no place for`() = FakeApp.onEngineThread {
        val world = World("message:mentioned { link-color: red }\nAvatar { opacity: 0.5 }\n[accessibilityId=\"composer.gift\"] { opacity: 0.5 }")

        assertEquals(setOf(GIFT), world.styled, "Kept rules show from the start")
        assertTrue("Phoenix'in ekranlarındaki kural: 1, dışarıda kalan: 1" in world.texts, world.texts.toString())
        assertTrue(world.texts.any { it.startsWith("Phoenix'te mesajdaki bağlantı renginin") }, world.texts.toString())
        assertTrue(world.texts.any { it.startsWith("Bir bileşenin ya da bir özelliğin adını") }, world.texts.toString())
        world.assertHealthy()
    }

    @Test
    fun `the page tells that the app keeps rules off after a crash, and that styles stopped`() = FakeApp.onEngineThread {
        val world = World("[accessibilityId=\"composer.gift\"] { opacity: 0.5 }")

        world.state = mapOf("on" to true, "rules" to 0, "views" to 0, "waiting" to false, "off" to true)
        world.app.settle(1500.0)
        assertTrue(world.texts.any { it.startsWith("Bu kurallar yeniyken Phoenix çökerek kapandı") }, world.texts.toString())

        world.state = mapOf("on" to false, "rules" to 1, "views" to 0, "waiting" to false, "off" to false)
        world.app.settle(1500.0)
        assertTrue(world.texts.any { it.startsWith("Stiller bir sonraki açılışa kadar") }, world.texts.toString())
        assertFalse("Phoenix'in ekranlarına bağlı" in world.texts)
        world.assertHealthy()
    }

    private companion object {
        const val FILE = "/data/files/duskcord/styles.json"
        const val ME = 7L

        /** The rows of three messages. The parts of each have the numbers behind it. */
        const val OWN = 200
        const val BOT = 220
        const val MENTION = 260
        const val AUTHOR = 1
        const val CONTENT = 2
        const val LETTERS = 3
        const val GIFT = 240
        const val CHAT_BAR = 241
    }
}
