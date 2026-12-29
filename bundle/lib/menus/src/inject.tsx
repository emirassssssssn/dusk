import { ActionSheetActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { getIconAssetId, getIconComponent } from '@duskcord/ui'
import { cloneElement, createElement, isValidElement } from 'react'
import { registries } from '.'
import {
    channelContextOf,
    guildContextOf,
    messageContextOf,
    userContextOf,
} from './contexts'
import {
    addPopupItems,
    appendToFirstList,
    componentNameOf,
    insertAfter,
} from './tree'
import type { ComponentType, ReactElement } from 'react'
import type { Props } from './contexts'
import type { MenuKind } from './menu'
import type { ReadyMenuItem } from './registry'
import type { ElementLike, TreeTools } from './tree'

const tools: TreeTools = {
    isElement: (value): value is ElementLike => isValidElement(value),
    clone: (element, props) =>
        cloneElement(element as ReactElement, props) as ElementLike,
}

/// ROWS

const closeSheet = () => {
    try {
        ActionSheetActionCreators.hideActionSheet()
    } catch {}
}

interface GroupOptions {
    /** Closes the sheet. Runs before the item, which may open a sheet of its own. */
    close(): void
    /** Uses the rows that Discord's own channel and server sheets are made of, where it has them. */
    isSheetRow?: boolean
    /** Leaves the icons out, for a sheet whose own rows have none. */
    hasNoIcons?: boolean
}

/** Makes a group of rows for a sheet. */
function renderGroup(
    items: ReadyMenuItem[],
    { close, isSheetRow, hasNoIcons }: GroupOptions,
) {
    const SheetRow = isSheetRow ? Design.ActionSheetRow : undefined
    const Row = SheetRow ?? Design.TableRow
    const Group = SheetRow?.Group ?? Design.TableRowGroup

    const icons = items.map(({ icon, isDanger }) => {
        if (hasNoIcons) return

        const IconComponent = getIconComponent(icon)
        const source = IconComponent ? undefined : getIconAssetId(icon)
        if (!IconComponent && source === undefined) return

        return (
            <Design.TableRow.Icon
                IconComponent={IconComponent}
                source={source}
                variant={isDanger ? 'danger' : 'default'}
            />
        )
    })

    return (
        <Group key="duskcord-menu" hasIcons={icons.some(Boolean)}>
            {items.map((item, index) => (
                <Row
                    key={item.key}
                    label={item.label}
                    icon={icons[index]}
                    variant={item.isDanger ? 'danger' : 'default'}
                    onPress={() => {
                        close()
                        item.run()
                    }}
                />
            ))}
        </Group>
    )
}

/// MENUS

/** Server actions that the items of plugins come after, best one first. */
const GuildAnchors = [
    'GuildActionSheetSecondaryActions',
    'GuildActionSheetPrimaryActions',
    'GuildDeveloperOptionAction',
]

/** Adds the items of plugins to the tree of a menu. Returns the same tree if there is nothing to add. */
export const injectors: Record<
    Exclude<MenuKind, 'channel'>,
    (tree: unknown, props: Props) => unknown
> = {
    message(tree, props) {
        const context = messageContextOf(props)
        if (!context) return tree

        const items = registries.message.getItems(context)
        if (!items.length) return tree

        return (
            appendToFirstList(
                tree,
                tools,
                renderGroup(items, { close: closeSheet }),
            ) ?? tree
        )
    },

    guild(tree, props) {
        const context = guildContextOf(props)
        if (!context) return tree

        const items = registries.guild.getItems(context)
        if (!items.length) return tree

        // The rows of Discord's server sheet have no icons
        const group = renderGroup(items, {
            close: closeSheet,
            isSheetRow: true,
            hasNoIcons: true,
        })
        for (const anchor of GuildAnchors) {
            const next = insertAfter(
                tree,
                tools,
                child => componentNameOf(child.type) === anchor,
                group,
            )
            if (next !== undefined) return next
        }

        return tree
    },

    user(tree, props) {
        const context = userContextOf(props)
        if (!context) return tree

        const items = registries.user.getItems(context)
        if (!items.length) return tree

        return (
            addPopupItems(
                tree,
                tools,
                items.map(({ label, icon, isDanger, run }) => ({
                    label,
                    IconComponent: getIconComponent(icon),
                    variant: isDanger ? 'destructive' : 'default',
                    action: run,
                })),
            ) ?? tree
        )
    },
}

/** Components that draw a channel's sheet, each with the wrapper that adds items to it. */
const channelWrappers = new WeakMap<object, ComponentType<any>>()

/**
 * Adds the items of plugins to the sheet of a channel or a thread.
 *
 * The component that Discord exports only looks up the channel. It hands the channel to a second component, which
 * draws the sheet. So that second component gets a wrapper, which draws it and adds the items to the result.
 *
 * @param guard Runs a change of a tree, and gives the tree back as it was if the change throws.
 */
export function injectChannelItems(
    tree: unknown,
    guard: (tree: unknown, change: () => unknown) => unknown,
): unknown {
    if (!isValidElement<Record<string, any>>(tree)) return tree

    const Inner = tree.type as unknown
    // Only a plain function component can be drawn by a call
    if (typeof Inner !== 'function' || Inner.prototype?.isReactComponent)
        return tree

    let Wrapper = channelWrappers.get(Inner)
    if (!Wrapper) {
        const draw = Inner as (props: Record<string, any>) => unknown

        Wrapper = function DuskcordChannelMenu(props: Record<string, any>) {
            const sheet = draw(props)

            return guard(sheet, () => {
                const context = channelContextOf(props)
                if (!context) return sheet

                const items = registries.channel.getItems(context)
                if (!items.length) return sheet

                const close = () => {
                    if (typeof props.onClose === 'function') props.onClose()
                    else closeSheet()
                }

                return (
                    appendToFirstList(
                        sheet,
                        tools,
                        renderGroup(items, { close, isSheetRow: true }),
                    ) ?? sheet
                )
            }) as ReactElement | null
        }

        channelWrappers.set(Inner, Wrapper)
    }

    return createElement(
        Wrapper,
        tree.key == null ? tree.props : { ...tree.props, key: tree.key },
    )
}
