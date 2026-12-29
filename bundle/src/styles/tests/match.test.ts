import { describe, expect, test } from 'vitest'
import {
    cascade,
    indexRules,
    Matcher,
    MaxHostSteps,
    MaxMaskDepth,
    MaxMatchSteps,
    matchAttribute,
    matchHost,
} from '../match'
import { compileSheet } from '../sheet/compile'
import type { StyleTree } from '../match'
import type { AttributePart, Compound } from '../sheet/parse'

/** A tree of plain elements for the matcher. */
interface Node {
    kind: 'host' | 'component' | 'skip' | 'boundary'
    names: string[]
    props: Record<string, unknown>
    parent: Node | null
    excluded?: boolean
}

const tree: StyleTree<Node> = {
    parent: node => node.parent,
    kind: node => node.kind,
    names: node => node.names,
    prop: (node, path) =>
        path.reduce<unknown>(
            (value, key) =>
                value && typeof value === 'object'
                    ? (value as Record<string, unknown>)[key]
                    : undefined,
            node.props,
        ),
    isExcluded: node => {
        // A bound, as one test gives a tree that loops
        let at: Node | null = node
        for (let steps = 0; at && steps < 50_000; steps++) {
            if (at.excluded) return true
            at = at.parent
        }
        return false
    },
}

/** Builds a chain from the root down. Returns the nodes by name. */
function chain(...items: [Node['kind'], string, Record<string, unknown>?][]) {
    const nodes: Node[] = []
    let parent: Node | null = {
        kind: 'boundary',
        names: [],
        props: {},
        parent: null,
    }
    for (const [kind, name, props = {}] of items) {
        const node: Node = { kind, names: name ? [name] : [], props, parent }
        nodes.push(node)
        parent = node
    }
    return nodes
}

const rulesOf = (sheet: string) => compileSheet(sheet).rules

function matched(sheet: string, host: Node, userId?: string) {
    const index = indexRules(rulesOf(sheet))
    return matchHost(new Matcher(tree, { userId }), index, host).rules.map(
        rule => rule.selector.text,
    )
}

