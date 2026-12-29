import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Setting } from '../constants'
import { CopyableSetting, getRNVersion, hasReactNative } from './shared'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const ReactNativeVersionSetting: SettingsItem = CopyableSetting(
    {
        parent: Setting.Duskcord,
        IconComponent: () => <TableRowAssetIcon name="ScienceIcon" />,
        useTitle: () => 'React Native',
        usePredicate: hasReactNative,
    },
    getRNVersion,
)

export default ReactNativeVersionSetting
