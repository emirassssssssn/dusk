/**
 * The slash commands that come with Duskcord: `/duskcord`, `/plugins`, `/settings`, `/updates`, `/reload`,
 * `/console`, `/inspect`, `/modules`, `/styles`, `/link` and `/crashlog`.
 *
 * Part of the app and not a plugin. They run on the phone, and nothing goes to Discord unless the user picks
 * the option that sends the answer to the chat.
 */

import { registerCommand } from '@duskcord/commands'
import { ClientInfoModule } from '@duskcord/discord/native'
import { getBridgeInfo } from '@duskcord/modules/native'
import { reloadApp } from '@duskcord/modules/native/app'
import {
    getInternalPluginMeta,
    isDefaultsOnlyBoot,
    isPluginInternal,
    isPluginStarted,
    pList,
} from '@duskcord/plugins/_'
import { formatVersion } from '@duskcord/plugins/utils'
import { getLanguage } from '@duskcord/utils/intl'
import { version as reactVersion } from 'react'
import { Platform } from 'react-native'
import { BuildEnvironment, FullVersion } from '~/constants'
import defer * as Inspector from '~/inspector'
import { t as inspectorTexts } from '~/inspector/messages'
import { t as linkTexts } from '~/link/messages'
import { t as moduleTexts } from '~/module-browser/messages'
import { openSettingsPage } from '~/navigation'
import { RouteNames, Setting } from '~/plugins/start/settings/constants'
import { RouteNames as PluginRouteNames } from '~/plugins/start/settings.plugins/constants'
import { t as styleTexts } from '~/styles/messages'
import { hasUnkeptStyles, setStylesEnabled } from '~/styles/store'
import { t as updateTexts } from '~/updates/messages'
import { formatInfo, formatPluginList } from './info'
import { t } from './messages'
import type { Command } from '@duskcord/commands'
import type { AppFacts, ListedPlugin } from './info'

const isAndroid = Platform.OS === 'android'

/** Reads a fact that may not be there on every phone or version of Discord. */
function attempt<T>(read: () => T): T | undefined {
    try {
        return read()
    } catch {}
}

function readRunningPlugins() {
    const added: ListedPlugin[] = []
    let builtIn = 0

    for (const plugin of pList.values()) {
        if (!isPluginStarted(plugin)) continue

        if (isPluginInternal(getInternalPluginMeta(plugin))) builtIn++
        else
            added.push({
                name: plugin.manifest.name,
                version: formatVersion(plugin.manifest.version),
            })
    }

    return { added, builtIn }
}

function readFacts(): AppFacts {
    const client = attempt(() => ClientInfoModule.getConstants())
    const loader = getBridgeInfo()
    const hermes = attempt(() => HermesInternal.getRuntimeProperties())
    const { major, minor, patch, prerelease } =
        Platform.constants.reactNativeVersion
    const device = Platform.constants as {
        Release?: string
        Version?: number
        Manufacturer?: string
        Model?: string
        systemName?: string
        osVersion?: string
    }
    const { added, builtIn } = readRunningPlugins()

    return {
        duskcord: `${FullVersion} (${BuildEnvironment})`,
        discord:
            client &&
            `${client.Version} (${client.Build}), ${client.ReleaseChannel}`,
        loader: loader ? `${loader.name} ${loader.version}` : undefined,
        reactNative: `${major}.${minor}.${patch}${prerelease ? `-${prerelease}` : ''}`,
        react: reactVersion,
        hermes: hermes
            ? `${hermes['Bytecode Version']} (${hermes.Build})`
            : '?',
        system: isAndroid
            ? `Android ${device.Release} (SDK ${device.Version})`
            : `${device.systemName ?? Platform.OS} ${device.osVersion ?? Platform.Version}`,
        device: isAndroid
            ? [device.Manufacturer, device.Model].filter(Boolean).join(' ')
            : undefined,
        language: getLanguage(),
        runningPlugins: added.length + builtIn,
        addedPlugins: added.length,
    }
}

/** Opens a page of the settings, and tells the user if the app could not. */
function openPage(route: string) {
    if (!openSettingsPage(route)) throw new Error(t.pageDidNotOpen)
}

