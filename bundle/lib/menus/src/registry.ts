// The items that plugins add to Discord's menus. Nothing here touches Discord.
import type { UiIcon } from '@duskcord/ui'
import type { MenuItem } from './menu'

/** An item made ready for one menu that is about to show. */
export interface ReadyMenuItem {
    /** Key that no other item of the menu has. */
    key: string
    label: string
    icon?: UiIcon
    isDanger: boolean
    /** Runs the item. Never throws. */
    run(): void
}

export type MenuErrorHandler = (
    error: unknown,
    owner: string | undefined,
) => void

interface Entry<Context> {
    item: MenuItem<Context>
    owner?: string
    /** Counts up, so that items with the same order keep the order they came in. */
    index: number
}

export interface MenuRegistry<Context> {
    /**
     * Adds an item.
     *
     * @param owner ID of the plugin that the item belongs to.
     * @returns A function that takes the item away again.
     * @throws If the item is not complete, or its owner already has an item with the same ID.
     */
    add(item: MenuItem<Context>, owner?: string): () => void
    /** Returns the items that show in a menu about {@link context}, in their order. */
    getItems(context: Context): ReadyMenuItem[]
    readonly size: number
}

export function createMenuRegistry<Context>(
    onError?: MenuErrorHandler,
): MenuRegistry<Context> {
    const entries = new Map<string, Entry<Context>>()
    let count = 0

    const keyOf = (id: string, owner: string | undefined) =>
        `${owner ?? ''}:${id}`

    const report = (error: unknown, owner: string | undefined) => {
        try {
            onError?.(error, owner)
        } catch {}
    }

    return {
        add(item, owner) {
            if (!item || typeof item.id !== 'string' || !item.id)
                throw new Error('A menu item needs an ID')
            if (typeof item.onPress !== 'function')
                throw new Error(`The menu item "${item.id}" has no onPress`)
            if (
                typeof item.label !== 'string' &&
                typeof item.label !== 'function'
            )
                throw new Error(`The menu item "${item.id}" has no label`)

            const key = keyOf(item.id, owner)
            if (entries.has(key))
                throw new Error(`The menu item "${item.id}" already exists`)

            const entry: Entry<Context> = { item, owner, index: count++ }
            entries.set(key, entry)

            return () => {
                if (entries.get(key) === entry) entries.delete(key)
            }
        },

        getItems(context) {
            const ready: (ReadyMenuItem & { order: number; index: number })[] =
                []

            // An item that throws stays out of the menu, and the others show
            for (const [key, { item, owner, index }] of entries)
                try {
                    if (item.isVisible && item.isVisible(context) === false)
                        continue

                    const label =
                        typeof item.label === 'function'
                            ? item.label(context)
                            : item.label
                    if (typeof label !== 'string' || !label) continue

                    ready.push({
                        key: `duskcord-menu:${key}`,
                        label,
                        icon: item.icon,
                        isDanger: item.kind === 'danger',
                        order: Number.isFinite(item.order) ? item.order! : 0,
                        index,
                        run() {
                            try {
                                item.onPress(context)
                            } catch (error) {
                                report(error, owner)
                            }
                        },
                    })
                } catch (error) {
                    report(error, owner)
                }

            return ready
                .sort((a, b) => a.order - b.order || a.index - b.index)
                .map(({ order: _, index: __, ...item }) => item)
        },

        get size() {
            return entries.size
        },
    }
}
