import { ToastActionCreators } from '@duskcord/discord/actions'
import { getStore, Stores } from '@duskcord/discord/flux'
import { withProps } from '@duskcord/modules/finders/filters'
import { instead } from '@duskcord/patcher'
import { registerInternalPlugin } from '@duskcord/plugins/_'
import { lookupGeneratedIconComponent } from '@duskcord/utils/discord'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { t } from '../../messages'
import manifest from './manifest.json'
import type { DiscordModules } from '@duskcord/discord/types'

registerInternalPlugin(manifest, {
    start({ cleanup, logger, plugin }) {
        const CircleInformationIcon = lookupGeneratedIconComponent(
            'CircleInformationIcon',
            'CircleInformationIcon-secondary',
            'CircleInformationIcon-primary',
        )

        const showToast = () =>
            ToastActionCreators.open('DUSKCORD_STAFF_SETTINGS_ACTION', {
                text: t.leaveSettingsToApply,
                icon: CircleInformationIcon,
            })

        function reset() {
            getStore<{
                initialize(): void
            }>('DeveloperExperimentStore', store => {
                logger.log(
                    'Reinitializing DeveloperExperimentStore to apply changes...',
                )

                const unpatch = instead(
                    Object,
                    'defineProperties',
                    args => args[0],
                )

                store.initialize()
                unpatch()
            })
        }

        cleanup(
            lazyModule(withProps('isStaffEnv')).use(UserStoreUtils => {
                logger.log('Patching UserStoreUtils...')

                const unpatch = instead(
                    UserStoreUtils,
                    'isStaffEnv',
                    ([user]) =>
                        user ===
                        (
                            Stores.UserStore as DiscordModules.Flux.Store<{
                                getCurrentUser(): unknown
                            }>
                        ).getCurrentUser(),
                )

                reset()
                if (plugin.startedLate) showToast()

                return () => {
                    unpatch()
                    reset()
                    showToast()
                }
            }),
        )
    },
})
