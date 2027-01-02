/**
 * The rules of the style sheets for Discord's Phoenix client.
 *
 * Phoenix draws its screens without React, so the engine of the other client finds nothing to style there. The app
 * can still set props on Phoenix's views on their way to the screen. It knows three things of a view: its kind,
 * such as `view` or `text`, the views around it, and for a part of the views the name that Discord's code gave it,
 * such as `composer.gift`. So the rules that ask for nothing else go to the app, in the order in which they win,
 * and the app finds the views. Nothing of a view comes back here.
 *
 * Message rules go to the app too. Phoenix names the views of a message after the message, and the app knows who
 * wrote a message that it saw on its way to Phoenix. So a message rule becomes rules for the views of a message,
 * with what the rule asks about the message beside them.
 *
 * @see {@link file://../../../docs/phoenix.md}
 */

import { callNativeMethod } from '@duskcord/modules/native'
import { resolveColor, resolveStyle } from './resolve'
import { MessageAttributes, MessagePseudos } from './sheet/compile'
import { MessageKeys } from './sheet/properties'
import type { ResolveContext } from './resolve'
import type { CompiledRule } from './sheet/compile'
import type {
    AttributeOperator,
    AttributePart,
    Compound,
    Selector,
} from './sheet/parse'
import type { StyleValue } from './sheet/properties'

/** A value of a prop of Phoenix. A side of `padding` that a rule leaves alone is `null`. */
type PropValue = string | number | boolean | null | PropValue[]

type Props = Record<string, PropValue>

/** What the layer under the bundle makes of a style, see `bundle/phoenix/native/foreign.ts`. */
export interface PhoenixProps {
    box: Props
    text: Props
    image: Props
}

export type ToPhoenixProps = (style: Record<string, unknown>) => PhoenixProps

export interface PhoenixNameTest {
    operator?: AttributeOperator
    value: string
    ignoreCase: boolean
}

/** A test on an ID of a message: of its author, its channel or its server. */
export interface PhoenixFactTest {
    key: string
    /** Without one, the message only has to have the ID */
    operator?: AttributeOperator
    value: string
    /** Whether the ID of the user who is signed in is asked for, as `@me` does */
    me: boolean
    ignoreCase: boolean
}

/** What a message rule asks about a message: `:self` and the like, IDs, and what the message must not be. */
export interface PhoenixMessageTest {
    flags: string[]
    attributes: PhoenixFactTest[]
    not: PhoenixMessageTest[]
}

export interface PhoenixCompound {
    /** The kinds of view that pass, or `null` for all of them */
    kinds: string[] | null
    names: PhoenixNameTest[]
    not: PhoenixCompound[]
    /** Whether the compound before this one must be the view right above */
    child: boolean
    /** What the message that the view shows has to pass. Not there when nothing is asked about a message. */
    message?: PhoenixMessageTest
}

export interface PhoenixRule extends PhoenixProps {
    compounds: PhoenixCompound[]
}

export interface PhoenixRules {
    /** In the order in which they win: a later rule wins over an earlier one */
    rules: PhoenixRule[]
    /** Rules that ask for what Phoenix doesn't have, such as a component or a prop */
    leftOut: number
    /** Message rules with a property that Phoenix has no place for, such as the color of links */
    messages: number
}

/**
 * The views that Phoenix draws a message with, by the names that it gives them. The row has one name for every
 * message. The name of a part ends with the ID of its message.
 */
export const PhoenixMessageViews = {
    row: 'message-row',
    content: 'message.content:',
    author: 'message.author:',
    timestamp: 'message.timestamp:',
} as const

/** The kinds of view that show the text of a message. */
const MessageTextKinds: readonly string[] = ['text', 'markup']

/** The kinds of view that Phoenix has. A rule can name one of them as it is. */
export const PhoenixKinds: readonly string[] = [
    'swipeFill',
    'canvas',
    'view',
    'text',
    'stack',
    'image',
    'list',
    'scroll',
    'hscroll',
    'flow',
    'navigator',
    'input',
    'sheet',
    'modal',
    'banner',
    'popover',
    'systemOverlay',
    'player',
    'lottie',
    'rive',
    'video',
    'webframe',
    'zoom',
    'ring',
    'spinner',
    'datePicker',
    'markup',
    'slider',
    'vector_anim',
]

/** The native parts of React Native that a rule can name, with the kinds of Phoenix that do their work. */
export const NativeKinds: Readonly<Record<string, readonly string[]>> = {
    View: ['view', 'stack', 'flow'],
    RCTView: ['view', 'stack', 'flow'],
    Text: ['text', 'markup'],
    RCTText: ['text', 'markup'],
    Image: ['image'],
    RCTImageView: ['image'],
    ScrollView: ['scroll', 'hscroll', 'list'],
    RCTScrollView: ['scroll', 'hscroll', 'list'],
    TextInput: ['input'],
    Modal: ['modal'],
}

