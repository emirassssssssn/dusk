import { Design } from '../discord/design'
import { BaseIconImage } from '../discord/design/icons'
import { FormRadio, FormSwitch } from '../discord/design/table'
import { Text, TextStyleSheet } from '../discord/design/text'
import {
    BottomSheetModule,
    ClipboardModule,
    FlashListModule,
    NetInfo,
    nodeUtil,
    SafeAreaContext,
} from '../discord/externals'
import { JumpActions, RouterUtils } from '../discord/jumps'
import { MessageActions } from '../discord/messages'
import { ModalActionCreators } from '../discord/modals'
import {
    ReactNavigationNative,
    ReactNavigationStack,
    RootNavigationRef,
    setScreenFinder,
} from '../discord/navigation'
import {
    ActionSheetActionCreators,
    AlertActionCreators,
    ToastActionCreators,
} from '../discord/overlays'
import { setDefaultTitle } from '../discord/pages'
import {
    OverviewScreen,
    RendererConfig,
    RouteTitle,
    SettingHookHarness,
    SettingListRenderer,
    SettingSearch,
    SettingsNavigator,
    screenOf,
} from '../discord/settings'
import { define, Empty, esModule, fillers, shape } from '../metro/table'
import { AlertsModule } from '../screens/menu'
import { ClassCallCheckId, CreateClassId, ImportTrackerId } from './core'
import { ReactModuleId } from './react'
import { ReactNativeModuleId } from './react-native'

/**
 * Discord's design system, its sheets and alerts, its navigation and its settings, as modules that the bundle finds.
 *
 * Most searches of the bundle name what they look for, see `finds` in the module table. The others describe the
 * modules around the one they want, so those are laid out here the way the search expects.
 */

// The bundle gives every kind of text a stand-in through this module, found by its path
define('Text', () => esModule({ Text, LegacyText: Text, TextStyleSheet }), {
    deps: () => [ImportTrackerId],
    path: 'design/components/Text/native/Text.tsx',
})

export const BaseIconImageId = define(
    'BaseIconImage',
    () => esModule({ BaseIconImage, default: BaseIconImage }),
    {
        deps: () => [ImportTrackerId],
    },
)

define('Design', () => esModule({ ...Design }), {
    deps: () => [ImportTrackerId],
    path: 'design/native.tsx',
    finds: { 'duskcord.discord.design.Design': 3 },
})

define('FormSwitch', () => esModule({ FormSwitch }), {
    deps: () => [ImportTrackerId],
    finds: { 'duskcord.discord.design.FormSwitch': 3 },
})

define('FormRadio', () => esModule({ FormRadio }), {
    deps: () => [ImportTrackerId],
    finds: { 'duskcord.discord.design.FormRadio': 3 },
})

define('ActionSheetActionCreators', () => ActionSheetActionCreators, {
    deps: () => [ImportTrackerId],
    finds: { 'duskcord.discord.actions.ActionSheetActionCreators': 3 },
})

// Discord has its alerts of before the new design in the same module, as the default export. Plugins find that
// one by the path.
define(
    'AlertActionCreators',
    () =>
        esModule(
            Object.assign(AlertActionCreators, {
                default: AlertsModule.default,
            }),
        ),
    {
        deps: () => [ImportTrackerId],
        path: 'actions/native/AlertActionCreators.tsx',
        finds: { 'duskcord.discord.actions.AlertActionCreators': 3 },
    },
)

// The bundle takes the first module with these names whose first dependency is not the import tracker
define('ToastActionCreators', () => ToastActionCreators, {
    deps: () => [Empty, ImportTrackerId],
    finds: { 'duskcord.discord.actions.ToastActionCreators': 3 },
})

// Found by the names of its functions. Plugins patch two of them to change a message before it leaves, and call
// another one to go to a message.
define(
    'MessageActionCreators',
    () => Object.assign(MessageActions, JumpActions),
    { deps: () => [ImportTrackerId] },
)

