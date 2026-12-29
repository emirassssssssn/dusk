import { confirm, dismissAlert, prompt, showAlert } from './alerts'
import { scopedKey, uniqueKey } from './keys'
import { noticeStore, showNotice } from './notices'
import { closeSheet, openSheet, showActionsSheet } from './sheets'
import { hideToast, showToast } from './toasts'
import type { ComponentType } from 'react'
import type { AlertOptions, ConfirmOptions, PromptOptions } from './alerts'
import type { NoticeHandle, NoticeOptions } from './notices'
import type { ActionsSheetOptions, SheetOptions } from './sheets'
import type { ToastOptions } from './toasts'

/**
 * Toasts, alerts, sheets and notices of one plugin.
 *
 * Keys and IDs belong to the plugin: two plugins can use the same one. What is still open when the plugin stops
 * closes with it.
 */
export interface PluginUi {
    /** Shows a toast, the short message at the top of the screen. */
    toast(options: ToastOptions | string): string
    hideToast(): void
    /** Shows an alert, the small window in the middle of the screen. */
    alert(options: AlertOptions): string
    /** Asks a question with two buttons. A closed alert counts as no. */
    confirm(options: ConfirmOptions): Promise<boolean>
    /** Asks for a line of text. A closed alert gives `undefined`. */
    prompt(options: PromptOptions): Promise<string | undefined>
    dismissAlert(key: string): void
    /** Opens a component as a sheet, the panel that comes up from the bottom of the screen. */
    openSheet<P extends object>(
        Sheet: ComponentType<P>,
        props: P,
        options?: SheetOptions,
    ): string
    /** Opens a sheet with a list of actions to choose from. */
    showActions(options: ActionsSheetOptions): string
    /** Closes the plugin's sheet with this key, or the open sheet without a key. */
    closeSheet(key?: string): void
    /** Shows a notice, a card at the top of the screen with a title, a text and up to two buttons. */
    notify(options: NoticeOptions): NoticeHandle
    dismissNotice(id: string): void
}

/** Open things that a stopped plugin still closes. Older ones closed long ago. */
const MaxTracked = 32

function track(keys: Set<string>, key: string) {
    keys.delete(key)
    keys.add(key)
    if (keys.size > MaxTracked) keys.delete(keys.values().next().value!)
    return key
}

/**
 * Makes the UI functions of one plugin.
 *
 * @param scope The plugin's ID.
 * @returns The functions, and a cleanup that closes what the plugin left open.
 */
export function createPluginUi(scope: string): [PluginUi, () => void] {
    const alerts = new Set<string>()
    const sheets = new Set<string>()
    const notices = new Set<string>()

    const keyOf = (key: string | undefined, kind: string) =>
        scopedKey(scope, key ?? uniqueKey(kind))

    const ui: PluginUi = {
        toast: options =>
            showToast(
                typeof options === 'string'
                    ? { text: options, key: keyOf(undefined, 'toast') }
                    : { ...options, key: keyOf(options.key, 'toast') },
            ),
        hideToast,
        alert: options =>
            showAlert({
                ...options,
                key: track(alerts, keyOf(options.key, 'alert')),
            }),
        confirm: options =>
            confirm({
                ...options,
                key: track(alerts, keyOf(options.key, 'confirm')),
            }),
        prompt: options =>
            prompt({
                ...options,
                key: track(alerts, keyOf(options.key, 'prompt')),
            }),
        dismissAlert: key => dismissAlert(scopedKey(scope, key)),
        openSheet: (Sheet, props, options) =>
            openSheet(Sheet, props, {
                ...options,
                key: track(sheets, keyOf(options?.key, 'sheet')),
            }),
        showActions: options =>
            showActionsSheet({
                ...options,
                key: track(sheets, keyOf(options.key, 'actions')),
            }),
        closeSheet: key =>
            closeSheet(key === undefined ? undefined : scopedKey(scope, key)),
        notify: options =>
            showNotice({
                ...options,
                id: track(notices, keyOf(options.id, 'notice')),
            }),
        dismissNotice: id => void noticeStore.dismiss(scopedKey(scope, id)),
    }

    return [
        ui,
        () => {
            for (const key of alerts) dismissAlert(key)
            for (const key of sheets) closeSheet(key)
            for (const id of notices) noticeStore.dismiss(id)
        },
    ]
}
