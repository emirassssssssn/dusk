import { Clipboard } from '@duskcord/externals/react-native-clipboard'
import { ReactNativeSafeAreaContext } from '@duskcord/externals/react-native-safe-area-context'
import { getIconAssetId, showToast } from '@duskcord/ui'
import { AppLayers, resolveThemeColors } from '@duskcord/ui/_'
import {
    useCallback,
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from 'react'
import {
    BackHandler,
    Image,
    Platform,
    Pressable,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    useWindowDimensions,
    View,
} from 'react-native'
import { getModuleRegistry } from '~/module-browser'
import { t as moduleTexts } from '~/module-browser/messages'
import { openModulePage } from '~/module-browser/open'
import { styleInspectedPart } from '~/styles/actions'
import { t as styleTexts } from '~/styles/messages'
import {
    describeLayout,
    formatDetails,
    formatSize,
    getDetails,
} from './details'
import {
    findAppFibers,
    findCurrentFiber,
    getFiberName,
    getHostFibers,
    getInstanceFiber,
    getPath,
} from './fiber'
import { findFiberAt, getFabricUi, measureFiber } from './hit'
import { t } from './messages'
import {
    getInspectorMode,
    setInspectorMode,
    stopInspector,
    subscribeInspector,
} from './state'
import type { ModuleOwner } from '~/module-browser/registry'
import type { ElementDetails } from './details'
import type { Fiber, FiberKind } from './fiber'
import type { Frame } from './hit'

// This part sits next to the root of the app, outside of everything Discord sets up for its own screens.
// So it draws with plain React Native parts only, and reads the colors of the theme by hand.

/** Discord's dark colors, for a theme without one of them. */
const FallbackColors = {
    panel: '#242429',
    border: '#2d2d33',
    text: '#dfe0e2',
    muted: '#94959c',
    button: '#34343b',
    accent: '#5865f2',
}

type Colors = typeof FallbackColors

const ColorTokens: Record<keyof Colors, string> = {
    panel: 'BACKGROUND_SURFACE_HIGH',
    border: 'BORDER_SUBTLE',
    text: 'TEXT_DEFAULT',
    muted: 'TEXT_MUTED',
    button: 'BACKGROUND_MOD_NORMAL',
    accent: 'TEXT_LINK',
}

/** Colors of the boxes around parts, the same in every theme so they stand out. */
const BoxColors = {
    hover: { border: '#f0b232', fill: 'rgba(240, 178, 50, 0.18)' },
    picked: { border: '#5865f2', fill: 'rgba(88, 101, 242, 0.2)' },
}

/** Shade over the app while picking. A view with a color also keeps touches from the app's gestures. */
const PickShade = 'rgba(0, 0, 0, 0.12)'

const Mono = Platform.select({ ios: 'Menlo', default: 'monospace' })

const LabelHeight = 20

const KindLabels: Record<FiberKind, () => string> = {
    host: () => t.kindHost,
    function: () => t.kindFunction,
    class: () => t.kindClass,
    forwardRef: () => t.kindForwardRef,
    memo: () => t.kindMemo,
    context: () => t.kindContext,
    other: () => t.kindOther,
}

type Tab = 'style' | 'props' | 'layout'

const Tabs: [Tab, () => string][] = [
    ['style', () => t.style],
    ['props', () => t.props],
    ['layout', () => t.layout],
]

interface Found {
    fiber: Fiber
    frame: Frame | null
}

interface Selection {
    /** Named fibers from the root down to the picked one. */
    path: Fiber[]
    index: number
    frame: Frame | null
    details: ElementDetails
}

/** Space that the system bars take, read once. */
function getInsets() {
    try {
        const insets = ReactNativeSafeAreaContext.initialWindowMetrics?.insets
        if (insets)
            return {
                top: Math.max(insets.top, 8),
                bottom: Math.max(insets.bottom, 8),
            }
    } catch {}

    return {
        top: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) : 54,
        bottom: 24,
    }
}

const isLayers = (fiber: Fiber) => fiber.type === AppLayers

