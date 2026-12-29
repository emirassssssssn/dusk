/**
 * Cards of plugins and themes in chat.
 *
 * A link to the file of a plugin gets a card under its message, with the name, the version and a button.
 * Only links that a repository of the user offers get one, so a link alone never makes a source trusted.
 * The chat draws the card as one of Discord's own cards. A tap opens the plugin manager, which asks
 * before it installs anything.
 *
 * Themes get cards the same way: a link to the theme file of a repository of the user, and a theme as text in a
 * code block. A tap opens the sheet of the theme, with its preview. A theme only shows once the user turns it on
 * there, and then it has to be kept.
 *
 * Part of the app and not a plugin. Both switches are in the settings of Duskcord.
 */

import { Tokens } from '@duskcord/discord/common/tokens'
import { Stores } from '@duskcord/discord/flux'
import {
    getModuleWithImportedPath,
    lookupModuleWithImportedPath,
} from '@duskcord/discord/utils/modules/finders'
import { instead } from '@duskcord/patcher'
import { pList } from '@duskcord/plugins/_'
import {
    formatVersion,
    getPluginContributorName,
} from '@duskcord/plugins/utils'
import { beforeJSX } from '@duskcord/react/jsx-runtime'
import { showToast } from '@duskcord/ui'
import { processColor } from 'react-native'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings.plugins/constants'
import defer * as Repos from '~/plugins/start/settings.plugins/utils/repos'
import defer * as Sheets from '~/plugins/start/settings.plugins/utils/sheets'
import defer * as Updates from '~/plugins/start/settings.plugins/utils/updates'
import { preferences } from '~/preferences'
import { currentItemOf, themeCardsOf } from '~/themes/cards'
import { previewTheme } from '~/themes/store'
import { t as themeTexts } from '~/themes/ui/messages'
import defer * as ThemeDetails from '~/themes/ui/ThemeDetailsSheet'
import { actionFor, buildCard, readPalette } from './card'
import { findOffer, hasOffers, isOffered, watchCatalog } from './catalog'
import { linksOf, MaxCardsPerMessage, mayHaveLinks, pickOffers } from './links'
import { t } from './messages'
import { makePalette } from './palette'
import { createCardTable, readTap } from './taps'
import type { FC } from 'react'
import type { ThemeCardItem } from '~/themes/cards'
import type { Theme } from '~/themes/types'
import type { EmbedPalette, NativeCard } from './card'
import type { CardOffer } from './catalog'
import type { MessageTexts } from './links'

// Checked in Discord 352.6 and 360.9
const Paths = {
    chat: 'modules/chat/native/Chat.android.tsx',
    rows: 'modules/messages/native/renderer/createMessageContent.tsx',
    palette:
        'modules/messages/native/renderer/row_data/embeds/getEmbedThemeColors.tsx',
} as const

/** The parts of a message record that this code reads. */
interface Message extends MessageTexts {
    id?: unknown
}

/** What Discord gives to the function that makes the row of a message. Checked in Discord 352.6 and 360.9. */
interface RowOptions {
    message?: Message | null
    messageForward?: unknown
    isInlineReplyPreview?: unknown
    renderContentOnly?: unknown
    /** How the view that asks wants its rows. */
    options?: {
        /** Whether the view shows the cards of invites and the like. Discord makes none without it. */
        renderCodedLinks?: unknown
        /** A theme other than the one of the app. */
        forcedTheme?: unknown
    } | null
}

/** The row of a message as the chat reads it. Cards of invites and the like are in `codedLinks`. */
interface Row {
    codedLinks?: unknown
}

type TapHandler = (...args: unknown[]) => unknown

interface ChatProps {
    /** A tap on a card. */
    onTapInviteEmbed?: TapHandler
    /** A tap on the button of a card. */
    onTapInviteEmbedAccept?: TapHandler
}

/** What a card stands for. */
type CardItem =
    | { kind: 'plugin'; offer: CardOffer }
    | ({ kind: 'theme' } & ThemeCardItem)

const cards = createCardTable<CardItem>()

/** Cards only show once their taps arrive, which is on Android. */
let hasTapHook = false

function installedVersionOf(id: string) {
    const plugin = pList.get(id)
    return plugin && formatVersion(plugin.manifest.version)
}

/** Returns whether the plugin manager lists an update for the plugin. It does not before its first check. */
function hasUpdateFor(id: string) {
    try {
        return Boolean(
            Updates.updatesStore
                .getState()
                .updates?.some(update => update.id === id),
        )
    } catch {
        return false
    }
}

