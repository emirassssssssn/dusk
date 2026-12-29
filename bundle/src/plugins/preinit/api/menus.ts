import {
    createMenus,
    setMenuErrorHandler,
    setMenuPatchErrorHandler,
} from '@duskcord/menus/_'
import { pList } from '@duskcord/plugins/_'
import { getErrorStack } from '@duskcord/utils/error'
import { defineLazyProperty } from '@duskcord/utils/object'
import type { InitPluginApi } from '@duskcord/plugins/types'

export function init({ decorate }: InitPluginApi) {
    setMenuErrorHandler((error, owner) => {
        const plugin = owner === undefined ? undefined : pList.get(owner)
        if (plugin) return plugin.reportError(error)

        nativeLoggingHook(`A menu item failed: ${getErrorStack(error)}`, 2)
    })

    setMenuPatchErrorHandler((error, menu) =>
        nativeLoggingHook(
            `Could not add items to the ${menu} menu: ${getErrorStack(error)}`,
            2,
        ),
    )

    decorate(({ api, manifest: { id } }) => {
        defineLazyProperty(api, 'menus', () =>
            createMenus(id, remove => api.cleanup(remove)),
        )
    })
}
