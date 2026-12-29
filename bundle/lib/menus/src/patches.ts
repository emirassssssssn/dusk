import { getModuleWithImportedPath } from '@duskcord/discord/utils/modules/finders'
import { instead } from '@duskcord/patcher'
import { registries } from '.'
import { injectChannelItems, injectors } from './inject'
import type { MenuKind } from './menu'

/** Errors of one menu after which Duskcord leaves that menu alone until the app starts again. */
const MaxFailures = 3

const failures: Partial<Record<MenuKind, number>> = {}

let onPatchError: ((error: unknown, menu: MenuKind) => void) | undefined

/** Sets what hears of errors while Duskcord adds items to a menu. */
export function setMenuPatchErrorHandler(handler: typeof onPatchError) {
    onPatchError = handler
}

/**
 * Runs a change of a menu's tree. A change that throws gives the tree back as Discord made it, so the menu
 * always opens.
 */
function guard<T>(menu: MenuKind, tree: T, change: () => unknown): T {
    if ((failures[menu] ?? 0) >= MaxFailures) return tree

    try {
        return change() as T
    } catch (error) {
        failures[menu] = (failures[menu] ?? 0) + 1

        try {
            onPatchError?.(error, menu)
        } catch {}

        return tree
    }
}

type Exports = { default?: unknown } | undefined | null

/**
 * Patches the component that a module exports as its default.
 * A component wrapped in `memo` keeps its function in `type`.
 */
function patchComponent(
    exports: Exports,
    patch: (tree: unknown, props: Record<string, any> | undefined) => unknown,
) {
    const component = exports?.default
    const [target, key] =
        typeof component === 'function'
            ? [exports as Record<string, unknown>, 'default']
            : [component as Record<string, unknown> | undefined, 'type']

    if (!target || typeof target[key] !== 'function') return

    instead(
        target as Record<string, (...args: any[]) => unknown>,
        key,
        function (this: unknown, args, original) {
            const tree = Reflect.apply(original, this, args)
            return patch(tree, args[0])
        },
    )
}

let isInstalled = false

/**
 * Adds the items of plugins to Discord's menus.
 * Each patch waits for Discord to load the menu, which happens when the user first opens it.
 */
export function installMenus() {
    if (isInstalled) return
    isInstalled = true

    const simple: [Exclude<MenuKind, 'channel'>, string][] = [
        [
            'message',
            'modules/messages/native/long_press/LongPressMessageActionSheet.tsx',
        ],
        [
            'guild',
            'modules/guild_action_sheet/native/components/GuildActionSheet.tsx',
        ],
        ['user', 'modules/user_profile/native/UserProfileOverflowMenu.tsx'],
    ]

    for (const [menu, path] of simple)
        getModuleWithImportedPath<Exports>(path, exports =>
            patchComponent(exports, (tree, props) =>
                registries[menu].size
                    ? guard(menu, tree, () => injectors[menu](tree, props))
                    : tree,
            ),
        )

    for (const path of [
        'modules/channel/native/ChannelLongPressActionSheet.tsx',
        'modules/threads/native/components/ThreadLongPressActionSheet.tsx',
    ])
        getModuleWithImportedPath<Exports>(path, exports =>
            patchComponent(exports, tree =>
                registries.channel.size
                    ? guard('channel', tree, () =>
                          injectChannelItems(tree, (sheet, change) =>
                              guard('channel', sheet, change),
                          ),
                      )
                    : tree,
            ),
        )
}
