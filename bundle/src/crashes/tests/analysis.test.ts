import { describe, expect, test } from 'vitest'
import {
    AidWindowMs,
    buildErrorReport,
    classifyError,
    findSuspect,
    isSureReason,
    MaxAids,
    mayAidAt,
    originOfError,
    parseFrame,
    parseStack,
    withoutErrorText,
} from '../analysis'
import type { BundleFiles, Frame } from '../analysis'

const Discord = '/data/app/com.discord/base.apk/assets/index.android.bundle'
const Duskcord = '/data/user/0/com.discord/files/duskcord/bundle.hbc'
const files: BundleFiles = { duskcord: Duskcord, discord: Discord }

// A stack as the engine writes it for a plugin that reads from nothing while Discord draws
const PluginThrew = `TypeError: Cannot read property 'name' of undefined
    at NotesButton (Duskcord:Plugin:someone.notes:1:4821)
    at renderWithHooks (address at ${Discord}:1:5127650)
    at updateFunctionComponent (address at ${Discord}:1:5153013)
    at apply (native)
    at performSyncWorkOnRoot (address at ${Discord}:1:5180244)`

// A hook of a plugin around a function of Discord that fails
const PluginCalled = `TypeError: undefined is not a function
    at getChannel (address at ${Discord}:1:912004)
    at anonymous (Duskcord:Plugin:someone.tools:1:977)
    at apply (native)
    at instead (address at ${Duskcord}:1:55120)
    at ChannelHeader (address at ${Discord}:1:7720011)`

const DiscordOnly = `Error: Objects are not valid as a React child
    at throwOnInvalidObjectType (address at ${Discord}:1:5101200)
    at reconcileChildFibers (address at ${Discord}:1:5104901)`

const Components = `
    at NotesButton (Duskcord:Plugin:someone.notes:1:4821)
    at View (address at ${Discord}:1:481002)
    at ChatInput (address at ${Discord}:1:9120045)
    at ErrorBoundary (address at ${Discord}:1:2200410)`

describe('parseFrame', () => {
    test('reads a frame of a plugin', () => {
        expect(
            parseFrame(
                '    at NotesButton (Duskcord:Plugin:someone.notes:1:4821)',
            ),
        ).toEqual({
            name: 'NotesButton',
            origin: 'plugin',
            plugin: 'someone.notes',
            file: 'Duskcord:Plugin:someone.notes',
            line: 1,
            column: 4821,
        })
    })

    test('reads a frame without line numbers', () => {
        expect(
            parseFrame(
                `    at renderWithHooks (address at ${Discord}:1:5127650)`,
                files,
            ),
        ).toEqual({
            name: 'renderWithHooks',
            origin: 'discord',
            file: Discord,
            line: 1,
            column: 5127650,
        })
    })

    test('tells the code of Duskcord from the code of Discord', () => {
        expect(
            parseFrame(`at instead (address at ${Duskcord}:1:55120)`, files)
                ?.origin,
        ).toBe('duskcord')
        expect(
            parseFrame(`at jsx (address at ${Discord}:1:12)`, files)?.origin,
        ).toBe('discord')
    })

    test('knows the files of the app by their names too', () => {
        expect(
            parseFrame('at a (address at /x/index.android.bundle:1:2)')?.origin,
        ).toBe('discord')
        expect(parseFrame('at a (/y/main.jsbundle:1:2)')?.origin).toBe(
            'discord',
        )
        expect(parseFrame('at a (/z/duskcord.bundle:1:2)')?.origin).toBe(
            'duskcord',
        )
        expect(parseFrame('at a (/z/other.js:1:2)')?.origin).toBe('unknown')
    })

    test('reads native code', () => {
        expect(parseFrame('    at apply (native)')).toEqual({
            name: 'apply',
            origin: 'native',
        })
    })

    test('reads a frame without a name', () => {
        expect(parseFrame('    at Duskcord:Plugin:a.b:3:9')).toEqual({
            name: '',
            origin: 'plugin',
            plugin: 'a.b',
            file: 'Duskcord:Plugin:a.b',
            line: 3,
            column: 9,
        })
    })

    test('keeps brackets in a name', () => {
        expect(
            parseFrame('at Object.get (value) (Duskcord:Plugin:a.b:1:5)'),
        ).toMatchObject({ name: 'Object.get (value)', plugin: 'a.b' })
    })

    test('reads a plugin with dashes and dots in its ID', () => {
        expect(
            parseFrame('at x (Duskcord:Plugin:some-one.api-test.v2:1:5)')
                ?.plugin,
        ).toBe('some-one.api-test.v2')
    })

    test('reads the components of React in every form', () => {
        expect(parseFrame('    in ChatInput')).toEqual({
            name: 'ChatInput',
            origin: 'unknown',
        })
        expect(parseFrame('    in ChatInput (created by Chat)')).toEqual({
            name: 'ChatInput',
            origin: 'unknown',
        })
        expect(
            parseFrame('    in Notes (at Duskcord:Plugin:a.b:4:2)'),
        ).toMatchObject({ name: 'Notes', origin: 'plugin', plugin: 'a.b' })
    })

    test('gives nothing for a line that is no frame', () => {
        expect(parseFrame('TypeError: x is not a function')).toBeUndefined()
        expect(parseFrame('')).toBeUndefined()
        expect(parseFrame('    at ')).toBeUndefined()
        expect(parseFrame('attention: read this')).toBeUndefined()
    })
})

