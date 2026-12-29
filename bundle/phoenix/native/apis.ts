import { useSyncExternalStore } from 'react'
import { batchedUpdates } from '../render/reconciler'
import { appWindow, callApp, callAppLater } from './app'
import { parseColor } from './color'
import { flattenStyle } from './style'
import { isLightTheme, onThemeChange } from './theme'
import type { StyleInput } from './style'

/**
 * The parts of React Native that are not views: facts about the phone, links, the clipboard, dialogs and so on.
 * Each does what the React Native one does where Phoenix allows it. The rest answer with what a quiet phone would.
 */

type Listener = (...args: any[]) => void

const subscription = (remove: () => void = () => {}) => ({ remove })

class Emitter {
    private listeners = new Map<string, Set<Listener>>()

    addListener(name: string, listener: Listener) {
        let set = this.listeners.get(name)
        if (!set) this.listeners.set(name, (set = new Set()))
        set.add(listener)
        return subscription(() => void set.delete(listener))
    }

    removeAllListeners(name?: string) {
        if (name === undefined) this.listeners.clear()
        else this.listeners.delete(name)
    }

    emit(name: string, ...args: unknown[]) {
        for (const listener of [...(this.listeners.get(name) ?? [])])
            listener(...args)
    }

    listenerCount(name: string) {
        return this.listeners.get(name)?.size ?? 0
    }
}

export const DeviceEventEmitter = new Emitter()

export class NativeEventEmitter extends Emitter {
    // React Native's takes the native module
    constructor(_module?: unknown) {
        super()
    }
}

export const Platform = {
    OS: 'android' as const,
    get Version() {
        return appWindow().sdk
    },
    isTesting: false,
    isTV: false,
    get constants() {
        const { sdk } = appWindow()
        return {
            Version: sdk,
            Release: String(sdk),
            reactNativeVersion: { major: 0, minor: 0, patch: 0 },
        }
    },
    select<T>(spec: { android?: T; native?: T; default?: T }): T | undefined {
        return 'android' in spec
            ? spec.android
            : 'native' in spec
              ? spec.native
              : spec.default
    },
}

const dimensions = () => {
    const { width, height, scale, fontScale } = appWindow()
    return { width, height, scale, fontScale }
}

export const Dimensions = {
    get: (_what?: string) => dimensions(),
    set() {},
    addEventListener: () => subscription(),
    removeEventListener() {},
}

export const useWindowDimensions = dimensions

export const PixelRatio = {
    get: () => appWindow().scale,
    getFontScale: () => appWindow().fontScale,
    getPixelSizeForLayoutSize: (size: number) =>
        Math.round(size * appWindow().scale),
    roundToNearestPixel: (size: number) =>
        Math.round(size * appWindow().scale) / appWindow().scale,
}

const absoluteFill = {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
} as const

export const StyleSheet = {
    create: <T>(styles: T): T => styles,
    flatten: (style: StyleInput) => flattenStyle(style),
    compose: (a: StyleInput, b: StyleInput) => (a && b ? [a, b] : (a ?? b)),
    absoluteFill,
    absoluteFillObject: absoluteFill,
    hairlineWidth: 0.5,
    setStyleAttributePreprocessor() {},
}

const colorScheme = () => (isLightTheme() ? 'light' : 'dark')

export const Appearance = {
    getColorScheme: colorScheme,
    setColorScheme() {},
    addChangeListener: (listener: Listener) =>
        subscription(
            onThemeChange(() => listener({ colorScheme: colorScheme() })),
        ),
}

export const useColorScheme = () =>
    useSyncExternalStore(onThemeChange, colorScheme)

export const Linking = {
    openURL: async (url: string) => void callApp('openUrl', String(url)),
    canOpenURL: async (_url: string) => true,
    getInitialURL: async () => null,
    openSettings: async () => void callApp('openAppSettings'),
    sendIntent: async () => {},
    addEventListener: () => subscription(),
}

export const Clipboard = {
    setString: (text: string) => void callApp('clipboard.set', String(text)),
    getString: async () => callApp<string>('clipboard.get') ?? '',
    hasString: async () => Boolean(callApp<string>('clipboard.get')),
}

export const ToastAndroid = {
    SHORT: 0,
    LONG: 1,
    TOP: 0,
    BOTTOM: 1,
    CENTER: 2,
    show: (text: string, duration = 0) =>
        void callApp('toast', String(text), duration === 1),
    showWithGravity: (text: string, duration = 0) =>
        void callApp('toast', String(text), duration === 1),
    showWithGravityAndOffset: (text: string, duration = 0) =>
        void callApp('toast', String(text), duration === 1),
}

interface AlertButton {
    text?: string
    onPress?: (value?: string) => void
    style?: 'default' | 'cancel' | 'destructive'
}

export const Alert = {
    /** Shows an Android dialog. Android has room for three buttons. */
    alert(
        title?: string,
        message?: string,
        buttons?: AlertButton[],
        options?: { cancelable?: boolean; onDismiss?: () => void },
    ) {
        const shown = (buttons?.length ? buttons : [{ text: 'OK' }]).slice(0, 3)

        callAppLater<number>(
            'alert',
            title ?? '',
            message ?? '',
            shown.map(button => ({
                text: button.text ?? 'OK',
                style: button.style ?? 'default',
            })),
            options?.cancelable !== false,
        ).then(chosen => {
            if (typeof chosen === 'number' && chosen >= 0)
                shown[chosen]?.onPress?.()
            else options?.onDismiss?.()
        })
    },
    prompt() {},
}