/** Finds the part of the app at a point, from the root view of the inspector's own root. */
async function locate(
    root: View | null,
    x: number,
    y: number,
): Promise<Found | null> {
    const ui = getFabricUi()
    const self = getInstanceFiber(root)
    if (!ui || !self) return null

    const roots = findAppFibers(self, isLayers).flatMap(fiber =>
        getHostFibers(fiber),
    )
    const hit = await findFiberAt(roots, x, y, ui)
    if (!hit) return null

    const fiber = findCurrentFiber(hit)
    return { fiber, frame: await measureFiber(fiber, ui) }
}

/** Where a part comes from, in the copied details. In English, as the rest of them. */
const describeOwner = (owner: ModuleOwner) =>
    `${owner.path ?? `module ${owner.id}`}${owner.key ? `, ${owner.key}` : ''}`

function copyDetails(
    details: ElementDetails,
    path: string[],
    owner: ModuleOwner | undefined,
) {
    try {
        Clipboard.setString(
            formatDetails(details, path, owner && describeOwner(owner)),
        )
        showToast({
            key: 'duskcord-inspector-copied',
            text: t.copied,
            kind: 'success',
        })
    } catch {}
}

/**
 * The module that exports the type of a part, looked up after the part shows, as it reads every loaded
 * module. Host parts come from no module.
 */
function useModuleOwner(fiber: Fiber | undefined) {
    const [owner, setOwner] = useState<ModuleOwner>()

    useEffect(() => {
        setOwner(undefined)
        if (!fiber) return

        const timer = setTimeout(() => {
            try {
                const registry = getModuleRegistry()
                setOwner(
                    registry.findOwner(fiber.elementType) ??
                        registry.findOwner(fiber.type),
                )
            } catch {}
        }, 0)
        return () => clearTimeout(timer)
    }, [fiber])

    return owner
}

function openOwner(owner: ModuleOwner) {
    // The page opens behind the panel, so only the buttons at the side stay
    if (openModulePage(owner.id)) setInspectorMode('small')
}

