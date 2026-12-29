import { Design } from '@duskcord/discord/design'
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

export default function PluginHasDependenciesAlert({
    plugin,
    dependencies,
    action,
}: {
    plugin: AnyPlugin
    dependencies: AnyPlugin[]
    action: () => Promise<void>
}) {
    const { available, bodyRef, onLayout, actionsEnd } = useAlertBodyHeight()
    const [height, setHeight] = useState(
        PLUGIN_CARD_ESTIMATED_SIZE * dependencies.length,
    )

    return (
        <AlertModal
            title={t.needsOthersTitle}
            content={
                <Text color="text-default">
                    {fill(t.needsOthersDescription(dependencies.length), {
                        name: (
                            <Text
                                variant="text-md/semibold"
                                color="text-default"
                            >
                                {translatePlugin(plugin.manifest.name)}
                            </Text>
                        ),
                    })}
                </Text>
            }
            extraContent={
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
            }
            actions={
                <>
                    <AlertActionButton
                        onPress={action}
                        text={t.enableAll}
                        variant="primary"
                    />
                    <AlertActionButton text={t.cancel} variant="secondary" />
                    {actionsEnd}
                </>
            }
        />
    )
}
