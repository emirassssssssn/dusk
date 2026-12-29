// Leaves a voice channel. Nothing here reads the app, so it runs in tests as it is.

/**
 * What happened:
 * - `left`: the user was in voice and is not anymore.
 * - `asked`: Discord took the request, and still shows the user in voice right after.
 * - `not-in-voice`: there was nothing to leave.
 * - `unavailable`: this Discord has no part that this code can leave voice with.
 * - `failed`: Discord's own code threw.
 */
export type LeaveResult =
    | 'left'
    | 'asked'
    | 'not-in-voice'
    | 'unavailable'
    | 'failed'

/** The parts of Discord that leaving voice needs. */
export interface VoiceParts {
    /** ID of the voice channel or the call that this device is in, or nothing. */
    getVoiceChannelId(): unknown
    /** Leaves the voice of this device. A call on another device, such as a console, stays. */
    leave(): void
}

/** Leaves the voice channel or the call that this device is in, if any. Never throws. */
export function leaveVoice(parts: VoiceParts | undefined): LeaveResult {
    if (!parts) return 'unavailable'

    try {
        if (!parts.getVoiceChannelId()) return 'not-in-voice'

        parts.leave()
        return parts.getVoiceChannelId() ? 'asked' : 'left'
    } catch {
        return 'failed'
    }
}
