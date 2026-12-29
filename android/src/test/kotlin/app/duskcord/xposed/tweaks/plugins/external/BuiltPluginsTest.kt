package app.duskcord.xposed.tweaks.plugins.external

import app.duskcord.plugins.API_DEPENDENCY_ID
import app.duskcord.plugins.API_VERSION
import app.duskcord.plugins.DISCORD_DEPENDENCY_ID
import app.duskcord.plugins.PluginManifest
import app.duskcord.plugins.PluginPaths
import app.duskcord.plugins.Version
import app.duskcord.plugins.pluginLog
import app.duskcord.plugins.repos.DownloadedArtifact
import app.duskcord.plugins.repos.REPO_CHANNEL_LATEST
import app.duskcord.plugins.repos.RepoInstallAction
import app.duskcord.plugins.repos.installSubmit
import app.duskcord.plugins.repos.parseRepoIndex
import app.duskcord.core.DuskcordJson
import java.io.File
import java.nio.file.Files
import kotlin.test.*
import kotlinx.serialization.json.jsonPrimitive
import okio.FileSystem
import okio.Path.Companion.toPath

/** Installs the plugins and the repository index that `bundle/scripts/external-plugins` writes. */
class BuiltPluginsTest {
    private val built = File(checkNotNull(System.getProperty("duskcord.plugins")))
    private val dataDir: File = Files.createTempDirectory("duskcord-built-plugins").toFile()

    private val reserved = mapOf(API_DEPENDENCY_ID to API_VERSION, DISCORD_DEPENDENCY_ID to Version.parse("352.6"))
        .mapValues { (id, version) -> PluginManifest(id = id, name = id, description = "", author = "", version = version) }

    @AfterTest
    fun cleanup() {
        dataDir.deleteRecursively()
    }

    @Test
    fun `every plugin installs from the repository and is found`() {
        val index = parseRepoIndex(File(built, "index.json").readText(), REPO, pluginLog)
        val zips = built.listFiles { it.extension == "zip" }!!
        assertTrue(zips.isNotEmpty())
        assertEquals(zips.size, index.plugins.size, "the index drops invalid entries")

        val downloads = index.plugins.map { (id, plugin) ->
            val version = plugin.channels.getValue(REPO_CHANNEL_LATEST)
            val artifact = plugin.versions.getValue(version)
            val zip = File(built, artifact.url.removePrefix("$REPO/"))
            DownloadedArtifact(
                RepoInstallAction(
                    id, Version.parse(version), artifact.url, artifact.sha256, artifact.size,
                    REPO, REPO_CHANNEL_LATEST, hold = null,
                ),
                zip.readBytes(),
            )
        }

        val paths = PluginPaths(FileSystem.SYSTEM, dataDir.absolutePath.toPath())
        val applied = installSubmit(paths, downloads, isUpdate = { false }, isPendingReload = { false })
        assertEquals(index.plugins.keys, applied.map { it.manifest.id }.toSet())

        for (install in applied) {
            val repoPlugin = index.plugins.getValue(install.manifest.id)
            assertEquals(repoPlugin.versions.getValue(install.manifest.version).dependencies, install.manifest.dependencies)

            val script = File(install.dir.toFile(), checkNotNull(install.manifest.dist?.script))
            assertTrue(script.readText().startsWith("(function"))
        }

        val discovery = discoverExternalPlugins(dataDir.absolutePath, reserved)
        assertEquals(emptyMap(), discovery.failures)
        assertEquals(index.plugins.size, discovery.factories.size)
    }

    @Test
    fun `every theme of the repository is in the index`() {
        val index = parseRepoIndex(File(built, "index.json").readText(), "$REPO/index.json", pluginLog)
        val files = built.listFiles { it.name.startsWith("theme-") && it.extension == "json" }!!
        assertTrue(files.isNotEmpty())
        assertEquals(files.map { it.name.removePrefix("theme-").removeSuffix(".json") }.toSet(), index.themes.keys)

        for (file in files) {
            val id = file.name.removePrefix("theme-").removeSuffix(".json")
            val entry = index.themes.getValue(id)
            assertEquals("$REPO/${file.name}", entry.getValue("url").jsonPrimitive.content)
            // The file that a link in chat leads to holds the same theme as the index
            assertEquals(DuskcordJson.parseToJsonElement(file.readText()), entry.getValue("theme"))
        }
    }

    private companion object {
        const val REPO = "https://plugins.invalid"
    }
}
