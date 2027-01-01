package app.duskcord.xposed.phoenix

import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import app.duskcord.xposed.HookScope
import app.duskcord.xposed.hook
import app.duskcord.xposed.phoenix.discord.PhoenixMessages
import app.duskcord.xposed.phoenix.js.JsBatch
import app.duskcord.xposed.phoenix.js.JsLink
import app.duskcord.xposed.phoenix.js.JsViews
import app.duskcord.xposed.phoenix.settings.EventAction
import app.duskcord.xposed.phoenix.settings.PageHost
import app.duskcord.xposed.phoenix.settings.PagesGuard
import app.duskcord.xposed.phoenix.settings.SettingsScreen
import app.duskcord.xposed.phoenix.settings.Shows
import app.duskcord.xposed.phoenix.style.PhoenixStyles
import app.duskcord.xposed.phoenix.style.StyleSet
import app.duskcord.xposed.phoenix.theme.PhoenixColors
import app.duskcord.xposed.phoenix.theme.PhoenixPainter
import app.duskcord.xposed.phoenix.ui.NodeIds
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.ui.UiOp
import app.duskcord.xposed.phoenix.ui.UiOps
import app.duskcord.xposed.phoenix.wire.ViewEvent
import app.duskcord.xposed.phoenix.wire.WireException
import de.robv.android.xposed.XposedBridge
import java.lang.ref.WeakReference
import java.lang.reflect.Method
import java.lang.reflect.Modifier
import java.util.concurrent.ScheduledThreadPoolExecutor
import java.util.concurrent.TimeUnit

/** After this many failures, Duskcord leaves Phoenix's screens alone until the next start. */
private const val MAX_FAILURES = 3

private const val TICK_MS = 1000L

/** The thread of Phoenix's core, see `GuestHost`'s constructor. */
private const val CORE_THREAD = "wasm-guest"

/**
 * Duskcord's link to `GuestHost`, the bridge between Phoenix's core and its Java side. See `docs/phoenix.md`.
 *
 * - The core sends its UI batches to `applyOps(byte[], int)`, with the length of the batch in the int. Duskcord adds its
 *   views to them there.
 * - Presses and other view events leave through a static method that queues them for the core. Duskcord takes the
 *   ones on its own views there, by giving the method no bytes, which then only runs the callback.
 * - Duskcord sends its own batches through the original `applyOps`, on the core's thread, so they come in order with
 *   the core's.
 *
 * Duskcord's JS engine draws on a thread of its own. What it draws waits here until the core's thread takes it, see
 * [jsBatch].
 *
 * Every batch on its way to Phoenix's Java side, the core's and Duskcord's own, goes through [painter], which gives it
 * the colors of Duskcord's theme. The painter works apart from Duskcord's pages, so a theme also shows without them.
 *
 * - The core asks the modules of Phoenix's Java side through `invoke(byte[])`, and they answer with events through
 *   another static method. Duskcord's scripts get the messages of Discord there, see [messages].
 *
 * Nothing changes before [start], as Duskcord needs Phoenix's prop table to read and write props.
 */
internal class PhoenixBridge(private val guestHostClass: Class<*>, private val log: PhoenixLogger) {
    private val applyOps: Method =
        guestHostClass.getDeclaredMethod("applyOps", ByteArray::class.java, Int::class.javaPrimitiveType).apply { isAccessible = true }

    /** Shows Duskcord's theme on Phoenix's screens. It keeps the batches that come before it is started or stopped. */
    val painter = PhoenixPainter({ log.i(it) }, { log.w(it) })

    /** What the style sheets make of Phoenix's own views. Its ops go behind the core's, before the painter. */
    val styles = PhoenixStyles({ log.i(it) }, { log.w(it) })

    /** The core whose batches the styles read, and the handler of its thread. */
    @Volatile
    private var styledGuest = WeakReference<Any>(null)

    @Volatile
    private var styleHandler: Handler? = null

    @Volatile
    private var stylesBroken = false

    private var survey: ScreenSurvey? = null

    /** Where the core's calls to the modules of Phoenix's Java side come in. Null in a Discord without it. */
    private val invoke: Method? = guestHostClass.declaredMethods.singleOrNull { method ->
        method.name == "invoke" &&
            method.returnType == ByteArray::class.java &&
            method.parameterTypes.contentEquals(arrayOf<Class<*>>(ByteArray::class.java))
    }

