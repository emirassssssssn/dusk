package app.duskcord.xposed.phoenix.js

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.VibrationEffect
import android.os.Vibrator
import android.provider.Settings
import android.security.NetworkSecurityPolicy
import android.view.View
import android.view.WindowInsets
import android.view.inputmethod.InputMethodManager
import android.widget.Toast
import app.duskcord.bridge.DuskcordBridge
import app.duskcord.xposed.phoenix.PhoenixBridge
import app.duskcord.xposed.phoenix.PhoenixLogger
import app.duskcord.xposed.phoenix.PhoenixStartup
import app.duskcord.xposed.phoenix.discord.ChatLink
import app.duskcord.xposed.phoenix.style.MessageMark
import app.duskcord.xposed.phoenix.style.StyleRules
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

/**
 * The `duskcord.phoenix.*` bridge methods: what React Native's own modules do for scripts in the other client, such
 * as a toast, the clipboard or a link that opens. Discord's Phoenix client has no React Native, so Duskcord's
 * scripts ask these there. See `bundle/phoenix/native/app.ts`.
 *
 * None of them reads the user's sign-in. The `discord` methods are how the scripts take part in the messages that the
 * user sends and that Discord's gateway tells, see [app.duskcord.xposed.phoenix.discord.PhoenixMessages]. [activity]
 * is the activity on the screen, for dialogs and for a link to a chat.
 */
