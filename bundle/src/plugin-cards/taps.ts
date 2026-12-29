// Remembers which cards of a message are ours, so a tap finds its plugin.
// Nothing here draws, so it runs in tests as it is.

/** What the chat tells about a tap on a card. */
export interface CardTap {
    messageId: string
    /** Place of the card among the cards of its message. */
    index: number
}

/** Returns the message and the place of the tapped card from the event of the chat. */
export function readTap(event: unknown): CardTap | undefined {
    const data =
        (event as { nativeEvent?: unknown } | null | undefined)?.nativeEvent ??
        event
    if (typeof data !== 'object' || data === null) return

    const { messageId, index } = data as Partial<CardTap>
    if (
        typeof messageId === 'string' &&
        messageId &&
        typeof index === 'number' &&
        Number.isInteger(index) &&
        index >= 0
    )
        return { messageId, index }
}

export interface CardTable<T> {
    /**
     * Remembers the cards that were put under a message.
     *
     * @param base Count of Discord's own cards, which come before ours.
     */
    remember(messageId: string, base: number, items: readonly T[]): void
    /** Forgets the cards of a message, for a message that lost its links. */
    forget(messageId: string): void
    /** Returns what the card at {@link index} of a message stands for, if the card is ours. */
    find(messageId: string, index: number): T | undefined
    readonly size: number
}

/**
 * Creates a table of the cards by message.
 *
 * @param limit Most messages to remember. The ones that were drawn the longest ago go first.
 */
export function createCardTable<T>(limit = 1000): CardTable<T> {
    const entries = new Map<string, { base: number; items: readonly T[] }>()

    return {
        remember(messageId, base, items) {
            // Puts the message at the end, as the one drawn last
            entries.delete(messageId)
            entries.set(messageId, { base, items })

            for (const oldest of entries.keys()) {
                if (entries.size <= limit) break
                entries.delete(oldest)
            }
        },
        forget(messageId) {
            entries.delete(messageId)
        },
        find(messageId, index) {
            const entry = entries.get(messageId)
            if (!entry || index < entry.base) return

            return entry.items[index - entry.base]
        },
        get size() {
            return entries.size
        },
    }
}
