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
import { isOnlyText } from '../native/text'
import { ThemeRoot, useLightTheme } from '../native/theme'
import { Guard } from '../render/guard'
import { createRoot } from '../render/reconciler'
import { AlertContext, DialogContext } from './design/buttons'
import { TableRow, TableRowGroup } from './design/table'
import { Text } from './design/text'
import { openPages } from './navigation'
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
 * A sheet needs a view to hang on: Duskcord's section in the settings, one of its pages, or else the view around all
 * of Phoenix's screens, see `screens/sheets.tsx`. If scripts can't change Phoenix's screens, a sheet waits until a
 * view of Duskcord shows. An alert hangs on a view of Duskcord too. Without one, as in a chat of Phoenix, Android
 * shows it as a dialog. An alert with more than a text and three buttons stays a sheet.
 */

type AnyProps = Record<string, any>

interface Overlay {
    key: string
    kind: 'sheet' | 'alert'
    element: React.ReactNode
    dismissable: boolean
    onDismiss?: () => unknown
    /** The alert while Android shows it as a dialog, where no view of Duskcord draws it. */
    dialog?: {
        /** Where it runs. */
        readonly root: Root
        /** Names the dialog for the app. */
        readonly id: number
    }
    /**
     * The button of the alert that the user pressed, by its text, and the outlet where they did. The alert closes once
     * the button did its work. Until then it shows nowhere else, and nobody can press the button again.
     */
    pressed?: { readonly button: string; readonly outlet: number }
    /**
     * Tells the frame of a sheet that the sheet closes. The sheet can be on its way to another view then, where it
     * isn't drawn yet.
     */
    tellFrame?: () => void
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

/** Asks whether what is open now has to hang on Phoenix's own screens, see {@link setPhoenixOutlet}. */
let asksPhoenix = () => false
/** Whether it does. Settled at each change, so what is open stays where it is until the next one. */
let isOnPhoenix = false

function publish(next: readonly Overlay[]) {
    // An alert whose button works stays where it is
    const stays = isOnPhoenix && next.some(worksHere)
    overlays = next
    isOnPhoenix = (stays || needsOutlet()) && asksPhoenix()
    for (const listener of [...listeners]) listener()
}

function change(next: Overlay[]) {
    const closed = overlays.filter(overlay => !next.includes(overlay))
    publish(next)

    for (const overlay of closed) {
        if (overlay.dialog) {
            overlay.dialog.root.unmount()
            // Without the user, when its own code closes the alert
            callApp('closeAlert', overlay.dialog.id)
        }
        // An alert that opened again under its key is still there
        if (
            overlay.kind === 'alert' &&
            !next.some(other => other.key === overlay.key)
        )
            tellWatchers(watcher => watcher.closed(overlay.key))

        for (const tell of [overlay.tellFrame, overlay.onDismiss])
            try {
                tell?.()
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

/** Hears when a sheet or an alert opens or closes. */
export const watchOverlays = subscribe

/** Whether the overlay needs a view to hang on. One that Android shows as a dialog doesn't. */
const waits = ({ dialog, pressed }: Overlay) => !dialog && !pressed

/** Whether the overlay is an alert whose button works, on the outlet that shows the overlays now. */
const worksHere = ({ pressed }: Overlay) =>
    pressed !== undefined && pressed.outlet === activeHost()

export const needsOutlet = () => overlays.some(waits)

/**
 * `screens/sheets.tsx` has an outlet over Phoenix's own screens, and says here when a sheet belongs there: while no
 * view of Duskcord shows. Duskcord's section in the settings has an outlet all the time, also while the settings are
 * closed.
 */
export function setPhoenixOutlet(asks: () => boolean) {
    asksPhoenix = asks
}

/** Whether what is open hangs on Phoenix's own screens. */
export const hangsOnPhoenix = () => isOnPhoenix

/** Phoenix has no place for what is open. What stays open shows on the next view of Duskcord. */
export function leavePhoenix() {
    if (!isOnPhoenix) return
    isOnPhoenix = false
    for (const listener of [...listeners]) listener()
}

/**
 * Duskcord's views came onto the screen or left it, as the app tells. What is open can hang on one that left, such as
 * the question of a page that closes itself. It needs another place then: Android's dialog for an alert, and one of
 * Phoenix's screens for a sheet.
 */
export function viewsShown() {
    if (isOnPhoenix || !needsOutlet()) return
    // A page that just opened shows in a moment
    if (openPages().length || callApp<boolean>('showing') !== false) return

    for (const overlay of overlays)
        if (overlay.kind === 'alert' && waits(overlay)) showDialog(overlay)
    publish([...overlays])
}

/** A sheet that Phoenix draws itself, which Discord's code opens by a name, such as the menu of a message. */
export interface PhoenixSheet {
    readonly key: string
    /** Draws the component of the sheet, which holds what plugins add to it. */
    open(Sheet: React.ComponentType<any>, props: AnyProps): void
    close(): void
}

/** The sheet of Phoenix that is open. It is below every sheet of Duskcord. */
let phoenixSheet: PhoenixSheet | undefined

/** Phoenix opened a sheet of its own, or closed it. */
export function setPhoenixSheet(sheet: PhoenixSheet | undefined) {
    phoenixSheet = sheet
}

function closePhoenixSheet() {
    const sheet = phoenixSheet
    phoenixSheet = undefined
    sheet?.close()
}

function open(overlay: Overlay, stacking?: string) {
    let next = overlays.filter(other => other.key !== overlay.key)

    // Discord shows one sheet at a time unless it is asked to stack them
    if (overlay.kind === 'sheet') {
        if (stacking === 'replaceAll') {
            next = next.filter(other => other.kind !== 'sheet')
            closePhoenixSheet()
        } else if (stacking !== 'stack') {
            const top = next.findLastIndex(other => other.kind === 'sheet')
            if (top !== -1) next = next.filter((_, index) => index !== top)
            else closePhoenixSheet()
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
let nextDialog = 1

/** What the app answers for a dialog that Android couldn't show, as when no activity is on the screen. */
const DialogNotShown = -2

/**
 * Shows an alert as an Android dialog. The alert runs as a React tree that draws nothing, where Discord's alert and
 * its buttons tell their texts and what a press does.
 *
 * Returns false for an alert that isn't made of these parts, and for one that holds more than a dialog can show, such
 * as a field for a text. It is a sheet then.
 */
function showDialog(overlay: Overlay): boolean {
    const parts: DialogParts = { buttons: [] }
    const root = createRoot('none')

    try {
        root.render(
            <ThemeRoot>
                <DialogContext.Provider value={parts}>
                    <AlertContext.Provider
                        value={{ close: () => closeThis(overlay) }}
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
    const isPlain =
        parts.buttons.length <= MaxDialogButtons &&
        !root.surface.children.length &&
        isOnlyText([modal?.title, modal?.content, modal?.extraContent])
    // Without a place for a sheet, the question alone is better than none
    if (!modal || (!isPlain && asksPhoenix())) {
        root.unmount()
        return false
    }

    const id = nextDialog++
    overlay.dialog = { root, id }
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
        id,
    ).then(chosen => {
        // Its own code closed the alert while the dialog showed
        if (!overlays.includes(overlay)) return

        if (chosen === DialogNotShown) {
            // It waits as a sheet, for a view that it can hang on
            root.unmount()
            overlay.dialog = undefined
            publish([...overlays])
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
    const done = () => closeThis(overlay)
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

/** Closes this one, and not another one that opened under its key since. */
function closeThis(overlay: Overlay) {
    if (overlays.includes(overlay))
        change(overlays.filter(other => other !== overlay))
}

export const ActionSheetActionCreators = {
    openLazy(
        sheet: Promise<{ default: React.ComponentType<any> }>,
        key: string,
        props?: AnyProps,
        stacking?: string,
    ) {
        // The one of now, as the user can close it before the component is there
        const own = phoenixSheet?.key === key ? phoenixSheet : undefined

        Promise.resolve(sheet).then(
            ({ default: Sheet }) => {
                if (own) return own.open(Sheet, props ?? {})

                open(
                    {
                        key,
                        kind: 'sheet',
                        element: <Sheet {...props} />,
                        dismissable: true,
                    },
                    stacking,
                )
            },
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
        if (target === undefined || target === phoenixSheet?.key)
            closePhoenixSheet()
        else close(target)
    },
    hideAllActionSheets() {
        change(overlays.filter(overlay => overlay.kind !== 'sheet'))
        closePhoenixSheet()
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

/** Closes a sheet or an alert whose component failed, as it would stay empty. */
function failed(overlay: Overlay, error: unknown) {
    const { key, kind } = overlay
    hostLog(
        LogLevel.Error,
        `The ${kind} ${key} failed and closes: ${describe(error)}`,
    )
    closeThis(overlay)
}

interface Host {
    id: number
    /** Over Phoenix's own screens. */
    onPhoenix: boolean
}

// In the order they came on screen. The last one of its kind shows the overlays.
let hosts: readonly Host[] = []
let nextHost = 1
const hostListeners = new Set<() => void>()

const subscribeHosts = (listener: () => void) => {
    hostListeners.add(listener)
    return () => void hostListeners.delete(listener)
}

function setHosts(next: readonly Host[]) {
    hosts = next
    for (const listener of [...hostListeners]) listener()
}

const activeHost = () =>
    hosts.findLast(host => host.onPhoenix === isOnPhoenix)?.id

function subscribeActive(listener: () => void) {
    const ends = [subscribe(listener), subscribeHosts(listener)]
    return () => {
        for (const end of ends) end()
    }
}

/**
 * Where sheets hang on. Every page of Duskcord and its section in the settings have one, and Phoenix's screens get
 * one while a sheet needs it, see `screens/sheets.tsx`. One of them shows the sheets, so each is drawn once: the one
 * over Phoenix's screens while no view of Duskcord shows, else the one that came on screen last.
 */
export function OverlayOutlet({ onPhoenix = false }: { onPhoenix?: boolean }) {
    useLightTheme()
    const id = useRef(0)
    if (!id.current) id.current = nextHost++

    useEffect(() => {
        const own = { id: id.current, onPhoenix }
        setHosts([...hosts, own])
        return () => setHosts(hosts.filter(host => host !== own))
    }, [onPhoenix])

    const shown = useSyncExternalStore(subscribe, () => overlays)
    const active = useSyncExternalStore(subscribeActive, activeHost)
    if (active !== id.current) return null

    return shown
        .filter(overlay => waits(overlay) || worksHere(overlay))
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
                                value={{
                                    close: () => closeThis(overlay),
                                    pressed(button) {
                                        const outlet = id.current
                                        overlay.pressed = { button, outlet }
                                    },
                                    working: overlay.pressed?.button,
                                }}
                            >
                                <Guard failed={error => failed(overlay, error)}>
                                    {overlay.element}
                                </Guard>
                            </AlertContext.Provider>
                        </OverlayContext.Provider>
                    </view>
                </scroll>
            </sheet>
        ))
}

/**
 * Closes the sheets and alerts that the user may close, as when the screen below them goes away. An alert that
 * has to be answered stays, see {@link viewsShown}. So does one that Android shows, which hangs on no screen.
 */
export function closeOverlaysOfUser() {
    const stay = overlays.filter(
        overlay => !overlay.dismissable || overlay.dialog,
    )
    if (stay.length !== overlays.length) change(stay)
}

/** Closes the top sheet or alert that the user may close. Returns whether there was one. */
export function closeTopOverlay(): boolean {
    const top = overlays.findLast(
        overlay => waits(overlay) || worksHere(overlay),
    )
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
            closeActionSheet: () => overlay && closeThis(overlay),
        }),
        [overlay],
    )

    // Runs when the sheet goes away, in whatever way. One that only moves to another view is drawn anew there.
    const latest = useRef(onDismiss)
    latest.current = onDismiss
    useEffect(() => {
        const tell = () => latest.current?.()
        if (!overlay) return tell
        overlay.tellFrame = tell
    }, [overlay])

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