/** The attributes that ask for the name of a view. `testID` is what React Native calls it. */
export const NameAttributes: readonly string[] = ['accessibilityId', 'testID']

function kindsOf(compound: Compound): string[] | null | undefined {
    if (compound.type === undefined) return null
    const native = NativeKinds[compound.type]
    if (native) return [...native]
    if (PhoenixKinds.includes(compound.type)) return [compound.type]
}

function nameTest(part: AttributePart): PhoenixNameTest | undefined {
    if (part.path.length !== 1 || !NameAttributes.includes(part.path[0]!))
        return
    if (part.operator === undefined)
        return { value: '', ignoreCase: part.ignoreCase }
    // `@me` is an ID of an account, which is no name of a view
    if (part.value?.kind !== 'text') return
    return {
        operator: part.operator,
        value: part.value.text,
        ignoreCase: part.ignoreCase,
    }
}

/** A compound for Phoenix, or nothing if it asks for something that Phoenix's views don't have. */
function toCompound(
    compound: Compound,
    child: boolean,
): PhoenixCompound | undefined {
    const kinds = kindsOf(compound)
    if (kinds === undefined) return

    const names: PhoenixNameTest[] = []
    const not: PhoenixCompound[] = []
    for (const part of compound.parts) {
        if (part.kind === 'attribute') {
            const test = nameTest(part)
            if (!test) return
            names.push(test)
            continue
        }

        if (part.name !== 'not' || !part.selectors) return
        for (const inner of part.selectors) {
            const found = toCompound(inner, false)
            // What no view of Phoenix can be takes nothing away
            if (found) not.push(found)
        }
    }

    return { kinds, names, not, child }
}

export function toPhoenixSelector(
    selector: Selector,
): PhoenixCompound[] | undefined {
    const compounds: PhoenixCompound[] = []
    for (const [index, compound] of selector.compounds.entries()) {
        const found = toCompound(
            compound,
            index > 0 && selector.combinators[index - 1] === 'child',
        )
        if (!found) return
        compounds.push(found)
    }
    return compounds.length ? compounds : undefined
}

const isEmpty = (props: PhoenixProps) =>
    !Object.keys(props.box).length &&
    !Object.keys(props.text).length &&
    !Object.keys(props.image).length

/** What a message rule asks about a message, or nothing for a selector that is no message rule's. */
export function toPhoenixMessageTest(
    compound: Compound,
): PhoenixMessageTest | undefined {
    const test: PhoenixMessageTest = { flags: [], attributes: [], not: [] }

    for (const part of compound.parts) {
        if (part.kind === 'attribute') {
            const key = part.path[0]
            if (
                part.path.length !== 1 ||
                key === undefined ||
                !MessageAttributes.includes(key as never)
            )
                return

            const fact: PhoenixFactTest = {
                key,
                value: '',
                me: false,
                ignoreCase: part.ignoreCase,
            }
            if (part.operator !== undefined && part.value) {
                fact.operator = part.operator
                if (part.value.kind === 'me') fact.me = true
                else fact.value = part.value.text
            }
            test.attributes.push(fact)
            continue
        }

        if (part.name === 'not') {
            if (!part.selectors) return
            for (const inner of part.selectors) {
                const found = toPhoenixMessageTest(inner)
                if (!found) return
                test.not.push(found)
            }
            continue
        }

        if (!MessagePseudos.includes(part.name as never)) return
        if (!test.flags.includes(part.name)) test.flags.push(part.name)
    }

    return test
}

function viewOfMessage(
    name: string,
    operator: AttributeOperator,
    message: PhoenixMessageTest | undefined,
): PhoenixCompound {
    const compound: PhoenixCompound = {
        kinds: null,
        names: [{ operator, value: name, ignoreCase: false }],
        not: [],
        child: false,
    }
    if (message) compound.message = message
    return compound
}

/** How wide the line at the side of a message is, as on a mention in the other client. */
const GutterWidth = 2

/**
 * The rules for Phoenix's views that the style of a message rule makes: the background and the line at the side for
 * the row of the message, and the colors for its text, for the name of its author and for its time. Also tells
 * whether the style has a property that Phoenix has no place for: the color of links and the opacity of files.
 */
