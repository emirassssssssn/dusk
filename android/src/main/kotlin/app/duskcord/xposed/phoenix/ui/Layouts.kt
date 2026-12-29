// The layouts and colors of this file come from Sunbird's captured layouts and its light colors
// (https://github.com/sunbird-tools/sunbird, crates/ui-mobile/src/templates.json and
// crates/runtime-mobile/src/settings/theme.rs), Copyright (C) 2026 Sunbird contributors, licensed under the EUPL-1.2.
// Duskcord distributes them under the GPL-3.0, as the compatibility clause of the EUPL-1.2 allows.

package app.duskcord.xposed.phoenix.ui

import app.duskcord.xposed.phoenix.wire.WireValue

/** Places in the page layout, see [Layouts.page]. */
internal object PageMarks {
    const val HEADER_SPACER = 1249
    const val CONTENT = 1252
    const val HEADER = 1378
    const val BACK = 1381
    const val TITLE = 1386
}

/** The colors of Phoenix's dark theme, in which the layouts were captured, and their light versions. */
internal object LayoutColors {
    const val SURFACE = 0xFF24_2429L
    const val ROW = 0x1497_979FL
    const val ROW_ACTIVE = 0x12FF_FFFFL
    const val DIVIDER = 0x1F97_979FL
    const val TEXT = 0xFFFB_FBFBL
    const val TEXT_MUTED = 0xFFAB_ACB2L
    const val TEXT_VALUE = 0xFF96_979EL
    const val SHADOW = 0xFF00_0000L

    /** Texts and icons of rows that delete something, as Phoenix's own menus have them. */
    const val DANGER = 0xFFF8_7E7AL

    /** Texts that warn, like a switch that is off but needed. */
    const val WARNING = 0xFFF0_B232L

    /** The background of a block of monospace text. */
    const val CODE = 0xFF14_1518L

    /** Texts of good news, like the new parts of a release. */
    const val POSITIVE = 0xFF4C_C46DL

    /** Texts in the brand's color, like the improved parts of a release. */
    const val BRAND_TEXT = 0xFF94_9CF7L

    fun light(color: Long): Long = when (color) {
        0xFF4C_C46DL -> 0xFF1A_7F40L
        0xFF94_9CF7L -> 0xFF47_52C4L
        0xFFF8_7E7AL -> 0xFFD0_2438L
        0xFFF0_B232L -> 0xFF9A_5B00L
        0xFF14_1518L -> 0xFFEB_EBEDL
        0x1497_979FL -> 0x0F00_0000L
        0x12FF_FFFFL -> 0x1400_0000L
        0x3397_979FL -> 0x3300_0000L
        0x1F97_979FL -> 0x1F00_0000L
        0xFF24_2429L -> 0xFFFF_FFFFL
        0xFF8F_9097L -> 0xFF6D_6F78L
        0xFF96_979EL, 0xFFAB_ACB2L -> 0xFF5E_6168L
        0xFFEF_EFF1L, 0xFFFB_FBFBL -> 0xFF1E_1F22L
        else -> color
    }
}

/**
 * Icons that Phoenix has, the same ones as the icons of the other client's pages. Their names are in Phoenix's
 * `assets/phoenix_fat_client_aliases.txt`.
 */
