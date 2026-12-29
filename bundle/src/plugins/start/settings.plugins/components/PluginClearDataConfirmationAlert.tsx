import { Design } from '@duskcord/discord/design'
import { fill } from '@duskcord/utils/intl/react'
import { translatePlugin } from '~/plugins/messages'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'

const { AlertModal, AlertActionButton, Text } = Design

export default function PluginClearDataConfirmationAlert({
    plugin,
    action,
}: {
    plugin: AnyPlugin
    action: () => Promise<void>
}) {
    return (
        <AlertModal
            title={t.clearDataTitle}
            content={
                <Text color="text-default">
                    {fill(t.clearDataDescription, {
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
            actions={
                <>
                    <AlertActionButton
                        onPress={action}
                        text={t.clear}
                        variant="destructive"
                    />
                    <AlertActionButton text={t.cancel} variant="secondary" />
                </>
            }
        />
    )
}
