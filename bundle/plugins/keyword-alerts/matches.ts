export interface Match {
    messageId: string
    channelId: string
    guildId?: string | null
    word: string
    author: string
    /** Name of the channel and the server. */
    place: string
    text: string
}

const MaxMatches = 20

let matches: Match[] = []
const listeners = new Set<() => void>()

/** The last matches. Only in memory, so closing Discord removes them. */
export const Matches = {
    get: () => matches,
    add(match: Match) {
        update([match, ...matches].slice(0, MaxMatches))
    },
    clear() {
        update([])
    },
    subscribe(listener: () => void) {
        listeners.add(listener)
        return () => {
            listeners.delete(listener)
        }
    },
}

function update(changed: Match[]) {
    matches = changed
    for (const listener of listeners) listener()
}
