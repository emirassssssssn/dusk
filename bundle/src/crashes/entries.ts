import { findSuspect, parseStack, withoutErrorText } from './analysis'
import { t } from './messages'
import type {
    CrashKind,
    CrashList,
    CrashRecord,
    ExitReason,
    ExitRecord,
} from './native'

/** Records come right before the process ends, so older ones belong to another process with the same ID. */
const RecordWindowMs = 60_000

/** Android ends a process a moment after its last record. */
const ExitDelayMs = 5_000

/** `IMPORTANCE_VISIBLE`, the least important one that the user can see. */
const VisibleImportance = 200

/** Lines of each stack in the report of all entries. */
const ReportStackLines = 12

/** The report goes to the clipboard, which takes only so much. */
const MaxReportLength = 60_000

export interface CrashEntry {
    key: string
    time: number
    title: string
    /** Why, in a few words. */
    summary: string | null
    /** The plugin whose code is in the stack of the error, in a few words. */
    cause: string | null
    /** Whether the app was open, or null when Android didn't say. */
    open: boolean | null
    problem: boolean
    exit: ExitRecord | null
    /** Oldest first. */
    records: CrashRecord[]
}

/** Read when an entry is made, so it is in the language of that time. */
const ExitLabels: Record<ExitReason, () => string> = {
    'exit-self': () => t.exitSelf,
    signaled: () => t.signaled,
    'low-memory': () => t.lowMemory,
    crash: () => t.crash,
    'crash-native': () => t.crashNative,
    anr: () => t.anr,
    'initialization-failure': () => t.initializationFailure,
    'permission-change': () => t.permissionChange,
    'excessive-resource-usage': () => t.excessiveResourceUsage,
    'user-requested': () => t.userRequested,
    'user-stopped': () => t.userStopped,
    'dependency-died': () => t.dependencyDied,
    other: () => t.other,
    freezer: () => t.freezer,
    'package-state-change': () => t.packageStateChange,
    'package-updated': () => t.packageUpdated,
    unknown: () => t.unknown,
}

const AlwaysProblems = new Set<ExitReason>([
    'crash',
    'crash-native',
    'anr',
    'initialization-failure',
    'excessive-resource-usage',
])

/** Normal in the background, as Android closes apps there to free memory. */
const ProblemsWhenOpen = new Set<ExitReason>([
    'exit-self',
    'signaled',
    'low-memory',
    'other',
    'freezer',
    'unknown',
])

const KindLabels: Record<CrashKind, string> = {
    java: 'Java exception',
    js: 'JavaScript error',
    exit: 'Closed by code',
}

/** Entries of the list, newest first. Records join the exit of their process. */
export function toEntries(list: CrashList): CrashEntry[] {
    const left = new Set(list.records)
    const entries = list.exits.map(exit => {
        const records = list.records.filter(
            record =>
                left.has(record) &&
                record.pid === exit.pid &&
                record.time <= exit.time + ExitDelayMs &&
                exit.time - record.time <= RecordWindowMs,
        )
        for (const record of records) left.delete(record)
        return describe(exit, records)
    })

    // Records without an exit, as Android 10 and older don't list them
    const groups: CrashRecord[][] = []
    for (const record of [...left].sort((a, b) => a.time - b.time)) {
        const group = groups.find(group => {
            const last = group[group.length - 1]!
            return (
                last.pid === record.pid &&
                record.time - last.time <= RecordWindowMs
            )
        })
        if (group) group.push(record)
        else groups.push([record])
    }
    for (const group of groups) entries.push(describe(null, group))

    return entries.sort((a, b) => b.time - a.time)
}

