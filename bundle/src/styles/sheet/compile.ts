/**
 * Turns a parsed style sheet into rules that the engine applies.
 *
 * A rule with several selectors becomes one rule per selector, as each has its own specificity. Declarations
 * that the rule's kind can't take are left out with an error, and so are selectors with unknown parts.
 */

import { MaxRules, parseSheet } from './parse'
import {
    getMessageProperties,
    getViewProperties,
    suggestProperty,
} from './properties'
import type {
    Compound,
    Declaration,
    PseudoPart,
    Selector,
    SheetContext,
    SheetError,
} from './parse'
import type { PropertySpec, StyleValue } from './properties'

/** Name that makes a rule style messages in the chat. */
export const MessageType = 'message'

/** Pseudo-classes of message rules, by what they ask. */
export const MessagePseudos = ['self', 'mentioned', 'bot'] as const
/** Keys that message rules can compare. */
export const MessageAttributes = ['author', 'channel', 'guild'] as const

export type RuleKind = 'view' | 'message'

/** Unknown properties that get a name to suggest, as many as the page shows problems. Each compares every name. */
export const MaxSuggestions = 30

export interface CompiledDeclaration {
    /** A key of React Native's style, or of {@link MessageKeys} for a message rule */
    key: string
    value: StyleValue
    important: boolean
}

export interface CompiledRule {
    kind: RuleKind
    selector: Selector
    specificity: number
    /** Place in its sheet, which breaks ties of specificity */
    order: number
    declarations: CompiledDeclaration[]
    /** Whether the rule reads props, which can change while a part stays on screen */
    dynamic: boolean
}

export interface CompiledSheet {
    rules: CompiledRule[]
    errors: SheetError[]
    /** Rules as the text has them, before they were split by selector */
    ruleCount: number
}

/** Specificity of a compound: attributes and pseudo-classes weigh more than names, as in CSS. */
function compoundSpecificity(compound: Compound): number {
    let value = compound.type !== undefined ? 1 : 0

    for (const part of compound.parts) {
        if (part.kind === 'attribute') value += 100
        else if (part.name === 'not' && part.selectors)
            // Like CSS, `:not()` weighs as much as its most specific argument
            value += Math.max(0, ...part.selectors.map(compoundSpecificity))
        else value += 100
    }

    return value
}

export function getSpecificity(selector: Selector): number {
    return selector.compounds.reduce(
        (total, compound) => total + compoundSpecificity(compound),
        0,
    )
}

const hasAttributes = (compound: Compound): boolean =>
    compound.parts.some(
        part =>
            part.kind === 'attribute' ||
            (part.kind === 'pseudo' && part.selectors?.some(hasAttributes)),
    )

/** Checks the parts of a message rule. Returns the first part that a message rule can't have. */
function findMessageProblem(selector: Selector): SheetError | undefined {
    const problem = (at = selector.at): SheetError => ({
        code: 'message-selector',
        at,
        args: [selector.text],
    })

    if (selector.compounds.length !== 1) return problem()

    const check = (
        compound: Compound,
        inside: boolean,
    ): SheetError | undefined => {
        if (compound.universal) return problem(compound.at)
        if (
            compound.type !== undefined &&
            (inside || compound.type !== MessageType)
        )
            return problem(compound.at)

        for (const part of compound.parts) {
            if (part.kind === 'attribute') {
                if (
                    part.path.length !== 1 ||
                    !MessageAttributes.includes(part.path[0] as never)
                )
                    return problem(compound.at)
                continue
            }

            if (part.name === 'not') {
                if (!part.selectors) return unknownPseudo(part)
                for (const inner of part.selectors) {
                    const found = check(inner, true)
                    if (found) return found
                }
                continue
            }

            if (!MessagePseudos.includes(part.name as never) || part.selectors)
                return unknownPseudo(part)
        }
    }

    return check(selector.compounds[0]!, false)
}

function unknownPseudo(part: PseudoPart): SheetError {
    return { code: 'unknown-pseudo', at: part.at, args: [part.name] }
}

