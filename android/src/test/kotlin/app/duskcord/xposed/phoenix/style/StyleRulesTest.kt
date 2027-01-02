package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.discord.MessageFact
import app.duskcord.xposed.phoenix.discord.MessageFacts
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
import kotlin.test.assertNull
import kotlin.test.assertSame
import kotlin.test.assertTrue

class StyleRulesTest {
    private fun compound(vararg fields: Pair<String, Any?>): Map<String, Any?> = mapOf(*fields)

    private fun rule(compounds: List<Any?> = listOf(compound()), box: Any? = mapOf("hidden" to true)): Map<String, Any?> =
        mapOf("compounds" to compounds, "box" to box)

    private fun read(vararg rules: Any?) = StyleRules.read(mapOf("rules" to rules.toList()))

    @Test
    fun `reads the rules that the bundle hands over`() {
        val set = read(
            mapOf(
                "compounds" to listOf(
                    compound("kinds" to listOf("view", "stack"), "names" to listOf(mapOf("operator" to "^=", "value" to "composer", "ignoreCase" to true))),
                    compound("child" to true, "not" to listOf(compound("kinds" to listOf("text")))),
                ),
                "box" to mapOf("hidden" to true),
                "text" to mapOf("fontSize" to 12.0),
                "image" to mapOf("tint" to 1),
            ),
        )

        val rule = set.rules.single()
        assertFalse(rule.alone)
        assertEquals(setOf("view", "stack"), rule.compounds[0].kinds)
        assertFalse(rule.compounds[0].child)
        assertTrue(rule.compounds[0].holds("stack", "Composer.gift"))
        assertFalse(rule.compounds[0].holds("text", "composer.gift"))
        assertTrue(rule.compounds[1].child)
        assertTrue(rule.compounds[1].holds("view", null))
        assertFalse(rule.compounds[1].holds("text", null))
        assertEquals(mapOf<String, Any?>("hidden" to true), rule.box)
        assertEquals(mapOf<String, Any?>("fontSize" to 12.0), rule.text)
        assertEquals(mapOf<String, Any?>("tint" to 1), rule.image)
    }

    private fun asking(message: Any?) = rule(compounds = listOf(compound("message" to message)))

    @Test
    fun `reads what a rule asks about a message`() {
        val set = read(
            asking(
                mapOf(
                    "flags" to listOf("self", "bot"),
                    "attributes" to listOf(
                        mapOf("key" to "author", "operator" to "=", "value" to "7", "me" to false, "ignoreCase" to false),
                        mapOf("key" to "guild"),
                    ),
                    "not" to listOf(mapOf("flags" to listOf("mentioned"))),
                ),
            ),
            asking(mapOf("attributes" to listOf(mapOf("key" to "channel", "operator" to "^=", "value" to "5")))),
            // A test that asks nothing is one too
            asking(mapOf<String, Any?>()),
        )

        val test = set.rules[0].compounds.single().message!!
        assertEquals(setOf("self", "bot"), test.flags)
        assertEquals(listOf("author", "guild"), test.attributes.map { it.key })
        assertEquals("=", test.attributes[0].operator)
        assertEquals("7", test.attributes[0].value)
        assertNull(test.attributes[1].operator)
        assertEquals(setOf("mentioned"), test.not.single().flags)
        assertTrue(test.asksMe)
        assertTrue(test.asksGuild)

        val channel = set.rules[1].compounds.single().message!!
        assertFalse(channel.asksMe)
        assertFalse(channel.asksGuild)
        assertEquals(3, set.rules.size)
        // A rule without the question has none
        assertNull(read(rule()).rules.single().compounds.single().message)
    }

    @Test
    fun `a rule that asks something else about a message is left out`() {
        fun deep(levels: Int): Map<String, Any?> =
            if (levels == 0) mapOf("flags" to listOf("self")) else mapOf("not" to listOf(deep(levels - 1)))

        val set = read(
            asking("self"),
            asking(listOf("self")),
            asking(mapOf("flags" to listOf("admin"))),
            asking(mapOf("flags" to listOf(1))),
            asking(mapOf("flags" to List(9) { "self" })),
            asking(mapOf("attributes" to listOf(mapOf("key" to "content", "operator" to "*=", "value" to "x")))),
            asking(mapOf("attributes" to listOf(mapOf("key" to "author", "operator" to "!=", "value" to "7")))),
            asking(mapOf("attributes" to listOf(mapOf("key" to "author", "operator" to "=", "value" to 7)))),
            asking(mapOf("attributes" to listOf(mapOf("key" to "author", "operator" to "=", "value" to "7".repeat(201))))),
            asking(mapOf("attributes" to listOf("author"))),
            asking(mapOf("not" to listOf("self"))),
            asking(deep(5)),
            asking(deep(4)),
        )

        assertEquals(1, set.rules.size, "Only the last one, which is as deep as a test may be")
    }

    @Test
    fun `rules that ask other things about a message are other rules`() {
        val own = read(asking(mapOf("flags" to listOf("self"))))
        val bots = read(asking(mapOf("flags" to listOf("bot"))))
        val all = read(rule())

        assertNotEquals(own.signature, bots.signature)
        assertNotEquals(own.signature, all.signature)
        assertEquals(own.signature, read(asking(mapOf("flags" to listOf("self")))).signature)
    }

