package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.DuskcordJson
import kotlinx.serialization.Serializable
import java.io.File
import java.io.IOException

/**
 * What a color is for. Discord draws many of its colors with the same value, and the use tells them apart when a theme
 * gives them different colors.
 */
internal enum class ColorUse(val key: String) {
    TEXT("text"),
    ICON("icon"),
    BORDER("border"),
    BACKGROUND("background"),
    OTHER("other"),
}

/** Colors to replace, by their value. Never changes, so every thread can read it without waiting. */
internal class ColorMap private constructor(private val sorted: IntArray, private val values: IntArray) {
    val size get() = sorted.size

    /** Where [color] is, or a negative number. */
    fun indexOf(color: Int) = sorted.binarySearch(color)

    fun valueAt(index: Int) = values[index]

    val keys: List<Int> get() = sorted.asList()

    fun toMap(): Map<Int, Int> = sorted.indices.associate { sorted[it] to values[it] }

    companion object {
        val EMPTY = ColorMap(IntArray(0), IntArray(0))

        fun of(pairs: Map<Int, Int>): ColorMap {
            if (pairs.isEmpty()) return EMPTY
            val keys = pairs.keys.toIntArray().apply { sort() }
            return ColorMap(keys, IntArray(keys.size) { pairs.getValue(keys[it]) })
        }
    }
}

/**
 * The colors of one of Discord's own themes, which Phoenix calls its base, and what a theme makes of them. Phoenix draws
 * with the colors of the base, and Duskcord replaces each of them by its value.
 *
 * [stock] are all colors of the base as Discord has them. The lists by use, [any] and [rgb] only hold the ones that the
 * theme changes. [rgb] replaces a color whatever its see-through part is, for the colors Discord makes see-through
 * itself.
 */
internal class BaseColors(
    val name: String,
    stock: Collection<Int>,
    byUse: Map<ColorUse, Map<Int, Int>>,
    any: Map<Int, Int>,
    rgb: Map<Int, Int>,
) {
    private val byUse = Array(ColorUse.entries.size) { ColorMap.of(byUse[ColorUse.entries[it]].orEmpty()) }
    private val any = ColorMap.of(any)
    private val rgb = ColorMap.of(rgb.entries.associate { (from, to) -> (from and RGB) to (to and RGB) })

    /** A color that a theme changes is a color of the base, also if the list of them lacks it. */
    private val stock: IntArray = sorted(stock + any.keys + byUse.values.flatMap { it.keys })
    private val stockRgb: IntArray = sorted(this.stock.map { it and RGB } + rgb.keys.map { it and RGB })

    /** Whether a theme changes any color of this base. */
    val paints: Boolean = this.any.size > 0 || this.rgb.size > 0 || this.byUse.any { it.size > 0 }

    val stockCount get() = stock.size

    /** Whether Discord has [argb] in this base. */
    fun knows(argb: Int) = stock.binarySearch(argb) >= 0

    /** Whether Discord has a color with these red, green and blue parts in this base. */
    fun knowsRgb(rgb: Int) = stockRgb.binarySearch(rgb) >= 0

    /** The color that shows in place of [argb], which is [argb] itself if the theme leaves it alone. */
    fun exact(use: ColorUse, argb: Int): Int {
        val own = byUse[use.ordinal]
        var at = own.indexOf(argb)
        if (at >= 0) return own.valueAt(at)
        at = any.indexOf(argb)
        return if (at >= 0) any.valueAt(at) else argb
    }

    /** The red, green and blue parts that show in place of [rgb]. */
    fun rgb(rgb: Int): Int {
        val at = this.rgb.indexOf(rgb)
        return if (at >= 0) this.rgb.valueAt(at) else rgb
    }

    fun stock(): List<Int> = stock.toList()

    fun colors(use: ColorUse): Map<Int, Int> = byUse[use.ordinal].toMap()

    fun anyColors(): Map<Int, Int> = any.toMap()

    fun rgbColors(): Map<Int, Int> = rgb.toMap()

    private companion object {
        fun sorted(colors: Collection<Int>): IntArray = colors.toSortedSet().toIntArray()
    }
}

private const val RGB = 0x00FFFFFF

/**
 * Replaces colors by their value, for views that show the colors of one base.
 *
 * A screen can hold views of another base, as Discord keeps some places dark in its light theme. So a color that the
 * first base doesn't have is looked up in the other ones.
 */
internal class Palette(private val order: List<BaseColors>) {
    fun paint(use: ColorUse, argb: Int): Int {
        // Nothing shows of a color that is fully see-through. Discord uses it for "no color", whatever the theme is.
        if (argb ushr 24 == 0) return argb

        for (base in order) if (base.knows(argb)) return base.exact(use, argb)

        // Not a color of Discord's themes as it is, but maybe one that Discord made see-through
        val rgb = argb and RGB
        for (base in order) if (base.knowsRgb(rgb)) return (argb and RGB.inv()) or base.rgb(rgb)
        return argb
    }
}

