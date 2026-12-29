package app.duskcord.xposed.tweaks.plugins.internal

import android.app.Activity
import android.app.AlertDialog
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.MotionEvent
import android.widget.Toast
import app.duskcord.plugins.API_VERSION
import app.duskcord.plugins.PluginManifest
import app.duskcord.plugins.PluginScope
import app.duskcord.plugins.PluginStatesStore
import app.duskcord.reloadApp
import app.duskcord.xposed.*
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.intl.LoaderTexts
import app.duskcord.xposed.tweaks.DevLoader
import app.duskcord.xposed.network.NetworkDialogs
import app.duskcord.xposed.phoenix.Phoenix
import app.duskcord.xposed.tweaks.base.withAppActivity
import app.duskcord.xposed.tweaks.crashRecoveryTriggered
import app.duskcord.xposed.tweaks.networkController
import app.duskcord.xposed.tweaks.plugins.pluginPaths
import app.duskcord.xposed.tweaks.resetCrashCount

private val manifest = PluginManifest(
    id = "duskcord.recovery",
    name = "Recovery",
    description = "Handles errors and provides troubleshooting options for Duskcord.",
    author = "Valenced",
    contributors = listOf("emirassn <1237835085206650953>"),
    icon = "ShieldIcon",
    version = API_VERSION,
)

internal val recoveryPlugin =
    internalPlugin(manifest, setOf(InternalPluginFlags.INTERNAL, InternalPluginFlags.ESSENTIAL)) {
        start {
            // User stuck in Recovery mode. It is only ever intended to be one-shot.
            if (PluginStatesStore.activeSlotId == PluginStatesStore.DEFAULTS_SLOT) {
                PluginStatesStore.setActiveSlot(pluginPaths(appInfo.dataDir), PluginStatesStore.PRIMARY_SLOT, false)
            }

            addBridgeMethods()
            recoveryHook()
        }
    }

/**
 * For the actual shake-gesture hook, you should be looking at [app.duskcord.xposed.tweaks.discordDevSupport].
 */
fun showRecoveryAlert(context: Context) {
    val texts = LoaderTexts.current

    val options = listOf<Pair<String, () -> Unit>>(
        texts.reload to ::reloadApp,
        texts.enterRecoveryMode to {
            PluginStatesStore.setActiveSlot(
                pluginPaths(context.dataDir.absolutePath),
                PluginStatesStore.DEFAULTS_SLOT,
                oneShot = true,
            )
            reloadApp()
        },
    ) + listOfNotNull(
        networkController?.let { texts.networkDiagnostics to { NetworkDialogs.showDiagnostics(context, it) } },
    ) + DevLoader.recoveryOptions

    AlertDialog.Builder(context)
        .setTitle(texts.recoveryOptions)
        .setItems(options.map { it.first }.toTypedArray()) { _, which -> options[which].second() }
        .show()
}

fun PluginScope.addBridgeMethods() {
    withAppActivity { act ->
        registerNativeMethod("duskcord.showRecoveryAlert") {
            showRecoveryAlert(act)
            null
        }

        registerNativeMethod("duskcord.alertError") {
            val (error, version) = it
            val errorString = "$error"
            val texts = LoaderTexts.current

            val clipboard = act.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clip = ClipData.newPlainText("Stack Trace", errorString)

            AlertDialog.Builder(act)
                .setTitle(texts.errorTitle)
                .setMessage(
                    """
                        Duskcord: $version
                        Discord: ${act.versionName()} (${act.versionCode()})
                        Device: ${Build.MANUFACTURER} ${Build.MODEL}
                        
                        
                    """.trimIndent() + errorString
                )
                .setPositiveButton(android.R.string.ok) { dialog, _ -> dialog.dismiss() }
                .setNeutralButton(android.R.string.copy) { dialog, _ ->
                    @Suppress("UsePropertyAccessSyntax")
                    clipboard.setPrimaryClip(clip)
                    Toast.makeText(act, texts.copiedStackTrace, Toast.LENGTH_SHORT).show()
                    dialog.dismiss()
                }
                .setNegativeButton(texts.recovery) { dialog, _ ->
                    showRecoveryAlert(act)
                    dialog.dismiss()
                }
                .show()

            null
        }
    }
}

fun recoveryHook() {
    var holdRunnable: Runnable? = null
    val handler = Handler(Looper.getMainLooper())

    withAppActivity {
        // Recovery mode turns plugins off, and Discord's Phoenix client runs none, so there's nothing to offer. A start
        // that lasts still counts as one without a crash, like below.
        if (Phoenix.active) {
            handler.postDelayed({ resetCrashCount() }, 8000)
            hookIntentionalExit()
            return@withAppActivity
        }

        if (crashRecoveryTriggered) {
            val texts = LoaderTexts.current

            AlertDialog.Builder(it)
                .setTitle(texts.bootedInRecovery)
                .setMessage(texts.bootedInRecoveryMessage)
                .setPositiveButton(android.R.string.ok) { d, _ -> d.dismiss() }
                .setNeutralButton(texts.exitRecoveryMode) { _, _ -> reloadApp() }
                .show()
        }

        val hook = Activity::class.java.method("dispatchTouchEvent", MotionEvent::class.java).hook {
            before {
                val event = param.args[0] as MotionEvent
                val activity = param.thisObject as Activity

                if (event.pointerCount == 2) {
                    when (event.actionMasked) {
                        // 3s hold timer when 2nd finger touches screen
                        MotionEvent.ACTION_POINTER_DOWN -> {
                            handler.postDelayed({
                                Toast.makeText(
                                    activity,
                                    LoaderTexts.current.keepHolding,
                                    Toast.LENGTH_SHORT
                                )
                                    .show()
                            }, 1500)

                            holdRunnable = { showRecoveryAlert(activity) }
                            handler.postDelayed(holdRunnable, 3000)
                        }

                        // Lifted finger early
                        MotionEvent.ACTION_POINTER_UP, MotionEvent.ACTION_CANCEL -> {
                            holdRunnable?.let { handler.removeCallbacks(it) }
                        }
                    }
                }
            }
        }

        // Stop listening after 3s
        handler.postDelayed({
            hook.unhook()

            // Give users up to 2 extra seconds (5 - 3) to press the dialog options
            handler.postDelayed({
                resetCrashCount()
            }, 5000)
        }, 3000)

        hookIntentionalExit()
    }
}

/** Intentional exit, so we clear the crash count */
private fun hookIntentionalExit() {
    Activity::class.java.method("onDestroy").hook {
        before {
            val activity = param.thisObject as Activity
            if (activity.isFinishing) resetCrashCount()
        }
    }
}
