package app.duskcord.xposed.phoenix.settings

import app.duskcord.xposed.crashes.CrashList
import app.duskcord.xposed.crashes.CrashRecord
import app.duskcord.xposed.crashes.ExitRecord
import app.duskcord.xposed.intl.Language
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

/** The crash log as the other client builds it, with the cases of `bundle/src/crashes/tests`. */
class CrashEntriesTest {
    private val t = Language.EN.pageTexts

    private fun record(
        kind: String = "java",
        time: Long = 10_000,
        pid: Int = 100,
        thread: String? = "main",
        type: String = "java.lang.IllegalStateException",
        message: String = "Broken\nsecond line",
        stack: String = "\tat com.discord.Foo.bar(Foo.kt:1)",
        plugins: List<String> = emptyList(),
    ) = CrashRecord(
        kind, time, pid, thread, type, message, stack, "1.11.0", "352.6", "Android 14 (API 34), Google", plugins,
    )

    private fun exit(
        reason: String = "crash",
        time: Long = 11_000,
        pid: Int = 100,
        importance: Int = 100,
        status: Int = 0,
        description: String? = null,
        trace: String? = null,
    ) = ExitRecord(reason, time, pid, importance, status, description, 204_800, 300_000, trace)

    private fun list(
        records: List<CrashRecord> = emptyList(),
        exits: List<ExitRecord> = emptyList(),
        exitsSupported: Boolean = true,
    ) = CrashList(records, exits, exitsSupported, null)

    private fun format(time: Long) = "t$time"

    // region toEntries

    @Test
    fun `joins records to the exit of their process`() {
        val java = record(kind = "java")
        val js = record(kind = "js", type = "TypeError", time = 9_000)
        val entries = toEntries(list(records = listOf(java, js), exits = listOf(exit())), t)
        val entry = entries.single()
        assertEquals("Crashed, JavaScript error", entry.title)
        assertEquals("TypeError: Broken", entry.summary)
        assertEquals(true, entry.open)
        assertTrue(entry.problem)
        assertEquals(11_000, entry.time)
        assertEquals(listOf(js, java), entry.records)
    }

    @Test
    fun `keeps records of an older process with the same ID apart`() {
        val old = record(time = 1_000)
        val entries = toEntries(list(records = listOf(old), exits = listOf(exit(time = 500_000))), t)
        assertEquals(listOf(emptyList(), listOf(old)), entries.map { it.records })
        assertEquals(listOf("Crashed", "Crashed"), entries.map { it.title })
    }

    @Test
    fun `groups records without exits, as on Android 10`() {
        val entries = toEntries(
            list(
                exitsSupported = false,
                records = listOf(
                    record(kind = "js", time = 20_000),
                    record(kind = "java", time = 20_500),
                    record(pid = 200, time = 5_000),
                ),
            ),
            t,
        )
        assertEquals(2, entries.size)
        assertEquals("Crashed, JavaScript error", entries[0].title)
        assertNull(entries[0].open)
        assertEquals(20_500, entries[0].time)
        assertEquals("Crashed", entries[1].title)
        assertEquals("IllegalStateException: Broken", entries[1].summary)
        assertNull(entries[0].state(t))
    }

    @Test
    fun `tells who restarted the app`() {
        fun closedBy(stack: String, importance: Int = 100) = toEntries(
            list(
                records = listOf(record(kind = "exit", type = "Runtime.exit(0)", message = "", stack = stack)),
                exits = listOf(exit(reason = "exit-self", importance = importance)),
            ),
            t,
        ).first()

        val discord = closedBy("\tat com.jakewharton.processphoenix.ProcessPhoenix.a(Unknown Source)")
        assertEquals("Restarted by Discord", discord.title)
        assertEquals("Runtime.exit(0)", discord.summary)
        assertFalse(discord.problem)
        val duskcord = closedBy("\tat app.duskcord.UtilsKt.reloadApp(Utils.kt:20)")
        assertEquals("Restarted by Duskcord", duskcord.title)
        assertFalse(duskcord.problem)
        val itself = closedBy("\tat com.discord.Other.close(Unknown Source)")
        assertEquals("Closed itself", itself.title)
        assertTrue(itself.problem)
        assertFalse(closedBy("\tat com.discord.Other.close(Unknown Source)", 400).problem)
    }

    @Test
    fun `labels exits from Android`() {
        fun only(exit: ExitRecord) = toEntries(list(exits = listOf(exit)), t).first()

        val swiped = only(exit(reason = "other", description = "remove task"))
        assertEquals("Swiped away from recent apps", swiped.title)
        assertFalse(swiped.problem)
        val memory = only(exit(reason = "low-memory", importance = 400))
        assertEquals("Closed by Android, low memory", memory.title)
        assertEquals(false, memory.open)
        assertFalse(memory.problem)
        assertTrue(only(exit(reason = "low-memory", importance = 100)).problem)
        val signal = only(exit(reason = "signaled", status = 9))
        assertEquals("Ended by the system", signal.title)
        assertEquals("Signal 9", signal.summary)
        val anr = only(exit(reason = "anr", importance = 400, description = "Input"))
        assertEquals("Stopped responding", anr.title)
        assertEquals("Input", anr.summary)
        assertTrue(anr.problem)
        val update = only(exit(reason = "package-updated"))
        assertEquals("Closed for an update", update.title)
        assertFalse(update.problem)
        assertEquals("Closed, reason unknown", only(exit(reason = "new")).title)
    }

