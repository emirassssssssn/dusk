package app.duskcord.xposed

object DuskcordConstants {
    const val TARGET_PACKAGE = "com.discord"

    const val FILES_DIR = "files/duskcord"
    const val CACHE_DIR = "cache/duskcord"
    const val MAIN_SCRIPT_FILE = "bundle.js"
    const val BUNDLE_MANIFEST_FILE = "manifest.json"
    const val PRELOADS_DIR = "preloads"

    const val LOADER_NAME = "DuskcordAndroid"
    val LOADER_VERSION
        get() = BuildConfig.VERSION_NAME
    val USER_AGENT
        get() = "DuskcordAndroid/$LOADER_VERSION"

    /**
     * Hermes bundle shipped inside this APK's `assets/` directory, built by the `:bundle` project.
     * Loaded by [app.duskcord.xposed.tweaks.duskcordScriptLoader].
     */
    const val BUNDLE_ASSET = "assets://duskcord.bundle"
}

/**
 * Hermes bytecode assets shipped inside the Xposed module APK.
 */
val scriptAssets = emptyList<String>()