describe('parseStack', () => {
    test('reads the frames in order and leaves the text of the error out', () => {
        const frames = parseStack(PluginThrew, files)

        expect(frames.map(frame => frame.name)).toEqual([
            'NotesButton',
            'renderWithHooks',
            'updateFunctionComponent',
            'apply',
            'performSyncWorkOnRoot',
        ])
        expect(frames.map(frame => frame.origin)).toEqual([
            'plugin',
            'discord',
            'discord',
            'native',
            'discord',
        ])
    })

    test('leaves out the lines of an error text with many lines', () => {
        const stack = `Error: first line\nsecond line of the text\n    at a (native)`
        expect(parseStack(stack)).toEqual([{ name: 'a', origin: 'native' }])
    })

    test('gives nothing for no stack', () => {
        expect(parseStack(undefined)).toEqual([])
        expect(parseStack(null)).toEqual([])
        expect(parseStack('')).toEqual([])
    })
})

describe('findSuspect', () => {
    test('blames the plugin whose code the error came out of', () => {
        expect(findSuspect(parseStack(PluginThrew, files))).toEqual({
            plugin: 'someone.notes',
            reason: 'threw',
        })
    })

    test('looks past native code at the top', () => {
        const stack = `Error: x\n    at call (native)\n    at run (Duskcord:Plugin:a.b:1:2)`
        expect(findSuspect(parseStack(stack))).toEqual({
            plugin: 'a.b',
            reason: 'threw',
        })
    })

    test('blames the plugin that ran what failed', () => {
        expect(findSuspect(parseStack(PluginCalled, files))).toEqual({
            plugin: 'someone.tools',
            reason: 'called',
        })
    })

    test('takes the plugin closest to the error', () => {
        const stack = `Error: x
    at a (address at ${Discord}:1:1)
    at b (Duskcord:Plugin:near.one:1:2)
    at c (Duskcord:Plugin:far.one:1:3)`

        expect(findSuspect(parseStack(stack, files))?.plugin).toBe('near.one')
    })

    test('blames the plugin whose component broke', () => {
        expect(
            findSuspect(
                parseStack(DiscordOnly, files),
                parseStack(Components, files),
            ),
        ).toEqual({ plugin: 'someone.notes', reason: 'rendered' })
    })

    test('is not sure about a component far around the broken one', () => {
        const components = `
    at Text (address at ${Discord}:1:1)
    at View (address at ${Discord}:1:2)
    at Row (address at ${Discord}:1:3)
    at List (address at ${Discord}:1:4)
    at Wrapper (Duskcord:Plugin:a.b:1:5)`

        const suspect = findSuspect(
            parseStack(DiscordOnly, files),
            parseStack(components, files),
        )

        expect(suspect).toEqual({ plugin: 'a.b', reason: 'around' })
        expect(isSureReason(suspect!.reason)).toBe(false)
    })

    test('trusts the stack of the error more than the components', () => {
        const components = `\n    at Other (Duskcord:Plugin:other.one:1:5)`

        expect(
            findSuspect(
                parseStack(PluginCalled, files),
                parseStack(components, files),
            )?.plugin,
        ).toBe('someone.tools')
    })

    test('blames no plugin for an error of Discord alone', () => {
        expect(findSuspect(parseStack(DiscordOnly, files))).toBeUndefined()
        expect(findSuspect([], [])).toBeUndefined()
    })

    test('is not sure about a plugin that only wraps a function of Discord', () => {
        // The function of Discord threw by itself. The wrapper of the plugin is on the stack all the same.
        const stack = `TypeError: Cannot read property 'id' of undefined
    at createMessageContent (address at ${Discord}:1:109454172)
    at anonymous (Duskcord:Plugin:someone.preview:1:2040)
    at hook (address at ${Duskcord}:1:5120)
    at renderRow (address at ${Discord}:1:99)`

        const suspect = findSuspect(parseStack(stack, files))

        expect(suspect).toEqual({ plugin: 'someone.preview', reason: 'called' })
        expect(isSureReason(suspect!.reason)).toBe(false)
    })

    test('is sure about a plugin whose own component broke while its code ran', () => {
        const stack = `Error: Invalid hook call
    at useThing (address at ${Discord}:1:1)
    at NotesPage (Duskcord:Plugin:someone.notes:1:300)
    at renderWithHooks (address at ${Discord}:1:2)`
        const components = `
    at NotesPage (Duskcord:Plugin:someone.notes:1:300)
    at Screen (address at ${Discord}:1:5)`

        const suspect = findSuspect(
            parseStack(stack, files),
            parseStack(components, files),
        )

        expect(suspect).toEqual({ plugin: 'someone.notes', reason: 'rendered' })
        expect(isSureReason(suspect!.reason)).toBe(true)
    })

    test('stays unsure if the component that broke is of another plugin', () => {
        const components = `\n    at Other (Duskcord:Plugin:other.one:1:5)`

        expect(
            findSuspect(
                parseStack(PluginCalled, files),
                parseStack(components, files),
            ),
        ).toEqual({ plugin: 'someone.tools', reason: 'called' })
    })

    test('is not sure about a plugin that only draws a part of Discord that failed', () => {
        // The part of Discord threw by itself. The component of the plugin is around it all the same.
        const stack = `TypeError: Cannot read property 'length' of undefined
    at ChatInputCharCounter (address at ${Discord}:1:7001)
    at renderWithHooks (address at ${Discord}:1:5127650)`
        const components = `
    at ChatInputCharCounter (address at ${Discord}:1:7001)
    at Counter (Duskcord:Plugin:someone.counter:1:880)
    at ChatInput (address at ${Discord}:1:9120045)`

        const suspect = findSuspect(
            parseStack(stack, files),
            parseStack(components, files),
        )

        expect(suspect).toEqual({ plugin: 'someone.counter', reason: 'around' })
        expect(isSureReason(suspect!.reason)).toBe(false)
    })

    test('is not sure about a plugin right above a native view that broke', () => {
        // As React 19 writes the views that it brings itself. What is in them can come from anywhere.
        const components = `
    at RCTView (<anonymous>)
    at Page (Duskcord:Plugin:a.b:1:5)`

        expect(
            findSuspect(
                parseStack(DiscordOnly, files),
                parseStack(components, files),
            ),
        ).toEqual({ plugin: 'a.b', reason: 'around' })
    })

    test('is not sure if a wrapped function failed in a part that the plugin only draws', () => {
        const components = `
    at ChannelHeader (address at ${Discord}:1:7720011)
    at HeaderTools (Duskcord:Plugin:someone.tools:1:400)`

        const suspect = findSuspect(
            parseStack(PluginCalled, files),
            parseStack(components, files),
        )

        expect(suspect).toEqual({ plugin: 'someone.tools', reason: 'called' })
        expect(isSureReason(suspect!.reason)).toBe(false)
    })

    test('is sure about a plugin whose own component gave React what it can not draw', () => {
        // React threw, so no code of the plugin is on the stack of the error
        const suspect = findSuspect(
            parseStack(DiscordOnly, files),
            parseStack(Components, files),
        )

        expect(suspect).toEqual({ plugin: 'someone.notes', reason: 'rendered' })
        expect(isSureReason(suspect!.reason)).toBe(true)
    })

    test('says which reasons are sure enough to act on without asking', () => {
        expect(isSureReason('threw')).toBe(true)
        expect(isSureReason('rendered')).toBe(true)
        expect(isSureReason('called')).toBe(false)
        expect(isSureReason('around')).toBe(false)
    })
})