internal class PhoenixMethods(
    private val context: Context,
    private val activity: () -> Activity?,
    private val bridge: PhoenixBridge,
    private val theme: ThemeMemory,
    private val log: PhoenixLogger,
    // Android says where the app may send without encryption, and the app's proxy is where Duskcord's network
    // engine takes the connections. Both as for the requests of the other client.
    private val fetch: JsFetch = JsFetch(
        cleartextAllowed = { host -> NetworkSecurityPolicy.getInstance().isCleartextTrafficPermitted(host) },
        proxyFor = JsFetch::appProxy,
    ),
) {
    private val main = Handler(Looper.getMainLooper())

    /** The dialogs of scripts on the screen, by the numbers that the scripts gave them. Only the main thread uses it. */
    private val dialogs = HashMap<Int, AlertDialog>()
    private var toldNoDrawables = false

    fun register(registry: DuskcordBridge) {
        fun method(name: String, handler: (args: List<Any?>) -> Any?) = registry.registerMethod(PREFIX + name) { args ->
            try {
                handler(args)
            } catch (e: Throwable) {
                // The script goes on without an answer, as when React Native lacks a module
                log.w("Duskcord's method $name failed for a script: ${e.javaClass.simpleName}")
                null
            }
        }

        method("window") { window() }
        method("drawables") { drawables() }
        method("theme") { if (theme.light) "light" else "dark" }
        method("base") { theme.base }
        method("header") {
            bridge.headerMeasures?.let { (padding, height) -> mapOf("padding" to padding, "height" to height) } ?: header()
        }
        // Whether a view of Duskcord's pages is on screen. Without one, an alert of a script shows as an Android dialog.
        method("showing") { bridge.showsJsViews }
        method("toast") { args -> toast(args.text(0), args.getOrNull(1) == true) }
        method("openUrl") { args -> openUrl(args.text(0)) }
        method("openAppSettings") { openAppSettings() }
        method("clipboard.set") { args -> clipboard()?.setPrimaryClip(ClipData.newPlainText("Duskcord", args.text(0))) }
        method("clipboard.get") {
            clipboard()?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString().orEmpty()
        }
        method("share") { args -> share(args.text(0), args.text(1)) }
        // The rules of the style sheets for Phoenix's own views, what they do there now, and the names of those views,
        // see `bundle/src/styles/phoenix.ts`. The first answers how many rules it took.
        method("styles.set") { args -> StyleRules.read(args.getOrNull(0)).also(bridge::showStyles).rules.size }
        method("styles.state") { bridge.styles.state() }
        method("styles.names") { bridge.styles.names() }
        // What plugins put on the rows of messages, see `bundle/phoenix/screens/marks.tsx`
        method("styles.mark") { args -> bridge.showMarks(MessageMark.read(args.getOrNull(0))) }
        // What the scripts want of Discord's messages, and their answer for a message that waits for them, see
        // `bundle/phoenix/discord/gateway.ts`
        method("discord.want") { args -> bridge.messages.wants(args.getOrNull(0) as? Map<*, *>) }
        method("discord.answer") { args ->
            (args.getOrNull(0) as? Number)?.toInt()?.let { id -> bridge.messages.answer(id, args.getOrNull(1) as? Map<*, *>) }
        }
        // On which kinds of device a user is online, and the user of this phone
        method("discord.presence") { args -> bridge.messages.presences.of(args.text(0)) }
        method("discord.devices") { bridge.messages.presences.own() }
        // Their answer for a message of Discord's gateway that waits for them, and what a plugin tells Phoenix in the
        // way of the gateway
        method("discord.settle") { args ->
            args.whole(0)?.let { id -> bridge.messages.settle(id, args.getOrNull(1) as? Map<*, *>) }
        }
        method("discord.add") { args -> bridge.messages.add(args.text(0), args.text(1)) }
        // A chat, or a message in it, that a plugin goes to
        method("discord.open") { args ->
            ChatLink.of(args.getOrNull(0), args.getOrNull(1), args.getOrNull(2))?.let(::openChat) ?: false
        }
        // Phoenix's own screens for the scripts: which of its views are there, views of scripts among them, views
        // that scripts hide, and events, see `PhoenixScreens` and `bundle/phoenix/screens/views.ts`
        val screens = bridge.screens
        fun views(name: String, handler: (args: List<Any?>) -> Any?) = method("views.$name") { args ->
            try {
                handler(args)
            } catch (e: Throwable) {
                // Nothing of a script stays on Phoenix's screens after a failure there
                screens.failed(e)
                throw e
            }
        }
        views("state") { screens.status() }
        views("watch") { args -> screens.watch(args.getOrNull(0)) }
        views("listen") { args -> screens.listen(args.getOrNull(0)) }
        views("hide") { args -> screens.hide(args.getOrNull(0)) }
        views("decide") { args -> args.whole(0)?.let { id -> screens.decide(id, args.getOrNull(1) == true) } ?: false }
        views("describe") { args -> args.whole(0)?.let { id -> screens.describe(id, args.whole(1) ?: 0) } ?: emptyList<Any?>() }
        views("path") { args -> args.whole(0)?.let { id -> screens.path(id, args.whole(1) ?: 0) } ?: emptyList<Any?>() }
        views("send") { args -> args.whole(0)?.let { id -> screens.send(id, args.getOrNull(1) as? String, args.text(2)) } ?: false }
        views("passTap") { args -> args.whole(0)?.let { id -> screens.passTap(id, args.getOrNull(1) == true) } ?: false }
        views("text") { args ->
            val text = args.getOrNull(1) as? String
            val caret = (args.whole(2) ?: text?.length ?: 0).coerceIn(0, text?.length ?: 0)
            if (text == null) false else args.whole(0)?.let { id -> screens.setText(id, text, caret) } ?: false
        }
        views("focus") { args -> args.whole(0)?.let(screens::focus) ?: false }
        views("textOf") { args -> args.whole(0)?.let(screens::textOf) }
        views("note") { args -> args.whole(0)?.let { id -> screens.note(id, args.text(1)) } ?: false }
        method("vibrate") { args -> vibrate((args.getOrNull(0) as? Number)?.toLong() ?: DEFAULT_VIBRATION_MS) }
        method("hideKeyboard") { hideKeyboard() }
        method("network") { network() }
        method("cancelFetch") { args -> (args.getOrNull(0) as? Number)?.toInt()?.let(fetch::cancel) }
        method("formatDate") { args ->
            val time = (args.getOrNull(0) as? Number)?.toDouble() ?: return@method null
            JsLocale.formatDate(time, args.text(1), args.getOrNull(2) as? String, args.getOrNull(3) as? Map<*, *>)
        }
        method("formatNumber") { args ->
            val value = (args.getOrNull(0) as? Number)?.toDouble() ?: return@method null
            JsLocale.formatNumber(value, args.getOrNull(1) as? String, args.getOrNull(2) as? Map<*, *>)
        }
        method("collationKey") { args ->
            JsLocale.collationKey(args.text(0), args.getOrNull(1) as? String, args.getOrNull(2) as? String, args.getOrNull(3) == true)
        }

        registry.registerAsyncMethod(PREFIX + "alert") { args -> alert(args) }
        method("closeAlert") { args -> args.whole(0)?.let(::closeAlert) }
        registry.registerAsyncMethod(PREFIX + "fetch") { args ->
            (args.getOrNull(0) as? Map<*, *>)?.let { fetch.fetch(it) } ?: JsFetch.failure("No request", JsFetch.KIND_REFUSED)
        }
    }

    private fun List<Any?>.text(index: Int) = getOrNull(index) as? String ?: ""

    /** The whole number at [index], as the id of a view comes from a script. */
    private fun List<Any?>.whole(index: Int): Int? {
        val number = (getOrNull(index) as? Number)?.toDouble() ?: return null
        return if (number == Math.rint(number) && number >= Int.MIN_VALUE && number <= Int.MAX_VALUE) number.toInt() else null
    }

    /** The size of the screen and other facts about the phone, as React Native tells them. */
    @Suppress("DEPRECATION")
    private fun window(): Map<String, Any?> {
        val metrics = context.resources.displayMetrics
        val config = context.resources.configuration
        val info = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
        val build = info?.let { if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) it.longVersionCode else it.versionCode.toLong() }
        return mapOf(
            "width" to (metrics.widthPixels / metrics.density).toDouble(),
            "height" to (metrics.heightPixels / metrics.density).toDouble(),
            "scale" to metrics.density.toDouble(),
            "fontScale" to config.fontScale.toDouble(),
            "sdk" to Build.VERSION.SDK_INT,
            "discord" to info?.versionName.orEmpty(),
            "build" to build?.toString().orEmpty(),
            "locale" to config.locales[0].toLanguageTag(),
        )
    }

    /**
     * Two lists that Discord ships for Phoenix: which Android drawable stands for which image of the other client,
     * and the sizes of the drawables. Scripts ask for Discord's icons by the names of the other client.
     */
    private fun drawables(): Map<String, Any?> {
        val aliases = appAsset(ALIASES_ASSET)
        val sizes = appAsset(SIZES_ASSET)
        if ((aliases == null || sizes == null) && !toldNoDrawables) {
            toldNoDrawables = true
            log.w("This Discord lacks a list of Phoenix's drawables, so Duskcord's pages show fewer icons")
        }
        return mapOf("aliases" to aliases, "sizes" to sizes)
    }

    private fun appAsset(name: String): String? =
        runCatching { context.assets.open(name).use { it.readBytes().toString(Charsets.UTF_8) } }.getOrNull()

    private fun toast(text: String, long: Boolean) {
        if (text.isEmpty()) return
        main.post { Toast.makeText(context, text, if (long) Toast.LENGTH_LONG else Toast.LENGTH_SHORT).show() }
    }

    /**
     * Shows a dialog with up to three buttons, placed as React Native places them: the last one confirms, the one
     * before it is the other choice, and a third one stands apart. Returns the index of the pressed button, -1 if
     * the dialog closed without one, or [DIALOG_NOT_SHOWN]. The script gives it a number, for [closeAlert].
     */
    private suspend fun alert(args: List<Any?>): Int = suspendCancellableCoroutine { waiting ->
        val title = args.text(0)
        val message = args.text(1)
        val buttons = (args.getOrNull(2) as? List<*>).orEmpty().map { (it as? Map<*, *>)?.get("text") as? String ?: "OK" }.take(3)
        val cancelable = args.getOrNull(3) != false
        val id = args.whole(4)

        main.post {
            var answered = false
            fun answer(index: Int) {
                if (answered) return
                answered = true
                if (waiting.isActive) waiting.resume(index)
            }

            val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed }
            if (activity == null) {
                log.w("No activity is on the screen for a dialog of a script")
                return@post answer(DIALOG_NOT_SHOWN)
            }
            try {
                val builder = AlertDialog.Builder(activity)
                if (title.isNotEmpty()) builder.setTitle(title)
                if (message.isNotEmpty()) builder.setMessage(message)
                val count = buttons.size
                if (count >= 1) builder.setPositiveButton(buttons[count - 1]) { _, _ -> answer(count - 1) }
                if (count >= 2) builder.setNegativeButton(buttons[count - 2]) { _, _ -> answer(count - 2) }
                if (count >= 3) builder.setNeutralButton(buttons[0]) { _, _ -> answer(0) }
                builder.setCancelable(cancelable)
                // Comes after the answer of a button, and alone when the dialog closes another way
                builder.setOnDismissListener {
                    if (id != null) dialogs.remove(id)
                    answer(-1)
                }
                val dialog = builder.show()
                if (id != null) dialogs[id] = dialog
                // With its activity, Android takes the dialog away and tells nobody. The script finds another place for it.
                dialog.window?.decorView?.addOnAttachStateChangeListener(object : View.OnAttachStateChangeListener {
                    override fun onViewAttachedToWindow(view: View) = Unit

                    override fun onViewDetachedFromWindow(view: View) {
                        if (!activity.isDestroyed) return
                        if (id != null) dialogs.remove(id)
                        answer(DIALOG_NOT_SHOWN)
                    }
                })
            } catch (e: Throwable) {
                log.w("A dialog of a script couldn't show: ${e.javaClass.simpleName}")
                answer(DIALOG_NOT_SHOWN)
            }
        }
    }

    /** Takes a dialog away that the user didn't answer. Does nothing for one that is gone. */
    private fun closeAlert(id: Int) {
        main.post { runCatching { dialogs.remove(id)?.dismiss() } }
    }

    private fun openUrl(url: String) {
        if (url.isEmpty()) return
        main.post {
            try {
                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (e: Exception) {
                // Without the link, which the script chose
                log.w("Nothing on the phone opens a link that a script asked for: ${e.javaClass.simpleName}")
            }
        }
    }

    /** Whether the log says that Phoenix got a link to a chat. Once is enough to see it. */
    private var gaveLink = false

    /**
     * Hands Phoenix's main activity one of Discord's links, as Android does when the user taps one in another app.
     * Android never makes a second one of that activity, so the running one takes the link. Returns false if the app
     * isn't on the screen.
     */
    private fun openChat(address: String): Boolean {
        val activity = activity()?.takeUnless { it.isFinishing || it.isDestroyed } ?: return false
        main.post {
            try {
                activity.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(address)).setClassName(activity, PhoenixStartup.MAIN_ACTIVITY))
                if (!gaveLink) log.i("Gave Phoenix's activity a link to a chat")
                gaveLink = true
            } catch (e: Exception) {
                // Without the address, which names a chat of the user
                log.w("Phoenix's activity didn't take a link to a chat: ${e.javaClass.simpleName}")
            }
        }
        return true
    }

    private fun openAppSettings() = main.post {
        try {
            val settings = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null))
            context.startActivity(settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
            log.w("The app's page in Android's settings didn't open: ${e.javaClass.simpleName}")
        }
    }

    private fun clipboard() = context.getSystemService(ClipboardManager::class.java)

    private fun share(text: String, title: String) = main.post {
        try {
            val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
            if (title.isNotEmpty()) send.putExtra(Intent.EXTRA_SUBJECT, title)
            context.startActivity(Intent.createChooser(send, title.ifEmpty { null }).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        } catch (e: Exception) {
            log.w("Android's share sheet didn't open: ${e.javaClass.simpleName}")
        }
    }

    @Suppress("DEPRECATION")
    private fun vibrate(ms: Long) {
        val vibrator = context.getSystemService(Vibrator::class.java) ?: return
        val time = ms.coerceIn(1, MAX_VIBRATION_MS)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator.vibrate(VibrationEffect.createOneShot(time, VibrationEffect.DEFAULT_AMPLITUDE))
        } else {
            vibrator.vibrate(time)
        }
    }

    /**
     * The padding and the height of the bar on top of a page, as Phoenix has them in its settings, worked out from the
     * phone's status bar. For a page that opens over a chat before the settings did. Null without an activity.
     */
    private fun header(): Map<String, Any?>? {
        val view = activity()?.window?.decorView ?: return null
        val insets = view.rootWindowInsets ?: return null
        @Suppress("DEPRECATION")
        val pixels = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            insets.getInsets(WindowInsets.Type.statusBars()).top
        } else {
            insets.systemWindowInsetTop
        }
        val top = pixels / view.resources.displayMetrics.density.toDouble()
        return mapOf("padding" to listOf(6.0, top + 8, 6.0, 0.0), "height" to top + 64, "guess" to true)
    }

    private fun hideKeyboard() = main.post {
        val activity = activity() ?: return@post
        val token = (activity.currentFocus ?: activity.window?.decorView)?.windowToken ?: return@post
        activity.getSystemService(InputMethodManager::class.java)?.hideSoftInputFromWindow(token, 0)
    }

    /** Whether the phone is connected, how, and whether the data costs. */
    private fun network(): Map<String, Any?> {
        val manager = context.getSystemService(ConnectivityManager::class.java) ?: return mapOf("kind" to "unknown")
        val abilities = manager.activeNetwork?.let(manager::getNetworkCapabilities)
            ?: return mapOf("connected" to false, "metered" to false, "kind" to "none")
        val kind = when {
            abilities.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) -> "wifi"
            abilities.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) -> "cellular"
            abilities.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) -> "ethernet"
            abilities.hasTransport(NetworkCapabilities.TRANSPORT_BLUETOOTH) -> "bluetooth"
            abilities.hasTransport(NetworkCapabilities.TRANSPORT_VPN) -> "vpn"
            else -> "other"
        }
        return mapOf(
            "connected" to abilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET),
            "metered" to manager.isActiveNetworkMetered,
            "kind" to kind,
        )
    }

    private companion object {
        const val PREFIX = "duskcord.phoenix."

        /** As they are named in Discord 361.7. */
        const val ALIASES_ASSET = "phoenix_fat_client_aliases.txt"
        const val SIZES_ASSET = "phoenix_rn_image_sizes.txt"

        /** The answer for a dialog that Android couldn't show, as when no activity is on the screen. */
        const val DIALOG_NOT_SHOWN = -2

        const val DEFAULT_VIBRATION_MS = 40L
        const val MAX_VIBRATION_MS = 5_000L
    }
}
