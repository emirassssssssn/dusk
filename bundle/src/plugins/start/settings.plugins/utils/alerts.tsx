import {
    AlertActionCreators,
    ToastActionCreators,
} from '@duskcord/discord/actions'
import { RootNavigationRef } from '@duskcord/discord/modules/main_tabs_v2'
import {
    deleteStorageForPlugin,
    getPluginDependents,
    isPluginEnabledInActiveSlot,
    isPluginStarted,
    uninstallExternalPlugin,
} from '@duskcord/plugins/_'
import { getErrorStack } from '@duskcord/utils/error'
import { deleteJsonStorageForPlugin } from '~plugins/preinit/api/json-storage'
import { resetSettingsForPlugin } from '~plugins/preinit/api/settings'
import PluginClearDataConfirmationAlert from '../components/PluginClearDataConfirmationAlert'
import PluginDependentsChoiceAlert from '../components/PluginDependentsChoiceAlert'
import PluginHasDependenciesAlert from '../components/PluginHasDependenciesAlert'
import PluginMissingDependenciesAlert from '../components/PluginMissingDependenciesAlert'
import PluginUninstallConfirmationAlert from '../components/PluginUninstallConfirmationAlert'
import RepoRemoveConfirmationAlert from '../components/RepoRemoveConfirmationAlert'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'
import type { Repo } from '@duskcord/plugins/_/repositories'

export function showPluginClearDataConfirmation(
    plugin: AnyPlugin,
    callback: () => void,
) {
    const KEY = 'plugin-clear-data-confirmation'

    async function action() {
        try {
            await deleteStorageForPlugin(plugin)
            // Trigger update for JSON storage
            await deleteJsonStorageForPlugin(plugin)
            // The values in memory go with the deleted file
            resetSettingsForPlugin(plugin)
        } catch (e) {
            alert(getErrorStack(e))
        }
        callback()
    }

    AlertActionCreators.openAlert(
        KEY,
        <PluginClearDataConfirmationAlert plugin={plugin} action={action} />,
    )
}

export function showPluginUninstallConfirmation(
    plugin: AnyPlugin,
    callback: () => void,
) {
    const KEY = 'plugin-uninstall-confirmation'

    async function action() {
        // Uninstalling also deletes data
        await uninstallExternalPlugin(plugin)
        callback()
    }

    AlertActionCreators.openAlert(
        KEY,
        <PluginUninstallConfirmationAlert
            plugin={plugin}
            dependencies={getCascadeDisabledDependents(plugin)}
            action={action}
        />,
    )
}

/** Enabled required dependents that disabling this plugin cascades transitively. */
function getCascadeDisabledDependents(plugin: AnyPlugin) {
    const disabled = new Set<AnyPlugin>()
    if (!isPluginEnabledInActiveSlot(plugin)) return []

    const visit = (p: AnyPlugin) => {
        for (const dep of getPluginDependents(p))
            if (!disabled.has(dep) && isPluginEnabledInActiveSlot(dep)) {
                disabled.add(dep)
                visit(dep)
            }
    }

    visit(plugin)
    return [...disabled]
}

export function openPluginSettings(plugin: AnyPlugin) {
    if (!plugin.SettingsComponent || !isPluginStarted(plugin)) return

    const navigation = RootNavigationRef.getRootNavigationRef()
    if (navigation.isReady()) navigation.navigate(plugin.manifest.id)
    else
        navigation.addListener('ready', function self() {
            navigation.navigate(plugin.manifest.id)
            navigation.removeListener('ready', self)
        })
}

export function showPluginHasDependenciesAlert(
    plugin: AnyPlugin,
    dependencies: AnyPlugin[],
    action: () => Promise<void>,
) {
    AlertActionCreators.openAlert(
        'plugin-has-dependencies',
        <PluginHasDependenciesAlert
            plugin={plugin}
            dependencies={dependencies}
            action={action}
        />,
    )
}

export function showPluginMissingDependenciesAlert(
    plugin: AnyPlugin,
    dependencies: { id: string; range: string }[],
    action: () => unknown,
) {
    AlertActionCreators.openAlert(
        'plugin-missing-dependencies',
        <PluginMissingDependenciesAlert
            plugin={plugin}
            dependencies={dependencies}
            action={action}
        />,
    )
}

export function showRemoveRepoConfirmation(
    repo: Repo,
    callback: () => Promise<void> | void,
) {
    const KEY = 'repo-remove-confirmation'

    async function action() {
        await callback()
    }

    AlertActionCreators.openAlert(
        KEY,
        <RepoRemoveConfirmationAlert repo={repo} action={action} />,
    )
}

export function showPluginHasDependentsAlert(
    plugin: AnyPlugin,
    required: AnyPlugin[],
    optional: AnyPlugin[],
    action: (keepRunning: Set<string>) => Promise<void>,
) {
    AlertActionCreators.openAlert(
        'plugin-has-dependents',
        <PluginDependentsChoiceAlert
            title={t.inUseTitle}
            plugin={plugin}
            description={t.inUseDescription}
            details={[
                '\n',
                required.length > 0 && `${t.inUseRequired} `,
                optional.length > 0 && t.inUseOptional,
            ]
                .filter(Boolean)
                .join('')}
            confirmText={t.continue}
            toggleLabel={t.keepRunning}
            locked={required}
            selectable={optional}
            action={action}
        />,
    )
}

/** Offers disabling dependencies nothing else uses after this plugin is disabled. */
export function showPluginUnusedDependenciesAlert(
    plugin: AnyPlugin,
    dependencies: AnyPlugin[],
    action: (disable: Set<string>) => Promise<void>,
) {
    AlertActionCreators.openAlert(
        'plugin-unused-dependencies',
        <PluginDependentsChoiceAlert
            title={t.disableUnusedTitle}
            plugin={plugin}
            description={t.disableUnusedDescription}
            confirmText={t.disable}
            cancelText={t.keepAll}
            toggleLabel={t.disable}
            locked={[]}
            selectable={dependencies}
            action={action}
        />,
    )
}

/** Offers restarting the running plugins that could not link this one when they started. */
export function showPluginRelinkAlert(
    plugin: AnyPlugin,
    dependents: AnyPlugin[],
    action: (restart: Set<string>) => Promise<void>,
) {
    AlertActionCreators.openAlert(
        'plugin-relink-dependents',
        <PluginDependentsChoiceAlert
            title={t.restartForFeaturesTitle}
            plugin={plugin}
            description={t.restartForFeaturesDescription}
            confirmText={t.restart}
            cancelText={t.noThanks}
            confirmVariant="primary"
            toggleLabel={t.restart}
            locked={[]}
            selectable={dependents}
            action={action}
        />,
    )
}

export function showErrorToast(message: string, key: string) {
    ToastActionCreators.open(`DUSKCORD_PLUGINS_ERROR:${key}`, {
        text: message,
        variant: 'critical',
    })
}
