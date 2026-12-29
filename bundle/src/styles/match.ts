/**
 * Matches rules against the tree of the app, the way CSS matches selectors against elements.
 *
 * Elements are named components and native parts. Only native parts can take a style, so a rule that selects a
 * component styles the outermost native parts that it draws. The tree is read through {@link StyleTree}, which
 * keeps this file free of React and testable.
 */

import type { CompiledRule } from './sheet/compile'
import type { AttributePart, Compound, Selector } from './sheet/parse'
import type { StyleValue } from './sheet/properties'

export type ElementKind =
    /** A native part, such as a view or a text */
    | 'host'
    /** A component with a name */
    | 'component'
    /** A part of the tree that only React needs, such as a fragment */
    | 'skip'
    /** The top of a tree */
    | 'boundary'

export interface StyleTree<N> {
    parent(node: N): N | null
    kind(node: N): ElementKind
    /** Names that a type selector matches, the main one first */
    names(node: N): readonly string[]
    /** Value of the props at a path, `undefined` when there is none */
    prop(node: N, path: readonly string[]): unknown
    /** Whether styles leave a native part alone, as it sits in Duskcord's own screens or above the app */
    isExcluded(host: N): boolean
}

export interface MatchContext {
    /** ID of the user who is signed in, for `@me` */
    userId?: string
}

/** Steps through the tree that one rule may take for one part, against deep trees and costly selectors. */
export const MaxMatchSteps = 20_000

/** Steps that all rules together may take for one part. Past them, the rules left miss the part. */
export const MaxHostSteps = 200_000

/** Nodes above a part that the filter of names reads, past which it lets every rule through. */
export const MaxMaskDepth = 20_000

/** Bits of the filter of names. Names past this many share bits, which only lets more rules through. */
const MaskBits = 31

export interface RuleIndex {
    /** Rules by the name of the last compound of their selector */
    byName: Map<string, CompiledRule[]>
    /** Rules whose last compound has no name */
    any: CompiledRule[]
    size: number
    /** A bit for each name that rules look for above their subject */
    ancestorBits: Map<string, number>
    /** Bits of the names that a rule needs above its subject, for each rule that needs any */
    required: Map<CompiledRule, number>
    /** Bits of the names above each node, kept as matching reads them. A node's type never changes. */
    masks: WeakMap<object, number>
}

export function indexRules(rules: readonly CompiledRule[]): RuleIndex {
    const byName = new Map<string, CompiledRule[]>()
    const any: CompiledRule[] = []
    const ancestorBits = new Map<string, number>()
    const required = new Map<CompiledRule, number>()

    for (const rule of rules) {
        if (rule.kind !== 'view') continue

        const { compounds } = rule.selector
        const last = compounds.length - 1

        // Names inside :not() need nothing above
        let bits = 0
        for (let index = 0; index < last; index++) {
            const name = compounds[index]!.type
            if (name === undefined) continue
            let bit = ancestorBits.get(name)
            if (bit === undefined) {
                bit = 1 << (ancestorBits.size % MaskBits)
                ancestorBits.set(name, bit)
            }
            bits |= bit
        }
        if (bits) required.set(rule, bits)

        const type = compounds[last]!.type
        if (type === undefined) {
            any.push(rule)
            continue
        }

        const list = byName.get(type)
        if (list) list.push(rule)
        else byName.set(type, [rule])
    }

    return {
        byName,
        any,
        size:
            any.length +
            [...byName.values()].reduce((n, list) => n + list.length, 0),
        ancestorBits,
        required,
        masks: new WeakMap(),
    }
}

const isObject = (value: unknown): value is object =>
    (typeof value === 'object' && value !== null) || typeof value === 'function'

/** Returns text of a primitive value, or of a list of them as React joins children. */
function textOf(value: unknown): string | undefined {
    switch (typeof value) {
        case 'string':
            return value
        case 'number':
        case 'boolean':
        case 'bigint':
            return String(value)
    }

    if (Array.isArray(value) && value.length <= 64) {
        let text = ''
        for (const item of value) {
            if (typeof item === 'string' || typeof item === 'number')
                text += item
            else if (item !== null && item !== undefined && item !== false)
                return
        }
        return text
    }
}

