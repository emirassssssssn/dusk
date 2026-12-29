import ErrorBoundary from '@duskcord/components/ErrorBoundary'
import { ActionSheetActionCreators } from '@duskcord/discord/actions'
import { Design } from '@duskcord/discord/design'
import { View } from 'react-native'
import { getIconAssetId, getIconComponent } from './icons'
import { uniqueKey } from './keys'
import type { ComponentType } from 'react'
import type { UiIcon } from './icons'

export interface SheetOptions {
    /** Sheets with the same key replace each other. */
    key?: string
    /**
     * What happens to a sheet that is already open.
     * - `replace`: the new sheet takes the place of the top one.
     * - `replaceAll`: every open sheet closes.
     * - `stack`: the new sheet opens above the others, and a close shows them again.
     *
     * Defaults to what Discord does, which closes the open sheet.
     */
    stacking?: 'replace' | 'replaceAll' | 'stack'
}

const Stackings = {
    replace: 'replaceTopSheet',
    replaceAll: 'replaceAll',
    stack: 'stack',
} as const

/**
 * Opens a component as a sheet, the panel that comes up from the bottom of the screen.
 *
 * The component draws the sheet itself, usually with `Design.ActionSheet` or `Design.BottomSheet` at its root.
 * An error while it draws closes the sheet in place of the app.
 *
 * @returns The key of the sheet, for {@link closeSheet}.
 */
export function openSheet<P extends object>(
    Sheet: ComponentType<P>,
    props: P,
    { key = uniqueKey('sheet'), stacking }: SheetOptions = {},
): string {
    const GuardedSheet = (sheetProps: P) => (
        <ErrorBoundary fallback={null} onError={() => closeSheet(key)}>
            <Sheet {...sheetProps} />
        </ErrorBoundary>
    )

    ActionSheetActionCreators.openLazy(
        Promise.resolve({ default: GuardedSheet as ComponentType<any> }),
        key,
        props,
        stacking && Stackings[stacking],
    )

    return key
}

/** Closes the sheet with this key, or the open sheet without a key. */
export function closeSheet(key?: string) {
    try {
        ActionSheetActionCreators.hideActionSheet(key)
    } catch {}
}

export interface SheetAction {
    label: string
    /** Smaller text below the label. */
    subLabel?: string
    icon?: UiIcon
    /** `danger` is for an action that deletes or can't be undone. */
    kind?: 'default' | 'danger'
    isDisabled?: boolean
    /** Keeps the sheet open after a press. */
    shouldStayOpen?: boolean
    onPress(): void
}

export interface ActionsSheetOptions extends SheetOptions {
    title?: string
    subtitle?: string
    /** The rows. Lists inside the list make groups with space between them. */
    actions: (SheetAction | SheetAction[])[]
}

/**
 * Opens a sheet with a list of actions to choose from.
 *
 * @returns The key of the sheet, for {@link closeSheet}.
 */
export function showActionsSheet({
    title,
    subtitle,
    actions,
    ...options
}: ActionsSheetOptions): string {
    const key = options.key ?? uniqueKey('actions')

    return openSheet(
        ActionsSheet,
        { title, subtitle, groups: groupActions(actions), sheetKey: key },
        { ...options, key },
    )
}

/** Puts loose actions that follow each other into one group. */
export function groupActions(
    actions: (SheetAction | SheetAction[])[],
): SheetAction[][] {
    const groups: SheetAction[][] = []
    let loose: SheetAction[] | undefined

    for (const action of actions)
        if (Array.isArray(action)) {
            loose = undefined
            if (action.length) groups.push(action)
        } else {
            if (!loose) groups.push((loose = []))
            loose.push(action)
        }

    return groups
}

function ActionsSheet({
    title,
    subtitle,
    groups,
    sheetKey,
}: {
    title?: string
    subtitle?: string
    groups: SheetAction[][]
    sheetKey: string
}) {
    return (
        <Design.ActionSheet
            header={
                title ? (
                    <Design.BottomSheetTitleHeader
                        title={title}
                        subtitle={subtitle}
                    />
                ) : undefined
            }
        >
            <View style={{ gap: 12, paddingBottom: 16 }}>
                {groups.map((group, index) => (
                    <Design.TableRowGroup
                        // Groups of one sheet never change places
                        key={index}
                        hasIcons={group.some(action => action.icon)}
                    >
                        {group.map((action, row) => (
                            <Design.TableRow
                                // Rows of one sheet never change places
                                key={row}
                                label={action.label}
                                subLabel={action.subLabel}
                                icon={renderIcon(action)}
                                variant={action.kind}
                                disabled={action.isDisabled}
                                onPress={() => {
                                    if (!action.shouldStayOpen)
                                        closeSheet(sheetKey)
                                    action.onPress()
                                }}
                            />
                        ))}
                    </Design.TableRowGroup>
                ))}
            </View>
        </Design.ActionSheet>
    )
}

function renderIcon({ icon, kind }: SheetAction) {
    const IconComponent = getIconComponent(icon)
    const source = IconComponent ? undefined : getIconAssetId(icon)
    if (!IconComponent && source === undefined) return

    return (
        <Design.TableRow.Icon
            IconComponent={IconComponent}
            source={source}
            variant={kind === 'danger' ? 'danger' : 'default'}
        />
    )
}
