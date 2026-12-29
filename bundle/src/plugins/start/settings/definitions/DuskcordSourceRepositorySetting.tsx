import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Linking } from 'react-native'
import { Setting } from '../constants'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordSourceRepositorySetting: SettingsItem = {
    parent: Setting.Duskcord,
    IconComponent: () => <TableRowAssetIcon name="PaperIcon" />,
    useTitle: () => t.sourceCode,
    useDescription: () => __BUILD_SOURCE_REPOSITORY_URL__!,
    usePredicate: () => Boolean(__BUILD_SOURCE_REPOSITORY_URL__),
    onPress: () => {
        Linking.openURL(__BUILD_SOURCE_REPOSITORY_URL__!)
    },
    type: 'pressable',
}

export default DuskcordSourceRepositorySetting