export default function InspectorLayer() {
    const mode = useSyncExternalStore(subscribeInspector, getInspectorMode)
    const root = useRef<View>(null)
    const colors = useMemo(
        () => resolveThemeColors(ColorTokens, FallbackColors),
        [],
    )
    const insets = useMemo(getInsets, [])
    const { width, height } = useWindowDimensions()

    const [selection, setSelection] = useState<Selection | null>(null)
    const [hover, setHover] = useState<Found | null>(null)
    const [isNothing, setNothing] = useState(false)

    const point = useRef<{ x: number; y: number } | null>(null)
    const frameRequest = useRef<number | null>(null)
    /** Counts the searches, so that only the answer of the last one shows. */
    const search = useRef(0)

    const cancelFrame = useCallback(() => {
        if (frameRequest.current === null) return
        cancelAnimationFrame(frameRequest.current)
        frameRequest.current = null
    }, [])

    // Follows the finger, one search for each frame of the screen
    const track = useCallback((x: number, y: number) => {
        point.current = { x, y }
        setNothing(false)
        if (frameRequest.current !== null) return

        frameRequest.current = requestAnimationFrame(() => {
            frameRequest.current = null
            const at = point.current
            if (!at) return

            const id = ++search.current
            locate(root.current, at.x, at.y).then(found => {
                if (id === search.current) setHover(found)
            })
        })
    }, [])

    const pick = useCallback(
        (x: number, y: number) => {
            cancelFrame()
            point.current = null

            const id = ++search.current
            locate(root.current, x, y).then(found => {
                if (id !== search.current) return

                setHover(null)
                if (!found) {
                    setNothing(true)
                    return
                }

                const path = getPath(found.fiber)
                setSelection({
                    path,
                    index: path.length - 1,
                    frame: found.frame,
                    details: getDetails(found.fiber, found.frame),
                })
                setInspectorMode('panel')
            })
        },
        [cancelFrame],
    )

    const choose = useCallback(
        (index: number) => {
            const ui = getFabricUi()
            const target = selection?.path[index]
            if (!ui || !selection || !target) return

            const fiber = findCurrentFiber(target)
            const id = ++search.current
            measureFiber(fiber, ui).then(frame => {
                if (id !== search.current) return

                setSelection(previous =>
                    previous?.path === selection.path
                        ? {
                              ...previous,
                              index,
                              frame,
                              details: getDetails(fiber, frame),
                          }
                        : previous,
                )
            })
        },
        [selection],
    )

    const cancelPicking = useCallback(() => {
        cancelFrame()
        point.current = null
        search.current++

        if (selection) setInspectorMode('panel')
        else stopInspector()
    }, [cancelFrame, selection])

    useEffect(() => {
        if (mode === 'picking') return

        setHover(null)
        setNothing(false)
    }, [mode])

    // The back button leaves picking, or closes the inspector
    useEffect(() => {
        if (mode !== 'picking' && mode !== 'panel') return

        const subscription = BackHandler.addEventListener(
            'hardwareBackPress',
            () => {
                if (mode === 'picking') cancelPicking()
                else stopInspector()
                return true
            },
        )
        return () => subscription.remove()
    }, [mode, cancelPicking])

    useEffect(() => cancelFrame, [cancelFrame])

    if (mode === 'off') return null

    const shown =
        mode === 'picking' ? hover : mode === 'panel' ? selection : null
    const shownName =
        mode === 'picking'
            ? hover && getFiberName(hover.fiber)
            : selection?.details.name
    const frame = shown?.frame
    const isFrameLow = frame ? frame.y + frame.height / 2 > height / 2 : false

    return (
        <View
            ref={root}
            collapsable={false}
            pointerEvents="box-none"
            style={StyleSheet.absoluteFill}
        >
            {mode === 'picking' && (
                <PickSurface onTrack={track} onPick={pick} />
            )}
            {frame && (
                <FrameBox
                    frame={frame}
                    label={`${shownName ?? '?'}  ${formatSize(frame)}`}
                    colors={
                        mode === 'picking' ? BoxColors.hover : BoxColors.picked
                    }
                    top={insets.top}
                    width={width}
                />
            )}
            {mode === 'picking' && (
                <PickBar
                    colors={colors}
                    top={insets.top + 8}
                    text={
                        isNothing
                            ? t.nothingHere
                            : hover && frame
                              ? `${shownName ?? '?'}  ${formatSize(frame)}`
                              : t.pickHint
                    }
                    onCancel={cancelPicking}
                />
            )}
            {mode === 'panel' && selection && (
                <Panel
                    selection={selection}
                    colors={colors}
                    place={
                        isFrameLow
                            ? { top: insets.top + 8 }
                            : { bottom: insets.bottom + 8 }
                    }
                    maxHeight={height * 0.45}
                    onChoose={choose}
                    onPick={() => setInspectorMode('picking')}
                    onShrink={() => setInspectorMode('small')}
                    onClose={stopInspector}
                />
            )}
            {mode === 'small' && (
                <SmallBar
                    colors={colors}
                    top={height * 0.4}
                    onExpand={
                        selection ? () => setInspectorMode('panel') : undefined
                    }
                    onPick={() => setInspectorMode('picking')}
                    onClose={stopInspector}
                />
            )}
        </View>
    )
}

function PickSurface({
    onTrack,
    onPick,
}: {
    onTrack(x: number, y: number): void
    onPick(x: number, y: number): void
}) {
    return (
        <View
            style={[StyleSheet.absoluteFill, { backgroundColor: PickShade }]}
            onStartShouldSetResponder={() => true}
            onMoveShouldSetResponder={() => true}
            onResponderTerminationRequest={() => false}
            onResponderGrant={({ nativeEvent }) =>
                onTrack(nativeEvent.pageX, nativeEvent.pageY)
            }
            onResponderMove={({ nativeEvent }) =>
                onTrack(nativeEvent.pageX, nativeEvent.pageY)
            }
            onResponderRelease={({ nativeEvent }) =>
                onPick(nativeEvent.pageX, nativeEvent.pageY)
            }
        />
    )
}