describe('matchHost', () => {
    test('a component as subject styles its outermost host only', () => {
        const [, card, outer, inner] = chain(
            ['host', 'View'],
            ['component', 'Card'],
            ['host', 'View'],
            ['host', 'View'],
        )
        expect(matched('Card { opacity: 1 }', outer!)).toStrictEqual(['Card'])
        expect(matched('Card { opacity: 1 }', inner!)).toStrictEqual([])
        expect(card).toBeDefined()
    })

    test('wrappers of the same component count once', () => {
        const [, , , host] = chain(
            ['component', 'Row'],
            ['component', 'Card'],
            ['component', 'Card'],
            ['host', 'View'],
        )
        expect(matched('Row > Card { opacity: 1 }', host!)).toStrictEqual([
            'Row > Card',
        ])
    })

    test('a wrapper of the same component is one subject with it', () => {
        const [, inner, host] = chain(
            ['component', 'Card'],
            ['component', 'Card'],
            ['host', 'View'],
        )
        const subjects = new Matcher(tree, {}).subjectsOf(host!)
        expect(subjects).toHaveLength(2)
        expect(subjects[1]).toBe(inner)
    })

    test('a pseudo-class that parts lack matches nothing', () => {
        const [host] = chain(['host', 'View'])
        const at = { line: 1, column: 1 }
        const compound: Compound = {
            type: 'View',
            universal: false,
            parts: [{ kind: 'pseudo', name: 'self', at }],
            at,
        }
        expect(new Matcher(tree, {}).matchCompound(compound, host!)).toBe(false)
    })

    test('parts that only React needs are skipped', () => {
        const [, , host] = chain(
            ['component', 'Row'],
            ['skip', ''],
            ['host', 'Text'],
        )
        expect(matched('Row > Text { opacity: 1 }', host!)).toStrictEqual([
            'Row > Text',
        ])
    })

    test('descendant and child combinators, with backtracking', () => {
        const [, , , , host] = chain(
            ['component', 'A'],
            ['component', 'B'],
            ['component', 'A'],
            ['component', 'C'],
            ['host', 'View'],
        )
        expect(matched('A > C View { opacity: 1 }', host!)).toStrictEqual([
            'A > C View',
        ])
        expect(matched('B > A > C { opacity: 1 }', host!)).toStrictEqual([
            'B > A > C',
        ])
        expect(matched('B > C { opacity: 1 }', host!)).toStrictEqual([])
        expect(matched('A B A C View { opacity: 1 }', host!)).toStrictEqual([
            'A B A C View',
        ])
        expect(matched('C A View { opacity: 1 }', host!)).toStrictEqual([])
    })

    test('the boundary ends every walk', () => {
        const [, host] = chain(['component', 'A'], ['host', 'View'])
        host!.parent!.parent = {
            kind: 'boundary',
            names: ['Outer'],
            props: {},
            parent: null,
        }
        expect(matched('Outer View { opacity: 1 }', host!)).toStrictEqual([])
    })

    test('universal selectors, `:not` and attributes', () => {
        const [, host] = chain(
            ['component', 'Card', { user: { id: '42' }, kind: 'big wide' }],
            ['host', 'View', { testID: 'Avatar' }],
        )
        expect(matched('* { opacity: 1 }', host!)).toStrictEqual(['*'])
        expect(
            matched('Card[user.id=@me] { opacity: 1 }', host!, '42'),
        ).toStrictEqual(['Card[user.id=@me]'])
        expect(
            matched('Card[user.id=@me] { opacity: 1 }', host!),
        ).toStrictEqual([])
        expect(matched('Card[kind~=wide] { opacity: 1 }', host!)).toStrictEqual(
            ['Card[kind~="wide"]'],
        )
        expect(
            matched('View[testID^=av i] { opacity: 1 }', host!),
        ).toStrictEqual(['View[testID^="av" i]'])
        expect(
            matched('View:not([testID]) { opacity: 1 }', host!),
        ).toStrictEqual([])
        expect(
            matched('View:not(Text, [x]) { opacity: 1 }', host!),
        ).toStrictEqual(['View:not(Text, [x])'])
    })

    test('rules in the order of the cascade, and whether one reads props', () => {
        const [host] = chain(['host', 'View', { a: 1 }])
        const index = indexRules(
            rulesOf(
                'View[a] { opacity: 1 } View { opacity: 0 } * { opacity: 0 }',
            ),
        )
        const result = matchHost(new Matcher(tree, {}), index, host!)
        expect(result.rules.map(rule => rule.selector.text)).toStrictEqual([
            '*',
            'View',
            'View[a]',
        ])
        expect(result.dynamic).toBe(true)
    })

    test('a rule that reads props counts even when it does not match', () => {
        const [host] = chain(['host', 'View'])
        const index = indexRules(rulesOf('View[a] { opacity: 1 }'))
        expect(matchHost(new Matcher(tree, {}), index, host!)).toStrictEqual({
            rules: [],
            dynamic: true,
            watch: false,
            truncated: false,
        })
    })

    test('excluded parts get no rules', () => {
        const [card, host] = chain(['component', 'Card'], ['host', 'View'])
        card!.excluded = true
        expect(matched('View { opacity: 1 }', host!)).toStrictEqual([])
    })

    test('deep trees stop the walk', () => {
        const items: [Node['kind'], string][] = Array.from(
            { length: MaxMatchSteps + 10 },
            () => ['component', 'X'],
        )
        items.unshift(['component', 'Top'])
        items.push(['host', 'View'])
        const nodes = chain(...items)
        const host = nodes[nodes.length - 1]!
        expect(matched('Top View { opacity: 1 }', host)).toStrictEqual([])

        const index = indexRules(rulesOf('Top View { opacity: 1 }'))
        expect(matchHost(new Matcher(tree, {}), index, host).truncated).toBe(
            true,
        )
    })
})

/** A chain of `depth` components named X below a component named Top, with a host at the bottom. */
function deepChain(depth: number) {
    const items: [Node['kind'], string][] = Array.from(
        { length: depth },
        () => ['component', 'X'],
    )
    items.unshift(['component', 'Top'])
    items.push(['host', 'View'])
    return chain(...items)
}

/** The test tree, counting how often it is asked for a parent. */
function countingTree() {
    const counts = { parents: 0 }
    const counted: StyleTree<Node> = {
        ...tree,
        parent: node => {
            counts.parents++
            return node.parent
        },
    }
    return { counts, tree: counted }
}

