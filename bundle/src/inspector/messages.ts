import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Row of the Duskcord page, and the command
    inspector: 'Element inspector',
    inspectorDescription:
        'Tap a part of the screen to see its name, style and props',
    inspectCommand: 'Inspect a part of the screen',

    // While picking
    pickHint:
        'Touch a part of the screen. Move your finger to choose, then let go.',
    nothingHere: 'Nothing to inspect here.',
    cancel: 'Cancel',

    // Panel
    parent: 'Parent',
    copy: 'Copy',
    pick: 'Pick another part',
    shrink: 'Hide the panel',
    expand: 'Show the panel',
    close: 'Close the inspector',
    style: 'Style',
    props: 'Props',
    layout: 'Layout',
    styleFrom: (name: string) =>
        `No style of its own. This is the style of ${name} inside it.`,
    noStyle: 'No style.',
    noProps: 'No props.',
    notMeasured: 'Not measured',
    copied: 'Copied the details',
    openModule: 'Opens the module that exports it',
    kindHost: 'Native part',
    kindFunction: 'Function component',
    kindClass: 'Class component',
    kindForwardRef: 'forwardRef',
    kindMemo: 'memo',
    kindContext: 'Context',
    kindOther: 'React part',

    // When it can't start
    needsArchitecture:
        "The element inspector needs React Native's new architecture, which this version of Discord doesn't use.",
    needsRoot:
        "The element inspector can't draw above the screen in this version of Discord. Restart the app and try again.",
}

export const t = defineMessages(en, { tr })