internal object Icons {
    const val NETWORK = "res://ic_mana_globe_earth"
    const val LANGUAGE = "res://ic_mana_language"
    const val UPDATES = "res://ic_mana_cloud_download"
    const val DOWNLOAD = "res://ic_mana_download"
    const val SERVER = "res://ic_mana_server"
    const val DISCORD = "res://ic_mana_clyde"
    const val INFO = "res://ic_mana_circle_information"
    const val SHIELD = "res://ic_mana_shield"
    const val REFRESH = "res://ic_mana_refresh"
    const val RETRY = "res://ic_mana_retry"
    const val COPY = "res://ic_mana_copy"
    const val OPEN = "res://ic_mana_link_external_medium"
    const val CHOSEN = "res://ic_mana_circle_check"
    const val CHEVRON = "res://ic_mana_chevron_small_right"
    const val BACK = "res://ic_mana_arrow_large_left"
    const val PLUGINS = "res://ic_mana_puzzle_piece"
    const val THEMES = "res://ic_mana_paint_palette"
    const val STYLES = "res://ic_mana_paintbrush_thin"
    const val LOADER = "res://ic_mana_send_message"
    const val SOURCE = "res://ic_mana_paper"
    const val FILE = "res://ic_mana_file"
    const val FILE_WARNING = "res://ic_mana_file_warning"
    const val EMBED = "res://ic_mana_embed"
    const val HANG_UP = "res://ic_mana_phone_hang_up"
    const val SCIENCE = "res://ic_mana_science"
    const val TRANSCRIPT = "res://ic_mana_transcript_outline"
    const val COMPASS = "res://ic_mana_compass"
    const val BUG = "res://ic_mana_bug"
    const val MAGNIFIER = "res://ic_mana_magnifying_glass"
    const val FOLDER = "res://ic_mana_folder"
    const val SCREEN = "res://ic_mana_screen"
    const val CLIPBOARD = "res://ic_mana_clipboard_list"
    const val WRENCH = "res://ic_mana_wrench"
    const val CLOCK = "res://ic_mana_clock"
    const val CIRCLE_CHECK = "res://ic_mana_circle_check"
    const val CIRCLE_ERROR = "res://ic_mana_circle_error"
    const val TRASH = "res://ic_mana_trash"
    const val SETTINGS = "res://ic_mana_settings"
    const val ID = "res://ic_mana_id"
    const val FLAG = "res://ic_mana_flag"
    const val LIST = "res://ic_mana_list_bullets"
    const val LOCK = "res://ic_mana_lock"
    const val PLUS = "res://ic_mana_plus_large"
    const val PAUSE = "res://ic_mana_pause"
    const val PLAY = "res://ic_mana_play"
    const val LOCATION = "res://ic_mana_location"
    const val CIRCLE_QUESTION = "res://ic_mana_circle_question"
    const val FILTERS = "res://ic_mana_filters_horizontal"
}

/**
 * Builds Duskcord's views in the look of Phoenix's own settings.
 *
 * [light] picks the colors of the light theme.
 */
internal class Layouts(private val table: PropTable, private val light: Boolean) {
    /** A translucent color, which Phoenix's layouts send in 32 bits. */
    internal fun color32(dark: Long) = WireValue.I32((if (light) LayoutColors.light(dark) else dark).toInt())

    /** An opaque color, which Phoenix's layouts send in 64 bits. */
    internal fun color64(dark: Long) = WireValue.color(if (light) LayoutColors.light(dark) else dark)

    /** Whether Phoenix has the prop [name], for props that only newer builds have. */
    internal fun has(name: String) = table.keyOrNull(name) != null

    internal fun node(
        kind: String,
        vararg props: Pair<String, WireValue>,
        mark: Int = 0,
        kids: List<Node> = emptyList(),
    ) = Node(kind, mark).apply {
        props.forEach { (name, value) -> this[name] = value }
        this.kids += kids
    }

    /** A section with a title, a group of rows and an optional note below. */
    fun section(title: String?, rows: List<Node>, note: String? = null): Node = node(
        "view",
        "direction" to str("column"),
        "width" to str("fill"),
        "align" to str("stretch"),
        kids = buildList {
            if (!title.isNullOrEmpty()) add(header(title))
            if (rows.isNotEmpty()) add(group(rows))
            if (!note.isNullOrEmpty()) add(note(note))
        },
    )

    fun header(title: String) = node(
        "text",
        "text" to str(title),
        "color" to color64(LayoutColors.TEXT_MUTED),
        "fontSize" to num(16.0),
        "fontWeight" to int(500),
        "lineHeight" to num(20.0),
        "lineHeightExact" to YES,
        "margin" to rect(0f, 0f, 0f, 8f),
        "role" to str("header"),
    )

