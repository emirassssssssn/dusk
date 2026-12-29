import { defineMessages } from '@duskcord/utils/intl'
import tr from './messages.tr'

export const en = {
    // Row of the Duskcord page, and the command
    modules: 'Modules',
    modulesDescription:
        'Browse the code of the app: its files, what they export and what uses them',
    modulesCommand: 'Browse the modules of the app',
    module: 'Module',

    // List
    all: 'All',
    loaded: 'Loaded',
    waiting: 'Not loaded',
    failed: 'Failed',
    withCount: (label: string, count: number) => `${label} (${count})`,
    reading: 'Reading the modules...',
    intro: 'Search by path, by a name in the exports, or by ID. The browser reads only what is loaded, and loads nothing.',
    noMatch: 'No module matches.',
    moreHits: (shown: number, total: number) =>
        `Shows ${shown} of ${total}. Search to find the rest.`,
    readAgain: 'Read again',
    moduleNumber: (id: number) => `Module ${id}`,
    has: (word: string) => `has ${word}`,
    stateLoaded: 'Loaded',
    stateLoading: 'Loading',
    stateFailed: 'Failed',
    stateWaiting: 'Not loaded',

    // One module
    notFound: 'There is no module with this ID.',
    id: 'ID',
    state: 'State',
    path: 'Path',
    noPath: 'Unknown. Only the files of Discord itself report their path.',
    skipped: 'Finders skip this module.',
    exports: 'Exports',
    notLoaded:
        'Not loaded yet, so what it exports is unknown. The browser never loads a module.',
    nothingInside: 'Nothing in it.',
    unreadable: "This value can't be read.",
    methods: 'Methods',
    more: (count: number) => `${count} more not shown`,
    tapToRead: 'Tap to read',
    readTitle: 'Read this value?',
    readDescription:
        'Reading it runs code of the module, which can load other modules or change what the app does.',
    read: 'Read',
    cancel: 'Cancel',
    error: 'Error',
    imports: (count: number) => `Imports (${count})`,
    usedBy: (count: number) => `Used by (${count})`,
    copy: 'Copy',
    finderByPath: 'Finder by path',
    finderByPathDescription:
        'Code for a plugin that finds this module by its path',
    finderByNames: 'Finder by names',
    finderByNamesDescription:
        'Code that finds it by names that only its exports have',
    noFinder: 'No names were found that only this module has.',
    finderSkipped: "Finders skip this module, so they can't find it.",
    copyPath: 'Path',
    copyId: 'ID',
    copyMember: 'Code for this member',
    copied: 'Copied',
}

export const t = defineMessages(en, { tr })
