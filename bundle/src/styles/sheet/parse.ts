/**
 * Reads the text of a style sheet into rules, close to how CSS does.
 *
 * Only the form is checked here. Whether a property or a pseudo-class exists is for the compiler, as it
 * depends on what a rule styles. Like CSS, a broken rule or declaration is left out with an error, and the
 * rest of the sheet still counts.
 */

import { tokenize } from './lexer'
import type { Position, Token } from './lexer'

export type { Position } from './lexer'

/** More than any real sheet needs. Keeps pasted text from freezing the app. */
export const MaxSheetLength = 100_000

/** Rules of one sheet, past which the rest is left out. */
export const MaxRules = 2000

/** Parts of one selector, those inside `:not()` too, which bound the cost of matching it. */
export const MaxCompounds = 12

/** Functions inside functions of one value. No property needs more than a few. */
export const MaxValueDepth = 8

export type Combinator = 'descendant' | 'child'

export type AttributeOperator = '=' | '^=' | '$=' | '*=' | '~='

export type AttributeValue =
    | { kind: 'text'; text: string }
    /** The ID of the user who is signed in, written `@me` */
    | { kind: 'me' }

export interface AttributePart {
    kind: 'attribute'
    /** Names of the keys from the props down, such as `user`, `id` */
    path: string[]
    operator?: AttributeOperator
    value?: AttributeValue
    ignoreCase: boolean
}

export interface PseudoPart {
    kind: 'pseudo'
    name: string
    /** What `:not(...)` holds */
    selectors?: Compound[]
    at: Position
}

export interface Compound {
    /** Name of a component or of a native part, without `*` */
    type?: string
    universal: boolean
    parts: (AttributePart | PseudoPart)[]
    at: Position
}

export interface Selector {
    /** From left to right */
    compounds: Compound[]
    /** The combinator before each compound but the first */
    combinators: Combinator[]
    at: Position
    /** The selector in one form, to show and compare */
    text: string
}

export type ValueNode =
    | { kind: 'ident'; value: string }
    | { kind: 'number'; value: number; unit: string; raw: string }
    | { kind: 'hash'; value: string }
    | { kind: 'string'; value: string }
    | { kind: 'function'; name: string; args: ValueNode[] }
    | { kind: 'comma' }
    | { kind: 'slash' }

export interface Declaration {
    /** In lower case */
    property: string
    value: ValueNode[]
    important: boolean
    at: Position
    /** The value as it was written, to show */
    text: string
}

export interface Rule {
    selectors: Selector[]
    declarations: Declaration[]
    at: Position
}

export type SheetErrorCode =
    | 'too-long'
    | 'too-many-rules'
    | 'unexpected'
    | 'open-block'
    | 'open-string'
    | 'open-comment'
    | 'at-rule'
    | 'no-block'
    | 'empty-selector'
    | 'bad-selector'
    | 'too-complex'
    | 'bad-attribute'
    | 'bad-declaration'
    | 'no-colon'
    | 'empty-value'
    | 'bad-value'
    | 'theme-only'
    | 'unknown-variable'
    | 'bad-condition'
    | 'too-deep'
    // From the compiler
    | 'unreadable'
    | 'unknown-property'
    | 'unknown-pseudo'
    | 'message-selector'
    | 'message-property'
    | 'view-property'

export interface SheetError {
    code: SheetErrorCode
    at: Position
    /** Words of the text that the error is about, such as the name of a property */
    args: string[]
}

export interface ParsedSheet {
    rules: Rule[]
    errors: SheetError[]
}

/**
 * Values of the settings of a theme, for the theme's own sheet. A sheet without them can't have `var()` or `@if`.
 */
export interface SheetContext {
    /** By the name of the setting, without the two dashes in front */
    variables: ReadonlyMap<string, SheetVariable>
    /**
     * Takes the rules of every `@if` block, also of one that doesn't hold, so that a check sees the problems of every
     * value of the settings. Never for a sheet that shows.
     */
    everyBranch?: boolean
}

