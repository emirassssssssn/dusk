package app.duskcord.xposed

import android.app.Activity
import android.content.Context
import android.content.pm.ApplicationInfo
import de.robv.android.xposed.IXposedHookLoadPackage
import de.robv.android.xposed.IXposedHookZygoteInit
import de.robv.android.xposed.callbacks.XC_LoadPackage
import app.duskcord.bridge.DuskcordBridge
import app.duskcord.xposed.api.HostScope
import app.duskcord.xposed.intl.LanguageFile
import app.duskcord.xposed.intl.LoaderTexts
import app.duskcord.xposed.tweaks.*
import app.duskcord.xposed.tweaks.base.lifecycleSupport
import app.duskcord.xposed.tweaks.base.scriptLoader
import app.duskcord.xposed.tweaks.bridge.DuskcordBridgeRegistry
import app.duskcord.xposed.tweaks.bridge.additionalBridgeMethods
import app.duskcord.xposed.tweaks.bridge.duskcordBridgeSupport
import app.duskcord.xposed.tweaks.plugins.pluginInstallMethods
import app.duskcord.xposed.tweaks.plugins.pluginLoader
import app.duskcord.xposed.tweaks.plugins.pluginMethods
import app.duskcord.xposed.tweaks.plugins.pluginStates
import app.duskcord.xposed.tweaks.plugins.repos.pluginRepos
import java.io.File

private lateinit var modulePath: String

@Suppress("UNUSED")
class Main : IXposedHookLoadPackage, IXposedHookZygoteInit {
    @Volatile
    private var hooked = false

    private val tweaks: List<TweakSpec> = listOf(
        // Framework
        lifecycleSupport,
        phoenixSupport,
        duskcordBridgeSupport,
        networkSupport,
        scriptLoader,
        discordVersionRetriever,

        // Static patches
        fixResources,

        // Persistence
        caches,
        pluginStates,
        pluginRepos,

        // Async updater
        devLoader,
        duskcordBundleManifest,

        // Consumers
        recoveryCompanion,
        crashLog,
        logSupport,
        linkSupport,
        updateSupport,
        voiceSupport,
        discordDevSupport,
        additionalBridgeMethods,
        pluginLoader,
        themeSupport,
        pluginMethods,
        pluginInstallMethods,
        duskcordScriptLoader,
    )

    override fun initZygote(startupParam: IXposedHookZygoteInit.StartupParam) {
        modulePath = startupParam.modulePath
    }

    override fun handleLoadPackage(param: XC_LoadPackage.LoadPackageParam) {
        // Only hook the main process.
        // Discord uses ProcessPhoenix to spawn a ":phoenix" process to restart the app. It will cause concurrency issues.
        if (param.processName != param.packageName) return

        if (hooked) return
        hooked = true

        val ctx = HostScopeImpl(
            modulePath = modulePath,
            appInfo = param.appInfo,
            classLoader = param.classLoader,
        )
        LoaderTexts.file = LanguageFile(File(param.appInfo.dataDir, "${DuskcordConstants.FILES_DIR}/language.json"))
        DexFinder.init(param.appInfo, param.classLoader, modulePath)
        for (spec in tweaks) spec.applyTo(ctx)
        DexFinder.release()
    }
}

private class HostScopeImpl(
    override val modulePath: String,
    override val appInfo: ApplicationInfo,
    override val classLoader: ClassLoader,
) : HostScope {
    override val bridge: DuskcordBridge get() = DuskcordBridgeRegistry
    override val dexFinder: DexFinder get() = DexFinder
    override fun withAppContext(block: (Context) -> Unit) = app.duskcord.xposed.tweaks.base.withAppContext(block)
    override fun withAppActivity(block: (Activity) -> Unit) =
        app.duskcord.xposed.tweaks.base.withAppActivity(block)
}