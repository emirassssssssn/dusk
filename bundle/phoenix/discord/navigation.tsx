import React, {
    createContext,
    useContext,
    useEffect,
    useLayoutEffect,
    useRef,
    useSyncExternalStore,
} from 'react'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'

/**
 * The pages of Duskcord, and the part of React Navigation that pages use to open each other.
 *
 * In the other client Discord's settings are a React Navigation stack, and Duskcord adds its pages to it. Phoenix
 * has a navigator of its own for its settings pages. Duskcord keeps the list of its open pages here, draws each
 * one, and the app puts them on Phoenix's navigator in the same order.
 */

type AnyProps = Record<string, any>
type Listener = (...args: any[]) => void

/** What a page sets about its header, with the names of React Navigation. */
export interface PageOptions {
    title?: string
    headerTitle?: string | ((props: AnyProps) => React.ReactNode)
    headerRight?: (props: AnyProps) => React.ReactNode
    headerLeft?: (props: AnyProps) => React.ReactNode
    headerShown?: boolean
}

/** What a page knows of itself. It is one object until the page gets other parameters, as pages compare it. */
export interface Route {
    /** Stays the same for as long as the page is open. */
    readonly key: string
    /** The route name the page was opened with. */
    readonly name: string
    readonly params: AnyProps | undefined
}

export interface PageEntry extends Route {
    readonly route: Route
    readonly options: PageOptions
    readonly Component: React.ComponentType<any>
}

let pages: readonly PageEntry[] = []
/** What the state of the navigation says of the pages. One list until a page comes, goes or gets other parameters. */
let routes: readonly Route[] = []
let nextKey = 1

function newPage(
    name: string,
    params: AnyProps | undefined,
    Component: React.ComponentType<any>,
    options: PageOptions = {},
): PageEntry {
    const route = { key: `${name}-${nextKey++}`, name, params }
    return { ...route, route, options, Component }
}

function withParams(page: PageEntry, more: AnyProps | undefined): PageEntry {
    const params = { ...page.params, ...more }
    return { ...page, params, route: { ...page.route, params } }
}

const listeners = new Set<() => void>()
/** Listeners of a page, by its key and the name of the event: `focus`, `blur`, `beforeRemove`. */
const pageListeners = new Map<string, Map<string, Set<Listener>>>()

function emit(key: string, event: string, ...args: unknown[]) {
    for (const listener of [...(pageListeners.get(key)?.get(event) ?? [])])
        try {
            listener(...args)
        } catch (error) {
            hostLog(
                LogLevel.Error,
                `A ${event} listener of a page failed: ${describe(error)}`,
            )
        }
}

function setPages(next: readonly PageEntry[]) {
    const before = pages
    if (before === next) return

    const wasTop = before[before.length - 1]?.key
    const top = next[next.length - 1]?.key

    for (const page of before)
        if (!next.some(other => other.key === page.key))
            emit(page.key, 'beforeRemove', { data: {} })

    pages = next
    if (
        next.length !== routes.length ||
        next.some(({ route }, index) => route !== routes[index])
    )
        routes = next.map(({ route }) => route)
    for (const listener of [...listeners]) listener()

    if (wasTop !== top) {
        if (wasTop !== undefined) emit(wasTop, 'blur')
        if (top !== undefined) emit(top, 'focus')
    }

    for (const page of before)
        if (!next.some(other => other.key === page.key))
            pageListeners.delete(page.key)
}

export function subscribePages(listener: () => void): () => void {
    listeners.add(listener)
    return () => void listeners.delete(listener)
}

export const openPages = () => pages

/** Finds the component of a page by its route name. The settings modules answer this, see there. */
let findScreen: (name: string) => React.ComponentType<any> | undefined = () =>
    undefined

export function setScreenFinder(find: typeof findScreen) {
    findScreen = find
}

