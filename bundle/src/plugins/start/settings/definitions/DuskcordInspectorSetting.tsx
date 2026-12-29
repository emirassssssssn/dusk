import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import defer * as Inspector from '~/inspector'
import { t } from '~/inspector/messages'
import { Setting } from '../constants'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordInspectorSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'pressable',
    IconComponent: () => <TableRowAssetIcon name="MagnifyingGlassIcon" />,
    useTitle: () => t.inspector,
    useDescription: () => t.inspectorDescription,
    onPress: () => Inspector.openInspector(),
}

export default DuskcordInspectorSetting
