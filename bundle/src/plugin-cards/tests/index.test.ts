import { beforeEach, describe, expect, test, vi } from 'vitest'

interface Offer {
    id: string
    url: string
    version: string
    repoUrl: string
    repoName: string | null
    listing: {
        id: string
        name: string
        author?: string
        channels: Record<string, string>
        order: string[]
        versions: Record<string, { url: string; size: number }>
    }
}

interface ThemeItem {
    theme: { id: string; name: string; version: string; author?: string }
    offer?: { repoUrl: string; url?: string }
}

type Handler = (...args: unknown[]) => unknown
type RowBuilder = (options: unknown) => { codedLinks?: unknown }

const state = vi.hoisted(() => ({
    /** Callbacks of the modules that the hook waits for, by their path. */
    waiting: new Map<string, (exports: unknown) => void>(),
    /** The hook on the chat component. */
    beforeChat: undefined as
        | ((args: [unknown, Record<string, unknown>, unknown]) => unknown[])
        | undefined,
    offers: new Map<string, unknown>(),
    /** Offers whose repository went off since their card was made. */
    gone: new Set<unknown>(),
    findFails: false,
    isOn: true,
    theme: 'dark',
    hasDiscordPalette: true,
    paletteThemes: [] as unknown[],
    installed: new Map<string, { manifest: { version: { nums: number[] } } }>(),
    updates: null as { id: string }[] | null,
    toasts: [] as { text: string; kind?: string }[],
    browseSheets: [] as { entry: { key: string }; onInstall: Handler }[],
    optionSheets: [] as unknown[],
    pages: [] as string[],
    canNavigate: true,
    installs: [] as unknown[][],
    /** The switch of the theme cards. The one of the plugin cards is {@link isOn}. */
    areThemeCardsOn: true,
    /** The themes that a message has cards for, by the ID of the message. */
    themeItems: new Map<string, ThemeItem[]>(),
    /** The places that the themes got, each time the cards asked. */
    themeRooms: [] as number[],
    themesFail: false,
    /** Themes whose repository went off since their card was made, by their ID. */
    goneThemes: new Set<string>(),
    themeSheets: [] as unknown[],
    themeSheetFails: false,
}))

vi.mock('@duskcord/discord/common/tokens', () => ({
    Tokens: {
        default: {
            colors: new Proxy({}, { get: (_, name) => name }),
            unsafe_rawColors: new Proxy({}, { get: () => '#ffffff' }),
            internal: { resolveSemanticColor: () => '#101010' },
        },
    },
}))

vi.mock('@duskcord/discord/flux', () => ({
    Stores: {
        ThemeStore: {
            get theme() {
                return state.theme
            },
        },
    },
}))

vi.mock('@duskcord/discord/utils/modules/finders', () => ({
    getModuleWithImportedPath(
        path: string,
        callback: (exports: unknown) => void,
    ) {
        state.waiting.set(path, callback)
    },
    lookupModuleWithImportedPath(path: string) {
        if (
            !state.hasDiscordPalette ||
            !path.endsWith('getEmbedThemeColors.tsx')
        )
            return []

        return [
            {
                default(theme: unknown) {
                    state.paletteThemes.push(theme)
                    return {
                        baseColors: {
                            backgroundColor: 1,
                            borderColor: 2,
                            headerColor: 3,
                            thumbnailCornerRadius: 15,
                        },
                        colors: { titleColor: 4 },
                    }
                },
            },
            7,
        ]
    },
}))

vi.mock('@duskcord/patcher', () => ({
    instead(
        parent: Record<string, Handler>,
        key: string,
        hook: (args: unknown[], original: Handler) => unknown,
    ) {
        const original = parent[key]!
        parent[key] = (...args) => hook(args, original)
    },
}))

vi.mock('@duskcord/plugins/_', () => ({ pList: state.installed }))

vi.mock('@duskcord/react/jsx-runtime', () => ({
    beforeJSX(_: unknown, hook: typeof state.beforeChat) {
        state.beforeChat = hook
    },
}))

