import { Design } from '@duskcord/discord/design'
import { reloadApp } from '@duskcord/modules/native/app'
import { translatePlugin } from '~/plugins/messages'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'

const { AlertModal, AlertActionButton, Text } = Design

export default function PluginsRequireReloadAlert({
    plugins,
}: {
    plugins: AnyPlugin[]
}) {
    return (
        <AlertModal
            title={t.reloadRequired}
            content={
                <Text variant="text-md/medium" color="text-default">
                    {t.reloadRequiredDescription}
                    {'\n'}
                    {plugins.map((plugin, index) => (
                        <>
                            {index ? ', ' : null}
                            <Text
                                key={plugin.manifest.id}
                                variant="text-md/bold"
                                color="text-default"
                            >
                                {translatePlugin(plugin.manifest.name)}
                            </Text>
                        </>
                    ))}
                </Text>
            }
            actions={
                <>
                    <AlertActionButton
                        variant="destructive"
                        text={t.reload}
                        onPress={() => {
                            reloadApp()
                        }}
                    />
                    <AlertActionButton variant="secondary" text={t.notNow} />
                </>
            }
        />
    )
}