const pages = [
    ['duskcord', () => 'Duskcord', RouteNames[Setting.Duskcord]],
    ['plugins', () => t.pluginsPage, PluginRouteNames.DuskcordPlugins],
    ['themes', () => t.themesPage, RouteNames[Setting.DuskcordThemes]],
    ['styles', () => styleTexts.styles, RouteNames[Setting.DuskcordStyles]],
    // Only the Android loader has the network engine and saves crashes
    ...(isAndroid
        ? ([
              [
                  'network',
                  () => t.networkPage,
                  RouteNames[Setting.DuskcordNetwork],
              ],
              [
                  'crashlog',
                  () => t.crashLogPage,
                  RouteNames[Setting.DuskcordCrashLog],
              ],
          ] as const)
        : []),
    ['language', () => t.languagePage, RouteNames[Setting.DuskcordLanguage]],
    ['console', () => t.consolePage, RouteNames[Setting.DuskcordConsole]],
    ['modules', () => moduleTexts.modules, RouteNames[Setting.DuskcordModules]],
    // Only the Android loader links to a computer
    ...(isAndroid
        ? ([
              ['link', () => linkTexts.link, RouteNames[Setting.DuskcordLink]],
          ] as const)
        : []),
    ['updates', () => updateTexts.updates, RouteNames[Setting.DuskcordUpdates]],
] as const

const sendOption = {
    name: 'send',
    description: () => t.sendOption,
    type: 'boolean',
} as const

const commands: Command[] = [
    {
        name: 'duskcord',
        description: () => t.infoCommand,
        options: [sendOption],
        execute({ args, reply, send }) {
            const text = formatInfo(readFacts(), t)
            return args.send === true ? send(text) : reply(text)
        },
    },
    {
        name: 'plugins',
        description: () => t.pluginsCommand,
        options: [sendOption],
        execute({ args, reply, send }) {
            const { added, builtIn } = readRunningPlugins()
            const text = formatPluginList(added, builtIn, t)
            return args.send === true ? send(text) : reply(text)
        },
    },
    {
        name: 'settings',
        description: () => t.settingsCommand,
        options: [
            {
                name: 'page',
                description: () => t.pageOption,
                choices: pages.map(([value, name]) => ({ name, value })),
            },
        ],
        execute({ args }) {
            const page = pages.find(([value]) => value === args.page)
            openPage(page?.[2] ?? RouteNames[Setting.Duskcord])
        },
    },
    {
        name: 'updates',
        description: () => updateTexts.updatesCommand,
        execute: () => openPage(RouteNames[Setting.DuskcordUpdates]),
    },
    {
        name: 'reload',
        description: () => t.reloadCommand,
        execute: () => reloadApp(),
    },
    {
        name: 'console',
        description: () => t.consoleCommand,
        execute: () => openPage(RouteNames[Setting.DuskcordConsole]),
    },
    {
        name: 'inspect',
        description: () => inspectorTexts.inspectCommand,
        execute: () => Inspector.openInspector(),
    },
    {
        name: 'modules',
        description: () => moduleTexts.modulesCommand,
        execute: () => openPage(RouteNames[Setting.DuskcordModules]),
    },
    {
        name: 'styles',
        description: () => styleTexts.stylesCommand,
        options: [
            {
                name: 'action',
                description: () => styleTexts.actionOption,
                choices: [
                    { name: () => styleTexts.actionOpen, value: 'open' },
                    { name: () => styleTexts.actionOff, value: 'off' },
                    { name: () => styleTexts.actionOn, value: 'on' },
                ],
            },
        ],
        async execute({ args, reply }) {
            // Works where the page can't help, such as when the rules hide it
            if (args.action === 'off') {
                await setStylesEnabled(false)
                return reply(styleTexts.turnedOff)
            }
            if (args.action === 'on') {
                // Styles can't show in recovery mode
                if (isDefaultsOnlyBoot) return reply(styleTexts.recoveryOn)
                await setStylesEnabled(true)
                return reply(
                    hasUnkeptStyles()
                        ? `${styleTexts.turnedOn} ${styleTexts.tapKeep}`
                        : styleTexts.turnedOn,
                )
            }
            openPage(RouteNames[Setting.DuskcordStyles])
        },
    },
]

if (isAndroid)
    commands.push(
        {
            name: 'crashlog',
            description: () => t.crashLogCommand,
            execute: () => openPage(RouteNames[Setting.DuskcordCrashLog]),
        },
        {
            name: 'link',
            description: () => linkTexts.linkCommand,
            execute: () => openPage(RouteNames[Setting.DuskcordLink]),
        },
    )

// A name that is taken leaves that one command out, and the app starts as always
for (const command of commands)
    try {
        registerCommand(command)
    } catch (error) {
        nativeLoggingHook(
            `Could not add the command /${command.name}: ${error}`,
            2,
        )
    }