    @Test
    fun `the ids of a message are asked as CSS asks an attribute`() {
        val facts = MessageFacts()
        facts.place(56, 400)
        facts.place(66, 0)
        val fact = MessageFact(author = 1234, channel = 56, bot = false, everyone = false, mentions = LongArray(0))
        val private = MessageFact(author = 1234, channel = 66, bot = false, everyone = false, mentions = LongArray(0))
        val unknown = MessageFact(author = 1234, channel = 77, bot = false, everyone = false, mentions = LongArray(0))
        fun holds(key: String, operator: String?, value: String = "", me: Boolean = false, on: MessageFact = fact) =
            FactTest(key, operator, value, me, ignoreCase = false).holds(on, facts)

        assertTrue(holds("author", "=", "1234"))
        assertFalse(holds("author", "=", "123"))
        assertTrue(holds("author", "^=", "12"))
        assertFalse(holds("author", "^=", "34"))
        assertTrue(holds("author", "$=", "34"))
        assertTrue(holds("author", "*=", "23"))
        assertTrue(holds("author", "~=", "1234"))
        assertFalse(holds("author", "~=", "12"))
        // As in CSS, an empty text finds nothing with these
        for (operator in listOf("^=", "$=", "*=", "~=")) assertFalse(holds("author", operator, ""))
        assertFalse(holds("author", "?", "1234"))
        assertFalse(holds("content", "=", "1234"))

        // Without an operator the message only has to have the id
        assertTrue(holds("author", null))
        assertTrue(holds("channel", null))
        assertTrue(holds("guild", null))
        assertTrue(holds("guild", "=", "400"))
        assertFalse(holds("guild", null, on = private), "A private chat is in no server")
        assertFalse(holds("guild", null, on = unknown), "Nothing told the server of this channel")

        // The user who is signed in
        assertFalse(holds("author", "=", me = true), "Nobody is known to be signed in")
        facts.signedIn(1234)
        assertTrue(holds("author", "=", me = true))
        assertTrue(holds("author", "=", "ignored", me = true))
        facts.signedIn(99)
        assertFalse(holds("author", "=", me = true))
    }

    @Test
    fun `no rules for what is no list of rules`() {
        assertSame(StyleSet.NONE, StyleRules.read(null))
        assertSame(StyleSet.NONE, StyleRules.read("rules"))
        assertSame(StyleSet.NONE, StyleRules.read(mapOf("rules" to "all")))
        assertSame(StyleSet.NONE, read())
        assertEquals("", StyleSet.NONE.signature)
    }

    @Test
    fun `a rule in another form is left out, and the others stay`() {
        val set = read(
            rule(),
            "a rule",
            rule(compounds = emptyList()),
            rule(compounds = List(13) { compound() }),
            rule(compounds = listOf("view")),
            rule(compounds = listOf(compound("kinds" to "view"))),
            rule(compounds = listOf(compound("kinds" to listOf(1)))),
            rule(compounds = listOf(compound("names" to listOf(mapOf("operator" to "!=", "value" to "x"))))),
            rule(compounds = listOf(compound("names" to listOf(mapOf("operator" to "=", "value" to 5))))),
            rule(compounds = listOf(compound("names" to listOf(mapOf("operator" to "=", "value" to "x".repeat(201)))))),
            rule(compounds = listOf(compound("not" to listOf("x")))),
            rule(box = "hidden"),
            rule(box = emptyMap<String, Any?>()),
            rule(box = mapOf("hidden" to null)),
            rule(box = mapOf("opacity" to Double.NaN)),
            rule(compounds = listOf(compound("names" to listOf(mapOf("value" to ""))))),
        )

        // The first one, and the last, which only asks for a name
        assertEquals(2, set.rules.size)
    }

    @Test
    fun `takes no more rules than the style language has`() {
        val set = StyleRules.read(mapOf("rules" to List(StyleRules.MAX_RULES + 50) { rule() }))

        assertEquals(StyleRules.MAX_RULES, set.rules.size)
    }

    @Test
    fun `the tests on a name work as in CSS`() {
        fun holds(operator: String?, value: String, name: String?, ignoreCase: Boolean = false) = NameTest(operator, value, ignoreCase).holds(name)

        assertTrue(holds(null, "", "composer"))
        assertFalse(holds(null, "", null))
        assertTrue(holds("=", "composer", "composer"))
        assertFalse(holds("=", "composer", "Composer"))
        assertTrue(holds("=", "composer", "Composer", ignoreCase = true))
        assertFalse(holds("=", "composer", null))
        assertTrue(holds("^=", "settings.row.", "settings.row.logout"))
        assertFalse(holds("^=", "row", "settings.row.logout"))
        assertTrue(holds("$=", ".logout", "settings.row.logout"))
        assertTrue(holds("*=", "row", "settings.row.logout"))
        assertTrue(holds("~=", "two", "one two three"))
        assertFalse(holds("~=", "tw", "one two three"))
        // An empty text finds nothing with these
        assertFalse(holds("^=", "", "composer"))
        assertFalse(holds("$=", "", "composer"))
        assertFalse(holds("*=", "", "composer"))
        assertFalse(holds("~=", "", "composer"))
        assertFalse(holds("?", "composer", "composer"))
    }

    @Test
    fun `the same rules have the same signature, and other rules another one`() {
        val one = read(rule(box = mapOf("hidden" to true, "opacity" to 1)))
        // The same rule as JS could hand it over on another start
        val same = read(rule(box = linkedMapOf<String, Any?>("opacity" to 1.0, "hidden" to true)))
        val other = read(rule(box = mapOf("hidden" to true, "opacity" to 0.5)))
        val more = read(rule(box = mapOf("hidden" to true, "opacity" to 1)), rule())

        assertTrue(Regex("[0-9a-f]{16}").matches(one.signature))
        assertEquals(one.signature, same.signature)
        assertNotEquals(one.signature, other.signature)
        assertNotEquals(one.signature, more.signature)
    }

    @Test
    fun `a rule that is left out doesn't change the signature`() {
        assertEquals(read(rule()).signature, read("no rule", rule(), rule(box = "x")).signature)
    }
}
