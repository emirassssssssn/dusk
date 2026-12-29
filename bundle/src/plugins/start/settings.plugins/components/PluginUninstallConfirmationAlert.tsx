import { Design } from '@duskcord/discord/design'
import {
    getInternalPluginMeta,
    hasPluginStub,
    isPluginPendingReload,
    isPluginPendingUpdate,
} from '@duskcord/plugins/_'
import { fill } from '@duskcord/utils/intl/react'
import { useState } from 'react'
import { View } from 'react-native'
import { translatePlugin } from '~/plugins/messages'
import { t } from '../messages'
import { useAlertBodyHeight } from '../utils/dialogs'
import { PLUGIN_CARD_ESTIMATED_SIZE } from './PluginCard'
import { PluginFlashList, pluginCardDataOf } from './PluginList'
import type { AnyPlugin } from '@duskcord/plugins/_'

const { AlertModal, AlertActionButton, Text } = Design

export default function PluginUninstallConfirmationAlert({
    plugin,
    dependencies,
    action,
}: {
    plugin: AnyPlugin
    /** Plugins that will be disabled by uninstalling this plugin. */
    dependencies: AnyPlugin[]
    action: () => Promise<void>
}) {
    const { available, bodyRef, onLayout, actionsEnd } = useAlertBodyHeight()
    const [height, setHeight] = useState(
        PLUGIN_CARD_ESTIMATED_SIZE * dependencies.length,
    )

    const reloadPending =
        isPluginPendingReload(plugin) || isPluginPendingUpdate(plugin)
    // Uninstalling updates restores the built-in version
    const updates = hasPluginStub(getInternalPluginMeta(plugin))
    const name = translatePlugin(plugin.manifest.name)

    return (
        <AlertModal
            title={
                updates ? t.uninstallUpdatesTitle(name) : t.uninstallTitle(name)
            }
            content={
                <Text color="text-default">
                    {fill(
                        updates
                            ? t.uninstallUpdatesDescription
                            : t.uninstallDescription,
                        {
                            name: (
                                <Text
                                    variant="text-md/semibold"
                                    color="text-default"
                                >
                                    {name}
                                </Text>
                            ),
                        },
                    )}
                </Text>
            }
            extraContent={
                <>
                    {reloadPending && (
                        <Text
                            variant="text-md/semibold"
                            color="text-feedback-critical"
                        >
                            {t.uninstallPendingReload}
                        </Text>
                    )}
                    {dependencies.length > 0 && (
                        <>
                            <Text
                                variant="text-md/semibold"
                                color="text-feedback-warning"
                            >
                                {t.uninstallDisables(name)}
                            </Text>
                            <View
                                ref={bodyRef}
                                onLayout={onLayout}
                                style={{ height: Math.min(height, available) }}
                            >
                                <PluginFlashList
                                    plugins={dependencies.map(pluginCardDataOf)}
                                    onContentSizeChange={(_, h) => setHeight(h)}
                                />
                            </View>
                        </>
                    )}
                </>
            }
            actions={
                <>
                    <AlertActionButton
                        onPress={action}
                        text={updates ? t.uninstallUpdates : t.uninstall}
                        variant="destructive"
                    />
                    <AlertActionButton text={t.cancel} variant="secondary" />
                    {actionsEnd}
                </>
            }
        />
    )
}
