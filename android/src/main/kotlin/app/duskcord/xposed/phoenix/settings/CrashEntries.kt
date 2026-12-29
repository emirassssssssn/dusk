package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.crashes.CrashList
import app.duskcord.xposed.crashes.CrashRecord
import app.duskcord.xposed.crashes.ExitRecord

/*
 * The entries of the crash log page, as the other client builds them in `bundle/src/crashes/entries.ts`. The plugin
 * that likely caused a JavaScript error comes from its stack, as `bundle/src/crashes/analysis.ts` finds it.
 */

/** Records come right before the process ends, so older ones belong to another process with the same ID. */
private const val RECORD_WINDOW_MS = 60_000L

/** Android ends a process a moment after its last record. */
private const val EXIT_DELAY_MS = 5_000L

/** `IMPORTANCE_VISIBLE`, the least important one that the user can see. */
private const val VISIBLE_IMPORTANCE = 200

/** Lines of each stack in the report of all entries. */
private const val REPORT_STACK_LINES = 12

/** The report goes to the clipboard, which takes only so much. */
private const val MAX_REPORT_LENGTH = 60_000

/** One line of the crash log: a time the app closed, with the records of its process. */
internal data class CrashEntry(
    val key: String,
    val time: Long,
    val title: String,
    /** Why, in a few words. */
    val summary: String?,
    /** Whether the app was open, or null when Android didn't say. */
    val open: Boolean?,
    val problem: Boolean,
    val exit: ExitRecord?,
    /** Oldest first. */
    val records: List<CrashRecord>,
    /** The plugin that likely caused a JavaScript error, as a line for the user. */
    val cause: String? = null,
)

/** The texts that entries take their titles from. */
internal interface CrashTexts {
    val crash: String
    val crashedJs: String
    val swipedAway: String
    val whileOpen: String
    val inBackground: String
    fun restartedBy(who: String): String
    fun signal(status: Int): String

    /** The label of an exit reason, see `exitReasonName`. */
    fun exitLabel(reason: String): String
    fun likelyPlugin(id: String): String
    fun involvedPlugin(id: String): String
}

private val ALWAYS_PROBLEMS =
    setOf("crash", "crash-native", "anr", "initialization-failure", "excessive-resource-usage")

/** Normal in the background, as Android closes apps there to free memory. */
private val PROBLEMS_WHEN_OPEN = setOf("exit-self", "signaled", "low-memory", "other", "freezer", "unknown")

private val KIND_LABELS = mapOf("java" to "Java exception", "js" to "JavaScript error", "exit" to "Closed by code")

/** The entries of [list], newest first. Records join the exit of their process. */
internal fun toEntries(list: CrashList, t: CrashTexts): List<CrashEntry> {
    val left = list.records.toMutableList()
    val entries = list.exits.map { exit ->
        val records = left.filter { record ->
            record.pid == exit.pid &&
                record.time <= exit.time + EXIT_DELAY_MS &&
                exit.time - record.time <= RECORD_WINDOW_MS
        }
        left.removeAll(records.toSet())
        describe(exit, records, t)
    }.toMutableList()

    // Records without an exit, as Android 10 and older don't list them
    val groups = ArrayList<MutableList<CrashRecord>>()
    for (record in left.sortedBy { it.time }) {
        val group = groups.firstOrNull { group ->
            val last = group.last()
            last.pid == record.pid && record.time - last.time <= RECORD_WINDOW_MS
        }
        if (group != null) group += record else groups += mutableListOf(record)
    }
    for (group in groups) entries += describe(null, group, t)

    return entries.sortedByDescending { it.time }
}