    /** Rows with dividers between them. The group rounds their corners. */
    fun group(rows: List<Node>) = node(
        "view",
        "direction" to str("column"),
        "width" to str("fill"),
        "align" to str("start"),
        "radius" to num(12.0),
        "clip" to YES,
        "accessibilityNamedByChildren" to YES,
        kids = rows.flatMapIndexed { index, row -> if (index == 0) listOf(row) else listOf(divider(), row) },
    )

    fun divider() = node(
        "view",
        "padding" to rect(56f, 0f, 0f, 0f),
        "margin" to rect(0f, -1f, 0f, 0f),
        "width" to str("fill"),
        "height" to num(1.0),
        "align" to str("stretch"),
        kids = listOf(
            node(
                "view",
                "width" to str("fill"),
                "height" to num(1.0),
                "background" to color32(LayoutColors.DIVIDER),
                "align" to str("stretch"),
            ),
        ),
    )

    /** The root of a row. Without a press, the row can't be pressed. */
    internal fun rowRoot(id: String, label: String, press: Press?, inner: Node) = node(
        "view",
        "direction" to str("column"),
        "width" to str("fill"),
        "background" to color32(LayoutColors.ROW),
        "align" to str("stretch"),
        "role" to str("button"),
        "accessibilityLabel" to str(label),
        "accessibilityId" to str(id),
        "activeBackground" to color32(LayoutColors.ROW_ACTIVE),
        "on" to ON_PRESS,
        kids = listOf(inner),
    ).apply {
        if (press == null) {
            this["role"] = null
            this["on"] = null
        }
        this.press = press
    }

    internal fun rowInner(kids: List<Node>) = node(
        "view",
        "direction" to str("row"),
        "padding" to rect(12f, 12f, 12f, 12f),
        "width" to str("fill"),
        "minHeight" to num(56.0),
        "align" to str("center"),
        kids = kids,
    )

    internal fun chevron() = node(
        "view",
        "direction" to str("row"),
        "margin" to rect(8f, 0f, 8f, 0f),
        "width" to num(12.0),
        "height" to num(24.0),
        "align" to str("center"),
        "justify" to str("center"),
        "clip" to YES,
        kids = listOf(
            node(
                "image",
                "uri" to str(Icons.CHEVRON),
                "width" to num(12.0),
                "height" to num(24.0),
                "tint" to color64(LayoutColors.TEXT_MUTED),
            ),
        ),
    )

    internal fun rowLabel(text: String, color: Long = LayoutColors.TEXT) = node(
        "text",
        "text" to str(text),
        "color" to color64(color),
        "fontSize" to num(16.0),
        "fontWeight" to int(500),
        "lineHeight" to num(20.0),
        "lineHeightExact" to YES,
        "includeFontPadding" to YES,
        "flex" to num(1.0),
    )

    /** The smaller line below a row's title. */
    internal fun rowSubtitle(text: String, color: Long = LayoutColors.TEXT_MUTED) = node(
        "text",
        "text" to str(text),
        "color" to color64(color),
        "fontSize" to num(12.0),
        "fontWeight" to int(500),
        "lineHeight" to num(16.0),
        "lineHeightExact" to YES,
        "includeFontPadding" to YES,
    )

    /** A row's title, with its [subtitle] below it if there is one. */
    internal fun rowLabels(title: String, subtitle: String?, color: Long = LayoutColors.TEXT): Node {
        if (subtitle.isNullOrEmpty()) return rowLabel(title, color)
        val titleText = rowLabel(title, color).apply { this["flex"] = null }
        val muted = if (color == LayoutColors.TEXT) LayoutColors.TEXT_MUTED else color
        return node(
            "view",
            "direction" to str("column"),
            "flex" to num(1.0),
            "align" to str("stretch"),
            kids = listOf(titleText, rowSubtitle(subtitle, muted)),
        )
    }

