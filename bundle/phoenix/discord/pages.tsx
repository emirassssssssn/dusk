import { Component, useState, useSyncExternalStore } from 'react'
import { describe } from '../env/console'
import { hostLog, hostNow, LogLevel } from '../host'
import { appWindow, callApp } from '../native/app'
import { ParentDirection } from '../native/components'
import { ThemeRoot, useLightTheme } from '../native/theme'
import { createRoot } from '../render/reconciler'
import { Text } from './design/text'
import {
    navigationOf,
    openPages,
    PageContext,
    subscribePages,
} from './navigation'
import { OverlayOutlet } from './overlays'
import { PageSurface, semanticColor } from './tokens'
import type React from 'react'
import type { Root } from '../render/reconciler'
import type { PageEntry } from './navigation'

/**
 * The frame of a page, and the pages on screen.
 *
 * A page of Duskcord looks like a page of Phoenix's own settings: the bar on top with the arrow back and the title,
 * and the content below. Phoenix draws its pages from its Rust core. Duskcord draws the same views itself, with the
 * measures of Phoenix's own bar, which the app reads from the settings screen.
 */

type AnyProps = Record<string, any>

interface Bar {
    padding: [number, number, number, number]
    height: number
}

let bar: Bar | undefined
let askedAt = Number.NEGATIVE_INFINITY

/** How long an empty answer about the bar is taken for good, so every draw of a page doesn't ask the app. */
const AskAgainAfter = 2000

/** The padding and height of Phoenix's own bar. They include the room for the status bar of the phone. */
function barMeasures(): Bar {
    if (bar) return bar

    const now = hostNow()
    if (now - askedAt >= AskAgainAfter) {
        askedAt = now
        const known = callApp<Partial<Bar>>('header')
        if (Array.isArray(known?.padding) && typeof known.height === 'number')
            return (bar = known as Bar)
    }

    return { padding: [6, 8, 6, 0], height: 64 }
}

const backLabel = () =>
    appWindow().locale.toLowerCase().startsWith('tr') ? 'Geri' : 'Back'

/** Shows a message in place of a page that failed, so the other pages go on. */
class Boundary extends Component<
    { children?: React.ReactNode },
    { error: unknown }
> {
    override state = { error: undefined as unknown }

    static getDerivedStateFromError(error: unknown) {
        return { error }
    }

    override componentDidCatch(error: unknown) {
        hostLog(LogLevel.Error, `A page failed: ${describe(error)}`)
    }

    override render() {
        if (this.state.error === undefined) return this.props.children

        return (
            <view
                direction="column"
                padding={[16, 24, 16, 16]}
                width="fill"
                gap={8}
                align="stretch"
            >
                <Text
                    color="text-feedback-critical"
                    variant="heading-md/semibold"
                >
                    {String((this.state.error as Error)?.name ?? 'Error')}
                </Text>
                <Text color="text-default" variant="text-sm/normal">
                    {String(
                        (this.state.error as Error)?.message ??
                            this.state.error,
                    )}
                </Text>
            </view>
        )
    }
}

/**
 * Finds the title a settings row has, for a page that sets none itself, and draws it with `render`. The settings
 * modules answer this. The title goes through `render`, as a bare text below a view has no look of its own.
 */
let TitleOf: React.ComponentType<{
    name: string
    report?: (title: string) => void
    render: (title: React.ReactNode) => React.ReactNode
}> = ({ name, render }) => render(name)

export function setDefaultTitle(component: typeof TitleOf) {
    TitleOf = component
}

function BarTitle(props: { text: React.ReactNode }) {
    return (
        <Text
            accessibilityRole="header"
            color="text-strong"
            lineClamp={1}
            maxFontSizeMultiplier={2}
            style={{
                fontSize: 20,
                lineHeight: 24,
                fontWeight: '700',
                paddingHorizontal: 8,
            }}
        >
            {props.text}
        </Text>
    )
}

