import { useEffect, useRef, useSyncExternalStore } from 'react'
import { callApp } from '../../native/app'
import { cssColor, isThemedColor } from '../../native/color'
import { Pressable, ScrollView, View } from '../../native/components'
import { useLightTheme } from '../../native/theme'
import { DefaultSizeContext, isSizeToken, semanticColor } from '../tokens'
import { Text } from './text'

type AnyProps = Record<string, any>

/**
 * Makes a hook that returns the styles with the colors of the current theme, as plain color texts.
 * Discord's own does the same, so a page can read `styles.title.color`.
 */
export function createStyles<S extends Record<string, AnyProps>>(
    sheet: S | ((...args: any[]) => S),
) {
    return function useStyles(...args: unknown[]): S {
        useLightTheme()

        const source = typeof sheet === 'function' ? sheet(...args) : sheet
        const resolved: Record<string, AnyProps> = {}

        for (const name in source) {
            const style: AnyProps = { ...source[name] }
            for (const key in style) {
                const value = style[key]
                if (isThemedColor(value)) style[key] = cssColor(value.resolve())
                else if (isSizeToken(value))
                    style[key] = value.resolve(DefaultSizeContext)
            }
            resolved[name] = style
        }

        return resolved as S
    }
}

/** A hint above a view. Here it shows as a short text at the bottom of the screen when it becomes visible. */
export function useTooltip(
    _target: unknown,
    props: { label: string; visible?: boolean },
) {
    const { label, visible } = props

    useEffect(() => {
        if (visible && label) callApp('toast', label, false)
    }, [visible, label])
}

interface Item {
    id: string
    label: string
    page?: React.ReactNode
    count?: number
    icon?: React.ReactNode
}

interface SegmentedState {
    items: Item[]
    pageWidth: number
    itemSpacing: number
    activeIndex: { value: number }
    setActiveIndex(index: number): void
    subscribe(listener: () => void): () => void
    getIndex(): number
    [name: string]: unknown
}

/** Keeps which tab is chosen, for the tab bar and the pages below it. */
export function useSegmentedControlState(props: AnyProps): SegmentedState {
    const callbacks = useRef(props)
    callbacks.current = props

    const state = useRef<SegmentedState | null>(null)

    if (!state.current) {
        const listeners = new Set<() => void>()
        const activeIndex = { value: props.defaultIndex ?? 0 }

        const commit = (index: number) => {
            if (activeIndex.value === index) return

            activeIndex.value = index
            for (const listener of [...listeners]) listener()
            callbacks.current.onSetActiveIndex?.(index)
            callbacks.current.onPageChange?.(index)
        }

        state.current = {
            items: props.items ?? [],
            pageWidth: props.pageWidth ?? 0,
            itemSpacing: props.itemSpacing ?? 24,
            activeIndex,
            visiblePageRange: { value: [0, 0] },
            scrollTarget: { value: -1 },
            scrollOverflow: { value: 0 },
            scrollOffset: { value: 0 },
            itemDimensions: { value: [] },
            pressedIndex: { value: -1 },
            pagerRef: { current: null },
            onPageChangeRef: { current: undefined },
            setActiveIndex(index: number) {
                const start = callbacks.current.onPageChangeStart
                if (start) start(index, () => commit(index))
                else commit(index)
            },
            subscribe(listener) {
                listeners.add(listener)
                return () => void listeners.delete(listener)
            },
            getIndex: () => activeIndex.value,
        }
    }

    state.current.items = props.items ?? []
    state.current.pageWidth = props.pageWidth ?? 0
    return state.current
}

function useIndex(state: SegmentedState): number {
    return useSyncExternalStore(state.subscribe, state.getIndex)
}

/** A bar of tabs with a line under the chosen one. */
export function Tabs(props: AnyProps) {
    useLightTheme()
    const state = props.state as SegmentedState
    const chosen = useIndex(state)
    const grow = props.grow !== false
    const format: (count: number) => string = props.formatCount ?? String

    const bar = state.items.map((item, index) => {
        const active = index === chosen

        return (
            <Pressable
                accessibilityLabel={item.label}
                accessibilityRole="tab"
                key={item.id}
                onPress={() => state.setActiveIndex(index)}
                style={{
                    flex: grow ? 1 : undefined,
                    alignItems: 'center',
                    gap: 6,
                    paddingTop: 8,
                }}
            >
                <Text
                    color={active ? 'text-default' : 'text-muted'}
                    lineClamp={1}
                    variant="text-sm/semibold"
                >
                    {item.count === undefined
                        ? item.label
                        : `${item.label} ${format(item.count)}`}
                </Text>
                <View
                    style={{
                        height: 2,
                        alignSelf: 'stretch',
                        borderRadius: 1,
                        backgroundColor: active
                            ? semanticColor(
                                  'CONTROL_PRIMARY_BACKGROUND_DEFAULT',
                              )
                            : undefined,
                    }}
                />
            </Pressable>
        )
    })

    if (grow)
        return (
            <View style={{ flexDirection: 'row', gap: state.itemSpacing }}>
                {bar}
            </View>
        )
    return (
        <ScrollView
            contentContainerStyle={{ gap: state.itemSpacing }}
            horizontal
            style={{ flexGrow: 0 }}
        >
            {bar}
        </ScrollView>
    )
}

/** A row of choices in one rounded box, with the chosen one filled. */
export function SegmentedControl(props: AnyProps) {
    useLightTheme()
    const state = props.state as SegmentedState
    const chosen = useIndex(state)

    return (
        <View
            style={{
                flexDirection: 'row',
                padding: 4,
                borderRadius: 12,
                backgroundColor: semanticColor('BACKGROUND_MOD_SUBTLE'),
            }}
        >
            {state.items.map((item, index) => (
                <Pressable
                    accessibilityLabel={item.label}
                    accessibilityRole="tab"
                    key={item.id}
                    onPress={() => state.setActiveIndex(index)}
                    style={{
                        flex: 1,
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                        minHeight: 32,
                        borderRadius: 8,
                        backgroundColor:
                            index === chosen
                                ? semanticColor('BACKGROUND_MOD_STRONG')
                                : undefined,
                    }}
                >
                    {item.icon}
                    <Text
                        color={index === chosen ? 'text-default' : 'text-muted'}
                        lineClamp={1}
                        variant="text-sm/semibold"
                    >
                        {item.label}
                    </Text>
                </Pressable>
            ))}
        </View>
    )
}

/** The page of the chosen tab. Discord slides between the pages. Here the chosen one shows alone. */
export function SegmentedControlPages(props: AnyProps) {
    const state = props.state as SegmentedState
    const chosen = useIndex(state)

    return (
        <View style={{ alignSelf: 'stretch' }}>
            {state.items[chosen]?.page ?? null}
        </View>
    )
}
