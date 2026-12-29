import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { ToastActionCreators } from '@duskcord/discord/actions'
import {
    disablePluginInActiveSlot,
    enablePluginInActiveSlot,
    isDefaultsOnlyBoot,
    pList,
    runPluginLate,
} from '@duskcord/plugins/_'
import { usePluginEnabledById } from '@duskcord/plugins/_/react'
import pluginHiddenApi from '~plugins/preinit/api.hidden'
import { Setting } from '../constants'
import { t } from '../messages'
import type { SettingsItem } from '@duskcord/discord/modules/settings'

const DuskcordDeveloperModeSetting: SettingsItem = {
    parent: Setting.Duskcord,
    type: 'toggle',
    IconComponent: () => <TableRowAssetIcon name="WrenchIcon" />,
    useTitle: () => t.developerMode,
    useDescription: () =>
        isDefaultsOnlyBoot
            ? t.unavailableInRecovery
            : t.developerModeDescription,
    useIsDisabled: () => isDefaultsOnlyBoot,
    useValue: () => usePluginEnabledById(pluginHiddenApi),
    onValueChange: enabled => {
        const plugin = pList.get(pluginHiddenApi)
        if (!plugin) return

        if (enabled)
            enablePluginInActiveSlot(plugin, true)
                .then(() => runPluginLate(plugin))
                .catch(showFailureToast)
        else disablePluginInActiveSlot(plugin).catch(showFailureToast)
    },
}

function showFailureToast(e: unknown) {
    ToastActionCreators.open('DUSKCORD_DEVELOPER_MODE_FAILED', {
        text: t.developerModeFailed(e instanceof Error ? e.message : String(e)),
        variant: 'critical',
    })
}

export default DuskcordDeveloperModeSetting
