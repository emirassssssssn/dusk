package app.duskcord.xposed.tweaks

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.res.XModuleResources
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import android.widget.Toast
import app.duskcord.xposed.DexFinder
import app.duskcord.xposed.DuskcordConstants
import app.duskcord.plugins.PluginStatesStore
import app.duskcord.xposed.Tweak
import app.duskcord.xposed.crashes.CrashStore
import app.duskcord.xposed.hook
import app.duskcord.xposed.intl.LanguageFile
import app.duskcord.logger
import app.duskcord.xposed.loadClassOrNull
import app.duskcord.xposed.logs.LogFiles
import app.duskcord.xposed.phoenix.Phoenix
import app.duskcord.xposed.phoenix.PhoenixBridge
import app.duskcord.xposed.phoenix.PhoenixLog
import app.duskcord.xposed.phoenix.PhoenixLogger
import app.duskcord.xposed.phoenix.PhoenixStartup
import app.duskcord.xposed.phoenix.discord.MessagesGuard
import app.duskcord.xposed.phoenix.discord.PhoenixMessages
import app.duskcord.xposed.phoenix.js.EngineGuard
import app.duskcord.xposed.phoenix.js.EngineSession
import app.duskcord.xposed.phoenix.js.PhoenixEngine
import app.duskcord.xposed.phoenix.js.PhoenixMethods
import app.duskcord.xposed.phoenix.js.ThemeMemory
import app.duskcord.xposed.phoenix.savesLogs
import app.duskcord.xposed.phoenix.screens.ScreensGuard
import app.duskcord.xposed.phoenix.settings.AndroidPageHost
import app.duskcord.xposed.phoenix.settings.PageTexts
import app.duskcord.xposed.phoenix.settings.PagesGuard
import app.duskcord.xposed.phoenix.settings.pageTexts
import app.duskcord.xposed.phoenix.settings.processCrashed
import app.duskcord.xposed.phoenix.style.StyleGuard
import app.duskcord.xposed.phoenix.theme.PaintGuard
import app.duskcord.xposed.phoenix.theme.PhoenixColors
import app.duskcord.xposed.phoenix.theme.PhoenixColorsFile
import app.duskcord.xposed.phoenix.ui.Layouts
import app.duskcord.xposed.phoenix.ui.PropTable
import app.duskcord.xposed.phoenix.wire.HostNames
import app.duskcord.xposed.tweak
import app.duskcord.xposed.tweaks.base.receiveActivity
import app.duskcord.xposed.tweaks.base.receiveContext
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry
import app.duskcord.xposed.tweaks.plugins.pluginPaths
import org.luckypray.dexkit.query.FindClass
import org.luckypray.dexkit.query.enums.StringMatchType
import java.io.File
import java.lang.ref.WeakReference

/**
 * Phoenix's host. Discord's launch code calls its `start(Application, boolean)` by name when Phoenix starts, for the
 * launcher activity or for a notification. So the name stays the same in every build.
 */
private const val HOST = "com.discord.nativeapp.FatClient"

/** Phoenix's bridge to its core, in each package Discord kept it in. Older builds lack `leyline`. */
private val GUEST_HOSTS = listOf(
    "com.discord.nativeapp.leyline.bridge.GuestHost",
    "com.discord.nativeapp.bridge.GuestHost",
)

/** Names that only Phoenix's prop table holds all of. It is a class with an obfuscated name. */
private val PROP_TABLE_NAMES =
    listOf("absolute", "accessibilityKeepsChildren", "navigate", "paneTitle", "press", "stackHeader", "uikitPush")

/** Where [DexFinder] keeps the classes that use all of [PROP_TABLE_NAMES]. */
private const val PROP_TABLE_KEY = "phoenix:propTableClasses"

/** Where [DexFinder] keeps the classes that build Phoenix's table of host names. */
private const val HOST_NAMES_KEY = "phoenix:hostNameClasses"

/** The table has thousands of places. A list with fewer is another one. */
private const val MIN_HOST_NAMES = 500

/** The activity on the screen, for the dialogs of Duskcord's pages. */
@Volatile
private var resumedActivity = WeakReference<Activity>(null)

/** Duskcord's JS engine, once it was made. It hears when the app comes to the screen and leaves it. */
@Volatile
private var jsSession: EngineSession? = null