function FrameBox({
    frame,
    label,
    colors,
    top,
    width,
}: {
    frame: Frame
    label: string
    colors: { border: string; fill: string }
    top: number
    width: number
}) {
    const isLabelAbove = frame.y - LabelHeight - 2 >= top

    return (
        <>
            <View
                pointerEvents="none"
                style={[
                    styles.box,
                    {
                        left: frame.x,
                        top: frame.y,
                        width: Math.max(frame.width, 2),
                        height: Math.max(frame.height, 2),
                        borderColor: colors.border,
                        backgroundColor: colors.fill,
                    },
                ]}
            />
            <View
                pointerEvents="none"
                style={[
                    styles.boxLabel,
                    {
                        left: Math.max(4, Math.min(frame.x, width - 160)),
                        top: isLabelAbove
                            ? frame.y - LabelHeight - 2
                            : frame.y + frame.height + 2,
                        maxWidth: width - 8,
                        backgroundColor: colors.border,
                    },
                ]}
            >
                <Text numberOfLines={1} style={styles.boxLabelText}>
                    {label}
                </Text>
            </View>
        </>
    )
}

function PickBar({
    colors,
    top,
    text,
    onCancel,
}: {
    colors: Colors
    top: number
    text: string
    onCancel(): void
}) {
    return (
        <View
            style={[
                styles.bar,
                {
                    top,
                    backgroundColor: colors.panel,
                    borderColor: colors.border,
                },
            ]}
        >
            <Text
                numberOfLines={2}
                style={[styles.barText, { color: colors.text }]}
            >
                {text}
            </Text>
            <Pressable
                accessibilityRole="button"
                onPress={onCancel}
                style={({ pressed }) => [
                    styles.textButton,
                    {
                        backgroundColor: colors.button,
                        opacity: pressed ? 0.7 : 1,
                    },
                ]}
            >
                <Text style={[styles.textButtonText, { color: colors.text }]}>
                    {t.cancel}
                </Text>
            </Pressable>
        </View>
    )
}

function IconButton({
    icon,
    label,
    colors,
    isDisabled,
    onPress,
}: {
    icon: string
    label: string
    colors: Colors
    isDisabled?: boolean
    onPress(): void
}) {
    const source = getIconAssetId(icon)

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ disabled: Boolean(isDisabled) }}
            disabled={isDisabled}
            hitSlop={4}
            onPress={onPress}
            style={({ pressed }) => [
                styles.iconButton,
                {
                    backgroundColor: pressed ? colors.button : 'transparent',
                    opacity: isDisabled ? 0.35 : 1,
                },
            ]}
        >
            {source === undefined ? (
                <Text style={[styles.iconFallback, { color: colors.text }]}>
                    {label.slice(0, 1)}
                </Text>
            ) : (
                <Image
                    source={source}
                    style={[styles.icon, { tintColor: colors.text }]}
                />
            )}
        </Pressable>
    )
}

