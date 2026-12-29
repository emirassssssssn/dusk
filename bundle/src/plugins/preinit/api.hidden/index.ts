/// <reference path="../../../../types/globals.hidden.ts" />

import { hiddenApi } from '@duskcord/hidden'
import { registerInternalPlugin } from '@duskcord/plugins/_'
import manifest from './manifest.json'

const pluginHiddenApi = registerInternalPlugin(manifest, {
    preInit({ cleanup, unscoped }) {
        globalThis.duskcord = unscoped
        unscoped.hidden = hiddenApi

        cleanup(() => {
            // biome-ignore lint/performance/noDelete: We want to remove the API completely
            delete globalThis.duskcord
            // biome-ignore lint/performance/noDelete: We want to remove the API completely
            delete unscoped.hidden
        })
    },
})

export default pluginHiddenApi
