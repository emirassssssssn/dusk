import { createElement, createRef, useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../../host', () => import('./host'))

import { Image, TextInput } from '../components'
import { phoenix } from './host'
import { clear, draw, one, settle, tell } from './screen'

beforeEach(() => {
    vi.useFakeTimers()
    clear()
})
afterEach(() => void vi.useRealTimers())

const forced = () => one('input').props.forceValue as any

describe('a text field', () => {
    it('gets a text from outside, and none that the user typed', () => {
        function Form() {
            const [value, setValue] = useState('a')
            return createElement(TextInput, { value, onChangeText: setValue })
        }
        draw(createElement(Form))
        expect(forced()).toMatchObject({ text: 'a', start: 1, end: 1 })
        const { seq } = forced()
        tell(one('input'), 'changeText', 'ab')
        tell(one('input'), 'changeText', { text: 'abc' })
        expect(forced().seq).toBe(seq)
    })

    it('shows its value again if the owner refuses a letter', () => {
        function Digits() {
            const [value, setValue] = useState('12')
            const take = (text: string) => {
                if (/^\d*$/.test(text)) setValue(text)
            }
            return createElement(TextInput, { value, onChangeText: take })
        }
        draw(createElement(Digits))
        const { seq } = forced()
        tell(one('input'), 'changeText', '12x')
        expect(forced()).toMatchObject({ text: '12' })
        expect(forced().seq).toBeGreaterThan(seq)
    })

    it('starts with a text that it only takes once', () => {
        const again = draw(createElement(TextInput, { defaultValue: 'first' }))
        expect(forced().text).toBe('first')
        again(createElement(TextInput, { defaultValue: 'second' }))
        expect(forced().text).toBe('first')
    })

    it('takes the focus and gives it back', () => {
        const ref = createRef<any>()
        const seen: string[] = []
        draw(
            createElement(TextInput, {
                ref,
                onFocus: () => seen.push('focus'),
                onBlur: () => seen.push('blur'),
                onEndEditing: ({ nativeEvent }: any) =>
                    seen.push(`end ${nativeEvent.text}`),
            }),
        )
        const view = one('input')
        ref.current.blur()
        expect(phoenix.orders).toEqual([])

        ref.current.focus()
        expect(phoenix.orders).toEqual([['f', view.id]])
        tell(view, 'focus')
        expect(ref.current.isFocused()).toBe(true)

        tell(view, 'changeText', 'hi')
        ref.current.blur()
        expect(phoenix.orders.at(-1)).toEqual(['f', null])
        tell(view, 'blur')
        expect(ref.current.isFocused()).toBe(false)
        expect(seen).toEqual(['focus', 'end hi', 'blur'])
    })

    it('can take it when it shows', () => {
        draw(createElement(TextInput, { autoFocus: true }))
        expect(phoenix.orders).toEqual([])
        vi.advanceTimersByTime(200)
        expect(phoenix.orders).toEqual([['f', one('input').id]])
    })

    it('can be emptied and filled by its owner', async () => {
        const ref = createRef<any>()
        draw(createElement(TextInput, { ref, defaultValue: 'some text' }))
        ref.current.clear()
        await settle()
        expect(forced()).toMatchObject({ text: '', start: 0, end: 0 })
        ref.current.setNativeProps({ text: 'new' })
        await settle()
        expect(forced()).toMatchObject({ text: 'new', start: 3 })
    })

    it('tells what is selected, and selects what its owner wants', async () => {
        const ref = createRef<any>()
        const selections = vi.fn()
        const field = (selection?: object) =>
            createElement(TextInput, {
                ref,
                defaultValue: 'some text',
                selection,
                onSelectionChange: ({ nativeEvent }: any) =>
                    selections(nativeEvent.selection),
            })
        const again = draw(field())
        tell(one('input'), 'selectionChange', { start: 2, end: 4 })
        expect(selections.mock.calls).toEqual([[{ start: 2, end: 4 }]])

        // What the user selected already is not sent back
        const { seq } = forced()
        again(field({ start: 2, end: 4 }))
        expect(forced().seq).toBe(seq)
        again(field({ start: 1 }))
        expect(forced()).toMatchObject({ text: 'some text', start: 1, end: 1 })

        ref.current.setSelection(0, 4)
        await settle()
        expect(forced()).toMatchObject({ text: 'some text', start: 0, end: 4 })
    })

    it('tells what was entered', () => {
        const sent = vi.fn()
        draw(
            createElement(TextInput, {
                onSubmitEditing: ({ nativeEvent }: any) =>
                    sent(nativeEvent.text),
                returnKeyType: 'search',
                keyboardType: 'number-pad',
                secureTextEntry: true,
                editable: false,
                maxLength: 9,
            }),
        )
        const view = one('input')
        tell(view, 'changeText', '42')
        tell(view, 'submit')
        expect(sent.mock.calls).toEqual([['42']])
        expect(view.props).toMatchObject({
            returnKey: 'search',
            keyboard: 'number',
            secure: true,
            disabled: true,
            maxLength: 9,
        })
    })
})

describe('a picture', () => {
    const source = { uri: 'https://example.com/a.png', width: 20, height: 10 }

    it('tells when it is there', () => {
        const seen: unknown[] = []
        draw(
            createElement(Image, {
                source,
                blurRadius: 4,
                onLoadStart: () => seen.push('start'),
                onLoad: ({ nativeEvent }: any) => seen.push(nativeEvent.source),
                onLoadEnd: () => seen.push('end'),
            }),
        )
        const view = one('image')
        expect(view.props).toMatchObject({ blur: 4, width: 20, height: 10 })
        tell(view, 'load', { width: 640, height: 320, uri: 'x' })
        expect(seen).toEqual([
            'start',
            { uri: source.uri, width: 640, height: 320 },
            'end',
        ])
    })

    it('tells when it is not', () => {
        const failed = vi.fn()
        draw(createElement(Image, { source, onError: failed }))
        tell(one('image'), 'error', {})
        expect(failed.mock.calls[0]![0].nativeEvent.error).toBeTruthy()
    })

    it('listens to nothing otherwise', () => {
        draw(createElement(Image, { source }))
        expect(one('image').props.on).toBeUndefined()
    })
})
