package app.duskcord.xposed.phoenix.js

import android.icu.text.Collator
import android.icu.text.CompactDecimalFormat
import android.icu.text.DateFormat
import android.icu.text.DecimalFormat
import android.icu.text.RuleBasedCollator
import android.icu.util.TimeZone
import android.icu.util.ULocale
import java.math.RoundingMode
import java.text.NumberFormat
import java.util.Currency
import java.util.Date
import java.util.Locale

/**
 * Dates, numbers and the order of words in the user's language, for scripts in Discord's Phoenix client.
 *
 * The JS engine that Duskcord brings there knows no languages. In the other client, React Native's engine asks
 * Android for these, and so does this. See `bundle/phoenix/env/locale.ts`, which calls it. Every method returns null
 * for what it can't do, and the script then keeps what its engine writes.
 */
internal object JsLocale {
    private val collators = HashMap<String, Collator>()

    /**
     * Writes the moment [time], in milliseconds since 1970. [parts] is `date`, `time` or `both`, for the three
     * methods of a JS date. [options] are the ones of `Intl.DateTimeFormat`.
     */
    fun formatDate(time: Double, parts: String, language: String?, options: Map<*, *>?): String? = try {
        val locale = locale(language)
        val dateStyle = style(options?.get("dateStyle"))
        val timeStyle = style(options?.get("timeStyle"))
        val format = when {
            dateStyle != null && timeStyle != null -> DateFormat.getDateTimeInstance(dateStyle, timeStyle, locale)
            dateStyle != null -> DateFormat.getDateInstance(dateStyle, locale)
            timeStyle != null -> DateFormat.getTimeInstance(timeStyle, locale)
            else -> DateFormat.getInstanceForSkeleton(dateSkeleton(parts, options), locale)
        }
        (options?.get("timeZone") as? String)?.let { format.timeZone = TimeZone.getTimeZone(it) }
        format.format(Date(time.toLong()))
    } catch (e: Throwable) {
        null
    }

    /** Writes [value] with the options of `Intl.NumberFormat` that Duskcord and plugins use. */
    fun formatNumber(value: Double, language: String?, options: Map<*, *>?): String? = try {
        val significant = options?.get("minimumSignificantDigits") != null || options?.get("maximumSignificantDigits") != null
        when {
            options?.get("notation") == "compact" -> compact(value, language, options)
            // Android's own number format can count the digits that matter, the plain one can't
            significant -> significant(value, language, options)
            (options?.get("notation") ?: "standard") != "standard" -> null
            else -> plainNumber(value, language?.let(Locale::forLanguageTag) ?: Locale.getDefault(), options)
        }
    } catch (e: Throwable) {
        null
    }

    /**
     * A key for [text]: two keys compare like their texts do in the language. [strictness] is the `sensitivity` of
     * `Intl.Collator`, and [numbers] puts `2` before `10`.
     */
    fun collationKey(text: String, language: String?, strictness: String?, numbers: Boolean): String? = try {
        val collator = synchronized(collators) {
            collators.getOrPut("${language.orEmpty()}|${strictness.orEmpty()}|$numbers") { collator(language, strictness, numbers) }
        }
        val key = synchronized(collator) { collator.getCollationKey(text).toByteArray() }
        // Two hex digits per byte, so the texts of the keys compare like their bytes
        buildString(key.size * 2) { for (byte in key) append(HEX[(byte.toInt() shr 4) and 0xF]).append(HEX[byte.toInt() and 0xF]) }
    } catch (e: Throwable) {
        null
    }

    /**
     * The pattern letters that ask Android for the parts of a date, in the order that Android's patterns have them.
     * Without a part in [options], the parts are the ones JS shows by default: the day for `date`, the time for
     * `time`, and both for `both`.
     */
    fun dateSkeleton(parts: String, options: Map<*, *>?): String {
        fun text(name: String) = options?.get(name) as? String
        val date = DATE_PARTS.any { text(it) != null }
        val time = TIME_PARTS.any { text(it) != null } || options?.get("fractionalSecondDigits") != null
        val defaultDate = if (parts == "time") false else if (parts == "date") !date else !date && !time
        val defaultTime = if (parts == "date") false else if (parts == "time") !time else !date && !time

        val out = StringBuilder()
        when (text("era")) {
            "narrow" -> out.append("GGGGG")
            "short" -> out.append("G")
            "long" -> out.append("GGGG")
        }
        when (text("year") ?: if (defaultDate) "numeric" else null) {
            "numeric" -> out.append("y")
            "2-digit" -> out.append("yy")
        }
        when (text("month") ?: if (defaultDate) "numeric" else null) {
            "numeric" -> out.append("M")
            "2-digit" -> out.append("MM")
            "short" -> out.append("MMM")
            "long" -> out.append("MMMM")
            "narrow" -> out.append("MMMMM")
        }
        when (text("weekday")) {
            "narrow" -> out.append("EEEEE")
            "short" -> out.append("EEE")
            "long" -> out.append("EEEE")
        }
        when (text("day") ?: if (defaultDate) "numeric" else null) {
            "numeric" -> out.append("d")
            "2-digit" -> out.append("dd")
        }

        // `j` lets the language choose between the clock of 12 and of 24 hours
        val hour = when {
            options?.get("hour12") == true -> 'h'
            options?.get("hour12") == false -> 'H'
            else -> when (text("hourCycle")) {
                "h11" -> 'K'
                "h12" -> 'h'
                "h23" -> 'H'
                "h24" -> 'k'
                else -> 'j'
            }
        }
        when (text("hour") ?: if (defaultTime) "numeric" else null) {
            "numeric" -> out.append(hour)
            "2-digit" -> out.append(hour).append(hour)
        }
        when (text("minute") ?: if (defaultTime) "numeric" else null) {
            "numeric" -> out.append("m")
            "2-digit" -> out.append("mm")
        }
        when (text("second") ?: if (defaultTime) "numeric" else null) {
            "numeric" -> out.append("s")
            "2-digit" -> out.append("ss")
        }
        (options?.get("fractionalSecondDigits") as? Number)?.toInt()?.coerceIn(1, 3)?.let { repeat(it) { out.append('S') } }
        when (text("timeZoneName")) {
            "short" -> out.append("z")
            "long" -> out.append("zzzz")
        }
        return out.toString()
    }

