import { TypedEventEmitter } from '../discord/emitter'
import { Tokens } from '../discord/tokens'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { define, Empty, esModule, shape } from '../metro/table'
import { appWindow } from '../native/app'
import { ImportTrackerId } from './core'

/** Discord's logger. Its lines go to Duskcord's log with the name of who logged. */
class Logger {
    constructor(private readonly tag: string) {}

    private write(level: number, args: unknown[]) {
        hostLog(level, `[${this.tag}] ${args.map(describe).join(' ')}`)
    }

    log(...args: unknown[]) {
        this.write(LogLevel.Info, args)
    }

    info(...args: unknown[]) {
        this.write(LogLevel.Info, args)
    }

    warn(...args: unknown[]) {
        this.write(LogLevel.Warn, args)
    }

    error(...args: unknown[]) {
        this.write(LogLevel.Error, args)
    }

    trace(...args: unknown[]) {
        this.write(LogLevel.Trace, args)
    }

    verbose(...args: unknown[]) {
        this.write(LogLevel.Trace, args)
    }

    time(...args: unknown[]) {
        this.write(LogLevel.Trace, args)
    }

    logDangerously(...args: unknown[]) {
        this.write(LogLevel.Info, args)
    }

    verboseDangerously(...args: unknown[]) {
        this.write(LogLevel.Trace, args)
    }

    fileOnly() {}
}

define('Logger', () => esModule({ default: Logger }), {
    deps: () => [ImportTrackerId],
    path: '../discord_common/js/packages/logger/Logger.tsx',
})

define('TypedEventEmitter', () => esModule({ default: TypedEventEmitter }), {
    deps: () => [Empty, ImportTrackerId],
    path: '../discord_common/js/shared/utils/TypedEventEmitter.tsx',
    finds: { 'duskcord.discord.common.utils.TypedEventEmitter': 2 },
})

/**
 * Discord's constants, as far as Duskcord and plugins read them. A name that is not here reads as nothing, as with a
 * constant that Discord removed.
 */
const Constants = {
    ME: '@me',
    AuthStates: { NONE: 0, AUTHENTICATING: 1, AUTHENTICATED: 2 },
    Endpoints: new Proxy({} as Record<string, unknown>, {
        get: (_target, name) =>
            typeof name === 'string' ? () => '' : undefined,
    }),
    get RELEASE_CHANNEL() {
        return 'stable'
    },
}

define('Constants', () => esModule(Constants), {
    deps: id => [Empty, id + 1],
    finds: { 'duskcord.discord.common.Constants': 3 },
})

// The module after the constants, which the search of the bundle looks at
define('Constants (next)', () => ({}), { deps: id => [id + 1] })

export const TokensId = define(
    'Tokens',
    () => esModule({ ...Tokens, default: Tokens }),
    {
        deps: () => [ImportTrackerId],
        path: '../discord_common/js/packages/tokens/native.tsx',
    },
)

/** What Discord tells about the app that runs: its version and build. */
export const ClientInfo = {
    get Version() {
        return appWindow().discord
    },
    get Build() {
        return appWindow().build
    },
    ReleaseChannel: 'stable',
    Manifest: 'phoenix',
    OTABuild: '',
    Identifier: 'com.discord',
    SentryDsn: '',
}

export { shape }
