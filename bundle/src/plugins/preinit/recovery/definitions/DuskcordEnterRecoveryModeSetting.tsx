import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { reloadApp } from '@duskcord/modules/native/app'
import {
    isDefaultsOnlyBoot,
    requestNextBootDefaultsOnly,
} from '@duskcord/plugins/_'
import { Setting } from '~plugins/start/settings/constants'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordEnterRecoveryModeSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'pressable',
    useIsDisabled: () => isDefaultsOnlyBoot,
    useTitle: () => t.enterRecoveryMode,
    useDescription: () =>
        isDefaultsOnlyBoot ? t.inRecoveryMode : t.enterRecoveryModeDescription,
    IconComponent: () => <TableRowAssetIcon name="ShieldIcon" />,
    onPress: () => {
        requestNextBootDefaultsOnly()
        reloadApp()
    },
}

export default DuskcordEnterRecoveryModeSetting
