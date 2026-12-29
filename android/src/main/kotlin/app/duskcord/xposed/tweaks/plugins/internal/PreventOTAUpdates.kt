package app.duskcord.xposed.tweaks.plugins.internal

import android.app.AlertDialog
import app.duskcord.plugins.API_VERSION
import app.duskcord.plugins.PluginManifest
import app.duskcord.xposed.hook
import app.duskcord.xposed.intl.LoaderTexts
import app.duskcord.xposed.tweaks.DiscordBundleUpdater

private val manifest = PluginManifest(
    id = "duskcord.discord.prevent-ota-updates",
    name = "Prevent OTA Updates",
    description = "Prevents Discord from downloading and running OTA updates.",
    author = "Valenced",
    contributors = listOf("emirassn <1237835085206650953>"),
    icon = "DenyIcon",
    version = API_VERSION,
)

internal val preventOtaUpdatesPlugin =
    internalPlugin(manifest) {
        start {
            if (startedLate) {
                withAppActivity {
                    it.runOnUiThread {
                        val texts = LoaderTexts.current

                        AlertDialog.Builder(it)
                            .setTitle(texts.otaTitle)
                            .setMessage(texts.otaMessage)
                            .setPositiveButton(texts.enableAnyway) { d, _ -> d.dismiss(); requireReload() }
                            .setNegativeButton(texts.cancel) { d, _ -> d.dismiss(); disable() }
                            .setOnCancelListener { d -> d.dismiss(); disable() }
                            .show()
                    }
                }

                return@start
            }

            val updater = DiscordBundleUpdater(classLoader)

            updater.checkForUpdate?.hook {
                before {
                    log.i("OTA update check prevented")
                    result = null
                }
            }
                ?: errors.tryEmit(ClassNotFoundException("Unable to find Discord's OTA update check, so updates will still download"))

            updater.getBundle?.hook {
                after {
                    if (result != null) log.i("Prevented OTA update from running")
                    result = null
                }
            }
                ?: errors.tryEmit(NoSuchFieldException("Unable to find Discord's OTA bundle getter, so OTA updates will still run"))
        }

        stop {
            requireReload()
        }
    }