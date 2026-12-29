import { t } from '~/module-browser/messages'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordModuleSettingScreen from '../screens/DuskcordModuleSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

/** Page of one module, opened from the module browser and the inspector. No row leads to it. */
const DuskcordModuleSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    unsearchable: true,
    useTitle: () => t.module,
    screen: {
        route: RouteNames[Setting.DuskcordModule],
        getComponent: () => DuskcordModuleSettingScreen.default,
    },
}

export default DuskcordModuleSetting