    /**
     * A row's icon. [tinted] colors it like the row's text. An image of its own, like Duskcord's logo, keeps its
     * colors.
     */
    internal fun rowIcon(icon: String, color: Long = LayoutColors.TEXT, tinted: Boolean = true) = node(
        "image",
        "uri" to str(icon),
        "margin" to rect(4f, 4f, 16f, 4f),
        "width" to num(24.0),
        "height" to num(24.0),
        "scale" to str("fit"),
    ).apply { if (tinted) this["tint"] = color64(color) }

    /**
     * A row with an icon, a title and a chevron, like Phoenix's own buttons in settings.
     *
     * Without [press], the row can't be pressed. A row that isn't [enabled] can't be pressed either, and its texts are
     * muted. [danger] colors a row that deletes something, [iconColor] only its icon. [value] is a short text on the
     * right.
     */
    fun buttonRow(
        id: String,
        title: String,
        icon: String,
        press: Press?,
        chevron: Boolean = true,
        subtitle: String? = null,
        danger: Boolean = false,
        tintIcon: Boolean = true,
        enabled: Boolean = true,
        value: String? = null,
        iconColor: Long? = null,
    ): Node {
        val color = when {
            !enabled -> LayoutColors.TEXT_MUTED
            danger -> LayoutColors.DANGER
            else -> LayoutColors.TEXT
        }
        val kids = buildList {
            add(rowIcon(icon, if (enabled) iconColor ?: color else color, tintIcon))
            add(rowLabels(title, subtitle, color))
            if (!value.isNullOrEmpty()) add(rowValue(value))
            if (chevron && enabled && press != null) add(chevron())
        }
        val label = listOfNotNull(title, subtitle?.takeIf(String::isNotEmpty), value?.takeIf(String::isNotEmpty))
        return rowRoot(id, label.joinToString(", "), press.takeIf { enabled }, rowInner(kids))
    }

    /** The value on the right of a row, in one line. */
    internal fun rowValue(value: String) = node(
        "view",
        "margin" to rect(18f, 0f, 0f, 0f),
        "align" to str("stretch"),
        kids = listOf(
            node(
                "view",
                "direction" to str("row"),
                "shrink" to YES,
                "align" to str("center"),
                kids = listOf(
                    node(
                        "text",
                        "text" to str(value),
                        "color" to color64(LayoutColors.TEXT_VALUE),
                        "fontSize" to num(14.0),
                        "fontWeight" to int(500),
                        "lineHeight" to num(18.0),
                        "lineHeightExact" to YES,
                        "maxLines" to int(1),
                    ),
                ),
            ),
        ),
    )

    /** A row with a title and a value on the right. */
    fun valueRow(
        id: String,
        title: String,
        value: String,
        press: Press?,
        chevron: Boolean = press != null,
        subtitle: String? = null,
    ): Node {
        val kids = buildList {
            add(rowLabels(title, subtitle))
            add(rowValue(value))
            if (chevron) add(chevron())
        }
        return rowRoot(id, "$title, $value", press, rowInner(kids))
    }

    /**
     * A row that only shows a text, with a smaller [subtitle] below it if there is one. [maxLines] cuts a long text,
     * such as a line of a log.
     */
    fun textRow(
        id: String,
        text: String,
        subtitle: String? = null,
        color: Long = LayoutColors.TEXT,
        maxLines: Int? = null,
    ): Node {
        val labels = rowLabels(text, subtitle, color)
        if (maxLines != null) {
            val title = if (subtitle.isNullOrEmpty()) labels else labels.kids.first()
            title["maxLines"] = int(maxLines)
        }
        return rowRoot(id, if (subtitle.isNullOrEmpty()) text else "$text, $subtitle", null, rowInner(listOf(labels)))
    }

