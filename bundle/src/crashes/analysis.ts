// Reads an error and its stacks: where each frame is from, which plugin is the likely cause, and what kind
// of error it is. Nothing here draws or reads the app, so it runs in tests as it is.

/** Where the code of a stack frame is from. */
export type FrameOrigin =
    | 'plugin'
    | 'duskcord'
    | 'discord'
    | 'native'
    | 'unknown'

export interface Frame {
    /** Name of the function or the component. Empty for code without a name. */
    name: string
    origin: FrameOrigin
    /** ID of the plugin, for the frames of a plugin. */
    plugin?: string
    /** File as the stack names it. Missing for native code. */
    file?: string
    line?: number
    column?: number
}

/** Files of Duskcord's and Discord's code, as the engine names them. */
export interface BundleFiles {
    duskcord?: string
    discord?: string
}

/** Name that the code of every external plugin runs under, before its ID. */
export const PluginFilePrefix = 'Duskcord:Plugin:'

/** The engine puts this before the file of code without line numbers. */
const AddressPrefix = 'address at '

const FrameRegex = /^\s*(?:at|in)\s+(.*)$/
const LocationRegex = /^(.*)\s\((.*)\)$/
const PositionRegex = /^(.*):(\d+):(\d+)$/

function originOf(file: string, files: BundleFiles): FrameOrigin {
    if (file.startsWith(PluginFilePrefix)) return 'plugin'
    if (files.duskcord && file === files.duskcord) return 'duskcord'
    if (files.discord && file === files.discord) return 'discord'

    // Without the names of the engine, by how the files are called on every phone
    const name = file.slice(file.lastIndexOf('/') + 1).toLowerCase()
    if (name.includes('duskcord')) return 'duskcord'
    if (name === 'index.android.bundle' || name === 'main.jsbundle')
        return 'discord'

    return 'unknown'
}

function frameOf(
    name: string,
    file: string | undefined,
    files: BundleFiles,
): Frame {
    if (file === undefined) return { name, origin: 'unknown' }

    const origin = originOf(file, files)
    return origin === 'plugin'
        ? { name, origin, plugin: file.slice(PluginFilePrefix.length), file }
        : { name, origin, file }
}

/** Returns the frame that {@link line} of a stack stands for, or nothing for a line that is no frame. */
export function parseFrame(
    line: string,
    files: BundleFiles = {},
): Frame | undefined {
    const rest = FrameRegex.exec(line)?.[1]?.trim()
    if (!rest) return

    const located = LocationRegex.exec(rest)
    // A frame without a name is its place alone
    const name = located ? located[1]!.trim() : ''
    let place = (located ? located[2]! : rest).trim()

    if (place === 'native') return { name, origin: 'native' }

    // What React writes after a component in older versions
    if (place.startsWith('created by ')) return frameOf(name, undefined, files)
    if (place.startsWith('at ')) place = place.slice(3)
    if (place.startsWith(AddressPrefix))
        place = place.slice(AddressPrefix.length)

    const position = PositionRegex.exec(place)
    if (position)
        return {
            ...frameOf(name, position[1]!, files),
            line: Number(position[2]),
            column: Number(position[3]),
        }

    // A name alone, as React writes a component without a place
    if (!located && !/[/:.]/.test(place))
        return frameOf(place, undefined, files)

    return frameOf(name, place, files)
}

/**
 * Returns {@link stack} without the text of the error at its start. That text can have lines that read like
 * frames, such as the stack of another error that it quotes.
 *
 * @param texts Forms of the text of the error, like `TypeError: x` and `x`. The first that fits is cut.
 */
export function withoutErrorText(stack: string, ...texts: string[]) {
    for (const text of texts)
        if (text && stack.startsWith(text)) return stack.slice(text.length)

    return stack
}

/**
 * Returns the frames of a stack, from the place of the error outwards.
 * Lines that are no frames, like the text of the error, are left out.
 */