    @Test
    fun `lists the newest first`() {
        val entries = toEntries(
            list(
                exits = listOf(exit(time = 3_000, pid = 1), exit(time = 9_000, pid = 2)),
                records = listOf(record(time = 6_000, pid = 3)),
            ),
            t,
        )
        assertEquals(listOf(9_000L, 6_000L, 3_000L), entries.map { it.time })
    }

    // endregion

    // region Report

    @Test
    fun `entry text has every detail`() {
        val entry = toEntries(
            list(
                records = listOf(
                    record(
                        kind = "js", type = "TypeError", thread = null,
                        plugins = listOf("emirassn.quick-delete 1.0.0"),
                    ),
                ),
                exits = listOf(exit(reason = "anr", trace = "\"main\" prio=5")),
            ),
            t,
        ).first()
        assertEquals(
            listOf(
                "Crashed, JavaScript error, t11000, while open",
                "TypeError: Broken",
                "Android: anr, status 0, importance 100, 200 MB used",
                "",
                "JavaScript error",
                "Duskcord 1.11.0, Discord 352.6, Android 14 (API 34), Google",
                "TypeError: Broken\nsecond line",
                "Plugins: emirassn.quick-delete 1.0.0",
                "\tat com.discord.Foo.bar(Foo.kt:1)",
                "",
                "Main thread",
                "\"main\" prio=5",
            ).joinToString("\n"),
            entry.text(t, ::format),
        )
    }

    @Test
    fun `report shortens stacks and says when Android is old`() {
        val stack = (0 until 20).joinToString("\n") { "line $it" }
        val crashes = list(exitsSupported = false, records = listOf(record(stack = stack)))
        val text = reportText(crashes.exitsSupported, toEntries(crashes, t), t, ::format)
        assertTrue("Android is older than 11" in text)
        assertTrue("line 11\n[8 more lines]" in text)
        assertFalse("line 12" in text)
    }

    @Test
    fun `report of nothing`() {
        assertEquals(
            "Duskcord crash log\nAndroid tells why the app closed.\n\nNothing listed.",
            reportText(exitsSupported = true, entries = emptyList(), t = t, formatTime = ::format),
        )
    }

    @Test
    fun `report stays short enough for the clipboard`() {
        val crashes = list(records = (0 until 20).map { record(pid = it, message = "x".repeat(5_000)) })
        val text = reportText(crashes.exitsSupported, toEntries(crashes, t), t, ::format)
        assertTrue(text.length <= 60_000 + "\n[cut]".length)
        assertTrue(text.endsWith("\n[cut]"))
    }

    // endregion

    // region Likely cause

    private val pluginStack = listOf(
        "TypeError: Cannot read property 'id' of undefined",
        "    at onPress (Duskcord:Plugin:someone.notes:1:4821)",
        "    at apply (native)",
        "    at press (address at /data/app/base.apk/assets/index.android.bundle:1:9)",
    ).joinToString("\n")

    @Test
    fun `names the plugin whose code is in the stack of a JavaScript error`() {
        val entry = toEntries(
            list(
                records = listOf(record(kind = "js", type = "TypeError", stack = pluginStack)),
                exits = listOf(exit()),
            ),
            t,
        ).first()
        assertEquals("Likely cause: plugin someone.notes", entry.cause)
        assertEquals(
            listOf(
                "Crashed, JavaScript error, t11000, while open",
                "TypeError: Broken",
                "Likely cause: plugin someone.notes",
            ),
            entry.text(t, ::format).split("\n").take(3),
        )
    }

    @Test
    fun `is careful about a plugin that only ran what failed`() {
        val stack = listOf(
            "TypeError: x",
            "    at getChannel (address at /x/index.android.bundle:1:2)",
            "    at anonymous (Duskcord:Plugin:someone.tools:1:977)",
        ).joinToString("\n")
        val records = listOf(record(kind = "js", type = "TypeError", message = "x", stack = stack))
        val entry = toEntries(list(records = records), t).first()
        assertEquals("Plugin someone.tools ran what failed. It may not be the cause.", entry.cause)
    }

    @Test
    fun `does not read the text of the error as its stack`() {
        // The error quotes the stack of another error, which names a plugin that has nothing to do with it
        val message = "Could not load the page:\n    at old (Duskcord:Plugin:quoted.one:1:1)"
        val stack = "Error: $message\n    at a (address at /x/index.android.bundle:1:2)"
        val records = listOf(record(kind = "js", type = "Error", message = message, stack = stack))
        val entry = toEntries(list(records = records), t).first()
        assertNull(entry.cause)
    }

