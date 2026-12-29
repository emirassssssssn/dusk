import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { t } from '~/styles/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordStylesSettingScreen from '../screens/DuskcordStylesSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordStylesSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="PaintbrushThinIcon" />,
    useTitle: () => t.styles,
    screen: {
        route: RouteNames[Setting.DuskcordStyles],
        getComponent: () => DuskcordStylesSettingScreen.default,
    },
}

export default DuskcordStylesSetting
