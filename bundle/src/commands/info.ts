// The texts of the info and plugin list commands. Nothing here touches Discord, so tests can run it.

/** What the info command tells about the app on this phone. A fact that is not known is left out. */
export interface AppFacts {
    duskcord: string
    discord?: string
    loader?: string
    reactNative: string
    react: string
    hermes: string
    system: string
    device?: string
    language: string
    runningPlugins: number
    addedPlugins: number
}

export interface InfoLabels {
    loader: string
    system: string
    device: string
    language: string
    plugins: string
    pluginCount(running: number, added: number): string
}

export interface ListedPlugin {
    name: string
    version: string
}

export interface PluginListLabels {
    addedPlugins(count: number): string
    noAddedPlugins: string
    builtInPlugins(count: number): string
    andMore(count: number): string
}

/** Discord cuts a message off after 2000 letters. */
export const MaxListLength = 1800

/**
 * Makes a text safe to send as part of a message.
 *
 * Names of plugins come from their authors. Sent as they are, a name could mention everyone in a server, or
 * change how the rest of the message looks.
 */
export function plain(text: string): string {
    return text
        .replace(/[\r\n]+/g, ' ')
        .replace(/[\\*_~|`>#[\]()]/g, '\\$&')
        .replace(/@/g, '@​')
        .trim()
}

export function formatInfo(facts: AppFacts, labels: InfoLabels): string {
    const rows: [label: string, value: string | undefined][] = [
        ['Discord', facts.discord],
        [labels.loader, facts.loader],
        ['React Native', facts.reactNative],
        ['React', facts.react],
        ['Hermes', facts.hermes],
        [labels.system, facts.system],
        [labels.device, facts.device],
        [labels.language, facts.language],
        [
            labels.plugins,
            labels.pluginCount(facts.runningPlugins, facts.addedPlugins),
        ],
    ]

    return [
        `**Duskcord** ${plain(facts.duskcord)}`,
        ...rows
            .filter(([, value]) => value)
            .map(([label, value]) => `> **${label}:** ${plain(value!)}`),
    ].join('\n')
}

/**
 * Lists the running plugins that the user added, by name, and counts the ones that come with Duskcord.
 * A list that is too long for one message ends with the number of plugins left out.
 */
export function formatPluginList(
    added: readonly ListedPlugin[],
    builtInCount: number,
    labels: PluginListLabels,
    maxLength = MaxListLength,
): string {
    const end = builtInCount > 0 ? labels.builtInPlugins(builtInCount) : ''
    if (!added.length)
        return [labels.noAddedPlugins, end].filter(Boolean).join('\n')

    const sorted = [...added].sort((a, b) =>
        a.name.toLowerCase().localeCompare(b.name.toLowerCase()),
    )
    const lines = [`**${labels.addedPlugins(sorted.length)}**`]
    const fits = (all: string[]) => all.join('\n').length <= maxLength

    for (let index = 0; index < sorted.length; index++) {
        const { name, version } = sorted[index]!
        const line = `> ${plain(name)} \`${plain(version)}\``
        const left = sorted.length - index

        // What still has to fit after this line: the count of the plugins left out, and the end
        const rest = [
            ...(left > 1 ? [`> ${labels.andMore(left - 1)}`] : []),
            ...(end ? [end] : []),
        ]

        if (!fits([...lines, line, ...rest])) {
            lines.push(`> ${labels.andMore(left)}`)
            break
        }

        lines.push(line)
    }

    if (end) lines.push(end)
    return lines.join('\n')
}
