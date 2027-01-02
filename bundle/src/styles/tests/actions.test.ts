import { beforeEach, describe, expect, test, vi } from 'vitest'
import { foreignProps } from '../../../phoenix/native/foreign'
import { compileSheet } from '../sheet/compile'
import type { ResolveContext } from '../resolve'

const toasts: string[] = []

vi.mock('@duskcord/modules/native', () => ({
    callNativeMethod: async () => 0,
}))
vi.mock('@duskcord/modules/native/fs', () => ({
    getConstants: () => ({ files: '/files' }),
    existsSync: () => false,
    readFileSync: () => '',
    writeFile: async () => {},
}))
vi.mock('@duskcord/ui', () => ({
    showToast: (toast: { text: string }) => void toasts.push(toast.text),
}))
vi.mock('~/navigation', () => ({ openSettingsPage: () => {} }))
vi.mock('~/plugins/start/settings/constants', () => ({
    RouteNames: {},
    Setting: {},
}))
vi.mock('~/inspector/fiber', () => import('../../inspector/fiber'))

const { addToSheet, getExampleSheet, styleNamedViews } = await import(
    '../actions'
)
const { toPhoenixRules } = await import('../phoenix')
const { hasUnkeptStyles, revertStyles, stylesStore } = await import('../store')

const world = globalThis as Record<string, unknown>

const context: ResolveContext = {
    themeColor: () => '#102030',
    isRTL: () => false,
}

const sheet = () => stylesStore.getState().sheet

beforeEach(() => {
    toasts.length = 0
    revertStyles()
    world.__DUSKCORD_PHOENIX_STYLE__ = undefined
})

describe('the example', () => {
    test('shows message rules in the other client', () => {
        const { rules, errors } = compileSheet(getExampleSheet())

        expect(errors).toEqual([])
        expect(rules.map(rule => rule.selector.text)).toEqual([
            'message:self',
            'message:mentioned',
            'message:bot',
        ])
    })

    test('has only rules that show in Phoenix there', () => {
        world.__DUSKCORD_PHOENIX_STYLE__ = foreignProps

        const { rules, errors } = compileSheet(getExampleSheet())
        const made = toPhoenixRules(rules, context, foreignProps)

        expect(errors).toEqual([])
        expect(rules.map(rule => rule.selector.text)).toEqual([
            'message:self',
            'message:mentioned',
            'message:bot',
            '[accessibilityId="composer.gift"]',
        ])
        expect(made.rules).toHaveLength(4)
        expect(made).toMatchObject({ leftOut: 0, messages: 0 })
    })

    test('goes to the end of the rules, and is not kept', () => {
        addToSheet('A { margin: 1 }')
        addToSheet(getExampleSheet())

        expect(sheet().startsWith('A { margin: 1 }\n\n/* ')).toBe(true)
        expect(sheet().endsWith('}\n')).toBe(true)
        expect(hasUnkeptStyles()).toBe(true)
    })
})

describe("a rule for a part of Phoenix's screens", () => {
    test('makes the part red, with a note for the user', () => {
        styleNamedViews({ name: 'composer.gift', kind: 'view' })

        expect(sheet()).toMatch(
            /^\/\* .+ \*\/\n\[accessibilityId="composer\.gift"\] \{\n {4}border: 2 solid #f23f43;\n\}\n$/,
        )
        const { rules, errors } = compileSheet(sheet())
        expect(errors).toEqual([])
        expect(toPhoenixRules(rules, context, foreignProps).rules).toEqual([
            expect.objectContaining({
                box: expect.objectContaining({
                    borderWidth: 2,
                    borderColor: expect.any(Number),
                }),
            }),
        ])
        expect(toasts).toHaveLength(1)
    })

    test('colors the letters of a text', () => {
        styleNamedViews({ name: 'message.author:#', kind: 'text' })

        expect(sheet()).toContain(
            '[accessibilityId^="message.author:"] {\n    color: #f23f43;\n}',
        )
        const { rules } = compileSheet(sheet())
        expect(toPhoenixRules(rules, context, foreignProps).rules).toEqual([
            expect.objectContaining({
                text: { color: expect.any(Number) },
            }),
        ])
    })
})
