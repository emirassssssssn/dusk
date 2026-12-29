package app.duskcord.xposed.phoenix.settings

import app.duskcord.plugins.PluginError
import app.duskcord.plugins.PluginFlags
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.ui.Icons
import app.duskcord.xposed.tweaks.plugins.internal.InternalPluginFlags
import java.util.Locale

/*
 * What Duskcord's pages in Phoenix take from the other client's code, as it writes plugins, flags and copied texts.
 */

/** Most characters that a copy puts on the clipboard, which takes only so much. As `MaxCopyChars` of the console. */
internal const val MAX_COPY_CHARS = 100_000

/** Where Phoenix's icons start, before the name of one. */
private const val ICON_PREFIX = "ic_mana_"

private val WORD_START = Regex("([a-z0-9])([A-Z])")
private val CAPITALS_BEFORE_WORD = Regex("([A-Z]+)([A-Z][a-z])")

/**
 * The icon of Phoenix for the icon of a plugin in the other client: `PuzzlePieceIcon` is `ic_mana_puzzle_piece`.
 * [known] has the names of Phoenix's icons. An icon that Phoenix lacks gives the icon of plugins.
 */
internal fun phoenixIconOf(asset: String?, known: Set<String>): String {
    val words = asset?.removeSuffix("Icon")?.takeIf { it.isNotEmpty() } ?: return Icons.PLUGINS
    val snake = words.replace(CAPITALS_BEFORE_WORD, "$1_$2").replace(WORD_START, "$1_$2").lowercase(Locale.ROOT)
    val name = ICON_PREFIX + snake
    return if (name in known) "res://$name" else Icons.PLUGINS
}

/**
 * The names of Phoenix's icons, from `phoenix_rn_image_sizes.txt` and `phoenix_fat_client_aliases.txt` of Discord's
 * assets. The first has `name width height` on each line, the second `kind name alias`.
 */
internal fun iconNamesOf(sizes: String?, aliases: String?): Set<String> = buildSet {
    sizes?.lineSequence()?.forEach { line ->
        val name = line.trim().substringBefore(' ')
        if (name.startsWith(ICON_PREFIX)) add(name)
    }
    aliases?.lineSequence()?.forEach { line ->
        val parts = line.trim().split(' ')
        if (parts.size >= 2 && parts[0] == "drawable" && parts[1].startsWith(ICON_PREFIX)) add(parts[1])
    }
}

private val CONTRIBUTOR_ENTRY = Regex(
    "^(?:<(\\d{17,20})>|\\(((?:https?://|mailto:)[^()\\s]+)(?:\\s+\"([^\"()]+)\")?\\))\\s*",
    RegexOption.IGNORE_CASE,
)

/**
 * The name in a contributor text like `Name <ID> (link "label")`, as `parsePluginContributor` reads it. Null if the
 * text doesn't follow that format.
 */
internal fun contributorName(text: String): String? {
    val start = text.indexOfFirst { it == '<' || it == '(' }
    val name = (if (start == -1) text else text.substring(0, start)).trim()
    if (name.isEmpty()) return null
    if (start == -1) return name

    var rest = text.substring(start)
    var links = false
    while (rest.isNotEmpty()) {
        val match = CONTRIBUTOR_ENTRY.find(rest) ?: return null
        // IDs come before links
        if (match.groupValues[1].isNotEmpty()) {
            if (links) return null
        } else {
            links = true
        }
        rest = rest.substring(match.value.length)
    }
    return name
}

/** The names of the flags of a plugin, as the other client's `PluginFlags` has them and in its order. */
internal fun flagNames(flags: Set<PluginFlags>, pendingUpdate: Boolean, failed: Boolean): List<String> = buildList {
    if (PluginFlags.ENABLED in flags) add("Enabled")
    if (PluginFlags.REQUIRED_BY_USER in flags) add("RequiredByUser")
    if (PluginFlags.PENDING_RELOAD in flags) add("PendingReload")
    if (PluginFlags.STARTED_LATE in flags) add("StartedLate")
    if (pendingUpdate) add("PendingUpdate")
    if (failed) add("Failed")
}

/** The names of the internal flags of a plugin, as the other client's `InternalPluginFlags` has them. */
internal fun internalFlagNames(flags: Set<InternalPluginFlags>): List<String> = buildList {
    if (InternalPluginFlags.INTERNAL in flags) add("Internal")
    if (InternalPluginFlags.ESSENTIAL in flags) add("Essential")
    if (InternalPluginFlags.API in flags) add("API")
}

/** An error of a plugin as the other client copies it, like `formatPluginSystemErrorPayload`. */
internal fun formatPluginError(error: PluginError): String =
    "[${error.code}] ${error.message}${error.stack?.takeIf { it.isNotEmpty() }?.let { "\n$it" }.orEmpty()}"

/** A repository as the other client names it: its name and address, or the address alone. */
internal fun formatRepository(url: String, name: String?) = if (!name.isNullOrEmpty()) "$name ($url)" else url

/** The text that the console's copy puts on the clipboard: the newest lines that fit, oldest first. */
internal data class CopiedLines(val text: String, val count: Int, val cut: Boolean)

/** Like `copyText` of the console. [lines] are oldest first. */
internal fun copyLines(lines: List<PhoenixLog.Line>, maxChars: Int = MAX_COPY_CHARS): CopiedLines {
    val taken = ArrayList<String>()
    var chars = 0
    for (index in lines.indices.reversed()) {
        val line = lines[index].format()
        if (chars + line.length > maxChars && taken.isNotEmpty()) break
        taken += line
        chars += line.length
    }
    taken.reverse()
    return CopiedLines(taken.joinToString(""), taken.size, taken.size < lines.size)
}

/** The end of a log file for the clipboard, and whether it is only the end, as the other client copies it. */
internal fun copiedLogText(text: String, maxChars: Int = MAX_COPY_CHARS): Pair<String, Boolean> {
    val cut = text.length > maxChars
    return (if (cut) text.substring(text.length - maxChars) else text) to (cut || text.startsWith("... ("))
}