vi.mock('@duskcord/ui', () => ({
    showToast(toast: { text: string; kind?: string }) {
        state.toasts.push(toast)
    },
}))

// The color of the buttons of the theme `dusk` is a number of its own, to tell it from the palette
vi.mock('react-native', () => ({
    processColor: (color: unknown) => (color === '#c4a7e7' ? 42 : 5),
}))

// The tests have no `~` paths, so stand-ins for the parts of the app that the cards open
vi.mock('~/navigation', () => ({
    openSettingsPage(route: string) {
        if (state.canNavigate) state.pages.push(route)
        return state.canNavigate
    },
}))

vi.mock('~/plugins/start/settings.plugins/constants', () => ({
    Setting: { DuskcordPluginsUpdates: 'updates' },
    RouteNames: { updates: 'PluginUpdatesRoute' },
}))

vi.mock('~/plugins/start/settings.plugins/utils/repos', () => ({
    pickChannel: () => 'latest',
    versionOfChannel: (listing: Offer['listing']) => listing.channels.latest,
    async installPluginRef(...args: unknown[]) {
        state.installs.push(args)
        return true
    },
}))

vi.mock('~/plugins/start/settings.plugins/utils/sheets', () => ({
    showBrowsePluginActionSheet(sheet: (typeof state.browseSheets)[number]) {
        state.browseSheets.push(sheet)
    },
    showPluginOptionsActionSheet(plugin: unknown) {
        state.optionSheets.push(plugin)
    },
}))

vi.mock('~/plugins/start/settings.plugins/utils/updates', () => ({
    updatesStore: { getState: () => ({ updates: state.updates }) },
}))

vi.mock('~/preferences', () => ({
    preferences: {
        get: (key: string) =>
            key === 'themeCards' ? state.areThemeCardsOn : state.isOn,
    },
}))

vi.mock('~/themes/cards', () => ({
    themeCardsOf(message: { id?: unknown }, room: number) {
        if (state.themesFail) throw new Error('The themes broke')
        state.themeRooms.push(room)
        return (state.themeItems.get(String(message.id)) ?? []).slice(0, room)
    },
    currentItemOf: (item: ThemeItem) =>
        state.goneThemes.has(item.theme.id)
            ? undefined
            : { theme: item.theme, offer: item.offer },
}))

vi.mock('~/themes/store', () => ({
    previewTheme: (theme: ThemeItem['theme']) => [
        theme.id === 'dusk' ? '#c4a7e7' : null,
    ],
}))

vi.mock('~/themes/ui/messages', () => import('../../themes/ui/messages'))

vi.mock('~/themes/ui/ThemeDetailsSheet', () => ({
    openThemeDetails(props: unknown) {
        if (state.themeSheetFails) throw new Error('The sheet broke')
        state.themeSheets.push(props)
    },
}))

vi.mock('../catalog', () => ({
    watchCatalog() {},
    hasOffers: () => state.offers.size > 0,
    findOffer(link: string) {
        if (state.findFails) throw new Error('The catalog broke')
        return state.offers.get(link)
    },
    isOffered: (offer: unknown) => !state.gone.has(offer),
}))

const Zip = 'https://example.com/plugins/notes-1.1.0.zip'
const ChatPath = 'modules/chat/native/Chat.android.tsx'
const RowsPath = 'modules/messages/native/renderer/createMessageContent.tsx'

const offer = (given: Partial<Offer> = {}): Offer => ({
    id: 'notes',
    url: Zip,
    version: '1.1.0',
    repoUrl: 'https://example.com/plugins/index.json',
    repoName: 'Example',
    listing: {
        id: 'notes',
        name: 'Notes',
        // The form of a manifest, with the Discord ID of the author
        author: 'someone <123456789012345678>',
        channels: { latest: '1.1.0' },
        order: ['1.1.0'],
        versions: { '1.1.0': { url: Zip, size: 2048 } },
    },
    ...given,
})

