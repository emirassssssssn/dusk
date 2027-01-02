import { useLayoutEffect, useRef } from 'react'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { Image, Pressable } from '../native/components'
import { Text } from './design/text'
import {
    closePage,
    extraScreens,
    openPageWith,
    useNavigation,
} from './navigation'
import { BarButton, closeLabel } from './pages'
import { semanticColor } from './tokens'
import type React from 'react'
import type { PageOptions } from './navigation'

/**
 * Discord's modals: screens above the whole app, each with a bar of its own, such as Duskcord's setup guide or the
 * window of a plugin.
 *
 * In Phoenix a modal is one more page of Duskcord, above what Phoenix shows. A modal that has no button of its own at
 * the start of its bar gets Phoenix's arrow back there.
 */

type AnyProps = Record<string, any>

/** A screen of a modal, with the names of React Navigation. `render` draws it. */
interface ModalScreen {
    title?: string
    headerTitle?: PageOptions['headerTitle']
    headerLeft?: PageOptions['headerLeft']
    headerRight?: PageOptions['headerRight']
    render?(): React.ReactNode
}

/** The page of each open modal, by the key the modal was opened with. */
const pagesOfModals = new Map<string, string>()
let nextModal = 1

export const ModalActionCreators = {
    /** Opens a modal. A modal that is open under the same key closes first. */
    pushLazy(
        modal: Promise<{ default: React.ComponentType<any> }>,
        props?: AnyProps,
        key?: string,
    ) {
        const name = key ?? `duskcord-modal-${nextModal++}`

        Promise.resolve(modal).then(
            ({ default: Content }) => {
                const before = pagesOfModals.get(name)
                if (before !== undefined) closePage(before)

                // Without a title until the modal sets one, so the name of the modal never shows in the bar
                pagesOfModals.set(
                    name,
                    openPageWith(name, () => <Content {...props} />, {
                        title: '',
                    }),
                )
            },
            error =>
                hostLog(
                    LogLevel.Error,
                    `The modal ${name} failed to load: ${describe(error)}`,
                ),
        )
    },
    /** Closes the modal that was opened with this key, and the pages above it. */
    popWithKey(key: string) {
        const page = pagesOfModals.get(key)
        if (page === undefined) return

        pagesOfModals.delete(key)
        closePage(page)
    },
}

/**
 * Draws a screen and puts its title and buttons into the bar of the page. The bar keeps one function for each side
 * and that function draws the newest button, so a screen that is made anew with every draw doesn't make the page
 * set its bar forever.
 */
function ScreenOf(props: { screen: ModalScreen }) {
    const navigation = useNavigation()
    const { screen } = props

    const latest = useRef(screen)
    latest.current = screen

    const { title } = screen
    const headerTitle =
        typeof screen.headerTitle === 'function' ? true : screen.headerTitle
    const left = Boolean(screen.headerLeft)
    const right = Boolean(screen.headerRight)

    useLayoutEffect(() => {
        navigation.setOptions({
            title,
            headerTitle:
                headerTitle === true
                    ? (bar: AnyProps) =>
                          (
                              latest.current.headerTitle as (
                                  bar: AnyProps,
                              ) => React.ReactNode
                          )(bar)
                    : headerTitle,
            headerLeft: left
                ? (bar: AnyProps) => latest.current.headerLeft?.(bar)
                : undefined,
            headerRight: right
                ? (bar: AnyProps) => latest.current.headerRight?.(bar)
                : undefined,
        })
    }, [navigation, title, headerTitle, left, right])

    return screen.render?.() ?? null
}

/**
 * Discord's `Modal`: the frame of a modal, with the screens it can show. Here the first screen is the page the
 * modal opened as, and the others open as pages of their own when the modal navigates to them.
 */
export function Modal(props: {
    initialRouteName?: string
    screens?: Record<string, ModalScreen>
}) {
    const { screens = {}, initialRouteName } = props
    const first =
        initialRouteName !== undefined && screens[initialRouteName]
            ? initialRouteName
            : Object.keys(screens)[0]

    const latest = useRef(screens)
    latest.current = screens
    const others = Object.keys(screens)
        .filter(name => name !== first)
        .join('\n')

    useLayoutEffect(() => {
        const names = others ? others.split('\n') : []
        const made = names.map(name => {
            const Screen = () => {
                const screen = latest.current[name]
                return screen ? <ScreenOf screen={screen} /> : null
            }
            extraScreens.set(name, Screen)
            return [name, Screen] as const
        })

        return () => {
            for (const [name, Screen] of made)
                if (extraScreens.get(name) === Screen) extraScreens.delete(name)
        }
    }, [others])

    const screen = first === undefined ? undefined : screens[first]
    return screen ? <ScreenOf screen={screen} /> : null
}

/** A button of the bar that is a picture, such as one that opens a search. */
export function HeaderActionButton(props: {
    accessibilityLabel?: string
    /** An image by its number, or by its address. */
    source?: any
    IconComponent?: React.ComponentType<any>
    disabled?: boolean
    onPress?(): void
}) {
    const { source, IconComponent, disabled } = props
    const color = semanticColor('INTERACTIVE_NORMAL')

    return (
        <Pressable
            accessibilityLabel={props.accessibilityLabel}
            accessibilityRole="button"
            disabled={disabled}
            hitSlop={8}
            onPress={props.onPress}
            style={{
                width: 40,
                height: 40,
                alignItems: 'center',
                justifyContent: 'center',
                opacity: disabled ? 0.5 : undefined,
            }}
        >
            {IconComponent ? (
                <IconComponent color={color} size="md" />
            ) : (
                source != null && (
                    <Image
                        source={source}
                        style={{ width: 24, height: 24, tintColor: color }}
                    />
                )
            )}
        </Pressable>
    )
}

/** The cross at the start of the bar that closes a modal. Returns the component that draws it. */
export function getHeaderCloseButton(close: () => void): React.ComponentType {
    return function HeaderCloseButton() {
        return (
            <BarButton
                icon="ic_mana_x_large"
                id="Close"
                label={closeLabel()}
                onPress={close}
            />
        )
    }
}

/** A button of the bar that is a short text, such as "Skip". Returns the component that draws it. */
export function getHeaderTextButton(
    text: string,
    onPress: () => void,
): React.ComponentType {
    return function HeaderTextButton() {
        return (
            <Pressable
                accessibilityLabel={text}
                accessibilityRole="button"
                hitSlop={8}
                onPress={onPress}
                style={{
                    height: 40,
                    paddingHorizontal: 8,
                    justifyContent: 'center',
                }}
            >
                <Text
                    color="text-brand"
                    lineClamp={1}
                    variant="text-md/semibold"
                >
                    {text}
                </Text>
            </Pressable>
        )
    }
}
