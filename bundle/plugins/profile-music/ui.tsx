import { getAssetIdByName } from '@duskcord/assets'
import Page from '@duskcord/components/Page'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import {
    ActionSheetActionCreators,
    AlertActionCreators,
    ToastActionCreators,
} from '@duskcord/discord/actions'
import { Tokens } from '@duskcord/discord/common/tokens'
import { Design } from '@duskcord/discord/design'
import {
    Component,
    startTransition,
    useDeferredValue,
    useEffect,
    useMemo,
    useRef,
    useState,
} from 'react'
import {
    ActivityIndicator,
    BackHandler,
    Pressable,
    ScrollView,
    View,
} from 'react-native'
import type { ComponentType, ReactNode } from 'react'
import type { ViewStyle } from 'react-native'

/** Small pieces that all pages of the plugin use. */

export const RowStyle: ViewStyle = {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
}

const KeyPrefix = 'PROFILE_MUSIC_'

/// GUARDS

interface GuardProps {
    children: ReactNode
    /** Shows nothing instead of a message, for cards on a profile. */
    isQuiet?: boolean
    onBack?(): void
}

const createGuard = () =>
    class ProfileMusicGuard extends Component<
        GuardProps,
        { hasFailed: boolean }
    > {
        state = { hasFailed: false }

        static getDerivedStateFromError = () => ({ hasFailed: true })

        componentDidCatch(error: unknown) {
            console.error('Profile Music', error)
        }

        render() {
            const { children, isQuiet, onBack } = this.props
            if (!this.state.hasFailed) return children
            if (isQuiet) return null
            return (
                <View style={{ gap: 16, padding: 16 }}>
                    <Design.Text color="text-default" variant="text-md/medium">
                        Something on this page didn't work. Your song is still
                        there.
                    </Design.Text>
                    <Design.Button
                        onPress={() => this.setState({ hasFailed: false })}
                        text="Try again"
                    />
                    {onBack && (
                        <Design.Button
                            onPress={onBack}
                            text="Go back"
                            variant="secondary"
                        />
                    )}
                </View>
            )
        }
    }

let Guard: ReturnType<typeof createGuard> | undefined
/** If a page or a card breaks, the rest of Discord goes on. */
export const getGuard = () => (Guard ??= createGuard())

/// MESSAGES

export function toast(text: string) {
    try {
        ToastActionCreators.open(`${KeyPrefix}TOAST`, { text })
    } catch (error) {
        console.error('Profile Music', error)
    }
}

export function confirm({
    action,
    content,
    isDangerous,
    onConfirm,
    title,
}: {
    action: string
    content: string
    isDangerous?: boolean
    onConfirm(): void
    title: string
}) {
    AlertActionCreators.openAlert(
        `${KeyPrefix}CONFIRM`,
        <Design.AlertModal
            actions={
                <>
                    <Design.AlertActionButton
                        onPress={onConfirm}
                        text={action}
                        variant={isDangerous ? 'destructive' : 'primary'}
                    />
                    <Design.AlertActionButton
                        text="Cancel"
                        variant="secondary"
                    />
                </>
            }
            content={content}
            title={title}
        />,
    )
}

/** A message with one button. */
export function inform({ content, title }: { content: string; title: string }) {
    AlertActionCreators.openAlert(
        `${KeyPrefix}INFO`,
        <Design.AlertModal
            actions={<Design.AlertActionButton text="OK" variant="primary" />}
            content={content}
            title={title}
        />,
    )
}

/// SHEETS

export function openSheet<T extends object>(
    key: string,
    Sheet: ComponentType<T>,
    props: T,
) {
    const Guard = getGuard()
    const GuardedSheet = (props: T) => (
        <Guard onBack={() => closeSheet(key)}>
            <Sheet {...props} />
        </Guard>
    )
    ActionSheetActionCreators.openLazy(
        Promise.resolve({ default: GuardedSheet as ComponentType<any> }),
        KeyPrefix + key,
        props,
    )
}

export function closeSheet(key: string) {
    try {
        ActionSheetActionCreators.hideActionSheet(KeyPrefix + key)
    } catch {}
}

export const Hint = ({ children }: { children: string }) => (
    <Design.Text color="text-muted" variant="text-sm/medium">
        {children}
    </Design.Text>
)

