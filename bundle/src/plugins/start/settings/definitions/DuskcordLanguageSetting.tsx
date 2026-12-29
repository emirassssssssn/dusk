import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Languages } from '@duskcord/utils/intl'
import { useChosenLanguage } from '@duskcord/utils/intl/react'
import { RouteNames, Setting } from '../constants'
import { t } from '../messages'
import defer * as DuskcordLanguageSettingScreen from '../screens/DuskcordLanguageSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordLanguageSetting: SettingsItem = {
    parent: null,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="LanguageIcon" />,
    useTitle: () => t.language,
    useTrailing: () => {
        const chosen = useChosenLanguage()
        return chosen ? Languages[chosen] : t.sameAsDiscord
    },
    screen: {
        route: RouteNames[Setting.DuskcordLanguage],
        getComponent: () => DuskcordLanguageSettingScreen.default,
    },
}

export default DuskcordLanguageSetting
