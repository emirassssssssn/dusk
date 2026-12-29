import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import {
    addTextVariantStandIns,
    KnownTextVariants,
    textVariantStandIns,
} from '../src/text-variants'

// The kinds of text in Discord 352.6 and 360.9, read from the `TextVariantsFlat` of their bundles:
// name, font, weight, size/line height
const Discord352 = `
heading-sm/normal primary 400 14/18
heading-sm/medium primary 500 14/18
heading-sm/semibold primary 600 14/18
heading-sm/bold primary 700 14/18
heading-sm/extrabold primary 800 14/18
heading-md/normal primary 400 16/20
heading-md/medium primary 500 16/20
heading-md/semibold primary 600 16/20
heading-md/bold primary 700 16/20
heading-md/extrabold primary 800 16/20
heading-lg/normal primary 400 20/24
heading-lg/medium primary 500 20/24
heading-lg/semibold primary 600 20/24
heading-lg/bold primary 700 20/24
heading-lg/extrabold primary 800 20/24
heading-xl/normal primary 400 24/30
heading-xl/medium primary 500 24/30
heading-xl/semibold primary 600 24/30
heading-xl/bold primary 700 24/30
heading-xl/extrabold primary 800 24/30
heading-xxl/normal primary 400 32/40
heading-xxl/medium primary 500 32/40
heading-xxl/semibold primary 600 32/40
heading-xxl/bold primary 700 32/40
heading-xxl/extrabold primary 800 32/40
experimental/heading-xs/medium primary 500 14/18
experimental/heading-xs/semibold primary 600 14/18
experimental/heading-sm/medium primary 500 16/20
experimental/heading-sm/semibold primary 600 16/20
experimental/heading-md/medium primary 500 18/22
experimental/heading-md/semibold primary 600 18/22
experimental/heading-lg/medium primary 500 20/24
experimental/heading-lg/semibold primary 600 20/24
experimental/heading-xl/medium primary 500 24/32
experimental/heading-xl/semibold primary 600 24/32
experimental/heading-xxl/medium primary 500 32/40
experimental/heading-xxl/semibold primary 600 32/40
eyebrow primary 700 12/16
heading-deprecated-12/normal primary 400 12/16
heading-deprecated-12/medium primary 500 12/16
heading-deprecated-12/semibold primary 600 12/16
heading-deprecated-12/bold primary 700 12/16
heading-deprecated-12/extrabold primary 800 12/16
redesign/heading-18/medium primary 500 18/24
redesign/heading-18/semibold primary 600 18/24
redesign/heading-18/bold primary 700 18/24
text-xxs/normal primary 400 10/12
text-xxs/medium primary 500 10/12
text-xxs/semibold primary 600 10/12
text-xxs/bold primary 700 10/12
text-xs/normal primary 400 12/16
text-xs/medium primary 500 12/16
text-xs/semibold primary 600 12/16
text-xs/bold primary 700 12/16
text-sm/normal primary 400 14/18
text-sm/medium primary 500 14/18
text-sm/semibold primary 600 14/18
text-sm/bold primary 700 14/18
text-md/normal primary 400 16/20
text-md/medium primary 500 16/20
text-md/semibold primary 600 16/20
text-md/bold primary 700 16/20
text-lg/normal primary 400 20/24
text-lg/medium primary 500 20/24
text-lg/semibold primary 600 20/24
text-lg/bold primary 700 20/24
redesign/message-preview/normal primary 400 15/20
redesign/message-preview/medium primary 500 15/20
redesign/message-preview/semibold primary 600 15/20
redesign/message-preview/bold primary 700 15/20
redesign/channel-title/normal primary 400 16/22
redesign/channel-title/medium primary 500 16/22
redesign/channel-title/semibold primary 600 16/22
redesign/channel-title/bold primary 700 16/22
experimental/body-xs/normal primary 400 12/16
experimental/body-xs/medium primary 500 12/16
experimental/body-xs/semibold primary 600 12/16
experimental/body-sm/normal primary 400 14/18
experimental/body-sm/medium primary 500 14/18
experimental/body-sm/semibold primary 600 14/18
experimental/body-md/normal primary 400 16/20
experimental/body-md/medium primary 500 16/20
experimental/body-md/semibold primary 600 16/20
experimental/body-lg/normal primary 400 20/24
experimental/body-lg/medium primary 500 20/24
experimental/body-lg/semibold primary 600 20/24
experimental/footnote/normal primary 400 10/12
experimental/footnote/medium primary 500 10/12
experimental/footnote/semibold primary 600 10/12
display-sm headline 800 20/20
display-md headline 800 34/36
display-lg headline 800 44/42
experimental/display-xs nitro 700 16/18
experimental/display-sm nitro 700 24/26
experimental/display-md nitro 700 32/34
experimental/display-lg nitro 700 44/44
nitro-sm headline 800 20/20
nitro-md headline 800 34/36
nitro-lg headline 800 44/42
nitro-xs primary 800 14/18
experimental/nitro-xs nitro 700 16/18
experimental/nitro-sm nitro 700 24/26
experimental/nitro-md nitro 700 32/34
experimental/nitro-lg nitro 700 44/44
code code 700 12/16
experimental/mono-md/normal code 400 12/16
experimental/mono-md/bold code 700 12/16
`