function open(
    name: string,
    params: AnyProps | undefined,
    always: boolean,
): boolean {
    const top = pages[pages.length - 1]

    // React Navigation stays on a page that is asked for again, and only hands it the new parameters
    if (!always && top?.name === name) {
        if (params) update(top.key, page => withParams(page, params))
        return true
    }

    const Component = findScreen(name)
    if (!Component) {
        hostLog(LogLevel.Warn, `No page is registered under the name ${name}`)
        return false
    }

    setPages([...pages, newPage(name, params, Component)])
    return true
}

/**
 * Opens a page that no settings row stands for, such as a modal, and returns its key. The page is the same for
 * Phoenix as the others, and its component draws what it wants.
 */
export function openPageWith(
    name: string,
    Component: React.ComponentType<any>,
    options: PageOptions = {},
): string {
    const page = newPage(name, undefined, Component, options)
    setPages([...pages, page])
    return page.key
}

function closeFrom(index: number) {
    if (index >= 0 && index < pages.length) setPages(pages.slice(0, index))
}

/** Closes a page and those above it. The app calls this when the user went back in Phoenix's own way. */
export function closePage(key: string) {
    closeFrom(pages.findIndex(page => page.key === key))
}

export function closeAllPages() {
    if (pages.length) setPages([])
}

function update(key: string, change: (page: PageEntry) => PageEntry) {
    if (pages.some(page => page.key === key))
        setPages(pages.map(page => (page.key === key ? change(page) : page)))
}

interface Action {
    type: string
    payload?: AnyProps
}

function dispatch(action: Action, key?: string) {
    const payload = action?.payload ?? {}

    switch (action?.type) {
        case 'NAVIGATE':
            // A page of the settings can be asked for through the settings themselves
            if (payload.name === 'settings' && payload.params?.screen)
                open(payload.params.screen, payload.params.params, false)
            else open(payload.name, payload.params, false)
            break
        case 'PUSH':
            open(payload.name, payload.params, true)
            break
        case 'REPLACE': {
            const index = key
                ? pages.findIndex(page => page.key === key)
                : pages.length - 1
            const Component = findScreen(payload.name)
            if (index !== -1 && Component)
                setPages([
                    ...pages.slice(0, index),
                    newPage(payload.name, payload.params, Component),
                ])
            break
        }
        case 'GO_BACK':
            closeFrom(
                key
                    ? pages.findIndex(page => page.key === key)
                    : pages.length - 1,
            )
            break
        case 'POP':
            closeFrom(Math.max(0, pages.length - (payload.count ?? 1)))
            break
        case 'POP_TO_TOP':
            closeFrom(1)
            break
        case 'SET_PARAMS':
            if (key) update(key, page => withParams(page, payload.params))
            break
    }
}

export const StackActions = {
    push: (name: string, params?: AnyProps) => ({
        type: 'PUSH',
        payload: { name, params },
    }),
    pop: (count = 1) => ({ type: 'POP', payload: { count } }),
    popToTop: () => ({ type: 'POP_TO_TOP' }),
    replace: (name: string, params?: AnyProps) => ({
        type: 'REPLACE',
        payload: { name, params },
    }),
}

export const CommonActions = {
    navigate: (name: string | AnyProps, params?: AnyProps) => ({
        type: 'NAVIGATE',
        payload: typeof name === 'string' ? { name, params } : name,
    }),
    goBack: () => ({ type: 'GO_BACK' }),
    setParams: (params: AnyProps) => ({
        type: 'SET_PARAMS',
        payload: { params },
    }),
    reset: (state: AnyProps) => ({ type: 'RESET', payload: state }),
}

function stateOf() {
    return {
        key: 'duskcord-pages',
        index: Math.max(0, routes.length - 1),
        routeNames: routes.map(route => route.name),
        routes,
        type: 'stack',
        stale: false as const,
    }
}

