package app.duskcord.xposed.crashes

import java.io.File
import java.nio.file.Files
import kotlin.test.*

class CrashStoreTest {
    private val dir: File = Files.createTempDirectory("crashes").toFile()
    private var time = 1_000L
    private val store = CrashStore(dir) { time }

    @AfterTest
    fun cleanUp() {
        dir.deleteRecursively()
    }

    private fun record(time: Long, kind: String = "java", pid: Int = 7) = CrashRecord(
        kind = kind,
        time = time,
        pid = pid,
        thread = "main",
        type = "java.lang.IllegalStateException",
        message = "Broken",
        stack = "at a.b(c.kt:1)",
        duskcord = "1.11.0",
        discord = "352.6",
        android = "Android 14 (API 34), Google",
        plugins = listOf("emirassn.quick-delete 1.0.0"),
    )

    @Test
    fun `lists records newest first`() {
        assertTrue(store.write(record(2_000)))
        assertTrue(store.write(record(3_000, kind = "js")))
        assertTrue(store.write(record(1_500)))
        assertEquals(listOf(3_000L, 2_000L, 1_500L), store.records().map { it.time })
        assertEquals(record(3_000, kind = "js"), store.records().first())
    }

    @Test
    fun `keeps only the newest records of each kind`() {
        store.write(record(500, kind = "js"))
        repeat(CrashStore.MAX_RECORDS + 5) { store.write(record(1_000L + it, kind = "exit")) }
        val records = store.records()
        val exits = records.filter { it.kind == "exit" }
        assertEquals(CrashStore.MAX_RECORDS, exits.size)
        assertEquals(1_000L + CrashStore.MAX_RECORDS + 4, exits.first().time)
        assertEquals(1_005L, exits.last().time)
        // Restarts don't push out crashes
        assertEquals(500L, records.last().time)
    }

    @Test
    fun `clear deletes records and remembers when`() {
        assertNull(store.clearedAt)
        store.write(record(2_000))
        time = 5_000
        store.clear()
        assertEquals(emptyList(), store.records())
        assertEquals(5_000L, store.clearedAt)
    }

    @Test
    fun `skips files that it can't read`() {
        store.write(record(2_000))
        File(dir, "3000-java-7.json").writeText("{ broken")
        File(dir, "cleared-at").writeText("not a number")
        assertEquals(listOf(2_000L), store.records().map { it.time })
        assertNull(store.clearedAt)
    }

    @Test
    fun `never throws when it can't write`() {
        val blocked = File(dir, "blocked").apply { writeText("a file, not a folder") }
        val broken = CrashStore(blocked)
        assertFalse(broken.write(record(2_000)))
        assertEquals(emptyList(), broken.records())
        broken.clear()
    }

    @Test
    fun `removes tokens, emails and link queries`() {
        // Made up, and put together here so it never looks like a real token in the source
        val token = listOf("x".repeat(24), "y".repeat(6), "z".repeat(38)).joinToString(".")
        val text = "Failed $token for someone@example.com at https://discord.com/api/v9/users?token=x#y, " +
            "Authorization: secret123 and mfa.${"a".repeat(30)}"
        val redacted = CrashText.redact(text)
        assertEquals(
            "Failed [token] for [email] at https://discord.com/api/v9/users?[removed] " +
                "Authorization: [removed] and [token]",
            redacted,
        )
    }

    @Test
    fun `keeps normal stacks as they are`() {
        val stack = "java.lang.NullPointerException: x\n\tat com.discord.Foo.bar(Foo.kt:12)\n\tat 1234567890.run"
        assertEquals(stack, CrashText.redact(stack))
    }

    @Test
    fun `cuts long text and says so`() {
        assertEquals("short", CrashText.cut("short", 10))
        val cut = CrashText.cut("a".repeat(100), 20)
        assertEquals(20, cut.length)
        assertTrue(cut.endsWith("\n[cut]"))
    }

