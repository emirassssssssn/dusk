import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import {
    AlertActionCreators,
    ToastActionCreators,
} from '@duskcord/discord/actions'
import {
    refreshSettings,
    registerSettingsItem,
} from '@duskcord/discord/modules/settings'
import {
    isPluginErrored,
    isPluginPendingReload,
    isPluginStarted,
    isPluginStopped,
    pEmitter,
    pList,
} from '@duskcord/plugins/_'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { useLanguage } from '@duskcord/utils/intl/react'
import { useLayoutEffect } from 'react'
import { translatePlugin } from '~/plugins/messages'
import { Setting } from '../settings/constants'
import defer * as NavigatorHeaderWithIcon from './components/NavigatorHeaderWithIcon'
import { PluginFileInstallConfirmAlert } from './components/PluginInstallConfirmAlert'
import PluginInstallFailedAlert from './components/PluginInstallFailedAlert'
import PluginsFailedToStartAlert from './components/PluginsFailedToStartAlert'
import PluginsRequireReloadAlert from './components/PluginsRequireReloadAlert'
import { t } from './messages'
import type { ReactNavigationParamList } from '@duskcord/externals/react-navigation'
import type { PluginApi } from '@duskcord/plugins/types'
import type { StackScreenProps } from '@react-navigation/stack'

const PluginsRequireReloadAlertKey = 'plugins-require-reload'
const PluginsFailedToStartAlertKey = 'plugins-failed-to-start'

/// SETTINGS ROUTES

pEmitter.on('statusUpdate', plugin => {
    // statusUpdate covers every phase, and only a started plugin registers its route
    if (!isPluginStarted(plugin)) return

    if (plugin.SettingsComponent) {
        const api = plugin.api as PluginApi<any>
        const Component = plugin.SettingsComponent!

        function PluginSettings({
            navigation,
        }: StackScreenProps<ReactNavigationParamList>) {
            const language = useLanguage()

            // biome-ignore lint/correctness/useExhaustiveDependencies: We only want to set options once, and again for another language
            useLayoutEffect(() => {
                if (plugin.manifest.icon)
                    navigation.setOptions({
                        headerTitle: () => (
                            <NavigatorHeaderWithIcon.default
                                title={translatePlugin(plugin.manifest.name)}
                                icon={plugin.manifest.icon!}
                            />
                        ),
                    })
                else
                    navigation.setOptions({
                        title: translatePlugin(plugin.manifest.name),
                    })
            }, [language])

            return <Component api={api} />
        }

        api.cleanup(
            registerSettingsItem(plugin.manifest.id, {
                parent: Setting.Duskcord,
                type: 'route',
                IconComponent: plugin.manifest.icon
                    ? () => <TableRowAssetIcon name={plugin.manifest.icon!} />
                    : undefined,
                useTitle: () => translatePlugin(plugin.manifest.name),
                screen: {
                    route: plugin.manifest.id,
                    getComponent: () => PluginSettings,
                },
            }),
            refreshSettings,
        )

        refreshSettings()
    }
})

/// RELOAD REQUIRED ALERT

function showPendingReloadAlertIfNeeded() {
    const plugins = [...pList.values()].filter(plugin =>
        isPluginPendingReload(plugin),
    )

    if (!plugins.length) return

    AlertActionCreators.dismissAlert(PluginsRequireReloadAlertKey)
    AlertActionCreators.openAlert(
        PluginsRequireReloadAlertKey,
        <PluginsRequireReloadAlert plugins={plugins} />,
    )
}

function showErrorAlertIfNeeded() {
    const plugins = [...pList.values()].filter(plugin =>
        isPluginErrored(plugin),
    )

    if (!plugins.length) return

    AlertActionCreators.dismissAlert(PluginsFailedToStartAlertKey)
    AlertActionCreators.openAlert(
        PluginsFailedToStartAlertKey,
        <PluginsFailedToStartAlert plugins={plugins} />,
    )
}

pEmitter.on('stateUpdate', plugin => {
    if (isPluginPendingReload(plugin)) showPendingReloadAlertIfNeeded()
})

pEmitter.on('statusUpdate', plugin => {
    if (isPluginStopped(plugin) && isPluginErrored(plugin))
        showErrorAlertIfNeeded()
})

/// PLUGIN INSTALL FEEDBACK

const pluginInstallToastKeyFor = (id: string) => `DUSKCORD_PLUGIN_INSTALL:${id}`
const PluginInstallFailedAlertKey = 'plugin-install-failed'
const PluginInstallConfirmAlertKey = 'plugin-install-confirm'

pEmitter.on('installReady', prompt => {
    AlertActionCreators.dismissAlert(PluginInstallConfirmAlertKey)
    AlertActionCreators.openAlert(
        PluginInstallConfirmAlertKey,
        <PluginFileInstallConfirmAlert prompt={prompt} />,
    )
})

pEmitter.on('install', result => {
    if (result.error !== false) {
        AlertActionCreators.dismissAlert(PluginInstallFailedAlertKey)
        AlertActionCreators.openAlert(
            PluginInstallFailedAlertKey,
            <PluginInstallFailedAlert error={result.error} />,
        )
        return
    }

    if (result.pending) {
        // Applied on disk only, the new version loads at next reload
        showInstallToast(
            t.updatedReloadToApply(
                translatePlugin(
                    pList.get(result.id)?.manifest.name || result.id,
                ),
                result.version,
            ),
            result.id,
        )
        return
    }

    showInstallToast(
        result.updated
            ? t.updatedPlugin(translatePlugin(result.manifest.name))
            : t.installedPlugin(translatePlugin(result.manifest.name)),
        result.manifest.id,
    )
})

const CircleCheckIcon = lookupGeneratedIconComponent(
    'CircleCheckIcon',
    'CircleCheckIcon-secondary',
    'CircleCheckIcon-primary',
)

function showInstallToast(text: string, id: string) {
    ToastActionCreators.open(pluginInstallToastKeyFor(id), {
        text,
        icon: CircleCheckIcon,
    })
}

showErrorAlertIfNeeded()
showPendingReloadAlertIfNeeded()
