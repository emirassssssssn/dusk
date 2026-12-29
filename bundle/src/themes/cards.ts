/**
 * Themes in a message, for their cards in chat: links to the theme files of the user's repositories, and themes as
 * text, in code blocks or as the whole message. Nothing here draws, so it runs in tests as it is.
 *
 * A link only gets a card when a repository of the user offers the file, so a link alone never makes a source
 * trusted. A theme as text is read like one from the clipboard: only data, and it has to be kept after it shows.
 */

import {
    linksOf,
    MaxCardsPerMessage,
    mayHaveLinks,
} from '../plugin-cards/links'
import { catalogStore, findThemeOfferByUrl, loadThemeCatalog } from './catalog'
import { parseThemeText } from './parse'
import type { MessageTexts } from '../plugin-cards/links'
import type { ThemeOffer } from './catalog'
import type { Theme } from './types'

export interface ThemeCardItem {
    theme: Theme
    /** The repository that offers it, for a link to its file. Nothing for a theme in a code block. */
    offer?: ThemeOffer
}

/** A list older than this is read again when a link asks for it, like the one of the plugin cards. */
const StaleAfterMs = 10 * 60 * 1000

/** A code block, with or without a language such as `json` after its marks. */
const CodeBlockRegex = /```[\w+-]*[^\S\n]*\n?([\s\S]*?)```/g

/** The texts of {@link text} that can be a theme: its code blocks, or all of it when it is one object. */
function codesOf(text: string): string[] {
    const whole = text.trim()
    if (whole.startsWith('{') && whole.endsWith('}')) return [whole]

    return Array.from(text.matchAll(CodeBlockRegex), ([, code]) => code ?? '')
}

/** Themes in a text, each once. A code block that is no theme stays a code block. */
export function themesInText(text: string): Theme[] {
    // Cheap, for the many messages without a theme: every theme names its base
    if (!text.includes('"base"')) return []

    const themes: Theme[] = []
    for (const code of codesOf(text)) {
        // A text that is too long for a theme is refused before it is read
        if (!code.includes('"base"')) continue

        try {
            const theme = parseThemeText(code)
            if (!themes.some(other => other.id === theme.id)) themes.push(theme)
        } catch {
            // Code that looks a bit like a theme
        }
        if (themes.length >= MaxCardsPerMessage) break
    }

    return themes
}

/** Most messages whose themes are kept, as the chat draws the same rows again and again. */
const MaxKeptMessages = 300

const kept = new Map<string, { content: string; themes: Theme[] }>()

function keptThemesInText(id: unknown, content: string) {
    if (!content.includes('"base"')) return []
    if (typeof id !== 'string') return themesInText(content)

    const entry = kept.get(id)
    if (entry?.content === content) return entry.themes

    // An edit changes the content
    const themes = themesInText(content)
    kept.delete(id)
    kept.set(id, { content, themes })
    for (const oldest of kept.keys()) {
        if (kept.size <= MaxKeptMessages) break
        kept.delete(oldest)
    }

    return themes
}

/**
 * The themes that a message has cards for: its links to theme files first, then the themes in its text, each theme
 * once.
 *
 * @param room Most cards, as the cards of plugins can take places too.
 */
export function themeCardsOf(
    message: MessageTexts & { id?: unknown },
    room = MaxCardsPerMessage,
): ThemeCardItem[] {
    if (room <= 0) return []

    const items: ThemeCardItem[] = []
    const add = (item: ThemeCardItem) => {
        if (
            items.length < room &&
            !items.some(other => other.theme.id === item.theme.id)
        )
            items.push(item)
    }

    if (mayHaveLinks(message)) {
        const catalog = catalogStore.getState()
        // Read when a link first asks for it, also before the start reads it, and again once it is old
        if (!catalog.isLoading && Date.now() - catalog.loadedAt > StaleAfterMs)
            loadThemeCatalog()

        if (catalog.offers.length)
            for (const link of linksOf(message)) {
                const offer = findThemeOfferByUrl(link, catalog)
                if (offer) add({ theme: offer.theme, offer })
            }
    }

    if (typeof message.content === 'string')
        for (const theme of keptThemesInText(message.id, message.content))
            add({ theme })

    return items
}

/**
 * What the card of {@link item} opens now. A card can be older than the list, so the theme of a link is the one that
 * its repository offers now. Nothing once no repository that is on offers it anymore.
 */
export function currentItemOf(item: ThemeCardItem): ThemeCardItem | undefined {
    const { offer } = item
    if (!offer?.url) return item

    const current = findThemeOfferByUrl(offer.url)
    if (current?.repoUrl === offer.repoUrl)
        return { theme: current.theme, offer: current }
}