const Discord360 = `
heading-xs/medium primary 500 14/18
heading-xs/semibold primary 600 14/18
heading-sm/medium primary 500 16/20
heading-sm/semibold primary 600 16/20
heading-md/medium primary 500 18/22
heading-md/semibold primary 600 18/22
heading-lg/medium primary 500 20/24
heading-lg/semibold primary 600 20/24
heading-xl/medium primary 500 24/32
heading-xl/semibold primary 600 24/32
heading-xxl/medium primary 500 32/40
heading-xxl/semibold primary 600 32/40
body-xs/normal primary 400 12/16
body-xs/medium primary 500 12/16
body-xs/semibold primary 600 12/16
body-sm/normal primary 400 14/18
body-sm/medium primary 500 14/18
body-sm/semibold primary 600 14/18
body-md/normal primary 400 16/20
body-md/medium primary 500 16/20
body-md/semibold primary 600 16/20
body-lg/normal primary 400 20/24
body-lg/medium primary 500 20/24
body-lg/semibold primary 600 20/24
footnote/normal primary 400 10/12
footnote/medium primary 500 10/12
footnote/semibold primary 600 10/12
display-xs nitro 700 16/18
display-sm nitro 700 24/26
display-md nitro 700 32/34
display-lg nitro 700 44/44
nitro-xs nitro 700 16/18
nitro-sm nitro 700 24/26
nitro-md nitro 700 32/34
nitro-lg nitro 700 44/44
mono-md/normal code 400 12/16
mono-md/bold code 700 12/16
`

interface Style {
    name: string
    font: string
    fontWeight: number
    fontSize: number
    lineHeight: number
    textTransform?: string
}

function sheetOf(kinds: string): Record<string, Style> {
    const sheet: Record<string, Style> = {}
    for (const line of kinds.trim().split('\n')) {
        const [name, font, weight, sizes] = line.split(' ')
        const [fontSize, lineHeight] = sizes!.split('/').map(Number)
        sheet[name!] = {
            name: name!,
            font: font!,
            fontWeight: Number(weight),
            fontSize: fontSize!,
            lineHeight: lineHeight!,
        }
    }
    return sheet
}

const old = sheetOf(Discord352)

describe('Discord 360.9', () => {
    const sheet = sheetOf(Discord360)
    const before = { ...sheet }
    const added = addTextVariantStandIns(sheet)

    test('keeps the kinds that Discord has', () => {
        for (const [name, style] of Object.entries(before))
            expect(sheet[name]).toBe(style)
    })

    test('has every kind of Discord 352.6', () => {
        for (const name of Object.keys(old))
            expect(sheet[name], name).toBeDefined()
    })

    test('gives the old text kinds the new ones of the same size', () => {
        for (const size of ['xs', 'sm', 'md', 'lg'])
            for (const weight of ['normal', 'medium', 'semibold'])
                expect(sheet[`text-${size}/${weight}`]).toBe(
                    before[`body-${size}/${weight}`],
                )
        expect(sheet['text-xxs/medium']).toBe(before['footnote/medium'])
        expect(sheet['text-md/semibold']!.lineHeight).toBe(20)

        // Every old kind of text keeps its size, and its weight up to the heaviest one of the new design
        for (const [name, style] of Object.entries(old)) {
            if (!/^(text-|heading-deprecated-12\/|code$)/.test(name)) continue
            const now = sheet[name]!
            expect([now.fontSize, now.lineHeight], name).toEqual([
                style.fontSize,
                style.lineHeight,
            ])
            expect(now.font, name).toBe(style.font)
            const heaviest = style.font === 'code' ? 700 : 600
            expect(now.fontWeight, name).toBe(
                Math.min(style.fontWeight, heaviest),
            )
        }
    })

    test('gives bold kinds the semibold ones, as there are no bold ones anymore', () => {
        expect(sheet['text-md/bold']).toBe(before['body-md/semibold'])
        expect(sheet['text-xxs/bold']).toBe(before['footnote/semibold'])
        expect(sheet['heading-lg/bold']).toBe(before['heading-lg/semibold'])
        expect(sheet['heading-xl/extrabold']).toBe(
            before['heading-xl/semibold'],
        )
        expect(sheet['heading-md/normal']).toBe(before['heading-md/medium'])
    })

    test('gives the retired kinds the closest ones', () => {
        expect(sheet['redesign/heading-18/bold']).toBe(
            before['heading-md/semibold'],
        )
        expect(sheet['redesign/message-preview/medium']).toBe(
            before['body-md/medium'],
        )
        expect(sheet['redesign/channel-title/bold']).toBe(
            before['body-md/semibold'],
        )
        expect(sheet.code).toBe(before['mono-md/bold'])
        expect(sheet.eyebrow).toEqual({
            ...before['body-xs/semibold'],
            textTransform: 'uppercase',
        })
        expect(sheet['experimental/body-md/normal']).toBe(
            before['body-md/normal'],
        )
    })

    test('only points to kinds of Discord', () => {
        for (const [name, standIn] of added) {
            expect(before[standIn], name).toBeDefined()
            expect(before[name], name).toBeUndefined()
        }
    })
})