function PageBar(props: { page: PageEntry; onTitle: (title: string) => void }) {
    useLightTheme()
    const { page } = props
    const { options } = page
    const { padding, height } = barMeasures()
    const navigation = navigationOf(page.key)

    const title =
        typeof options.headerTitle === 'function' ? (
            options.headerTitle({
                children: options.title ?? page.name,
                tintColor: String(semanticColor('TEXT_DEFAULT')),
            })
        ) : options.headerTitle != null || options.title != null ? (
            <BarTitle text={options.headerTitle ?? options.title} />
        ) : (
            <TitleOf
                name={page.name}
                render={text => <BarTitle text={text} />}
                report={props.onTitle}
            />
        )

    return (
        <view
            direction="row"
            padding={padding}
            absolute
            paddingBox
            gravity="top|start"
            width="fill"
            height={height}
            gap={6}
            align="center"
            background={semanticColor(PageSurface).resolve()}
            stackHeader
            shadow={{
                color: 0xff000000,
                opacity: 1,
                radius: 0,
                offsetX: 0,
                offsetY: 0,
                elevation: 4,
            }}
        >
            <view
                direction="row"
                gravity="start|top"
                margin={[0, 8, 0, 0]}
                align="stretch"
            >
                <view margin={[10, 0, -6, 0]} align="stretch">
                    {options.headerLeft ? (
                        options.headerLeft({
                            canGoBack: true,
                            onPress: () => navigation.goBack(),
                        })
                    ) : (
                        // biome-ignore lint/a11y/useSemanticElements: A view of Phoenix, which has no elements of the web
                        <view
                            direction="column"
                            padding={[0, 8, 0, 0]}
                            margin={[0, -8, 0, 0]}
                            width={32}
                            align="stretch"
                            role="button"
                            accessibilityLabel={backLabel()}
                            accessibilityId="Back"
                            accessible
                            hitSlop={8}
                            onPress={() => navigation.goBack()}
                        >
                            <stack width={40} height={40} accessibilityHidden>
                                <stack
                                    absolute
                                    paddingBox
                                    gravity="top|start"
                                    margin={[0, 8, 0, 0]}
                                    width={24}
                                    height={24}
                                >
                                    <image
                                        uri="res://ic_mana_arrow_large_left"
                                        width={24}
                                        height={24}
                                        tint={semanticColor(
                                            'TEXT_MUTED',
                                        ).resolve()}
                                        scale="fit"
                                    />
                                </stack>
                            </stack>
                        </view>
                    )}
                </view>
            </view>
            <view
                direction="column"
                gravity="start|top"
                margin={[0, 17, 10, 0]}
                flex={1}
                align="stretch"
            >
                <ParentDirection.Provider value="column">
                    {title}
                </ParentDirection.Provider>
            </view>
            {options.headerRight && (
                <view
                    direction="row"
                    gravity="start|top"
                    margin={[0, 8, 10, 0]}
                    height={40}
                    gap={8}
                    align="center"
                >
                    <ParentDirection.Provider value="row">
                        {options.headerRight({
                            canGoBack: true,
                            tintColor: String(semanticColor('TEXT_DEFAULT')),
                        })}
                    </ParentDirection.Provider>
                </view>
            )}
        </view>
    )
}

function PageFrame(props: { entry: PageEntry }) {
    useLightTheme()

    // The entry in the list holds the newest options and parameters
    const page =
        useSyncExternalStore(subscribePages, () =>
            openPages().find(other => other.key === props.entry.key),
        ) ?? props.entry
    const { options, Component: Screen } = page
    const { height } = barMeasures()
    const shown = options.headerShown !== false

    const route = { key: page.key, name: page.name, params: page.params }

    // What a screen reader says when the page opens: the title in the bar, as far as it is a plain text
    const [found, setFound] = useState<string>()
    const said =
        [options.headerTitle, options.title, found].find(
            title => typeof title === 'string',
        ) ?? page.name

    return (
        <view
            fullScreenBack
            uikitPush
            direction="column"
            width="fill"
            height="fill"
            paneTitle={said}
        >
            <view direction="column" width="fill" height="fill" align="stretch">
                <view
                    direction="column"
                    width="fill"
                    height="fill"
                    align="start"
                    background={semanticColor(PageSurface).resolve()}
                >
                    {shown && (
                        <view width="fill" height={height} align="stretch" />
                    )}
                    <view width="fill" height={1} align="stretch" />
                    <view
                        direction="column"
                        width="fill"
                        flex={1}
                        align="stretch"
                    >
                        <PageContext.Provider value={page}>
                            <ParentDirection.Provider value="column">
                                <Boundary>
                                    <Screen
                                        navigation={navigationOf(page.key)}
                                        route={route}
                                    />
                                </Boundary>
                            </ParentDirection.Provider>
                            <OverlayOutlet />
                        </PageContext.Provider>
                    </view>
                    {shown && (
                        <PageContext.Provider value={page}>
                            <PageBar page={page} onTitle={setFound} />
                        </PageContext.Provider>
                    )}
                </view>
            </view>
        </view>
    )
}

/** The title bar that a page can draw as its own title: an icon, a title and a line below. */
export function NavigatorHeader(props: AnyProps) {
    const { icon, title, subtitle } = props

    return (
        <view direction="row" align="center">
            <ParentDirection.Provider value="row">
                {icon}
            </ParentDirection.Provider>
            <view direction="column" flex={1} align="stretch">
                <Text
                    color="text-default"
                    lineClamp={1}
                    style={{ fontSize: 18, lineHeight: 22, fontWeight: '600' }}
                >
                    {title}
                </Text>
                {!!subtitle && (
                    <Text
                        color="text-muted"
                        lineClamp={1}
                        variant="text-xs/medium"
                    >
                        {subtitle}
                    </Text>
                )}
            </view>
        </view>
    )
}

const roots = new Map<string, Root>()
/** The page of each surface, for what the app tells about a surface. */
const surfaces = new Map<number, string>()
let scheduled = false

/** Makes the surfaces follow the list of open pages: one for each page, in the order they were opened. */
function sync() {
    scheduled = false
    const open = openPages()

    for (const [key, root] of [...roots])
        if (!open.some(page => page.key === key)) {
            roots.delete(key)
            surfaces.delete(root.surface.id)
            root.unmount()
        }

    for (const page of open)
        if (!roots.has(page.key)) {
            const root = createRoot('page')
            roots.set(page.key, root)
            surfaces.set(root.surface.id, page.key)
            root.render(
                <ThemeRoot>
                    <PageFrame entry={page} />
                </ThemeRoot>,
            )
        }
}

// A page can be asked for in the middle of drawing another one, so the surfaces change right after
subscribePages(() => {
    if (scheduled) return
    scheduled = true
    queueMicrotask(sync)
})

/** The key of the page that this surface shows. */
export function pageOfSurface(surface: number): string | undefined {
    return surfaces.get(surface)
}
