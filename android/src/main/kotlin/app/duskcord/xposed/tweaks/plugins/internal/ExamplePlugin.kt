package app.duskcord.xposed.tweaks.plugins.internal

import app.duskcord.plugins.API_VERSION
import app.duskcord.plugins.PluginManifest
import app.duskcord.xposed.api.registerNativeMethod

private val manifest = PluginManifest(
    id = "duskcord.example",
    name = "Example Plugin",
    description = "Example plugin.",
    author = "Valenced",
    contributors = listOf("emirassn <1237835085206650953>"),
    version = API_VERSION,
)

internal val examplePlugin =
    internalPlugin(manifest, setOf(InternalPluginFlags.INTERNAL, InternalPluginFlags.ESSENTIAL)) {
        start {
            log.i("started in ${appInfo.packageName}")
            registerNativeMethod("duskcord.example.test") { args ->
                log.i("duskcord.example.test($args)")
                null
            }

            registerNativeMethod("duskcord.example.test.error") {
                errors.tryEmit(Exception("Test exception!"))
            }
        }
    }