export interface SheetVariable {
    /** What `var(--name)` stands for, as the text of a value */
    text: string
    /** What `@if --name = value` compares with */
    match: string
    /** Whether a switch is on, which `@if --name` asks. Nothing for a setting that is no switch. */
    on?: boolean
}

/** `@if` blocks inside each other, and `var()` inside the fallback of a `var()`, up to this many. */
export const MaxNesting = 4

const isSpace = (token: Token | undefined) => token?.kind === 'space'
const isDelim = (token: Token | undefined, value: string) =>
    token?.kind === 'delim' && token.value === value

/** Text of a token, to name it in an error. */
export function describeToken(token: Token): string {
    switch (token.kind) {
        case 'ident':
        case 'delim':
            return token.value
        case 'number':
            return token.raw + token.unit
        case 'hash':
            return `#${token.value}`
        case 'string':
            return JSON.stringify(token.value)
        case 'at':
            return `@${token.value}`
        case 'space':
            return ' '
        case 'open-comment':
            return '/*'
        case 'end':
            return ''
    }
}

export function parseSheet(text: string, context?: SheetContext): ParsedSheet {
    const errors: SheetError[] = []
    const rules: Rule[] = []

    if (text.length > MaxSheetLength) {
        errors.push({
            code: 'too-long',
            at: { line: 1, column: 1 },
            args: [String(MaxSheetLength)],
        })
        return { rules, errors }
    }

    const tokens = tokenize(text)
    for (const token of tokens) {
        if (token.kind === 'open-comment')
            errors.push({ code: 'open-comment', at: token.at, args: [] })
        else if (token.kind === 'string' && !token.closed)
            errors.push({ code: 'open-string', at: token.at, args: [] })
    }

    let index = 0
    /** Whether the sheet has as many rules as it takes, which ends the reading */
    let isFull = false
    const current = () => tokens[index]!

    const skipSpaces = () => {
        while (isSpace(current()) || current().kind === 'open-comment') index++
    }

    /** Skips past a block that starts at the current `{`, with blocks inside it. */
    const skipBlock = () => {
        let depth = 0
        while (current().kind !== 'end') {
            if (isDelim(current(), '{')) depth++
            else if (isDelim(current(), '}')) {
                depth--
                if (depth <= 0) {
                    index++
                    return
                }
            }
            index++
        }
    }

    /** Skips to the end of an at-rule: a `;` or a block. */
    const skipAtRule = () => {
        while (current().kind !== 'end') {
            if (isDelim(current(), ';')) {
                index++
                return
            }
            if (isDelim(current(), '{')) {
                skipBlock()
                return
            }
            index++
        }
    }

    /** Takes tokens up to a `{`, `}` or `;`, which no selector or condition holds. */
    const readHead = () => {
        const head: Token[] = []
        while (current().kind !== 'end') {
            const next = current()
            if (
                next.kind === 'delim' &&
                (next.value === '{' || next.value === '}' || next.value === ';')
            )
                break
            head.push(next)
            index++
        }
        return head
    }

    readRules(0, true)
    return { rules, errors }

    /**
     * Reads rules up to the end of the text, or inside an `@if` block up to its `}`.
     *
     * @param depth How many `@if` blocks the rules are in
     * @param keep Whether the rules count. Those of an `@if` that doesn't hold are read for their problems only.
     * @returns Whether a `}` closed the block
     */
    function readRules(depth: number, keep: boolean): boolean {
        while (!isFull) {
            skipSpaces()
            const token = current()
            if (token.kind === 'end') return false

            if (depth > 0 && isDelim(token, '}')) {
                index++
                return true
            }

            if (isDelim(token, '}') || isDelim(token, ';')) {
                errors.push({
                    code: 'unexpected',
                    at: token.at,
                    args: [describeToken(token)],
                })
                index++
                continue
            }

            if (token.kind === 'at') {
                if (token.value.toLowerCase() === 'if')
                    readIf(token, depth, keep)
                else {
                    errors.push({
                        code: 'at-rule',
                        at: token.at,
                        args: [token.value],
                    })
                    skipAtRule()
                }
                continue
            }

            // Selectors, up to the `{`. No selector holds a brace, so an open bracket can't hide the block.
            const ruleAt = token.at
            const selectorTokens = readHead()

            if (!isDelim(current(), '{')) {
                errors.push({ code: 'no-block', at: ruleAt, args: [] })
                // A `}` can close the block of an `@if` around the rule
                if (current().kind !== 'end' && !isDelim(current(), '}'))
                    index++
                else if (depth === 0 && isDelim(current(), '}')) index++
                continue
            }
            const blockAt = current().at
            index++

            const { declarations, closed } = readDeclarations()
            if (!closed)
                errors.push({ code: 'open-block', at: blockAt, args: [] })

            const selectors = parseSelectorList(selectorTokens, ruleAt, errors)
            if (!selectors || !keep) continue

            if (rules.length >= MaxRules) {
                errors.push({
                    code: 'too-many-rules',
                    at: ruleAt,
                    args: [String(MaxRules)],
                })
                isFull = true
                break
            }
            rules.push({ selectors, declarations, at: ruleAt })
        }

        return false
    }

    /** Reads `@if condition { rules }`, which only the sheet of a theme can have. */
    function readIf(at: Token, depth: number, keep: boolean) {
        index++
        const conditionTokens = readHead()

        if (!isDelim(current(), '{')) {
            errors.push({ code: 'no-block', at: at.at, args: [] })
            if (isDelim(current(), ';')) index++
            return
        }

        if (!context) {
            errors.push({ code: 'theme-only', at: at.at, args: ['@if'] })
            skipBlock()
            return
        }

        if (depth >= MaxNesting) {
            errors.push({
                code: 'too-deep',
                at: at.at,
                args: [String(MaxNesting)],
            })
            skipBlock()
            return
        }

        const holds = readCondition(conditionTokens, at.at, context, errors)
        const blockAt = current().at
        index++

        const closed = readRules(
            depth + 1,
            keep && (holds || context.everyBranch === true),
        )
        if (!closed && !isFull)
            errors.push({ code: 'open-block', at: blockAt, args: [] })
    }

    /** Reads declarations up to the `}` of the block. Like CSS, the end of the text closes a block. */
    function readDeclarations() {
        const declarations: Declaration[] = []

        while (true) {
            skipSpaces()
            const token = current()
            if (token.kind === 'end') return { declarations, closed: false }
            if (isDelim(token, '}')) {
                index++
                return { declarations, closed: true }
            }
            if (isDelim(token, ';')) {
                index++
                continue
            }

            // Up to the `;` or `}`, even in an open bracket, so one typo costs one declaration
            const parts: Token[] = []
            while (current().kind !== 'end') {
                const next = current()
                if (next.kind === 'delim') {
                    if (next.value === ';' || next.value === '}') break
                    if (next.value === '{') {
                        // A block inside a declaration is no CSS that this reads
                        errors.push({
                            code: 'unexpected',
                            at: next.at,
                            args: ['{'],
                        })
                        skipBlock()
                        parts.length = 0
                        break
                    }
                }
                parts.push(next)
                index++
            }

            if (parts.length) {
                const declaration = parseDeclaration(parts, errors, context)
                if (declaration) declarations.push(declaration)
            }
        }
    }
}

