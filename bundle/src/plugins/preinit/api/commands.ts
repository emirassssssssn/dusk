import { registry, setCommandErrorHandler } from '@duskcord/commands/_'
import { pList } from '@duskcord/plugins/_'
import { getErrorStack } from '@duskcord/utils/error'
import type { InitPluginApi } from '@duskcord/plugins/types'

export function init({ decorate }: InitPluginApi) {
    setCommandErrorHandler((error, { command, owner }) => {
        const plugin = owner === undefined ? undefined : pList.get(owner)
        if (plugin) return plugin.reportError(error)

        nativeLoggingHook(
            `Command "${command.name}" failed: ${getErrorStack(error)}`,
            2,
        )
    })

    decorate(({ api, manifest: { id } }) => {
        api.commands = {
            register(command) {
                const unregister = registry.register(command, id)
                api.cleanup(unregister)
                return unregister
            },
        }
    })
}
