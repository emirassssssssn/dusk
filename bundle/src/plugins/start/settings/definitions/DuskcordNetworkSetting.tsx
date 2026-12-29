import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordNetworkSettingScreen from '../screens/DuskcordNetworkSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordNetworkSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="GlobeEarthIcon" />,
    useTitle: () => t.network,
    screen: {
        route: RouteNames[Setting.DuskcordNetwork],
        getComponent: () => DuskcordNetworkSettingScreen.default,
    },
}

export default DuskcordNetworkSetting
