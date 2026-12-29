import { setImportTracker } from '../metro/boot'
import { define, idOf } from '../metro/table'

/**
 * Small helpers that Babel puts into every bundle. The bundle looks them up by name, because many of Discord's
 * modules depend on them, and it finds those modules by that.
 */

function named<F extends (...args: any[]) => unknown>(name: string, fn: F): F {
    Object.defineProperty(fn, 'name', { value: name })
    return fn
}

const asyncToGenerator = named(
    '_asyncToGenerator',
    (fn: (...args: unknown[]) => Generator) =>
        function (this: unknown, ...args: unknown[]) {
            return new Promise((resolve, reject) => {
                const generator = fn.apply(this, args)

                const step = (key: 'next' | 'throw', value?: unknown) => {
                    let result: IteratorResult<unknown>
                    try {
                        result = generator[key](value)
                    } catch (error) {
                        return reject(error)
                    }

                    if (result.done) resolve(result.value)
                    else
                        Promise.resolve(result.value).then(
                            next => step('next', next),
                            error => step('throw', error),
                        )
                }

                step('next')
            })
        },
)

type AnyClass = abstract new (...args: any[]) => object

const classCallCheck = named(
    '_classCallCheck',
    (instance: unknown, Class: AnyClass) => {
        if (!(instance instanceof Class))
            throw new TypeError('Cannot call a class as a function')
    },
)

type PropertyList = Array<PropertyDescriptor & { key: PropertyKey }>

function defineProperties(target: object, properties: PropertyList) {
    for (const descriptor of properties) {
        descriptor.enumerable = descriptor.enumerable || false
        descriptor.configurable = true
        if ('value' in descriptor) descriptor.writable = true
        Object.defineProperty(target, descriptor.key, descriptor)
    }
}

const createClass = named(
    '_createClass',
    (Class: AnyClass, proto?: PropertyList, statics?: PropertyList) => {
        if (proto) defineProperties(Class.prototype, proto)
        if (statics) defineProperties(Class, statics)
        Object.defineProperty(Class, 'prototype', { writable: false })
        return Class
    },
)

export const AsyncToGeneratorId = define(
    '_asyncToGenerator',
    () => asyncToGenerator,
    { early: true },
)
export const ClassCallCheckId = define(
    '_classCallCheck',
    () => classCallCheck,
    { early: true },
)
export const CreateClassId = define('_createClass', () => createClass, {
    early: true,
})

/**
 * Discord's modules tell this module the path of their source file when they finish.
 * The bundle patches `fileFinishedImporting` to learn which module belongs to which file.
 */
export const ImportTracker = {
    fileFinishedImporting(_path: string) {},
}

export const ImportTrackerId = define('ImportTracker', () => ImportTracker)

setImportTracker(ImportTrackerId)

const marks: Array<[name: string, time: number]> = []

/** Discord measures its start with this. Duskcord adds its own marks. */
export const AppStartPerformance = {
    mark(emoji: string, name: string) {
        marks.push([`${emoji} ${name}`, Date.now()])
    },
    markAndLog(_logger: unknown, emoji: string, name: string) {
        marks.push([`${emoji} ${name}`, Date.now()])
    },
    markAtTimestamp(emoji: string, name: string, time: number) {
        marks.push([`${emoji} ${name}`, time])
    },
    getMarks: () => marks,
}

// The first module of Discord that the bundle asks for. In Discord it pulls in React and React Native, and the
// bundle counts on having both from then on.
export const AppStartPerformanceId = define(
    'AppStartPerformance',
    () => AppStartPerformance,
    {
        deps: () => [AsyncToGeneratorId, ImportTrackerId],
        requires: () => [
            idOf('react'),
            idOf('react/jsx-runtime'),
            idOf('react-native'),
        ],
        path: '../discord_common/js/packages/app-start-performance/AppStartPerformance.tsx',
    },
)
