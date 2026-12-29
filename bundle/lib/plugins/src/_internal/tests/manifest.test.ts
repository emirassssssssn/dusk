import { describe, expect, test } from 'vitest'
import { isValidRange, parseBundleVersion, satisfiesRange } from '../manifest'

const version = parseBundleVersion

describe('isValidRange', () => {
    test('takes any version, and bounds', () => {
        for (const range of [
            '*',
            ' * ',
            '>=1.0',
            '>=1.0 <2',
            '=360.9',
            '<=1 >0.5',
            '>1.2.3.4',
        ])
            expect(isValidRange(range)).toBe(true)
    })

    test('refuses what native would refuse', () => {
        for (const range of [
            '',
            ' ',
            '1.0',
            '>=1.x',
            '>= 1.0',
            '^1.0',
            '~1',
            '>=1.0-beta',
            '* <2',
            '>=1,<2',
        ])
            expect(isValidRange(range)).toBe(false)
    })
})

describe('satisfiesRange', () => {
    test('compares the numbers of a version with each bound', () => {
        expect(satisfiesRange('*', version('0.1'))).toBe(true)
        expect(satisfiesRange('>=1.4', version('1.4.0'))).toBe(true)
        expect(satisfiesRange('>=1.4', version('1.3.9'))).toBe(false)
        expect(satisfiesRange('>=1.0 <2', version('1.99'))).toBe(true)
        expect(satisfiesRange('>=1.0 <2', version('2.0'))).toBe(false)
        expect(satisfiesRange('>1', version('1.0.0'))).toBe(false)
        expect(satisfiesRange('<=360.9', version('360.9'))).toBe(true)
        expect(satisfiesRange('=360.9', version('360.9.0'))).toBe(true)
        expect(satisfiesRange('=360.9', version('360.10'))).toBe(false)
    })

    test('leaves out the label, as core does', () => {
        expect(satisfiesRange('>=1.0 <2', version('1.5-rc1'))).toBe(true)
        expect(satisfiesRange('<2', version('2.0-rc1'))).toBe(false)
    })

    test('takes no version for a range that is written wrong', () => {
        expect(satisfiesRange('newest', version('1.0'))).toBe(false)
        expect(satisfiesRange('', version('1.0'))).toBe(false)
    })
})
