import { t } from '~/themes/ui/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordThemeSettingsSettingScreen from '../screens/DuskcordThemeSettingsSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

/** Settings of one theme, opened from the Themes page. No row leads to it. */
const DuskcordThemeSettingsSetting: SettingsItem = {
    parent: Setting.DuskcordThemes,
    type: 'route',
    unsearchable: true,
    useTitle: () => t.themeSettings,
    screen: {
        route: RouteNames[Setting.DuskcordThemeSettings],
        getComponent: () => DuskcordThemeSettingsSettingScreen.default,
    },
}

export default DuskcordThemeSettingsSetting
