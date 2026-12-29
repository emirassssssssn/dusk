// The switch, the card and the buttons of this file come from Sunbird's captured layouts and its builders
// (https://github.com/sunbird-tools/sunbird, crates/ui-mobile/src/templates.json and
// crates/runtime-mobile/src/settings/rows.rs and cards.rs), Copyright (C) 2026 Sunbird contributors, licensed under
// the EUPL-1.2. Duskcord distributes them under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.ui

import app.duskcord.xposed.phoenix.ui.Layouts.Companion.ON_PRESS
import app.duskcord.xposed.phoenix.ui.Layouts.Companion.YES
import app.duskcord.xposed.phoenix.ui.Layouts.Companion.int
import app.duskcord.xposed.phoenix.ui.Layouts.Companion.num
import app.duskcord.xposed.phoenix.ui.Layouts.Companion.rect
import app.duskcord.xposed.phoenix.ui.Layouts.Companion.str
import app.duskcord.xposed.phoenix.wire.WireValue

/** Colors of Phoenix's controls, in its dark theme. [LayoutColors.light] has the light ones where they differ. */
internal object WidgetColors {
    const val BRAND = 0xFF58_65F2L
    const val BRAND_ACTIVE = 0xFF3A_48A3L
    const val ON_BRAND = 0xFFFF_FFFFL
    const val SECONDARY = 0x3397_979FL
    const val SECONDARY_ACTIVE = 0x1F97_979FL
    const val TRACK_ON_BORDER = 0x1F97_979FL
    const val TRACK_OFF = 0x1F00_0000L
    const val TRACK_OFF_BORDER = 0x3397_979FL
    const val KNOB = 0xFFFF_FFFFL
    const val DESTRUCTIVE = 0xFFDA_373CL
    const val DESTRUCTIVE_ACTIVE = 0xFFA1_2D2FL
}

/** How far the knob of a switch moves when it turns on. */
private const val KNOB_TRAVEL = 28.0

/**
 * A row with a switch, like Phoenix's own switches in settings.
 *
 * The whole row and the switch itself take [press], or the switch takes [switchPress] if there is one, like the cards
 * of plugins that open their options. The screen turns the setting and draws the row again, so the switch shows the
 * new state without an animation.
 */
internal fun Layouts.switchRow(
    id: String,
    title: String,
    on: Boolean,
    press: Press?,
    icon: String? = null,
    subtitle: String? = null,
    enabled: Boolean = true,
    switchPress: Press? = null,
): Node {
    val color = if (enabled) LayoutColors.TEXT else LayoutColors.TEXT_MUTED
    val track = switchTrack(on).apply { if (enabled) this.press = switchPress }
    val kids = buildList {
        if (icon != null) add(rowIcon(icon, color))
        add(rowLabels(title, subtitle, color))
        add(node("view", "margin" to rect(18f, 0f, 0f, 0f), "align" to str("stretch"), kids = listOf(track)))
    }
    val label = if (subtitle.isNullOrEmpty()) title else "$title, $subtitle"
    return rowRoot(id, label, press.takeIf { enabled }, rowInner(kids)).apply {
        if (enabled && switchPress == null) this["role"] = str("switch")
        if (has("accessibilityChecked")) this["accessibilityChecked"] = WireValue.Bool(on)
    }
}

/** A switch alone, like the one on the card of a plugin. Without [press], it can't be turned. */
internal fun Layouts.switch(id: String, label: String, on: Boolean, press: Press?): Node =
    switchTrack(on).apply {
        this["accessibilityHidden"] = null
        this["accessibilityLabel"] = str(label)
        this["accessibilityId"] = str(id)
        if (press == null) {
            this["on"] = null
            this["opacity"] = num(0.5)
        } else {
            this["role"] = str("switch")
            this.press = press
        }
        if (has("accessibilityChecked")) this["accessibilityChecked"] = WireValue.Bool(on)
    }

/** The track and the knob of a switch, from Phoenix's own switch. */
private fun Layouts.switchTrack(on: Boolean): Node {
    val knob = node(
        "view",
        "direction" to str("row"),
        "width" to num(20.0),
        "height" to num(20.0),
        "align" to str("center"),
        "justify" to str("center"),
        "background" to color64(WidgetColors.KNOB),
        "radius" to num(9999.0),
        "translateX" to num(if (on) KNOB_TRAVEL else 0.0),
    )
    return node(
        "view",
        "direction" to str("row"),
        "padding" to rect(4f, 4f, 4f, 4f),
        "width" to num(56.0),
        "height" to num(28.0),
        "background" to if (on) color64(WidgetColors.BRAND) else color32(WidgetColors.TRACK_OFF),
        "radius" to num(16.0),
        "borderColor" to color32(if (on) WidgetColors.TRACK_ON_BORDER else WidgetColors.TRACK_OFF_BORDER),
        "borderWidth" to num(1.0),
        "pressFeedback" to str("none"),
        "align" to str("stretch"),
        "accessibilityHidden" to YES,
        "exactHitArea" to YES,
        "on" to ON_PRESS,
        kids = listOf(knob),
    )
}

/** A card with rounded corners around [kids], like the cards of Phoenix's own pages. */
internal fun Layouts.card(kids: List<Node>, padding: Float = 16f, gap: Double = 12.0): Node = node(
    "view",
    "direction" to str("column"),
    "width" to str("fill"),
    "align" to str("stretch"),
    "background" to color32(LayoutColors.ROW),
    "radius" to num(16.0),
    "padding" to rect(padding, padding, padding, padding),
    "gap" to num(gap),
    kids = kids,
)

