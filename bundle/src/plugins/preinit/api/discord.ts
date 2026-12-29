import { defineLazyProperty } from '@duskcord/utils/object'
import { wrapLogger } from '~/console/capture'
import { recordPluginLog } from '~/console/state'
import type { InitPluginApi } from '@duskcord/plugins/types'

export function init({
    decorate,
    unscoped: {
        discord: {
            common: {
                logger: { Logger },
            },
        },
    },
}: InitPluginApi) {
    decorate(plugin => {
        defineLazyProperty(plugin.api, 'logger', () => {
            const { id } = plugin.manifest
            // Discord's logger writes to nothing the user can see in a release, so the console gets it too
            return wrapLogger(
                new Logger(`Duskcord > Plugins (${id})`),
                (level, args, isPrivate) =>
                    recordPluginLog(id, level, args, isPrivate),
            )
        })
    })
}
