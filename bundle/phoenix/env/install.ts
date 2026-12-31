/**
 * What a script expects from the world around it.
 *
 * The engine starts with the JavaScript language and nothing else. This file adds what React Native gives every
 * script, as far as Duskcord and its plugins use it. It has to run first, because React keeps the timer functions it
 * finds when it loads.
 */

import { hostNow } from '../host'
import { foreignProps } from '../native/foreign'
import { installBridge } from './bridge'
import { installConsole } from './console'
import { installLocale } from './locale'
import { installTimers } from './timers'
import { installWeb } from './web'

const target = globalThis as unknown as Record<PropertyKey, unknown>

target.global = target
target.window = target
target.self = target

installConsole(target)
installTimers(target)
installBridge(target)
installWeb(target)
installLocale()

const noop = () => {}

target.performance = {
    now: hostNow,
    mark: noop,
    measure: noop,
    clearMarks: noop,
    clearMeasures: noop,
    timeOrigin: Date.now() - hostNow(),
}

// Metro's runtime sets this before the first module, and Duskcord reads it to find `__d`
target.__METRO_GLOBAL_PREFIX__ = ''

// No React Native module exists here. Duskcord's bridge is on the global object instead.
target.nativeModuleProxy = {}

// Duskcord asks Hermes which queue to use. Without one it takes `queueMicrotask`.
target.HermesInternal = {
    useEngineQueue: () => false,
    getRuntimeProperties: () => ({}),
    getFunctionLocation: () => ({ isNative: true }),
}

/** Tells the bundle that it runs in Discord's Phoenix client. */
target.__DUSKCORD_PHOENIX__ = true

/**
 * What a style makes of a view that Phoenix draws itself. The bundle asks this for the rules of the style sheets,
 * which the app then sets on Phoenix's own views, see `bundle/src/styles/phoenix.ts`.
 */
target.__DUSKCORD_PHOENIX_STYLE__ = foreignProps
