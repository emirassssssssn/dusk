import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordPluginsBrowseSettingScreen from '../screens/DuskcordPluginsBrowseSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordPluginsBrowseSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="PlusLargeIcon" />,
    useTitle: () => t.browsePlugins,
    screen: {
        route: RouteNames[Setting.DuskcordPluginsBrowse],
        getComponent: () => DuskcordPluginsBrowseSettingScreen.default,
    },
}

export default DuskcordPluginsBrowseSetting