/** What the chat gives for the row of a message. */
const rowOptions = (given: Record<string, unknown> = {}) => ({
    message: { id: '100', content: `Try this: ${Zip}` },
    options: { renderCodedLinks: true },
    ...given,
})

const tap = (index: number, messageId = '100') => ({
    nativeEvent: { messageId, index },
})

/**
 * Starts the cards like the app does, with Discord's row builder and chat loaded.
 *
 * @param own The cards that Discord itself makes for every row.
 */
async function start({ own = [] as unknown[], withChat = true } = {}) {
    vi.resetModules()
    await import('../index')

    const discordTap = vi.fn()
    const discordAccept = vi.fn()

    // Discord makes a new array of its own cards for every row
    const rows = { default: (() => ({ codedLinks: [...own] })) as RowBuilder }
    state.waiting.get(RowsPath)!(rows)
    if (withChat) state.waiting.get(ChatPath)!({ default: () => null })

    const draw = (props: Record<string, unknown> = {}) =>
        state.beforeChat!([
            'Chat',
            {
                onTapInviteEmbed: discordTap,
                onTapInviteEmbedAccept: discordAccept,
                ...props,
            },
            null,
        ])[1] as { onTapInviteEmbed: Handler; onTapInviteEmbedAccept: Handler }

    return {
        /** Builds the row of a message like the chat does. */
        build: (options: unknown) => rows.default(options),
        draw,
        discordTap,
        discordAccept,
    }
}

beforeEach(() => {
    state.waiting.clear()
    state.beforeChat = undefined
    state.offers = new Map([[Zip, offer()]])
    state.gone.clear()
    Object.assign(state, {
        findFails: false,
        isOn: true,
        theme: 'dark',
        hasDiscordPalette: true,
        updates: null,
        canNavigate: true,
        areThemeCardsOn: true,
        themesFail: false,
        themeSheetFails: false,
    })
    state.themeItems.clear()
    state.themeRooms.length = 0
    state.goneThemes.clear()
    state.themeSheets.length = 0
    state.paletteThemes.length = 0
    state.installed.clear()
    state.toasts.length = 0
    state.browseSheets.length = 0
    state.optionSheets.length = 0
    state.pages.length = 0
    state.installs.length = 0
})

