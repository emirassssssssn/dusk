import React, {
    createContext,
    forwardRef,
    useContext,
    useEffect,
    useImperativeHandle,
    useRef,
    useSyncExternalStore,
} from 'react'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { callApp, callAppLater } from '../native/app'
import { View } from '../native/components'
import { ThemeRoot, useLightTheme } from '../native/theme'
import { createRoot } from '../render/reconciler'
import { AlertContext, DialogContext } from './design/buttons'
import { TableRow, TableRowGroup } from './design/table'
import { Text } from './design/text'
import { PageSurface, semanticColor } from './tokens'
import type { Root } from '../render/reconciler'
import type { DialogButton, DialogParts } from './design/buttons'

/**
 * Sheets and alerts: what Discord shows above a screen.
 *
 * Both are Phoenix sheets here, the panel that comes up from the bottom. Phoenix draws the sheet itself, with its
 * shade behind and its handle, and tells when the user swipes it away. An alert is a sheet with a title, a content
 * and buttons.
 *
 * A sheet needs a view of Duskcord on screen to hang on: its section in the settings, or one of its pages. Until
 * one shows, a sheet waits. An alert doesn't wait: Android shows it as a dialog then, as a plugin can ask something
 * while the user is in a chat of Phoenix.
 */

type AnyProps = Record<string, any>

interface Overlay {
    key: string
    kind: 'sheet' | 'alert'
    element: React.ReactNode
    dismissable: boolean
    onDismiss?: () => unknown
    /** Where the alert runs while Android shows it as a dialog. No view of Duskcord draws it then. */
    dialog?: Root
}

/** Hears of every alert that opens and of every one that is gone. */
export interface AlertWatcher {
    opened(key: string): void
    closed(key: string): void
}

const watchers = new Set<AlertWatcher>()

export function watchAlerts(watcher: AlertWatcher) {
    watchers.add(watcher)
    return () => void watchers.delete(watcher)
}

function tellWatchers(run: (watcher: AlertWatcher) => void) {
    for (const watcher of [...watchers])
        try {
            run(watcher)
        } catch (error) {
            hostLog(
                LogLevel.Error,
                `A listener of alerts failed: ${describe(error)}`,
            )
        }
}

let overlays: readonly Overlay[] = []
const listeners = new Set<() => void>()

function change(next: Overlay[]) {
    const closed = overlays.filter(overlay => !next.includes(overlay))
    overlays = next
    for (const listener of [...listeners]) listener()

    for (const overlay of closed) {
        overlay.dialog?.unmount()
        // An alert that opened again under its key is still there
        if (
            overlay.kind === 'alert' &&
            !next.some(other => other.key === overlay.key)
        )
            tellWatchers(watcher => watcher.closed(overlay.key))

        try {
            overlay.onDismiss?.()
        } catch (error) {
            hostLog(
                LogLevel.Error,
                `Closing ${overlay.key} failed: ${describe(error)}`,
            )
        }
    }
}