describe('withoutErrorText', () => {
    const text = `Error: The plugin failed:
    at old (Duskcord:Plugin:quoted.one:1:1)`
    const stack = `${text}
    at real (address at ${Discord}:1:2)`

    test('cuts the text of the error, with lines that read like frames', () => {
        expect(parseStack(stack, files).map(frame => frame.name)).toEqual([
            'old',
            'real',
        ])
        expect(
            parseStack(withoutErrorText(stack, text), files).map(
                frame => frame.name,
            ),
        ).toEqual(['real'])
    })

    test('takes the first form of the text that fits', () => {
        expect(withoutErrorText(stack, 'TypeError: other', text)).toBe(
            `\n    at real (address at ${Discord}:1:2)`,
        )
    })

    test('leaves a stack that starts with something else as it is', () => {
        expect(withoutErrorText(stack, 'other', '')).toBe(stack)
        expect(withoutErrorText('', text)).toBe('')
    })
})

describe('originOfError', () => {
    test('gives the origin of the first frame that it knows', () => {
        expect(originOfError(parseStack(PluginThrew, files))).toBe('plugin')
        expect(originOfError(parseStack(DiscordOnly, files))).toBe('discord')
        expect(
            originOfError(
                parseStack(
                    `Error\n    at a (native)\n    at b (address at ${Duskcord}:1:2)`,
                    files,
                ),
            ),
        ).toBe('duskcord')
    })

    test('says so if it knows no frame', () => {
        expect(originOfError([])).toBe('unknown')
        expect(originOfError(parseStack('Error\n    at a (native)'))).toBe(
            'unknown',
        )
    })
})

