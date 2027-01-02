import React, {
    memo,
    useCallback,
    useEffect,
    useLayoutEffect,
    useState,
} from 'react'
import { describe } from '../env/console'
import { hostLog, LogLevel } from '../host'
import { useLightTheme } from '../native/theme'
import { Guard } from '../render/guard'
import { TableRow, TableSwitchRow } from './design/table'
import { Text } from './design/text'
import { extraScreens, useNavigation } from './navigation'
import { semanticColor } from './tokens'

/**
 * Discord's settings lists: rows that are described by data, in sections.
 *
 * Duskcord registers its rows and pages with Discord's settings in the other client, and Discord draws them. Here
 * the same data is drawn in the look of Phoenix's own settings.
 */

type AnyProps = Record<string, any>

export interface SettingsItem {
    type: 'route' | 'pressable' | 'toggle' | 'static'
    parent?: string | null
    variant?: string
    IconComponent?: React.ComponentType<any>
    useTitle(): string
    useDescription?(): string
    useTrailing?(): React.ReactNode
    useIsDisabled?(): boolean
    usePredicate?(): boolean
    withArrow?: boolean
    onPress?(): void
    useValue?(): boolean
    onValueChange?(value: boolean): void
    screen?: { route: string; getComponent(): React.ComponentType<any> }
}

export interface SettingsSection {
    label?: React.ReactNode
    subLabel?: React.ReactNode
    settings: string[]
}

/**
 * What the module with Discord's settings rows exports. Discord's own rows are not here, as Phoenix draws those
 * itself. The bundle puts a getter on this object that adds the rows of Duskcord and of plugins.
 */
export const RendererConfig: {
    SETTING_RENDERER_CONFIG: Record<string, SettingsItem>
} = { SETTING_RENDERER_CONFIG: {} }

/** The component of the page with this route name. */
export function screenOf(name: string): React.ComponentType<any> | undefined {
    const config = RendererConfig.SETTING_RENDERER_CONFIG
    for (const id in config) {
        const item = config[id]!
        if (item.type === 'route' && item.screen?.route === name)
            return item.screen.getComponent()
    }
    return extraScreens.get(name)
}

/** The title of the settings row that opens the page with this route name. */
export function RouteTitle(props: {
    name: string
    report?: (title: string) => void
    render: (title: React.ReactNode) => React.ReactNode
}) {
    const config = RendererConfig.SETTING_RENDERER_CONFIG
    for (const id in config) {
        const item = config[id]!
        if (item.type === 'route' && item.screen?.route === props.name)
            return (
                <ItemTitle
                    item={item}
                    key={identity(item)}
                    render={props.render}
                    report={props.report}
                />
            )
    }
    return props.render(props.name)
}

function ItemTitle(props: {
    item: SettingsItem
    report?: (title: string) => void
    render: (title: React.ReactNode) => React.ReactNode
}) {
    const title = props.item.useTitle()
    const { report } = props

    // The page also says its title to screen readers, which needs the text itself
    useEffect(() => {
        if (typeof title === 'string') report?.(title)
    }, [title, report])

    return props.render(title)
}

// A row calls the hooks of its item. Another item under the same name has other hooks, so it gets a row of its own.
const identities = new WeakMap<object, number>()
let nextIdentity = 1

function identity(item: object): number {
    let id = identities.get(item)
    if (!id) identities.set(item, (id = nextIdentity++))
    return id
}

/** The rest of the list stays, so the user can still turn off the plugin that the row is from. */
function leaveOut(error: unknown) {
    hostLog(
        LogLevel.Error,
        `A row of the settings failed and is left out: ${describe(error)}`,
    )
}

type TellHidden = (item: SettingsItem, isHidden: boolean) => void

/** A row that asks its item whether it shows, and tells its section if it doesn't. */
function MaybeRow(props: { item: SettingsItem; tell: TellHidden }) {
    const { item, tell } = props
    const shows = Boolean(item.usePredicate?.() ?? true)

    useLayoutEffect(() => {
        tell(item, !shows)
        return () => tell(item, false)
    }, [item, shows, tell])

    return shows && <SettingRow item={item} />
}

function SettingRow(props: { item: SettingsItem }) {
    const { item } = props
    const navigation = useNavigation()

    const label = item.useTitle()
    const subLabel = item.useDescription?.()
    const trailing = item.useTrailing?.()
    const disabled = item.useIsDisabled?.() ?? false
    const value = item.useValue?.()

    const Icon = item.IconComponent
    const row = {
        label,
        subLabel,
        disabled,
        icon: Icon ? <Icon /> : undefined,
        variant: item.variant,
    }

    switch (item.type) {
        case 'toggle':
            return (
                <TableSwitchRow
                    {...row}
                    onValueChange={(next: boolean) =>
                        item.onValueChange?.(next)
                    }
                    value={Boolean(value)}
                />
            )
        case 'route':
            return (
                <TableRow
                    {...row}
                    arrow
                    onPress={() => navigation.navigate(item.screen!.route)}
                    trailing={trailing}
                />
            )
        case 'pressable':
            return (
                <TableRow
                    {...row}
                    arrow={item.withArrow}
                    onPress={item.onPress && (() => item.onPress!())}
                    trailing={trailing}
                />
            )
        default:
            return <TableRow {...row} trailing={trailing} />
    }
}