const subscribe = (listener: () => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

function open(overlay: Overlay, stacking?: string) {
    let next = overlays.filter(other => other.key !== overlay.key)

    // Discord shows one sheet at a time unless it is asked to stack them
    if (overlay.kind === 'sheet') {
        if (stacking === 'replaceAll')
            next = next.filter(other => other.kind !== 'sheet')
        else if (stacking !== 'stack') {
            const top = next.findLastIndex(other => other.kind === 'sheet')
            if (top !== -1) next = next.filter((_, index) => index !== top)
        }
    } else {
        tellWatchers(watcher => watcher.opened(overlay.key))
        // No view of Duskcord is on screen to hang a sheet on, as in a chat of Phoenix
        if (callApp<boolean>('showing') === false) showDialog(overlay)
    }

    change([...next, overlay])
}

/** Android's dialog has room for three buttons. */
const MaxDialogButtons = 3

/** What the app answers for a dialog that Android couldn't show, as when no activity is on the screen. */
const DialogNotShown = -2

/**
 * Shows an alert as an Android dialog. The alert runs as a React tree that draws nothing, where Discord's alert and
 * its buttons tell their texts and what a press does.
 *
 * Returns false for an alert that isn't made of these parts. It waits as a sheet then.
 */
function showDialog(overlay: Overlay): boolean {
    const parts: DialogParts = { buttons: [] }
    const root = createRoot('none')

    try {
        root.render(
            <ThemeRoot>
                <DialogContext.Provider value={parts}>
                    <AlertContext.Provider
                        value={{ close: () => close(overlay.key) }}
                    >
                        {overlay.element}
                    </AlertContext.Provider>
                </DialogContext.Provider>
            </ThemeRoot>,
        )
    } catch (error) {
        hostLog(
            LogLevel.Error,
            `The alert ${overlay.key} failed to tell its parts: ${describe(error)}`,
        )
        parts.modal = undefined
    }

    const { modal } = parts
    if (!modal) {
        root.unmount()
        return false
    }

    overlay.dialog = root
    const buttons = parts.buttons.slice(0, MaxDialogButtons)

    callAppLater<number>(
        'alert',
        plainText(modal.title),
        [plainText(modal.content), plainText(modal.extraContent)]
            .filter(Boolean)
            .join('\n\n'),
        (buttons.length ? buttons : [{ text: 'OK' }]).map(button => ({
            text: button.text || 'OK',
            style: button.variant === 'destructive' ? 'destructive' : 'default',
        })),
        overlay.dismissable,
    ).then(chosen => {
        // Its own code closed the alert while the dialog showed
        if (!overlays.includes(overlay)) return

        if (chosen === DialogNotShown) {
            // It waits as a sheet, for the next view of Duskcord
            root.unmount()
            overlay.dialog = undefined
            overlays = [...overlays]
            for (const listener of [...listeners]) listener()
            return
        }

        pressDialogButton(
            overlay,
            typeof chosen === 'number' ? buttons[chosen] : undefined,
        )
    })

    return true
}

/** Runs what a button of a dialog does and closes the alert after it, as a button of an alert on a sheet does. */
function pressDialogButton(overlay: Overlay, button?: DialogButton) {
    const done = () => close(overlay.key)
    let result: unknown

    try {
        result = button?.onPress?.()
    } catch (error) {
        hostLog(
            LogLevel.Error,
            `A button of the alert ${overlay.key} failed: ${describe(error)}`,
        )
    }

    if (result && typeof (result as Promise<unknown>).then === 'function')
        (result as Promise<unknown>).then(done, done)
    else done()
}

function close(key: string) {
    if (overlays.some(overlay => overlay.key === key))
        change(overlays.filter(overlay => overlay.key !== key))
}

export const ActionSheetActionCreators = {
    openLazy(
        sheet: Promise<{ default: React.ComponentType<any> }>,
        key: string,
        props?: AnyProps,
        stacking?: string,
    ) {
        Promise.resolve(sheet).then(
            ({ default: Sheet }) =>
                open(
                    {
                        key,
                        kind: 'sheet',
                        element: <Sheet {...props} />,
                        dismissable: true,
                    },
                    stacking,
                ),
            error =>
                hostLog(
                    LogLevel.Error,
                    `The sheet ${key} failed to load: ${describe(error)}`,
                ),
        )
    },
    hideActionSheet(key?: string) {
        const target =
            key ?? overlays.findLast(overlay => overlay.kind === 'sheet')?.key
        if (target !== undefined) close(target)
    },
    hideAllActionSheets() {
        change(overlays.filter(overlay => overlay.kind !== 'sheet'))
    },
    setActionSheetZIndex() {},
    resetActionSheetsForAppEntryKey() {},
}

export const AlertActionCreators = {
    openAlert(
        key: string,
        alert: React.ReactNode,
        onDismiss?: () => unknown,
        options?: { dismissable?: boolean },
    ) {
        open({
            key,
            kind: 'alert',
            element: alert,
            dismissable: options?.dismissable !== false,
            onDismiss,
        })
    },
    dismissAlert(key: string) {
        close(key)
    },
    dismissAlerts() {
        change(overlays.filter(overlay => overlay.kind !== 'alert'))
    },
    useAlertStore: () => useSyncExternalStore(subscribe, () => overlays),
}

/** The plain text inside what a toast got as its text. */
function plainText(node: unknown): string {
    if (node == null || typeof node === 'boolean') return ''
    if (typeof node === 'string' || typeof node === 'number')
        return String(node)
    if (Array.isArray(node)) return node.map(plainText).join('')
    if (React.isValidElement(node))
        return plainText((node.props as AnyProps).children)
    return ''
}

export const ToastActionCreators = {
    /** Shows a short text at the bottom of the screen, as an Android toast. */
    open(keyOrOptions: string | AnyProps, options?: AnyProps) {
        const given = typeof keyOrOptions === 'string' ? options : keyOrOptions
        const text = plainText(given?.text ?? given?.content)
        if (text)
            callApp(
                'toast',
                text,
                (given?.duration ?? given?.toastDurationMs ?? 0) > 3500,
            )
    },
    close() {},
}

/** The sheet that holds what is drawn inside it, for the calls that close it. */
const OverlayContext = createContext<Overlay | null>(null)

// Hosts in the order they came on screen. The last one shows the overlays.
let hosts: number[] = []
let nextHost = 1
const hostListeners = new Set<() => void>()

const subscribeHosts = (listener: () => void) => {
    hostListeners.add(listener)
    return () => void hostListeners.delete(listener)
}

function setHosts(next: number[]) {
    hosts = next
    for (const listener of [...hostListeners]) listener()
}

/**
 * Where sheets hang on. Every page of Duskcord and its section in the settings have one. The one that came on
 * screen last shows the sheets.
 */
export function OverlayOutlet() {
    useLightTheme()
    const id = useRef(0)
    if (!id.current) id.current = nextHost++

    useEffect(() => {
        const own = id.current
        setHosts([...hosts, own])
        return () => setHosts(hosts.filter(host => host !== own))
    }, [])

    const shown = useSyncExternalStore(subscribe, () => overlays)
    const active = useSyncExternalStore(
        subscribeHosts,
        () => hosts[hosts.length - 1],
    )
    if (active !== id.current) return null

    return shown
        .filter(overlay => !overlay.dialog)
        .map(overlay => (
            <sheet
                key={overlay.key}
                background={semanticColor(PageSurface).resolve()}
                radiusTopLeft={24}
                radiusTopRight={24}
                readerLock="stack"
                handleColor={0x3397979f}
                fit
                mana
                dismissLabel="Dismiss"
                scrimColor={0xcc000000}
                navScrimColor={0x800f1014}
                // Phoenix closed it, after a swipe or a tap beside it
                onDismiss={() => close(overlay.key)}
            >
                <scroll
                    width="fill"
                    keyboardShouldPersistTaps="never"
                    keyboardDismiss="interactive"
                >
                    <view direction="column" width="fill" align="stretch">
                        <OverlayContext.Provider value={overlay}>
                            <AlertContext.Provider
                                value={{ close: () => close(overlay.key) }}
                            >
                                {overlay.element}
                            </AlertContext.Provider>
                        </OverlayContext.Provider>
                    </view>
                </scroll>
            </sheet>
        ))
}

/**
 * Closes the sheets and alerts that the user may close, as when the screen below them goes away. An alert that
 * has to be answered stays, and shows again on the next view of Duskcord.
 */
export function closeOverlaysOfUser() {
    if (overlays.some(overlay => overlay.dismissable))
        change(overlays.filter(overlay => !overlay.dismissable))
}

/** Whether a sheet or an alert waits or shows. */
export function hasOverlays() {
    return overlays.length > 0
}

/** Closes the top sheet or alert that the user may close. Returns whether there was one. */
export function closeTopOverlay(): boolean {
    const top = overlays[overlays.length - 1]
    if (!top) return false
    if (top.dismissable) close(top.key)
    return true
}

/** The frame of a sheet: a header, the content and a footer, with space at the sides. */
export const ActionSheet = forwardRef(function ActionSheet(
    props: AnyProps,
    ref,
) {
    const overlay = useContext(OverlayContext)
    const {
        header,
        footer,
        children,
        extraContent,
        contentStyles,
        bodyStyles,
        onDismiss,
    } = props

    useImperativeHandle(
        ref,
        () => ({
            expandActionSheet() {},
            collapseActionSheet() {},
            snapToIndex() {},
            closeActionSheet: () => overlay && close(overlay.key),
        }),
        [overlay],
    )

    // Runs when the sheet goes away, in whatever way
    const dismissed = useRef(onDismiss)
    dismissed.current = onDismiss
    useEffect(() => () => void dismissed.current?.(), [])

    return (
        <View
            style={[
                {
                    paddingHorizontal: props.flush ? 0 : 16,
                    paddingBottom: 16,
                    gap: 16,
                },
                bodyStyles,
            ]}
        >
            {header}
            <View style={contentStyles}>{children}</View>
            {extraContent}
            {footer}
        </View>
    )
})

/** A sheet without the space at the sides. */
export const BottomSheet = forwardRef(function BottomSheet(
    props: AnyProps,
    ref,
) {
    return <ActionSheet {...props} flush ref={ref} />
})

export function BottomSheetTitleHeader(props: AnyProps) {
    const { leading, title, subtitle, trailing } = props

    return (
        <View
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 12,
                paddingTop: 8,
            }}
        >
            {leading}
            <View style={{ flex: 1 }}>
                <Text
                    accessibilityRole="header"
                    color="text-strong"
                    variant="heading-lg/bold"
                >
                    {title}
                </Text>
                {!!subtitle && (
                    <Text color="text-muted" variant="text-sm/medium">
                        {subtitle}
                    </Text>
                )}
            </View>
            {trailing}
        </View>
    )
}