describe('the row of a message', () => {
    test('gets a card for a link to a plugin', async () => {
        const { build } = await start()
        const row = build(rowOptions())

        expect(row.codedLinks).toEqual([
            expect.objectContaining({
                headerText: 'DUSKCORD PLUGIN',
                titleText: 'Notes',
                subtitle: 'Version 1.1.0 by someone',
                acceptLabelText: 'Install',
                backgroundColor: 1,
                borderColor: 2,
                headerColor: 3,
                type: 0,
            }),
        ])
    })

    test('keeps the cards of Discord first', async () => {
        const invite = { headerText: 'INVITE' }
        const { build } = await start({ own: [invite] })
        const row = build(rowOptions()) as {
            codedLinks: { headerText: string }[]
        }

        expect(row.codedLinks.map(card => card.headerText)).toEqual([
            'INVITE',
            'DUSKCORD PLUGIN',
        ])
    })

    test('stays as it is without a link to a plugin', async () => {
        const { build } = await start({ own: [{ headerText: 'INVITE' }] })

        expect(
            build(rowOptions({ message: { id: '100', content: 'hello' } })),
        ).toEqual({ codedLinks: [{ headerText: 'INVITE' }] })
        expect(
            build(
                rowOptions({
                    message: { id: '100', content: 'https://example.com/x' },
                }),
            ),
        ).toEqual({ codedLinks: [{ headerText: 'INVITE' }] })
    })

    test.each([
        [
            'a view that shows no cards',
            { options: { renderCodedLinks: false } },
        ],
        ['a view that says nothing about cards', { options: {} }],
        ['a row without the choices of its view', { options: undefined }],
        ['the preview of a reply', { isInlineReplyPreview: true }],
        ['a row with the text alone', { renderContentOnly: true }],
        ['a forward', { messageForward: {} }],
    ])('gets no card in %s', async (_, given) => {
        const { build } = await start()

        expect(build(rowOptions(given))).toEqual({ codedLinks: [] })
    })

    test('gets no card while the switch is off', async () => {
        state.isOn = false
        const { build } = await start()

        expect(build(rowOptions())).toEqual({ codedLinks: [] })
    })

    test('gets no card before the taps on cards arrive', async () => {
        const { build } = await start({ withChat: false })

        expect(build(rowOptions())).toEqual({ codedLinks: [] })
    })

    test('gets no card if Discord made no list of cards', async () => {
        vi.resetModules()
        await import('../index')
        const rows = { default: (() => ({})) as RowBuilder }
        state.waiting.get(RowsPath)!(rows)
        state.waiting.get(ChatPath)!({ default: () => null })

        expect(rows.default(rowOptions())).toEqual({})
    })

    test('stays the row of Discord if the cards fail', async () => {
        state.findFails = true
        const { build } = await start({ own: [{ headerText: 'INVITE' }] })

        expect(build(rowOptions())).toEqual({
            codedLinks: [{ headerText: 'INVITE' }],
        })
    })

    test('names no author for a plugin without one', async () => {
        const nameless = offer()
        nameless.listing.author = undefined
        state.offers = new Map([[Zip, nameless]])
        const { build } = await start()

        expect(build(rowOptions()).codedLinks).toEqual([
            expect.objectContaining({ subtitle: 'Version 1.1.0' }),
        ])
    })

    test('says what its button does for a plugin that is installed', async () => {
        state.installed.set('notes', {
            manifest: { version: { nums: [1, 0, 0] } },
        })
        const { build } = await start()
        const label = () =>
            (
                build(rowOptions()).codedLinks as { acceptLabelText: string }[]
            )[0]!.acceptLabelText

        // The plugin manager did not look for updates yet
        expect(label()).toBe('Open')

        state.updates = [{ id: 'other' }]
        expect(label()).toBe('Open')

        state.updates = [{ id: 'notes' }]
        expect(label()).toBe('Update')

        state.installed.set('notes', {
            manifest: { version: { nums: [1, 1, 0] } },
        })
        expect(label()).toBe('Open')
    })
})

describe('the colors of a card', () => {
    test('are the ones of the theme of the app', async () => {
        state.theme = 'midnight'
        const { build } = await start()
        build(rowOptions())

        expect(state.paletteThemes).toEqual(['midnight'])
    })

    test('are the ones of the theme that a view asks for', async () => {
        const { build } = await start()
        build(
            rowOptions({
                options: { renderCodedLinks: true, forcedTheme: 'light' },
            }),
        )

        expect(state.paletteThemes).toEqual(['light'])
    })

    test('are made here until Discord loaded its own', async () => {
        state.hasDiscordPalette = false
        const { build } = await start()

        expect(build(rowOptions()).codedLinks).toEqual([
            expect.objectContaining({
                headerText: 'DUSKCORD PLUGIN',
                backgroundColor: 5,
                borderColor: 5,
                headerColor: 5,
            }),
        ])
    })
})

