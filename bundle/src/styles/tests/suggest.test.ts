import { describe, expect, test, vi } from 'vitest'
import { FiberTag } from '../../inspector/fiber'
import { fiber, host } from '../../inspector/tests/fibers'
import { compileSheet } from '../sheet/compile'
import { appendRule, suggestNameSelector, suggestSelector } from '../suggest'

vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

function MessageContent() {}
function Row() {}
function Avatar() {}
const Anonymous = (() => () => {})()

const component = (type: unknown, props: Record<string, unknown> = {}) =>
    fiber(FiberTag.Function, type, { memoizedProps: props })

describe('selectors for picked parts', () => {
    test('a component by its name', () => {
        const path = [component(Row), component(Avatar)]
        expect(suggestSelector(path, 1)).toBe('Avatar')
        expect(suggestSelector(path, 0)).toBe('Row')
    })

    test('a native part inside the nearest component', () => {
        const path = [
            component(Row),
            component(MessageContent),
            host('RCTView'),
            host('RCTText'),
        ]
        expect(suggestSelector(path, 3)).toBe('MessageContent Text')
        expect(suggestSelector(path, 2)).toBe('MessageContent View')
    })

    test('a component that only wraps the part does not name it again', () => {
        function View() {}
        function RCTView() {}
        const path = [
            component(Row),
            component(View),
            component(RCTView),
            host('RCTView'),
        ]
        expect(suggestSelector(path, 3)).toBe('Row View')
        expect(suggestSelector([component(View), host('RCTView')], 1)).toBe(
            'View',
        )
    })

    test('a native part with nothing named above it', () => {
        expect(suggestSelector([host('RCTView')], 0)).toBe('View')
        expect(suggestSelector([host('MyNativeView')], 0)).toBe('MyNativeView')
    })

    test('parts without a name that a selector can hold give way to the part above', () => {
        const connected = {
            displayName: 'Connect(Row)',
            $$typeof: Symbol.for('react.memo'),
        }
        const path = [
            component(Row),
            component(Anonymous),
            fiber(FiberTag.SimpleMemo, Avatar, { elementType: connected }),
        ]
        expect(suggestSelector(path, 2)).toBe('Row')
        expect(suggestSelector(path, 1)).toBe('Row')
        expect(suggestSelector([component(Anonymous)], 0)).toBeUndefined()
    })

    test('a component named `message`, which would start a message rule, is skipped', () => {
        function message() {}
        expect(suggestSelector([component(Row), component(message)], 1)).toBe(
            'Row',
        )
    })

    test('props that tell a part apart, best first', () => {
        const button = host('RCTView', {
            memoizedProps: {
                accessibilityLabel: 'Search',
                testID: 'search-button',
            },
        })
        expect(suggestSelector([component(Row), button], 1)).toBe(
            'Row View[testID="search-button"]',
        )

        const labeled = component(Avatar, {
            accessibilityLabel: 'Profile picture',
        })
        expect(suggestSelector([labeled], 0)).toBe(
            'Avatar[accessibilityLabel="Profile picture"]',
        )
    })

    test('no long or quoted prop values, which are text of the app', () => {
        const long = component(Avatar, { accessibilityLabel: 'x'.repeat(41) })
        const quoted = component(Avatar, {
            accessibilityLabel: 'Say "hi"',
            nativeID: 'a\nb',
        })
        const notText = component(Avatar, { testID: 5, accessibilityLabel: '' })
        expect(suggestSelector([long], 0)).toBe('Avatar')
        expect(suggestSelector([quoted], 0)).toBe('Avatar')
        expect(suggestSelector([notText], 0)).toBe('Avatar')
    })

    test('a place past the end of the path takes the last part', () => {
        expect(suggestSelector([component(Row)], 5)).toBe('Row')
        expect(suggestSelector([], 0)).toBeUndefined()
    })

    test('every suggestion is a selector that compiles', () => {
        const path = [
            component(MessageContent),
            host('RCTView', { memoizedProps: { nativeID: 'a-b_c' } }),
        ]
        const selector = suggestSelector(path, 1)!
        const { rules, errors } = compileSheet(`${selector} { margin: 4 }`)
        expect(errors).toStrictEqual([])
        expect(rules[0]!.selector.text).toBe(
            'MessageContent View[nativeID="a-b_c"]',
        )
    })
})

describe("selectors for the names of Phoenix's views", () => {
    test('a name as it is', () => {
        expect(suggestNameSelector('composer.gift')).toBe(
            '[accessibilityId="composer.gift"]',
        )
        expect(suggestNameSelector('connection-domain-0')).toBe(
            '[accessibilityId="connection-domain-0"]',
        )
    })

    test('a name with an ID takes every view of its kind', () => {
        expect(suggestNameSelector('message.content:#')).toBe(
            '[accessibilityId^="message.content:"]',
        )
        expect(suggestNameSelector('guild:#:icon')).toBe(
            '[accessibilityId^="guild:"][accessibilityId$=":icon"]',
        )
        expect(suggestNameSelector('#-menu')).toBe('[accessibilityId$="-menu"]')
        expect(suggestNameSelector('a:#:b:#')).toBe('[accessibilityId^="a:"]')
        expect(suggestNameSelector('#:role:#')).toBe(
            '[accessibilityId*=":role:"]',
        )
    })

    test('every one is a selector that compiles', () => {
        for (const name of [
            'composer.gift',
            'message.content:#',
            'guild:#:icon',
            '#:role:#',
            'you_bar_profile_button',
        ])
            expect(
                compileSheet(`${suggestNameSelector(name)} { opacity: 0.5 }`)
                    .errors,
            ).toStrictEqual([])
    })
})

describe('rules added to a sheet', () => {
    test('at the end, after a blank line', () => {
        expect(appendRule('', 'Row')).toBe('Row {\n    \n}\n')
        expect(appendRule('A { margin: 1 }\n\n\n', 'Row')).toBe(
            'A { margin: 1 }\n\nRow {\n    \n}\n',
        )
    })

    test('with a note and something in them', () => {
        expect(appendRule('A { margin: 1 }', 'Row', 'margin: 4;', 'Mine')).toBe(
            'A { margin: 1 }\n\n/* Mine */\nRow {\n    margin: 4;\n}\n',
        )
    })

    test('an empty rule compiles without problems', () => {
        expect(compileSheet(appendRule('', 'Row')).errors).toStrictEqual([])
    })
})
