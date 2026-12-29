import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Setting } from '../constants'
import { CopyableSetting } from './shared'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const props = HermesInternal.getRuntimeProperties()

const HermesVersionSetting: SettingsItem = CopyableSetting(
    {
        parent: Setting.Duskcord,
        IconComponent: () => <TableRowAssetIcon name="TranscriptOutlineIcon" />,
        useTitle: () => 'Hermes',
        // Discord's Phoenix client has no Hermes
        usePredicate: () => props['Bytecode Version'] !== undefined,
    },
    () => `${props['Bytecode Version']} (${props.Build})`,
)

export default HermesVersionSetting
