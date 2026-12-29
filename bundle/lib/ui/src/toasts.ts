import { ToastActionCreators } from '@duskcord/discord/actions'
import { getIconComponent } from './icons'
import { uniqueKey } from './keys'
import type { UiIcon } from './icons'

export type ToastKind = 'default' | 'success' | 'danger'

export interface ToastOptions {
    text: string
    /** Toasts with the same key replace each other. */
    key?: string
    /** @default 'default' */
    kind?: ToastKind
    /** Defaults to a check mark for `success` and an error mark for `danger`. */
    icon?: UiIcon
    /** Time on screen in milliseconds. */
    duration?: number
}

const Variants = {
    default: 'default',
    success: 'success',
    danger: 'critical',
} as const

const KindIcons: Partial<Record<ToastKind, string>> = {
    success: 'CircleCheckIcon',
    danger: 'CircleErrorIcon',
}

/**
 * Shows a toast, the short message at the top of the screen.
 *
 * Never throws: a toast that Discord refuses in the middle of an update is tried once more right after.
 *
 * @returns The key of the toast.
 */
export function showToast(options: ToastOptions | string): string {
    const toast: ToastOptions =
        typeof options === 'string' ? { text: options } : options
    const {
        text,
        key = uniqueKey('toast'),
        kind = 'default',
        icon = KindIcons[kind],
        duration,
    } = toast

    const open = () =>
        ToastActionCreators.open(key, {
            text,
            icon: getIconComponent(icon),
            variant: Variants[kind],
            duration,
        })

    try {
        open()
    } catch {
        setTimeout(() => {
            try {
                open()
            } catch {}
        })
    }

    return key
}

/** Closes the toast on screen. */
export function hideToast() {
    try {
        ToastActionCreators.close()
    } catch {}
}
