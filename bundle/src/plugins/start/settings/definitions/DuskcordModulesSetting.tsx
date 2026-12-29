import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { t } from '~/module-browser/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordModulesSettingScreen from '../screens/DuskcordModulesSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordModulesSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="FolderIcon" />,
    useTitle: () => t.modules,
    useDescription: () => t.modulesDescription,
    screen: {
        route: RouteNames[Setting.DuskcordModules],
        getComponent: () => DuskcordModulesSettingScreen.default,
    },
}

export default DuskcordModulesSetting
