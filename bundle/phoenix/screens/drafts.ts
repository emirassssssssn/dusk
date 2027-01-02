/**
 * The text in the message box of each chat, which Discord calls a draft.
 *
 * Phoenix keeps the text in its core. The app tells what the user types into the message box, see `composer.tsx`,
 * and `DraftStore` answers with it, as plugins ask that store in the other client.
 */

const texts = new Map<string, string>()
const listeners = new Set<() => void>()

/** The text in the message box of a channel, or an empty text. */
export const draftOf = (channel: string): string => texts.get(channel) ?? ''

export function setDraft(channel: string, text: string) {
    if (draftOf(channel) === text) return

    if (text) texts.set(channel, text)
    else texts.delete(channel)
    for (const listener of [...listeners]) listener()
}

export function onDraftChange(listener: () => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}
