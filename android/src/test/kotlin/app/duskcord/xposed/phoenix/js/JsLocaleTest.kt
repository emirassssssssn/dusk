package app.duskcord.xposed.phoenix.js

import java.util.Locale
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNull

/** The parts of [JsLocale] that need no Android. The rest asks Android's own formats, on the phone. */
class JsLocaleTest {
    private fun skeleton(parts: String, vararg options: Pair<String, Any?>) =
        JsLocale.dateSkeleton(parts, options.toMap().takeIf { it.isNotEmpty() })

    private fun number(value: Double, locale: Locale = Locale.US, vararg options: Pair<String, Any?>) =
        JsLocale.plainNumber(value, locale, options.toMap().takeIf { it.isNotEmpty() })

    @Test
    fun `without options, a date shows what JS shows by default`() {
        assertEquals("yMd", skeleton("date"))
        assertEquals("jms", skeleton("time"))
        assertEquals("yMdjms", skeleton("both"))
    }

    @Test
    fun `asks for the parts that the options name`() {
        assertEquals("MMMMd", skeleton("both", "month" to "long", "day" to "numeric"))
        assertEquals("GyyMMMMMEEEEdd", skeleton("both", "era" to "short", "year" to "2-digit", "month" to "narrow", "weekday" to "long", "day" to "2-digit"))
        assertEquals("GGGGGyMMEEEEE", skeleton("date", "era" to "narrow", "year" to "numeric", "month" to "2-digit", "weekday" to "narrow"))
        assertEquals("GGGGMMMEEE", skeleton("date", "era" to "long", "month" to "short", "weekday" to "short"))
        assertEquals("jjmmss", skeleton("both", "hour" to "2-digit", "minute" to "2-digit", "second" to "2-digit"))
        assertEquals("sSSS", skeleton("both", "second" to "numeric", "fractionalSecondDigits" to 3.0))
        assertEquals("jmszzzz", skeleton("time", "timeZoneName" to "long"))
        assertEquals("yMdz", skeleton("date", "timeZoneName" to "short"))
    }

    @Test
    fun `the clock follows the options, and the language without them`() {
        assertEquals("j", skeleton("both", "hour" to "numeric"))
        assertEquals("h", skeleton("both", "hour" to "numeric", "hour12" to true))
        assertEquals("HHmm", skeleton("both", "hour" to "2-digit", "minute" to "2-digit", "hour12" to false))
        assertEquals("K", skeleton("both", "hour" to "numeric", "hourCycle" to "h11"))
        assertEquals("h", skeleton("both", "hour" to "numeric", "hourCycle" to "h12"))
        assertEquals("H", skeleton("both", "hour" to "numeric", "hourCycle" to "h23"))
        assertEquals("k", skeleton("both", "hour" to "numeric", "hourCycle" to "h24"))
        // `hour12` wins over the cycle, and both apply to a time that shows by default
        assertEquals("H", skeleton("both", "hour" to "numeric", "hourCycle" to "h12", "hour12" to false))
        assertEquals("Hms", skeleton("time", "hour12" to false))
    }

    @Test
    fun `a method for the day keeps the day, and one for the time keeps the time`() {
        // As in JS: a date with an hour shows the day and the hour
        assertEquals("yMdj", skeleton("date", "hour" to "numeric"))
        assertEquals("yjms", skeleton("time", "year" to "numeric"))
        assertEquals("EEE", skeleton("date", "weekday" to "short"))
        assertEquals("m", skeleton("time", "minute" to "numeric"))
    }

    @Test
    fun `writes a number as JS does by default`() {
        assertEquals("1,234.568", number(1234.5678))
        assertEquals("-1,234.5", number(-1234.5))
        assertEquals("0", number(0.0))
        assertEquals("1,000,000", number(1e6))
        assertEquals("0.001", number(0.0005))
        assertEquals("1.234,5", number(1234.5, Locale.GERMANY))
        assertEquals("1.234,5", number(1234.5, Locale.forLanguageTag("tr")))
    }

    @Test
    fun `follows the digits that the options ask for`() {
        assertEquals("3", number(2.5, Locale.US, "maximumFractionDigits" to 0.0))
        assertEquals("1.5", number(1.46, Locale.US, "maximumFractionDigits" to 1.0))
        assertEquals("1.00", number(1.0, Locale.US, "minimumFractionDigits" to 2.0))
        assertEquals("1.23457", number(1.234567, Locale.US, "minimumFractionDigits" to 5.0))
        assertEquals("2.50", number(2.5, Locale.US, "minimumFractionDigits" to 2.0, "maximumFractionDigits" to 2.0))
        // More digits at least than at most: the least wins
        assertEquals("1.000", number(1.0, Locale.US, "minimumFractionDigits" to 3.0, "maximumFractionDigits" to 1.0))
        assertEquals("007", number(7.0, Locale.US, "minimumIntegerDigits" to 3.0))
        assertEquals("1234.568", number(1234.5678, Locale.US, "useGrouping" to false))
    }

    @Test
    fun `writes shares and money`() {
        assertEquals("26%", number(0.256, Locale.US, "style" to "percent"))
        assertEquals("25.6%", number(0.256, Locale.US, "style" to "percent", "maximumFractionDigits" to 1.0))
        assertEquals("$1,234.50", number(1234.5, Locale.US, "style" to "currency", "currency" to "usd"))
        assertEquals("$1,235", number(1234.5, Locale.US, "style" to "currency", "currency" to "USD", "maximumFractionDigits" to 0.0))
    }

    @Test
    fun `leaves what it can't write to the engine`() {
        assertNull(number(1.0, Locale.US, "style" to "currency"), "money without its name")
        assertNull(number(1.0, Locale.US, "style" to "unit", "unit" to "meter"))
    }
}
