package app.duskcord.xposed.phoenix.settings

import app.duskcord.plugins.PluginError
import app.duskcord.plugins.PluginFlags
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.ui.Icons
import app.duskcord.xposed.tweaks.plugins.internal.InternalPluginFlags
import java.text.Collator
import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** What the pages in Phoenix take from the other client, with the cases of its tests where it has them. */
class PageHelpersTest {
    @Test
    fun `gives the icon of Phoenix for the icon of a plugin`() {
        val known = setOf("ic_mana_puzzle_piece", "ic_mana_boost_tier1", "ic_mana_at", "ic_mana_staff_badge")
        assertEquals("res://ic_mana_puzzle_piece", phoenixIconOf("PuzzlePieceIcon", known))
        assertEquals("res://ic_mana_boost_tier1", phoenixIconOf("BoostTier1Icon", known))
        assertEquals("res://ic_mana_at", phoenixIconOf("AtIcon", known))
        assertEquals("res://ic_mana_staff_badge", phoenixIconOf("StaffBadgeIcon", known))
        // One that Phoenix lacks, and none at all
        assertEquals(Icons.PLUGINS, phoenixIconOf("RocketIcon", known))
        assertEquals(Icons.PLUGINS, phoenixIconOf("Icon", known))
        assertEquals(Icons.PLUGINS, phoenixIconOf(null, known))
    }

    @Test
    fun `reads the names of Phoenix's icons from Discord's assets`() {
        val sizes = "ic_mana_wrench 24 24\nother_image 10 10\n  ic_mana_polls 24 24\n\n"
        val aliases = "drawable ic_mana_paper ic_paper\ncolor ic_mana_red red\ndrawable\n"
        assertEquals(setOf("ic_mana_wrench", "ic_mana_polls", "ic_mana_paper"), iconNamesOf(sizes, aliases))
        assertEquals(emptySet(), iconNamesOf(null, null))
    }

    @Test
    fun `reads the name of a contributor as parsePluginContributor does`() {
        val id1 = "123456789012345678"
        val id2 = "876543210987654321"
        assertEquals("Duskcord", contributorName("  Duskcord  "))
        assertEquals(
            "Jane Doe",
            contributorName(
                """Jane Doe <$id1> <$id2> (https://example.com/jane "Website") (mailto:jane@example.com)""",
            ),
        )
        assertEquals("Jane", contributorName("Jane<$id1>(http://example.com)"))
        val refused = listOf(
            "<$id1>",
            "Jane (https://example.com) <$id1>",
            "Jane <1234>",
            "Jane <jane@example.com>",
            "Jane (javascript:alert(1))",
            "Jane (example.com)",
            "Jane (Doe)",
            """Jane (https://example.com "")""",
            "Jane (https://example.com Website)",
            "Jane <$id1> extra",
            "Jane <$id1",
        )
        for (text in refused) assertNull(contributorName(text), text)
    }

    private fun contributors(count: Int) = if (count == 1) "1 contributor" else "$count contributors"

    @Test
    fun `writes the author and contributors as the byline of the other client`() {
        assertEquals("Ana", authorText("Ana <123456789012345678>", emptyList(), ::contributors))
        assertEquals("Ana, Bo, Cem", authorText("Ana", listOf("Bo", "Cem <123456789012345678>"), ::contributors))
        // An author that doesn't follow the format stays as it is, without contributors
        assertEquals("Ana (Doe)", authorText("Ana (Doe)", listOf("Bo"), ::contributors))
        // Names up to 24 characters, then a count of the rest
        val many = listOf("Alexander", "Bartholomew", "Cassandra", "Dominic")
        assertEquals("Ana, Alexander, Bartholomew, 2 contributors", authorText("Ana", many, ::contributors))
        // A last name that is short enough comes along
        assertEquals(
            "Ana, Alexander, Bartholomew, Cass",
            authorText("Ana", listOf("Alexander", "Bartholomew", "Cass"), ::contributors),
        )
        // A first name that is too long gives the count of all, with the ones whose names couldn't be read
        assertEquals(
            "Ana, 3 contributors",
            authorText("Ana", listOf("A name that is far too long for it", "Bo", "Jane (Doe)"), ::contributors),
        )
        assertEquals("Ana, 1 contributor", authorText("Ana", listOf("Jane (Doe)"), ::contributors))
    }

