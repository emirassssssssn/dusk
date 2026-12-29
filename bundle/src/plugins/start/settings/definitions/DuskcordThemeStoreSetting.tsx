import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { t } from '~/themes/ui/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordThemeStoreSettingScreen from '../screens/DuskcordThemeStoreSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

/** The themes of the user's repositories, opened from the Themes page. */
const DuskcordThemeStoreSetting: SettingsItem = {
    parent: Setting.DuskcordThemes,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="CompassIcon" />,
    useTitle: () => t.store,
    screen: {
        route: RouteNames[Setting.DuskcordThemeStore],
        getComponent: () => DuskcordThemeStoreSettingScreen.default,
    },
}

export default DuskcordThemeStoreSetting