describe('classifyError', () => {
    test.each([
        [
            "TypeError: Cannot read property 'lineHeight' of undefined",
            'read-property',
            'lineHeight',
        ],
        [
            "TypeError: Cannot read properties of null (reading 'id')",
            'read-property',
            'id',
        ],
        ['TypeError: undefined is not a function', 'not-a-function', undefined],
        ['TypeError: x.y is not a constructor', 'not-a-function', undefined],
        [
            "ReferenceError: Property 'location' doesn't exist",
            'not-defined',
            'location',
        ],
        ["ReferenceError: Can't find variable: foo", 'not-defined', 'foo'],
        [
            'Error: Element type is invalid: expected a string (for built-in components) or a class/function (for composite components) but got: undefined.',
            'invalid-element',
            undefined,
        ],
        [
            'Error: Objects are not valid as a React child (found: object with keys {a}).',
            'object-as-child',
            undefined,
        ],
        [
            'Error: Too many re-renders. React limits the number of renders to prevent an infinite loop.',
            'render-loop',
            undefined,
        ],
        ['Error: Maximum update depth exceeded.', 'render-loop', undefined],
        [
            'Error: Rendered more hooks than during the previous render.',
            'hooks',
            undefined,
        ],
        [
            'Error: Invalid hook call. Hooks can only be called inside of the body of a function component.',
            'hooks',
            undefined,
        ],
        [
            'Error: Text strings must be rendered within a <Text> component.',
            'text-outside-text',
            undefined,
        ],
        [
            'Invariant Violation: requireNativeComponent: "Foo" was not found in the UIManager.',
            'missing-native-view',
            undefined,
        ],
        [
            'RangeError: Maximum call stack size exceeded (native stack depth)',
            'stack-overflow',
            undefined,
        ],
        [
            'TypeError: Cannot convert undefined value to object',
            'not-an-object',
            undefined,
        ],
        [
            "TypeError: Cannot assign to read-only property 'x'",
            'read-only',
            undefined,
        ],
        ['TypeError: x is not iterable', 'not-iterable', undefined],
        [
            'SyntaxError: JSON Parse error: Unexpected token: <',
            'bad-json',
            undefined,
        ],
        [
            'Error: Minified React error #185; visit https://react.dev/errors/185',
            'react-code',
            '185',
        ],
    ] as const)('%s', (message, kind, detail) => {
        expect(classifyError(message)).toEqual(
            detail === undefined ? { kind } : { kind, detail },
        )
    })

    test('takes the text of React before the text of the engine', () => {
        expect(
            classifyError(
                'Element type is invalid: got undefined. Check the render method. x is not a function',
            )?.kind,
        ).toBe('invalid-element')
    })

    test('gives nothing for a text that it does not know', () => {
        expect(classifyError('Error: the server said no')).toBeUndefined()
        expect(classifyError('')).toBeUndefined()
        expect(classifyError(undefined)).toBeUndefined()
        expect(classifyError(null)).toBeUndefined()
    })
})