export const Share = {
    sharedAction: 'sharedAction',
    dismissedAction: 'dismissedAction',
    async share(content: { message?: string; url?: string; title?: string }) {
        callApp(
            'share',
            content.message ?? content.url ?? '',
            content.title ?? '',
        )
        return { action: 'sharedAction' }
    },
}

export const Vibration = {
    vibrate: (pattern?: number | number[]) =>
        void callApp('vibrate', typeof pattern === 'number' ? pattern : 40),
    cancel() {},
}

export const Keyboard = {
    dismiss: () => void callApp('hideKeyboard'),
    addListener: () => subscription(),
    removeAllListeners() {},
    isVisible: () => false,
    metrics: () => undefined,
    scheduleLayoutAnimation() {},
}

const backListeners = new Set<() => boolean | null | undefined>()

export const BackHandler = {
    exitApp() {},
    addEventListener(
        _name: string,
        listener: () => boolean | null | undefined,
    ) {
        backListeners.add(listener)
        return subscription(() => void backListeners.delete(listener))
    },
    removeEventListener(
        _name: string,
        listener: () => boolean | null | undefined,
    ) {
        backListeners.delete(listener)
    },
}

/** Asks the listeners of the back button, the newest first. Returns whether one of them took the press. */
export function handleBackPress(): boolean {
    for (const listener of [...backListeners].reverse())
        if (listener()) return true
    return false
}

const appStateListeners = new Set<(state: string) => void>()

/** Whether Discord is on screen: `active`, or `background` after the user left it. */
export const AppState = {
    currentState: 'active',
    isAvailable: true,
    addEventListener(event: string, listener: (state: string) => void) {
        if (event !== 'change') return subscription()

        appStateListeners.add(listener)
        return { remove: () => void appStateListeners.delete(listener) }
    },
    removeEventListener(_event: string, listener: (state: string) => void) {
        appStateListeners.delete(listener)
    },
}

/** The app tells when Discord comes to the screen or leaves it. Returns whether that was a change. */
export function setAppState(state: string): boolean {
    if (AppState.currentState === state) return false

    AppState.currentState = state
    for (const listener of [...appStateListeners]) listener(state)
    return true
}

export const InteractionManager = {
    runAfterInteractions(task?: (() => void) | { gen: () => void }) {
        const run = typeof task === 'function' ? task : task?.gen
        const promise = new Promise<void>(resolve =>
            setTimeout(() => {
                run?.()
                resolve()
            }, 0),
        )
        return {
            // biome-ignore lint/suspicious/noThenProperty: Code awaits what React Native returns here
            then: promise.then.bind(promise),
            done: promise.then.bind(promise),
            cancel() {},
        }
    },
    createInteractionHandle: () => 0,
    clearInteractionHandle() {},
    setDeadline() {},
}

export const LayoutAnimation = {
    configureNext() {},
    create: () => ({}),
    easeInEaseOut() {},
    linear() {},
    spring() {},
    Types: {},
    Properties: {},
    Presets: { easeInEaseOut: {}, linear: {}, spring: {} },
}

export const I18nManager = {
    isRTL: false,
    doLeftAndRightSwapInRTL: true,
    allowRTL() {},
    forceRTL() {},
    getConstants: () => ({
        isRTL: false,
        doLeftAndRightSwapInRTL: true,
        localeIdentifier: appWindow().locale.replace('-', '_'),
    }),
}

export const AccessibilityInfo = {
    isScreenReaderEnabled: async () => false,
    isReduceMotionEnabled: async () => false,
    isBoldTextEnabled: async () => false,
    isGrayscaleEnabled: async () => false,
    isInvertColorsEnabled: async () => false,
    isReduceTransparencyEnabled: async () => false,
    addEventListener: () => subscription(),
    announceForAccessibility() {},
    setAccessibilityFocus() {},
}

export const UIManager = {
    measure() {},
    measureInWindow() {},
    measureLayout() {},
    getViewManagerConfig: () => null,
    hasViewManagerConfig: () => false,
    setLayoutAnimationEnabledExperimental() {},
    dispatchViewManagerCommand() {},
}

export const PanResponder = {
    create: () => ({ panHandlers: {} }),
}

export const LogBox = {
    ignoreLogs() {},
    ignoreAllLogs() {},
    install() {},
    uninstall() {},
}

/** React Native's native modules by name. Phoenix has none. */
export const NativeModules = new Proxy({} as Record<string, unknown>, {
    get: () => undefined,
})

export const TurboModuleRegistry = {
    get: (_name: string) => null,
    getEnforcing(name: string): never {
        throw new Error(`Discord's Phoenix client has no native module ${name}`)
    },
}

export const processColor = (color: unknown) => parseColor(color)
export const findNodeHandle = () => null
export const unstable_batchedUpdates = batchedUpdates
