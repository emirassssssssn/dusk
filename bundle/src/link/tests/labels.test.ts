import { chooseLanguage } from '@duskcord/utils/intl'
import { afterEach, describe, expect, test } from 'vitest'
import { describeEnd, describeProblem, describeStatus } from '../labels'
import { en } from '../messages'
import tr from '../messages.tr'
import type { LinkError } from '../state'

afterEach(() => chooseLanguage(null))

const Errors: LinkError[] = [
    'unreachable',
    'wrong-code',
    'busy',
    'version',
    'refused',
    'protocol',
    'closed',
    'lost',
    'restarted',
]

const closed = (error?: LinkError, detail?: string) =>
    ({ state: 'closed', error, detail, canRelink: true }) as const

describe('labels of the link', () => {
    test('says why a link ended, in its own words for each reason', () => {
        const texts = Errors.map(error => describeEnd(closed(error)))
        expect(new Set(texts).size).toBe(Errors.length)
        expect(describeEnd(closed())).toBe(en.endedByYou)
        expect(describeEnd(closed('wrong-code'))).toBe(en.wrongCode)
    })

    test("adds the loader's reason only where it helps", () => {
        expect(describeEnd(closed('lost', 'SocketTimeoutException'))).toBe(
            `${en.lost} (SocketTimeoutException)`,
        )
        expect(describeEnd(closed('unreachable', 'ECONNREFUSED'))).toBe(
            `${en.unreachable} (ECONNREFUSED)`,
        )
        expect(describeEnd(closed('busy', 'anything'))).toBe(en.busy)
    })

    test('gives a plain text for a reason of a newer loader', () => {
        expect(describeEnd(closed('later' as LinkError))).toBe(en.ended)
    })

    test('says what is wrong with what was typed', () => {
        expect(describeProblem('invalid-address')).toBe(en.invalidAddress)
        expect(describeProblem('not-local')).toBe(en.notLocal)
        expect(describeProblem('invalid-code')).toBe(en.invalidCode)
        expect(describeProblem('no-bar')).toBe(en.noBar)
        expect(describeProblem('no-loader')).toBe(en.noLoader)
        expect(describeProblem('no-link')).toBe(en.noLink)
    })

    test('describes each state', () => {
        expect(describeStatus({ state: 'idle', canRelink: false })).toBe(
            en.idle,
        )
        expect(
            describeStatus({ state: 'connecting', address: '10.0.0.2:4041' }),
        ).toBe(en.connecting('10.0.0.2:4041'))
        expect(describeStatus({ state: 'checking', address: '10.0.0.2' })).toBe(
            en.checking,
        )
        expect(
            describeStatus({
                state: 'linked',
                address: '10.0.0.2:4041',
                computer: 'desk',
                since: 0,
            }),
        ).toBe(en.linked('desk', '10.0.0.2:4041'))
        expect(describeStatus(closed('busy'))).toBe(en.busy)
    })

    test('speaks the language of the app', () => {
        chooseLanguage('tr')
        expect(describeEnd(closed('wrong-code'))).toBe(tr.wrongCode)
        expect(describeProblem('not-local')).toBe(tr.notLocal)
        expect(describeStatus({ state: 'idle', canRelink: false })).toBe(
            tr.idle,
        )
    })
})
