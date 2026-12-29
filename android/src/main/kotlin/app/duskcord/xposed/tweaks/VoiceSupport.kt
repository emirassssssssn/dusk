package app.duskcord.xposed.tweaks

import android.app.Service
import android.content.Intent
import app.duskcord.bridge.asDelegate
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.hook
import app.duskcord.xposed.method
import app.duskcord.xposed.tweak
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry
import app.duskcord.xposed.voice.LeaveOnCloseGate

/** The device event that JS listens for after it turned the feature on. */
private const val TASK_REMOVED = "duskcord.voice.taskRemoved"

/**
 * `duskcord.voice.*` bridge methods, for Settings > Duskcord > Leave voice when the app closes.
 *
 * Android keeps a call going after the app is swiped away from the recent apps. Every service
 * of the app hears of that swipe, which is where this tells JS. Leaving the app with the back
 * button removes nothing, so it does not count.
 */
val voiceSupport by tweak {
    val gate = LeaveOnCloseGate()

    val isWatching = runCatching {
        Service::class.java.method("onTaskRemoved", Intent::class.java).hook {
            before {
                val instance = DuskcordBridgeRegistry.currentReactInstance
                if (instance == null || !gate.shouldTell(instance)) return@before

                // An event and not a call: an app that closes may never answer, and a call
                // without its answer would mix up the answers of every call after it.
                runCatching { DuskcordBridgeRegistry.emitDeviceEvent(instance, TASK_REMOVED) }
                    .onSuccess { sent -> log.i("The app was swiped away, JS was told: $sent") }
                    .onFailure { log.w("Failed to tell JS about the swipe", it) }
            }
        }
    }.onFailure { log.e("Failed to watch the swipe from the recent apps", it) }.isSuccess

    /**
     * `duskcord.voice.setLeaveOnClose(enabled) -> boolean`
     *
     * `false` means that the swipe can't be seen on this phone, so the switch does nothing.
     */
    registerNativeMethod("duskcord.voice.setLeaveOnClose") { args ->
        val argv = args.asDelegate()
        val enabled by argv.boolean()

        gate.set(enabled && isWatching, DuskcordBridgeRegistry.currentReactInstance)
        isWatching
    }
}
