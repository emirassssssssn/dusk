package app.duskcord.xposed.tweaks

import app.duskcord.bridge.asDelegate
import app.duskcord.core.toNativeMap
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.network.NetworkController
import app.duskcord.xposed.network.SocketHooks
import app.duskcord.xposed.tweak

/** How many of the engine's newest log lines the network page shows, in both clients. */
internal const val SCREEN_LOG_ENTRIES = 60

/** Null until the app has a context, and if the engine couldn't be set up. */
@Volatile
internal var networkController: NetworkController? = null
    private set

/**
 * Helps the app to reach Discord on networks that block it. See `docs/network-engine.md`.
 *
 * Has to apply before anything connects to the internet.
 */
val networkSupport by tweak {
    registerNativeMethod("duskcord.network.getReport") {
        // The screen asks every second, and only shows the end of the log.
        networkController?.engine?.report(logLimit = SCREEN_LOG_ENTRIES)?.toNativeMap()
    }

    registerNativeMethod("duskcord.network.getReportText") {
        networkController?.engine?.report()?.toText()
    }

    registerNativeMethod("duskcord.network.setEnabled") {
        val enabled by it.asDelegate().boolean()
        networkController?.run { if (enabled) turnOn() else turnOff() }
    }

    registerNativeMethod("duskcord.network.setSecureDns") {
        val allowed by it.asDelegate().boolean()
        networkController?.engine?.setSecureDns(allowed)
    }

    registerNativeMethod("duskcord.network.recheck") {
        networkController?.engine?.recheck()
    }

    withAppContext { context ->
        if (networkController != null) return@withAppContext

        val controller = NetworkController(appInfo.dataDir, context, log)
        SocketHooks(controller.engine, controller.desync).install()
        controller.start(context)
        networkController = controller
    }
}
