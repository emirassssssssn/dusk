import { createMenuRegistry } from './registry'
import type { MenuContexts, MenuItem, MenuKind } from './menu'
import type { MenuErrorHandler, MenuRegistry } from './registry'

export type * from './menu'

let onError: MenuErrorHandler | undefined

/** Sets what hears of errors in menu items, with the ID of the plugin they belong to. */
export function setMenuErrorHandler(handler: MenuErrorHandler | undefined) {
    onError = handler
}

const report: MenuErrorHandler = (error, owner) => onError?.(error, owner)

/** Items of Duskcord and its plugins, by menu. */
export const registries: { [K in MenuKind]: MenuRegistry<MenuContexts[K]> } = {
    message: createMenuRegistry(report),
    user: createMenuRegistry(report),
    channel: createMenuRegistry(report),
    guild: createMenuRegistry(report),
}

export interface Menu<Context> {
    /**
     * Adds an item to the menu.
     *
     * @returns A function that takes the item away again.
     * @throws If the item is not complete, or an item with the same ID exists.
     */
    add(item: MenuItem<Context>): () => void
}

export type Menus = { [K in MenuKind]: Menu<MenuContexts[K]> }

/**
 * Makes the menus of one owner.
 *
 * @param owner ID of the plugin. Nothing for Duskcord itself.
 * @param onAdd Gets the function that takes an item away, for every item that the owner adds.
 */
export function createMenus(
    owner?: string,
    onAdd?: (remove: () => void) => void,
): Menus {
    // A function declaration, as the build reads `<T>(` in front of an arrow function as the start of an element
    function menuOf<Context>(registry: MenuRegistry<Context>): Menu<Context> {
        return {
            add(item) {
                const remove = registry.add(item, owner)
                onAdd?.(remove)
                return remove
            },
        }
    }

    return {
        message: menuOf(registries.message),
        user: menuOf(registries.user),
        channel: menuOf(registries.channel),
        guild: menuOf(registries.guild),
    }
}

/**
 * Discord's menus that take more items:
 * - `message`: the sheet after a long press on a message.
 * - `channel`: the sheet after a long press on a channel or a thread.
 * - `guild`: the sheet of a server.
 * - `user`: the menu behind the three dots of a user's profile.
 *
 * @example
 * ```ts
 * const remove = menus.message.add({
 *     id: 'copy-id',
 *     label: 'Copy message ID',
 *     icon: 'CopyIcon',
 *     onPress: ({ messageId }) => Clipboard.setString(messageId),
 * })
 * ```
 */
export const menus: Menus = createMenus()