/** The `navigation` of a page, or of nobody when there is no key: then it acts on the top page. */
function navigationFor(key?: string) {
    const target = () => key ?? pages[pages.length - 1]?.key

    const navigation = {
        navigate(name: string | AnyProps, params?: AnyProps) {
            dispatch(CommonActions.navigate(name, params))
        },
        push(name: string, params?: AnyProps) {
            dispatch(StackActions.push(name, params))
        },
        replace(name: string, params?: AnyProps) {
            dispatch(StackActions.replace(name, params), target())
        },
        goBack() {
            dispatch(CommonActions.goBack(), target())
        },
        pop(count?: number) {
            dispatch(StackActions.pop(count))
        },
        popToTop() {
            dispatch(StackActions.popToTop())
        },
        canGoBack: () => pages.length > 0,
        dispatch(
            action: Action | ((state: ReturnType<typeof stateOf>) => Action),
        ) {
            dispatch(
                typeof action === 'function' ? action(stateOf()) : action,
                target(),
            )
        },
        setParams(params: AnyProps) {
            const at = target()
            if (at) update(at, page => withParams(page, params))
        },
        setOptions(options: PageOptions) {
            const at = target()
            if (at)
                update(at, page => ({
                    ...page,
                    options: { ...page.options, ...options },
                }))
        },
        isFocused: () => pages[pages.length - 1]?.key === target(),
        addListener(event: string, listener: Listener) {
            const at = target()
            if (!at) return () => {}

            let events = pageListeners.get(at)
            if (!events) pageListeners.set(at, (events = new Map()))
            let set = events.get(event)
            if (!set) events.set(event, (set = new Set()))
            set.add(listener)

            return () => void set.delete(listener)
        },
        removeListener(event: string, listener: Listener) {
            const at = target()
            if (at) pageListeners.get(at)?.get(event)?.delete(listener)
        },
        getParent: () => undefined,
        getId: () => undefined,
        getState: stateOf,
        reset() {},
        setStatusBarStyle() {},
    }

    return navigation
}

export type Navigation = ReturnType<typeof navigationFor>

const navigations = new Map<string, Navigation>()
const rootNavigation = navigationFor()

/** The same object for a page each time, as pages put it into the lists of what their effects depend on. */
export function navigationOf(key: string): Navigation {
    let navigation = navigations.get(key)
    if (!navigation) {
        navigations.set(key, (navigation = navigationFor(key)))
        // Forgotten with the page
        const forget = subscribePages(() => {
            if (!pages.some(page => page.key === key)) {
                navigations.delete(key)
                forget()
            }
        })
    }
    return navigation
}

/** What Discord hands out as the navigation of the whole app. Here it opens Duskcord's pages. */
export const RootNavigationRef = {
    getRootNavigationRef: () => rootRef,
}

const rootListeners = new Map<string, Set<Listener>>()

const rootRef = {
    ...rootNavigation,
    isReady: () => true,
    getCurrentRoute() {
        const top = pages[pages.length - 1]
        return top
            ? { key: top.key, name: top.name, params: top.params }
            : { key: 'settings', name: 'settings', params: undefined }
    },
    getRootState: stateOf,
    getCurrentOptions: () => pages[pages.length - 1]?.options ?? {},
    addListener(event: string, listener: Listener) {
        let set = rootListeners.get(event)
        if (!set) rootListeners.set(event, (set = new Set()))
        set.add(listener)
        return () => void set.delete(listener)
    },
    removeListener(event: string, listener: Listener) {
        rootListeners.get(event)?.delete(listener)
    },
    current: null as unknown,
}

rootRef.current = rootRef

/**
 * The page that a component is drawn in. It holds nothing of the title and the buttons. A page that sets these isn't
 * drawn again for it, as in React Navigation. One that sets them at each draw would go on without an end.
 */
export const PageContext = createContext<Route | null>(null)

/** What a component gets that is in no page. */
const SettingsRoute: Route = {
    key: 'settings',
    name: 'settings',
    params: undefined,
}

export function useNavigation(): Navigation {
    const route = useContext(PageContext)
    return route ? navigationOf(route.key) : rootNavigation
}