describe('a tap', () => {
    test('on our card opens the plugin and never installs by itself', async () => {
        const { build, draw, discordTap } = await start()
        build(rowOptions())

        draw().onTapInviteEmbed(tap(0))

        expect(discordTap).not.toHaveBeenCalled()
        expect(state.browseSheets).toHaveLength(1)
        expect(state.browseSheets[0]!.entry).toMatchObject({
            key: 'notes',
            version: '1.1.0',
            size: 2048,
        })
        expect(state.installs).toEqual([])

        // The press on the button of the sheet, which leads to the question of the plugin manager
        state.browseSheets[0]!.onInstall('repo', 'ref')
        expect(state.installs).toEqual([['notes', 'repo', 'ref']])
    })

    test('on the button of our card does the same', async () => {
        const { build, draw, discordAccept } = await start()
        build(rowOptions())

        draw().onTapInviteEmbedAccept(tap(0))

        expect(discordAccept).not.toHaveBeenCalled()
        expect(state.browseSheets).toHaveLength(1)
        expect(state.installs).toEqual([])
    })

    test('on a card of Discord goes to Discord', async () => {
        const { build, draw, discordTap } = await start({
            own: [{ headerText: 'INVITE' }],
        })
        build(rowOptions())
        const event = tap(0)

        draw().onTapInviteEmbed(event, 'more')

        expect(discordTap).toHaveBeenCalledWith(event, 'more')
        expect(state.browseSheets).toEqual([])

        draw().onTapInviteEmbed(tap(1))
        expect(discordTap).toHaveBeenCalledTimes(1)
        expect(state.browseSheets).toHaveLength(1)
    })

    test('on a card of a message without our cards goes to Discord', async () => {
        const { build, draw, discordTap } = await start()
        build(rowOptions())

        draw().onTapInviteEmbed(tap(0, '999'))
        draw().onTapInviteEmbed({ nativeEvent: {} })
        draw().onTapInviteEmbed(undefined)

        expect(discordTap).toHaveBeenCalledTimes(3)
        expect(state.browseSheets).toEqual([])
    })

    test('still finds the card of the chat after another view drew the message', async () => {
        const { build, draw, discordTap } = await start({
            own: [{ headerText: 'INVITE' }],
        })
        build(rowOptions())
        // A list of pinned messages, which shows no cards and so has other places for them
        build(rowOptions({ options: { renderCodedLinks: false } }))

        draw().onTapInviteEmbed(tap(1))
        expect(state.browseSheets).toHaveLength(1)

        draw().onTapInviteEmbed(tap(0))
        expect(discordTap).toHaveBeenCalledTimes(1)
    })

    test('goes to Discord again once the message lost its card', async () => {
        const { build, draw, discordTap } = await start()
        build(rowOptions())

        // An edit took the link away
        build(rowOptions({ message: { id: '100', content: 'never mind' } }))
        draw().onTapInviteEmbed(tap(0))

        expect(discordTap).toHaveBeenCalledTimes(1)
        expect(state.browseSheets).toEqual([])
    })

    test('goes to Discord again once the switch went off', async () => {
        const { build, draw, discordTap } = await start()
        build(rowOptions())

        state.isOn = false
        build(rowOptions())
        draw().onTapInviteEmbed(tap(0))

        expect(discordTap).toHaveBeenCalledTimes(1)
        expect(state.browseSheets).toEqual([])
    })

    test('opens the plugin that is installed', async () => {
        const plugin = { manifest: { version: { nums: [1, 1, 0] } } }
        state.installed.set('notes', plugin)
        const { build, draw } = await start()
        build(rowOptions())

        draw().onTapInviteEmbed(tap(0))

        expect(state.optionSheets).toEqual([plugin])
        expect(state.pages).toEqual([])
    })

    test('opens the updates of the plugins if the plugin manager lists one', async () => {
        state.installed.set('notes', {
            manifest: { version: { nums: [1, 0, 0] } },
        })
        state.updates = [{ id: 'notes' }]
        const { build, draw } = await start()
        build(rowOptions())

        draw().onTapInviteEmbed(tap(0))

        expect(state.pages).toEqual(['PluginUpdatesRoute'])
        expect(state.optionSheets).toEqual([])
    })

    test('opens the plugin if the page of the updates can not open', async () => {
        const plugin = { manifest: { version: { nums: [1, 0, 0] } } }
        state.installed.set('notes', plugin)
        state.updates = [{ id: 'notes' }]
        state.canNavigate = false
        const { build, draw } = await start()
        build(rowOptions())

        draw().onTapInviteEmbed(tap(0))

        expect(state.optionSheets).toEqual([plugin])
    })

    test('says so if no repository offers the plugin anymore', async () => {
        const { build, draw } = await start()
        build(rowOptions())

        // The user turned the repository off, and the card is still on screen
        state.gone.add(state.offers.get(Zip))
        draw().onTapInviteEmbed(tap(0))

        expect(state.browseSheets).toEqual([])
        expect(state.toasts).toEqual([
            expect.objectContaining({ kind: 'danger' }),
        ])
    })

    test('works without a handler of Discord', async () => {
        const { build, draw } = await start()
        build(rowOptions())

        const props = draw({
            onTapInviteEmbed: undefined,
            onTapInviteEmbedAccept: undefined,
        })
        props.onTapInviteEmbed(tap(0))
        props.onTapInviteEmbedAccept(tap(5))

        expect(state.browseSheets).toHaveLength(1)
    })

    test('gives the chat the same functions at every draw', async () => {
        const { draw } = await start()
        const first = draw()
        const second = draw()

        expect(second.onTapInviteEmbed).toBe(first.onTapInviteEmbed)
        expect(second.onTapInviteEmbedAccept).toBe(first.onTapInviteEmbedAccept)
        expect(first.onTapInviteEmbed).not.toBe(first.onTapInviteEmbedAccept)
    })
})

