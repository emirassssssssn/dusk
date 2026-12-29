@file:OptIn(kotlinx.cinterop.ExperimentalForeignApi::class)

package app.duskcord.ios

import app.duskcord.plugins.PluginPaths
import app.duskcord.plugins.repos.RepoStore
import app.duskcord.plugins.repos.SourcesStore
import kotlinx.cinterop.ByteVar
import kotlinx.cinterop.CPointer
import kotlinx.cinterop.toKString
import okio.FileSystem
import okio.Path.Companion.toPath
import platform.Foundation.NSDocumentDirectory
import platform.Foundation.NSFileManager
import platform.Foundation.NSURL
import platform.Foundation.NSUserDomainMask

internal val pluginPaths: PluginPaths by lazy {
    val duskcordDir = duskcordDirectory()
    val paths = PluginPaths(FileSystem.SYSTEM, duskcordDir, rootOverride = duskcordDir / "plugins")
    RepoStore.ensureLoaded(paths)
    SourcesStore.ensureLoaded(paths)
    paths
}

private fun duskcordDirectory() = run {
    val documents = (NSFileManager.defaultManager
        .URLsForDirectory(NSDocumentDirectory, NSUserDomainMask)
        .lastOrNull() as? NSURL)?.path ?: error("No Documents directory available")
    "$documents/duskcord".toPath()
}

internal fun pluginPath(url: CPointer<ByteVar>?, label: String): String {
    pluginPaths
    return url?.toKString() ?: error("missing $label")
}
