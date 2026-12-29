import { existsSync } from 'fs'
import { readFile, writeFile } from 'fs/promises'
import { getPluginContributorName } from '../../lib/plugins/src/utils'

// Runs in the Plugins workflow, see docs/plugins.md

const MaxAttempts = 5
const Color = 0xff5c35

const WebhookRegex =
    /^https:\/\/(?:(?:canary|ptb)\.)?discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+$/

/** What this needs from the `index.json` of a plugin repository. */
export interface Repository {
    plugins: Record<string, Listing>
}

interface Listing {
    name: string
    description?: string
    author?: string
    contributors?: string[]
    channels: { latest: string }
    versions: Record<string, { url: string }>
}

/** What this needs from the `index.json` of a repository with themes. */
export interface ThemeRepository {
    themes?: Record<string, ThemeEntry>
}

interface ThemeEntry {
    theme: AnnouncedTheme
    url?: string
}

interface AnnouncedTheme {
    name: string
    version: string
    description?: string
    author?: string
    palette?: { accent?: string }
    settings?: { id: string; type: string; default?: unknown }[]
}

/** The versions already in the channel, by the ID of the plugin or theme. */
export type Announced = Record<string, string[]>

type Send = (message: object) => Promise<void>

/**
 * Sends a message for every plugin version that isn't in the channel yet.
 *
 * @param announced Gets every version right after its message was sent, so a later failure never repeats it.
 * @returns How many messages were sent.
 */
export async function announce(
    { plugins }: Repository,
    announced: Announced,
    send: Send,
): Promise<number> {
    let sent = 0

    for (const [id, plugin] of Object.entries(plugins)) {
        const known = announced[id] ?? []
        const { latest } = plugin.channels
        if (known.includes(latest)) continue

        await send(createMessage(plugin, known.length > 0))
        announced[id] = [...known, latest]
        sent++
    }

    return sent
}

/**
 * Sends a message for every theme version that isn't in the channel yet, like {@link announce} does for plugins.
 *
 * @returns How many messages were sent.
 */
export async function announceThemes(
    { themes = {} }: ThemeRepository,
    announced: Announced,
    send: Send,
): Promise<number> {
    let sent = 0

    for (const [id, { theme, url }] of Object.entries(themes)) {
        const known = announced[id] ?? []
        if (known.includes(theme.version)) continue

        await send(createThemeMessage(theme, url, known.length > 0))
        announced[id] = [...known, theme.version]
        sent++
    }

    return sent
}

/** The color of a theme's buttons as a number, also from the default of a setting that it names. */
function accentOf({ palette, settings }: AnnouncedTheme) {
    let accent: unknown = palette?.accent
    const setting = /^var\(\s*--([a-z0-9-]+)\s*\)$/.exec(String(accent))?.[1]
    if (setting)
        accent = settings?.find(
            ({ id, type }) => id === setting && type === 'color',
        )?.default

    return typeof accent === 'string' && /^#[0-9a-f]{6}$/i.test(accent)
        ? Number.parseInt(accent.slice(1), 16)
        : undefined
}

export function createThemeMessage(
    theme: AnnouncedTheme,
    url: string | undefined,
    isUpdate: boolean,
) {
    const { name, description, author, version } = theme

    const fields = [
        { name: 'Version', value: version, inline: true },
        {
            name: 'Add',
            value: `In Duskcord, open **Settings** > **Themes** > **Browse themes**, and search for it.${url ? `\n[Download the theme file](${url})` : ''}`,
        },
    ]
    if (author)
        fields.unshift({
            name: 'Author',
            value: escapeText(author, 1024),
            inline: true,
        })

    return {
        embeds: [
            {
                author: { name: isUpdate ? 'Theme update' : 'New theme' },
                title: escapeText(name, 256),
                description: description && escapeText(description, 4096),
                color: accentOf(theme) ?? Color,
                fields,
            },
        ],
        // Nothing that a theme's author writes can ping anyone
        allowed_mentions: { parse: [] },
    }
}

export function createMessage(plugin: Listing, isUpdate: boolean) {
    const { name, description, author, contributors = [], channels } = plugin
    const { url } = plugin.versions[channels.latest]
    const people = [author ?? [], contributors]
        .flat()
        .map(getPluginContributorName)

    const fields = [
        { name: 'Version', value: channels.latest, inline: true },
        {
            name: 'Install',
            value: `In Duskcord, open **Settings** > **Plugins**, tap **+**, and search for it.\n[Download the ZIP file](${url})`,
        },
    ]
    if (people.length)
        fields.unshift({
            name: 'Author',
            value: escapeText(people.join(', '), 1024),
            inline: true,
        })

    return {
        embeds: [
            {
                author: { name: isUpdate ? 'Plugin update' : 'New plugin' },
                title: escapeText(name, 256),
                description: description && escapeText(description, 4096),
                color: Color,
                fields,
            },
        ],
        // Nothing that a plugin's author writes can ping anyone
        allowed_mentions: { parse: [] },
    }
}

/** Shows text from a manifest as it is, within Discord's limits. */
function escapeText(text: string, max: number) {
    const escaped = text.replace(/[\\*_~`|[\]<>]/g, '\\$&')
    if (escaped.length <= max) return escaped
    return `${escaped.slice(0, max - 1).replace(/\\+$/, '')}…`
}

/** Creates a function that sends messages to a channel's webhook. */
export function createSender(
    webhook: string,
    wait = (ms: number) => new Promise<void>(done => setTimeout(done, ms)),
): Send {
    // Never in an error, as anyone who has the address can write in the channel
    if (!WebhookRegex.test(webhook))
        throw new Error('The webhook must be an address of a Discord webhook')

    return async message => {
        for (let attempt = 1; ; attempt++) {
            // With "wait", Discord answers after the message is in the channel
            const response = await fetch(`${webhook}?wait=true`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(message),
            }).catch(() => {
                throw new Error('Could not connect to Discord')
            })
            const body = await response.text()
            if (response.ok) return

            if (response.status !== 429 || attempt === MaxAttempts)
                throw new Error(`Discord: ${response.status} ${body}`)

            const seconds = Number(response.headers.get('Retry-After')) || 1
            await wait(seconds * 1000)
        }
    }
}

async function main(args: string[]) {
    // The themes go to a channel of their own
    const isThemes = args[0] === '--themes'
    const [indexFile, announcedFile, outFile] = isThemes ? args.slice(1) : args
    if (!outFile)
        throw new Error(
            'Usage: announce.ts [--themes] <index> <announced> <new announced>',
        )

    const webhook = isThemes
        ? process.env.DISCORD_THEMES_WEBHOOK
        : process.env.DISCORD_PLUGINS_WEBHOOK
    const send = createSender(webhook?.trim() ?? '')
    const index = JSON.parse(await readFile(indexFile, 'utf8'))
    const announced: Announced = existsSync(announcedFile)
        ? JSON.parse(await readFile(announcedFile, 'utf8'))
        : {}
    const before = JSON.stringify(announced)

    try {
        const sent = await (isThemes ? announceThemes : announce)(
            index,
            announced,
            send,
        )
        console.info(`Sent ${sent} message(s) to Discord`)
    } finally {
        // Also after a failure, so the next run only sends the rest
        if (JSON.stringify(announced) !== before)
            await writeFile(outFile, `${JSON.stringify(announced, null, 2)}\n`)
    }
}

if (import.meta.main)
    main(process.argv.slice(2)).catch(error => {
        console.error(error.message)
        process.exitCode = 1
    })
