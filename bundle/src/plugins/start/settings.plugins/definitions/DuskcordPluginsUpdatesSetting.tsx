import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordPluginsUpdatesSettingScreen from '../screens/DuskcordPluginsUpdatesSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordPluginsUpdatesSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="DownloadIcon" />,
    useTitle: () => t.pluginUpdates,
    screen: {
        route: RouteNames[Setting.DuskcordPluginsUpdates],
        getComponent: () => DuskcordPluginsUpdatesSettingScreen.default,
    },
}

export default DuskcordPluginsUpdatesSetting
