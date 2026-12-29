import defer * as Browserify from '@duskcord/externals/browserify'
import defer * as Gorhom from '@duskcord/externals/gorhom'
import defer * as ReactNativeClipboard from '@duskcord/externals/react-native-clipboard'
import defer * as ReactNativeCommunity from '@duskcord/externals/react-native-community'
import defer * as ReactNativeSafeAreaContext from '@duskcord/externals/react-native-safe-area-context'
import defer * as ReactNavigation from '@duskcord/externals/react-navigation'
import defer * as Shopify from '@duskcord/externals/shopify'
import defer * as Zustand from '@duskcord/externals/zustand'
import { defineLazyProperties } from '@duskcord/utils/object'

export interface PluginApiExternals {
    Browserify: typeof import('@duskcord/externals/browserify')
    Gorhom: typeof import('@duskcord/externals/gorhom')
    ReactNativeClipboard: typeof import('@duskcord/externals/react-native-clipboard')
    ReactNativeCommunity: typeof import('@duskcord/externals/react-native-community')
    ReactNativeSafeAreaContext: typeof import('@duskcord/externals/react-native-safe-area-context')
    ReactNavigation: typeof import('@duskcord/externals/react-navigation')
    Shopify: typeof import('@duskcord/externals/shopify')
    Zustand: typeof import('@duskcord/externals/zustand')
}

export const externals: PluginApiExternals = defineLazyProperties(
    {} as PluginApiExternals,
    {
        Browserify: () => {
            return Browserify
        },
        Gorhom: () => {
            return Gorhom
        },
        ReactNativeClipboard: () => {
            return ReactNativeClipboard
        },
        ReactNativeCommunity: () => {
            return ReactNativeCommunity
        },
        ReactNativeSafeAreaContext: () => {
            return ReactNativeSafeAreaContext
        },
        ReactNavigation: () => {
            return ReactNavigation
        },
        Shopify: () => {
            return Shopify
        },
        Zustand: () => {
            return Zustand
        },
    },
)