/**
 * Reads the condition of an `@if`: `--name` and `not --name` for a switch, `--name = value` and `--name != value`
 * for any setting. A condition that can't be read doesn't hold.
 */
function readCondition(
    tokens: Token[],
    at: Position,
    context: SheetContext,
    errors: SheetError[],
): boolean {
    const parts = tokens.filter(
        token => token.kind !== 'space' && token.kind !== 'open-comment',
    )
    const fail = (): false => {
        errors.push({
            code: 'bad-condition',
            at,
            args: [tokens.map(describeToken).join('').trim()],
        })
        return false
    }

    let index = 0
    const first = parts[0]
    const isNot = first?.kind === 'ident' && first.value.toLowerCase() === 'not'
    if (isNot) index++

    const name = parts[index]
    if (name?.kind !== 'ident' || !name.value.startsWith('--')) return fail()
    index++

    const variable = context.variables.get(name.value.slice(2))
    if (!variable) {
        errors.push({
            code: 'unknown-variable',
            at: name.at,
            args: [name.value],
        })
        return false
    }

    if (index === parts.length) {
        if (variable.on === undefined) return fail()
        return variable.on !== isNot
    }

    let isEqual: boolean
    if (isDelim(parts[index], '=')) {
        isEqual = true
        index++
    } else if (isDelim(parts[index], '!') && isDelim(parts[index + 1], '=')) {
        isEqual = false
        index += 2
    } else return fail()

    // `not` only goes with a switch, as `!=` says it for a comparison
    const value = parts[index]
    if (isNot || !value || index !== parts.length - 1) return fail()

    const text = matchTextOf(value)
    if (text === undefined) return fail()
    return (text === variable.match) === isEqual
}

