package app.duskcord.xposed.phoenix.js

import app.duskcord.xposed.phoenix.discord.ChatLink
import app.duskcord.xposed.phoenix.style.StyleRules
import app.duskcord.xposed.phoenix.style.StyleSet
import java.io.File

/**
 * Stands in for the app around the JS engine: Duskcord's bridge with the answers of a fresh install, a clock that
 * only the test moves, and what JS drew. The engine's own thread is the thread of the test.
 *
 * The engine counts its own stack, so everything that touches it has to run on a thread with enough of it, see
 * [onEngineThread].
 */
internal class FakeApp(
    private val bundle: File = builtBundle(),
    /** Whether the plugins that `:bundle` builds are installed and on, as from a repository. */
    private val withPlugins: Boolean = false,
    /** Plugins of a test, each with its manifest and its script. They are installed and on like the built ones. */
    private val ownPlugins: List<Pair<Map<*, *>, String>> = emptyList(),
    /** Plugins of the bundle itself that the user turned on, by their ids. */
    private val turnedOn: List<String> = emptyList(),
) : BridgeCalls, EngineRunner, EngineOwner, ViewSink {
    val logs = ArrayList<Pair<Int, String>>()

    /** What the engine said about scripts that it couldn't run to their end. */
    val troubles = ArrayList<String>()

    /** Texts of `duskcord.alertError`, the dialog that Duskcord shows when something went wrong at its start. */
    val alerts = ArrayList<String>()

    /** How often JS called each bridge method. */
    val calls = LinkedHashMap<String, Int>()

    /** Bridge methods that JS called and that this class has no answer for. */
    val missing = LinkedHashSet<String>()

    /** The files that JS wrote through `duskcord.fs`. */
    val files = HashMap<String, String>()

    /** The batches of views that JS sent, as they came. */
    val batches = ArrayList<JsBatch>()

    /** Where the views of JS go, if the test has a Phoenix. */
    var phoenix: ViewSink? = null

    /** Texts that JS showed as toasts. */
    val toasts = ArrayList<String>()

    /** The links to chats that Phoenix's activity got. */
    val links = ArrayList<String>()

    /** The themes that the engine was told, true for the light one. */
    val themes = ArrayList<Boolean>()

    /** The themes of Discord that the engine was told, by Discord's names for them. */
    val bases = ArrayList<String>()

    /** What `duskcord.phoenix.base` answers: the theme of Discord of last time, or null if the app never could tell. */
    var base: String? = null

    /** The colors for Phoenix's screens that JS sent, as they came, and whether each was to be kept. */
    val phoenixColors = ArrayList<Pair<String, Boolean>>()

    /** The rules of the style sheets for Phoenix's screens that JS sent, as they came. */
    val phoenixStyles = ArrayList<StyleSet>()

    /** What the stand-in for Phoenix refused of the views of JS, see [FakePhoenix]. */
    val faults = ArrayList<String>()

    /** Why the engine stopped, if it did. */
    var stoppedFor: String? = null
        private set

    /** How often JS kept a page that the user went back from. */
    var settled = 0
        private set

    /** Milliseconds of the clock that JS sees. */
    var now = 0.0
        private set

    private var wakeAt = Double.POSITIVE_INFINITY
    private var wakeWork: (() -> Unit)? = null
    private val posted = ArrayDeque<() -> Unit>()

    /** Answers for single methods, before the ones of this class. */
    var answer: (method: String, args: List<Any?>) -> Map<String, Any?>? = { _, _ -> null }

    val session = EngineSession(this, this, this, this, clock = { now })

    private val plugins = ArrayList<Map<String, Any?>>()

    /** The ids of the plugins that [withPlugins] installed. */
    val installedPlugins = ArrayList<String>()
    private val states = HashMap<String, Any?>()

    /** The ids of the plugins that the app keeps as turned on. */
    val enabledPlugins: Set<String> get() = states.filterValues { (it as? Map<*, *>)?.get("enabled") == true }.keys
    private var repositories: Any? = ArrayList<Any?>()

    /** The two lists of Discord's drawables that the layer asks for, see [drawablesFor]. */
    private var drawables: Map<String, Any?> = emptyMap()

    val errors get() = troubles + logs.filter { it.first >= JsEngine.LEVEL_ERROR }.map { it.second }

    /** Loads the layer and the bundle and starts them, as the app does. Returns whether both scripts ran. */
    fun start(): Boolean {
        val manifest = PlainJson.parse(File(bundle, "manifest.json").readText()) as Map<*, *>
        val version = manifest["version"] as String
        plugins += plugin(mapOf("id" to "duskcord.api", "name" to "Duskcord Plugin API", "author" to "Valenced"), API_VERSION, essential = true, api = true)
        plugins += plugin(mapOf("id" to "discord", "name" to "Discord", "author" to "Discord"), "361.7", essential = true, api = true)
        for (item in manifest["plugins"] as List<*>) {
            item as Map<*, *>
            plugins += plugin(item, version, essential = item["essential"] == true, enabledByDefault = item["enabledByDefault"] == true)
            if (item["id"] in turnedOn) {
                states[item["id"] as String] =
                    mapOf("enabled" to true, "requiredByUser" to true, "pendingReload" to false, "startedLate" to false)
            }
        }
        val scripts = ArrayList<String>()
        for ((installed, script) in (if (withPlugins) builtPlugins() else emptyList()) + ownPlugins) {
            plugins += plugin(installed, version, internal = false, script = script)
            states[installed["id"] as String] =
                mapOf("enabled" to true, "requiredByUser" to false, "pendingReload" to false, "startedLate" to false)
            installedPlugins += installed["id"] as String
            scripts += script
        }

        val layer = File(bundle, EngineSession.LAYER_NAME).readText()
        val duskcord = File(bundle, EngineSession.BUNDLE_NAME).readText()
        drawables = drawablesFor(scripts + layer + duskcord)
        return session.start(layer, duskcord)
    }

    /**
     * Lets [ms] of the clock pass. Runs the work that waits for the engine's thread, and JS whenever a timer of it is
     * due, and jumps over the time in between.
     */
    fun settle(ms: Double = 1000.0) {
        val end = now + ms
        while (true) {
            val work = posted.removeFirstOrNull()
            if (work != null) {
                work()
                continue
            }
            val next = wakeAt
            if (session.failed || next > end) break
            if (next > now) now = next
            wakeAt = Double.POSITIVE_INFINITY
            wakeWork?.invoke()
        }
        now = end
        // Here and not where it happened, as JS would catch it there
        check(faults.isEmpty()) { "Phoenix refused views of JS: $faults" }
    }

    // region The engine's thread

    override fun post(work: () -> Unit) {
        posted += work
    }

    override fun wake(delayMs: Long, work: () -> Unit) {
        wakeAt = now + delayMs
        wakeWork = work
    }

    // endregion

    // region What the engine tells the app

    override fun console(level: Int, text: String) {
        logs += level to text.replace(COLORS, "")
    }

    override fun trouble(text: String) {
        troubles += text
    }

    override fun stopped(reason: String) {
        stoppedFor = reason
    }

    override fun theme(light: Boolean) {
        themes += light
    }

    override fun base(name: String) {
        bases += name
    }

    // endregion

    // region The views of JS

    override fun batch(batch: JsBatch) {
        batches += batch
        toPhoenix { it.batch(batch) }
    }

    override fun settled() {
        settled++
        toPhoenix { it.settled() }
    }

    override fun failed() = toPhoenix { it.failed() }

    /** These calls come from inside scripts, which would take an error for one of their own. So [settle] tells it. */
    private fun toPhoenix(tell: (ViewSink) -> Unit) {
        try {
            phoenix?.let(tell)
        } catch (e: Throwable) {
            faults += e.toString()
        }
    }

    // endregion

    // region Duskcord's bridge

    override fun sync(name: String, args: List<Any?>): Map<String, Any?> {
        calls[name] = (calls[name] ?: 0) + 1
        return answer(name, args) ?: answerOf(name, args)
    }

    /** Takes a call whose answer comes later, such as a question to the user, and returns whether it did. */
    var answerLater: (method: String, args: List<Any?>, complete: (Map<String, Any?>) -> Unit) -> Boolean = { _, _, _ -> false }

    override fun async(name: String, args: List<Any?>, complete: (Map<String, Any?>) -> Unit) {
        if (!answerLater(name, args, complete)) complete(sync(name, args))
    }

    private fun result(value: Any?) = mapOf("result" to value)

    /** The plugin system answers inside a second envelope. */
    private fun pluginResult(value: Any?) = result(mapOf("result" to value))

    private fun answerOf(method: String, args: List<Any?>): Map<String, Any?> = when (method) {
        "duskcord.info" -> result(mapOf("name" to "Test", "version" to 1))
        "duskcord.fs.getConstants" -> result(mapOf("data" to "/data", "files" to "/data/files", "cache" to "/data/cache"))
        "duskcord.fs.exists" -> result(files.containsKey(args[0]))
        "duskcord.fs.read" -> files[args[0]]?.let(::result) ?: mapOf("error" to "No such file: ${args[0]}")
        "duskcord.fs.write" -> result(null).also { files[args[0] as String] = args[1] as String }
        "duskcord.fs.delete" -> result(files.remove(args[0]) != null)
        "duskcord.fs.move" -> {
            val text = files.remove(args[0])
            if (text == null) mapOf("error" to "No such file: ${args[0]}") else result(null).also { files[args[1] as String] = text }
        }

        "duskcord.alertError" -> result(null).also { alerts += args[0].toString() }

        "duskcord.plugins.getConstants" -> pluginResult(
            mapOf(
                "storageRootPath" to "/data/files/duskcord/plugins/storage",
                "distRootPath" to "/data/files/duskcord/plugins/dist",
                "defaultsOnlySlot" to ":defaults",
            ),
        )

        "duskcord.plugins.list" -> pluginResult(plugins)
        "duskcord.plugins.states.read" -> pluginResult(mapOf("primary" to states))
        "duskcord.plugins.states.getSlots" -> pluginResult(mapOf("active" to "primary", "slots" to listOf("primary")))
        "duskcord.plugins.states.update" -> pluginResult(args[2]).also { if (args[0] == "primary") states[args[1] as String] = args[2] }
        "duskcord.plugins.setEnabled" -> pluginResult(null).also {
            states[args[0] as String] = mapOf(
                "enabled" to args[1],
                "requiredByUser" to (args[1] == true && args.getOrNull(2) == true),
                "pendingReload" to false,
                "startedLate" to false,
            )
        }

        "duskcord.plugins.stop", "duskcord.plugins.restart", "duskcord.plugins.stopping", "duskcord.plugins.uninstall",
        "duskcord.plugins.setHeld", "duskcord.plugins.states.setActiveSlot",
        -> pluginResult(null)

        "duskcord.plugins.repos.list" -> pluginResult(repositories)
        "duskcord.plugins.repos.set" -> pluginResult(null).also { repositories = args[0] }
        "duskcord.plugins.repos.listPlugins" -> pluginResult(emptyList<Any?>())
        "duskcord.plugins.repos.listThemes" -> pluginResult("{}")
        "duskcord.plugins.repos.refresh" -> pluginResult(mapOf("errors" to emptyList<Any?>()))
        "duskcord.plugins.listUpdates" -> pluginResult(emptyList<Any?>())

        "duskcord.network.getReport" -> result(null)
        "duskcord.network.getReportText" -> result("")
        "duskcord.updates.fetch" -> result(mapOf("state" to "missing"))
        "duskcord.logs.list" -> result(mapOf("files" to emptyList<Any?>()))
        "duskcord.crashes.list" ->
            result(mapOf("exitsSupported" to true, "exits" to emptyList<Any?>(), "records" to emptyList<Any?>(), "clearedAt" to null))

        "duskcord.link.take" -> result(mapOf("state" to "idle", "canRelink" to false, "messages" to emptyList<Any?>()))

        "duskcord.network.setEnabled", "duskcord.network.setSecureDns", "duskcord.network.recheck", "duskcord.logs.append",
        "duskcord.crashes.record", "duskcord.crashes.clear", "duskcord.themes.setColors", "duskcord.voice.setLeaveOnClose",
        "duskcord.app.reload", "duskcord.devtools.highlight", "duskcord.__callableReturn",
        -> result(null)

        "duskcord.phoenix.window" -> result(
            mapOf(
                "width" to 411, "height" to 914, "scale" to 2.625, "fontScale" to 1, "sdk" to 36,
                "discord" to "361.7", "build" to "361007", "locale" to "tr-TR",
            ),
        )

        "duskcord.phoenix.theme" -> result("dark")
        "duskcord.phoenix.base" -> result(base)
        "duskcord.themes.setPhoenixColors" -> result(null).also { phoenixColors += (args[0] as String) to (args[1] == true) }
        "duskcord.phoenix.styles.set" -> StyleRules.read(args[0]).let { set ->
            phoenixStyles += set
            result(set.rules.size)
        }

        "duskcord.phoenix.styles.state" -> result(
            mapOf("on" to true, "rules" to (phoenixStyles.lastOrNull()?.rules?.size ?: 0), "views" to 0, "waiting" to false, "off" to false),
        )

        "duskcord.phoenix.styles.names" -> result(emptyList<Any?>())
        "duskcord.phoenix.network" -> result(mapOf("connected" to true, "metered" to false, "kind" to "wifi"))
        "duskcord.phoenix.toast" -> result(null).also { toasts += args[0].toString() }
        "duskcord.phoenix.discord.open" -> result(ChatLink.of(args[0], args[1], args[2])?.let(links::add) ?: false)
        "duskcord.phoenix.clipboard.get" -> result(files[":clipboard"].orEmpty())
        "duskcord.phoenix.clipboard.set" -> result(null).also { files[":clipboard"] = args[0].toString() }
        "duskcord.phoenix.fetch" -> result(mapOf("error" to "The test has no network", "kind" to "network"))

        "duskcord.phoenix.drawables" -> result(drawables)

        // An app whose Phoenix lets no script change its own screens. A test that is about them answers itself.
        "duskcord.phoenix.views.state" -> result(mapOf("on" to false, "epoch" to 0))

        // Without an answer, JS keeps what its engine gives
        "duskcord.phoenix.header", "duskcord.phoenix.formatDate", "duskcord.phoenix.formatNumber",
        "duskcord.phoenix.collationKey", "duskcord.phoenix.alert", "duskcord.phoenix.closeAlert", "duskcord.phoenix.openUrl", "duskcord.phoenix.openAppSettings",
        "duskcord.phoenix.share", "duskcord.phoenix.vibrate", "duskcord.phoenix.hideKeyboard", "duskcord.phoenix.cancelFetch",
        // An app of before these methods. A test that is about messages answers them itself.
        "duskcord.phoenix.showing", "duskcord.phoenix.discord.want", "duskcord.phoenix.discord.answer",
        -> result(null)

        else -> mapOf("error" to "The test has no method $method").also { missing += method }
    }

    // endregion

    /** A plugin as the app lists it, from its manifest. */
    private fun plugin(
        manifest: Map<*, *>,
        version: String,
        essential: Boolean = false,
        enabledByDefault: Boolean = false,
        api: Boolean = false,
        internal: Boolean = true,
        script: String? = null,
    ): Map<String, Any?> {
        val id = manifest["id"] as String
        val dependencies = LinkedHashMap<String, Any?>()
        for ((name, dependency) in manifest["dependencies"] as? Map<*, *> ?: emptyMap<Any?, Any?>()) {
            dependency as Map<*, *>
            dependencies[name as String] = mapOf("version" to (dependency["version"] ?: "*"), "optional" to (dependency["optional"] == true))
        }
        if (id !in RESERVED) for (name in RESERVED) dependencies.putIfAbsent(name, mapOf("version" to "*", "optional" to false))

        val numbers = (manifest["version"] as? String ?: version).substringBefore('-').split('.').map(String::toInt)
        return mapOf(
            "manifest" to mapOf(
                "id" to id,
                "name" to manifest["name"],
                "description" to (manifest["description"] ?: ""),
                "author" to (manifest["author"] ?: ""),
                "contributors" to (manifest["contributors"] ?: emptyList<Any?>()),
                "icon" to manifest["icon"],
                "dependencies" to dependencies,
                "version" to mapOf("nums" to numbers, "label" to null),
            ),
            "script" to script,
            "internal" to internal,
            "essential" to essential,
            "enabledByDefault" to enabledByDefault,
            "api" to api,
            "source" to null,
            "hasStub" to false,
            "unsatisfiedOptionalDependencies" to emptyList<Any?>(),
            "errors" to emptyList<Any?>(),
        )
    }

    companion object {
        private const val API_VERSION = "1.4.0"
        private val RESERVED = listOf("duskcord.api", "discord")
        private val COLORS = Regex("\u001b\\[\\d+m")

        /** An icon of Discord, as scripts name it: `CopyIcon`, or `CircleCheckIcon-primary` for a part of one. */
        private val ICON_NAME = Regex("""\b[A-Z][A-Za-z0-9]*Icon(?:-primary|-secondary)?\b""")

        /** An image that a script asks for by its name. */
        private val ASSET_CALL = Regex("""getAsset(?:Id)?ByName\("([^"]+)"""")

        /** The drawable that [drawablesFor] makes up for the image [name]. */
        fun drawableOf(name: String) = "res://ic_test_" + name.lowercase().replace("-", "")

        /**
         * The two lists that Discord ships for Phoenix, as `duskcord.phoenix.drawables` gives them: which drawable
         * stands for which image of the other client, and the size of each. Discord's own lists stay out of this
         * repository, so these are made up, for every image that [scripts] name.
         */
        fun drawablesFor(scripts: List<String>): Map<String, Any?> {
            val names = sortedSetOf<String>()
            for (script in scripts) {
                ICON_NAME.findAll(script).forEach { names += it.value }
                ASSET_CALL.findAll(script).forEach { names += it.groupValues[1] }
            }
            val aliases = StringBuilder()
            val sizes = StringBuilder()
            for (plain in names.mapTo(sortedSetOf()) { it.lowercase().replace("-", "") }) {
                // As in Discord's list: the drawable, then the path of the image that it replaced, in small letters
                aliases.append("drawable ic_test_$plain design_components_icon_native_redesign_generated_images_$plain\n")
                sizes.append("ic_test_$plain 24 24\n")
            }
            return mapOf("aliases" to aliases.toString(), "sizes" to sizes.toString())
        }

        /** The manifest and the script of every plugin that `:bundle` builds, read from their packages. */
        fun builtPlugins(): List<Pair<Map<*, *>, String>> {
            val folder = File(System.getProperty("duskcord.plugins") ?: error("Gradle names no built plugins"))
            return folder.listFiles { file -> file.extension == "zip" }.orEmpty().sortedBy { it.name }.map { file ->
                java.util.zip.ZipFile(file).use { zip ->
                    fun read(name: String) = zip.getInputStream(zip.getEntry(name)).use { it.readBytes().toString(Charsets.UTF_8) }
                    val manifest = PlainJson.parse(read("manifest.json")) as Map<*, *>
                    manifest to read((manifest["dist"] as Map<*, *>)["script"] as String)
                }
            }
        }

        /** The folder of the built bundle, which Gradle names for the tests. */
        fun builtBundle(): File = File(System.getProperty("duskcord.bundle") ?: error("Gradle names no built bundle"))

        /** Runs [block] on a thread with the stack that the engine needs, and waits for it. */
        fun <T> onEngineThread(block: () -> T): T {
            var result: Result<T>? = null
            val thread = Thread(null, { result = runCatching(block) }, "engine test", JsEngine.THREAD_STACK_BYTES)
            thread.start()
            thread.join()
            return result!!.getOrThrow()
        }
    }
}
