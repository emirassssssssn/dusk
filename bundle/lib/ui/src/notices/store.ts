// The list of notices and their timers. Nothing here draws, so it runs in tests as it is.
import type { UiIcon } from '../icons'

export type NoticeKind = 'info' | 'success' | 'warning' | 'danger'

/**
 * Why a notice left:
 * - `timeout`: its time on screen ran out.
 * - `user`: the user closed it or pressed one of its buttons.
 * - `code`: code dismissed it.
 * - `replaced`: a notice with the same ID took its place.
 */
export type NoticeDismissReason = 'timeout' | 'user' | 'code' | 'replaced'

export interface NoticeButton {
    text: string
    onPress?(): void
    /** Keeps the notice after a press. */
    shouldStayOpen?: boolean
}

export interface NoticeOptions {
    /** Notices with the same ID replace each other. */
    id?: string
    title: string
    body?: string
    /** @default 'info' */
    kind?: NoticeKind
    /** Defaults to the icon of the kind. */
    icon?: UiIcon
    /**
     * Time on screen in milliseconds. `0` keeps the notice until someone dismisses it.
     * @default 5000
     */
    duration?: number
    /** Up to two buttons below the text. */
    buttons?: NoticeButton[]
    /** Runs on a press on the notice itself, which also closes it. */
    onPress?(): void
    onDismiss?(reason: NoticeDismissReason): void
}

export interface Notice extends NoticeOptions {
    id: string
    kind: NoticeKind
    duration: number
}

export interface NoticeTimers {
    set(run: () => void, ms: number): unknown
    clear(timer: unknown): void
}

export const DefaultNoticeDuration = 5000

/** Notices on screen at once. The others wait for a place. */
export const MaxVisibleNotices = 3

const DefaultTimers: NoticeTimers = {
    set: (run, ms) => setTimeout(run, ms),
    clear: timer => clearTimeout(timer as ReturnType<typeof setTimeout>),
}

export type NoticeStore = ReturnType<typeof createNoticeStore>

export function createNoticeStore(
    timers: NoticeTimers = DefaultTimers,
    maxVisible = MaxVisibleNotices,
) {
    /** Every notice, oldest first. The first ones are on screen. */
    let notices: Notice[] = []
    let visible: readonly Notice[] = []
    /** No timer runs while nothing draws the notices. */
    let isHeld = true
    let count = 0

    const running = new Map<string, unknown>()
    const listeners = new Set<() => void>()

    function stopTimer(id: string) {
        if (!running.has(id)) return
        timers.clear(running.get(id))
        running.delete(id)
    }

    function refresh() {
        const next = notices.slice(0, maxVisible)

        if (!isHeld)
            for (const { id, duration } of next)
                if (duration > 0 && !running.has(id))
                    running.set(
                        id,
                        timers.set(() => {
                            running.delete(id)
                            dismiss(id, 'timeout')
                        }, duration),
                    )

        if (
            next.length === visible.length &&
            next.every((notice, index) => notice === visible[index])
        )
            return

        visible = next
        for (const listener of [...listeners])
            try {
                listener()
            } catch {}
    }

    function tell(notice: Notice, reason: NoticeDismissReason) {
        try {
            notice.onDismiss?.(reason)
        } catch {}
    }

    /** Adds a notice, or puts it in the place of the notice with the same ID. */
    function show(options: NoticeOptions): Notice {
        const notice: Notice = {
            ...options,
            id: options.id ?? `notice-${++count}`,
            kind: options.kind ?? 'info',
            duration: toDuration(options.duration),
        }

        const index = notices.findIndex(({ id }) => id === notice.id)
        if (index < 0) notices = [...notices, notice]
        else {
            const replaced = notices[index]!
            notices = notices.map(other =>
                other === replaced ? notice : other,
            )
            stopTimer(notice.id)
            tell(replaced, 'replaced')
        }

        refresh()
        return notice
    }

    /** Changes a notice that is still there. A new duration starts its time again. */
    function update(id: string, changes: Partial<NoticeOptions>) {
        const index = notices.findIndex(notice => notice.id === id)
        if (index < 0) return false

        const previous = notices[index]!
        const notice: Notice = {
            ...previous,
            ...changes,
            id,
            kind: changes.kind ?? previous.kind,
            duration:
                changes.duration === undefined
                    ? previous.duration
                    : toDuration(changes.duration),
        }

        notices = notices.map(other => (other === previous ? notice : other))
        if (changes.duration !== undefined) stopTimer(id)

        refresh()
        return true
    }

    function dismiss(id: string, reason: NoticeDismissReason = 'code') {
        const notice = notices.find(notice => notice.id === id)
        if (!notice) return false

        notices = notices.filter(other => other !== notice)
        stopTimer(id)
        tell(notice, reason)

        refresh()
        return true
    }

    function dismissAll(reason: NoticeDismissReason = 'code') {
        const dismissed = notices
        notices = []
        for (const { id } of dismissed) stopTimer(id)
        for (const notice of dismissed) tell(notice, reason)

        refresh()
        return dismissed
    }

    /** Holds every timer, or starts them, as something draws the notices or not. */
    function setHeld(held: boolean) {
        if (isHeld === held) return
        isHeld = held

        if (held) for (const id of [...running.keys()]) stopTimer(id)
        refresh()
    }

    return {
        show,
        update,
        dismiss,
        dismissAll,
        setHeld,
        /** Notices on screen, oldest first. The same list until something changes. */
        getVisible: () => visible,
        getAll: (): readonly Notice[] => notices,
        subscribe(listener: () => void) {
            listeners.add(listener)
            return () => {
                listeners.delete(listener)
            }
        },
    }
}

function toDuration(duration: number | undefined) {
    if (duration === undefined) return DefaultNoticeDuration
    return Number.isFinite(duration) && duration > 0 ? duration : 0
}

/** A notice in the list that the screen shows, which keeps one for a moment after it left. */
export interface ShownNotice {
    notice: Notice
    isLeaving: boolean
}

/**
 * Gives the list to draw after a change: the visible notices, and those that just left, each in its old place.
 *
 * A notice that left stays until the screen drops it with {@link dropLeft}, so it can fade out.
 */
export function mergeShown(
    shown: readonly ShownNotice[],
    visible: readonly Notice[],
): ShownNotice[] {
    const ids = new Set(visible.map(notice => notice.id))
    const merged: ShownNotice[] = []
    let next = 0

    for (const entry of shown) {
        if (ids.has(entry.notice.id)) {
            // A notice keeps its place, with its newest text
            const index = visible.findIndex(
                notice => notice.id === entry.notice.id,
            )
            while (next <= index)
                merged.push({ notice: visible[next++]!, isLeaving: false })
        } else merged.push({ notice: entry.notice, isLeaving: true })
    }

    while (next < visible.length)
        merged.push({ notice: visible[next++]!, isLeaving: false })

    return merged
}

/** Takes a notice that left out of the list to draw. */
export const dropLeft = (shown: readonly ShownNotice[], id: string) =>
    shown.filter(entry => !(entry.isLeaving && entry.notice.id === id))