/** What went wrong, where the user looks. */
export const Problem = ({ children }: { children: string }) => (
    <Design.Text color="text-feedback-critical" variant="text-sm/medium">
        {children}
    </Design.Text>
)

export const Icon = ({ name }: { name: string }) => (
    <TableRowAssetIcon name={name} />
)

/** One of Discord's own icons, for a picture. */
export const getIcon = (name: string) =>
    getAssetIdByName(name, 'png') ?? getAssetIdByName(name)

/** Whether the page is still there when an answer comes. */
export function useIsOpen() {
    const isOpen = useRef(true)
    useEffect(() => {
        isOpen.current = true
        return () => {
            isOpen.current = false
        }
    }, [])
    return isOpen
}

/// PAGES

/** What one page can do. Does nothing anymore while another page is above it. */
export interface Navigation {
    open(create: (nav: Navigation) => ReactNode): void
    back(): void
}

export function Pages({ children }: { children(nav: Navigation): ReactNode }) {
    const [pages, setPages] = useState<ReactNode[]>([])
    const { first, goBack } = useMemo(() => {
        const createNavigation = (level: number): Navigation => ({
            // While the phone is busy, the same tap can come more than once
            open(create) {
                setPages(pages =>
                    pages.length === level
                        ? [...pages, create(createNavigation(level + 1))]
                        : pages,
                )
            },
            back() {
                setPages(pages =>
                    pages.length === level ? pages.slice(0, -1) : pages,
                )
            },
        })
        return {
            first: children(createNavigation(0)),
            goBack: () => setPages(pages => pages.slice(0, -1)),
        }
    }, [])

    const isFirst = !pages.length
    useEffect(() => {
        if (isFirst) return
        const { remove } = BackHandler.addEventListener(
            'hardwareBackPress',
            () => {
                goBack()
                return true
            },
        )
        return () => remove()
    }, [isFirst, goBack])

    const Guard = getGuard()
    return [first, ...pages].map((page, i) => (
        <View
            key={i}
            style={{ flex: 1, display: i === pages.length ? 'flex' : 'none' }}
        >
            <Guard onBack={i ? goBack : undefined}>{page}</Guard>
        </View>
    ))
}

/** The frame of a page. */
export function Screen({
    children,
    nav,
    title,
}: {
    children: ReactNode
    /** Nothing for the first page, as that one has no way back. */
    nav?: Navigation
    title?: string
}) {
    // The frame answers the tap right away, and the rest comes as soon as it is ready
    const isReady = useDeferredValue(true, false)

    return (
        <Page spacing={16}>
            {nav && title && (
                <View style={RowStyle}>
                    <Pressable
                        accessibilityLabel="Back"
                        accessibilityRole="button"
                        hitSlop={12}
                        onPress={nav.back}
                    >
                        <TableRowAssetIcon name="ArrowLargeLeftIcon" />
                    </Pressable>
                    <View style={{ flex: 1 }}>
                        <Design.Text
                            color="text-strong"
                            lineClamp={1}
                            variant="heading-lg/bold"
                        >
                            {title}
                        </Design.Text>
                    </View>
                </View>
            )}
            {isReady ? (
                <ScrollView
                    keyboardShouldPersistTaps="handled"
                    style={{ flex: 1 }}
                >
                    <Design.Stack spacing={24} style={{ paddingBottom: 48 }}>
                        {children}
                    </Design.Stack>
                </ScrollView>
            ) : (
                <ActivityIndicator style={{ paddingTop: 48 }} />
            )}
        </Page>
    )
}

/// INPUTS

const createChipStyles = () => {
    const { colors } = Tokens.default
    return Design.createStyles({
        chip: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 6,
            paddingHorizontal: 14,
            paddingVertical: 8,
            borderRadius: 999,
            backgroundColor: colors.CONTROL_SECONDARY_BACKGROUND_DEFAULT,
        },
        chosen: { backgroundColor: colors.CONTROL_PRIMARY_BACKGROUND_DEFAULT },
        text: { color: colors.CONTROL_SECONDARY_TEXT_DEFAULT },
        chosenText: { color: colors.CONTROL_PRIMARY_TEXT_DEFAULT },
    })
}
let useChipStyles: ReturnType<typeof createChipStyles> | undefined

