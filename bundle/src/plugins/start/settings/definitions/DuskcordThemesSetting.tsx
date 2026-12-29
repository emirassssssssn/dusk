import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordThemesSettingScreen from '../screens/DuskcordThemesSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordThemesSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="PaintPaletteIcon" />,
    useTitle: () => t.themes,
    screen: {
        route: RouteNames[Setting.DuskcordThemes],
        getComponent: () => DuskcordThemesSettingScreen.default,
    },
}

export default DuskcordThemesSetting