// Found by the names of its functions, with which plugins open a chat
define('RouterUtils', () => esModule(RouterUtils), {
    deps: () => [ImportTrackerId],
})

// Found by its path, for the setup guide
define(
    'ModalActionCreators',
    () => esModule({ default: ModalActionCreators }),
    {
        deps: () => [ImportTrackerId],
        path: 'actions/ModalActionCreators.tsx',
    },
)

define('RootNavigationRef', () => RootNavigationRef, {
    deps: () => [ImportTrackerId],
    finds: { 'duskcord.discord.modules.mainTabsV2.RootNavigationRef': 3 },
})

// Found by its exports and by two modules it depends on: one without dependencies, and one whose first dependency
// depends on exactly two of Babel's helpers
define('@react-navigation/native', () => ReactNavigationNative, {
    deps: () => [
        Empty,
        shape(() => [shape(() => [CreateClassId, ClassCallCheckId])]),
    ],
})

define('@react-navigation/stack', () => ReactNavigationStack, {
    finds: { 'duskcord.externals.ReactNavigation.ReactNavigationStack': 3 },
})

define('react-native-safe-area-context', () => SafeAreaContext, {
    finds: {
        'duskcord.externals.ReactNativeSafeAreaContext.ReactNativeSafeAreaContext': 3,
    },
})

define('@gorhom/bottom-sheet', () => BottomSheetModule, {
    finds: { 'duskcord.externals.Gorhom.BottomSheet': 3 },
})

define('@shopify/flash-list', () => FlashListModule, {
    finds: { 'duskcord.externals.Shopify.FlashList': 3 },
})

// Found by its exports and by exactly these dependencies: the next two modules, of which the first depends on React
// and the second, and the second on React Native and the module after it
define('@react-native-clipboard/clipboard', () => esModule(ClipboardModule), {
    deps: id => [id + 1, id + 2],
})
define('clipboard (hook)', () => ({}), { deps: id => [ReactModuleId, id + 1] })
define('clipboard (native)', () => ({}), {
    deps: id => [ReactNativeModuleId, id + 1],
})
fillers(1)

// Found by its exports and by these dependencies in this order
define('@react-native-community/netinfo', () => NetInfo, {
    deps: id => [ReactModuleId, ReactNativeModuleId, id + 1, id + 2, Empty],
})
fillers(2)

// Found by its exports and by three dependencies: one that starts with the second and fourth module after this one,
// and two without dependencies
define('util', () => nodeUtil, {
    deps: id => [shape(() => [id + 2, id + 4]), Empty, Empty],
})
fillers(4)

// What follows runs after the app started, as Discord loads its settings when they are first opened. The bundle
// waits for these in its last stage.
define('SettingRendererConfig', () => RendererConfig, {
    late: true,
    deps: () => [ImportTrackerId],
})

define('SettingListRenderer', () => SettingListRenderer, {
    late: true,
    deps: () => [ImportTrackerId],
    finds: {
        'duskcord.discord.modules.settings.renderer.SettingListRenderer': 3,
    },
})

define('SettingHookHarness', () => esModule({ default: SettingHookHarness }), {
    late: true,
    deps: () => [ImportTrackerId],
    path: 'modules/settings/native/renderer/SettingHookHarness.tsx',
})

define('SettingsNavigator', () => esModule({ default: SettingsNavigator }), {
    late: true,
    deps: () => [ImportTrackerId],
    path: 'modules/user_settings/core/native/SettingsNavigator.tsx',
})

define('SettingsOverviewScreen', () => esModule(OverviewScreen), {
    late: true,
    deps: () => [ImportTrackerId],
    path: 'modules/user_settings/overview/native/SettingsOverviewScreen.tsx',
})

define('useSettingSearchResults', () => SettingSearch, {
    late: true,
    deps: () => [ImportTrackerId],
})

setScreenFinder(screenOf)
setDefaultTitle(RouteTitle)