    /** A row of a choice, with a check mark on the right when it is the chosen one. */
    fun choiceRow(
        id: String,
        title: String,
        chosen: Boolean,
        press: Press?,
        subtitle: String? = null,
        enabled: Boolean = true,
    ): Node {
        val kids = buildList {
            add(rowLabels(title, subtitle, if (enabled) LayoutColors.TEXT else LayoutColors.TEXT_MUTED))
            if (chosen) {
                add(
                    node(
                        "image",
                        "uri" to str(Icons.CHOSEN),
                        "margin" to rect(16f, 0f, 4f, 0f),
                        "width" to num(24.0),
                        "height" to num(24.0),
                        "tint" to color64(LayoutColors.TEXT),
                        "scale" to str("fit"),
                    ),
                )
            }
        }
        return rowRoot(id, title, press.takeIf { enabled }, rowInner(kids)).apply {
            if (chosen && table.keyOrNull("accessibilitySelected") != null) this["accessibilitySelected"] = YES
        }
    }

    /** A text below a group of rows. [color] is muted unless the note warns. */
    fun note(text: String, color: Long = LayoutColors.TEXT_MUTED) = node(
        "text",
        "text" to str(text),
        "color" to color64(color),
        "fontSize" to num(14.0),
        "fontWeight" to int(500),
        "lineHeight" to num(18.0),
        "lineHeightExact" to YES,
        "margin" to rect(0f, 8f, 0f, 0f),
    )

    /**
     * A page for Phoenix's settings navigator, with a header, a back button and [sections] in a scroll view.
     *
     * [headerPadding] and [headerHeight] come from the header of Phoenix's own page, which knows the insets of the screen.
     */
    fun page(
        title: String,
        backLabel: String,
        sections: List<Node>,
        back: Press,
        headerPadding: WireValue? = null,
        headerHeight: WireValue? = null,
    ): Node {
        val backButton = node(
            "view",
            "direction" to str("column"),
            "padding" to rect(0f, 8f, 0f, 0f),
            "margin" to rect(0f, -8f, 0f, 0f),
            "width" to num(32.0),
            "align" to str("stretch"),
            "role" to str("button"),
            "accessibilityLabel" to str(backLabel),
            "accessibilityId" to str("Back"),
            "accessible" to YES,
            "hitSlop" to num(8.0),
            "on" to ON_PRESS,
            mark = PageMarks.BACK,
            kids = listOf(
                node(
                    "stack",
                    "width" to num(40.0),
                    "height" to num(40.0),
                    "accessibilityHidden" to YES,
                    kids = listOf(
                        node(
                            "stack",
                            "absolute" to YES,
                            "paddingBox" to YES,
                            "gravity" to str("top|start"),
                            "margin" to rect(0f, 8f, 0f, 0f),
                            "width" to num(24.0),
                            "height" to num(24.0),
                            kids = listOf(
                                node(
                                    "image",
                                    "uri" to str(Icons.BACK),
                                    "width" to num(24.0),
                                    "height" to num(24.0),
                                    "tint" to color64(LayoutColors.TEXT_MUTED),
                                    "scale" to str("fit"),
                                ),
                            ),
                        ),
                    ),
                ),
            ),
        ).apply { press = back }

        val header = node(
            "view",
            "direction" to str("row"),
            "padding" to (headerPadding ?: rect(6f, 8f, 6f, 0f)),
            "absolute" to YES,
            "paddingBox" to YES,
            "gravity" to str("top|start"),
            "width" to str("fill"),
            "height" to (headerHeight ?: num(64.0)),
            "gap" to num(6.0),
            "align" to str("center"),
            "background" to color64(LayoutColors.SURFACE),
            "stackHeader" to YES,
            mark = PageMarks.HEADER,
            kids = listOf(
                node(
                    "view",
                    "direction" to str("row"),
                    "gravity" to str("start|top"),
                    "margin" to rect(0f, 8f, 0f, 0f),
                    "align" to str("stretch"),
                    kids = listOf(node("view", "margin" to rect(10f, 0f, -6f, 0f), "align" to str("stretch"), kids = listOf(backButton))),
                ),
                node(
                    "view",
                    "direction" to str("column"),
                    "gravity" to str("start|top"),
                    "margin" to rect(0f, 17f, 10f, 0f),
                    "flex" to num(1.0),
                    "align" to str("stretch"),
                    kids = listOf(
                        node(
                            "text",
                            "text" to str(title),
                            "color" to color64(LayoutColors.TEXT),
                            "fontSize" to num(18.0),
                            "fontWeight" to int(600),
                            "lineHeight" to num(22.0),
                            "lineHeightExact" to YES,
                            "maxFontSizeMultiplier" to num(2.0),
                            "maxLines" to int(1),
                            "padding" to rect(8f, 0f, 8f, 0f),
                            "role" to str("header"),
                            "accessibilityId" to str("duskcord-page-title"),
                            mark = PageMarks.TITLE,
                        ),
                    ),
                ),
            ),
        )
        shadow()?.let { header["shadow"] = it }

        return node(
            "view",
            "fullScreenBack" to YES,
            "uikitPush" to YES,
            "direction" to str("column"),
            "width" to str("fill"),
            "height" to str("fill"),
            "paneTitle" to str(title),
            kids = listOf(
                node(
                    "view",
                    "direction" to str("column"),
                    "width" to str("fill"),
                    "height" to str("fill"),
                    "align" to str("stretch"),
                    kids = listOf(
                        node(
                            "view",
                            "direction" to str("column"),
                            "width" to str("fill"),
                            "height" to str("fill"),
                            "align" to str("start"),
                            "background" to color64(LayoutColors.SURFACE),
                            kids = listOf(
                                node(
                                    "view",
                                    "width" to str("fill"),
                                    "height" to (headerHeight ?: num(64.0)),
                                    "align" to str("stretch"),
                                    mark = PageMarks.HEADER_SPACER,
                                ),
                                node("view", "width" to str("fill"), "height" to num(1.0), "align" to str("stretch")),
                                node(
                                    "scroll",
                                    "margin" to rect(0f, 0f, 0f, 0f),
                                    "width" to str("fill"),
                                    "flex" to num(1.0),
                                    "keyboardShouldPersistTaps" to str("never"),
                                    kids = listOf(
                                        node(
                                            "view",
                                            "direction" to str("column"),
                                            "padding" to rect(16f, 24f, 16f, 16f),
                                            "width" to str("fill"),
                                            "gap" to num(24.0),
                                            "align" to str("start"),
                                            mark = PageMarks.CONTENT,
                                            kids = sections,
                                        ),
                                    ),
                                ),
                                header,
                            ),
                        ),
                    ),
                ),
            ),
        )
    }