/**
 * Starts Duskcord's parts in Discord's Phoenix client, the client without React Native. See `docs/phoenix.md`.
 *
 * Phoenix runs with the app's own application, so the parts that don't need React Native, such as the network engine,
 * get their context and start there as in the other client. Duskcord's bundle and its plugins need a JS engine, which
 * Phoenix doesn't have, so Duskcord brings one, see [PhoenixEngine]. When Phoenix starts, Duskcord opens Phoenix's
 * log file, starts that engine and lets [PhoenixBridge] add Duskcord's section to Phoenix's settings.
 */
val phoenixSupport by tweak {
    val host = classLoader.loadClassOrNull(HOST)
    val guestHost = GUEST_HOSTS.firstNotNullOfOrNull { classLoader.loadClassOrNull(it) }
    if (host == null && guestHost == null) {
        log.i("This Discord has no Phoenix client")
        Phoenix.log.drop()
        return@tweak
    }
    val plog = PhoenixLogger(log, Phoenix.log)

    val bridge = guestHost?.let { cls ->
        try {
            PhoenixBridge(cls, plog).also {
                it.install()
                Phoenix.bridge = it
            }
        } catch (e: Throwable) {
            plog.e("Failed to hook Phoenix's bridge for Duskcord's pages", e)
            null
        }
    }

    val startup = PhoenixStartup<Context, Activity>(
        onStart = { ctx, sign ->
            plog.i("$sign, so Duskcord starts its parts for Phoenix")
            // Does nothing if the app's own application gave the context, as it does in Discord 360.9 and 361.7
            receiveContext(ctx)
            networkController?.phoenixStarted()
            startPages(bridge, ctx, plog)
        },
        onActivity = { act -> receiveActivity(act) },
    )
    Phoenix.startup = startup
    val phoenix = PhoenixHooks(plog, startup)

    try {
        host?.let(phoenix::hookHost)
    } catch (e: Throwable) {
        plog.e("Failed to hook the start of Phoenix's host", e)
    }

    try {
        guestHost?.let(phoenix::hookBridge)
    } catch (e: Throwable) {
        plog.e("Failed to hook Phoenix's bridge", e)
    }

    // Phoenix's main activity comes before its bridge, so it is a sign of its own.
    withAppContext { ctx ->
        try {
            phoenix.watchActivities(ctx)
        } catch (e: Throwable) {
            plog.e("Failed to watch the activities of the app for Phoenix", e)
        }
    }
}

/**
 * Opens Phoenix's log file, reads Phoenix's prop table away from the main thread, then lets the bridge show Duskcord's
 * theme on Phoenix's screens, add Duskcord's pages and start the JS engine that draws them. Leaves the pages out after
 * Phoenix closed by a crash with them, see [PagesGuard], the engine after a crash with it, see [EngineGuard], and
 * the theme after a crash while themes were new, see [PaintGuard]. Style sheets change Phoenix's screens only with
 * the JS engine, as its scripts read the sheets, see [StyleGuard] for a crash with them.
 */