    /** Away from Phoenix's own threads: a message that waited leaves from here, and the gateway's first message is read here. */
    private val messageWorker = ScheduledThreadPoolExecutor(1) { work ->
        Thread(work, "Duskcord Phoenix messages").apply { isDaemon = true }
    }

    /** What Duskcord's scripts get of Discord's messages. */
    val messages = PhoenixMessages(
        info = { log.i(it) },
        warn = { log.w(it) },
        clock = SystemClock::elapsedRealtime,
        release = { frame -> messageWorker.execute { release(frame) } },
        later = { ms, work ->
            messageWorker.schedule({ messaging(work) }, ms, TimeUnit.MILLISECONDS)
            Unit
        },
        work = { work -> messageWorker.execute { messaging(work) } },
    )

    /** The core whose calls come through [invoke]. */
    @Volatile
    private var callingGuest = WeakReference<Any>(null)

    /** True on the thread that hands a message that waited to Phoenix's Java side, so the hook lets it by. */
    private val releasing = ThreadLocal<Boolean>()

    @Volatile
    private var messagesBroken = false

    /** The core whose batches the painter reads, and the handler of its thread. */
    @Volatile
    private var paintedGuest = WeakReference<Any>(null)

    @Volatile
    private var paintHandler: Handler? = null

    @Volatile
    private var paintBroken = false

    /** Phoenix's prop table, read from the app when Phoenix starts. */
    @Volatile
    private var table: PropTable? = null

    @Volatile
    private var pages: PageHost? = null

    @Volatile
    private var guard: PagesGuard? = null

    /** The JS engine that draws Duskcord's views, if it runs. */
    @Volatile
    private var js: JsLink? = null

    /** Told when Phoenix gets views that JS drew, and when it has them no more. */
    @Volatile
    private var jsShowing: (Boolean) -> Unit = {}

    /** What JS drew. It outlives the screens, as JS goes on when Phoenix's core starts again. */
    private val jsViews = JsViews()

    /** What JS drew since the core's thread last looked. Guarded by itself. */
    private val jsBatches = ArrayDeque<JsBatch>()

    /** What of Duskcord is in Phoenix's settings, as last told to the guards. Only the core's thread uses it. */
    private var showing = Shows.NOTHING

    @Volatile
    private var guestHost = WeakReference<Any>(null)

    @Volatile
    private var screen: SettingsScreen? = null

    @Volatile
    private var coreHandler: Handler? = null

    @Volatile
    private var broken = false
    private var failures = 0
    private var ticking = false
    private var toldMissing = false

    /** Batches of the core that came to `applyOps`, for the log file. */
    private var batches = 0

    private val tick = Runnable {
        synchronized(this) { ticking = false }
        guarded("Failed to draw Duskcord's page again") { screen?.let { send(it.tick()) } }
        scheduleTicks()
    }

    /**
     * Lets Duskcord add its pages to Phoenix's settings from the next batch on. With [js], the JS engine draws them, and
     * [pages] only show if it fails. [jsShowing] hears when Phoenix gets views of JS, and when it has them no more.
     */
    fun start(
        table: PropTable,
        pages: PageHost,
        guard: PagesGuard,
        js: JsLink? = null,
        jsShowing: (Boolean) -> Unit = {},
    ) {
        this.guard = guard
        this.pages = pages
        this.js = js
        this.jsShowing = jsShowing
        this.table = table
    }

    /** Whether Phoenix shows its light theme, as far as Duskcord could tell. */
    val light: Boolean
        get() = screen?.light == true

    /** Phoenix shows this one of Discord's themes, as the colors of its screens told. JS draws for it from now on. */
    fun tellBase(name: String) {
        js?.base(name)
    }

    /** Whether views that JS drew are in Phoenix's settings right now. A sheet of a script needs one to hang on. */
    val showsJsViews: Boolean
        get() = screen?.shows == Shows.JS

    /** The padding and the height of the bar on top of Phoenix's own pages, once its settings were open. */
    val headerMeasures: Pair<List<Float>, Double>?
        get() = screen?.headerMeasures

    /** Views that JS drew or changed. Comes from the engine's thread, and the core's thread shows them. */
    fun jsBatch(batch: JsBatch) {
        if (broken) return
        synchronized(jsBatches) { jsBatches.addLast(batch) }
        onCoreThread("Failed to show what Duskcord's JS drew") { screen?.let(::showJs) }
    }

