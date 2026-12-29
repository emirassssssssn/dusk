import { ToastActionCreators } from '@duskcord/discord/actions'
import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { ReactNative } from '@duskcord/react'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const CopyIcon = lookupGeneratedIconComponent('CopyIcon')

export const CopyableSetting = (
    item: Omit<SettingsItem, 'type' | 'onClick'>,
    description: () => string,
): SettingsItem => ({
    ...item,
    useDescription: item.useDescription ?? (() => description()),
    type: 'pressable',
    onPress() {
        Clipboard.setString(description())
        ToastActionCreators.open('DUSKCORD_SETTING_COPIED', {
            text: t.copied,
            icon: CopyIcon,
        })
    },
})

/** Whether React Native runs the app. Discord's Phoenix client has none, and its version reads 0.0.0 there. */
export const hasReactNative = () => {
    const { major, minor, patch } =
        ReactNative.Platform.constants.reactNativeVersion
    return major !== 0 || minor !== 0 || patch !== 0
}

export const getRNVersion = () => {
    const { major, minor, patch, prerelease } =
        ReactNative.Platform.constants.reactNativeVersion
    return `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ''}`
}
