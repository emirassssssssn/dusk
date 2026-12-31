package app.duskcord.xposed.phoenix.style

import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotEquals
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