    /** JS answered [JsLink.back] by keeping a page, so Phoenix has to show it again. */
    fun jsSettled() = onCoreThread("Failed to show Duskcord's page again") {
        val screen = screen ?: return@onCoreThread
        showJs(screen)
        send(screen.jsSettled())
    }

    /** JS can't draw anymore, see [JsLink.failed]. Its views leave Phoenix. */
    fun jsFailed() {
        synchronized(jsBatches) { jsBatches.clear() }
        onCoreThread("Failed to take the views of Duskcord's JS away") { screen?.let { send(it.jsFailed()) } }
    }

    /**
     * Shows what waits in [jsBatches]. Runs on the core's thread. If that fails, the views of JS can't be trusted
     * anymore, so JS stops drawing and Duskcord's other pages take over.
     */
    private fun showJs(screen: SettingsScreen) {
        try {
            while (true) {
                val batch = synchronized(jsBatches) { jsBatches.removeFirstOrNull() } ?: return
                send(screen.jsBatch(batch))
            }
        } catch (e: Throwable) {
            log.e("Failed to show what Duskcord's JS drew", e)
            js?.broke("Phoenix couldn't show what it drew")
        }
    }

    fun install() {
        try {
            installMessages()
        } catch (e: Throwable) {
            messages.stop()
            log.e("Failed to hook Phoenix's bridge for the messages of Discord", e)
        }

        applyOps.hook {
            before {
                // From the batch as the core sent it, as the styles follow the core's views
                val styled = styleBatch(this)
                guarded("Failed to add Duskcord to Phoenix's settings") { onBatch(this) }
                styled?.let { append(this, it) }
                // After Duskcord's views and the styles came into the batch, so they get the colors too
                paintBatch(this)
            }
        }

        val enqueue = viewEventQueue()
        if (enqueue == null) {
            log.w("Phoenix has no view event queue that Duskcord knows, so Duskcord can't add its pages there")
            return
        }
        enqueue.isAccessible = true
        enqueue.hook {
            before {
                if (broken) keepFromCore(this) else guarded("Failed to read a press in Phoenix") { onViewEvent(this) }
            }
        }
        log.i("Hooked Phoenix's bridge: applyOps, and ${enqueue.name} for view events")
    }

    /**
     * The static method that queues a view event: `(GuestHost, byte[], Function0, ?, int)`, with Kotlin's mask of
     * default arguments last. Kotlin's classes come from Discord's class loader, so they are compared by name.
     */
    private fun viewEventQueue(): Method? = guestHostClass.declaredMethods.singleOrNull { method ->
        val params = method.parameterTypes
        Modifier.isStatic(method.modifiers) &&
            method.returnType == Void.TYPE &&
            params.size == 5 &&
            params[0] == guestHostClass &&
            params[1] == ByteArray::class.java &&
            params[2].name == "kotlin.jvm.functions.Function0" &&
            params[4] == Int::class.javaPrimitiveType
    }

    private fun onBatch(scope: HookScope) {
        batches++
        if (batches == 1) {
            val ready = if (table == null) "before Duskcord's pages were ready" else "with Duskcord's pages ready"
            log.i("The first UI batch of Phoenix's core came to applyOps, $ready")
        }
        val table = table ?: return
        val pages = pages ?: return
        val guest = scope.thisObject ?: return
        val bytes = scope.args[0] as? ByteArray ?: return
        val length = (scope.args[1] as? Int)?.takeIf { it in 0..bytes.size } ?: return

        // Never in the way of the batch: the list of names is only for the log file
        runCatching { survey(table)?.look(bytes, length) }

        val screen = screenFor(guest, table, pages)
        // First what JS drew before this batch, so the batch finds it when it brings the settings
        showJs(screen)
        val out = screen.rewrite(bytes, length)
        // Before Phoenix's Java side gets the batch, so that a crash on it counts
        noteShowing(screen)
        if (out == null) return
        scope.args[0] = out
        scope.args[1] = out.size
        tellMissingProps()
    }

    private fun onViewEvent(scope: HookScope) {
        val screen = screen ?: return
        if (scope.args[0] !== guestHost.get()) return
        val body = scope.args[1] as? ByteArray ?: return
        val event = ViewEvent.decode(body) ?: return

        when (val action = screen.take(event)) {
            EventAction.Pass -> Unit
            EventAction.Swallow -> scope.args[1] = null
            else -> {
                scope.args[1] = null
                onCoreThread("Failed to answer a press in Phoenix") { send(screen.perform(action)) }
            }
        }
    }