private fun describe(exit: ExitRecord?, unsorted: List<CrashRecord>, t: CrashTexts): CrashEntry {
    val records = unsorted.sortedBy { it.time }
    val time = exit?.time ?: records.last().time
    val pid = exit?.pid ?: records.first().pid
    val open = exit?.let { it.importance <= VISIBLE_IMPORTANCE }
    fun entry(title: String, summary: String?, problem: Boolean, cause: String? = null) =
        CrashEntry("$time-$pid", time, title, summary, open, problem, exit, records, cause)

    val js = records.firstOrNull { it.kind == "js" }
    val java = records.firstOrNull { it.kind == "java" }
    val closed = records.firstOrNull { it.kind == "exit" }

    if (js != null) {
        // The stack starts with the text of the error, which can quote the frames of another error
        val frames = withoutErrorText(js.stack, "${js.type}: ${js.message}", js.message)
        // A plugin that only wraps a function of Discord is on the stack of every error of that function
        val cause = findSuspect(parseStack(frames))?.let { suspect ->
            if (suspect.threw) t.likelyPlugin(suspect.plugin) else t.involvedPlugin(suspect.plugin)
        }
        return entry(t.crashedJs, errorLine(js), problem = true, cause = cause)
    }
    if (java != null) return entry(t.crash, errorLine(java), problem = true)
    if (closed != null) {
        val restart = restartBy(closed)
        val title = if (restart != null) t.restartedBy(restart) else t.exitLabel("exit-self")
        return entry(title, closed.type, problem = restart == null && open != false)
    }
    requireNotNull(exit) { "An entry needs an exit or a record" }

    // Android's description when the app is swiped away
    if (exit.reason == "other" && exit.description?.contains("remove task") == true) {
        return entry(t.swipedAway, null, problem = false)
    }
    val summary = if (exit.reason == "signaled") t.signal(exit.status) else exit.description
    val problem = exit.reason in ALWAYS_PROBLEMS || (exit.reason in PROBLEMS_WHEN_OPEN && open == true)
    return entry(t.exitLabel(exit.reason), summary, problem)
}

/** Who restarted the app, from the stack of the code that closed it. */
private fun restartBy(record: CrashRecord): String? = when {
    "com.jakewharton.processphoenix" in record.stack -> "Discord"
    "reloadApp" in record.stack -> "Duskcord"
    else -> null
}

private fun errorLine(record: CrashRecord): String {
    val type = record.type.substringAfterLast('.')
    val message = record.message.substringBefore('\n')
    return if (message.isNotEmpty()) "$type: $message" else type
}

internal fun CrashEntry.state(t: CrashTexts): String? = open?.let { if (it) t.whileOpen else t.inBackground }

/** The text of one entry, with full stacks unless [stackLines] says how many lines of each to keep. */
internal fun CrashEntry.text(t: CrashTexts, formatTime: (Long) -> String, stackLines: Int = Int.MAX_VALUE): String {
    val lines = ArrayList<String>()
    val state = state(t)
    lines += "$title, ${formatTime(time)}${if (state != null) ", $state" else ""}"
    summary?.let { lines += it }
    cause?.let { lines += it }
    exit?.let {
        val used = Math.round(it.pssKb / 1024.0)
        lines += "Android: ${it.reason}, status ${it.status}, importance ${it.importance}, $used MB used"
    }
    for (record in records) {
        val kind = KIND_LABELS[record.kind] ?: record.kind
        lines += ""
        lines += if (record.thread != null) "$kind on thread ${record.thread}" else kind
        lines += "Duskcord ${record.duskcord}, Discord ${record.discord ?: "unknown"}, ${record.android}"
        lines += if (record.message.isNotEmpty()) "${record.type}: ${record.message}" else record.type
        if (record.plugins.isNotEmpty()) lines += "Plugins: ${record.plugins.joinToString()}"
        lines += firstLines(record.stack, stackLines)
    }
    exit?.trace?.let {
        lines += ""
        lines += "Main thread"
        lines += firstLines(it, stackLines)
    }
    return lines.joinToString("\n")
}

/** The text of all entries for the clipboard, in English, with short stacks. */
internal fun reportText(
    exitsSupported: Boolean,
    entries: List<CrashEntry>,
    t: CrashTexts,
    formatTime: (Long) -> String,
): String {
    val header = buildList {
        add("Duskcord crash log")
        add(
            if (exitsSupported) {
                "Android tells why the app closed."
            } else {
                "Android is older than 11, so only crashes that Duskcord saw are listed."
            },
        )
        if (entries.isEmpty()) {
            add("")
            add("Nothing listed.")
        }
    }
    val text = (listOf(header.joinToString("\n")) + entries.map { it.text(t, formatTime, REPORT_STACK_LINES) })
        .joinToString("\n\n---\n\n")
    return if (text.length <= MAX_REPORT_LENGTH) text else "${text.take(MAX_REPORT_LENGTH)}\n[cut]"
}

