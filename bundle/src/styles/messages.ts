import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Row of the Duskcord section, and the command
    styles: 'Styles',
    stylesDescription: 'Change how parts of the app look, with rules like CSS',
    stylesCommand: 'Opens the styles, or turns them on or off',
    actionOption: 'What to do',
    actionOpen: 'Open the page',
    actionOff: 'Turn styles off',
    actionOn: 'Turn styles on',
    turnedOff: 'Styles are off.',
    turnedOn: 'Styles are on.',
    tapKeep: 'Tap Keep so they stay after a restart.',
    recoveryOn:
        'Styles stay off in recovery mode. Turn them on after a normal start.',

    // Page
    intro: 'Rules pick parts of the app and change how they look: space, corners, size, colors, or hide them. A change shows at once, and the bar at the top keeps it.',
    introNoBar:
        'Rules pick parts of the app and change how they look: space, corners, size, colors, or hide them. A change shows at once. To keep it after a restart, tap Keep below the rules.',
    enabled: 'Use styles',
    enabledDescription: 'Off, Discord looks as always.',
    recovery:
        'Styles are off in recovery mode. You can still fix your rules here, and they stay off until you turn them on after a normal start.',
    rules: 'Your rules',
    ruleCount: (view: number, message: number) =>
        `${view} rules for parts, ${message} for messages`,
    pickPart: 'Pick a part',
    addExample: 'Add an example',
    copy: 'Copy',
    paste: 'Paste',
    clear: 'Clear',
    copied: 'Copied the rules',
    pasteEmpty: 'There is no text to paste.',
    clearTitle: 'Clear all rules?',
    clearBody: 'Until you keep it, the bar at the top can still undo it.',
    clearBodyNoBar:
        'Until you keep it, Undo below the rules still brings them back.',
    cancel: 'Cancel',
    problems: 'Problems',
    problemAt: (line: number, column: number, text: string) =>
        `Line ${line}, column ${column}: ${text}`,
    moreProblems: (count: number) => `And ${count} more`,
    otherSheets: 'Styles of the theme and plugins',
    rulesLeftOut: (count: number, max: number) =>
        `${count} rules of the theme or plugins are left out, as up to ${max} rules apply.`,
    pluginSheet: (rules: number, problems: number) =>
        problems ? `${rules} rules, ${problems} problems` : `${rules} rules`,
    themeSheet: (rules: number, problems: number) =>
        problems
            ? `Theme: ${rules} rules, ${problems} problems`
            : `Theme: ${rules} rules`,

    // Comments of the example
    exampleOwn: 'Your own messages, on a soft background',
    exampleMentioned:
        'Messages that mention you, with a yellow line at the side',
    exampleBots: 'Names of bots in the color of the brand',
    exampleGift: 'The gift button of the chat box, hidden',

    // Help
    howTo: 'How to write rules',
    howToParts:
        'Pick a part. The rule starts with its name, such as ChannelHeader. A name alone takes every such part, and two names with a space take the second inside the first.',
    howToProps:
        'In { }, write each property, a colon and a value, and end it with a semicolon. Sizes are in pixels, such as 8 or 8px.',
    howToAttributes:
        '[ ] picks by props, such as [accessibilityLabel="Search"]. [user.id=@me] means your own ID.',
    howToMessages:
        'message rules change messages in the chat: background, border-left-color, color, link-color, name-color, timestamp-color and attachment-opacity. Add :self, :mentioned, :bot, [author="ID"], [channel="ID"] or [guild="ID"].',
    howToColors:
        'Colors: #5865f2, red, rgb(), hsl(), or theme(TEXT_MUTED) for a color of the theme. theme(TEXT_MUTED, 50%) takes half of its alpha.',

    // Status
    status: 'Status',
    hookReady: 'Connected to React Native',
    hookWaiting: 'Waiting for React Native',
    hookMissing:
        "This app lacks React Native's new architecture, so only message rules work.",
    hookFailed: "Couldn't connect to React Native, so only message rules work.",
    hookUnused: 'React Native made no part through Duskcord yet.',
    hookOff: 'Off in recovery mode',
    noInternals:
        "React Native's props maker wasn't found, so rules for parts can't apply.",
    parts: (made: number, styled: number) =>
        `Parts made: ${made}, with styles: ${styled}`,
    lastApply: (changed: number, ms: number) =>
        `Last apply: ${changed} parts changed in ${ms} ms`,
    chatReady: 'Connected to the chat',
    chatWaiting: 'Waiting for the chat',
    chatStyled: (count: number) => `Messages with styles: ${count}`,
    errors: (count: number) => `Errors: ${count}`,
    slowParts: (count: number) => `Matching stopped early on ${count} parts`,
    slowPartsHint:
        'Some rules may miss them. Selectors with fewer parts, or with > between parts, cost less.',
    stopped:
        'Stopped after too many errors. Fix the rules and start the app again.',
    off: 'Styles are off.',
    phoenixReady: "Connected to Phoenix's screens",
    phoenixRules: (rules: number, leftOut: number) =>
        leftOut
            ? `Rules on Phoenix's screens: ${rules}, left out: ${leftOut}`
            : `Rules on Phoenix's screens: ${rules}`,
    phoenixParts: (count: number) => `Parts with a style now: ${count}`,
    phoenixWaiting:
        "Some messages wait for their style, as Duskcord doesn't know yet who wrote them.",
    phoenixStopped:
        "Styles can't change Phoenix's screens until the next start. The Phoenix log file says why.",
    phoenixOff:
        'Phoenix closed by a crash while these rules were new, so they stay off. Change a rule to try again.',
    phoenixLeftOut:
        'A rule is left out when it names a component or a prop. In Phoenix a rule picks a part by its kind, such as View, Text or Image, and by its name, such as [accessibilityId="composer.gift"].',
    phoenixMessages:
        'Phoenix has no place for the color of the links in a message and the opacity of its files, so message rules leave these out.',
    phoenixFailed: "The app didn't take the rules.",
    howToPhoenix:
        'In Phoenix, a rule picks a part by its kind, such as View, Text or Image, and by its name: [accessibilityId="composer.gift"] { display: none }. "Pick a part" lists the names.',
    howToPhoenixMessages:
        'message rules change messages in the chat: background, border-left-color, color, name-color and timestamp-color. Add :self, :mentioned, :bot, [author="ID"], [channel="ID"] or [guild="ID"].',

    // Parts of Phoenix's screens
    partsTitle: "Parts of Phoenix's screens",
    partsHint:
        'The list has the parts of the screens that you opened since Discord started. If a part is missing, open its screen first.',
    partKind: (kind: string) => `Kind: ${kind}`,
    moreParts: (count: number) => `And ${count} more. Search to find them.`,
    noParts: 'No part found.',
    partComment:
        'Red shows where this part is. Write your own properties in its place.',
    partAdded: 'Added the rule. The part is red now.',

    // Bar and question at the top
    unkept: 'Styles not kept',
    unkeptReminder:
        'Your styles go with the next start. To keep them, tap Keep on the Styles page.',
    keep: 'Keep',
    undo: 'Undo',
    keepTitle: 'Keep these styles?',
    keepBody: (seconds: number) =>
        `If everything looks right, tap Keep. Otherwise the styles from before come back in ${seconds} s.`,
    kept: 'Kept the styles',
    keptOff:
        'Kept the rules with styles off. Turn them on after a normal start to see them.',
    reverted: 'The styles from before are back',
    saveFailed: "Couldn't save the styles",

    // Inspector
    styleThis: 'Style this part',
    noName: 'This part has no name for a rule. Pick a part above it.',

    // Problems in the rules
    tooLong: (max: string) =>
        `The rules are longer than ${max} characters, so none apply.`,
    tooManyRules: (max: string) => `Only the first ${max} rules apply.`,
    unreadable: "Duskcord couldn't read these rules.",
    unexpected: (text: string) => `"${text}" doesn't belong here.`,
    openBlock: 'A { has no } that closes it.',
    openString: 'A text in quotes has no closing quote.',
    openComment: 'A comment has no */ that closes it.',
    atRule: (name: string) => `@${name} rules aren't supported.`,
    noBlock: 'A selector has no { } after it.',
    emptySelector: 'A selector is empty.',
    badSelector: (text: string) =>
        text
            ? `"${text}" can't be in a selector here.`
            : 'A selector ends too early.',
    tooComplex: (max: string) => `A selector can have up to ${max} parts.`,
    badAttribute: (text: string) =>
        text
            ? `The [ ] part is wrong at "${text}".`
            : 'The [ ] part ends too early.',
    badDeclaration: (text: string) =>
        text ? `"${text}" isn't a property.` : 'A property is missing.',
    noColon: (name: string) => `${name} needs a colon before its value.`,
    emptyValue: (property: string) => `${property} has no value.`,
    badValue: (property: string, value: string) =>
        `${property} can't be ${value}.`,
    takes: (text: string, expected: string) => `${text} It takes ${expected}.`,
    unknownProperty: (property: string) => `There is no property ${property}.`,
    didYouMean: (text: string, suggestion: string) =>
        `${text} Did you mean ${suggestion}?`,
    unknownPseudo: (name: string) => `:${name} isn't supported.`,
    messageSelector: (selector: string) =>
        `${selector}: message rules take only message, :self, :mentioned, :bot, :not() and [author], [channel], [guild].`,
    messageProperty: (property: string) =>
        `Message rules can't change ${property}.`,
    viewProperty: (property: string) =>
        `${property} works only in message rules.`,
    themeOnly: (what: string) => `${what} works only in the styles of a theme.`,
    unknownVariable: (name: string) => `The theme has no setting ${name}.`,
    badCondition: (text: string) =>
        `@if can't ask "${text}". Write @if --switch, @if not --switch, or @if --setting = value.`,
    tooDeep: (max: string) =>
        `Up to ${max} @if blocks or var() fallbacks can be inside each other.`,

    // What a property takes
    takesColor: 'a color, such as #5865f2, red or theme(TEXT_DEFAULT)',
    takesLength: 'a number of pixels, such as 8',
    takesBox: 'one to four numbers of pixels, such as 8 or 4 8',
    orPercent: ', or a percentage such as 50%',
    orAuto: ', or auto',
    noNegative: ', not below 0',
    takesNumber: 'a number',
    wholeNumber: ' without decimals',
    between: (min: number, max: number) => ` from ${min} to ${max}`,
    atLeast: (min: number) => ` of at least ${min}`,
    atMost: (max: number) => ` of at most ${max}`,
    takesOpacity: 'a number from 0 to 1, or a percentage',
    takesKeywords: (words: string) => `one of ${words}`,
    takesCorners:
        'one to four numbers of pixels for the corners, such as 8 or 8 0',
    takesBorder: 'a width, a style and a color, such as 1 solid red',
    takesTransform:
        'changes such as scale(1.1), rotate(5deg) or translate(4, 0)',
    takesFontFamily: 'the name of a font, such as monospace',
    takesFontWeight: 'normal, bold, or 100 to 900',
    takesRatio: 'a ratio, such as 16/9 or 1.5',
}

export const t = defineMessages(en, { tr })
