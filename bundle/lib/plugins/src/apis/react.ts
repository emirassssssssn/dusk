import * as PluginApiReact_ from '@duskcord/react'
import * as PluginApiReactJsxRuntime from '@duskcord/react/jsx-runtime'
import * as PluginApiReactNative from '@duskcord/react/native'
import { spreadDescriptors } from '.'

export type PluginApiReact = typeof PluginApiReact_ & {
    jsxRuntime: typeof PluginApiReactJsxRuntime
    native: typeof PluginApiReactNative
}

export const react: PluginApiReact = spreadDescriptors(PluginApiReact_, {
    jsxRuntime: PluginApiReactJsxRuntime,
    native: PluginApiReactNative,
})