    /**
     * After Duskcord gave up, its views can still be on screen. The core doesn't know them, so an event on one of
     * them still may not reach it.
     */
    private fun keepFromCore(scope: HookScope) {
        try {
            val body = scope.args[1] as? ByteArray ?: return
            val event = ViewEvent.decode(body) ?: return
            if (NodeIds.isOurs(event.node)) scope.args[1] = null
        } catch (e: Throwable) {
            // An event that Duskcord can't read is none of its own
        }
    }

    /** A new `GuestHost` means a new core, whose views start from nothing. */
    @Synchronized
    /** Notes the names of Phoenix's views for the log file, see [ScreenSurvey]. Null on a Phoenix without such names. */
    private fun survey(table: PropTable): ScreenSurvey? = survey
        ?: table.keyOrNull("accessibilityId")?.let { key -> ScreenSurvey(key, log::i).also { survey = it } }

    private fun screenFor(guest: Any, table: PropTable, pages: PageHost): SettingsScreen {
        screen?.let { if (guestHost.get() === guest) return it }
        // The views of the old core went with it.
        tellShowing(Shows.NOTHING)
        guestHost = WeakReference(guest)
        coreHandler = coreHandlerOf(guest)
        if (coreHandler == null) log.w("Phoenix's core thread wasn't found, so Duskcord's rows can't be pressed")
        log.i("Duskcord reads the batches of a new core from batch $batches on")
        return SettingsScreen(table, pages, log::i, js, jsViews).also { screen = it }
    }

    /** The handler of the core's thread, a field of `GuestHost` with an obfuscated name. */
    private fun coreHandlerOf(guest: Any): Handler? {
        val handlers = guest.javaClass.declaredFields
            .filter { Handler::class.java.isAssignableFrom(it.type) && !Modifier.isStatic(it.modifiers) }
            .mapNotNull { field -> runCatching { field.isAccessible = true; field.get(guest) as? Handler }.getOrNull() }
        return handlers.firstOrNull { it.looper.thread.name == CORE_THREAD }
            ?: handlers.singleOrNull { it.looper != Looper.getMainLooper() }
    }

    /** Runs on the core's thread, where Phoenix's own batches go to `applyOps`. */
    private fun send(ops: List<UiOp>) {
        if (ops.isEmpty()) return
        val guest = guestHost.get() ?: return
        val bytes = UiOps.encode(ops)
        screen?.let(::noteShowing)
        giveOwn(guest, bytes)
        tellMissingProps()
        scheduleTicks()
    }

    // region Messages

    /** Hooks both ways between the core and the modules of Phoenix's Java side. Without them [messages] does nothing. */
    private fun installMessages() {
        val invoke = invoke
        val events = hostEventQueue()
        val numberOf = events?.parameterTypes?.get(1)?.declaredMethods?.singleOrNull { method ->
            method.parameterTypes.isEmpty() && method.returnType == Int::class.javaPrimitiveType
        }
        if (invoke == null || events == null || numberOf == null) {
            val missing = when {
                invoke == null -> "no way in for the core's calls"
                events == null -> "no queue for the events of its modules"
                else -> "events without a number"
            }
            log.w("Phoenix's bridge has $missing that Duskcord knows, so plugins don't see the messages of Discord")
            messages.stop()
            return
        }
        invoke.isAccessible = true
        events.isAccessible = true
        numberOf.isAccessible = true

        invoke.hook {
            before {
                // A message that waited comes through here again when it leaves
                if (releasing.get() == true || !messages.takesCalls) return@before
                val frame = args[0] as? ByteArray ?: return@before
                val guest = thisObject ?: return@before
                if (callingGuest.get() !== guest) callingGuest = WeakReference(guest)
                // The core gets no answer for now. Discord's answer finds it by the number of the request.
                messaging { if (messages.call(frame)) result = null }
            }
        }
        events.hook {
            before {
                if (!messages.takesEvents) return@before
                val event = args[1] ?: return@before
                val body = args[2] as? ByteArray ?: return@before
                messaging { messages.event(numberOf.invoke(event) as Int, body) }
            }
        }
        log.i("Hooked Phoenix's bridge: invoke, and ${events.name} for the events of its modules")
    }