function toMessageRules(
    style: Readonly<Record<string, StyleValue>>,
    message: PhoenixMessageTest | undefined,
    context: ResolveContext,
    toProps: ToPhoenixProps,
): { rules: PhoenixRule[]; missed: boolean } {
    const rules: PhoenixRule[] = []
    let missed = false
    const none: PhoenixProps = { box: {}, text: {}, image: {} }

    const color = (key: string): string | undefined => {
        const value = style[key]
        if (typeof value !== 'object' || Array.isArray(value)) return
        // A color of the theme that is not there is left out, as in a rule for a view
        return resolveColor(value, context)
    }

    for (const key of Object.keys(style)) {
        switch (key) {
            case MessageKeys.background: {
                const hex = color(key)
                const props = hex ? toProps({ backgroundColor: hex }) : none
                if (props.box.background === undefined) break
                rules.push({
                    compounds: [
                        viewOfMessage(PhoenixMessageViews.row, '=', message),
                    ],
                    ...none,
                    box: { background: props.box.background },
                })
                break
            }
            case MessageKeys.gutter: {
                const hex = color(key)
                const { box } = hex
                    ? toProps({
                          borderLeftWidth: GutterWidth,
                          borderLeftColor: hex,
                      })
                    : none
                if (box.borderColor === undefined) break
                rules.push({
                    compounds: [
                        viewOfMessage(PhoenixMessageViews.row, '=', message),
                    ],
                    ...none,
                    box: {
                        borderSides: box.borderSides,
                        borderColor: box.borderColor,
                    },
                })
                break
            }
            case MessageKeys.text:
            case MessageKeys.name:
            case MessageKeys.timestamp: {
                const hex = color(key)
                const props = hex ? toProps({ color: hex }) : none
                if (props.text.color === undefined) break

                const name =
                    key === MessageKeys.text
                        ? PhoenixMessageViews.content
                        : key === MessageKeys.name
                          ? PhoenixMessageViews.author
                          : PhoenixMessageViews.timestamp
                const compounds = [viewOfMessage(name, '^=', message)]
                // The text of a message is in views below the one that is named after it
                if (key === MessageKeys.text)
                    compounds.push({
                        kinds: [...MessageTextKinds],
                        names: [],
                        not: [],
                        child: false,
                    })
                rules.push({
                    compounds,
                    ...none,
                    text: { color: props.text.color },
                })
                break
            }
            default:
                missed = true
        }
    }

    return { rules, missed }
}

/**
 * Turns the rules that apply into rules for Phoenix's views.
 *
 * The other client merges the rules that match a part: by specificity, then by their place, with `!important` on
 * top. The app merges in the order of the list, so the list is in that order, with the `!important` half of each
 * rule after every plain half.
 */
export function toPhoenixRules(
    rules: readonly CompiledRule[],
    context: ResolveContext,
    toProps: ToPhoenixProps,
): PhoenixRules {
    const found: {
        important: boolean
        specificity: number
        order: number
        rule: PhoenixRule
    }[] = []
    let leftOut = 0
    let messages = 0

    for (const rule of rules) {
        const plain: Record<string, StyleValue> = {}
        const important: Record<string, StyleValue> = {}
        for (const declaration of rule.declarations)
            (declaration.important ? important : plain)[declaration.key] =
                declaration.value

        if (rule.kind !== 'view') {
            const compound = rule.selector.compounds[0]
            const test = compound && toPhoenixMessageTest(compound)
            if (!test || rule.selector.compounds.length !== 1) {
                leftOut++
                continue
            }
            // A rule for every message asks nothing, so the app needn't know the message of a view
            const asks =
                test.flags.length || test.attributes.length || test.not.length
                    ? test
                    : undefined

            let made = false
            let missed = false
            for (const [style, isImportant] of [
                [plain, false],
                [important, true],
            ] as const) {
                const result = toMessageRules(style, asks, context, toProps)
                missed ||= result.missed
                for (const part of result.rules) {
                    made = true
                    found.push({
                        important: isImportant,
                        specificity: rule.specificity,
                        order: rule.order,
                        rule: part,
                    })
                }
            }
            if (missed || !made) messages++
            continue
        }

        const compounds = toPhoenixSelector(rule.selector)
        if (!compounds) {
            leftOut++
            continue
        }

        let made = false
        for (const [style, isImportant] of [
            [plain, false],
            [important, true],
        ] as const) {
            if (!Object.keys(style).length) continue
            const props = toProps(resolveStyle(style, context))
            if (isEmpty(props)) continue

            made = true
            found.push({
                important: isImportant,
                specificity: rule.specificity,
                order: rule.order,
                rule: { compounds, ...props },
            })
        }
        // A rule whose properties Phoenix has no props for
        if (!made) leftOut++
    }

    found.sort(
        (a, b) =>
            Number(a.important) - Number(b.important) ||
            a.specificity - b.specificity ||
            a.order - b.order,
    )

    return { rules: found.map(entry => entry.rule), leftOut, messages }
}

