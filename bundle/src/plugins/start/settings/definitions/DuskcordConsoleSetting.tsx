import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { t } from '~/console/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordConsoleSettingScreen from '../screens/DuskcordConsoleSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordConsoleSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="BugIcon" />,
    useTitle: () => t.console,
    useDescription: () => t.consoleDescription,
    screen: {
        route: RouteNames[Setting.DuskcordConsole],
        getComponent: () => DuskcordConsoleSettingScreen.default,
    },
}

export default DuskcordConsoleSetting