private fun Tweak.startPages(bridge: PhoenixBridge?, context: Context, plog: PhoenixLogger) {
    val app = context.applicationContext ?: context
    Thread({
        var styles = false
        var messages = false
        var screens = false
        try {
            val files = File(appInfo.dataDir, DuskcordConstants.FILES_DIR)
            val logs = LogFiles(File(files, "logs"), Process.myPid())
            if (savesLogs(File(files, "preferences.json"))) openPhoenixLog(app, logs) else Phoenix.log.drop()
            if (bridge == null) {
                plog.w("Phoenix's bridge isn't hooked, so Duskcord's pages stay out of its settings")
                return@Thread
            }

            val crashes = CrashStore(File(files, "crashes"))
            val theme = ThemeMemory(File(File(files, "phoenix"), "theme"))
            // Before the pages, as a theme shows without them too
            val table = readPropTable(plog)
            startThemes(bridge, app, files, crashes, table, theme, plog)

            val guard = PagesGuard(File(files, "phoenix"), DuskcordConstants.LOADER_VERSION, Process.myPid()) { pid ->
                processCrashed(app, pid, crashes)
            }
            when (guard.start()) {
                PagesGuard.Start.ALLOWED -> Unit
                PagesGuard.Start.TURNED_OFF -> {
                    plog.w("Phoenix closed by a crash while Duskcord's section was in its settings, so it stays out now")
                    tell(app, files) { it.pagesOff }
                    return@Thread
                }

                PagesGuard.Start.OFF -> {
                    plog.w("Duskcord's section stays out of Phoenix's settings until the next version, after a crash")
                    return@Thread
                }
            }

            if (table == null) {
                plog.w("Phoenix's prop table wasn't found, so Duskcord's pages stay out of its settings")
                return@Thread
            }
            val missing = table.missing(Layouts.REQUIRED)
            if (missing.isNotEmpty()) {
                plog.w("Phoenix lacks props that Duskcord's pages need: ${missing.joinToString()}")
                return@Thread
            }
            val assets = moduleAssets(modulePath, plog)
            val engineGuard = EngineGuard(File(files, "phoenix"), DuskcordConstants.LOADER_VERSION, Process.myPid()) { pid ->
                processCrashed(app, pid, crashes)
            }
            val engine = makeEngine(bridge, app, files, assets, engineGuard, theme, plog)
            val host = AndroidPageHost(
                context = app,
                log = log,
                logFiles = logs,
                dataDir = appInfo.dataDir,
                saveLogs = { on -> if (on) openPhoenixLog(app, logs) else Phoenix.log.close() },
                activity = { resumedActivity.get() },
                asset = assets,
                engineOff = engine == null && engineGuard.off,
                allowEngine = engineGuard::allow,
                themeChosen = { id -> showChosenTheme(bridge, files, id, plog) },
            )
            bridge.start(table, host, guard, engine?.session) { on -> engine?.showing(on) }
            val drawnBy = if (engine == null) "Duskcord draws them itself" else "its JS engine draws them"
            plog.i("Duskcord's pages are ready for Phoenix's settings, with ${table.size} props, and $drawnBy")
            if (engine != null) {
                styles = startStyles(bridge, app, files, crashes, table, plog)
                messages = startMessages(bridge, app, files, crashes, engine, plog)
                screens = startScreens(bridge, app, files, crashes, table, plog)
                engine.start()
                jsSession = engine.session
            }
        } catch (e: Throwable) {
            plog.e("Failed to prepare Duskcord's pages for Phoenix", e)
        } finally {
            // No scripts hand over rules then, so the batches needn't be read for them
            if (!styles) bridge?.styles?.stop()
            // And no scripts want messages
            if (!messages) bridge?.messages?.stop()
            // And no plugins change Phoenix's own screens, so its batches needn't be kept for them
            if (!screens) bridge?.screens?.stop()
        }
    }, "Duskcord Phoenix").apply { isDaemon = true }.start()
}

/**
 * Lets Duskcord's theme show on the screens that Phoenix draws itself, with the colors that the bundle left for
 * Phoenix, see `duskcord.themes.setPhoenixColors`. The bundle that runs in Phoenix sends them again once it started.
 */
private fun Tweak.startThemes(
    bridge: PhoenixBridge,
    context: Context,
    files: File,
    crashes: CrashStore,
    table: PropTable?,
    theme: ThemeMemory,
    plog: PhoenixLogger,
) {
    val painter = bridge.painter
    if (table == null) {
        painter.stop()
        plog.w("Phoenix's prop table wasn't found, so themes don't show on Phoenix's screens")
        return
    }

    val guard = PaintGuard(File(files, "phoenix"), DuskcordConstants.LOADER_VERSION, Process.myPid()) { pid ->
        processCrashed(context, pid, crashes)
    }
    when (guard.start()) {
        PaintGuard.Start.ALLOWED -> Unit
        PaintGuard.Start.TURNED_OFF -> {
            painter.stop()
            plog.w("Phoenix closed by a crash while a theme was new on its screens, so themes stay off them now")
            tell(context, files) { it.themesOff }
            return
        }

        PaintGuard.Start.OFF -> {
            painter.stop()
            plog.w("Themes stay off Phoenix's screens until the next version, after a crash")
            return
        }
    }

    PluginStatesStore.ensureLoaded(pluginPaths(appInfo.dataDir))
    val kept = PhoenixColorsFile(File(files, PhoenixColors.FILE_NAME)).read()
    // Recovery mode has to look like Discord, whatever the theme is
    val colors = if (PluginStatesStore.isDefaultsBoot) kept.withoutTheme() else kept

    theme.base?.let { painter.guess = it }
    painter.onBase = { name ->
        theme.setBase(name)
        bridge.tellBase(name)
    }
    painter.colors = colors
    painter.start(table, guard)

    val what = when {
        colors.paints -> "a theme"
        colors.isEmpty -> "no colors yet, as no bundle of this Duskcord left any"
        else -> "Discord's own colors"
    }
    plog.i("Phoenix's screens start with $what")
}

