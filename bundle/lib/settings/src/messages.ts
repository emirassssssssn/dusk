import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    resetAll: 'Reset to defaults',
    resetAllTitle: 'Reset these settings?',
    resetAllDescription:
        'Every setting on this page goes back to how it was at the start.',
    reset: 'Reset',
    cancel: 'Cancel',
    add: 'Add',
    remove: 'Remove',
    listEmpty: 'Nothing here yet.',
    listFull: (max: number) => `The list takes ${max} entries at most.`,
    listHasItem: 'The list already has this entry.',
    colorInvalid: 'A color has the form #rrggbb.',
    decrease: 'Decrease',
    increase: 'Increase',
    chosen: (count: number) => `${count} chosen`,
    noneChosen: 'None chosen',

    // Files
    fileNone: 'No file chosen',
    fileChoose: 'Choose a file',
    fileChooseOther: 'Choose another file',
    fileWaiting: 'Waiting for the file',
    fileRemove: 'Remove the file',
    fileUnnamed: 'The file',
    /** What goes between the whole number and its fraction, as in 1.5 MB */
    decimalMark: '.',
    fileNoChooser: "This Discord version can't open the phone's files.",
    fileChooserOpen: 'The file chooser is already open.',
    fileChooserFailed: "The phone couldn't open its file chooser.",
    fileUnreadable:
        "The phone couldn't read this file. Copy it to the phone itself, such as into Downloads, and choose it there.",
    fileNoSize:
        "The phone doesn't say how big this file is. Copy it to the phone itself, such as into Downloads, and choose it there.",
    fileWrongKind: (name: string) =>
        `"${name}" isn't a kind of file that this setting takes.`,
    fileTooBig: (name: string, size: string, max: string) =>
        `"${name}" has ${size}. The most is ${max}.`,
    fileNotCopied: "The file couldn't be copied into the app.",
}

export const t = defineMessages(en, { tr })