    @Test
    fun `takes the main thread from an ANR trace`() {
        val trace = """
            ----- pid 123 at 2026-12-20 -----
            Cmd line: com.discord

            "Signal Catcher" daemon prio=10 tid=2 Runnable
              at x.y

            "main" prio=5 tid=1 Blocked
              at com.discord.Foo.wait(Foo.kt:3)
              - waiting to lock <0x1> held by thread 22

            "other" prio=5 tid=3 Native
        """.trimIndent()
        assertEquals(
            "\"main\" prio=5 tid=1 Blocked\n  at com.discord.Foo.wait(Foo.kt:3)\n  - waiting to lock <0x1> held by thread 22",
            CrashText.mainThreadOf(trace),
        )
        assertEquals("no threads here", CrashText.mainThreadOf("no threads here"))
    }

    @Test
    fun `stack of an exit starts at the code that closed the app`() {
        fun frame(className: String, method: String) = StackTraceElement(className, method, "File.kt", 1)
        val frames = arrayOf(
            frame("dalvik.system.VMStack", "getThreadStackTrace"),
            frame("java.lang.Thread", "getStackTrace"),
            frame("app.duskcord.xposed.tweaks.CrashLogKt\$crashLog\$2", "invoke"),
            frame("app.duskcord.xposed.MethodHookBuilder\$build\$1", "beforeHookedMethod"),
            frame("de.robv.android.xposed.XposedBridge", "handleHookedMethod"),
            frame("LSPHooker_", "exit"),
            frame("java.lang.System", "exit"),
            frame("com.jakewharton.processphoenix.ProcessPhoenix", "a"),
            frame("com.discord.bundle_updater.BundleUpdaterManager", "reload"),
        )
        assertEquals(
            "\tat java.lang.System.exit(File.kt:1)\n" +
                "\tat com.jakewharton.processphoenix.ProcessPhoenix.a(File.kt:1)\n" +
                "\tat com.discord.bundle_updater.BundleUpdaterManager.reload(File.kt:1)",
            CrashText.callerStack(frames),
        )
        assertEquals(1, CrashText.callerStack(frames, max = 1).lines().size)
    }

    @Test
    fun `names every exit reason`() {
        assertEquals("crash", exitReasonName(ExitReasons.CRASH))
        assertEquals("crash-native", exitReasonName(ExitReasons.CRASH_NATIVE))
        assertEquals("anr", exitReasonName(ExitReasons.ANR))
        assertEquals("low-memory", exitReasonName(ExitReasons.LOW_MEMORY))
        assertEquals("exit-self", exitReasonName(ExitReasons.EXIT_SELF))
        assertEquals("package-updated", exitReasonName(ExitReasons.PACKAGE_UPDATED))
        assertEquals("unknown", exitReasonName(ExitReasons.UNKNOWN))
        assertEquals("unknown", exitReasonName(99))
        val names = (0..16).map(::exitReasonName)
        assertEquals(names.size, names.toSet().size)
    }

    @Test
    fun `handler records once, then calls the one before it`() {
        val seen = mutableListOf<String>()
        val previous = Thread.UncaughtExceptionHandler { _, e -> seen += "previous ${e.message}" }
        var last: Throwable? = null
        val record = { _: Thread, e: Throwable ->
            if (last !== e) {
                last = e
                seen += "record ${e.message}"
            }
        }
        // Another reporter between two of ours, as when one wraps again later
        val inner = CrashHandler(previous, record)
        val reporter = Thread.UncaughtExceptionHandler { t, e -> seen += "reporter"; inner.uncaughtException(t, e) }
        val outer = CrashHandler(reporter, record)

        outer.uncaughtException(Thread.currentThread(), IllegalStateException("boom"))
        assertEquals(listOf("record boom", "reporter", "previous boom"), seen)
    }

    @Test
    fun `handler still calls the one before it when recording fails`() {
        var called = false
        val handler = CrashHandler({ _, _ -> called = true }) { _, _ -> error("disk full") }
        handler.uncaughtException(Thread.currentThread(), RuntimeException())
        assertTrue(called)
    }
}