/**
 * Lets the style sheets change the screens that Phoenix draws itself, with the rules that Duskcord's scripts hand
 * over, see `duskcord.phoenix.styles.set`. Tells the user when a crash turned a set of rules off.
 */
private fun startStyles(
    bridge: PhoenixBridge,
    context: Context,
    files: File,
    crashes: CrashStore,
    table: PropTable,
    plog: PhoenixLogger,
): Boolean {
    val guard = StyleGuard(File(files, "phoenix"), Process.myPid()) { pid -> processCrashed(context, pid, crashes) }
    if (guard.start()) {
        plog.w("Phoenix closed by a crash while style rules were new on its screens, so those rules stay off them now")
        tell(context, files) { it.styleRulesOff }
    }
    bridge.styles.start(table, guard, bridge.messages.facts)
    return true
}

/**
 * Lets Duskcord's scripts get the messages of Discord in Phoenix: the one that the user sends, before it leaves, and
 * what the gateway tells about messages, see [PhoenixMessages]. Tells the user when a crash turned that off.
 */
private fun startMessages(
    bridge: PhoenixBridge,
    context: Context,
    files: File,
    crashes: CrashStore,
    engine: PhoenixEngine,
    plog: PhoenixLogger,
): Boolean {
    if (bridge.messages.stopped) return false

    val guard = MessagesGuard(File(files, "phoenix"), DuskcordConstants.LOADER_VERSION, Process.myPid()) { pid ->
        processCrashed(context, pid, crashes)
    }
    when (guard.start()) {
        MessagesGuard.Start.ALLOWED -> Unit
        MessagesGuard.Start.TURNED_OFF -> {
            plog.w("Phoenix closed by a crash while plugins got the messages of Discord, so they get none now")
            tell(context, files) { it.messagesOff }
            return false
        }

        MessagesGuard.Start.OFF -> {
            plog.w("Plugins get no messages of Discord in Phoenix until the next version, after a crash")
            return false
        }
    }

    val names = readHostNames(plog) ?: return false
    bridge.messages.start(names, guard) { method, args ->
        // Throws if the scripts can't get the call, which the caller takes as a no
        engine.session.call(PhoenixMessages.MODULE, method, args)
        true
    }
    return true
}

/**
 * Lets Duskcord's plugins change the screens that Phoenix draws itself, see
 * [app.duskcord.xposed.phoenix.screens.PhoenixScreens]: their own views among Phoenix's, views of Phoenix that they
 * hide, and the events of both. Tells the user when a crash turned that off.
 */
private fun startScreens(
    bridge: PhoenixBridge,
    context: Context,
    files: File,
    crashes: CrashStore,
    table: PropTable,
    plog: PhoenixLogger,
): Boolean {
    val guard = ScreensGuard(File(files, "phoenix"), DuskcordConstants.LOADER_VERSION, Process.myPid()) { pid ->
        processCrashed(context, pid, crashes)
    }
    val off = when (guard.start()) {
        ScreensGuard.Start.ALLOWED -> false
        ScreensGuard.Start.TURNED_OFF -> {
            plog.w("Phoenix closed by a crash while plugins changed its own screens, so they leave them alone now")
            tell(context, files) { it.screensOff }
            true
        }

        ScreensGuard.Start.OFF -> {
            plog.w("Plugins leave Phoenix's own screens alone until the next version, after a crash")
            true
        }
    }
    bridge.startScreens(table, guard, off)
    return !off
}

/**
 * Phoenix's table of host names is a static array of the class whose code joins it from long texts. The texts hold
 * the pieces of [HostNames.ANCHORS]. The log file says why it wasn't found.
 */
private fun readHostNames(plog: PhoenixLogger): HostNames? {
    val classes = DexFinder.findValue(
        HOST_NAMES_KEY,
        { names: List<String> -> names.joinToString(",") },
        { text -> text.split(',').filter(String::isNotEmpty) },
    ) {
        HostNames.ANCHORS.flatMap { anchor ->
            findClass(FindClass().apply { matcher { addUsingString(anchor, StringMatchType.Contains) } }).map { it.name }
        }.distinct()
    }
    if (classes == null) {
        plog.w("DexKit couldn't search Discord's code for Phoenix's host names, so plugins don't see messages")
        return null
    }

    for (name in classes) {
        val names = runCatching {
            val field = Class.forName(name, false, DexFinder.classLoader).declaredFields.singleOrNull {
                java.lang.reflect.Modifier.isStatic(it.modifiers) && it.type == Array<String>::class.java
            } ?: return@runCatching null
            field.isAccessible = true
            (field.get(null) as? Array<*>)?.map { it as? String ?: "" }
        }.getOrNull() ?: continue
        if (names.size < MIN_HOST_NAMES) continue
        val table = HostNames(names)
        if (table.known) return table
    }
    plog.w("${classes.size} classes build Phoenix's host names, none with a table that Duskcord can read, so plugins don't see messages")
    return null
}

