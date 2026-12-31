// Which props hold colors, and in which shape, comes from Sunbird's crate phoenix_ui_mobile
// (https://github.com/sunbird-tools/sunbird), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2.
// Duskcord distributes it under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.theme

import app.duskcord.xposed.phoenix.ui.PropTable

/** How a prop holds its colors. */
internal enum class ColorShape {
    /** One color. */
    COLOR,

    /** A list of colors, or a record with the list in `colors`. */
    GRADIENT,

    /** A record with its color in `color`, or a list of such records. */
    SHADOW,

    /** A record with colors in `tint` and `fallback`. */
    BLUR,

    /** A list of pieces of a text, each with colors in `color` and `bg`. */
    SPANS,
}

internal class ColorRule(val shape: ColorShape, val use: ColorUse)

/**
 * The props of Phoenix's views that hold colors, by their keys in Phoenix's prop table.
 *
 * Only these change when a theme is on. A size, a place or an angle never does, also when its number is the value of a
 * color.
 */
internal class ColorProps(table: PropTable) {
    private val rules = arrayOfNulls<ColorRule>(table.size)

    /** The keys of the fields that hold a color inside a record, or -1 where Phoenix lacks the name. */
    val colorField = table.keyOrNull("color") ?: -1
    val colorsField = table.keyOrNull("colors") ?: -1
    val tintField = table.keyOrNull("tint") ?: -1
    val fallbackField = table.keyOrNull("fallback") ?: -1
    val bgField = table.keyOrNull("bg") ?: -1

    /**
     * A text and the pieces that show it with colors, and the same for the value of an input. New text without pieces
     * takes the place of the pieces that came before.
     */
    val textKey = table.keyOrNull("text") ?: -1
    val spansKey = table.keyOrNull("spans") ?: -1
    val valueKey = table.keyOrNull("value") ?: -1
    val valueSpansKey = table.keyOrNull("valueSpans") ?: -1

    init {
        fun add(shape: ColorShape, use: ColorUse, vararg names: String) {
            for (name in names) table.keyOrNull(name)?.let { rules[it] = ColorRule(shape, use) }
        }

        add(ColorShape.COLOR, ColorUse.TEXT, "color", "placeholderColor")
        add(ColorShape.COLOR, ColorUse.ICON, "tint", "onTint", "refreshTint")
        add(ColorShape.COLOR, ColorUse.BORDER, "borderColor", "activeBorderColor", "focusBorderColor", "bgBorder")
        add(
            ColorShape.COLOR,
            ColorUse.BACKGROUND,
            "background",
            "activeBackground",
            "bg",
            "scrimColor",
            "navScrimColor",
            "handleColor",
            "track",
        )
        add(ColorShape.COLOR, ColorUse.OTHER, "selectionColor", "elevationColor", "thumbTint", "minTrackTint", "maxTrackTint")

        add(ColorShape.GRADIENT, ColorUse.BACKGROUND, "backgroundGradient", "activeBackgroundGradient")
        add(ColorShape.GRADIENT, ColorUse.TEXT, "textGradient")
        add(ColorShape.SHADOW, ColorUse.OTHER, "shadow", "activeShadow", "textShadow", "bgShadow", "swipeShadow", "scrollFade")
        add(ColorShape.BLUR, ColorUse.BACKGROUND, "blur", "activeBlur")
        add(ColorShape.SPANS, ColorUse.TEXT, "spans", "valueSpans")
    }

    /** How the prop with this key holds colors, or null if it holds none. */
    fun rule(key: Int): ColorRule? = rules.getOrNull(key)

    /** How many props of this Phoenix hold colors. */
    val size: Int get() = rules.count { it != null }
}
