import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { BuildEnvironment, FullVersion } from '~/constants'
import DuskcordIcon from '~assets/DuskcordIcon'
import { Setting } from '../constants'
import { CopyableSetting } from './shared'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordVersionSetting: SettingsItem = CopyableSetting(
    {
        parent: Setting.Duskcord,
        IconComponent: () => <TableRowAssetIcon id={DuskcordIcon} />,
        useTitle: () => 'Duskcord',
    },
    () => `${FullVersion} (${BuildEnvironment})`,
)

export default DuskcordVersionSetting