export function parseStack(
    stack: string | null | undefined,
    files: BundleFiles = {},
): Frame[] {
    if (!stack) return []

    const frames: Frame[] = []
    for (const line of stack.split('\n')) {
        const frame = parseFrame(line, files)
        if (frame) frames.push(frame)
    }

    return frames
}

/**
 * How a plugin has to do with an error:
 * - `threw`: the error came out of the code of the plugin.
 * - `rendered`: a component of the plugin is the one that broke.
 * - `called`: the code of the plugin ran what failed. A plugin that only wraps a function of Discord is on
 *   the stack of every error of that function, so this alone does not make it the cause.
 * - `around`: a component of the plugin is around the broken one. A plugin that only draws a part of Discord
 *   is around every error of that part, so this alone does not make it the cause either.
 */
export type SuspectReason = 'threw' | 'rendered' | 'called' | 'around'

export interface Suspect {
    /** ID of the plugin. */
    plugin: string
    reason: SuspectReason
}

const isOfPlugin = (frame: Frame) =>
    frame.origin === 'plugin' && Boolean(frame.plugin)

/**
 * Finds the plugin that most likely caused an error.
 *
 * @param stack Frames of the error.
 * @param components Frames of the components around the broken one, from the inside out.
 */
export function findSuspect(
    stack: readonly Frame[],
    components: readonly Frame[] = [],
): Suspect | undefined {
    const code = stack.filter(frame => frame.origin !== 'native')

    const first = code[0]
    if (first && isOfPlugin(first))
        return { plugin: first.plugin!, reason: 'threw' }

    // The innermost component is the one that broke. Any other one can be a part of Discord that failed
    // by itself, with the component of a plugin around it.
    const broken = components[0]

    const caller = code.find(isOfPlugin)
    if (caller)
        return {
            plugin: caller.plugin!,
            // Its own component broke while its code ran, which is more than a wrapped function
            reason: broken?.plugin === caller.plugin ? 'rendered' : 'called',
        }

    const around = components.find(isOfPlugin)
    if (around)
        return {
            plugin: around.plugin!,
            reason: around === broken ? 'rendered' : 'around',
        }
}

/**
 * Whether a reason is sure enough to turn a plugin off without asking.
 * The other reasons name the plugin and leave the choice to the user.
 */
export const isSureReason = (reason: SuspectReason) =>
    reason === 'threw' || reason === 'rendered'

/** Returns where the error came from: the first frame of the stack with a known origin. */
export function originOfError(stack: readonly Frame[]): FrameOrigin {
    for (const frame of stack)
        if (frame.origin !== 'native' && frame.origin !== 'unknown')
            return frame.origin

    return 'unknown'
}

/** Kinds of errors that have an explanation in plain words. */
export type ErrorKind =
    | 'invalid-element'
    | 'object-as-child'
    | 'render-loop'
    | 'hooks'
    | 'text-outside-text'
    | 'missing-native-view'
    | 'react-code'
    | 'read-property'
    | 'not-a-function'
    | 'not-defined'
    | 'stack-overflow'
    | 'not-an-object'
    | 'read-only'
    | 'not-iterable'
    | 'bad-json'

export interface ErrorExplanation {
    kind: ErrorKind
    /** The name that the error is about, where its text has one. */
    detail?: string
}

