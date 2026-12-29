import { Design } from '@duskcord/discord/design'
import { RootNavigationRef } from '@duskcord/discord/modules/main_tabs_v2'
import { translatePlugin } from '~/plugins/messages'
import { RouteNames } from '../constants'
import { t } from '../messages'
import type { AnyPlugin } from '@duskcord/plugins/_'

const { AlertModal, AlertActionButton, Text } = Design

export default function PluginsFailedToStartAlert({
    plugins,
}: {
    plugins: AnyPlugin[]
}) {
    const navigation = RootNavigationRef.getRootNavigationRef()

    return (
        <AlertModal
            title={t.failedToStartTitle}
            content={
                <Text variant="text-md/medium" color="text-default">
                    {t.failedToStartDescription}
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
                        variant="primary"
                        text={t.viewFailedPlugins}
                        onPress={() => {
                            /**
                             * Discord's navigator hierarchy:
                             *
                             * main (Stack)
                             * - tabs (BottomTab)
                             *   - guilds
                             *   - notifications
                             *   - you
                             * - settings (Stack)
                             *   - ...
                             *   - (our screens)
                             */

                            const params = {
                                filter: ['Has Errors'],
                            }

                            if (
                                navigation.getCurrentRoute()?.name ===
                                RouteNames.DuskcordPlugins
                            )
                                navigation.setParams(params)
                            // React Navigation will bubble our requests to the main navigator if we're already in settings
                            else
                                navigation.navigate('settings', {
                                    screen: RouteNames.DuskcordPlugins,
                                    params,
                                })
                        }}
                    />
                    <AlertActionButton variant="secondary" text={t.gotIt} />
                </>
            }
        />
    )
}
