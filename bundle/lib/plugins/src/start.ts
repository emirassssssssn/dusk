import { isPluginStartable, startPlugin } from './_internal'
import { computePendingNodes, pListOrdered } from './_internal/dependency-graph'

computePendingNodes()

if (__DEV__)
    nativeLoggingHook(
        `\u001b[32mStarting plugins: ${pListOrdered.map(x => `\u001b[33m${x.manifest.id}\u001b[0m`).join(' -> ')}\u001b[0m`,
        1,
    )

// Twice in the list: plugins with a dependent that an earlier stage ordered
for (const plugin of new Set(pListOrdered))
    if (isPluginStartable(plugin)) startPlugin(plugin)