function describe(
    exit: ExitRecord | null,
    unsorted: CrashRecord[],
): CrashEntry {
    const records = [...unsorted].sort((a, b) => a.time - b.time)
    const time = exit?.time ?? records[records.length - 1]!.time
    const pid = exit?.pid ?? records[0]!.pid
    const open = exit ? exit.importance <= VisibleImportance : null
    const base = {
        key: `${time}-${pid}`,
        time,
        open,
        exit,
        records,
        cause: null,
    }

    const js = records.find(record => record.kind === 'js')
    const java = records.find(record => record.kind === 'java')
    const closed = records.find(record => record.kind === 'exit')

    if (js) {
        // The stack starts with the text of the error, which can quote the frames of another error
        const frames = withoutErrorText(
            js.stack,
            `${js.type}: ${js.message}`,
            js.message,
        )
        const suspect = findSuspect(parseStack(frames))

        return {
            ...base,
            title: t.crashedJs,
            summary: errorLine(js),
            // A plugin that only wraps a function of Discord is on the stack of every error of that function
            cause: !suspect
                ? null
                : suspect.reason === 'threw'
                  ? t.likelyPlugin(suspect.plugin)
                  : t.involvedPlugin(suspect.plugin),
            problem: true,
        }
    }

    if (java)
        return {
            ...base,
            title: t.crash,
            summary: errorLine(java),
            problem: true,
        }

    if (closed) {
        const restart = restartBy(closed)
        return {
            ...base,
            title: restart ? t.restartedBy(restart) : t.exitSelf,
            summary: closed.type,
            problem: !restart && open !== false,
        }
    }

    if (!exit) throw new Error('An entry needs an exit or a record')

    // Android's description when the app is swiped away
    if (exit.reason === 'other' && exit.description?.includes('remove task'))
        return {
            ...base,
            title: t.swipedAway,
            summary: null,
            problem: false,
        }

    return {
        ...base,
        title: (ExitLabels[exit.reason] ?? ExitLabels.unknown)(),
        summary:
            exit.reason === 'signaled'
                ? t.signal(exit.status)
                : (exit.description ?? null),
        problem:
            AlwaysProblems.has(exit.reason) ||
            (ProblemsWhenOpen.has(exit.reason) && open === true),
    }
}

/** Who restarted the app, from the stack of the code that closed it. */
function restartBy(record: CrashRecord) {
    if (record.stack.includes('com.jakewharton.processphoenix'))
        return 'Discord'
    if (record.stack.includes('reloadApp')) return 'Duskcord'
    return null
}

function errorLine(record: CrashRecord) {
    const type = record.type.slice(record.type.lastIndexOf('.') + 1)
    const message = record.message.split('\n', 1)[0]
    return message ? `${type}: ${message}` : type
}

export function stateOf(entry: CrashEntry) {
    if (entry.open === null) return null
    return entry.open ? t.whileOpen : t.inBackground
}

/** Text of one entry, with full stacks. */
export function entryText(
    entry: CrashEntry,
    formatTime: (time: number) => string,
    stackLines = Number.POSITIVE_INFINITY,
) {
    const state = stateOf(entry)
    const lines = [
        `${entry.title}, ${formatTime(entry.time)}${state ? `, ${state}` : ''}`,
    ]
    if (entry.summary) lines.push(entry.summary)
    if (entry.cause) lines.push(entry.cause)

    const { exit } = entry
    if (exit)
        lines.push(
            `Android: ${exit.reason}, status ${exit.status}, importance ${exit.importance}, ${Math.round(exit.pssKb / 1024)} MB used`,
        )

    for (const record of entry.records) {
        lines.push(
            '',
            record.thread
                ? `${KindLabels[record.kind]} on thread ${record.thread}`
                : KindLabels[record.kind],
            `Duskcord ${record.duskcord}, Discord ${record.discord ?? 'unknown'}, ${record.android}`,
            record.message ? `${record.type}: ${record.message}` : record.type,
        )
        if (record.plugins.length)
            lines.push(`Plugins: ${record.plugins.join(', ')}`)
        lines.push(firstLines(record.stack, stackLines))
    }

    if (exit?.trace)
        lines.push('', 'Main thread', firstLines(exit.trace, stackLines))

    return lines.join('\n')
}

/** Text of all entries for the clipboard, with short stacks. */
export function reportText(
    list: CrashList,
    entries: CrashEntry[],
    formatTime: (time: number) => string,
) {
    const header = [
        'Duskcord crash log',
        list.exitsSupported
            ? 'Android tells why the app closed.'
            : 'Android is older than 11, so only crashes that Duskcord saw are listed.',
    ]
    if (!entries.length) header.push('', 'Nothing listed.')

    const text = [
        header.join('\n'),
        ...entries.map(entry => entryText(entry, formatTime, ReportStackLines)),
    ].join('\n\n---\n\n')

    return text.length <= MaxReportLength
        ? text
        : `${text.slice(0, MaxReportLength)}\n[cut]`
}

function firstLines(text: string, count: number) {
    if (!Number.isFinite(count)) return text
    const lines = text.split('\n')
    return lines.length <= count
        ? text
        : `${lines.slice(0, count).join('\n')}\n[${lines.length - count} more lines]`
}
