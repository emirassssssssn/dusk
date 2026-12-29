import {
    onSettingsModulesLoaded,
    registerSettingsItem,
} from '@duskcord/discord/modules/settings'
import { Setting } from '~plugins/start/settings/constants'
import DuskcordEnterRecoveryModeSetting from './definitions/DuskcordEnterRecoveryModeSetting'

onSettingsModulesLoaded(() => {
    registerSettingsItem(
        Setting.DuskcordEnterRecoveryMode,
        DuskcordEnterRecoveryModeSetting,
    )
})