/** A card that takes [press], like the card of a plugin that opens its options. */
internal fun Layouts.pressCard(id: String, label: String, press: Press, kids: List<Node>, gap: Double = 8.0): Node =
    card(kids, gap = gap).apply {
        this["role"] = str("button")
        this["accessibilityLabel"] = str(label)
        this["accessibilityId"] = str(id)
        this["activeBackground"] = color32(LayoutColors.ROW_ACTIVE)
        this["on"] = ON_PRESS
        this.press = press
    }

/** Views side by side. */
internal fun Layouts.row(kids: List<Node>, gap: Double = 12.0, align: String = "center"): Node = node(
    "view",
    "direction" to str("row"),
    "width" to str("fill"),
    "align" to str(align),
    "gap" to num(gap),
    kids = kids,
)

/** Views below each other that take the room left beside the others. */
internal fun Layouts.column(kids: List<Node>, gap: Double = 6.0, grow: Boolean = true): Node = node(
    "view",
    "direction" to str("column"),
    "align" to str("stretch"),
    "gap" to num(gap),
    kids = kids,
).apply { if (grow) this["flex"] = num(1.0) }

/** A text in a card. [size] is the font size, the line height follows from it. */
internal fun Layouts.label(
    text: String,
    size: Double = 14.0,
    weight: Int = 500,
    color: Long = LayoutColors.TEXT,
    selectable: Boolean = false,
): Node = node(
    "text",
    "text" to str(text),
    "color" to color64(color),
    "fontSize" to num(size),
    "fontWeight" to int(weight),
    "lineHeight" to num(size + 6.0),
    "lineHeightExact" to YES,
    "includeFontPadding" to YES,
).apply { if (selectable && has("selectable")) this["selectable"] = YES }

/** An image of [size] dp. Without [tint], it keeps its own colors. */
internal fun Layouts.image(uri: String, size: Double, tint: Long? = null): Node = node(
    "image",
    "uri" to str(uri),
    "width" to num(size),
    "height" to num(size),
    "scale" to str("fit"),
).apply { if (tint != null) this["tint"] = color64(tint) }

/** How a button looks. A destructive one deletes something. */
internal enum class ButtonStyle { PRIMARY, SECONDARY, DESTRUCTIVE }

/**
 * A button with a text and an optional icon. [small] is the size of the buttons in Phoenix's cards. A button in a row
 * takes an equal share of it.
 *
 * Without [press], the button can't be pressed and looks like the secondary one.
 */
internal fun Layouts.button(
    id: String,
    text: String,
    press: Press?,
    style: ButtonStyle = ButtonStyle.PRIMARY,
    icon: String? = null,
    small: Boolean = false,
): Node {
    val primary = style == ButtonStyle.PRIMARY && press != null
    val destructive = style == ButtonStyle.DESTRUCTIVE && press != null
    val textColor = if (primary || destructive) WidgetColors.ON_BRAND else LayoutColors.TEXT
    val kids = buildList {
        if (icon != null) add(image(icon, if (small) 16.0 else 20.0, textColor))
        add(label(text, if (small) 14.0 else 16.0, 600, if (press == null) LayoutColors.TEXT_MUTED else textColor))
    }
    return node(
        "view",
        "direction" to str("row"),
        "height" to num(if (small) 34.0 else 44.0),
        "radius" to num(if (small) 17.0 else 10.0),
        "padding" to rect(16f, 0f, 16f, 0f),
        "align" to str("center"),
        "justify" to str("center"),
        "gap" to num(6.0),
        "background" to when {
            primary -> color64(WidgetColors.BRAND)
            destructive -> color64(WidgetColors.DESTRUCTIVE)
            else -> color32(WidgetColors.SECONDARY)
        },
        "accessibilityLabel" to str(text),
        "accessibilityId" to str(id),
        kids = kids,
    ).apply {
        if (!small) this["flex"] = num(1.0)
        if (press != null) {
            this["role"] = str("button")
            this["on"] = ON_PRESS
            this["activeBackground"] = when {
                primary -> color64(WidgetColors.BRAND_ACTIVE)
                destructive -> color64(WidgetColors.DESTRUCTIVE_ACTIVE)
                else -> color32(WidgetColors.SECONDARY_ACTIVE)
            }
            this.press = press
        }
    }
}

/**
 * A block of monospace text that can be selected, like a log file or a crash report. Long texts make long pages, so
 * the caller keeps them short.
 */
internal fun Layouts.textBlock(text: String, color: Long = LayoutColors.TEXT): Node = node(
    "view",
    "direction" to str("column"),
    "width" to str("fill"),
    "align" to str("stretch"),
    "background" to color64(LayoutColors.CODE),
    "radius" to num(12.0),
    "padding" to rect(12f, 10f, 12f, 10f),
    kids = listOf(
        node(
            "text",
            "text" to str(text),
            "color" to color64(color),
            "fontSize" to num(12.0),
            "fontWeight" to int(400),
            "lineHeight" to num(16.0),
            "lineHeightExact" to YES,
        ).apply {
            if (has("fontFamily")) this["fontFamily"] = str("monospace")
            if (has("selectable")) this["selectable"] = YES
        },
    ),
)

/** A `file://` address of [path] for Phoenix's images, with the characters that an address can't hold encoded. */
internal fun fileUri(path: String): String = buildString {
    append("file://")
    for (byte in path.toByteArray(Charsets.UTF_8)) {
        val char = byte.toInt() and 0xFF
        val plain = char in 'a'.code..'z'.code || char in 'A'.code..'Z'.code || char in '0'.code..'9'.code ||
            char == '/'.code || char == '-'.code || char == '_'.code || char == '.'.code || char == '~'.code
        if (plain) append(char.toChar()) else append('%').append("%02X".format(char))
    }
}
