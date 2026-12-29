import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { isDefaultsOnlyBoot } from '@duskcord/plugins/_'
import { useEnabledPluginCountInActiveSlot } from '@duskcord/plugins/_/react'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordPluginsSettingScreen from '../screens/DuskcordPluginsSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordPluginsSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="PuzzlePieceIcon" />,
    useTitle: () => t.plugins,
    useTrailing: () =>
        t.enabledCount(useEnabledPluginCountInActiveSlot(), isDefaultsOnlyBoot),
    screen: {
        route: RouteNames[Setting.DuskcordPlugins],
        getComponent: () => DuskcordPluginsSettingScreen.default,
    },
}

export default DuskcordPluginsSetting