/** The text of a value in a condition, as {@link SheetVariable.match} has it. */
function matchTextOf(token: Token): string | undefined {
    switch (token.kind) {
        case 'ident':
        case 'string':
            return token.value
        case 'number':
            return token.raw + token.unit
        case 'hash':
            return `#${token.value.toLowerCase()}`
    }
}

const isVarStart = (tokens: Token[], index: number) => {
    const token = tokens[index]
    return (
        token?.kind === 'ident' &&
        token.value.toLowerCase() === 'var' &&
        isDelim(tokens[index + 1], '(')
    )
}

/**
 * Puts the value of each `var(--name)` in its place, or its fallback, such as `var(--name, 8)`.
 *
 * The tokens of a value stay inside the declaration, so no value can end it or start another rule.
 *
 * @returns Nothing, with an error, when a value can't be found
 */
function expandVariables(
    tokens: Token[],
    context: SheetContext | undefined,
    errors: SheetError[],
    depth = 0,
): Token[] | undefined {
    if (!tokens.some((_, index) => isVarStart(tokens, index))) return tokens

    const expanded: Token[] = []
    for (let index = 0; index < tokens.length; index++) {
        const token = tokens[index]!
        if (!isVarStart(tokens, index)) {
            expanded.push(token)
            continue
        }

        if (!context) {
            errors.push({ code: 'theme-only', at: token.at, args: ['var()'] })
            return
        }

        // The `)` that closes this `var(`
        let open = 0
        let end = -1
        for (let next = index + 1; next < tokens.length; next++) {
            if (isDelim(tokens[next], '(')) open++
            else if (isDelim(tokens[next], ')') && --open === 0) {
                end = next
                break
            }
        }
        // A broken `var(` stays, and the value is wrong as it is
        if (end === -1) return tokens

        const inside = trimSpaces(tokens.slice(index + 2, end))
        const name = inside[0]
        if (name?.kind !== 'ident' || !name.value.startsWith('--'))
            return tokens

        let rest = 1
        while (isSpace(inside[rest])) rest++
        let fallback: Token[] | undefined
        if (rest < inside.length) {
            if (!isDelim(inside[rest], ',')) return tokens
            fallback = trimSpaces(inside.slice(rest + 1))
        }

        const variable = context.variables.get(name.value.slice(2))
        if (variable) expanded.push(...tokensOf(variable.text, token.at))
        else if (fallback?.length) {
            if (depth >= MaxNesting) {
                errors.push({
                    code: 'too-deep',
                    at: token.at,
                    args: [String(MaxNesting)],
                })
                return
            }
            const value = expandVariables(fallback, context, errors, depth + 1)
            if (!value) return
            expanded.push(...value)
        } else {
            errors.push({
                code: 'unknown-variable',
                at: name.at,
                args: [name.value],
            })
            return
        }

        index = end
    }

    return expanded
}

/** Tokens of the value of a setting, placed where its `var()` is, so a problem points there. */
function tokensOf(text: string, at: Position): Token[] {
    return trimSpaces(tokenize(text).filter(token => token.kind !== 'end')).map(
        token => ({ ...token, at }),
    )
}

