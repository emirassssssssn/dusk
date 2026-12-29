package app.duskcord.xposed.tweaks

import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Resources
import android.content.res.TypedArray
import app.duskcord.bridge.asDelegate
import app.duskcord.plugins.PluginStatesStore
import app.duskcord.xposed.DuskcordConstants
import app.duskcord.xposed.api.registerNativeMethod
import app.duskcord.xposed.hook
import app.duskcord.xposed.method
import app.duskcord.xposed.phoenix.Phoenix
import app.duskcord.xposed.themes.ColorTable
import app.duskcord.xposed.themes.ThemeColors
import app.duskcord.xposed.themes.ThemeColorsFile
import app.duskcord.xposed.themes.parseThemeColors
import app.duskcord.xposed.tweak
import app.duskcord.xposed.tweaks.plugins.pluginPaths
import java.io.File

@Volatile
private var colorTable = ColorTable(emptyMap())

private var hooked = false

/**
 * Gives the colors of a theme to the parts of Discord that aren't JavaScript, such as the chat.
 *
 * They take their colors from the resources of the app. The bundle makes the colors, see `docs/themes.md`.
 */
val themeSupport by tweak {
    val file = ThemeColorsFile(File(appInfo.dataDir, "${DuskcordConstants.FILES_DIR}/theme-colors.txt"))

    PluginStatesStore.ensureLoaded(pluginPaths(appInfo.dataDir))
    // Recovery mode has to look like Discord, whatever the theme is
    val recovery = PluginStatesStore.isDefaultsBoot

    withAppContext { context ->
        var current = file.read()
        // What the file holds
        var saved = current

        fun show(colors: ThemeColors) {
            if (recovery) return

            colorTable = colors.toColorTable(context)
            // Without a theme, Discord stays untouched
            if (colorTable.size > 0 && !hooked) {
                hooked = true
                hookResourceColors()
            }
        }

        show(current)

        registerNativeMethod("duskcord.themes.setColors") { args ->
            val argv = args.asDelegate()
            val selection by argv.stringOrNull()
            // Colors of a theme that waits for the user's answer only show. Older bundles don't say, and keep all.
            val isKept by argv.boolean(default = true)

            val colors = selection?.let(::parseThemeColors).orEmpty()
                .filterKeys { context.getColorId(it) != 0 }
            // The bundle also sends them on every start
            if (colors != current) {
                current = colors
                show(colors)
                log.i("Theme colors changed (${colors.size})")
            }
            // So Duskcord starts with kept colors, also after it closed while a theme waited for its answer
            if (isKept && colors != saved) {
                file.write(colors)
                saved = colors
            }
            null
        }
    }
}

private fun ThemeColors.toColorTable(context: Context) =
    ColorTable(mapKeys { (name) -> context.getColorId(name) } - 0)

/** 0 if this version of Discord doesn't have the color. */
private fun Context.getColorId(name: String) =
    resources.getIdentifier(name, "color", DuskcordConstants.TARGET_PACKAGE)

/**
 * Phoenix draws its own colors, so a theme would only reach a few parts of it. Discord starts Phoenix after the app has
 * its context, so the hooks ask each time whether Phoenix runs.
 */
private fun hookResourceColors() {
    Resources::class.java.method("getColor", Int::class.java, Resources.Theme::class.java).hook {
        before {
            if (Phoenix.active) return@before
            colorTable.find(args[0] as Int) { result = it }
        }
    }

    Resources::class.java.method("getColorStateList", Int::class.java, Resources.Theme::class.java).hook {
        before {
            if (Phoenix.active) return@before
            colorTable.find(args[0] as Int) { result = ColorStateList.valueOf(it) }
        }
    }

    // Colors in layouts and styles
    TypedArray::class.java.method("getColor", Int::class.java, Int::class.java).hook {
        before {
            if (Phoenix.active) return@before
            val id = (thisObject as TypedArray).getResourceId(args[0] as Int, 0)
            colorTable.find(id) { result = it }
        }
    }
}
