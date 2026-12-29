import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chooseLanguage } from '@duskcord/utils/intl'
import { afterEach, describe, expect, test } from 'vitest'
import { translateNative, translateReason } from '../messages'
import { nativeTr } from '../messages.tr'

const engine = fileURLToPath(
    new URL(
        '../../../../../../android/src/main/kotlin/app/duskcord/xposed/network/engine/',
        import.meta.url,
    ),
)

const read = (name: string) => readFileSync(engine + name, 'utf8')

const allOf = (source: string, pattern: RegExp) =>
    [...source.matchAll(pattern)].map(match => match[1]!)

/** The reasons that the engine gives for its state. */
function reasons() {
    const source = read('NetworkEngine.kt')

    return [
        ...allOf(source, /_REASON = "([^"]+)"/g),
        ...allOf(source, /\breason = "([^"]+)"/g),
        ...allOf(source, /\b(?:settle|update)\([^\n"]*, "([^"]+)"/g),
    ]
}

/** What the engine says about a connection that failed. */
const failures = () =>
    allOf(read('Failure.kt'), /^\s+[A-Z_]+\((?:true|false), "([^"]+)"\)/gm)

afterEach(() => chooseLanguage(null))

describe('texts of the loader', () => {
    test('finds them in its code', () => {
        expect(new Set(reasons()).size).toBeGreaterThanOrEqual(11)
        expect(failures().length).toBeGreaterThanOrEqual(8)
        expect(reasons()).toContain('Starting')
        expect(failures()).toContain('Cancelled')
    })

    test('every reason of the engine has a translation', () => {
        for (const reason of reasons())
            expect(nativeTr).toHaveProperty([reason])
    })

    test('every failure has a translation', () => {
        for (const failure of failures())
            expect(nativeTr).toHaveProperty([failure])
    })

    test('no translation is left over from a text that is gone', () => {
        const known = new Set([...reasons(), ...failures()])

        for (const text of Object.keys(nativeTr)) expect(known).toContain(text)
    })
})

describe('translateReason', () => {
    test('leaves the reasons alone in English', () => {
        expect(translateReason('Starting')).toBe('Starting')
        expect(
            translateReason("The server couldn't be reached (Timeout)"),
        ).toBe("The server couldn't be reached (Timeout)")
    })

    test('translates a reason', () => {
        chooseLanguage('tr')

        expect(translateReason('Starting')).toBe(nativeTr.Starting)
        expect(translateNative('Stopped')).toBe(nativeTr.Stopped)
    })

    test('keeps the kinds of the errors of a failure', () => {
        chooseLanguage('tr')

        expect(
            translateReason(
                "The server couldn't be reached (ConnectException < SocketTimeoutException)",
            ),
        ).toBe(
            `${nativeTr["The server couldn't be reached"]} (ConnectException < SocketTimeoutException)`,
        )
    })

    test('shows a text that it does not know as it is', () => {
        chooseLanguage('tr')

        expect(translateReason('Something new')).toBe('Something new')
        expect(translateReason('Something new (Kind)')).toBe(
            'Something new (Kind)',
        )
        expect(translateReason('')).toBe('')
    })
})
