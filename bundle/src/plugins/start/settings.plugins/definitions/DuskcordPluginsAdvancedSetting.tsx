import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordPluginsAdvancedSettingScreen from '../screens/DuskcordPluginsAdvancedSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordPluginsAdvancedSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="SettingsIcon" />,
    useTitle: () => t.advanced,
    screen: {
        route: RouteNames[Setting.DuskcordPluginsAdvanced],
        getComponent: () => DuskcordPluginsAdvancedSettingScreen.default,
    },
}

export default DuskcordPluginsAdvancedSetting