function parseDeclaration(
    tokens: Token[],
    errors: SheetError[],
    context?: SheetContext,
): Declaration | undefined {
    let index = 0
    while (isSpace(tokens[index])) index++

    const name = tokens[index]
    if (name?.kind !== 'ident') {
        errors.push({
            code: 'bad-declaration',
            at: name?.at ?? tokens[0]!.at,
            args: [name ? describeToken(name) : ''],
        })
        return
    }
    index++
    while (isSpace(tokens[index])) index++

    if (!isDelim(tokens[index], ':')) {
        errors.push({ code: 'no-colon', at: name.at, args: [name.value] })
        return
    }
    index++

    const property = name.value.toLowerCase()
    let valueTokens = trimSpaces(tokens.slice(index))

    // `!important` at the end
    let important = false
    const last = valueTokens[valueTokens.length - 1]
    if (last?.kind === 'ident' && last.value.toLowerCase() === 'important') {
        const before = trimSpaces(valueTokens.slice(0, -1))
        if (isDelim(before[before.length - 1], '!')) {
            important = true
            valueTokens = trimSpaces(before.slice(0, -1))
        }
    }

    if (!valueTokens.length) {
        errors.push({ code: 'empty-value', at: name.at, args: [property] })
        return
    }

    const text = valueTokens.map(describeToken).join('').trim()
    const expanded = expandVariables(valueTokens, context, errors)
    if (!expanded) return

    const value = readValue(expanded)
    if (!value) {
        errors.push({
            code: 'bad-value',
            at: valueTokens[0]!.at,
            args: [property, text],
        })
        return
    }

    return { property, value, important, at: name.at, text }
}

function trimSpaces(tokens: Token[]): Token[] {
    let start = 0
    let end = tokens.length
    while (start < end && isSpace(tokens[start])) start++
    while (end > start && isSpace(tokens[end - 1])) end--
    return tokens.slice(start, end)
}

/** Turns tokens of a value into nodes, with the arguments of each function inside it. */
function readValue(tokens: Token[]): ValueNode[] | undefined {
    let index = 0

    const readList = (closing?: string, depth = 0): ValueNode[] | undefined => {
        const nodes: ValueNode[] = []

        while (index < tokens.length) {
            const token = tokens[index]!

            if (token.kind === 'space') {
                index++
                continue
            }
            if (closing && isDelim(token, closing)) return nodes

            switch (token.kind) {
                case 'ident': {
                    index++
                    if (isDelim(tokens[index], '(')) {
                        if (depth >= MaxValueDepth) return
                        index++
                        const args = readList(')', depth + 1)
                        if (!args || !isDelim(tokens[index], ')')) return
                        index++
                        nodes.push({
                            kind: 'function',
                            name: token.value.toLowerCase(),
                            args,
                        })
                    } else nodes.push({ kind: 'ident', value: token.value })
                    continue
                }
                case 'number':
                    nodes.push({
                        kind: 'number',
                        value: token.value,
                        unit: token.unit,
                        raw: token.raw,
                    })
                    break
                case 'hash':
                    nodes.push({ kind: 'hash', value: token.value })
                    break
                case 'string':
                    if (!token.closed) return
                    nodes.push({ kind: 'string', value: token.value })
                    break
                case 'delim':
                    if (token.value === ',') nodes.push({ kind: 'comma' })
                    else if (token.value === '/') nodes.push({ kind: 'slash' })
                    else return
                    break
                default:
                    return
            }
            index++
        }

        return closing ? undefined : nodes
    }

    const nodes = readList()
    return nodes?.length ? nodes : undefined
}

/** Reads the text of one value, such as a color that the theme gives. */
export function parseValue(text: string): ValueNode[] | undefined {
    if (text.length > 1000) return
    const tokens = tokenize(text).filter(token => token.kind !== 'end')
    return readValue(trimSpaces(tokens))
}

/// SELECTORS

