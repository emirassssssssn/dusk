import defer * as Plugins from '@duskcord/plugins/_'
import { formatVersion } from '@duskcord/plugins/utils'

/** Returns the external plugins that run or are starting, as `id version`. */
export function runningPlugins() {
    const { PluginStatus, getInternalPluginMeta, isPluginInternal, pList } =
        Plugins
    const running: string[] = []

    for (const plugin of pList.values()) {
        const meta = getInternalPluginMeta(plugin)
        if (
            !isPluginInternal(meta) &&
            meta.status & (PluginStatus.Starting | PluginStatus.Started)
        )
            running.push(
                `${plugin.manifest.id} ${formatVersion(plugin.manifest.version)}`,
            )
    }

    return running
}