/**
 * The user chose a theme on a page that the loader draws, so without Duskcord's scripts. Only the scripts can make the
 * colors of a theme. So Phoenix's screens keep the colors that are kept if they are the ones of this theme, and get
 * Discord's own colors otherwise, until a bundle made the colors of the theme.
 */
private fun showChosenTheme(bridge: PhoenixBridge, files: File, id: String?, plog: PhoenixLogger) {
    try {
        val file = PhoenixColorsFile(File(files, PhoenixColors.FILE_NAME))
        val kept = file.read()
        if (kept.theme == id) return

        val plain = kept.withoutTheme()
        file.write(plain)
        bridge.showColors(plain)
        plog.i("The theme changed without Duskcord's scripts, so Phoenix's screens show Discord's own colors for now")
    } catch (e: Exception) {
        plog.w("The colors for Phoenix couldn't follow the new theme (${e.javaClass.simpleName})")
    }
}

/**
 * Sends Duskcord's lines about Phoenix to a log file of Settings > Duskcord > Log files, the lines since the start of
 * the process first. Only while "Save logs to a file" is on, as for the console's files.
 */
private fun openPhoenixLog(context: Context, logs: LogFiles) {
    Phoenix.log.open(phoenixLogHeader(context)) { logs.append(it) }
}

/** Tells the user something with a toast, in the language of Duskcord's pages. */
private fun tell(context: Context, files: File, text: (PageTexts) -> String) {
    val texts = LanguageFile(File(files, "language.json")).read().pageTexts
    Handler(Looper.getMainLooper()).post { Toast.makeText(context, text(texts), Toast.LENGTH_LONG).show() }
}

/**
 * Makes Duskcord's JS engine, which runs the bundle and its plugins in Phoenix as React Native does in the other
 * client. Null if it stays off: after Phoenix closed by a crash with it, or in a module without its scripts.
 * Duskcord's pages that are written in Kotlin show then.
 */
private fun makeEngine(
    bridge: PhoenixBridge,
    context: Context,
    files: File,
    assets: (String) -> ByteArray?,
    guard: EngineGuard,
    theme: ThemeMemory,
    plog: PhoenixLogger,
): PhoenixEngine? {
    when (guard.start()) {
        EngineGuard.Start.ALLOWED -> Unit
        EngineGuard.Start.TURNED_OFF -> {
            val doing = if (guard.crashedIn == EngineGuard.Phase.STARTING) "started" else "showed its views"
            plog.w("Phoenix closed by a crash while Duskcord's JS engine $doing, so the engine stays off now")
            tell(context, files) { it.engineOff }
            return null
        }

        EngineGuard.Start.OFF -> {
            plog.w("Duskcord's JS engine stays off after a crash, until the user turns it on or the next version comes")
            return null
        }
    }

    val layer = assets(EngineSession.LAYER_NAME)
    val bundle = assets(EngineSession.BUNDLE_NAME)
    if (layer == null || bundle == null) {
        plog.w("The module has no scripts for Phoenix, so Duskcord draws its pages itself")
        return null
    }

    PhoenixMethods(context, { resumedActivity.get() }, bridge, theme, plog).register(DuskcordBridgeRegistry)
    return PhoenixEngine(
        bridge = bridge,
        log = plog,
        console = logger("phoenixJs"),
        layer = layer,
        bundle = bundle,
        guard = guard,
        theme = theme,
        stopped = { tell(context, files) { it.engineStopped } },
    ).also {
        // Older versions saved pictures here. Phoenix reads them from their addresses now
        runCatching { File(context.cacheDir, "duskcord-phoenix-pictures").deleteRecursively() }
    }
}

/** Reads the files of the module's `assets/phoenix`, such as Duskcord's logo and changelog. */
private fun moduleAssets(modulePath: String, plog: PhoenixLogger): (String) -> ByteArray? {
    val assets = try {
        XModuleResources.createInstance(modulePath, null).assets
    } catch (e: Throwable) {
        plog.w("The module's assets can't be read for Duskcord's pages", e)
        null
    }
    return { name -> runCatching { assets?.open("phoenix/$name")?.use { it.readBytes() } }.getOrNull() }
}

