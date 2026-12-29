import { createPluginUi } from '@duskcord/ui/_'
import { defineLazyProperty } from '@duskcord/utils/object'
import type { InitPluginApi } from '@duskcord/plugins/types'

export function init({ decorate }: InitPluginApi) {
    decorate(({ api, manifest: { id } }) => {
        defineLazyProperty(api, 'ui', () => {
            const [ui, closeAll] = createPluginUi(id)
            api.cleanup(closeAll)
            return ui
        })
    })
}
