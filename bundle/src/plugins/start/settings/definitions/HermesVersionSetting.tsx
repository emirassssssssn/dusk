import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Setting } from '../constants'
import { t } from '../messages'
import { CopyableSetting } from './shared'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const props = HermesInternal.getRuntimeProperties()

const HermesVersionSetting: SettingsItem = CopyableSetting(
    {
        parent: Setting.Duskcord,
        IconComponent: () => <TableRowAssetIcon name="TranscriptOutlineIcon" />,
        useTitle: () => 'Hermes',
    },
    // Discord's Phoenix client has no Hermes. Duskcord brings its own engine for its scripts there, and the row
    // names it, so the page has the same rows in both clients.
    () =>
        props['Bytecode Version'] === undefined
            ? t.phoenixEngine
            : `${props['Bytecode Version']} (${props.Build})`,
)

export default HermesVersionSetting