    @Test
    fun `names no plugin for an error without one in its stack`() {
        val stack = "TypeError: x\n    at a (address at /x/index.android.bundle:1:2)"
        val records = listOf(record(kind = "js", type = "TypeError", stack = stack))
        assertNull(toEntries(list(records = records), t).first().cause)
    }

    @Test
    fun `names no plugin for a crash of native code or an exit without a record`() {
        val native = toEntries(list(records = listOf(record(stack = pluginStack))), t).first()
        assertEquals("Crashed", native.title)
        assertNull(native.cause)
        assertNull(toEntries(list(exits = listOf(exit(reason = "anr"))), t).first().cause)
    }

    @Test
    fun `the cause is in the language of the page`() {
        val entry = toEntries(
            list(records = listOf(record(kind = "js", type = "TypeError", stack = pluginStack))),
            Language.TR.pageTexts,
        ).first()
        assertEquals("Olası neden: someone.notes eklentisi", entry.cause)
    }

    // endregion

    // region Stacks, with the cases of analysis.test.ts

    @Test
    fun `reads the frames of a stack`() {
        assertEquals(
            StackFrame(native = false, plugin = "someone.notes"),
            parseFrame("    at NotesButton (Duskcord:Plugin:someone.notes:1:4821)"),
        )
        assertEquals(
            StackFrame(native = false),
            parseFrame("    at renderWithHooks (address at /x/index.android.bundle:1:5127650)"),
        )
        assertEquals(StackFrame(native = true), parseFrame("    at apply (native)"))
        // Without a name, with brackets in the name, and with dashes and dots in the ID
        assertEquals("a.b", parseFrame("    at Duskcord:Plugin:a.b:3:9")?.plugin)
        assertEquals("a.b", parseFrame("at Object.get (value) (Duskcord:Plugin:a.b:1:5)")?.plugin)
        assertEquals("some-one.api-test.v2", parseFrame("at x (Duskcord:Plugin:some-one.api-test.v2:1:5)")?.plugin)
        // The components of React in every form
        assertEquals(StackFrame(native = false), parseFrame("    in ChatInput"))
        assertEquals(StackFrame(native = false), parseFrame("    in ChatInput (created by Chat)"))
        assertEquals("a.b", parseFrame("    in Notes (at Duskcord:Plugin:a.b:4:2)")?.plugin)
    }

    @Test
    fun `a line that is no frame gives nothing`() {
        for (line in listOf("TypeError: x is not a function", "", "    at ", "attention: read this")) {
            assertNull(parseFrame(line), line)
        }
    }

    @Test
    fun `reads the frames in order and leaves the text of the error out`() {
        assertEquals(
            listOf(StackFrame(native = true)),
            parseStack("Error: first line\nsecond line of the text\n    at a (native)"),
        )
        assertEquals(emptyList(), parseStack(null))
        assertEquals(emptyList(), parseStack(""))
    }

    @Test
    fun `finds the plugin that likely caused an error`() {
        assertEquals(Suspect("someone.notes", threw = true), findSuspect(parseStack(pluginStack)))
        // Past native code at the top
        val native = "Error: x\n    at call (native)\n    at run (Duskcord:Plugin:a.b:1:2)"
        assertEquals(Suspect("a.b", threw = true), findSuspect(parseStack(native)))
        // The plugin closest to the error
        val two = listOf(
            "Error: x",
            "    at a (address at /x/index.android.bundle:1:1)",
            "    at b (Duskcord:Plugin:near.one:1:2)",
            "    at c (Duskcord:Plugin:far.one:1:3)",
        ).joinToString("\n")
        assertEquals(Suspect("near.one", threw = false), findSuspect(parseStack(two)))
        val none = "Error: Objects are not valid\n    at a (address at /x/index.android.bundle:1:1)"
        assertNull(findSuspect(parseStack(none)))
        assertNull(findSuspect(emptyList()))
    }

    @Test
    fun `cuts the text of the error, with lines that read like frames`() {
        val text = "Error: The plugin failed:\n    at old (Duskcord:Plugin:quoted.one:1:1)"
        val stack = "$text\n    at real (address at /x/index.android.bundle:1:2)"
        assertEquals(2, parseStack(stack).size)
        assertEquals(listOf(StackFrame(native = false)), parseStack(withoutErrorText(stack, text)))
        // The first form of the text that fits
        assertEquals(
            "\n    at real (address at /x/index.android.bundle:1:2)",
            withoutErrorText(stack, "TypeError: other", text),
        )
        // A stack that starts with something else stays as it is
        assertEquals(stack, withoutErrorText(stack, "other", ""))
        assertEquals("", withoutErrorText("", text))
    }

    // endregion
}