describe('Discord 352.6', () => {
    const sheet = sheetOf(Discord352)
    const before = { ...sheet }
    const added = addTextVariantStandIns(sheet)

    test('keeps the kinds that Discord has', () => {
        for (const [name, style] of Object.entries(before))
            expect(sheet[name]).toBe(style)
        expect(sheet['text-md/semibold']).toBe(before['text-md/semibold'])
        expect(sheet['heading-md/semibold']).toBe(before['heading-md/semibold'])
    })

    test('has every kind of Discord 360.9, from the new design', () => {
        for (const name of Object.keys(sheetOf(Discord360)))
            expect(sheet[name], name).toBeDefined()
        expect(sheet['body-md/semibold']).toBe(
            before['experimental/body-md/semibold'],
        )
        expect(sheet['footnote/medium']).toBe(
            before['experimental/footnote/medium'],
        )
        expect(sheet['mono-md/bold']).toBe(before['experimental/mono-md/bold'])
        expect(sheet['display-xs']).toBe(before['experimental/display-xs'])
        expect(sheet['heading-xs/semibold']).toBe(
            before['experimental/heading-xs/semibold'],
        )
    })

    test('only points to kinds of Discord', () => {
        for (const [, standIn] of added) expect(before[standIn]).toBeDefined()
    })
})

test('leaves a sheet alone that can not change', () => {
    const sheet = Object.freeze(sheetOf(Discord360))
    expect(addTextVariantStandIns(sheet).size).toBe(0)
    expect(sheet['text-md/medium']).toBeUndefined()
    expect(addTextVariantStandIns(undefined as never).size).toBe(0)
})

test('knows each kind once', () => {
    expect(new Set(KnownTextVariants).size).toBe(KnownTextVariants.length)
    expect(textVariantStandIns('text-md/medium')).not.toContain(
        'text-md/medium',
    )
})

test('every kind of text that Duskcord or a plugin of this repository names exists in both versions', () => {
    const root = fileURLToPath(new URL('../../..', import.meta.url))
    const names = new Set<string>()
    const pattern =
        /['"`]((?:text|heading|body|footnote|mono|display|nitro|redesign|experimental)[a-z0-9/-]*\/[a-z]+|eyebrow|code)['"`]/g

    const visit = (dir: string) => {
        for (const entry of readdirSync(dir)) {
            if (
                entry === 'node_modules' ||
                entry === 'dist' ||
                entry === 'build'
            )
                continue
            const path = join(dir, entry)
            if (statSync(path).isDirectory()) visit(path)
            else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry))
                for (const [, name] of readFileSync(path, 'utf8').matchAll(
                    pattern,
                ))
                    if (name!.includes('/') && !name!.includes('//'))
                        names.add(name!)
        }
    }
    for (const dir of ['src', 'lib', 'plugins']) visit(join(root, dir))

    const textKinds = [...names].filter(name =>
        /^((text|heading|body|mono)-[a-z0-9-]+|footnote)\/[a-z]+$/.test(name),
    )
    expect(textKinds.length).toBeGreaterThan(10)
    for (const [label, kinds] of [
        ['352.6', Discord352],
        ['360.9', Discord360],
    ]) {
        const sheet = sheetOf(kinds!)
        addTextVariantStandIns(sheet)
        for (const name of textKinds)
            expect(sheet[name], `${name} in ${label}`).toBeDefined()
    }
})