export function matchAttribute(
    part: AttributePart,
    value: unknown,
    context: MatchContext,
): boolean {
    if (!part.operator || !part.value)
        return value !== undefined && value !== null && value !== false

    let actual = textOf(value)
    let expected = part.value.kind === 'me' ? context.userId : part.value.text
    if (actual === undefined || expected === undefined) return false

    if (part.ignoreCase) {
        actual = actual.toLowerCase()
        expected = expected.toLowerCase()
    }

    switch (part.operator) {
        case '=':
            return actual === expected
        case '^=':
            return expected !== '' && actual.startsWith(expected)
        case '$=':
            return expected !== '' && actual.endsWith(expected)
        case '*=':
            return expected !== '' && actual.includes(expected)
        case '~=':
            // Words hold no space, so a value with one matches nothing
            return expected !== '' && actual.split(/\s+/).includes(expected)
    }
}

/** Matches selectors, and counts its steps through the tree. */
export class Matcher<N> {
    steps = 0
    /** Whether matching read props of another node than the part that {@link matchHost} matches */
    readOthers = false
    /** Index whose filter of names applies, while {@link matchHost} runs */
    private filter: RuleIndex | undefined
    /** Part whose props React sends again when they change */
    private self: N | undefined

    constructor(
        readonly tree: StyleTree<N>,
        readonly context: MatchContext,
    ) {}

    /** Starts matching a part, with the filter of names of an index. */
    begin(index: RuleIndex | undefined, self: N | undefined) {
        this.filter = index
        this.self = self
        this.readOthers = false
        this.steps = 0
    }

    /**
     * Bits of the names of every node above one, for the names that rules look for above their subject. Without
     * them, no walk up from the node can find such a name.
     */
    maskAbove(node: N): number {
        const index = this.filter
        if (!index?.ancestorBits.size) return -1

        const { tree } = this
        const path: N[] = []
        let above: N | null = null
        let mask = 0

        for (let current: N | null = node; current !== null; ) {
            const known = isObject(current)
                ? index.masks.get(current)
                : undefined
            if (known !== undefined) {
                above = current
                mask = known
                break
            }

            path.push(current)
            if (path.length > MaxMaskDepth) {
                // Lets every rule through, as a walk this deep would run out of steps anyway
                for (const item of path)
                    if (isObject(item)) index.masks.set(item, -1)
                return -1
            }
            current = tree.parent(current)
        }

        // Down from the top, each node gets the bits above its parent and those of its parent
        for (let at = path.length - 1; at >= 0; at--) {
            if (above !== null) mask |= this.bitsOf(index, above)
            const item = path[at]!
            if (isObject(item)) index.masks.set(item, mask)
            above = item
        }
        return mask
    }

    private bitsOf(index: RuleIndex, node: N): number {
        let bits = 0
        for (const name of this.tree.names(node))
            bits |= index.ancestorBits.get(name) ?? 0
        return bits
    }

    /** Whether some node above one may have a name. False only when none has it. */
    private mayBeAbove(node: N, name: string): boolean {
        const bit = this.filter?.ancestorBits.get(name)
        return bit === undefined || (this.maskAbove(node) & bit) !== 0
    }

    /** The element above another one, past parts that only React needs and wrappers of the same component. */
    elementParent(element: N): N | null {
        const { tree } = this
        const name = tree.names(element)[0]
        let node = tree.parent(element)

        while (node !== null) {
            if (++this.steps > MaxMatchSteps) return null

            const kind = tree.kind(node)
            if (kind === 'boundary') return null
            if (
                kind === 'skip' ||
                (kind === 'component' && tree.names(node)[0] === name)
            ) {
                node = tree.parent(node)
                continue
            }
            return node
        }

        return null
    }

    matchCompound(compound: Compound, element: N): boolean {
        const { tree } = this
        if (
            compound.type !== undefined &&
            !tree.names(element).includes(compound.type)
        )
            return false

        for (const part of compound.parts) {
            if (part.kind === 'attribute') {
                // React copies a part when its own props change, but not when another node's do
                if (element !== this.self) this.readOthers = true
                if (
                    !matchAttribute(
                        part,
                        tree.prop(element, part.path),
                        this.context,
                    )
                )
                    return false
            } else if (part.name === 'not') {
                if (
                    part.selectors?.some(inner =>
                        this.matchCompound(inner, element),
                    )
                )
                    return false
            } else return false
        }

        return true
    }

    /** Whether a selector matches an element as its subject. */
    matchSelector(selector: Selector, subject: N): boolean {
        const { compounds } = selector
        const last = compounds.length - 1
        return (
            this.matchCompound(compounds[last]!, subject) &&
            this.matchFrom(selector, last - 1, subject)
        )
    }