const theme = (id = 'dusk', given: Partial<ThemeItem['theme']> = {}) => ({
    id,
    name: 'Dusk',
    version: '1.0.0',
    author: 'someone',
    ...given,
})

const RepoUrl = 'https://example.com/themes/index.json'

/** The row of a message with a theme and no link to a plugin. */
const themeRow = (given: Record<string, unknown> = {}) =>
    rowOptions({ message: { id: '200', content: 'my theme' }, ...given })

describe('the card of a theme', () => {
    test('has its name, its version and the color of its buttons', async () => {
        state.themeItems.set('200', [{ theme: theme() }])
        const { build } = await start()

        expect(build(themeRow()).codedLinks).toEqual([
            expect.objectContaining({
                headerText: 'DUSKCORD THEME',
                titleText: 'Dusk',
                subtitle: 'Version 1.0.0 by someone',
                thumbnailText: 'D',
                thumbnailBackgroundColor: 42,
                acceptLabelText: 'View',
                backgroundColor: 1,
                borderColor: 2,
                headerColor: 3,
                type: 0,
            }),
        ])
    })

    test('names no author for a theme without one, and keeps the colors of the palette', async () => {
        state.themeItems.set('200', [
            { theme: theme('mist', { name: 'Mist', author: undefined }) },
        ])
        const { build } = await start()
        const [card] = build(themeRow()).codedLinks as Record<string, unknown>[]

        expect(card).toMatchObject({
            titleText: 'Mist',
            subtitle: 'Version 1.0.0',
        })
        expect(card).not.toHaveProperty('thumbnailBackgroundColor')
    })

    test('comes after the cards of plugins, in the places that are left', async () => {
        state.themeItems.set('100', [
            { theme: theme('dusk') },
            { theme: theme('mist', { name: 'Mist' }) },
            { theme: theme('fog', { name: 'Fog' }) },
        ])
        const { build } = await start({ own: [{ headerText: 'INVITE' }] })
        const row = build(rowOptions()) as {
            codedLinks: { headerText: string; titleText?: string }[]
        }

        expect(
            row.codedLinks.map(card => card.titleText ?? card.headerText),
        ).toEqual(['INVITE', 'Notes', 'Dusk', 'Mist'])
        expect(state.themeRooms).toEqual([2])
    })

    test('does not show while its switch is off, and the plugins keep theirs', async () => {
        state.areThemeCardsOn = false
        state.themeItems.set('100', [{ theme: theme() }])
        const { build } = await start()
        const row = build(rowOptions()) as {
            codedLinks: { headerText: string }[]
        }

        expect(row.codedLinks.map(card => card.headerText)).toEqual([
            'DUSKCORD PLUGIN',
        ])
        expect(state.themeRooms).toEqual([])
    })

    test('shows while the switch of the plugin cards is off', async () => {
        state.isOn = false
        state.themeItems.set('100', [{ theme: theme() }])
        const { build } = await start()
        const row = build(rowOptions()) as {
            codedLinks: { headerText: string }[]
        }

        expect(row.codedLinks.map(card => card.headerText)).toEqual([
            'DUSKCORD THEME',
        ])
        expect(state.themeRooms).toEqual([3])
    })

    test('does not show in a view that shows no cards', async () => {
        state.themeItems.set('200', [{ theme: theme() }])
        const { build } = await start()

        expect(
            build(themeRow({ options: { renderCodedLinks: false } })),
        ).toEqual({ codedLinks: [] })
    })

    test('leaves the row of Discord if the themes fail', async () => {
        state.themesFail = true
        const { build } = await start({ own: [{ headerText: 'INVITE' }] })

        expect(build(themeRow())).toEqual({
            codedLinks: [{ headerText: 'INVITE' }],
        })
    })
})

