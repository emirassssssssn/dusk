import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Setting } from '../constants'
import { t } from '../messages'
import { CopyableSetting, getRNVersion, hasReactNative } from './shared'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const ReactNativeVersionSetting: SettingsItem = CopyableSetting(
    {
        parent: Setting.Duskcord,
        IconComponent: () => <TableRowAssetIcon name="ScienceIcon" />,
        useTitle: () => 'React Native',
    },
    // The row stays in Discord's Phoenix client, so the page is the same in both clients
    () => (hasReactNative() ? getRNVersion() : t.notInPhoenix),
)

export default ReactNativeVersionSetting
