import { createContext, useState } from 'react'
import { describe } from '../env/console'
import { Clipboard } from '../native/apis'
import { appWindow, callAppLater } from '../native/app'
import {
    FlatList,
    ScrollView,
    SectionList,
    TextInput,
    View,
} from '../native/components'

/**
 * Libraries that Discord's bundle has inside and that Duskcord and plugins take from there. Here each one is a small
 * stand-in with the same names.
 */

type AnyProps = Record<string, any>

function Passes(props: AnyProps) {
    return props.children ?? null
}

// The frame of a page already keeps clear of the status bar, and Phoenix keeps its pages clear of the bar below
const insets = { top: 0, right: 0, bottom: 0, left: 0 }

const frame = () => ({
    x: 0,
    y: 0,
    width: appWindow().width,
    height: appWindow().height,
})

/** `react-native-safe-area-context` */
export const SafeAreaContext = {
    SafeAreaProvider: Passes,
    SafeAreaView: View,
    SafeAreaInsetsContext: createContext(insets),
    SafeAreaFrameContext: createContext({ x: 0, y: 0, width: 0, height: 0 }),
    SafeAreaConsumer: (props: AnyProps) => props.children?.(insets) ?? null,
    useSafeAreaInsets: () => insets,
    useSafeAreaFrame: frame,
    useSafeArea: () => insets,
    withSafeAreaInsets: (component: unknown) => component,
    get initialWindowMetrics() {
        return { insets, frame: frame() }
    },
    get initialMetrics() {
        return { insets, frame: frame() }
    },
}

interface Network {
    connected?: boolean
    metered?: boolean
    kind?: string
}

function netState(network: Network | undefined) {
    const connected = network?.connected !== false

    return {
        type: network?.kind ?? 'unknown',
        isConnected: connected,
        isInternetReachable: connected,
        isWifiEnabled: network?.kind === 'wifi',
        details: { isConnectionExpensive: Boolean(network?.metered) },
    }
}

/** `@react-native-community/netinfo`. The app tells whether the phone is connected and whether the data costs. */
export const NetInfo = {
    fetch: async () => netState(await callAppLater<Network>('network')),
    refresh: async () => netState(await callAppLater<Network>('network')),
    addEventListener: () => () => {},
    useNetInfo: () => netState(undefined),
    configure() {},
}

/** `@react-native-clipboard/clipboard` */
export const ClipboardModule = {
    default: Clipboard,
    useClipboard() {
        const [text, setText] = useState('')
        return [
            text,
            (next: string) => {
                Clipboard.setString(next)
                setText(next)
            },
        ] as const
    },
}

/** `@shopify/flash-list`. Its list only draws the rows on screen. These draw every row. */
export const FlashListModule = {
    FlashList: FlatList,
    MasonryFlashList: FlatList,
    AnimatedFlashList: FlatList,
    useBlankAreaTracker: () => [{ current: null }, () => {}],
    useMappingHelper: () => ({ getMappingKey: (key: unknown) => key }),
    useRecyclingState: useState,
    useLayoutState: useState,
}

const sheetRef = { current: null }

/** `@gorhom/bottom-sheet`. Sheets are Phoenix's own here, so these only hold their content. */
export const BottomSheetModule = {
    default: View,
    BottomSheetModal: View,
    BottomSheetModalProvider: Passes,
    BottomSheetView: View,
    BottomSheetScrollView: ScrollView,
    BottomSheetFlatList: FlatList,
    BottomSheetSectionList: SectionList,
    BottomSheetTextInput: TextInput,
    BottomSheetBackdrop: () => null,
    BottomSheetHandle: () => null,
    BottomSheetFooter: Passes,
    useBottomSheet: () => ({
        expand() {},
        collapse() {},
        close() {},
        snapToIndex() {},
        forceClose() {},
    }),
    useBottomSheetModal: () => ({ dismiss() {}, dismissAll() {} }),
    useBottomSheetInternal: () => ({}),
    useBottomSheetDynamicSnapPoints: () => ({}),
    BottomSheetFooterContainer: Passes,
    createBottomSheetScrollableComponent: () => ScrollView,
    sheetRef,
}

/** The part of Node's `util` that the bundle hands to plugins. */
export const nodeUtil = {
    inspect: (value: unknown) => describe(value),
    format: (...args: unknown[]) =>
        args
            .map(arg => (typeof arg === 'string' ? arg : describe(arg)))
            .join(' '),
    inherits(child: { prototype: object }, parent: { prototype: object }) {
        Object.setPrototypeOf(child.prototype, parent.prototype)
    },
    promisify:
        (fn: (...args: any[]) => void) =>
        (...args: unknown[]) =>
            new Promise((resolve, reject) =>
                fn(...args, (error: unknown, value: unknown) =>
                    error ? reject(error) : resolve(value),
                ),
            ),
    isDeepStrictEqual: (a: unknown, b: unknown) => describe(a) === describe(b),
    deprecate: <T,>(fn: T) => fn,
    types: {},
}