    /** Matches the compounds up to `index`, from the element that matched the compound after it. */
    private matchFrom(selector: Selector, index: number, element: N): boolean {
        if (index < 0) return true

        const compound = selector.compounds[index]!
        if (selector.combinators[index] === 'child') {
            const parent = this.elementParent(element)
            return (
                parent !== null &&
                this.matchCompound(compound, parent) &&
                this.matchFrom(selector, index - 1, parent)
            )
        }

        if (
            compound.type !== undefined &&
            !this.mayBeAbove(element, compound.type)
        )
            return false

        for (
            let parent = this.elementParent(element);
            parent !== null;
            parent = this.elementParent(parent)
        )
            if (
                this.matchCompound(compound, parent) &&
                this.matchFrom(selector, index - 1, parent)
            )
                return true

        return false
    }

    /**
     * Elements that a native part stands for: itself, then each component above it up to the next native part.
     * The part is the outermost native part of each of those components.
     */
    subjectsOf(host: N): N[] {
        const { tree } = this
        const subjects = [host]
        let last = host

        for (
            let node = tree.parent(host);
            node !== null;
            node = tree.parent(node)
        ) {
            if (++this.steps > MaxMatchSteps) break

            const kind = tree.kind(node)
            if (kind === 'host' || kind === 'boundary') break
            if (kind !== 'component') continue

            // A wrapper of the same component, such as `memo` around `forwardRef`
            if (tree.names(node)[0] === tree.names(last)[0]) continue

            subjects.push(node)
            last = node
        }

        return subjects
    }
}

export interface HostMatch {
    /** Rules that apply, in the order of the cascade */
    rules: CompiledRule[]
    /** Whether a rule that reads props could apply, so the part has to be checked again when it changes */
    dynamic: boolean
    /** Whether matching read props of other nodes, which change without React copying the part */
    watch: boolean
    /** Whether matching ran out of steps, so rules may have missed the part */
    truncated: boolean
}

const NoMatch: Readonly<HostMatch> = {
    rules: [],
    dynamic: false,
    watch: false,
    truncated: false,
}

const byCascade = (a: CompiledRule, b: CompiledRule) =>
    a.specificity - b.specificity || a.order - b.order

/** Merges the declarations of matched rules as CSS does: specificity, then order, with `!important` on top. */
export function cascade(
    rules: readonly CompiledRule[],
): Record<string, StyleValue> {
    const sorted = [...rules].sort(byCascade)
    const style: Record<string, StyleValue> = {}
    const important = new Set<string>()

    for (const rule of sorted)
        for (const {
            key,
            value,
            important: isImportant,
        } of rule.declarations) {
            if (isImportant) {
                style[key] = value
                important.add(key)
            } else if (!important.has(key)) style[key] = value
        }

    return style
}

/**
 * Finds the rules that apply to a native part.
 *
 * Each rule has its own steps, so a costly one leaves the others theirs, and all of them share a larger count.
 */
export function matchHost<N>(
    matcher: Matcher<N>,
    index: RuleIndex,
    host: N,
): HostMatch {
    const { tree } = matcher
    // Such parts never take styles, so there is nothing to find or to check again
    if (!index.size || tree.isExcluded(host)) return { ...NoMatch, rules: [] }

    matcher.begin(index, host)
    const matched = new Set<CompiledRule>()
    let dynamic = false
    let truncated = false

    const subjects = matcher.subjectsOf(host)
    let total = matcher.steps

    search: for (const subject of subjects) {
        let mask: number | undefined
        const candidates: CompiledRule[][] = [index.any]
        for (const name of tree.names(subject)) {
            const rules = index.byName.get(name)
            if (rules) candidates.push(rules)
        }

        for (const rules of candidates)
            for (const rule of rules) {
                if (rule.dynamic) dynamic = true
                if (matched.has(rule)) continue

                const needed = index.required.get(rule)
                if (needed !== undefined) {
                    mask ??= matcher.maskAbove(subject)
                    if ((mask & needed) !== needed) continue
                }

                matcher.steps = 0
                if (matcher.matchSelector(rule.selector, subject))
                    matched.add(rule)
                if (matcher.steps > MaxMatchSteps) truncated = true

                total += matcher.steps
                if (total > MaxHostSteps) {
                    truncated = true
                    break search
                }
            }
    }

    const watch = matcher.readOthers
    matcher.begin(undefined, undefined)

    return { rules: [...matched].sort(byCascade), dynamic, watch, truncated }
}
