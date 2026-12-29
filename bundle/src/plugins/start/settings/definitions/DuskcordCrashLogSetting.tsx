import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordCrashLogSettingScreen from '../screens/DuskcordCrashLogSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordCrashLogSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="FileWarningIcon" />,
    useTitle: () => t.crashLog,
    useDescription: () => t.whyDiscordClosed,
    screen: {
        route: RouteNames[Setting.DuskcordCrashLog],
        getComponent: () => DuskcordCrashLogSettingScreen.default,
    },
}

export default DuskcordCrashLogSetting