export const useRoute = (): Route => useContext(PageContext) ?? SettingsRoute

export function useIsFocused(): boolean {
    const route = useContext(PageContext)
    return useSyncExternalStore(
        subscribePages,
        () => !route || pages[pages.length - 1]?.key === route.key,
    )
}

/** Runs an effect while the page is the one on top. */
export function useFocusEffect(effect: () => void | (() => void)) {
    const focused = useIsFocused()
    const latest = useRef(effect)
    latest.current = effect

    useEffect(() => {
        if (focused) return latest.current()
    }, [focused])
}

export function useNavigationState<T>(
    select: (state: ReturnType<typeof stateOf>) => T,
): T {
    useSyncExternalStore(subscribePages, () => routes)
    return select(stateOf())
}

const Theme = {
    dark: true,
    colors: {
        primary: '#5865f2',
        background: '#242429',
        card: '#242429',
        text: '#fbfbfb',
        border: '#97979f1f',
        notification: '#f23f43',
    },
    fonts: {},
}

function Passes(props: AnyProps) {
    return props.children ?? null
}

/** What the bundle and plugins get as `@react-navigation/native`. */
export const ReactNavigationNative = {
    useNavigation,
    useRoute,
    useIsFocused,
    useFocusEffect,
    useNavigationState,
    useLinkTo: () => (to: string) =>
        void open(to.replace(/^\//, ''), undefined, false),
    useTheme: () => Theme,
    useScrollToTop() {},
    usePreventRemove() {},
    useNavigationContainerRef: () => rootRef,
    createNavigationContainerRef: () => rootRef,
    NavigationContainer: Passes,
    NavigationIndependentTree: Passes,
    ThemeProvider: Passes,
    NavigationContext: createContext<unknown>(undefined),
    NavigationRouteContext: createContext<unknown>(undefined),
    StackActions,
    CommonActions,
    DefaultTheme: { ...Theme, dark: false },
    DarkTheme: Theme,
}

function Screen(_props: AnyProps) {
    return null
}

/**
 * A stack of pages inside a page, as plugins make them with `createStackNavigator`. It shows its first screen. The
 * others open as pages of their own, through `navigate`.
 */
function createStackNavigator() {
    function Navigator(props: AnyProps) {
        const screens = React.Children.toArray(props.children).filter(
            React.isValidElement,
        ) as Array<React.ReactElement<AnyProps>>
        const first =
            screens.find(
                screen => screen.props.name === props.initialRouteName,
            ) ?? screens[0]

        useLayoutEffect(() => {
            for (const screen of screens)
                extraScreens.set(
                    screen.props.name,
                    screen.props.component ??
                        screen.props.getComponent?.() ??
                        (() => screen.props.children),
                )
        })

        const navigation = useNavigation()
        const route = useRoute()

        if (!first) return null
        const Component = first.props.component ?? first.props.getComponent?.()

        if (Component)
            return <Component navigation={navigation} route={route} />
        return typeof first.props.children === 'function'
            ? first.props.children({ navigation, route })
            : (first.props.children ?? null)
    }

    return { Navigator, Screen, Group: Passes }
}

/** Screens that a stack inside a page declared, by name. */
export const extraScreens = new Map<string, React.ComponentType<any>>()

/** What the bundle and plugins get as `@react-navigation/stack`. */
export const ReactNavigationStack = {
    createStackNavigator,
    StackView: Passes,
    Header: Passes,
    HeaderBackButton: Passes,
    HeaderTitle: Passes,
    CardStyleInterpolators: {},
    HeaderStyleInterpolators: {},
    TransitionPresets: {},
    TransitionSpecs: {},
    useCardAnimation: () => ({
        current: { progress: 1 },
        closing: false,
        insets: { top: 0, right: 0, bottom: 0, left: 0 },
    }),
    useGestureHandlerRef: () => ({ current: null }),
}