/**
 * Everything Phoenix needs to show a theme: the colors for each base. The bundle makes them, see
 * `bundle/src/themes/phoenix.ts`. Without a theme only Discord's own colors are there, which tell the base.
 */
internal class PhoenixColors(val theme: String?, val bases: List<BaseColors>) {
    /** Whether a theme changes any color. */
    val paints: Boolean = bases.any { it.paints }

    /** Whether there is nothing worth keeping. */
    val isEmpty: Boolean get() = bases.none { it.paints || it.stockCount > 0 }

    /** For each base the colors that only this base has, sorted. They tell which base Phoenix shows. */
    private val marks: List<IntArray> = bases.map { base ->
        base.stock().filter { color -> bases.none { it !== base && it.knows(color) } }.toIntArray()
    }

    private val palettes = arrayOfNulls<Palette>(BASE_NAMES.size + 1)

    fun base(name: String?): BaseColors? = bases.firstOrNull { it.name == name }

    /** Discord's own colors alone, which still tell the base. */
    fun withoutTheme() = PhoenixColors(null, bases.map { BaseColors(it.name, it.stock(), emptyMap(), emptyMap(), emptyMap()) })

    /** Whether only the base at [index] of [bases] has [argb]. */
    fun isMark(index: Int, argb: Int) = marks[index].binarySearch(argb) >= 0

    fun markCount(index: Int) = marks[index].size

    /** The palette for views that show the colors of the base [first]. The same one each time it is asked for. */
    fun palette(first: String?): Palette {
        val index = BASE_NAMES.indexOf(first) + 1
        palettes[index]?.let { return it }
        val palette = Palette(listOfNotNull(base(first)) + bases.filter { it.name != first })
        palettes[index] = palette
        return palette
    }

    companion object {
        /** The names of Discord's themes in its own code. Phoenix shows them as Light, Ash, Dark and Onyx. */
        val BASE_NAMES = listOf("light", "dark", "darker", "midnight")

        /** After [BASE_NAMES], which it needs. */
        val NONE = PhoenixColors(null, emptyList())

        /** The base Phoenix starts with on a phone in dark mode. */
        const val DEFAULT_BASE = "darker"
        const val LIGHT_BASE = "light"

        /** The name of the file that keeps the colors, in Duskcord's folder of files. See [PhoenixColorsFile]. */
        const val FILE_NAME = "phoenix-colors.txt"

        private const val MAX_COLORS = 4096
        private const val MAX_THEME_ID = 200

        /** Reads what the bundle sent. Throws if it isn't a selection of colors. */
        fun parse(selection: String): PhoenixColors {
            val parsed = DuskcordJson.decodeFromString<Selection>(selection)
            require(parsed.format == 1) { "Unknown format ${parsed.format}" }
            val theme = parsed.theme?.take(MAX_THEME_ID)?.filterNot { it.isISOControl() || it.isWhitespace() }

            val bases = BASE_NAMES.mapNotNull { name ->
                val base = parsed.bases[name] ?: return@mapNotNull null
                BaseColors(
                    name = name,
                    stock = base.stock.also { requireSize(it.size) }.map(::argb),
                    byUse = mapOf(
                        ColorUse.TEXT to pairs(base.text, ::argb),
                        ColorUse.ICON to pairs(base.icon, ::argb),
                        ColorUse.BORDER to pairs(base.border, ::argb),
                        ColorUse.BACKGROUND to pairs(base.background, ::argb),
                        ColorUse.OTHER to pairs(base.other, ::argb),
                    ),
                    any = pairs(base.any, ::argb),
                    rgb = pairs(base.rgb, ::rgb),
                )
            }
            return PhoenixColors(theme?.takeIf { it.isNotEmpty() }, bases)
        }

        private fun requireSize(size: Int) = require(size <= MAX_COLORS) { "Too many colors: $size" }

        private fun pairs(colors: Map<String, String>, read: (String) -> Int): Map<Int, Int> {
            requireSize(colors.size)
            return colors.entries.associate { (from, to) -> read(from) to read(to) }
        }

        /** `aarrggbb` as ARGB. */
        internal fun argb(hex: String): Int {
            require(hex.length == 8) { "Not a color: $hex" }
            return hex.toLong(16).toInt()
        }

        /** `rrggbb` as RGB. */
        internal fun rgb(hex: String): Int {
            require(hex.length == 6) { "Not a color: $hex" }
            return hex.toInt(16)
        }
    }
}