    /**
     * The static method that queues an event of a module for the core: `(GuestHost, event, byte[], Function0,
     * Function0, ?, int)`, with Kotlin's mask of default arguments last. The event is an interface that tells its
     * number, and the bytes are its body, which for the gateway is a message as text.
     */
    private fun hostEventQueue(): Method? = guestHostClass.declaredMethods.singleOrNull { method ->
        val params = method.parameterTypes
        Modifier.isStatic(method.modifiers) &&
            method.returnType == Void.TYPE &&
            params.size == 7 &&
            params[0] == guestHostClass &&
            params[1].isInterface &&
            params[2] == ByteArray::class.java &&
            params[6] == Int::class.javaPrimitiveType
    }

    /** Hands [frame] to Phoenix's Java side, as the core would. Runs on [messageWorker]. */
    private fun release(frame: ByteArray) {
        val guest = callingGuest.get() ?: return
        val invoke = invoke ?: return
        releasing.set(true)
        try {
            invoke.invoke(guest, frame)
        } catch (e: Throwable) {
            log.w("A message that waited for Duskcord's scripts couldn't leave: ${(e.cause ?: e).javaClass.simpleName}")
        } finally {
            releasing.set(false)
        }
    }

    /** Runs [block], and keeps the scripts away from messages after it failed once. Phoenix's own work goes on. */
    private inline fun messaging(block: () -> Unit) {
        if (messagesBroken) return
        try {
            block()
        } catch (e: Throwable) {
            messagesBroken = true
            messages.stop()
            // Only the kind of the error and its place in Duskcord's code. Its text could hold a piece of a message.
            val place = e.stackTrace.firstOrNull { it.className.startsWith("app.duskcord") }
            log.w("Failed to hand a message to Duskcord's scripts (${e.javaClass.simpleName} at $place), so plugins don't see messages until the next start")
        }
    }

    // endregion

    // region Styles

    /**
     * The rules of the style sheets show on Phoenix's screens from now on. Comes from any thread. The views that are
     * on screen get them on the core's thread.
     */
    fun showStyles(rules: StyleSet) {
        styles.show(rules)
        val handler = styleHandler ?: return
        handler.post {
            styling {
                val guest = styledGuest.get() ?: return@styling
                // Through the painter, like every batch, so the theme knows what the views show
                styles.refresh()?.let { giveOwn(guest, it) }
            }
        }
    }

    /** What the style sheets add to the batch of Phoenix's core, or null. Runs on the core's thread. */
    private fun styleBatch(scope: HookScope): ByteArray? {
        var added: ByteArray? = null
        styling {
            val guest = scope.thisObject ?: return@styling
            val bytes = scope.args[0] as? ByteArray ?: return@styling
            val length = (scope.args[1] as? Int)?.takeIf { it in 0..bytes.size } ?: return@styling

            if (styledGuest.get() !== guest) {
                // A new core, whose views start from nothing
                styles.coreChanged()
                styledGuest = WeakReference(guest)
                styleHandler = Looper.myLooper()?.let(::Handler)
            }
            added = styles.restyle(bytes, length)
        }
        return added
    }

    /** Puts [ops] behind the ops of the batch. */
    private fun append(scope: HookScope, ops: ByteArray) {
        val bytes = scope.args[0] as? ByteArray ?: return
        val length = (scope.args[1] as? Int)?.takeIf { it in 0..bytes.size } ?: return
        val out = bytes.copyOf(length + ops.size)
        System.arraycopy(ops, 0, out, length, ops.size)
        scope.args[0] = out
        scope.args[1] = out.size
    }

    /** Runs [block], and keeps style sheets off Phoenix's screens after it failed once. Phoenix's own work goes on. */
    private inline fun styling(block: () -> Unit) {
        if (stylesBroken) return
        try {
            block()
        } catch (e: Throwable) {
            stylesBroken = true
            styles.stop()
            // The error says what went wrong in Duskcord's code. It holds nothing of a batch or a sheet.
            log.e("Failed to show the style sheets on Phoenix's screens, so they change nothing more until the next start", e)
        }
    }

    // endregion

    // region Themes

    /**
     * The colors of a theme, or Discord's own ones, show on Phoenix's screens from now on. Comes from any thread. The
     * views that are on screen get them on the core's thread.
     */
    fun showColors(colors: PhoenixColors) {
        painter.colors = colors
        val handler = paintHandler ?: return
        handler.post {
            painting {
                val guest = paintedGuest.get() ?: return@painting
                painter.lightPages = light
                for (batch in painter.flush()) giveOriginal(guest, batch)
            }
        }
    }