    /** The header's shadow, a record keyed by the prop table. Null if the table lacks one of its names. */
    private fun shadow(): WireValue? {
        val fields = listOf(
            "color" to WireValue.color(LayoutColors.SHADOW),
            "opacity" to num(1.0),
            "radius" to num(0.0),
            "offsetX" to num(0.0),
            "offsetY" to num(0.0),
            "elevation" to num(4.0),
        ).map { (name, value) -> (table.keyOrNull(name) ?: return null) to value }
        return WireValue.Obj(fields)
    }

    companion object {
        internal val YES = WireValue.Bool(true)
        internal val NO = WireValue.Bool(false)
        internal val ON_PRESS = WireValue.Arr(listOf(WireValue.Str("press")))

        internal fun str(value: String) = WireValue.Str(value)
        internal fun num(value: Double) = WireValue.F64(value)
        internal fun int(value: Int) = WireValue.I32(value)
        internal fun rect(left: Float, top: Float, right: Float, bottom: Float) =
            WireValue.Rect(left, top, right, bottom)

        /** Names the layouts can't do without. */
        val REQUIRED = listOf(
            "text", "color", "background", "on", "role", "accessibilityId", "accessibilityLabel", "direction", "width",
            "height", "padding", "margin", "uri", "tint", "uikitPush", "stackHeader", "paneTitle", "index", "navigate",
            "press", "presentation",
        )
    }
}
