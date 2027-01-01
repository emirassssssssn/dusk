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
    // Discord's Phoenix client has no React Native. Duskcord's own layer stands in for it there, and the row says
    // so, so the page has the same rows in both clients.
    () => (hasReactNative() ? getRNVersion() : t.phoenixLayer),
)

export default ReactNativeVersionSetting