/** Like the first line of the console's files, with what runs. */
@Suppress("DEPRECATION")
private fun phoenixLogHeader(context: Context): String {
    val discord = runCatching {
        val info = context.packageManager.getPackageInfo(context.packageName, 0)
        val code = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) info.longVersionCode else info.versionCode
        "Discord ${info.versionName} ($code)"
    }.getOrDefault("Discord")
    val android = "Android ${Build.VERSION.RELEASE} (SDK ${Build.VERSION.SDK_INT})"
    val started = PhoenixLog.stamp(System.currentTimeMillis())
    val duskcord = "Duskcord ${DuskcordConstants.LOADER_VERSION}"
    return "--- $duskcord, $discord, $android, in Discord's Phoenix client. Log started $started ---\n"
}

/**
 * The table is a static array of a class that uses all of [PROP_TABLE_NAMES]. A name's place in it is its key. The log
 * file says why it wasn't found.
 */
private fun readPropTable(plog: PhoenixLogger): PropTable? {
    val started = SystemClock.elapsedRealtime()
    val find = FindClass().apply { matcher { usingEqStrings(PROP_TABLE_NAMES) } }
    val classes = DexFinder.findValue(
        PROP_TABLE_KEY,
        { names: List<String> -> names.joinToString(",") },
        { text -> text.split(',').filter(String::isNotEmpty) },
    ) { findClass(find).map { it.name } }
    val took = SystemClock.elapsedRealtime() - started
    if (classes == null) {
        plog.w("DexKit couldn't search Discord's code for Phoenix's prop table")
        return null
    }
    val name = classes.singleOrNull()
    if (name == null) {
        plog.w("${classes.size} classes use all names of Phoenix's prop table: ${classes.joinToString()}")
        return null
    }

    val table = Class.forName(name, false, DexFinder.classLoader)
    val field = table.declaredFields.singleOrNull {
        java.lang.reflect.Modifier.isStatic(it.modifiers) && it.type == Array<String>::class.java
    }
    if (field == null) {
        plog.w("$name, the class of Phoenix's prop table, has no single array of names")
        return null
    }
    field.isAccessible = true
    val names = (field.get(null) as? Array<*>)?.map { it as? String ?: return null } ?: return null
    plog.i("Phoenix's prop table is $name, with ${names.size} names, found in $took ms")
    return PropTable(names).takeIf { it.hasAll(PROP_TABLE_NAMES) }
}

private class PhoenixHooks(private val log: PhoenixLogger, private val startup: PhoenixStartup<Context, Activity>) {
    /** Both `start` methods of the host lead to the one with the boolean. Each start counts once. */
    fun hookHost(host: Class<*>) {
        val starts = host.declaredMethods.filter { method ->
            method.name == "start" && method.parameterTypes.firstOrNull() == Application::class.java
        }
        if (starts.isEmpty()) {
            log.w("Phoenix's host has no start method that Duskcord knows")
            return
        }
        for (start in starts) {
            start.hook {
                before { (args.firstOrNull() as? Application)?.let(startup::hostStarts) }
            }
        }
        log.i("Hooked the start of Phoenix's host")
    }

    /** Also a start for a notification makes the bridge, without any activity. */
    fun hookBridge(guestHost: Class<*>) {
        for (constructor in guestHost.declaredConstructors) {
            constructor.hook {
                after {
                    val context = args.firstOrNull() as? Context ?: return@after
                    startup.bridgeCreated(context.applicationContext ?: context)
                }
            }
        }
    }

    /** The context is the app's own application, which has no application context yet. */
    fun watchActivities(context: Context) {
        val app = context as? Application ?: context.applicationContext as? Application ?: return
        app.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
            /** How many activities show. The app is on the screen while there is one. */
            private var shown = 0

            override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) =
                startup.activityCreated(activity, activity.javaClass.name, activity.application ?: app)

            override fun onActivityStarted(activity: Activity) {
                if (shown++ == 0) jsSession?.appState(true)
            }

            override fun onActivityResumed(activity: Activity) {
                resumedActivity = WeakReference(activity)
            }

            override fun onActivityPaused(activity: Activity) {
                if (resumedActivity.get() === activity) resumedActivity = WeakReference(null)
            }
            override fun onActivityStopped(activity: Activity) {
                shown = (shown - 1).coerceAtLeast(0)
                if (shown == 0) jsSession?.appState(false)
            }
            override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
            override fun onActivityDestroyed(activity: Activity) = Unit
        })
    }
}