/** Buttons in one line. One of them is chosen. */
export function Chips<T extends string | number>({
    chosen,
    items,
    onPress,
}: {
    chosen: T
    items: readonly { value: T; label: string }[]
    onPress(value: T): void
}) {
    useChipStyles ??= createChipStyles()
    const styles = useChipStyles()

    return (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {items.map(({ label, value }) => {
                const isChosen = value === chosen
                return (
                    <Pressable
                        accessibilityLabel={label}
                        accessibilityRole="button"
                        accessibilityState={{ selected: isChosen }}
                        key={String(value)}
                        onPress={() => onPress(value)}
                        style={[styles.chip, isChosen && styles.chosen]}
                    >
                        <Design.Text
                            style={isChosen ? styles.chosenText : styles.text}
                            variant="text-sm/semibold"
                        >
                            {label}
                        </Design.Text>
                    </Pressable>
                )
            })}
        </View>
    )
}

/** The slider would jump if it got its own value back while it moves. */
function useSliderValue(value: number) {
    const [start, setStart] = useState(value)
    const latest = useRef(value)

    useEffect(() => {
        if (value === latest.current) return
        latest.current = value
        setStart(value)
    }, [value])

    return [start, latest] as const
}

/**
 * Discord's slider, with a name and the value next to it.
 *
 * Discord 360 gave its slider other names for what it takes: `minValue`,
 * `maxValue` and `onChange`, where Discord 352 has `minimumValue`,
 * `maximumValue` and `onValueChange`. A slider that gets only the old names
 * moves on the new Discord, but tells nobody. So this one gives both, and each
 * Discord reads its own.
 */
export function NumberSlider({
    label,
    max,
    min,
    onChange,
    step = 1,
    text,
    value,
}: {
    label: string
    max: number
    min: number
    onChange(value: number): void
    step?: number
    text: string
    value: number
}) {
    const [start, latest] = useSliderValue(value)
    const Slider = Design.Slider as unknown as ComponentType<
        Record<string, unknown>
    >

    function change(next: unknown) {
        // Discord 352 hands its slider on to one that could send its whole event
        const given =
            typeof next === 'number'
                ? next
                : (next as { nativeEvent?: { value?: unknown } } | null)
                      ?.nativeEvent?.value
        if (typeof given !== 'number' || !Number.isFinite(given)) return

        const fixed = Math.min(max, Math.max(min, given))
        if (fixed === latest.current) return
        latest.current = fixed
        // A finger is faster than the drawing, which then skips steps
        startTransition(() => onChange(fixed))
    }

    return (
        <View>
            <View style={[RowStyle, { justifyContent: 'space-between' }]}>
                <Design.Text color="text-default" variant="text-md/medium">
                    {label}
                </Design.Text>
                <Design.Text color="text-muted" variant="text-sm/medium">
                    {text}
                </Design.Text>
            </View>
            <View style={{ height: 40 }}>
                <Slider
                    accessibilityLabel={label}
                    maximumValue={max}
                    maxValue={max}
                    minimumValue={min}
                    minValue={min}
                    onChange={change}
                    onValueChange={change}
                    step={step}
                    value={Math.min(max, Math.max(min, start))}
                />
            </View>
        </View>
    )
}

export interface SmallButton {
    label: string
    /** What it does, for a screen reader, if the label is only a sign. */
    hint?: string
    isDisabled?: boolean
    onPress(): void
}

/** Small buttons next to each other that each do one thing at once. */
export function ButtonRow({ buttons }: { buttons: SmallButton[] }) {
    useChipStyles ??= createChipStyles()
    const styles = useChipStyles()

    return (
        <View style={{ flexDirection: 'row', gap: 8 }}>
            {buttons.map(({ hint, isDisabled, label, onPress }) => (
                <Pressable
                    accessibilityLabel={hint ?? label}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !!isDisabled }}
                    disabled={isDisabled}
                    key={label}
                    onPress={onPress}
                    style={[
                        styles.chip,
                        {
                            flex: 1,
                            justifyContent: 'center',
                            paddingHorizontal: 6,
                        },
                        isDisabled && { opacity: 0.4 },
                    ]}
                >
                    <Design.Text
                        lineClamp={1}
                        style={styles.text}
                        variant="text-sm/semibold"
                    >
                        {label}
                    </Design.Text>
                </Pressable>
            ))}
        </View>
    )
}
