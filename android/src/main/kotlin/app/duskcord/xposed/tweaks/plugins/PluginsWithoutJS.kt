package app.duskcord.xposed.tweaks.plugins

import app.duskcord.plugins.PluginFlags
import app.duskcord.plugins.PluginStatesStore
import app.duskcord.plugins.external.requireValidPluginId
import app.duskcord.plugins.pluginLog
import app.duskcord.plugins.repos.RepoStore
import app.duskcord.plugins.repos.SourcesStore
import app.duskcord.xposed.tweaks.plugins.internal.InternalPluginFlags
import app.duskcord.xposed.tweaks.plugins.internal.internalPluginOf
import java.io.File

/**
 * Changes plugins from Duskcord's pages in Phoenix, where JS doesn't run.
 *
 * These are the changes of `duskcord.plugins.*`, without telling JS or waiting for it. They go to the slot that the
 * user chose, so they apply when the other client starts. A native half that runs in this process keeps running until
 * then, except for an uninstalled plugin, whose half stops at once.
 */
internal object PluginsWithoutJS {
    /** Whether [pluginId] is on in the slot that the next start uses. */
    fun isEnabled(pluginId: String): Boolean {
        val active = PluginStatesStore.active
        if (active.isPluginEnabled(pluginId)) return true
        val factory = pluginRegistry.factories[pluginId] ?: return false
        return InternalPluginFlags.ESSENTIAL in factory.internalFlags ||
            (InternalPluginFlags.ENABLED_BY_DEFAULT in factory.internalFlags && !active.hasPlugin(pluginId))
    }

    /** The flags of [pluginId] in the slot that the next start uses, as the classic's options show them. */
    fun flagsOf(pluginId: String): Set<PluginFlags> {
        val flags = PluginStatesStore.active.entryFlags(pluginId).orEmpty()
        return if (isEnabled(pluginId)) flags + PluginFlags.ENABLED else flags
    }

    /** Required dependencies of [pluginId] that aren't installed. */
    fun missingDependencies(pluginId: String): List<String> =
        pluginRegistry.knownDependencies.requiredDependencies(pluginId).filter { it !in pluginRegistry.factories }

    /** Required dependencies of [pluginId] that are off, with theirs, in the order that turns them on. */
    fun disabledDependencies(pluginId: String): List<String> {
        val found = LinkedHashSet<String>()
        fun visit(id: String) {
            for (dependency in pluginRegistry.knownDependencies.requiredDependencies(id)) {
                if (dependency in found || dependency !in pluginRegistry.factories) continue
                visit(dependency)
                if (!isEnabled(dependency)) found += dependency
            }
        }
        visit(pluginId)
        return found.toList()
    }

    /** Plugins that are on and need [pluginId], with the ones that need those. */
    fun enabledRequiredDependents(pluginId: String): List<String> =
        pluginRegistry.knownDependencies.requiredDependents(pluginId).filter(::isEnabled)

    /**
     * Dependencies that nothing uses once [pluginId] is off, as `getUnusedPluginDependencies` finds them: they are on,
     * turned on neither by the user nor by default, and every plugin that uses them is off or goes off with them.
     */
    fun unusedDependencies(pluginId: String): List<String> {
        val removed = linkedSetOf(pluginId)
        val unused = ArrayList<String>()
        fun isUnused(id: String) = id !in removed &&
            isEnabled(id) &&
            PluginFlags.REQUIRED_BY_USER !in PluginStatesStore.active.entryFlags(id).orEmpty() &&
            !isEnabledByDefault(id) &&
            dependentsOf(id).all { it in removed || !isEnabled(it) }

        // A dependency of two plugins that go off only counts once both of them are in
        var changed = true
        while (changed) {
            changed = false
            for (id in removed.toList()) {
                for (dependency in installedDependencies(id)) {
                    if (!isUnused(dependency)) continue
                    removed += dependency
                    unused += dependency
                    changed = true
                }
            }
        }
        return unused
    }

    /** Whether a plugin that is on uses [pluginId]. */
    fun isUsed(pluginId: String) = dependentsOf(pluginId).any(::isEnabled)

    /** The installed dependencies of [pluginId]: the required ones, and the optional ones that are on and fit. */
    private fun installedDependencies(pluginId: String): List<String> {
        val manifest = pluginRegistry.knownManifests()[pluginId] ?: return emptyList()
        val unsatisfied = unsatisfiedOptionalDependencies(pluginId)
        return manifest.dependencies.filter { (id, spec) ->
            id in pluginRegistry.factories && (!spec.optional || (isEnabled(id) && id !in unsatisfied))
        }.keys.toList()
    }

    /** The plugins that need [pluginId], and the ones that use it while it is on. */
    private fun dependentsOf(pluginId: String): List<String> {
        val enabled = isEnabled(pluginId)
        return pluginRegistry.knownManifests().values.filter { manifest ->
            val spec = manifest.dependencies[pluginId] ?: return@filter false
            !spec.optional || (enabled && pluginId !in unsatisfiedOptionalDependencies(manifest.id))
        }.map { it.id }
    }

    private fun unsatisfiedOptionalDependencies(pluginId: String): Set<String> =
        runCatching { pluginRegistry.dependencies.unsatisfiedOptionalDependencies(pluginId) }
            .getOrDefault(emptySet())

