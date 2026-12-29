import { Design } from '@duskcord/discord/design'
import { RootNavigationRef } from '@duskcord/discord/modules/main_tabs_v2'
import { getBridgeInfo } from '@duskcord/modules/native'
import { RouteNames } from '~plugins/start/settings.plugins/constants'
import { t } from '../messages'

export function RecoveryModal() {
    const navigation = RootNavigationRef.getRootNavigationRef()

    return (
        <Design.AlertModal
            title={t.recoveryMode}
            content={t.recoveryModeDescription}
            actions={
                <>
                    <Design.AlertActionButton
                        variant="primary"
                        text={t.viewPlugins}
                        onPress={() => {
                            // React Navigation will bubble our requests to the main navigator if we're already in settings
                            navigation.navigate('settings', {
                                screen: RouteNames.DuskcordPlugins,
                            })
                        }}
                    />
                    <Design.AlertActionButton
                        variant="secondary"
                        text={t.gotIt}
                    />
                </>
            }
        />
    )
}

export function LoaderOutdatedModal() {
    const info = getBridgeInfo()
    if (!info) throw new Error('Failed to get native bridge info')

    return (
        <Design.AlertModal
            title={t.loaderOutdated}
            content={t.loaderOutdatedDescription(info.name, info.version)}
            actions={
                <Design.AlertActionButton variant="primary" text={t.gotIt} />
            }
        />
    )
}