/**
 * Reads the selectors of a rule, split by commas. Returns `undefined` with an error when one of them is broken,
 * as CSS drops the whole rule then.
 */
export function parseSelectorList(
    tokens: Token[],
    at: Position,
    errors: SheetError[],
): Selector[] | undefined {
    const groups: Token[][] = [[]]
    let depth = 0
    for (const token of tokens) {
        if (token.kind === 'delim') {
            if (token.value === '(' || token.value === '[') depth++
            else if (token.value === ')' || token.value === ']') depth--
            else if (token.value === ',' && depth === 0) {
                groups.push([])
                continue
            }
        }
        groups[groups.length - 1]!.push(token)
    }

    const selectors: Selector[] = []
    for (const group of groups) {
        const trimmed = trimSpaces(group)
        if (!trimmed.length) {
            errors.push({ code: 'empty-selector', at, args: [] })
            return
        }

        const selector = parseSelector(trimmed, errors)
        if (!selector) return
        selectors.push(selector)
    }

    return selectors
}

function parseSelector(
    tokens: Token[],
    errors: SheetError[],
): Selector | undefined {
    const compounds: Compound[] = []
    const combinators: Combinator[] = []
    let index = 0
    // Compounds read so far, those inside :not() too
    let count = 0

    const fail = (
        token: Token | undefined,
        code: SheetErrorCode = 'bad-selector',
    ) => {
        const at = token?.at ?? tokens[tokens.length - 1]!.at
        errors.push({
            code,
            at,
            args: [
                code === 'bad-selector' || code === 'bad-attribute'
                    ? token
                        ? describeToken(token)
                        : ''
                    : '',
            ],
        })
        return undefined
    }

    while (index < tokens.length) {
        // Combinator before every compound but the first
        if (compounds.length) {
            let sawSpace = false
            while (isSpace(tokens[index])) {
                sawSpace = true
                index++
            }
            if (isDelim(tokens[index], '>')) {
                index++
                while (isSpace(tokens[index])) index++
                combinators.push('child')
            } else if (sawSpace) combinators.push('descendant')
            else return fail(tokens[index])

            if (index >= tokens.length) return fail(tokens[index - 1])
        } else if (isDelim(tokens[index], '>')) return fail(tokens[index])

        const compound = readCompound()
        if (!compound) return
        compounds.push(compound)
    }

    if (!compounds.length) return fail(tokens[0])

    return {
        compounds,
        combinators,
        at: compounds[0]!.at,
        text: formatSelector(compounds, combinators),
    }

    function readCompound(): Compound | undefined {
        const start = tokens[index]
        if (!start) return fail(start)

        // Before anything else, as the count also bounds how deep :not() goes
        if (++count > MaxCompounds) {
            errors.push({
                code: 'too-complex',
                at: start.at,
                args: [String(MaxCompounds)],
            })
            return
        }

        const compound: Compound = { universal: false, parts: [], at: start.at }

        if (start.kind === 'ident' || start.kind === 'string') {
            if (start.kind === 'string' && (!start.closed || !start.value))
                return fail(start)
            compound.type = start.value
            index++
        } else if (isDelim(start, '*')) {
            compound.universal = true
            index++
        }

        while (index < tokens.length) {
            const token = tokens[index]!

            if (isDelim(token, '[')) {
                const part = readAttribute()
                if (!part) return
                compound.parts.push(part)
                continue
            }

            if (isDelim(token, ':')) {
                index++
                const name = tokens[index]
                if (name?.kind !== 'ident') return fail(name ?? token)
                index++

                const part: PseudoPart = {
                    kind: 'pseudo',
                    name: name.value.toLowerCase(),
                    at: token.at,
                }

                if (isDelim(tokens[index], '(')) {
                    index++
                    const inner: Compound[] = []
                    while (true) {
                        while (isSpace(tokens[index])) index++
                        if (isDelim(tokens[index], ')') && inner.length) break

                        const compound = readCompound()
                        if (!compound) return
                        if (
                            !compound.type &&
                            !compound.universal &&
                            !compound.parts.length
                        )
                            return fail(tokens[index])
                        inner.push(compound)

                        while (isSpace(tokens[index])) index++
                        if (isDelim(tokens[index], ',')) {
                            index++
                            continue
                        }
                        if (isDelim(tokens[index], ')')) break
                        return fail(tokens[index])
                    }
                    index++
                    part.selectors = inner
                }

                compound.parts.push(part)
                continue
            }

            break
        }

        if (!compound.type && !compound.universal && !compound.parts.length)
            return fail(tokens[index])

        // Anything glued to the compound that is no part of it
        const next = tokens[index]
        if (
            next &&
            !isSpace(next) &&
            !isDelim(next, '>') &&
            !isDelim(next, ')') &&
            !isDelim(next, ',')
        )
            return fail(next)

        return compound
    }

    function readAttribute(): AttributePart | undefined {
        const open = tokens[index]!
        index++
        while (isSpace(tokens[index])) index++

        const path: string[] = []
        while (true) {
            const name = tokens[index]
            if (name?.kind !== 'ident')
                return fail(name ?? open, 'bad-attribute')
            path.push(name.value)
            index++
            if (!isDelim(tokens[index], '.')) break
            index++
        }
        while (isSpace(tokens[index])) index++

        const part: AttributePart = {
            kind: 'attribute',
            path,
            ignoreCase: false,
        }

        const operator = tokens[index]
        if (isDelim(operator, ']')) {
            index++
            return part
        }

        if (
            operator?.kind !== 'delim' ||
            !['=', '^=', '$=', '*=', '~='].includes(operator.value)
        )
            return fail(operator ?? open, 'bad-attribute')
        part.operator = operator.value as AttributeOperator
        index++
        while (isSpace(tokens[index])) index++

        const value = tokens[index]
        switch (value?.kind) {
            case 'string':
                if (!value.closed) return fail(value, 'bad-attribute')
                part.value = { kind: 'text', text: value.value }
                break
            case 'ident':
                part.value = { kind: 'text', text: value.value }
                break
            case 'number':
                part.value = { kind: 'text', text: value.raw + value.unit }
                break
            case 'at':
                if (value.value !== 'me') return fail(value, 'bad-attribute')
                part.value = { kind: 'me' }
                break
            default:
                return fail(value ?? open, 'bad-attribute')
        }
        index++
        while (isSpace(tokens[index])) index++

        const flag = tokens[index]
        if (flag?.kind === 'ident' && flag.value.toLowerCase() === 'i') {
            part.ignoreCase = true
            index++
            while (isSpace(tokens[index])) index++
        }

        if (!isDelim(tokens[index], ']'))
            return fail(tokens[index] ?? open, 'bad-attribute')
        index++

        return part
    }
}

