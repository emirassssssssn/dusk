import { showToast } from '../toasts'
import { createNoticeStore } from './store'
import type { ToastKind } from '../toasts'
import type { Notice, NoticeKind, NoticeOptions } from './store'

export type {
    Notice,
    NoticeButton,
    NoticeDismissReason,
    NoticeKind,
    NoticeOptions,
} from './store'

export const noticeStore = createNoticeStore()

/**
 * Where notices show:
 * - `none`: nothing draws them, so each one becomes a toast.
 * - `waiting`: the app is still starting. Notices wait for the screen.
 * - `ready`: the screen draws them.
 */
let host: 'none' | 'waiting' | 'ready' = 'none'
let waitTimer: ReturnType<typeof setTimeout> | undefined
/** Set after an error of the part that draws notices, which then stays away. */
let isBroken = false

/** How long notices wait for the screen before they become toasts. */
const HostWaitMs = 15000

const ToastKinds: Record<NoticeKind, ToastKind> = {
    info: 'default',
    success: 'success',
    warning: 'default',
    danger: 'danger',
}

function showAsToast({ id, title, body, kind = 'info', icon }: NoticeOptions) {
    showToast({
        key: id,
        text: body ? `${title}: ${body}` : title,
        kind: ToastKinds[kind],
        icon,
    })
}

/** Says that the app's root got the part that draws notices, which shows up with the first screen. */
export function expectNoticeHost() {
    if (host === 'none') host = 'waiting'
}

/** Says whether the part that draws notices is on screen. */
export function setNoticeHostReady(isReady: boolean) {
    if (isBroken) return

    if (waitTimer !== undefined) {
        clearTimeout(waitTimer)
        waitTimer = undefined
    }

    host = isReady ? 'ready' : 'waiting'
    noticeStore.setHeld(!isReady)
}

/** Gives up on the screen: waiting notices become toasts, and so does every later one. */
export function dropNoticeHost() {
    if (waitTimer !== undefined) {
        clearTimeout(waitTimer)
        waitTimer = undefined
    }

    host = 'none'
    noticeStore.setHeld(true)
    for (const notice of noticeStore.dismissAll('code')) showAsToast(notice)
}

/** Gives up on the screen for good, after an error while it drew notices. */
export function breakNoticeHost() {
    isBroken = true
    dropNoticeHost()
}

export interface NoticeHandle {
    id: string
    /** Closes the notice. Does nothing if it already left. */
    dismiss(): void
    /** Changes the notice while it is there. A new duration starts its time again. */
    update(changes: Partial<Omit<NoticeOptions, 'id'>>): void
}

const GoneHandle = (id: string): NoticeHandle => ({
    id,
    dismiss() {},
    update() {},
})

/**
 * Shows a notice, a card at the top of the screen with a title, a text and up to two buttons.
 *
 * Use it for something the user should see without a tap, such as a finished download. A toast is better for
 * a short answer to a press. Where the app can't draw cards, the notice shows as a toast.
 */
export function showNotice(options: NoticeOptions): NoticeHandle {
    if (host === 'none') {
        showAsToast(options)
        return GoneHandle(options.id ?? '')
    }

    if (host === 'waiting' && waitTimer === undefined)
        waitTimer = setTimeout(() => {
            waitTimer = undefined
            if (host === 'waiting') dropNoticeHost()
        }, HostWaitMs)

    const { id }: Notice = noticeStore.show(options)

    return {
        id,
        dismiss: () => void noticeStore.dismiss(id),
        update: changes => void noticeStore.update(id, changes),
    }
}

/** Closes the notice with this ID. */
export function dismissNotice(id: string) {
    noticeStore.dismiss(id)
}
