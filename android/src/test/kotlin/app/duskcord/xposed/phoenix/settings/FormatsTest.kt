package app.duskcord.xposed.phoenix.settings

import java.time.Instant
import java.util.Locale
import java.util.TimeZone
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class FormatsTest {
    private val zone = TimeZone.getTimeZone("UTC")
    private val time = Instant.parse("2026-12-29T10:15:30Z").toEpochMilli()
    private val day = 24 * 60 * 60 * 1000L

    @Test
    fun `dates have the whole year, as the other client writes them`() {
        for (locale in listOf(Locale.US, Locale.forLanguageTag("tr-TR"), Locale.GERMANY)) {
            val formats = Formats(locale, zone)
            assertTrue("2026" in formats.stamp(time), "$locale ${formats.stamp(time)}")
            val logTime = formats.logTime(time, now = time + day)
            assertTrue("2026" in logTime, "$locale $logTime")
        }
    }

    @Test
    fun `a line of today shows only its time`() {
        val formats = Formats(Locale.US, zone)
        assertEquals(formats.time(time), formats.logTime(time, now = time + 60_000))
        assertFalse("2026" in formats.logTime(time, now = time + 60_000))
    }

    @Test
    fun `a day of the changelog in the language`() {
        assertEquals("December 29, 2026", Formats(Locale.US, zone).day("2026-12-29"))
        assertEquals("29 Aralık 2026", Formats(Locale.forLanguageTag("tr-TR"), zone).day("2026-12-29"))
        assertEquals("someday", Formats(Locale.US, zone).day("someday"))
    }
}