/** What the rules do on Phoenix's screens now, as the app tells it. */
export interface PhoenixStylesState {
    /** Whether rules can show there in this run */
    on: boolean
    /** Rules that the screens follow */
    rules: number
    /** Views with a style */
    views: number
    /** Whether a message on screen waits for the app to learn who wrote it */
    waiting: boolean
    /** Whether the app keeps the rules off, as Phoenix closed by a crash while they were new */
    off: boolean
}

export interface PhoenixStylesStatus {
    /** Rules that went to the app */
    rules: number
    /** Rules that the app took. Nothing before it answered. */
    taken?: number
    leftOut: number
    messages: number
    /** Whether the app refused the rules or didn't answer */
    failed: boolean
    /** From the last {@link askPhoenixStyles} */
    state?: PhoenixStylesState
}

/** A name that Discord's code gave a view of Phoenix. `#` stands for a long number in it, such as an ID. */
export interface PhoenixViewName {
    name: string
    /** The kind of the first view with the name, such as `view` or `text` */
    kind: string
}

/** The layer under the bundle sets this in Phoenix, and nothing sets it in the other client. */
function getToProps(): ToPhoenixProps | undefined {
    const toProps = (globalThis as { __DUSKCORD_PHOENIX_STYLE__?: unknown })
        .__DUSKCORD_PHOENIX_STYLE__
    return typeof toProps === 'function'
        ? (toProps as ToPhoenixProps)
        : undefined
}

/** Whether the bundle runs in Discord's Phoenix client, where rules go to the app. */
export const isPhoenix = () => getToProps() !== undefined

let status: PhoenixStylesStatus | undefined
let state: PhoenixStylesState | undefined
let sent: string | undefined

export const getPhoenixStylesStatus = (): PhoenixStylesStatus | undefined =>
    status && state ? { ...status, state } : status

/** Asks the app what the rules do on Phoenix's screens now, for the status. Does nothing in the other client. */
export async function askPhoenixStyles(): Promise<void> {
    if (!isPhoenix()) return
    try {
        state = await callNativeMethod('duskcord.phoenix.styles.state', [])
    } catch {
        state = undefined
    }
}

/**
 * Returns the names of the views that Phoenix drew since the app started, in the order of the alphabet. None in the
 * other client, and none if the app can't tell.
 */
export async function getPhoenixViewNames(): Promise<PhoenixViewName[]> {
    if (!isPhoenix()) return []
    try {
        return await callNativeMethod('duskcord.phoenix.styles.names', [])
    } catch {
        return []
    }
}

/**
 * Sends the rules to the app, which shows them on Phoenix's screens. Does nothing in the other client, and nothing
 * for rules that the app already has.
 */
export function showPhoenixStyles(
    rules: readonly CompiledRule[],
    context: ResolveContext,
) {
    const toProps = getToProps()
    if (!toProps) return

    let made: PhoenixRules
    try {
        made = toPhoenixRules(rules, context, toProps)
    } catch (e) {
        console.error('Failed to make the rules for Phoenix', e)
        return
    }

    const text = JSON.stringify(made.rules)
    const counts = {
        rules: made.rules.length,
        leftOut: made.leftOut,
        messages: made.messages,
    }
    if (text === sent) {
        if (status) status = { ...status, ...counts }
        return
    }
    sent = text

    const current: PhoenixStylesStatus = { ...counts, failed: false }
    status = current
    callNativeMethod('duskcord.phoenix.styles.set', [{ rules: made.rules }])
        .then(taken => {
            if (status !== current) return
            status =
                typeof taken === 'number'
                    ? { ...current, taken }
                    : { ...current, failed: true }
        })
        .catch(e => {
            console.error('Failed to send the rules for Phoenix', e)
            if (status === current) status = { ...current, failed: true }
            // The next change sends them again
            if (sent === text) sent = undefined
        })
}

/** For tests: forgets what was sent. */
export function resetPhoenixStyles() {
    status = undefined
    state = undefined
    sent = undefined
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        /** Answers how many of the rules the app took. Only Discord's Phoenix client has it. */
        'duskcord.phoenix.styles.set': [
            [styles: { rules: PhoenixRule[] }],
            number | null,
        ]
        'duskcord.phoenix.styles.state': [[], PhoenixStylesState]
        'duskcord.phoenix.styles.names': [[], PhoenixViewName[]]
    }
}