/** Returns the theme that Discord draws the row of {@link options} in. */
function themeOf(options: RowOptions): unknown {
    return (
        options.options?.forcedTheme ??
        (Stores as { ThemeStore?: { theme?: unknown } }).ThemeStore?.theme
    )
}

/** Returns the colors of a card in {@link theme}, as whole numbers. */
function paletteOf(theme: unknown): EmbedPalette | undefined {
    // Discord's own colors, so the card looks like the cards around it
    try {
        const [exports] = lookupModuleWithImportedPath<{
            default?: (theme: unknown) => unknown
        }>(Paths.palette)

        const palette = readPalette(exports?.default?.(theme))
        if (palette) return palette
    } catch {}

    // Discord loads its colors with its first card, which can be after ours
    try {
        const { colors, unsafe_rawColors: rawColors, internal } = Tokens.default

        return makePalette(theme !== 'light', {
            token(name) {
                try {
                    const color = internal.resolveSemanticColor(
                        theme,
                        colors[name],
                    )
                    return typeof color === 'string' ? color : undefined
                } catch {
                    return undefined
                }
            },
            raw(name) {
                const color = rawColors?.[name]
                return typeof color === 'string' ? color : undefined
            },
            toNumber(color) {
                const value = processColor(color)
                return typeof value === 'number' && Number.isInteger(value)
                    ? value
                    : undefined
            },
        })
    } catch {}
}

/** The accent of each theme, as the chat reads colors. `null` for one that it can't tell. */
const accents = new WeakMap<Theme, number | null>()

/** The color of the theme's buttons, so its card has the color of the theme. */
function accentOf(theme: Theme) {
    let accent = accents.get(theme)
    if (accent === undefined) {
        let value: unknown
        try {
            const [hex] = previewTheme(theme, [
                'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
            ])
            value = hex && processColor(hex)
        } catch {}
        accent =
            typeof value === 'number' && Number.isInteger(value) ? value : null
        accents.set(theme, accent)
    }
    return accent ?? undefined
}

function pluginCard(
    { id, version, listing }: CardOffer,
    palette: EmbedPalette,
): NativeCard {
    return buildCard(
        {
            name: String(listing.name ?? id),
            version,
            author:
                typeof listing.author === 'string' && listing.author
                    ? getPluginContributorName(listing.author)
                    : '',
        },
        actionFor(version, installedVersionOf(id), hasUpdateFor(id)),
        palette,
        t,
    )
}

function themeCard(
    { theme }: ThemeCardItem,
    palette: EmbedPalette,
): NativeCard {
    const card = buildCard(
        {
            name: theme.name,
            version: theme.version,
            author: theme.author ?? '',
        },
        'open',
        palette,
        {
            header: themeTexts.cardHeader,
            subtitle: themeTexts.cardSubtitle,
            install: themeTexts.cardView,
            update: themeTexts.cardView,
            open: themeTexts.cardView,
        },
    )

    const accent = accentOf(theme)
    if (accent !== undefined) card.thumbnailBackgroundColor = accent
    return card
}

/** Puts the cards of the plugins and themes of {@link options} under its row. */
function addCards(options: RowOptions | undefined, row: Row | undefined) {
    if (!hasTapHook) return
    if (!options || typeof row !== 'object' || row === null) return

    // Previews of a reply and forwards are rows of other messages, and some views show no cards at all.
    // The chat can show the same message with its cards meanwhile, so what is known of them stays.
    if (
        options.isInlineReplyPreview ||
        options.renderContentOnly ||
        options.messageForward ||
        !options.options?.renderCodedLinks
    )
        return

    const { message } = options
    const id = message?.id
    if (!message || typeof id !== 'string') return

    const own = row.codedLinks
    const isList = Array.isArray(own)
    const offers =
        isList &&
        preferences.get('pluginCards') &&
        hasOffers() &&
        mayHaveLinks(message)
            ? pickOffers(linksOf(message), findOffer)
            : []
    // Plugins come first, and the themes get the places that are left
    const themes =
        isList && preferences.get('themeCards')
            ? themeCardsOf(message, MaxCardsPerMessage - offers.length)
            : []

    const items: CardItem[] = [
        ...offers.map(offer => ({ kind: 'plugin' as const, offer })),
        ...themes.map(item => ({ kind: 'theme' as const, ...item })),
    ]

    const palette = items.length ? paletteOf(themeOf(options)) : undefined
    if (!palette || !Array.isArray(own)) {
        // An edit can take the links away, and the switch or a repository can go off.
        // A tap must not find the old cards then.
        cards.forget(id)
        return
    }

    row.codedLinks = [
        ...own,
        ...items.map(item =>
            item.kind === 'plugin'
                ? pluginCard(item.offer, palette)
                : themeCard(item, palette),
        ),
    ]
    cards.remember(id, own.length, items)
}

