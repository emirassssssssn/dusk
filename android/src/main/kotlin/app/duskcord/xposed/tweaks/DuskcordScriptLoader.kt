package app.duskcord.xposed.tweaks

import app.duskcord.xposed.DuskcordConstants
import app.duskcord.xposed.tweak
import app.duskcord.xposed.tweaks.base.InjectorScope
import app.duskcord.xposed.tweaks.base.registerScriptInjector

/**
 * Loads the Duskcord bundle shipped in this module's APK. Depends on [app.duskcord.xposed.tweaks.base.scriptLoader].
 *
 * Debug builds can run preloads and a development bundle from [DevLoader] instead.
 */
val duskcordScriptLoader by tweak {
    registerScriptInjector { scope: InjectorScope ->
        runDuskcordScripts(scope)
    }
}

private fun runDuskcordScripts(scope: InjectorScope) {
    val log = scope.tweakLog
    log.i("Running Duskcord scripts...")

    try {
        val devBundle = DevLoader.awaitBundle()

        for (f in DevLoader.preloads()) {
            log.d("Running preload: ${f.absolutePath}")
            scope.runFile(f.absolutePath)
        }

        if (devBundle != null) {
            log.i("Loading development bundle: ${devBundle.absolutePath}")
            scope.runFile(devBundle.absolutePath)
        } else {
            scope.runAsset(DuskcordConstants.BUNDLE_ASSET)
        }
    } catch (e: Throwable) {
        log.e("Unable to run Duskcord scripts", e)
    }
}
