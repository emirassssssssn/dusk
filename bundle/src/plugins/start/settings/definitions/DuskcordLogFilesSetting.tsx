import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { t } from '~/console/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordLogFilesSettingScreen from '../screens/DuskcordLogFilesSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordLogFilesSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="FileIcon" />,
    useTitle: () => t.logFiles,
    useDescription: () => t.logFilesDescription,
    screen: {
        route: RouteNames[Setting.DuskcordLogFiles],
        getComponent: () => DuskcordLogFilesSettingScreen.default,
    },
}

export default DuskcordLogFilesSetting