describe('the filter of names above a part', () => {
    test('a rule that needs a name that is not above skips the walk', () => {
        const nodes = deepChain(5000)
        // Two parts in a native part, which ends the walk for their subjects
        const container = nodes[nodes.length - 1]!
        const host: Node = {
            kind: 'host',
            names: ['View'],
            props: {},
            parent: container,
        }
        const other: Node = { ...host }
        const { counts, tree: counted } = countingTree()
        const index = indexRules(rulesOf('Missing View { opacity: 1 }'))
        const matcher = new Matcher(counted, {})

        expect(matchHost(matcher, index, host)).toMatchObject({
            rules: [],
            truncated: false,
        })
        // Once for the names above, which then stay known
        const first = counts.parents
        expect(first).toBeLessThan(5100)

        counts.parents = 0
        expect(matchHost(matcher, index, other).rules).toStrictEqual([])
        expect(counts.parents).toBeLessThan(10)
    })

    test('a path too deep for names is walked for them once', () => {
        const nodes = deepChain(MaxMaskDepth + 10)
        const container = nodes[nodes.length - 1]!
        const host: Node = {
            kind: 'host',
            names: ['View'],
            props: {},
            parent: container,
        }
        const other: Node = { ...host }
        const { counts, tree: counted } = countingTree()
        const index = indexRules(rulesOf('Missing View { opacity: 1 }'))
        const matcher = new Matcher(counted, {})

        matchHost(matcher, index, host)
        const first = counts.parents
        counts.parents = 0
        matchHost(matcher, index, other)
        // The second part walks only for its rule, as the path above is known to be too deep
        expect(first - counts.parents).toBeGreaterThan(MaxMaskDepth / 2)
    })

    test('a name far above still matches', () => {
        const nodes = deepChain(5000)
        expect(
            matched('Top View { opacity: 1 }', nodes[nodes.length - 1]!),
        ).toStrictEqual(['Top View'])
    })

    test('inner walks stop where a name is missing above', () => {
        const items: [Node['kind'], string][] = []
        for (let at = 0; at < 300; at++)
            items.push(['component', 'B'], ['component', 'X'])
        items.push(['component', 'A'], ['host', 'View'])
        const nodes = chain(...items)

        expect(
            matchHost(
                new Matcher(tree, {}),
                indexRules(rulesOf('A B View { opacity: 1 }')),
                nodes[nodes.length - 1]!,
            ),
        ).toMatchObject({ rules: [], truncated: false })
    })

    test('a tree that loops ends the walk', () => {
        const loop: Node = {
            kind: 'component',
            names: ['X'],
            props: {},
            parent: null,
        }
        loop.parent = loop
        const host: Node = {
            kind: 'host',
            names: ['View'],
            props: {},
            parent: loop,
        }

        expect(
            matchHost(
                new Matcher(tree, {}),
                indexRules(rulesOf('Top View { opacity: 1 }')),
                host,
            ),
        ).toMatchObject({ rules: [], truncated: true })
    })

    test('names inside :not() need nothing above', () => {
        const [, host] = chain(['component', 'Row'], ['host', 'View'])
        expect(matched(':not(Card) View { opacity: 1 }', host!)).toStrictEqual([
            ':not(Card) View',
        ])
        expect(matched(':not(Row) View { opacity: 1 }', host!)).toStrictEqual(
            [],
        )
    })

    test('names past the bits of the filter share them, and still match', () => {
        const names = Array.from({ length: 40 }, (_, at) => `N${at}`)
        const nodes = chain(
            ...names.map(name => ['component', name] as [Node['kind'], string]),
            ['host', 'View'],
        )
        const host = nodes[nodes.length - 1]!
        const sheet = names.map(name => `${name} View { opacity: 1 }`).join(' ')
        expect(matched(sheet, host)).toHaveLength(names.length)
        expect(
            matched(`Missing View { opacity: 1 } ${sheet}`, host),
        ).toHaveLength(names.length)
    })
})

describe('steps of matching', () => {
    test('each rule has its own steps', () => {
        const nodes = deepChain(Math.floor(MaxMatchSteps * 0.75))
        const index = indexRules(
            rulesOf('Top View { opacity: 1 } Top View { width: 1 }'),
        )
        const result = matchHost(
            new Matcher(tree, {}),
            index,
            nodes[nodes.length - 1]!,
        )
        expect(result.rules).toHaveLength(2)
        expect(result.truncated).toBe(false)
    })

    test('all rules of a part share a larger count, and running out is told', () => {
        const depth = Math.floor(MaxMatchSteps * 0.75)
        const nodes = deepChain(depth)
        const count = Math.ceil(MaxHostSteps / depth) + 3
        const sheet = Array.from(
            { length: count },
            (_, at) => `Top View { width: ${at} }`,
        ).join(' ')
        const result = matchHost(
            new Matcher(tree, {}),
            indexRules(rulesOf(sheet)),
            nodes[nodes.length - 1]!,
        )
        expect(result.truncated).toBe(true)
        expect(result.rules.length).toBeLessThan(count)
        expect(result.rules.length).toBeGreaterThan(0)
    })
})

