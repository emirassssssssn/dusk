import { ClientInfoModule } from '@duskcord/discord/native'
import { hiddenApi } from '@duskcord/hidden'
import { pUnscopedApi } from '@duskcord/plugins/_'
import { canShowRootLayers } from '@duskcord/ui/_'
import { Platform } from 'react-native'
import { consoleLog } from '~/console/state'
import { FullVersion } from '~/constants'
import { hideHighlight, showHighlight } from '~/devtools/highlight'
import { createDevTools } from '~/devtools/session'
import { nativeLink } from './native'
import { createLinkPlugins } from './plugins'
import { PhoneFeatures } from './protocol'
import { runCode } from './run'
import { createLink } from './state'
import { createLogStream } from './stream'
import type { ConnectProblem } from './state'

function readDiscordVersion() {
    try {
        const { Version, Build } = ClientInfoModule.getConstants()
        return `${Version} (${Build})`
    } catch {
        return 'unknown'
    }
}

function readSystem() {
    const device = Platform.constants as { Release?: string }
    return `Android ${device.Release ?? '?'} (SDK ${Platform.Version})`
}

/** The link of this run of the app. Code from the computer gets the plugin API as `duskcord`, and `hidden`. */
export const link = createLink({
    native: nativeLink,
    run: code => runCode(code, { duskcord: pUnscopedApi, hidden: hiddenApi }),
    info: () => ({
        type: 'info',
        app: 'Duskcord',
        version: FullVersion,
        discord: readDiscordVersion(),
        system: readSystem(),
        features: [...PhoneFeatures],
    }),
    logs: send =>
        createLogStream({
            list: () => consoleLog.list(),
            subscribe: listener => consoleLog.subscribe(listener),
            send,
        }),
    features: {
        devtools: send =>
            createDevTools({
                send,
                highlight: {
                    show: elements => void showHighlight(elements),
                    hide: hideHighlight,
                },
            }),
        plugins: createLinkPlugins,
    },
})

/**
 * What else keeps a link from starting: the bar that shows the link draws next to the root of the app, and
 * without it no link starts, so that a computer is never linked without the app showing it.
 */
export type StartProblem = ConnectProblem | 'no-bar' | 'no-link'

export function connectLink(
    address: string,
    code: string,
): StartProblem | undefined {
    if (!canShowRootLayers()) return 'no-bar'
    return link.connect(address, code)
}

export function relinkLink(): StartProblem | undefined {
    if (!canShowRootLayers()) return 'no-bar'
    return link.relink() ? undefined : 'no-link'
}