function Panel({
    selection,
    colors,
    place,
    maxHeight,
    onChoose,
    onPick,
    onShrink,
    onClose,
}: {
    selection: Selection
    colors: Colors
    place: { top: number } | { bottom: number }
    maxHeight: number
    onChoose(index: number): void
    onPick(): void
    onShrink(): void
    onClose(): void
}) {
    const [tab, setTab] = useState<Tab>('style')
    const { details, path, index } = selection
    const owner = useModuleOwner(
        details.kind === 'host' ? undefined : path[index],
    )
    const names = useMemo(
        () => path.map(fiber => getFiberName(fiber) ?? '?'),
        [path],
    )

    const lines =
        tab === 'style'
            ? details.style
            : tab === 'props'
              ? details.props
              : describeLayout(details)
    const empty =
        tab === 'style'
            ? t.noStyle
            : tab === 'props'
              ? t.noProps
              : t.notMeasured
    const meta = details.frame
        ? `${KindLabels[details.kind]()}, ${formatSize(details.frame)}`
        : KindLabels[details.kind]()

    return (
        <View
            style={[
                styles.panel,
                place,
                {
                    maxHeight,
                    backgroundColor: colors.panel,
                    borderColor: colors.border,
                },
            ]}
        >
            <View style={styles.header}>
                <View style={styles.title}>
                    <Text
                        numberOfLines={1}
                        style={[styles.name, { color: colors.text }]}
                    >
                        {details.name}
                    </Text>
                    <Text
                        numberOfLines={1}
                        style={[styles.meta, { color: colors.muted }]}
                    >
                        {meta}
                    </Text>
                    {owner ? (
                        <Pressable
                            accessibilityRole="link"
                            accessibilityHint={t.openModule}
                            hitSlop={4}
                            onPress={() => openOwner(owner)}
                        >
                            <Text
                                numberOfLines={1}
                                ellipsizeMode="head"
                                style={[styles.meta, { color: colors.accent }]}
                            >
                                {owner.path ??
                                    moduleTexts.moduleNumber(owner.id)}
                            </Text>
                        </Pressable>
                    ) : null}
                </View>
                <IconButton
                    icon="ArrowSmallUpIcon"
                    label={t.parent}
                    colors={colors}
                    isDisabled={index === 0}
                    onPress={() => onChoose(index - 1)}
                />
                <IconButton
                    icon="CopyIcon"
                    label={t.copy}
                    colors={colors}
                    onPress={() =>
                        copyDetails(details, names.slice(0, index + 1), owner)
                    }
                />
                <IconButton
                    icon="PaintbrushThinIcon"
                    label={styleTexts.styleThis}
                    colors={colors}
                    onPress={() => {
                        if (styleInspectedPart(path, index)) onClose()
                    }}
                />
                <IconButton
                    icon="MagnifyingGlassIcon"
                    label={t.pick}
                    colors={colors}
                    onPress={onPick}
                />
                <IconButton
                    icon="ChevronSmallDownIcon"
                    label={t.shrink}
                    colors={colors}
                    onPress={onShrink}
                />
                <IconButton
                    icon="XSmallIcon"
                    label={t.close}
                    colors={colors}
                    onPress={onClose}
                />
            </View>
            <PathChips
                names={names}
                index={index}
                colors={colors}
                onChoose={onChoose}
            />
            <View style={styles.tabs}>
                {Tabs.map(([value, label]) => (
                    <Pressable
                        key={value}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: tab === value }}
                        onPress={() => setTab(value)}
                        style={[
                            styles.tab,
                            {
                                backgroundColor:
                                    tab === value
                                        ? colors.button
                                        : 'transparent',
                            },
                        ]}
                    >
                        <Text
                            style={[
                                styles.tabText,
                                {
                                    color:
                                        tab === value
                                            ? colors.text
                                            : colors.muted,
                                },
                            ]}
                        >
                            {label()}
                        </Text>
                    </Pressable>
                ))}
            </View>
            {tab === 'style' && details.styleFrom ? (
                <Text style={[styles.note, { color: colors.muted }]}>
                    {t.styleFrom(details.styleFrom)}
                </Text>
            ) : null}
            <ScrollView
                style={styles.lines}
                contentContainerStyle={styles.linesContent}
                nestedScrollEnabled
            >
                {lines.length ? (
                    lines.map((text, line) => (
                        <Text
                            // biome-ignore lint/suspicious/noArrayIndexKey: Lines of one tab never move
                            key={line}
                            selectable
                            style={[styles.line, { color: colors.text }]}
                        >
                            {text}
                        </Text>
                    ))
                ) : (
                    <Text style={[styles.line, { color: colors.muted }]}>
                        {empty}
                    </Text>
                )}
            </ScrollView>
        </View>
    )
}