/// TEXT

const PlainName = /^-?[A-Za-z_$\u00a0-\uffff][A-Za-z0-9_$\-\u00a0-\uffff]*$/

const quote = (text: string) => JSON.stringify(text)

function formatCompound(compound: Compound): string {
    let text = compound.universal ? '*' : ''
    if (compound.type !== undefined)
        text += PlainName.test(compound.type)
            ? compound.type
            : quote(compound.type)

    for (const part of compound.parts) {
        if (part.kind === 'pseudo') {
            text += `:${part.name}`
            if (part.selectors)
                text += `(${part.selectors.map(formatCompound).join(', ')})`
            continue
        }

        text += `[${part.path.join('.')}`
        if (part.operator && part.value) {
            text += part.operator
            text += part.value.kind === 'me' ? '@me' : quote(part.value.text)
            if (part.ignoreCase) text += ' i'
        }
        text += ']'
    }

    return text
}

/** Writes a selector in one form, such as `Card > Text[id="a"]`. */
export function formatSelector(
    compounds: readonly Compound[],
    combinators: readonly Combinator[],
): string {
    let text = ''
    compounds.forEach((compound, index) => {
        if (index) text += combinators[index - 1] === 'child' ? ' > ' : ' '
        text += formatCompound(compound)
    })
    return text
}
