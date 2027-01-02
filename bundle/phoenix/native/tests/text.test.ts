import { Fragment, createElement as h } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('./host'))

import { Text as DesignText } from '../../discord/design/text'
import { Text, View } from '../components'
import { isOnlyText } from '../text'
import { clear, draw, one, shown, tell, texts } from './screen'

beforeEach(clear)

const red = { color: '#ff0000' }
const Red = 0xffff0000

it('knows what holds nothing but letters', () => {
    const press = () => {}
    const link = h(Text, { onPress: press }, 'the rules')
    for (const [node, wish] of [
        ['letters', true],
        [[undefined, null, false, 3, 'letters'], true],
        [h(Text, {}, 'some ', h(DesignText, {}, 'letters')), true],
        [h(View, {}, 'letters'), false],
        [h(Text, {}, 'some ', h(View)), false],
        // What the user can press is more than letters
        [link, false],
        [h(DesignText, {}, 'Read ', h(Fragment, {}, link), ' first'), false],
        [h(Text, { onLongPress: press }, 'letters'), false],
    ] as const)
        expect(isOnlyText(node)).toBe(wish)
})

describe('a text', () => {
    it('is one run of letters, also if it was put together', () => {
        draw(h(Text, {}, 3, ' files', null, false, [' in ', 'all']))
        const { props } = one('text')
        expect(props.text).toBe('3 files in all')
        expect(props.spans).toBeUndefined()

        clear()
        draw(h(Text, { style: { textTransform: 'capitalize' } }, 'ab', 'cd ef'))
        expect(one('text').props.text).toBe('Abcd Ef')
    })

    it('has parts with a look of their own', () => {
        draw(
            h(
                Text,
                { style: { color: '#ffffff', fontSize: 10 } },
                'a ',
                h(Text, { style: [red, { fontWeight: 'bold' }] }, 'b'),
                h(Text, { style: { fontSize: 15 } }, 'c'),
                h(
                    Text,
                    {
                        style: {
                            backgroundColor: '#00ff00',
                            borderRadius: 3,
                            fontStyle: 'italic',
                            textDecorationLine: 'underline line-through',
                        },
                    },
                    'd',
                ),
            ),
        )
        const { props } = one('text')
        expect(props.text).toBe('a bcd')
        expect(props.spans).toEqual([
            { text: 'a ' },
            { text: 'b', color: Red, weight: 700 },
            { text: 'c', scale: 1.5 },
            {
                text: 'd',
                bg: 0xff00ff00,
                bgRadius: 3,
                italic: true,
                underline: true,
                strike: true,
            },
        ])
    })

    it('hands the look of a part to the parts inside it', () => {
        draw(
            h(
                Text,
                {},
                h(
                    Text,
                    { style: red },
                    'a',
                    h(Text, { style: { fontWeight: '600' } }, 'b'),
                ),
            ),
        )
        expect(one('text').props.spans).toEqual([
            { text: 'a', color: Red },
            { text: 'b', color: Red, weight: 600 },
        ])
    })

    it('takes the texts of the app as parts', () => {
        draw(
            h(
                DesignText as any,
                { variant: 'text-md/medium' },
                'see ',
                h(DesignText as any, { variant: 'text-md/bold' }, 'this'),
            ),
        )
        const { props } = one('text')
        expect(props.text).toBe('see this')
        expect((props.spans as any[])[1]).toMatchObject({
            text: 'this',
            weight: 700,
        })
    })

    it('has parts that can be pressed', () => {
        const first = vi.fn()
        const second = vi.fn()
        const held = vi.fn()
        draw(
            h(
                Text,
                {},
                h(Text, { onPress: first }, 'one'),
                ' and ',
                h(Text, { onPress: second, onLongPress: held }, 'two'),
            ),
        )
        const view = one('text')
        const links = (view.props.spans as any[]).map(span => span.link)
        expect(links).toEqual(['0', undefined, '1'])

        tell(view, 'linkPress', { url: links[2] })
        expect(first).not.toHaveBeenCalled()
        expect(second).toHaveBeenCalledTimes(1)
        tell(view, 'linkLongPress', { url: links[0] })
        expect(held).not.toHaveBeenCalled()
        tell(view, 'linkLongPress', { url: links[2] })
        expect(held).toHaveBeenCalledTimes(1)
    })

    it('puts its pieces side by side around something that is not text', () => {
        draw(h(Text, { style: red }, 'a', h(View, { testID: 'icon' }), 'b'))
        expect(texts()).toEqual(['a', 'b'])
        expect(shown()[0]!.props.direction).toBe('row')
        const colors = shown()
            .filter(view => view.kind === 'text')
            .map(view => view.props.color)
        expect(colors).toEqual([Red, Red])
    })

    it('is cut where it says, and tells its size', () => {
        const sizes = vi.fn()
        draw(
            h(
                Text,
                {
                    numberOfLines: 1,
                    ellipsizeMode: 'middle',
                    allowFontScaling: false,
                    onLayout: ({ nativeEvent }: any) =>
                        sizes(nativeEvent.layout.width),
                },
                'a long text',
            ),
        )
        const view = one('text')
        expect(view.props).toMatchObject({
            maxLines: 1,
            ellipsize: 'middle',
            allowFontScaling: false,
        })
        tell(view, 'layout', { width: 73.25, height: 16 })
        expect(sizes.mock.calls).toEqual([[73.25]])
    })

    it('changes one part and keeps the view', () => {
        const again = draw(h(Text, {}, 'a', h(Text, { style: red }, 'b')))
        const { id } = one('text')
        again(h(Text, {}, 'a', h(Text, { style: red }, 'c')))
        expect(one('text').id).toBe(id)
        expect(one('text').props.text).toBe('ac')
        again(h(Text, {}, 'a'))
        expect(one('text').props).toMatchObject({ text: 'a' })
        expect(one('text').props.spans).toBeUndefined()
    })
})
