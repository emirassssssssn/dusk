import { describe, expect, test, vi } from 'vitest'
import { FiberTag } from '../fiber'
import { fiber, host, link } from './fibers'

// The tests have no `~` paths
vi.mock('~/console/text', () => import('../../console/text'))

const {
    describeLayout,
    describeProps,
    describeStyle,
    describeValue,
    flattenStyle,
    formatDetails,
    formatFrame,
    formatSize,
    getDetails,
    isSecretField,
    MaxLineLength,
    MaxProps,
} = await import('../details')

const element = (type: unknown) => ({
    $$typeof: Symbol.for('react.transitional.element'),
    type,
    props: {},
})

/** A host part as React Native keeps it, with its props and native view. */
function nativePart(name: string, props: object, nativeTag = 41) {
    return host(name, {
        memoizedProps: { old: true },
        stateNode: { node: {}, canonical: { nativeTag, currentProps: props } },
    })
}

describe('flattenStyle', () => {
    test('merges lists of styles in order, and skips holes', () => {
        expect(
            flattenStyle([
                { padding: 4, color: 'red' },
                null,
                false,
                [{ color: 'blue' }, undefined, [{ margin: 2 }]],
            ]),
        ).toEqual({ padding: 4, color: 'blue', margin: 2 })
    })

    test('gives an empty style for no style, numbers and texts', () => {
        expect(flattenStyle(undefined)).toEqual({})
        expect(flattenStyle(12)).toEqual({})
        expect(flattenStyle('flex')).toEqual({})
    })

    test('stops at lists in lists without end', () => {
        const deep: unknown[] = []
        let list = deep
        for (let index = 0; index < 100; index++) {
            const next: unknown[] = []
            list.push(next)
            list = next
        }
        list.push({ color: 'red' })
        expect(flattenStyle(deep)).toEqual({})
    })
})

describe('describeValue', () => {
    test('shows texts in quotes, cut when long', () => {
        expect(describeValue('Send')).toBe('"Send"')
        const long = describeValue('x'.repeat(MaxLineLength * 3))
        expect(long.length).toBeLessThan(MaxLineLength + 10)
    })

    test('shows elements by name', () => {
        function Avatar() {}
        expect(describeValue(element(Avatar))).toBe('<Avatar>')
        expect(describeValue(element('RCTView'))).toBe('<View>')
        expect(describeValue(element(undefined))).toBe('<Element>')
    })

    test('shows other values as the console does', () => {
        expect(describeValue(12)).toBe('12')
        expect(describeValue(null)).toBe('null')
        expect(describeValue({ a: 1 })).toBe('{ a: 1 }')
    })
})

describe('describeStyle', () => {
    test('lists the merged style by name', () => {
        expect(
            describeStyle([
                { padding: 4, backgroundColor: '#5865f2' },
                { flex: 1 },
            ]),
        ).toEqual(['backgroundColor: "#5865f2"', 'flex: 1', 'padding: 4'])
    })

    test('a getter that throws shows as a line, and the other keys stay', () => {
        const style = {
            padding: 2,
            get color() {
                throw new Error('no')
            },
            margin: 1,
        }
        expect(describeStyle(style)).toEqual([
            'color: [Getter failed]',
            'margin: 1',
            'padding: 2',
        ])
    })
})

describe('describeProps', () => {
    test('lists props in order, without the style', () => {
        expect(
            describeProps({
                accessibilityLabel: 'Send',
                style: { flex: 1 },
                disabled: false,
                onPress: function onPress() {},
            }),
        ).toEqual([
            'accessibilityLabel: "Send"',
            'disabled: false',
            expect.stringMatching(/^onPress: .*onPress/),
        ])
    })

    test('lists children, without holes and at most eight', () => {
        function Icon() {}
        expect(
            describeProps({ children: ['Hi', null, element(Icon), false] }),
        ).toEqual(['children: ["Hi", <Icon>]'])

        const many = describeProps({
            children: Array.from({ length: 12 }, (_, index) => index),
        })
        expect(many).toEqual(['children: [0, 1, 2, 3, 4, 5, 6, 7, ...]'])
    })

    test(`shows at most ${MaxProps} props, and how many more there are`, () => {
        const props = Object.fromEntries(
            Array.from({ length: MaxProps + 5 }, (_, index) => [
                `p${index}`,
                index,
            ]),
        )
        const lines = describeProps(props)
        expect(lines).toHaveLength(MaxProps + 1)
        expect(lines.at(-1)).toBe('... 5')
    })

    test('hides secrets and e-mail addresses', () => {
        const token = ['abc', 'def', 'ghi'].join('')
        const lines = describeProps({
            accessToken: token,
            label: 'someone@example.com',
            nested: { password: 'x' },
        })
        expect(lines.join('\n')).not.toContain(token)
        expect(lines).toEqual([
            'accessToken: "[hidden]"',
            'label: "[email]"',
            'nested: { password: "[hidden]" }',
        ])
    })

    test('never shows what was typed in a password or code field', () => {
        const typed = ['hun', 'ter', '2'].join('')
        for (const field of [
            { secureTextEntry: true },
            { textContentType: 'newPassword' },
            { textContentType: 'oneTimeCode' },
            { autoComplete: 'password' },
            { autoComplete: 'sms-otp' },
        ]) {
            const lines = describeProps({
                ...field,
                value: typed,
                text: typed,
                defaultValue: typed,
                placeholder: 'Password',
            })
            expect(lines.join('\n')).not.toContain(typed)
            expect(lines).toContain('value: [hidden]')
            expect(lines).toContain('placeholder: "Password"')
        }
    })

    test('shows what was typed in other fields', () => {
        expect(describeProps({ value: 'hello', autoComplete: 'off' })).toEqual([
            'value: "hello"',
            'autoComplete: "off"',
        ])
    })

    test('a getter that throws shows as a line, and broken props as none', () => {
        const props = {
            get value() {
                throw new Error('no')
            },
        }
        expect(describeProps(props)).toEqual(['value: [Getter failed]'])
        expect(describeProps(null)).toEqual([])
        expect(describeProps('text')).toEqual([])
        expect(
            describeProps(
                new Proxy(
                    {},
                    {
                        ownKeys() {
                            throw new Error('no')
                        },
                    },
                ),
            ),
        ).toEqual([])
    })
})

