import defer * as Actions from '@duskcord/discord/actions'
import { onFluxEventDispatched } from '@duskcord/discord/flux'
import { withName } from '@duskcord/modules/finders/filters'
import { callNativeMethod } from '@duskcord/modules/native'
import { isDefaultsOnlyBoot, registerInternalPlugin } from '@duskcord/plugins/_'
import { onRunApplicationFinished } from '@duskcord/react/native'
import { asap } from '@duskcord/utils/callback'
import { getErrorStack } from '@duskcord/utils/error'
import { lazyModule } from '@duskcord/utils/modules/lazy'
import { AppState } from 'react-native'
import { FullVersion } from '~constants'
import { cache as assetsCache } from '../../../../lib/assets/src/caches'
import { cache as modulesCache } from '../../../../lib/modules/src/caches'
import { mErrorChain } from '../../../../lib/modules/src/metro/runtime'
import defer * as Alerts from './components/alerts'
import defer * as ErrorBoundaryScreen from './components/ErrorBoundaryScreen'
import manifest from './manifest.json'
import { t } from './messages'
import type { Component, ReactNode } from 'react'

registerInternalPlugin(manifest, {
    preInit({ cleanup }) {
        cleanup(freezeDetectionService())
    },
    start({ cleanup }) {
        // @as-require
        import('./settings')

        cleanup(errorBoundaryService())

        asap(() => {
            if (isDefaultsOnlyBoot) {
                Actions.AlertActionCreators.openAlert(
                    'duskcord-recovery',
                    <Alerts.RecoveryModal />,
                )
            }

            if (assetsCache.outdated || modulesCache.outdated) {
                Actions.AlertActionCreators.openAlert(
                    'duskcord-loader-outdated',
                    <Alerts.LoaderOutdatedModal />,
                )
            }
        })
    },
})

const FreezeDetectionTimeout = 5000

function freezeDetectionService() {
    let currentId: number | undefined
    let cleared = false

    let sub: { remove(): void } | undefined
    let unsubFlux: (() => void) | undefined

    const setTimer = () => {
        onRunApplicationFinished(() => {
            if (cleared) return
            if (currentId !== undefined) clearTimeout(currentId)

            currentId = setTimeout(() => {
                currentId = undefined

                if (AppState.currentState !== 'active') return

                try {
                    let text = t.unableToStart

                    if (mErrorChain.length > 0) {
                        text += `\n\n${t.erroringModules(mErrorChain.map(([id]) => id).join(', '))}`
                        text += `\n\n${t.stacks}\n\n${mErrorChain.map(([id, stack]) => `[${id}] ${getErrorStack(stack)}`).join('\n\n')}`
                    } else {
                        text += `\n\n${t.noErroringModules}`
                    }

                    callNativeMethod('duskcord.alertError', [text, FullVersion])
                } catch (e) {
                    console.error(
                        'Failed to call native method "duskcord.alertError":',
                        e,
                    )
                }
            }, FreezeDetectionTimeout)
        })
    }

    const clear = <T,>(e?: T) => {
        cleared = true

        if (currentId !== undefined) {
            clearTimeout(currentId)
            currentId = undefined
        }

        sub?.remove()
        unsubFlux?.()

        return e
    }

    unsubFlux = onFluxEventDispatched('APP_STATE_UPDATE', clear)
    // this is for iOS since it doesnt have APP_STATE_UPDATE :P
    unsubFlux = onFluxEventDispatched('SET_NATIVE_PERMISSION', clear)
    // clear() may have run before unsubStore/unsubFlux was assigned, so run it again to unsub
    if (cleared) {
        clear()
        return clear
    }

    sub = AppState.addEventListener('change', state => {
        if (state === 'active') setTimer()
        else if (currentId !== undefined) {
            clearTimeout(currentId)
            currentId = undefined
        }
    })

    if (AppState.currentState === 'active') setTimer()

    return clear
}

function errorBoundaryService() {
    return lazyModule(withName<typeof DiscordErrorBoundary>('ErrorBoundary'))
        .prop('prototype')
        .instead('render', function (this: DiscordErrorBoundary) {
            if (this.state.error)
                return (
                    <ErrorBoundaryScreen.default
                        error={this.state.error}
                        componentStack={this.state.info?.componentStack}
                        // The boundary stays the same each time that its page breaks
                        page={this}
                        reload={this.handleReload.bind(this)}
                        rerender={() => {
                            this.setState({
                                error: null,
                                info: null,
                            })
                        }}
                    />
                )

            return this.props.children
        })
}

declare class DiscordErrorBoundary extends Component<
    { children: ReactNode },
    {
        error: (Error & { componentStack?: string }) | unknown | null
        info: { componentStack?: string } | null
    }
> {
    // render() is always called with `this` as the instance of DiscordErrorBoundary
    render(this: DiscordErrorBoundary): ReactNode
    discordErrorsSet: boolean
    handleReload(): void
}
