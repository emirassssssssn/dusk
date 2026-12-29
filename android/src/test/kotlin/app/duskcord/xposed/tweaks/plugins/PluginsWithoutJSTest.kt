package app.duskcord.xposed.tweaks.plugins

import app.duskcord.plugins.PluginDependency
import app.duskcord.plugins.PluginFlags
import app.duskcord.plugins.PluginManifest
import app.duskcord.plugins.PluginStatesStore
import app.duskcord.plugins.Version
import app.duskcord.plugins.plugin
import app.duskcord.plugins.repos.SourcesStore
import app.duskcord.xposed.tweaks.plugins.internal.InternalPluginFlags
import java.io.File
import java.nio.file.Files
import kotlin.test.AfterTest
import kotlin.test.BeforeTest
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/** Plugins that Duskcord's pages in Phoenix turn on and off, as the other client does. */
class PluginsWithoutJSTest {
    private val dir: File = Files.createTempDirectory("plugins-without-js").toFile()
    private val added = mutableListOf<String>()

    @BeforeTest
    fun setUp() {
        PluginStatesStore.resetForTests()
        PluginStatesStore.ensureLoaded(pluginPaths(dir.absolutePath))
    }

    @AfterTest
    fun cleanUp() {
        added.forEach(pluginRegistry::forget)
        PluginStatesStore.resetForTests()
        SourcesStore.resetForTests()
        dir.deleteRecursively()
    }

    /** Installs a plugin that needs [required] and can use [optional]. */
    private fun install(
        id: String,
        required: List<String> = emptyList(),
        optional: List<String> = emptyList(),
        flags: Set<InternalPluginFlags> = emptySet(),
    ) {
        val dependencies = required.associateWith { PluginDependency() } +
            optional.associateWith { PluginDependency(optional = true) }
        val manifest = PluginManifest(id, id, "", "Ana", dependencies = dependencies, version = Version.parse("1.0.0"))
        pluginRegistry.add(PluginFactory(manifest, flags) { plugin {} })
        added += id
    }

    private fun on(id: String) = PluginsWithoutJS.isEnabled(id)

    private fun byUser(id: String) = PluginFlags.REQUIRED_BY_USER in PluginStatesStore.active.entryFlags(id).orEmpty()

    @Test
    fun `turning a plugin on turns on what it needs, which the user didn't ask for`() {
        install("a", required = listOf("b"))
        install("b", required = listOf("c"))
        install("c")
        assertEquals(listOf("c", "b"), PluginsWithoutJS.disabledDependencies("a"))

        PluginsWithoutJS.enable("a")
        assertTrue(on("a") && on("b") && on("c"))
        assertTrue(byUser("a"))
        assertFalse(byUser("b") || byUser("c"))
        assertEquals(setOf(PluginFlags.ENABLED, PluginFlags.REQUIRED_BY_USER), PluginsWithoutJS.flagsOf("a"))
    }

    @Test
    fun `a plugin with a dependency that isn't installed stays off`() {
        install("a", required = listOf("missing"))
        assertEquals(listOf("missing"), PluginsWithoutJS.missingDependencies("a"))
        assertFailsWith<IllegalArgumentException> { PluginsWithoutJS.enable("a") }
        assertFalse(on("a"))
    }

    @Test
    fun `turning a plugin off turns off the plugins that need it`() {
        install("a", required = listOf("b"))
        install("b")
        PluginsWithoutJS.enable("a")
        assertEquals(listOf("a"), PluginsWithoutJS.enabledRequiredDependents("b"))

        PluginsWithoutJS.disable("b")
        assertFalse(on("a") || on("b"))
    }

    @Test
    fun `an essential plugin, and one that it needs, can't be turned off`() {
        install("api", flags = setOf(InternalPluginFlags.INTERNAL, InternalPluginFlags.ESSENTIAL))
        install("core", flags = setOf(InternalPluginFlags.INTERNAL, InternalPluginFlags.ENABLED_BY_DEFAULT))
        install("needs-core", required = listOf("core"), flags = setOf(InternalPluginFlags.ESSENTIAL))
        assertTrue(on("api") && on("core"))
        assertFailsWith<IllegalArgumentException> { PluginsWithoutJS.disable("api") }
        assertFailsWith<IllegalArgumentException> { PluginsWithoutJS.disable("core") }
        assertTrue(on("api") && on("core"))
    }

    @Test
    fun `finds what only the plugin that goes off used`() {
        install("a", required = listOf("b"))
        install("b", required = listOf("c"))
        install("c")
        PluginsWithoutJS.enable("a")
        PluginsWithoutJS.disable("a")
        assertEquals(listOf("b", "c"), PluginsWithoutJS.unusedDependencies("a"))
        assertFalse(PluginsWithoutJS.isUsed("b"))
    }

    @Test
    fun `keeps what another plugin uses, and what the user turned on`() {
        install("a", required = listOf("shared", "chosen"))
        install("other", required = listOf("shared"))
        install("shared")
        install("chosen")
        PluginsWithoutJS.enable("chosen")
        PluginsWithoutJS.enable("other")
        PluginsWithoutJS.enable("a")
        PluginsWithoutJS.disable("a")
        assertEquals(emptyList(), PluginsWithoutJS.unusedDependencies("a"))
        assertTrue(PluginsWithoutJS.isUsed("shared"))
    }

    @Test
    fun `keeps what is on by default, and counts optional dependencies that are on`() {
        install("a", required = listOf("default"), optional = listOf("extra"))
        install("default", flags = setOf(InternalPluginFlags.INTERNAL, InternalPluginFlags.ENABLED_BY_DEFAULT))
        install("extra")
        PluginsWithoutJS.enable("a")
        // An optional dependency that is on, which the user didn't turn on by itself
        PluginStatesStore.active.write("extra", setOf(PluginFlags.ENABLED))
        PluginsWithoutJS.disable("a")
        assertEquals(listOf("extra"), PluginsWithoutJS.unusedDependencies("a"))
    }

    @Test
    fun `pauses the updates of an installed plugin, not of one that comes with Duskcord`() {
        install("internal", flags = setOf(InternalPluginFlags.INTERNAL))
        for (id in listOf("internal", "unknown")) {
            assertFailsWith<IllegalArgumentException> { PluginsWithoutJS.setHeld(dir.absolutePath, id, held = true) }
        }
    }
}