    /** A number as JS writes it by default: at most 3 digits after the point, with the groups of the language. */
    fun plainNumber(value: Double, locale: Locale, options: Map<*, *>?): String? {
        fun digits(name: String) = (options?.get(name) as? Number)?.toInt()?.coerceIn(0, MAX_DIGITS)
        val style = options?.get("style") as? String ?: "decimal"
        val format = when (style) {
            "decimal" -> NumberFormat.getNumberInstance(locale)
            "percent" -> NumberFormat.getPercentInstance(locale)
            "currency" -> NumberFormat.getCurrencyInstance(locale).also { format ->
                format.currency = Currency.getInstance((options?.get("currency") as? String ?: return null).uppercase())
            }

            else -> return null
        }
        format.roundingMode = RoundingMode.HALF_UP

        val least = digits("minimumFractionDigits")
        val most = digits("maximumFractionDigits")
        if (style != "currency" || least != null || most != null) {
            val defaultMost = if (style == "decimal") 3 else if (style == "percent") 0 else format.maximumFractionDigits
            val defaultLeast = if (style == "currency") format.minimumFractionDigits else 0
            val low = least ?: minOf(defaultLeast, most ?: defaultLeast)
            format.minimumFractionDigits = low
            format.maximumFractionDigits = maxOf(most ?: defaultMost, low)
        }
        digits("minimumIntegerDigits")?.let { format.minimumIntegerDigits = it.coerceAtLeast(1) }
        if (options?.get("useGrouping") == false) format.isGroupingUsed = false
        return format.format(value)
    }

    private fun compact(value: Double, language: String?, options: Map<*, *>?): String? {
        if ((options?.get("style") as? String ?: "decimal") != "decimal") return null
        val style = if (options?.get("compactDisplay") == "long") CompactDecimalFormat.CompactStyle.LONG else CompactDecimalFormat.CompactStyle.SHORT
        return CompactDecimalFormat.getInstance(locale(language), style).format(value)
    }

    private fun significant(value: Double, language: String?, options: Map<*, *>?): String? {
        if ((options?.get("style") as? String ?: "decimal") != "decimal") return null
        val format = android.icu.text.NumberFormat.getNumberInstance(locale(language)) as? DecimalFormat ?: return null
        val least = (options?.get("minimumSignificantDigits") as? Number)?.toInt()?.coerceIn(1, MAX_DIGITS) ?: 1
        val most = (options?.get("maximumSignificantDigits") as? Number)?.toInt()?.coerceIn(1, MAX_DIGITS) ?: MAX_DIGITS
        format.setSignificantDigitsUsed(true)
        format.minimumSignificantDigits = least
        format.maximumSignificantDigits = maxOf(most, least)
        format.roundingMode = android.icu.math.BigDecimal.ROUND_HALF_UP
        if (options?.get("useGrouping") == false) format.isGroupingUsed = false
        return format.format(value)
    }

    private fun collator(language: String?, strictness: String?, numbers: Boolean): Collator {
        val collator = Collator.getInstance(locale(language))
        collator.strength = when (strictness) {
            "base", "case" -> Collator.PRIMARY
            "accent" -> Collator.SECONDARY
            else -> Collator.TERTIARY
        }
        if (collator is RuleBasedCollator) {
            // Tells `a` from `A`, but not `a` from `á`
            if (strictness == "case") collator.isCaseLevel = true
            collator.numericCollation = numbers
        }
        return collator
    }

    private fun locale(language: String?): ULocale = language?.let(ULocale::forLanguageTag) ?: ULocale.getDefault()

    /** `full`, `long`, `medium` or `short`, as Android numbers them. */
    private fun style(value: Any?): Int? = when (value) {
        "full" -> DateFormat.FULL
        "long" -> DateFormat.LONG
        "medium" -> DateFormat.MEDIUM
        "short" -> DateFormat.SHORT
        else -> null
    }

    private const val MAX_DIGITS = 20
    private const val HEX = "0123456789abcdef"
    private val DATE_PARTS = listOf("weekday", "year", "month", "day")
    private val TIME_PARTS = listOf("dayPeriod", "hour", "minute", "second")
}
