import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { FullVersion } from '~/constants'
import DuskcordIcon from '~assets/DuskcordIcon'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordSettingScreen from '../screens/DuskcordSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon id={DuskcordIcon} />,
    useTitle: () => 'Duskcord',
    useTrailing: () => FullVersion,
    screen: {
        route: RouteNames[Setting.Duskcord],
        getComponent: () => DuskcordSettingScreen.default,
    },
}

export default DuskcordSetting