describe('mayAidAt', () => {
    test('allows the first try', () => {
        expect(mayAidAt([], 1000)).toBe(true)
    })

    test('refuses a try right after another', () => {
        expect(mayAidAt([1000], 1000 + AidWindowMs - 1)).toBe(false)
        expect(mayAidAt([1000], 1001)).toBe(false)
    })

    test('allows a try after the window', () => {
        expect(mayAidAt([1000], 1000 + AidWindowMs)).toBe(true)
    })

    test('stops after the most tries of one run', () => {
        const times = Array.from({ length: MaxAids }, (_, i) => i * 100_000)
        expect(mayAidAt(times, 10_000_000)).toBe(false)
        expect(mayAidAt(times.slice(1), 10_000_000)).toBe(true)
    })
})

describe('buildErrorReport', () => {
    const stack = parseStack(PluginThrew, files)
    const components = parseStack(Components, files)

    test('tells the error, its kind, the cause and the plugins', () => {
        const report = buildErrorReport({
            error: "TypeError: Cannot read property 'name' of undefined",
            versions: 'Duskcord 1.15.0, Discord 360.9',
            explanation: { kind: 'read-property', detail: 'name' },
            suspect: { plugin: 'someone.notes', reason: 'threw' },
            suspectLabel: 'someone.notes 1.2.0',
            aid: 'turned off, the error stayed',
            plugins: ['someone.notes 1.2.0', 'someone.tools 2.0.0'],
            stack,
            components,
            raw: PluginThrew,
        })

        expect(report.split('\n').slice(0, 8)).toEqual([
            'Duskcord error report',
            'Duskcord 1.15.0, Discord 360.9',
            '',
            "TypeError: Cannot read property 'name' of undefined",
            'Kind: read-property (name)',
            'Likely cause: plugin someone.notes 1.2.0 (threw)',
            'First aid: turned off, the error stayed',
            'Plugins: someone.notes 1.2.0, someone.tools 2.0.0',
        ])
        expect(report).toContain(
            '  [plugin someone.notes] NotesButton (1:4821)',
        )
        expect(report).toContain('  [discord] renderWithHooks (1:5127650)')
        expect(report).toContain('  [native] apply')
        expect(report).toContain('Components\n  [plugin someone.notes]')
        expect(report).toContain(`As given\n${PluginThrew}`)
    })

    test('names the origin where no plugin is the cause', () => {
        const report = buildErrorReport({
            error: 'Error: x',
            versions: 'v',
            plugins: [],
            stack: parseStack(DiscordOnly, files),
            components: [],
        })

        expect(report).toContain('Likely cause: discord')
        expect(report).toContain('Plugins: none')
        expect(report).not.toContain('Kind:')
        expect(report).not.toContain('First aid:')
        expect(report).not.toContain('Components')
        expect(report).not.toContain('As given')
    })

    test('names code without a name', () => {
        const frames: Frame[] = [{ name: '', origin: 'unknown' }]
        expect(
            buildErrorReport({
                error: 'e',
                versions: 'v',
                plugins: [],
                stack: frames,
                components: [],
            }),
        ).toContain('  [unknown] anonymous')
    })

    test('cuts a report that the clipboard can not take', () => {
        const report = buildErrorReport({
            error: 'e',
            versions: 'v',
            plugins: [],
            stack: [],
            components: [],
            raw: 'x'.repeat(100_000),
        })

        expect(report.length).toBeLessThan(60_100)
        expect(report.endsWith('\n[cut]')).toBe(true)
    })

    test('has no long dashes or arrows', () => {
        const report = buildErrorReport({
            error: 'e',
            versions: 'v',
            suspect: { plugin: 'a.b', reason: 'called' },
            plugins: ['a.b 1.0.0'],
            stack,
            components,
        })

        expect(report).not.toMatch(/[\u2013\u2014\u2190-\u21ff\u2500-\u257f]/)
    })
})