/** First match wins, so the texts of React come before the short ones of the engine. */
const ErrorKinds: [kind: ErrorKind, pattern: RegExp][] = [
    ['invalid-element', /Element type is invalid/],
    ['object-as-child', /Objects are not valid as a React child/],
    ['render-loop', /Too many re-renders|Maximum update depth exceeded/],
    [
        'hooks',
        /Rendered (?:more|fewer) hooks|Invalid hook call|order of Hooks|Should have a queue/,
    ],
    ['text-outside-text', /Text strings must be rendered within a <Text>/],
    [
        'missing-native-view',
        /View config (?:getter callback|not found)|was not found in the UIManager/,
    ],
    ['react-code', /Minified React error #(\d+)/],
    [
        'read-property',
        /Cannot read propert(?:y|ies) (?:'([^']*)' of (?:undefined|null)|of (?:undefined|null) \(reading '([^']*)'\))/,
    ],
    ['not-a-function', /is not a (?:function|constructor)/],
    [
        'not-defined',
        /Property '([^']*)' doesn't exist|Can't find variable: (\S+)|^(\S+) is not defined/,
    ],
    ['stack-overflow', /Maximum call stack size exceeded/],
    [
        'not-an-object',
        /Cannot convert (?:undefined|null) (?:value )?to object|is not an object/,
    ],
    [
        'read-only',
        /read-only property|object is not extensible|Cannot add (?:new )?property/,
    ],
    ['not-iterable', /is not iterable|Spread syntax requires/],
    ['bad-json', /JSON Parse error|is not valid JSON|in JSON at position/],
]

/** Returns the kind of an error from its text, or nothing for a text that it does not know. */
export function classifyError(
    message: string | null | undefined,
): ErrorExplanation | undefined {
    if (!message) return

    for (const [kind, pattern] of ErrorKinds) {
        const match = pattern.exec(message)
        if (!match) continue

        const detail = match.slice(1).find(group => group !== undefined)
        return detail ? { kind, detail } : { kind }
    }
}

/** Automatic tries closer together than this are one problem that the first try did not fix. */
export const AidWindowMs = 10_000

/** Automatic tries in one run of the app. More than that needs the user. */
export const MaxAids = 3

/**
 * Returns whether another plugin may be turned off without asking.
 *
 * @param times When the earlier automatic tries were, oldest first.
 */
export function mayAidAt(times: readonly number[], now: number) {
    const last = times[times.length - 1]
    if (last === undefined) return true

    return times.length < MaxAids && now - last >= AidWindowMs
}

/** What the report says about an error. */
export interface ErrorReportInput {
    /** Text of the error, like `TypeError: x`. */
    error: string
    /** One line that tells the versions of the app. */
    versions: string
    explanation?: ErrorExplanation
    suspect?: Suspect
    /** Name and version of the suspect, if it is installed. */
    suspectLabel?: string
    /** What the automatic help did, in a few words. */
    aid?: string
    /** External plugins that ran, as `id version`. */
    plugins: readonly string[]
    stack: readonly Frame[]
    components: readonly Frame[]
    /** The stacks as the engine gave them. */
    raw?: string
}

/** The report goes to the clipboard, which takes only so much. */
const MaxReportLength = 60_000

function frameText(frame: Frame) {
    const from = frame.plugin ? `plugin ${frame.plugin}` : frame.origin
    const place =
        frame.line === undefined ? '' : ` (${frame.line}:${frame.column})`

    return `  [${from}] ${frame.name || 'anonymous'}${place}`
}

/** Builds the text of an error for the developers. In English whatever the language is. */
export function buildErrorReport(input: ErrorReportInput) {
    const { explanation, suspect } = input
    const lines = ['Duskcord error report', input.versions, '', input.error]

    if (explanation)
        lines.push(
            explanation.detail
                ? `Kind: ${explanation.kind} (${explanation.detail})`
                : `Kind: ${explanation.kind}`,
        )

    lines.push(
        suspect
            ? `Likely cause: plugin ${input.suspectLabel ?? suspect.plugin} (${suspect.reason})`
            : `Likely cause: ${originOfError(input.stack)}`,
    )
    if (input.aid) lines.push(`First aid: ${input.aid}`)
    lines.push(
        input.plugins.length
            ? `Plugins: ${input.plugins.join(', ')}`
            : 'Plugins: none',
    )

    if (input.stack.length)
        lines.push('', 'Stack', ...input.stack.map(frameText))
    if (input.components.length)
        lines.push('', 'Components', ...input.components.map(frameText))
    if (input.raw) lines.push('', 'As given', input.raw)

    const text = lines.join('\n')
    return text.length <= MaxReportLength
        ? text
        : `${text.slice(0, MaxReportLength)}\n[cut]`
}
