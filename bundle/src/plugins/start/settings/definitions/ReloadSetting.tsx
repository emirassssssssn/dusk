import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { reloadApp } from '@duskcord/modules/native/app'
import { Setting } from '../constants'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const ReloadSetting: SettingsItem = {
    parent: Setting.Duskcord,
    IconComponent: () => <TableRowAssetIcon name="RetryIcon" />,
    useTitle: () => t.reloadApp,
    onPress: () => {
        reloadApp()
    },
    type: 'pressable',
}

export default ReloadSetting