function Section(props: { section: SettingsSection; items: SettingsItem[] }) {
    useLightTheme()
    const { section, items } = props

    const [hidden, setHidden] = useState<ReadonlySet<SettingsItem>>(new Set())
    const tell = useCallback<TellHidden>((item, isHidden) => {
        setHidden(before => {
            if (before.has(item) === isHidden) return before
            const after = new Set(before)
            if (isHidden) after.add(item)
            else after.delete(item)
            return after
        })
    }, [])

    const text = (
        content: React.ReactNode,
        variant: string,
        style: AnyProps,
        role?: string,
    ) =>
        typeof content === 'string' || typeof content === 'number' ? (
            <Text
                accessibilityRole={role}
                color={semanticColor('TEXT_SUBTLE')}
                style={style}
                variant={variant}
            >
                {content}
            </Text>
        ) : (
            content
        )

    return (
        <view
            direction="column"
            width="fill"
            align="stretch"
            // The rows stay, as they tell when one of them shows again
            hidden={items.every(item => hidden.has(item)) || undefined}
        >
            {section.label != null &&
                section.label !== '' &&
                text(
                    section.label,
                    'text-md/medium',
                    { marginBottom: 8 },
                    'header',
                )}
            <view
                direction="column"
                width="fill"
                align="stretch"
                radius={12}
                clip
                accessibilityNamedByChildren
            >
                <view
                    direction="column"
                    width="fill"
                    align="stretch"
                    margin={[0, -1, 0, 0]}
                >
                    {items.map(item => (
                        <Guard failed={leaveOut} key={identity(item)}>
                            <MaybeRow item={item} tell={tell} />
                        </Guard>
                    ))}
                </view>
            </view>
            {section.subLabel != null &&
                section.subLabel !== '' &&
                text(section.subLabel, 'text-sm/medium', { marginTop: 8 })}
        </view>
    )
}

/** The sections of a list, each with the rows that are registered right now. */
export function Sections(props: { sections: SettingsSection[] }) {
    const config = RendererConfig.SETTING_RENDERER_CONFIG

    return props.sections.map((section, index) => {
        const items = section.settings
            .map(id => config[id])
            .filter((item): item is SettingsItem => Boolean(item))
        if (!items.length) return null

        return (
            // biome-ignore lint/suspicious/noArrayIndexKey: Two sections can hold the same rows
            <Guard failed={leaveOut} key={index}>
                <Section items={items} section={section} />
            </Guard>
        )
    })
}

function slot(part: unknown): React.ReactNode {
    if (!part) return null
    if (React.isValidElement(part)) return part
    return React.createElement(part as React.ComponentType)
}

function List(props: AnyProps) {
    const node = (props.node ?? {}) as {
        sections?: SettingsSection[]
        ListHeaderComponent?: unknown
        ListFooterComponent?: unknown
    }

    return (
        <view
            direction="column"
            padding={[16, 24, 16, 16]}
            width="fill"
            gap={24}
            align="stretch"
        >
            {slot(node.ListHeaderComponent)}
            <Sections sections={node.sections ?? []} />
            {slot(node.ListFooterComponent)}
        </view>
    )
}

/** What Discord's module with the settings lists exports. */
export const SettingListRenderer = {
    SettingsList: memo(List),
    SearchableSettingsList: memo(List),
}

/** In Discord this runs the hooks of every settings row once, for its search. Here it only has to exist. */
export const SettingHookHarness = memo(function SettingHookHarness() {
    return null
})

/** Discord's navigator of the settings pages. Phoenix has its own, so this draws nothing. */
export const SettingsNavigator = memo(function SettingsNavigator() {
    return <>{[<SettingHookHarness key="harness" />]}</>
})

/**
 * The first screen of Discord's settings, where the sections of Duskcord go. The bundle wraps the component of this
 * module and hands the sections to what it renders.
 */
export const OverviewScreen = {
    default: function SettingsOverviewScreen() {
        return <Overview node={{ type: 'list', sections: [] }} />
    },
}

function Overview(props: {
    node: { type: 'list'; sections: SettingsSection[] }
}) {
    return <Sections sections={props.node.sections} />
}

export const SettingSearch = {
    useSettingSearchResults: () => [] as unknown[],
}
