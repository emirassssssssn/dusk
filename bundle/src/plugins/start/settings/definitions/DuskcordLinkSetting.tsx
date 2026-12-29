import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { t } from '~/link/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordLinkSettingScreen from '../screens/DuskcordLinkSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordLinkSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="ScreenIcon" />,
    useTitle: () => t.link,
    useDescription: () => t.linkDescription,
    screen: {
        route: RouteNames[Setting.DuskcordLink],
        getComponent: () => DuskcordLinkSettingScreen.default,
    },
}

export default DuskcordLinkSetting
