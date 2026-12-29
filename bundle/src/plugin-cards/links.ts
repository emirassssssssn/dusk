// Finds the links of a message. Nothing here draws or uses the network, so it runs in tests as it is.

/** Cards under one message. More links than that stay plain links. */
export const MaxCardsPerMessage = 3

/** Longest text that is searched. A message with its embeds stays far below. */
const MaxTextLength = 16_000

/** Most links that are looked at in one message. More than that is no message about a plugin. */
export const MaxLinksPerMessage = 32

/** Ends at a space and at the marks that Markdown and chat put around a link. */
const LinkRegex = /https:\/\/[^\s<>"'`()[\]{}|\\^]+/g

/** Marks that end a sentence or a style and not an address. */
const TrailingMarks = '.,;:!?*_~'

/**
 * Cuts the marks at the end of {@link link}.
 * A loop and no pattern, which would try every run of marks again in a long text.
 */
function withoutTrailingMarks(link: string) {
    let end = link.length
    while (end > 0 && TrailingMarks.includes(link[end - 1]!)) end--

    return end === link.length ? link : link.slice(0, end)
}

/**
 * Returns the `https` addresses in {@link text}, in order, each once.
 *
 * @param limit Stops after this many addresses.
 */
export function findLinks(text: string, limit = MaxLinksPerMessage): string[] {
    if (limit <= 0 || !text.includes('https://')) return []

    const links: string[] = []
    for (const [match] of text.slice(0, MaxTextLength).matchAll(LinkRegex)) {
        const link = withoutTrailingMarks(match)
        if (links.includes(link)) continue

        links.push(link)
        if (links.length >= limit) break
    }

    return links
}

/**
 * Returns the folder that the index of a repository is in, with the slash at its end.
 * Nothing for an address that is not `https` or has no folder, so that no file can be in it.
 */
export function folderOf(repoUrl: string): string | undefined {
    return /^https:\/\/[^/?#\s]+\/(?:[^?#\s]*\/)?/.exec(repoUrl)?.[0]
}

/**
 * Returns whether the file at {@link url} is in {@link folder}, see {@link folderOf}.
 * A repository gets cards for its own files only, and never for a link to another place.
 */
export function isInFolder(url: string, folder: string) {
    if (!url.startsWith(folder)) return false

    const rest = url.slice(folder.length)
    // An address that climbs out of the folder, or that is the folder itself
    return (
        rest !== '' && !/(?:^|\/)\.{1,2}(?:\/|$)/.test(rest.split(/[?#]/)[0]!)
    )
}

/** The parts of a message record that this code reads. */
export interface MessageTexts {
    content?: unknown
    embeds?: unknown
}

const EmbedKeys = ['url', 'rawTitle', 'rawDescription'] as const
const FieldKeys = ['rawName', 'rawValue'] as const

function pushTexts<K extends string>(
    texts: string[],
    source: unknown,
    keys: readonly K[],
) {
    if (typeof source !== 'object' || source === null) return

    for (const key of keys) {
        const text = (source as Record<K, unknown>)[key]
        if (typeof text === 'string' && text) texts.push(text)
    }
}

/**
 * Returns the texts of a message that can hold a link: its own text, and the texts of its embeds.
 * A post of a webhook has its links in the embed.
 */
export function textsOf(message: MessageTexts): string[] {
    const texts: string[] = []
    pushTexts(texts, message, ['content'])

    if (Array.isArray(message.embeds))
        for (const embed of message.embeds) {
            pushTexts(texts, embed, EmbedKeys)

            const fields = (embed as { fields?: unknown } | null)?.fields
            if (Array.isArray(fields))
                for (const field of fields) pushTexts(texts, field, FieldKeys)
        }

    return texts
}

/** Returns whether any text of {@link message} can hold a link. Cheap, for the many messages without one. */
export function mayHaveLinks(message: MessageTexts) {
    const { content, embeds } = message

    return (
        (typeof content === 'string' && content.includes('https://')) ||
        (Array.isArray(embeds) && embeds.length > 0)
    )
}

/** Returns the first {@link MaxLinksPerMessage} `https` addresses of {@link message}, in order, each once. */
export function linksOf(message: MessageTexts): string[] {
    const links: string[] = []

    for (const text of textsOf(message)) {
        for (const link of findLinks(text, MaxLinksPerMessage - links.length))
            if (!links.includes(link)) links.push(link)

        if (links.length >= MaxLinksPerMessage) break
    }

    return links
}

/**
 * Picks what to show for {@link links}: the first {@link MaxCardsPerMessage} that {@link find} knows, each
 * plugin once.
 *
 * @param find Returns what a link stands for, with the ID of its plugin.
 */
export function pickOffers<T extends { id: string }>(
    links: readonly string[],
    find: (link: string) => T | undefined,
): T[] {
    const offers: T[] = []

    for (const link of links) {
        const offer = find(link)
        if (!offer || offers.some(({ id }) => id === offer.id)) continue

        offers.push(offer)
        if (offers.length === MaxCardsPerMessage) break
    }

    return offers
}