describe('isSecretField', () => {
    test('counts a field that can not be read as secret', () => {
        expect(
            isSecretField(
                new Proxy(
                    {},
                    {
                        get() {
                            throw new Error('no')
                        },
                    },
                ),
            ),
        ).toBe(true)
        expect(isSecretField({})).toBe(false)
    })
})

describe('getDetails', () => {
    test('reads a host part from what React Native keeps', () => {
        const part = nativePart('RCTView', {
            style: { padding: 8 },
            testID: 'composer',
        })
        const frame = { x: 1, y: 2, width: 3, height: 4 }

        expect(getDetails(part, frame)).toEqual({
            name: 'View',
            kind: 'host',
            hostType: 'RCTView',
            nativeTag: 41,
            styleFrom: undefined,
            style: ['padding: 8'],
            props: ['testID: "composer"'],
            frame,
        })
    })

    test('a component without a style shows the style of its first host part', () => {
        function Composer() {}
        const component = fiber(FiberTag.Function, Composer, {
            memoizedProps: { channelId: '1' },
        })
        link(
            component,
            nativePart('RCTView', { style: [{ flex: 1 }, { padding: 4 }] }),
        )

        const details = getDetails(component, null)
        expect(details).toMatchObject({
            name: 'Composer',
            kind: 'function',
            hostType: undefined,
            nativeTag: undefined,
            styleFrom: 'View',
            style: ['flex: 1', 'padding: 4'],
            props: ['channelId: "1"'],
        })
    })

    test('a component with a style of its own keeps it', () => {
        function Card() {}
        const component = fiber(FiberTag.Function, Card, {
            memoizedProps: { style: { margin: 2 } },
        })
        link(component, nativePart('RCTView', { style: { padding: 4 } }))

        expect(getDetails(component, null)).toMatchObject({
            styleFrom: undefined,
            style: ['margin: 2'],
        })
    })

    test('a part without a name is anonymous', () => {
        expect(
            getDetails(
                fiber(FiberTag.Function, () => {}),
                null,
            ).name,
        ).toBe('Anonymous')
    })
})

describe('frames', () => {
    const frame = { x: 12.345, y: 88, width: 320, height: 48.06 }

    test('show as text, rounded', () => {
        expect(formatFrame(frame)).toBe('x 12.3, y 88, width 320, height 48.1')
        expect(formatFrame(null)).toBe('not measured')
        expect(formatSize(frame)).toBe('320 x 48.1')
    })

    test('make the lines of the layout tab', () => {
        const details = getDetails(nativePart('RCTView', {}, 7), frame)
        expect(describeLayout(details)).toEqual([
            'x: 12.3',
            'y: 88',
            'width: 320',
            'height: 48.1',
            'native: RCTView',
            'nativeTag: 7',
        ])
        expect(describeLayout({ ...details, frame: null })).toEqual([])
    })
})

describe('formatDetails', () => {
    test('writes the details to copy', () => {
        const details = getDetails(
            nativePart('RCTView', { style: { padding: 8 }, testID: 'a' }),
            { x: 0, y: 0, width: 10, height: 20 },
        )

        expect(formatDetails(details, ['App', 'Screen', 'View'])).toBe(
            [
                'View (host, RCTView)',
                'Path: App > Screen > View',
                'Frame: x 0, y 0, width 10, height 20',
                'Native tag: 41',
                'Style:',
                '  padding: 8',
                'Props:',
                '  testID: "a"',
            ].join('\n'),
        )
    })

    test('names the module that exports the part, when it is known', () => {
        const details = getDetails(nativePart('RCTView', {}), null)
        const text = formatDetails(
            details,
            ['App'],
            'modules/chat/Composer.tsx, default',
        )
        expect(text.split('\n').slice(1, 3)).toEqual([
            'Path: App',
            'Module: modules/chat/Composer.tsx, default',
        ])
        expect(formatDetails(details, ['App'])).not.toContain('Module:')
    })

    test('shortens a long path, and says where the style is from', () => {
        function Row() {}
        const component = fiber(FiberTag.Function, Row)
        link(component, nativePart('RCTView', {}))
        const path = Array.from({ length: 20 }, (_, index) => `P${index}`)

        const text = formatDetails(getDetails(component, null), path)
        expect(text).toContain(
            'Path: P0 > P1 > P2 > ... > P8 > P9 > P10 > P11 > P12 > P13 > P14 > P15 > P16 > P17 > P18 > P19',
        )
        expect(text).toContain('Frame: not measured')
        expect(text).toContain('Style of View:\n  none\nProps:\n  none')
        expect(text).not.toContain('Native tag')
    })
})