/** The content of an alert: a title, a text or more, and its buttons below each other. */
export function AlertModal(props: AnyProps) {
    const dialog = useContext(DialogContext)
    const { title, content, extraContent, actions } = props

    // Android shows this alert. The buttons tell what they are while React runs them.
    if (dialog) {
        dialog.modal = props
        dialog.buttons = []
        return <>{actions}</>
    }

    const text = (node: React.ReactNode, variant: string, color: string) =>
        typeof node === 'string' || typeof node === 'number' ? (
            <Text color={color} variant={variant}>
                {node}
            </Text>
        ) : (
            node
        )

    return (
        <View
            style={{
                paddingHorizontal: 16,
                paddingTop: 8,
                paddingBottom: 16,
                gap: 16,
            }}
        >
            {title != null &&
                title !== false &&
                text(title, 'heading-lg/bold', 'text-strong')}
            {content != null &&
                content !== false &&
                text(content, 'text-md/medium', 'text-default')}
            {extraContent}
            {actions != null && actions !== false && (
                <View style={{ gap: 8 }}>{actions}</View>
            )}
        </View>
    )
}

let nextMenu = 1

/** A menu that opens when its button is pressed. Here the menu is a sheet with one row for each item. */
export function ContextMenu(props: AnyProps) {
    const { title, items, children, triggerOnLongPress } = props
    const key = useRef('')
    if (!key.current) key.current = `duskcord-context-menu-${nextMenu++}`

    const show = () => {
        const groups: AnyProps[][] = []
        let loose: AnyProps[] | undefined
        for (const item of (items ?? []) as Array<AnyProps | AnyProps[]>)
            if (Array.isArray(item)) {
                loose = undefined
                if (item.length) groups.push(item)
            } else {
                if (!loose) groups.push((loose = []))
                loose.push(item)
            }

        const Menu = () => (
            <ActionSheet
                header={
                    title ? <BottomSheetTitleHeader title={title} /> : undefined
                }
            >
                <View style={{ gap: 12 }}>
                    {groups.map((group, index) => (
                        <TableRowGroup
                            // biome-ignore lint/suspicious/noArrayIndexKey: The groups of a menu have no names
                            key={index}
                        >
                            {group.map((item, row) => (
                                <TableRow
                                    // biome-ignore lint/suspicious/noArrayIndexKey: Two items can have the same label
                                    key={row}
                                    icon={
                                        item.IconComponent ? (
                                            <TableRow.Icon
                                                IconComponent={
                                                    item.IconComponent
                                                }
                                            />
                                        ) : undefined
                                    }
                                    label={item.label}
                                    onPress={() => {
                                        close(key.current)
                                        item.action?.()
                                    }}
                                    variant={
                                        item.variant === 'destructive'
                                            ? 'danger'
                                            : 'default'
                                    }
                                />
                            ))}
                        </TableRowGroup>
                    ))}
                </View>
            </ActionSheet>
        )

        open(
            {
                key: key.current,
                kind: 'sheet',
                element: <Menu />,
                dismissable: true,
            },
            'stack',
        )
    }

    return typeof children === 'function'
        ? children(
              triggerOnLongPress ? { onLongPress: show } : { onPress: show },
          )
        : null
}
