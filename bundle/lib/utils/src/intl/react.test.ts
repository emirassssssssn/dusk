import { createElement } from 'react'
import { describe, expect, test } from 'vitest'
import { fill } from './react'

describe('fill', () => {
    /** What React would show, with elements as `<type>`. */
    const shown = (parts: ReturnType<typeof fill>) =>
        parts.map(part => {
            const { children } = (part as { props: { children: unknown } })
                .props
            return typeof children === 'string'
                ? children
                : `<${(children as { type: string }).type}>`
        })

    test('puts elements at their marks', () => {
        const bold = createElement('b', null, 'Example')

        expect(shown(fill('Used by {name}.', { name: bold }))).toEqual([
            'Used by ',
            '<b>',
            '.',
        ])
        // The order of words differs between languages
        expect(shown(fill('{name} kullanıyor.', { name: bold }))).toEqual([
            '<b>',
            ' kullanıyor.',
        ])
    })

    test('takes several marks, also the same one twice', () => {
        const a = createElement('a')
        const b = createElement('b')

        expect(shown(fill('{a} and {b}, then {a}', { a, b }))).toEqual([
            '<a>',
            ' and ',
            '<b>',
            ', then ',
            '<a>',
        ])
    })

    test('takes texts as values', () => {
        expect(shown(fill('Hello {name}', { name: 'you' }))).toEqual([
            'Hello ',
            'you',
        ])
    })

    test('leaves a mark without a value as it is', () => {
        expect(shown(fill('Hello {name}', {}))).toEqual(['Hello ', '{name}'])
        expect(shown(fill('Hello {toString}', {}))).toEqual([
            'Hello ',
            '{toString}',
        ])
    })

    test('gives every part a key of its own', () => {
        const keys = fill('{a} and {b}', { a: 'x', b: 'y' }).map(
            part => (part as { key: string }).key,
        )
        expect(new Set(keys).size).toBe(3)
    })

    test('a text without marks is one part', () => {
        expect(shown(fill('Plain', {}))).toEqual(['Plain'])
        expect(fill('', {})).toEqual([])
    })
})
