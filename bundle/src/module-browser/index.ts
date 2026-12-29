import { hiddenApi } from '@duskcord/hidden'
import { createModuleRegistry } from './registry'
import type { ModuleRegistry } from './registry'

let registry: ModuleRegistry | undefined

/**
 * The module table of the app, read through Duskcord's internal API. Made at the first use, as only the
 * developer tools need it.
 */
export function getModuleRegistry(): ModuleRegistry {
    if (registry) return registry

    const { patches, runtime } = hiddenApi.modules.metro
    registry = createModuleRegistry({
        modules: patches.mList,
        dependencies: patches.mDeps,
        paths: hiddenApi.discord.importTracker.mImportedPaths,
        loaded: patches.mInitialized,
        getSkipped: () => hiddenApi.modules.caches.getBlacklistedModules(),
        flags: {
            Initialized: runtime.Initialized,
            Initializing: runtime.Initializing,
            HasError: runtime.HasError,
        },
    })
    return registry
}