/** Checks the parts of a rule for parts of the app. */
function findViewProblem(selector: Selector): SheetError | undefined {
    const check = (compound: Compound): SheetError | undefined => {
        if (compound.type === MessageType)
            return {
                code: 'message-selector',
                at: compound.at,
                args: [selector.text],
            }

        for (const part of compound.parts) {
            if (part.kind !== 'pseudo') continue
            if (part.name !== 'not' || !part.selectors)
                return unknownPseudo(part)
            for (const inner of part.selectors) {
                const found = check(inner)
                if (found) return found
            }
        }
    }

    for (const compound of selector.compounds) {
        const found = check(compound)
        if (found) return found
    }
}

const isMessageSelector = (selector: Selector) =>
    selector.compounds.some(compound => compound.type === MessageType)

function compileDeclarations(
    declarations: readonly Declaration[],
    kind: RuleKind,
    errors: SheetError[],
    budget: { suggestions: number },
): CompiledDeclaration[] {
    const table =
        kind === 'message' ? getMessageProperties() : getViewProperties()
    const other =
        kind === 'message' ? getViewProperties() : getMessageProperties()
    const compiled: CompiledDeclaration[] = []

    for (const declaration of declarations) {
        const spec: PropertySpec | undefined = table[declaration.property]

        if (!spec) {
            if (other[declaration.property])
                errors.push({
                    code:
                        kind === 'message'
                            ? 'message-property'
                            : 'view-property',
                    at: declaration.at,
                    args: [declaration.property],
                })
            else {
                const suggestion =
                    budget.suggestions-- > 0
                        ? suggestProperty(declaration.property, table)
                        : undefined
                errors.push({
                    code: 'unknown-property',
                    at: declaration.at,
                    args: suggestion
                        ? [declaration.property, suggestion]
                        : [declaration.property],
                })
            }
            continue
        }

        const values = spec.read(declaration.value)
        if (!values) {
            errors.push({
                code: 'bad-value',
                at: declaration.at,
                args: [declaration.property, declaration.text],
            })
            continue
        }

        for (const [key, value] of Object.entries(values))
            compiled.push({ key, value, important: declaration.important })
    }

    return compiled
}

/**
 * Parses and compiles the text of a style sheet. Never throws: a sheet that breaks the reader has no rules.
 *
 * @param context The values of a theme's settings, for the theme's own sheet
 */
export function compileSheet(
    text: string,
    context?: SheetContext,
): CompiledSheet {
    try {
        return compileText(text, context)
    } catch (e) {
        console.error('Failed to read the styles', e)
        return {
            rules: [],
            errors: [
                { code: 'unreadable', at: { line: 1, column: 1 }, args: [] },
            ],
            ruleCount: 0,
        }
    }
}

function compileText(text: string, context?: SheetContext): CompiledSheet {
    const { rules, errors } = parseSheet(text, context)
    const compiled: CompiledRule[] = []
    const budget = { suggestions: MaxSuggestions }

    sheet: for (const rule of rules) {
        const viewSelectors: Selector[] = []
        const messageSelectors: Selector[] = []

        for (const selector of rule.selectors) {
            const isMessage = isMessageSelector(selector)
            const problem = isMessage
                ? findMessageProblem(selector)
                : findViewProblem(selector)
            if (problem) errors.push(problem)
            else if (isMessage) messageSelectors.push(selector)
            else viewSelectors.push(selector)
        }

        // Each kind checks the declarations against its own properties
        const kinds: [RuleKind, Selector[]][] = [
            ['view', viewSelectors],
            ['message', messageSelectors],
        ]
        for (const [kind, selectors] of kinds) {
            if (!selectors.length) continue

            const declarations = compileDeclarations(
                rule.declarations,
                kind,
                errors,
                budget,
            )
            if (!declarations.length) continue

            for (const selector of selectors) {
                // Each selector is a rule of its own, which the engine matches
                if (compiled.length >= MaxRules) {
                    if (!errors.some(error => error.code === 'too-many-rules'))
                        errors.push({
                            code: 'too-many-rules',
                            at: selector.at,
                            args: [String(MaxRules)],
                        })
                    break sheet
                }

                compiled.push({
                    kind,
                    selector,
                    specificity: getSpecificity(selector),
                    order: compiled.length,
                    declarations,
                    dynamic:
                        kind === 'view' &&
                        selector.compounds.some(hasAttributes),
                })
            }
        }
    }

    errors.sort((a, b) => a.at.line - b.at.line || a.at.column - b.at.column)

    return { rules: compiled, errors, ruleCount: rules.length }
}
