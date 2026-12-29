import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { getBridgeInfo } from '@duskcord/modules/native'
import { Setting } from '../constants'
import { t } from '../messages'
import { CopyableSetting } from './shared'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const bridgeInfo = getBridgeInfo()

const LoaderVersionSetting: SettingsItem = CopyableSetting(
    {
        parent: Setting.Duskcord,
        IconComponent: () => <TableRowAssetIcon name="SendMessageIcon" />,
        useTitle: () => t.loader,
        usePredicate: () => Boolean(bridgeInfo),
    },
    () => `${bridgeInfo!.name} (${bridgeInfo!.version})`,
)

export default LoaderVersionSetting