describe('a tap on the card of a theme', () => {
    test('opens the theme of a code block, and never turns it on', async () => {
        const dusk = theme()
        state.themeItems.set('200', [{ theme: dusk }])
        const { build, draw, discordTap } = await start()
        build(themeRow())

        draw().onTapInviteEmbed(tap(0, '200'))

        expect(discordTap).not.toHaveBeenCalled()
        expect(state.themeSheets).toEqual([
            { theme: dusk, source: { kind: 'chat' } },
        ])
        expect(state.browseSheets).toEqual([])
    })

    test('opens the theme of a repository with the repository', async () => {
        const dusk = theme()
        const offer = { repoUrl: RepoUrl, url: 'https://example.com/dusk.json' }
        state.themeItems.set('200', [{ theme: dusk, offer }])
        const { build, draw, discordAccept } = await start()
        build(themeRow())

        draw().onTapInviteEmbedAccept(tap(0, '200'))

        expect(discordAccept).not.toHaveBeenCalled()
        expect(state.themeSheets).toEqual([{ theme: dusk, offer }])
    })

    test('finds the card of a theme after the card of a plugin', async () => {
        const dusk = theme()
        state.themeItems.set('100', [{ theme: dusk }])
        const { build, draw } = await start()
        build(rowOptions())

        draw().onTapInviteEmbed(tap(1))
        expect(state.themeSheets).toEqual([
            { theme: dusk, source: { kind: 'chat' } },
        ])

        draw().onTapInviteEmbed(tap(0))
        expect(state.browseSheets).toHaveLength(1)
    })

    test('says so if no repository offers the theme anymore', async () => {
        state.themeItems.set('200', [
            { theme: theme(), offer: { repoUrl: RepoUrl } },
        ])
        const { build, draw } = await start()
        build(themeRow())

        state.goneThemes.add('dusk')
        draw().onTapInviteEmbed(tap(0, '200'))

        expect(state.themeSheets).toEqual([])
        expect(state.toasts).toEqual([
            {
                text: 'None of your repositories that are turned on offers this theme anymore.',
                kind: 'danger',
            },
        ])
    })

    test("says so if the sheet can't open", async () => {
        state.themeSheetFails = true
        state.themeItems.set('200', [{ theme: theme() }])
        const { build, draw, discordTap } = await start()
        build(themeRow())

        draw().onTapInviteEmbed(tap(0, '200'))

        expect(discordTap).not.toHaveBeenCalled()
        expect(state.toasts).toEqual([
            {
                text: "Couldn't open the theme. The sheet broke",
                kind: 'danger',
            },
        ])
    })

    test('goes to Discord again once the switch went off', async () => {
        state.themeItems.set('200', [{ theme: theme() }])
        const { build, draw, discordTap } = await start()
        build(themeRow())

        state.areThemeCardsOn = false
        build(themeRow())
        draw().onTapInviteEmbed(tap(0, '200'))

        expect(discordTap).toHaveBeenCalledTimes(1)
        expect(state.themeSheets).toEqual([])
    })
})