    @Test
    fun `names the flags in the order of the other client`() {
        val flags = setOf(
            PluginFlags.STARTED_LATE, PluginFlags.PENDING_RELOAD, PluginFlags.REQUIRED_BY_USER, PluginFlags.ENABLED,
        )
        assertEquals(
            listOf("Enabled", "RequiredByUser", "PendingReload", "StartedLate", "PendingUpdate", "Failed"),
            flagNames(flags, pendingUpdate = true, failed = true),
        )
        assertEquals(emptyList(), flagNames(emptySet(), pendingUpdate = false, failed = false))
        assertEquals(
            listOf("Internal", "Essential", "API"),
            internalFlagNames(
                setOf(InternalPluginFlags.API, InternalPluginFlags.ESSENTIAL, InternalPluginFlags.INTERNAL),
            ),
        )
        assertEquals(emptyList(), internalFlagNames(setOf(InternalPluginFlags.ENABLED_BY_DEFAULT)))
    }

    @Test
    fun `writes errors and repositories as the other client does`() {
        assertEquals("[load-failed] Broken\n  at a", formatPluginError(PluginError("load-failed", "Broken", "  at a")))
        assertEquals("[load-failed] Broken", formatPluginError(PluginError("load-failed", "Broken", "")))
        assertEquals("[load-failed] Broken", formatPluginError(PluginError("load-failed", "Broken")))
        assertEquals("Plugins (https://example.com/repo)", formatRepository("https://example.com/repo", "Plugins"))
        assertEquals("https://example.com/repo", formatRepository("https://example.com/repo", null))
        assertEquals("https://example.com/repo", formatRepository("https://example.com/repo", ""))
    }

    private val lines = (0 until 5).map { PhoenixLog.Line(0L, PhoenixLog.Level.INFO, "line $it") }

    @Test
    fun `copies the console as copyText does`() {
        val all = copyLines(lines)
        assertEquals(lines.joinToString("") { it.format() }, all.text)
        assertEquals(5, all.count)
        assertFalse(all.cut)

        val newest = copyLines(lines, lines.last().format().length + 5)
        assertEquals(lines.last().format(), newest.text)
        assertEquals(1, newest.count)
        assertTrue(newest.cut)

        // One line even when it is too long
        assertEquals(1, copyLines(lines.take(1), 3).count)
        assertEquals(CopiedLines("", 0, cut = false), copyLines(emptyList()))
    }

    @Test
    fun `copies the end of a log file`() {
        assertEquals("short" to false, copiedLogText("short"))
        assertEquals("cdef" to true, copiedLogText("abcdef", 4))
        // The file itself starts with its end
        assertEquals("... (cut) rest" to true, copiedLogText("... (cut) rest"))
    }

    @Test
    fun `filters and sorts plugins as the other client does`() {
        val plugins = listOf(
            pluginView("b", "beta", enabled = false),
            pluginView("a", "Alpha", enabled = true),
            pluginView("e", "Assets API", enabled = true, essential = true, internal = true),
            pluginView("c", "Çay", enabled = true, errors = listOf("[x] y")),
        )
        val collator = Collator.getInstance(Locale.ENGLISH)
        fun shown(filter: PluginFilter) = plugins.shownBy(filter, collator) { it.name }.map { it.id }

        // By default, the plugins that can be turned off, by name
        assertEquals(listOf("a", "b", "c"), shown(PluginFilter()))
        assertEquals(listOf("a", "e", "b", "c"), shown(PluginFilter(kinds = emptySet())))
        assertEquals(listOf("c", "b", "e", "a"), shown(PluginFilter(kinds = emptySet(), reverse = true)))
        assertEquals(
            listOf("a", "e", "c", "b"),
            shown(PluginFilter(kinds = emptySet(), sort = PluginSort.ENABLED_FIRST)),
        )
        // All of the filters, or any of them
        val enabledWithErrors = setOf(PluginFilterKind.ENABLED, PluginFilterKind.HAS_ERRORS)
        assertEquals(listOf("c"), shown(PluginFilter(kinds = enabledWithErrors)))
        assertEquals(listOf("a", "e", "c"), shown(PluginFilter(kinds = enabledWithErrors, matchAll = false)))
        assertEquals(listOf("e"), shown(PluginFilter(kinds = setOf(PluginFilterKind.INTERNAL))))
        assertEquals(listOf("b"), shown(PluginFilter(kinds = setOf(PluginFilterKind.DISABLED))))
    }

    @Test
    fun `sizes and names of log files are as the console writes them`() {
        assertEquals(
            listOf("0 B", "1023 B", "1 KB", "49 KB", "1.0 MB", "10.0 MB"),
            listOf(0L, 1023L, 1024L, 50_000L, 1_048_576L, 10_485_760L).map(::formatSize),
        )
        assertEquals("2026-12-25 23:10:41", describeFileName("duskcord-20261225-231041-42.log"))
        assertEquals("2026-12-25 23:10:41 (3)", describeFileName("duskcord-20261225-231041-42-3.log"))
        assertEquals("notes.txt", describeFileName("notes.txt"))
        assertEquals("abc", cutEnd("abc", 3))
        assertEquals("ab\n[cut]", cutEnd("abc", 2))
    }
}