function PathChips({
    names,
    index,
    colors,
    onChoose,
}: {
    names: string[]
    index: number
    colors: Colors
    onChoose(index: number): void
}) {
    const list = useRef<ScrollView>(null)
    /** Set for a new path, which shows from its end. */
    const toEnd = useRef(true)

    // biome-ignore lint/correctness/useExhaustiveDependencies: Runs for each new path
    useEffect(() => {
        toEnd.current = true
    }, [names])

    return (
        <ScrollView
            ref={list}
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chips}
            contentContainerStyle={styles.chipsContent}
            onContentSizeChange={() => {
                if (!toEnd.current) return
                toEnd.current = false
                list.current?.scrollToEnd({ animated: false })
            }}
        >
            {names.map((name, position) => (
                <Pressable
                    // biome-ignore lint/suspicious/noArrayIndexKey: Names of one path never move
                    key={position}
                    accessibilityRole="button"
                    onPress={() => onChoose(position)}
                    style={[
                        styles.chip,
                        {
                            backgroundColor:
                                position === index
                                    ? colors.accent
                                    : colors.button,
                        },
                    ]}
                >
                    <Text
                        numberOfLines={1}
                        style={[
                            styles.chipText,
                            {
                                color:
                                    position === index
                                        ? '#ffffff'
                                        : colors.text,
                            },
                        ]}
                    >
                        {name}
                    </Text>
                </Pressable>
            ))}
        </ScrollView>
    )
}

function SmallBar({
    colors,
    top,
    onExpand,
    onPick,
    onClose,
}: {
    colors: Colors
    top: number
    onExpand?(): void
    onPick(): void
    onClose(): void
}) {
    return (
        <View
            style={[
                styles.small,
                {
                    top,
                    backgroundColor: colors.panel,
                    borderColor: colors.border,
                },
            ]}
        >
            {onExpand && (
                <IconButton
                    icon="ChevronSmallUpIcon"
                    label={t.expand}
                    colors={colors}
                    onPress={onExpand}
                />
            )}
            <IconButton
                icon="MagnifyingGlassIcon"
                label={t.pick}
                colors={colors}
                onPress={onPick}
            />
            <IconButton
                icon="XSmallIcon"
                label={t.close}
                colors={colors}
                onPress={onClose}
            />
        </View>
    )
}

const styles = StyleSheet.create({
    box: {
        position: 'absolute',
        borderWidth: 2,
        borderRadius: 2,
    },
    boxLabel: {
        position: 'absolute',
        height: LabelHeight,
        justifyContent: 'center',
        paddingHorizontal: 6,
        borderRadius: 4,
    },
    boxLabelText: {
        color: '#ffffff',
        fontSize: 11,
        fontFamily: Mono,
    },
    bar: {
        position: 'absolute',
        left: 12,
        right: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
    },
    barText: {
        flex: 1,
        fontSize: 14,
        lineHeight: 18,
    },
    textButton: {
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 8,
    },
    textButtonText: {
        fontSize: 14,
        fontWeight: '600',
    },
    panel: {
        position: 'absolute',
        left: 8,
        right: 8,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        overflow: 'hidden',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        paddingHorizontal: 12,
    },
    title: {
        flex: 1,
        paddingRight: 4,
    },
    name: {
        fontSize: 16,
        fontWeight: '700',
        fontFamily: Mono,
    },
    meta: {
        marginTop: 2,
        fontSize: 12,
    },
    iconButton: {
        width: 34,
        height: 34,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 8,
    },
    icon: {
        width: 20,
        height: 20,
    },
    iconFallback: {
        fontSize: 14,
        fontWeight: '700',
    },
    chips: {
        flexGrow: 0,
        marginTop: 8,
    },
    chipsContent: {
        gap: 6,
        paddingHorizontal: 12,
    },
    chip: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    chipText: {
        fontSize: 12,
        fontFamily: Mono,
    },
    tabs: {
        flexDirection: 'row',
        gap: 6,
        marginTop: 8,
        paddingHorizontal: 12,
    },
    tab: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
    },
    tabText: {
        fontSize: 13,
        fontWeight: '600',
    },
    note: {
        marginTop: 8,
        paddingHorizontal: 12,
        fontSize: 12,
    },
    lines: {
        flexGrow: 0,
        flexShrink: 1,
        marginTop: 8,
    },
    linesContent: {
        paddingHorizontal: 12,
    },
    line: {
        fontSize: 12,
        lineHeight: 17,
        fontFamily: Mono,
    },
    small: {
        position: 'absolute',
        right: 8,
        gap: 4,
        padding: 4,
        borderRadius: 12,
        borderWidth: 1,
    },
})
