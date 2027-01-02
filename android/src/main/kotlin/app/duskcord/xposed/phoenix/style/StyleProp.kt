package app.duskcord.xposed.phoenix.style

import app.duskcord.xposed.phoenix.wire.WireValue

/**
 * The props that a style may set on a view of Phoenix: its colors, its shape, its size and space, and the look of
 * its text. Never what a view shows, where it leads or what it listens to.
 *
 * Each has the kind of value that Phoenix's own batches give it. A value of another kind is left out, as Phoenix's
 * Java side reads a prop without asking what it holds.
 */
internal enum class StyleProp {
    COLOR,
    NUMBER,
    WHOLE,
    FLAG,
    SIZE,
    INSETS,
    WIDTHS,
    ALIGN,
    FONT;

    /** Whether Phoenix can read [value] for a prop of this kind. */
    fun takes(value: WireValue): Boolean = when (this) {
        COLOR -> (value is WireValue.I32 && value.value >= 0) || (value is WireValue.I64 && value.value in 0..0xFFFF_FFFFL)
        NUMBER -> isNumber(value)
        WHOLE -> value is WireValue.I32 && value.value in 1..1000
        FLAG -> value is WireValue.Bool
        SIZE -> isNumber(value) || (value is WireValue.Str && (value.value == "fill" || SHARE.matches(value.value)))
        // Four sides. A side that the style leaves alone is null, and the view keeps what it has there.
        INSETS -> value is WireValue.Rect ||
            (value is WireValue.Arr && value.items.size == 4 && value.items.all { it is WireValue.Null || isNumber(it) })

        // The borders of four sides, from the top on with the clock. A side that the style leaves alone is null too.
        WIDTHS -> value is WireValue.Arr && value.items.size == 4 && value.items.all { it is WireValue.Null || isWidth(it) }
        ALIGN -> value is WireValue.Str && value.value in ALIGNS
        FONT -> value is WireValue.Str && value.value == "monospace"
    }

    companion object {
        /** No style needs a larger number, and the style language takes none. */
        private const val MAX_NUMBER = 1_000_000.0

        private val SHARE = Regex("""\d{1,3}(\.\d{1,3})?%""")
        private val ALIGNS = setOf("left", "right", "center", "justify", "start", "end")

        private fun isNumber(value: WireValue): Boolean = when (value) {
            is WireValue.I32 -> Math.abs(value.value.toDouble()) <= MAX_NUMBER
            is WireValue.F64 -> value.value.isFinite() && Math.abs(value.value) <= MAX_NUMBER
            else -> false
        }

        private fun isWidth(value: WireValue): Boolean = when (value) {
            is WireValue.I32 -> value.value in 0..MAX_WIDTH
            is WireValue.F64 -> value.value in 0.0..MAX_WIDTH.toDouble()
            else -> false
        }

        /** No border is wider than this. */
        private const val MAX_WIDTH = 1000

        /** For every kind of view. */
        val BOX: Map<String, StyleProp> = mapOf(
            "background" to COLOR,
            "borderColor" to COLOR,
            "borderWidth" to NUMBER,
            "borderSides" to WIDTHS,
            "radius" to NUMBER,
            "radiusTopLeft" to NUMBER,
            "radiusTopRight" to NUMBER,
            "radiusBottomLeft" to NUMBER,
            "radiusBottomRight" to NUMBER,
            "opacity" to NUMBER,
            "hidden" to FLAG,
            "clip" to FLAG,
            "padding" to INSETS,
            "margin" to INSETS,
            "width" to SIZE,
            "height" to SIZE,
            "minWidth" to NUMBER,
            "maxWidth" to NUMBER,
            "minHeight" to NUMBER,
            "maxHeight" to NUMBER,
            "elevation" to NUMBER,
            "rotation" to NUMBER,
            "scaleX" to NUMBER,
            "scaleY" to NUMBER,
            "translateX" to NUMBER,
            "translateY" to NUMBER,
        )

        /** For the kinds that show text, on top of [BOX]. */
        val TEXT: Map<String, StyleProp> = mapOf(
            "color" to COLOR,
            "fontSize" to NUMBER,
            "fontWeight" to WHOLE,
            "lineHeight" to NUMBER,
            "lineHeightExact" to FLAG,
            "letterSpacing" to NUMBER,
            "italic" to FLAG,
            "underline" to FLAG,
            "strike" to FLAG,
            "textAlign" to ALIGN,
            "fontFamily" to FONT,
        )

        /** For pictures, on top of [BOX]. */
        val IMAGE: Map<String, StyleProp> = mapOf("tint" to COLOR)

        /** The kinds of view that show text, and the one that shows a picture. */
        val TEXT_KINDS = setOf("text", "markup", "input")
        const val IMAGE_KIND = "image"

        /** Every prop that a style may set. */
        val ALL: Map<String, StyleProp> = BOX + TEXT + IMAGE
    }
}
