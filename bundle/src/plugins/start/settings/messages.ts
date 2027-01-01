import { defineMessages, defineTranslations } from '@duskcord/utils/intl'
import tr, { nativeTr } from './messages.tr'

export const en = {
    // Rows of the Duskcord page
    loader: 'Loader',
    reloadApp: 'Reload App',
    crashLog: 'Crash log',
    whyDiscordClosed: 'Why Discord closed',
    developerMode: 'Developer Mode',
    unavailableInRecovery: 'Unavailable in Recovery Mode. Reload to exit.',
    developerModeDescription:
        'Exposes internal Duskcord APIs for development purposes. Makes client mod detection easier. Use with caution.',
    developerModeFailed: (reason: string) =>
        `Failed to toggle Developer Mode: ${reason}`,
    discordServer: 'Discord Server',
    license: 'License',
    licenseFailed: 'Failed to load license.',
    fetching: 'Fetching...',
    network: 'Network',
    setupGuide: 'Setup Guide',
    setupGuideDescription: 'Choose a theme, plugins, and network help again.',
    setupGuideMissing: 'This version of Discord lacks a part of it.',
    setupGuideFailed: (reason: string) =>
        `Couldn't open the setup guide. ${reason}`,
    sourceCode: 'Source Code',
    themes: 'Themes',
    language: 'Language',
    sameAsDiscord: 'Same as Discord',
    languageDescription:
        "The language of Duskcord's own texts. Plugins from others keep theirs.",
    languageFailed: (reason: string) => `Couldn't save the language. ${reason}`,

    // Duskcord page
    features: 'Features',
    versions: 'Versions',
    troubleshooting: 'Troubleshooting',
    actions: 'Actions',
    developer: 'Developer',
    tagline:
        'Plugins and more for Discord on your phone. By emirassn, based on Valenced.',

    // Shared
    copied: 'Copied to clipboard',
    // Discord's Phoenix client has no React Native and no Hermes. These say what Duskcord runs on there.
    phoenixLayer: "Duskcord's own layer for Phoenix",
    phoenixEngine: "QuickJS, Duskcord's own engine",
    close: 'Close',
    cancel: 'Cancel',
    copy: 'Copy',

    // Network page
    statusInitializing: 'Initializing',
    statusActive: 'Active',
    statusDisabled: 'Disabled',
    statusPermissionRequired: 'Permission Required',
    statusConnectionFailed: 'Connection Failed',
    statusUnsupportedNetwork: 'Unsupported Network',
    proxyOn: 'On',
    proxyOff: 'Off',
    proxyReplaced: 'Another one is in use',
    proxyFailed: 'Could not start',
    loadingDiagnostics: 'Loading diagnostics...',
    engine: 'Engine',
    connectOnBlocked: 'Connect on networks that block Discord',
    connectOnBlockedDescription:
        "Changes how the start of Discord's connections is sent, only where the direct way is blocked. Other apps are not affected.",
    allowSecureDns: 'Allow secure DNS',
    allowSecureDnsDescription:
        "Looks up Discord's servers at Cloudflare, Google, or AdGuard when the network gives wrong addresses.",
    connection: 'Connection',
    dnsResolution: 'DNS resolution',
    mediaCdn: 'Media (CDN)',
    lastCheck: 'Last check',
    lastSuccess: 'Last successful connection',
    details: 'Details',
    none: 'None',
    method: 'Method',
    alsoWorksHere: (methods: string) => `Also works here: ${methods}`,
    system: 'System',
    firstConnection: 'First connection',
    firstConnectionDescription: 'From the start until a server answered',
    firstCheck: 'First check',
    firstCheckDescription: 'Discord only waits for it if nothing is known yet',
    appProxy: 'App proxy',
    appProxyDescription:
        "Brings Discord's connections to the engine, inside the app",
    connections: 'Connections',
    connectionsDescription: (proxied: number, retried: number) =>
        `Since Discord started. ${proxied} came through the proxy, ${retried} needed another method.`,
    connectionsValue: (seen: number, adjusted: number, failed: number) =>
        `${seen} seen, ${adjusted} adjusted, ${failed} failed`,
    methodsOnNetwork: 'Methods on this network',
    methodAnswers: (answered: number, unanswered: number) =>
        `${answered} connections answered, ${unanswered} not`,
    checkAgain: 'Check again',
    copyDiagnostics: 'Copy diagnostics',
    copyDiagnosticsDescription:
        'Contains no hosts, addresses, or account data.',
    log: 'Log',
    engineNotRunning: 'The network engine is not running.',
    checkResult: (ok: boolean, durationMs: number) =>
        `${ok ? 'OK' : 'Failed'}, ${durationMs} ms`,
    notChecked: 'Not checked',
    noneYet: 'None yet',
    methodWorks: 'Works',
    methodFails: 'Fails',
    methodNotKnown: 'Not known',
    methodInUse: (state: string) => `${state}, in use`,

    // Crash log page
    loadingCrashLog: 'Loading the crash log...',
    crashLogIntro:
        'Crashes, and each time Android closed the app, newest first. If the app closes by itself, open this right after and copy the report. Everything stays on this phone until you copy it.',
    crashLogOldAndroid:
        "Android 10 and older don't tell why an app closed. Only crashes that Duskcord saw are listed.",
    history: 'History',
    historyWithProblems: (problems: number) =>
        `History, ${problems} to look at`,
    nothingYet: 'Nothing yet',
    nothingYetDescription: 'Closes show up here after they happen.',
    refresh: 'Refresh',
    copyReport: 'Copy report',
    copyReportDescription: 'Holds no tokens, emails, or link queries.',
    clear: 'Clear',
    clearCrashLogTitle: 'Clear the crash log?',
    clearCrashLogDescription:
        'Deletes the crashes that Duskcord saved and hides older closes.',
}

export const t = defineMessages(en, { tr })

/** Translates what the loader says about the network, which it says in English. */
export const translateNative = defineTranslations({ tr: nativeTr })

/**
 * Translates a reason of the loader.
 * One for a failure can end with the kinds of the errors, in brackets.
 */
export function translateReason(text: string) {
    const translated = translateNative(text)
    if (translated !== text) return translated

    const match = /^(.*) \(([^()]*)\)$/.exec(text)
    return match ? `${translateNative(match[1]!)} (${match[2]})` : text
}
