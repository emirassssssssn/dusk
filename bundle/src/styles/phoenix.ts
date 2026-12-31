/**
 * The rules of the style sheets for Discord's Phoenix client.
 *
 * Phoenix draws its screens without React, so the engine of the other client finds nothing to style there. The app
 * can still set props on Phoenix's views on their way to the screen. It knows three things of a view: its kind,
 * such as `view` or `text`, the views around it, and for a part of the views the name that Discord's code gave it,
 * such as `composer.gift`. So the rules that ask for nothing else go to the app, in the order in which they win,
 * and the app finds the views. Nothing of a view comes back here.
 *
 * @see {@link file://../../../docs/phoenix.md}
 */

import { callNativeMethod } from '@duskcord/modules/native'
import { resolveStyle } from './resolve'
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

export interface PhoenixCompound {
    /** The kinds of view that pass, or `null` for all of them */
    kinds: string[] | null
    names: PhoenixNameTest[]
    not: PhoenixCompound[]
    /** Whether the compound before this one must be the view right above */
    child: boolean
}

export interface PhoenixRule extends PhoenixProps {
    compounds: PhoenixCompound[]
}

export interface PhoenixRules {
    /** In the order in which they win: a later rule wins over an earlier one */
    rules: PhoenixRule[]
    /** Rules that ask for what Phoenix doesn't have, such as a component or a prop */
    leftOut: number
    /** Message rules, which need the chat of the other client */
    messages: number
}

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
        if (rule.kind !== 'view') {
            messages++
            continue
        }

        const compounds = toPhoenixSelector(rule.selector)
        if (!compounds) {
            leftOut++
            continue
        }

        const plain: Record<string, StyleValue> = {}
        const important: Record<string, StyleValue> = {}
        for (const declaration of rule.declarations)
            (declaration.important ? important : plain)[declaration.key] =
                declaration.value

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

export interface PhoenixStylesStatus {
    /** Rules that went to the app */
    rules: number
    /** Rules that the app took. Nothing before it answered. */
    taken?: number
    leftOut: number
    messages: number
    /** Whether the app refused the rules or didn't answer */
    failed: boolean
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
let sent: string | undefined

export const getPhoenixStylesStatus = () => status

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
    sent = undefined
}

declare module '@duskcord/modules/native' {
    interface NativeMethods {
        /** Answers how many of the rules the app took. Only Discord's Phoenix client has it. */
        'duskcord.phoenix.styles.set': [
            [styles: { rules: PhoenixRule[] }],
            number | null,
        ]
    }
}
