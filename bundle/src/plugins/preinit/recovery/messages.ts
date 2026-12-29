import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    enterRecoveryMode: 'Enter Recovery Mode',
    inRecoveryMode: 'Currently in Recovery Mode. Reload to exit.',
    enterRecoveryModeDescription:
        'Run Duskcord with default plugins only for one boot. Use if plugins are causing issues.',
    recoveryMode: 'Recovery Mode',
    recoveryModeDescription:
        "You are now running with default plugins. Additional plugins can't be started in Recovery Mode.\n\nDisable or uninstall plugins that might be causing issues, then reload the app to exit Recovery Mode.",
    viewPlugins: 'View plugins',
    gotIt: 'Got it',
    loaderOutdated: 'Loader Outdated',
    loaderOutdatedDescription: (name: string, version: string | number) =>
        `Your loader is outdated. Update to the latest version to receive fixes and ensure compatibility with all plugins.\n\nYou're currently running ${name} v${version}`,

    // Shown by the loader when the app doesn't start
    unableToStart:
        'App was unable to start. This is likely caused by a plugin.\n\nYou can launch Recovery Mode in the Recovery menu.',
    erroringModules: (ids: string) => `Erroring modules chain: ${ids}`,
    stacks: 'Stacks:',
    noErroringModules: 'No erroring modules were detected.',

    // Error screen
    pageBroke: 'This page broke',
    pageBrokeDescription: 'The rest of the app still runs. Pick what to do.',
    whatHappened: 'What happened',
    likelyCause: 'Likely cause',
    tryAgain: 'Try again',
    reload: 'Reload',
    details: 'Details',
    hideDetails: 'Hide details',
    copyReport: 'Copy report',
    reportCopied: 'Copied the report',
    stack: 'Stack',
    components: 'Components',
    copy: 'Copy',

    // What kind of error it is, in plain words
    whyInvalidElement:
        'The page drew a component that was not there. Often a part of Discord that a newer Discord version renamed or removed.',
    whyObjectAsChild:
        'The page got an object where it needs a text or a component.',
    whyRenderLoop:
        'A part of the page drew itself again and again without an end.',
    whyHooks: 'A component used React hooks in a way that React refuses.',
    whyTextOutsideText: 'A text was drawn outside of a text component.',
    whyMissingNativeView:
        'The page needs a native view that this Discord version does not have.',
    whyReactCode: (code: string) =>
        `React's error number ${code}. Its text is on react.dev/errors/${code}.`,
    whyReadProperty: (name: string) =>
        `The code read "${name}" from something that was not there.`,
    whyNotAFunction:
        'The code called something that is not a function. Often a part of Discord that a newer Discord version renamed or removed.',
    whyNotDefined: (name: string) =>
        `The code used "${name}", which does not exist.`,
    whyStackOverflow: 'Code called itself again and again without an end.',
    whyNotAnObject: 'The code used something as an object that was not there.',
    whyReadOnly: 'The code changed something that can not change.',
    whyNotIterable: 'The code went through something that is not a list.',
    whyBadJson: 'The code read data that is not valid JSON.',

    // How a plugin has to do with the error
    causeThrew: 'The error came out of the code of this plugin.',
    causeCalled:
        'The code of this plugin ran what failed. It may not be the cause.',
    causeRendered: 'A part of this plugin broke.',
    causeAround:
        'A part that this plugin draws is around the broken part. It may not be the cause.',
    causeDuskcord:
        "The error came out of Duskcord's own code. A plugin can still be behind it.",
    causeDiscord:
        "The error came out of Discord's code. A plugin that changes this page can still be behind it.",
    causeUnknown: 'The error does not tell where it came from.',
    pluginVersion: (name: string, version: string) => `${name} ${version}`,
    pluginIsOff: 'This plugin is off now.',
    pluginNotInstalled: 'This plugin is not installed anymore.',
    pluginOfDuskcord: 'This plugin comes with Duskcord and stays on.',

    // First aid
    checking: 'Looking at what broke this page...',
    turningOff: (name: string) =>
        `Turning off ${name}, which broke this page...`,
    turningOnAgain: (name: string) =>
        `Turning ${name} on again, as turning it off did not help...`,
    undone: (name: string) =>
        `Duskcord turned ${name} off, but the page broke again in its code. So ${name} is on again.`,
    undoneWaiting: (name: string) =>
        `Duskcord turned ${name} off, but the page broke again in its code. So ${name} is on again, and runs when the app starts the next time.`,
    undoneTitle: (name: string) => `${name} is on again`,
    undoneBody: 'Turning it off did not help with the page that broke.',
    startsWithApp: (names: string) =>
        `On again, and runs when the app starts the next time: ${names}`,
    turnOffAndRetry: (name: string) => `Turn off ${name} and try again`,
    turnedOffStillBroken: (name: string) =>
        `${name} was turned off, but the page broke again. It may not be the cause.`,
    turnOnAgain: (name: string) => `Turn ${name} on again`,
    turnOnAgainShort: 'Turn on again',
    turnOffFailed: (reason: string) =>
        `Couldn't turn the plugin off. ${reason}`,
    turnOnFailed: (reason: string) => `Couldn't turn the plugin on. ${reason}`,
    failedToStart: (names: string) =>
        `Failed to start, so it stays off: ${names}`,
    turnedOffTitle: (name: string) => `${name} was turned off`,
    turnedOffBody: 'It broke the page that you were on.',
    turnedOffBodyWithOthers: (count: number) =>
        count === 1
            ? 'It broke the page that you were on. One plugin that needs it is off too.'
            : `It broke the page that you were on. ${count} plugins that need it are off too.`,
    othersOffToo: (count: number) =>
        count === 1
            ? 'One plugin that needs it is off too.'
            : `${count} plugins that need it are off too.`,
}

export const t = defineMessages(en, { tr })