    /** Gives the batch of Phoenix's core the colors of the theme. Runs on the core's thread. */
    private fun paintBatch(scope: HookScope) = painting {
        val guest = scope.thisObject ?: return@painting
        val bytes = scope.args[0] as? ByteArray ?: return@painting
        val length = (scope.args[1] as? Int)?.takeIf { it in 0..bytes.size } ?: return@painting

        if (paintedGuest.get() !== guest) {
            // A new core, whose views start from nothing
            painter.coreChanged()
            paintedGuest = WeakReference(guest)
            paintHandler = Looper.myLooper()?.let(::Handler)
        }
        painter.lightPages = light
        val painted = painter.paint(bytes, length) ?: return@painting
        // The views from before this batch change first, as the batch may take some of them away
        for (batch in painted.before) giveOriginal(guest, batch)
        painted.batch?.let {
            scope.args[0] = it
            scope.args[1] = it.size
        }
    }

    /** Gives a batch of Duskcord's own views to Phoenix's Java side, in the colors of the theme. */
    private fun giveOwn(guest: Any, bytes: ByteArray) {
        var out = bytes
        if (guest === paintedGuest.get()) {
            painting {
                painter.lightPages = light
                val painted = painter.paint(bytes, bytes.size) ?: return@painting
                for (batch in painted.before) giveOriginal(guest, batch)
                painted.batch?.let { out = it }
            }
        }
        giveOriginal(guest, out)
    }

    private fun giveOriginal(guest: Any, bytes: ByteArray) {
        XposedBridge.invokeOriginalMethod(applyOps, guest, arrayOf(bytes, bytes.size))
    }

    /** Runs [block], and keeps themes off Phoenix's screens after it failed once. Phoenix's own work goes on. */
    private inline fun painting(block: () -> Unit) {
        if (paintBroken) return
        try {
            block()
        } catch (e: Throwable) {
            paintBroken = true
            painter.stop()
            // The error says what went wrong in Duskcord's code. It holds nothing of a batch.
            log.e("Failed to show the theme on Phoenix's screens, so they keep the colors they have until the next start", e)
        }
    }

    // endregion

    /** Tells the guards when Duskcord's views come into Phoenix's settings and when they leave. */
    private fun noteShowing(screen: SettingsScreen) = tellShowing(screen.shows)

    /**
     * A crash of Phoenix counts against the one whose views it had: [guard] for the pages that are written in Kotlin,
     * and the JS engine for its own.
     */
    private fun tellShowing(now: Shows) {
        val before = showing
        if (now == before) return
        showing = now
        when (before) {
            Shows.OWN -> guard?.hidden()
            Shows.JS -> jsShowing(false)
            Shows.NOTHING -> Unit
        }
        when (now) {
            Shows.OWN -> guard?.shown()
            Shows.JS -> jsShowing(true)
            Shows.NOTHING -> Unit
        }
    }

    private fun scheduleTicks() {
        val screen = screen ?: return
        val handler = coreHandler ?: return
        synchronized(this) {
            if (ticking || !screen.wantsTicks) return
            ticking = true
        }
        handler.postDelayed(tick, TICK_MS)
    }

    private fun onCoreThread(failure: String, block: () -> Unit) {
        val handler = coreHandler ?: return
        handler.post { guarded(failure, block) }
    }

    private fun tellMissingProps() {
        val missing = screen?.missingProps?.takeIf { it.isNotEmpty() } ?: return
        if (toldMissing) return
        toldMissing = true
        log.w("Phoenix lacks these props, so Duskcord's views go without them: ${missing.joinToString()}")
    }

    /** Runs [block], and stops changing Phoenix's screens after [MAX_FAILURES] failures. Phoenix's own work goes on. */
    private inline fun guarded(failure: String, block: () -> Unit) {
        if (broken) return
        try {
            block()
        } catch (e: Throwable) {
            // A batch Duskcord can't read says only where it stopped, so the message holds nothing of the user.
            log.e(if (e is WireException) "$failure: ${e.message}" else failure, if (e is WireException) null else e)
            val gaveUp = synchronized(this) {
                failures++
                (failures >= MAX_FAILURES && !broken).also { if (it) broken = true }
            }
            if (gaveUp) {
                log.w("Duskcord leaves Phoenix's settings alone until the next start")
                // Nothing shows what JS draws from here on
                synchronized(jsBatches) { jsBatches.clear() }
                js?.broke("Duskcord left Phoenix's settings alone")
            }
        }
    }
}