describe('parts to watch', () => {
    const watchOf = (sheet: string, host: Node) =>
        matchHost(new Matcher(tree, {}), indexRules(rulesOf(sheet)), host).watch

    test('rules that read props of other nodes', () => {
        const [, host] = chain(
            ['component', 'Card', { selected: true }],
            ['host', 'View', { a: 1 }],
        )
        expect(watchOf('Card[selected] View { opacity: 1 }', host!)).toBe(true)
        expect(watchOf('[selected] { opacity: 1 }', host!)).toBe(true)
    })

    test('not rules that need a name that is missing above', () => {
        const [, host] = chain(
            ['component', 'Card', { selected: true }],
            ['host', 'View'],
        )
        expect(
            watchOf('Missing Card[selected] View { opacity: 1 }', host!),
        ).toBe(false)
    })

    test('not rules that read only the part itself, or nothing', () => {
        const [, host] = chain(
            ['component', 'Card', { selected: true }],
            ['host', 'View', { a: 1 }],
        )
        expect(watchOf('View[a] { opacity: 1 }', host!)).toBe(false)
        expect(watchOf('Card View { opacity: 1 }', host!)).toBe(false)
        // The part's own name rules the other one out first
        expect(watchOf('Text[a] { opacity: 1 }', host!)).toBe(false)
    })

    test('excluded parts need no checks at all', () => {
        const [card, host] = chain(
            ['component', 'Card', { selected: true }],
            ['host', 'View', { a: 1 }],
        )
        card!.excluded = true
        expect(
            matchHost(
                new Matcher(tree, {}),
                indexRules(rulesOf('Card[selected] View { opacity: 1 }')),
                host!,
            ),
        ).toStrictEqual({
            rules: [],
            dynamic: false,
            watch: false,
            truncated: false,
        })
    })
})

describe('cascade', () => {
    test('specificity, then order, with `!important` on top', () => {
        const rules = rulesOf(
            'View { opacity: 0.1 !important; width: 1 } View[a] { opacity: 0.2; width: 2 } View { width: 3 }',
        )
        expect(cascade(rules)).toStrictEqual({ opacity: 0.1, width: 2 })
    })
})

describe('matchAttribute', () => {
    const part = (
        operator?: AttributePart['operator'],
        text?: string,
        ignoreCase = false,
    ) =>
        ({
            kind: 'attribute',
            path: ['x'],
            operator,
            value: text === undefined ? undefined : { kind: 'text', text },
            ignoreCase,
        }) as AttributePart

    test('existence', () => {
        expect(matchAttribute(part(), 0, {})).toBe(true)
        expect(matchAttribute(part(), '', {})).toBe(true)
        expect(matchAttribute(part(), false, {})).toBe(false)
        expect(matchAttribute(part(), null, {})).toBe(false)
        expect(matchAttribute(part(), undefined, {})).toBe(false)
    })

    test('operators on text, numbers and lists of text', () => {
        expect(matchAttribute(part('=', '12'), 12, {})).toBe(true)
        expect(matchAttribute(part('=', 'ab'), ['a', 'b'], {})).toBe(true)
        expect(matchAttribute(part('=', 'ab'), ['a', { b: 1 }], {})).toBe(false)
        expect(matchAttribute(part('^=', 'He'), 'Hello', {})).toBe(true)
        expect(matchAttribute(part('$=', 'lo'), 'Hello', {})).toBe(true)
        expect(matchAttribute(part('*=', 'ell'), 'Hello', {})).toBe(true)
        expect(matchAttribute(part('*=', ''), 'Hello', {})).toBe(false)
        expect(matchAttribute(part('^=', ''), 'Hello', {})).toBe(false)
        expect(matchAttribute(part('$=', ''), 'Hello', {})).toBe(false)
        expect(matchAttribute(part('~=', 'b'), 'a b c', {})).toBe(true)
        expect(matchAttribute(part('~=', 'b c'), 'a b c', {})).toBe(false)
        expect(matchAttribute(part('=', 'HELLO', true), 'hello', {})).toBe(true)
        expect(
            matchAttribute(part('=', 'x'), { toString: () => 'x' }, {}),
        ).toBe(false)
    })

    test('long lists are no text, which bounds the work', () => {
        const long = Array.from({ length: 65 }, () => 'a')
        expect(matchAttribute(part('*=', 'a'), long, {})).toBe(false)
        expect(matchAttribute(part('*=', 'a'), long.slice(1), {})).toBe(true)
    })
})