    private fun isEnabledByDefault(pluginId: String): Boolean {
        val flags = pluginRegistry.factories[pluginId]?.internalFlags ?: return false
        return InternalPluginFlags.ESSENTIAL in flags || InternalPluginFlags.ENABLED_BY_DEFAULT in flags
    }

    /**
     * Turns [pluginId] on, with the dependencies that are off, as `enablePluginInActiveSlot` does. The dependencies
     * aren't required by the user, so the other client can offer to turn them off when nothing needs them.
     */
    fun enable(pluginId: String) {
        require(missingDependencies(pluginId).isEmpty()) { "Plugin $pluginId has missing dependencies" }
        PluginStatesStore.batchSave {
            for (dependency in disabledDependencies(pluginId)) write(dependency, requiredByUser = false)
            write(pluginId, requiredByUser = true)
        }
    }

    private fun write(pluginId: String, requiredByUser: Boolean) {
        // Flags without a bit only live in this session, and enablePlugin keeps them too
        val sessionOnly = PluginStatesStore.active.entryFlags(pluginId).orEmpty().filter { it.bit == 0 }
        PluginStatesStore.active.write(pluginId, (sessionOnly + pluginEnablementFlags(requiredByUser)).toSet())
    }

    /**
     * Turns [pluginId] off, with the plugins that need it, as [disablePlugin] does. Refuses an essential plugin, or one
     * that an essential plugin needs.
     */
    fun disable(pluginId: String) {
        val toDisable = pluginRegistry.knownDependencies.requiredDependents(pluginId) + pluginId
        for (id in toDisable) require(!isEssential(id)) { "Plugin $id is essential and cannot be disabled" }

        PluginStatesStore.batchSave {
            for (id in toDisable) {
                val current = pluginRegistry.loaded[id]?.scope?.flags?.value
                    ?: PluginStatesStore.boot.entryFlags(id).orEmpty()
                val flags = current.filter { it.persistAfterDisable }.toSet()
                PluginStatesStore.active.write(id, flags)
                // A native half that runs keeps its flags in step, or it would write the old ones back
                pluginRegistry.loaded[id]?.let { it.scope.flags.value = flags }
            }
        }
    }

    /** Pauses or resumes the updates of [pluginId], as `duskcord.plugins.setHeld` does. */
    fun setHeld(dataDir: String, pluginId: String, held: Boolean) {
        SourcesStore.ensureLoaded(pluginPaths(dataDir))
        val factory = requireNotNull(pluginRegistry.factories[pluginId]) { "Unknown plugin: $pluginId" }
        require(InternalPluginFlags.INTERNAL !in factory.internalFlags || SourcesStore[pluginId] != null) {
            "Plugin $pluginId is internal and updates with Duskcord itself"
        }
        SourcesStore.setHeld(pluginId, held)
    }

    /** Deletes the files and settings of [pluginId] in the slot that the user chose, as the other client does. */
    fun clearData(dataDir: String, pluginId: String) {
        requireValidPluginId(pluginId)
        File(pluginStorageRoot(dataDir), pluginId).deleteRecursively()
    }

    /**
     * Uninstalls [pluginId], as `duskcord.plugins.uninstall` does, and stops its native half if it runs. An installed
     * copy of a plugin that comes with Duskcord gives way to the one that came with it.
     *
     * @return whether the plugin that came with Duskcord is back
     */
    fun uninstall(dataDir: String, pluginId: String): Boolean {
        requireValidPluginId(pluginId)
        val factory = pluginRegistry.factories[pluginId]
        require(factory == null || InternalPluginFlags.INTERNAL !in factory.internalFlags) {
            "Plugin $pluginId is internal and cannot be uninstalled"
        }

        disable(pluginId)
        pluginRegistry.loaded.remove(pluginId)?.let { entry ->
            entry.persistJob.cancel()
            entry.errorSyncJob.cancel()
            runCatching { entry.plugin.stop(entry.scope) }
                .onFailure { pluginLog.e("Plugin $pluginId threw in stop()", it) }
        }
        pluginRegistry.forget(pluginId)

        File(externalPluginsRoot(dataDir), pluginId).deleteRecursively()
        for (dir in pluginStorageDirsOfAllSlots(dataDir, pluginId)) dir.deleteRecursively()
        PluginStatesStore.removePluginFromAllSlots(pluginPaths(dataDir), pluginId)
        SourcesStore.ensureLoaded(pluginPaths(dataDir))
        runCatching { SourcesStore.remove(pluginId) }
            .onFailure { pluginLog.e("Failed to remove plugin source for $pluginId", it) }
        pluginLog.i("Uninstalled plugin in Phoenix: $pluginId")

        val stub = internalPluginOf(pluginId) ?: return false
        pluginRegistry.add(stub)
        stub.defaultSource?.let { source ->
            runCatching { SourcesStore.set(pluginId, source) }
                .onFailure { pluginLog.e("Failed to record stub source for $pluginId", it) }
        }
        pluginLog.i("Restored internal plugin: $pluginId")
        return true
    }

    /** The name of the repository at [url], as its last index has it. */
    fun repositoryName(dataDir: String, url: String): String? = runCatching {
        RepoStore.ensureLoaded(pluginPaths(dataDir))
        RepoStore.cachedIndex(url)?.name
    }.getOrNull()

    private fun isEssential(pluginId: String) =
        pluginRegistry.factories[pluginId]?.let { InternalPluginFlags.ESSENTIAL in it.internalFlags } ?: false
}
