import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { textOf } from '@duskcord/settings'
import { PreferencesSchema, preferences } from '~/preferences'
import { Setting } from '../constants'
import type { SettingsItem } from '@duskcord/discord/modules/settings'
import type { PreferenceKey } from '~/preferences'

/** A switch of the Duskcord page for one of Duskcord's own features. */
function PreferenceSetting(key: PreferenceKey, icon: string): SettingsItem {
    const { label, description } = PreferencesSchema[key]

    return {
        parent: Setting.Duskcord,
        type: 'toggle',
        IconComponent: () => <TableRowAssetIcon name={icon} />,
        useTitle: () => textOf(label) ?? key,
        useDescription: () => textOf(description) ?? '',
        useValue: () => preferences.use(key),
        onValueChange: value => preferences.set(key, value),
    }
}

export const DuskcordPluginCardsSetting = PreferenceSetting(
    'pluginCards',
    'EmbedIcon',
)

export const DuskcordThemeCardsSetting = PreferenceSetting(
    'themeCards',
    'PaintPaletteIcon',
)

export const DuskcordLeaveVoiceOnCloseSetting = PreferenceSetting(
    'leaveVoiceOnClose',
    'PhoneHangUpIcon',
)

export const DuskcordTurnOffBrokenPluginsSetting = PreferenceSetting(
    'turnOffBrokenPlugins',
    'ShieldIcon',
)

export const DuskcordSaveLogsSetting = PreferenceSetting(
    'saveLogs',
    'ClipboardListIcon',
)