private fun firstLines(text: String, count: Int): String {
    if (count == Int.MAX_VALUE) return text
    val lines = text.split('\n')
    if (lines.size <= count) return text
    return "${lines.take(count).joinToString("\n")}\n[${lines.size - count} more lines]"
}

// region Stacks, as `bundle/src/crashes/analysis.ts` reads them

/** Name that the code of every external plugin runs under, before its ID. */
private const val PLUGIN_FILE_PREFIX = "Duskcord:Plugin:"

/** The engine puts this before the file of code without line numbers. */
private const val ADDRESS_PREFIX = "address at "

// The classes of JavaScript's `\s` and `.`, so that a stack reads the same in both clients
private const val JS_SPACE =
    "[\\t\\n\\u000B\\f\\r \\u00A0\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000\\uFEFF]"
private const val JS_ANY = "[^\\n\\r\\u2028\\u2029]"
private val FRAME = Regex("^$JS_SPACE*(?:at|in)$JS_SPACE+($JS_ANY*)\\z")
private val LOCATION = Regex("^($JS_ANY*)$JS_SPACE\\(($JS_ANY*)\\)\\z")
private val POSITION = Regex("^($JS_ANY*):(\\d+):(\\d+)\\z")
private val PLACE_MARKS = Regex("[/:.]")

/** A frame of a stack: whether its code is native, and the ID of the plugin whose code it is. */
internal data class StackFrame(val native: Boolean, val plugin: String? = null) {
    val isOfPlugin get() = !plugin.isNullOrEmpty()
}

/** The plugin that most likely caused an error. [threw] says that the error came out of its own code. */
internal data class Suspect(val plugin: String, val threw: Boolean)

private fun isJsSpace(c: Char) =
    c in "\t\n\u000B\u000C\r \u00A0\u1680\u2028\u2029\u202F\u205F\u3000\uFEFF" || c in '\u2000'..'\u200A'

/** Like JavaScript's `trim()`. */
private fun jsTrim(text: String) = text.trim(::isJsSpace)

private fun frameAt(file: String): StackFrame {
    val plugin = if (file.startsWith(PLUGIN_FILE_PREFIX)) file.substring(PLUGIN_FILE_PREFIX.length) else null
    return StackFrame(native = false, plugin = plugin)
}

/** The frame that [line] of a stack stands for, or null for a line that is no frame. */
internal fun parseFrame(line: String): StackFrame? {
    val rest = FRAME.find(line)?.groupValues?.get(1)?.let(::jsTrim)
    if (rest.isNullOrEmpty()) return null

    val located = LOCATION.find(rest)
    var place = jsTrim(located?.groupValues?.get(2) ?: rest)
    if (place == "native") return StackFrame(native = true)

    // What React writes after a component in older versions
    if (place.startsWith("created by ")) return StackFrame(native = false)
    if (place.startsWith("at ")) place = place.substring(3)
    if (place.startsWith(ADDRESS_PREFIX)) place = place.substring(ADDRESS_PREFIX.length)

    POSITION.find(place)?.let { return frameAt(it.groupValues[1]) }
    // A name alone, as React writes a component without a place
    if (located == null && !PLACE_MARKS.containsMatchIn(place)) return StackFrame(native = false)
    return frameAt(place)
}

/** [stack] without the text of the error at its start, the first of [texts] that fits. */
internal fun withoutErrorText(stack: String, vararg texts: String): String {
    for (text in texts) if (text.isNotEmpty() && stack.startsWith(text)) return stack.substring(text.length)
    return stack
}

/** The frames of [stack], from the place of the error outwards. */
internal fun parseStack(stack: String?): List<StackFrame> = stack?.split('\n')?.mapNotNull(::parseFrame).orEmpty()

/** The plugin whose code threw, or else the first plugin whose code ran what failed. */
internal fun findSuspect(stack: List<StackFrame>): Suspect? {
    val code = stack.filterNot { it.native }
    val first = code.firstOrNull()
    if (first != null && first.isOfPlugin) return Suspect(first.plugin!!, threw = true)
    val caller = code.firstOrNull { it.isOfPlugin } ?: return null
    return Suspect(caller.plugin!!, threw = false)
}

// endregion
