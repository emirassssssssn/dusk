import { describe, expect, test, vi } from 'vitest'
import { leaveVoice } from '../leave'
import type { VoiceParts } from '../leave'

/** A stand-in for Discord with the user in a channel. */
function inVoice(leave: (state: { channel: string | null }) => void) {
    const state: { channel: string | null } = { channel: '1321' }
    const parts: VoiceParts = {
        getVoiceChannelId: () => state.channel,
        leave: vi.fn(() => leave(state)),
    }

    return { state, parts }
}

describe('leaveVoice', () => {
    test('leaves the channel that the user is in', () => {
        const { state, parts } = inVoice(state => {
            state.channel = null
        })

        expect(leaveVoice(parts)).toBe('left')
        expect(parts.leave).toHaveBeenCalledTimes(1)
        expect(state.channel).toBeNull()
    })

    test('says so if Discord still shows the channel', () => {
        const { parts } = inVoice(() => {})

        expect(leaveVoice(parts)).toBe('asked')
        expect(parts.leave).toHaveBeenCalledTimes(1)
    })

    test('does nothing outside of voice', () => {
        const leave = vi.fn()

        for (const id of [null, undefined, ''])
            expect(leaveVoice({ getVoiceChannelId: () => id, leave })).toBe(
                'not-in-voice',
            )
        expect(leave).not.toHaveBeenCalled()
    })

    test('says so if Discord has no such part', () => {
        expect(leaveVoice(undefined)).toBe('unavailable')
    })

    test('never throws', () => {
        expect(
            leaveVoice({
                getVoiceChannelId() {
                    throw new Error('store broke')
                },
                leave: vi.fn(),
            }),
        ).toBe('failed')

        const { parts } = inVoice(() => {
            throw new Error('action broke')
        })
        expect(leaveVoice(parts)).toBe('failed')
    })
})
