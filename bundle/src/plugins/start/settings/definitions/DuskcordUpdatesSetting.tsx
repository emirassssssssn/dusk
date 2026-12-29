import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { useStore } from 'zustand/react'
import { InstalledVersion, updateCheckStore } from '~/updates/check'
import { t } from '~/updates/messages'
import { availableUpdate } from '~/updates/state'
import { RouteNames, Setting } from '../constants'
import defer * as DuskcordUpdatesSettingScreen from '../screens/DuskcordUpdatesSettingScreen'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordUpdatesSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'route',
    IconComponent: () => <TableRowAssetIcon name="DownloadIcon" />,
    useTitle: () => t.updates,
    useDescription: () => {
        const update = useStore(updateCheckStore, state =>
            availableUpdate(state.saved, InstalledVersion),
        )
        return update ? t.updateOut(update.versionName) : t.updatesDescription
    },
    screen: {
        route: RouteNames[Setting.DuskcordUpdates],
        getComponent: () => DuskcordUpdatesSettingScreen.default,
    },
}

export default DuskcordUpdatesSetting
