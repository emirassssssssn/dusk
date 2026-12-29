import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Linking } from 'react-native'
import { Setting } from '../constants'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordDiscordSetting: SettingsItem = {
    parent: Setting.Duskcord,
    IconComponent: () => <TableRowAssetIcon name="Discord" />,
    useTitle: () => t.discordServer,
    useDescription: () => __BUILD_DISCORD_SERVER_URL__,
    onPress: () => {
        Linking.openURL(__BUILD_DISCORD_SERVER_URL__)
    },
    type: 'pressable',
}

export default DuskcordDiscordSetting