/** What the bundle sends. Colors are `aarrggbb`, and those of [Base.rgb] are `rrggbb`. */
@Serializable
private data class Selection(
    val format: Int = 1,
    val theme: String? = null,
    val bases: Map<String, Base> = emptyMap(),
) {
    @Serializable
    data class Base(
        val stock: List<String> = emptyList(),
        val text: Map<String, String> = emptyMap(),
        val icon: Map<String, String> = emptyMap(),
        val border: Map<String, String> = emptyMap(),
        val background: Map<String, String> = emptyMap(),
        val other: Map<String, String> = emptyMap(),
        val any: Map<String, String> = emptyMap(),
        val rgb: Map<String, String> = emptyMap(),
    )
}

/**
 * Keeps the colors for the next start of Phoenix, where they are needed before any script runs.
 *
 * One line per list, as this is read on every start and JSON would take longer.
 */
internal class PhoenixColorsFile(private val file: File) {
    /** Returns no colors if there is no file or it is broken. */
    fun read(): PhoenixColors {
        val lines = try {
            file.readLines()
        } catch (_: IOException) {
            return PhoenixColors.NONE
        }
        if (lines.firstOrNull() != HEADER) return PhoenixColors.NONE

        return try {
            readLines(lines.drop(1))
        } catch (_: RuntimeException) {
            PhoenixColors.NONE
        }
    }

    private fun readLines(lines: List<String>): PhoenixColors {
        var theme: String? = null
        val bases = ArrayList<BaseColors>()

        var name: String? = null
        var stock = emptyList<Int>()
        val byUse = HashMap<ColorUse, Map<Int, Int>>()
        var any = emptyMap<Int, Int>()
        var rgb = emptyMap<Int, Int>()

        fun endBase() {
            name?.let { bases += BaseColors(it, stock, HashMap(byUse), any, rgb) }
            name = null
            stock = emptyList()
            byUse.clear()
            any = emptyMap()
            rgb = emptyMap()
        }

        for (line in lines) {
            val word = line.substringBefore(' ')
            val rest = line.substringAfter(' ', "")
            when (word) {
                "theme" -> theme = rest.takeIf { it.isNotEmpty() }
                "base" -> {
                    endBase()
                    name = rest.takeIf { it in PhoenixColors.BASE_NAMES } ?: throw IllegalArgumentException("Base $rest")
                }

                "stock" -> stock = words(rest).map { it.toLong(16).toInt() }
                "any" -> any = pairs(rest)
                "rgb" -> rgb = pairs(rest)
                else -> {
                    val use = ColorUse.entries.firstOrNull { it.key == word } ?: throw IllegalArgumentException("Line $word")
                    byUse[use] = pairs(rest)
                }
            }
        }
        endBase()
        return PhoenixColors(theme, bases)
    }

    private fun words(text: String) = text.split(' ').filter(String::isNotEmpty)

    private fun pairs(text: String): Map<Int, Int> = words(text).associate { pair ->
        val from = pair.substringBefore('=')
        val to = pair.substringAfter('=', "")
        require(to.isNotEmpty()) { "Not a pair: $pair" }
        from.toLong(16).toInt() to to.toLong(16).toInt()
    }

    /** Does nothing if the file already holds these colors, as the bundle sends them on every start. */
    fun write(colors: PhoenixColors) {
        if (colors.isEmpty) {
            if (file.exists() && !file.delete()) throw IOException("Could not delete $file")
            return
        }

        val text = text(colors)
        val saved = try {
            file.readText()
        } catch (_: IOException) {
            null
        }
        if (saved == text) return

        file.parentFile?.mkdirs()
        val temporary = File("$file.tmp")
        temporary.writeText(text)
        if (!temporary.renameTo(file)) throw IOException("Could not replace $file")
    }

    private fun text(colors: PhoenixColors) = buildString {
        append(HEADER)
        colors.theme?.let { append("\ntheme ").append(it) }
        for (base in colors.bases) {
            append("\nbase ").append(base.name)
            append("\nstock")
            for (color in base.stock()) append(' ').append(hex(color))
            for (use in ColorUse.entries) line(use.key, base.colors(use))
            line("any", base.anyColors())
            line("rgb", base.rgbColors())
        }
    }

    private fun StringBuilder.line(word: String, colors: Map<Int, Int>) {
        if (colors.isEmpty()) return
        append('\n').append(word)
        for ((from, to) in colors) append(' ').append(hex(from)).append('=').append(hex(to))
    }

    private fun hex(color: Int) = color.toUInt().toString(16)

    private companion object {
        const val HEADER = "duskcord-phoenix-colors 1"
    }
}