/** Opens the sheet of the theme of a card, where the user can see it and turn it on. */
function openTheme(item: ThemeCardItem) {
    try {
        // The card can be older than a repository that went off or away since
        const current = currentItemOf(item)
        if (!current) {
            showToast({ text: themeTexts.noLongerOffered, kind: 'danger' })
            return
        }

        const { theme, offer } = current
        ThemeDetails.openThemeDetails(
            offer ? { theme, offer } : { theme, source: { kind: 'chat' } },
        )
    } catch (e) {
        showToast({
            text: themeTexts.cardFailed(
                e instanceof Error ? e.message : String(e),
            ),
            kind: 'danger',
        })
    }
}

/** Opens the plugin manager for {@link offer}. Nothing installs without the user's own tap there. */
function openOffer(offer: CardOffer) {
    try {
        const { id, listing } = offer
        const plugin = pList.get(id)

        if (!plugin) {
            // The card can be older than a repository that went off or away since
            if (!isOffered(offer)) {
                showToast({ text: t.noLongerOffered, kind: 'danger' })
                return
            }

            const channel = Repos.pickChannel(listing)
            const version = Repos.versionOfChannel(listing, channel) ?? ''

            Sheets.showBrowsePluginActionSheet({
                entry: {
                    key: id,
                    listing,
                    repoUrl: offer.repoUrl,
                    repoName: offer.repoName,
                    version,
                    channel,
                    size: listing.versions[version]?.size ?? 0,
                },
                onInstall(repo, ref) {
                    // Shows its own errors
                    Repos.installPluginRef(id, repo, ref).catch(() => {})
                },
            })
            return
        }

        // Decided again, as the label of the card can be older than an update or its installation
        const action = actionFor(
            offer.version,
            formatVersion(plugin.manifest.version),
            hasUpdateFor(id),
        )
        if (
            action === 'update' &&
            openSettingsPage(RouteNames[Setting.DuskcordPluginsUpdates])
        )
            return

        Sheets.showPluginOptionsActionSheet(plugin)
    } catch (e) {
        showToast({
            text: t.openFailed(e instanceof Error ? e.message : String(e)),
            kind: 'danger',
        })
    }
}

/** Opens the plugin or theme of the tapped card, and returns whether the card was ours. */
function openTapped(event: unknown) {
    try {
        const tap = readTap(event)
        const item = tap && cards.find(tap.messageId, tap.index)
        if (!item) return false

        if (item.kind === 'plugin') openOffer(item.offer)
        else openTheme(item)
        return true
    } catch {
        return false
    }
}

const withoutHandler: TapHandler = event => {
    openTapped(event)
}

/** Each handler of Discord with our cards taken out. Kept, so the chat gets the same function at every draw. */
const wrappers = new WeakMap<TapHandler, TapHandler>()

function wrapTap(handler: TapHandler | undefined): TapHandler {
    if (typeof handler !== 'function') return withoutHandler

    let wrapper = wrappers.get(handler)
    if (!wrapper) {
        // Discord's handler would look for an invite at the place of our card
        wrapper = (...args) =>
            openTapped(args[0]) ? undefined : handler(...args)
        wrappers.set(handler, wrapper)
    }

    return wrapper
}

watchCatalog()

getModuleWithImportedPath<{ default?: FC<ChatProps> }>(
    Paths.chat,
    ({ default: Chat }) => {
        if (!Chat) return

        beforeJSX(Chat, args => {
            const [type, props, key] = args

            return [
                type,
                {
                    ...props,
                    onTapInviteEmbed: wrapTap(props?.onTapInviteEmbed),
                    onTapInviteEmbedAccept: wrapTap(
                        props?.onTapInviteEmbedAccept,
                    ),
                },
                key,
            ]
        })

        hasTapHook = true
    },
)

getModuleWithImportedPath<{ default?: (...args: unknown[]) => unknown }>(
    Paths.rows,
    exports => {
        if (typeof exports?.default !== 'function') return

        instead(
            exports as { default: (...args: unknown[]) => unknown },
            'default',
            (args, original) => {
                const row = original(...args)

                try {
                    addCards(args[0] as RowOptions, row as Row)
                } catch {
                    // The row of Discord stays as it is
                }

                return row
            },
        )
    },
)
