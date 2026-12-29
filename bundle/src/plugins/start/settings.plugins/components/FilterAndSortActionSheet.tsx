import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Design } from '@duskcord/discord/design'
import { useState } from 'react'
import { t } from '../messages'
import type { AssetId } from '@duskcord/assets/types'
import type { AnyPlugin, InternalPluginMeta } from '@duskcord/plugins/_'

export interface FilterAndSortActionSheetProps {
    /** By what {@link filter} holds. Texts are functions, as they are read when they are shown. */
    filters: Record<
        string,
        {
            icon: AssetId
            label: () => string
            desc?: () => string
            filter: (p: AnyPlugin, meta: InternalPluginMeta) => boolean
        }
    >
    filter: string[]
    setFilter: (filters: string[]) => void
    matchAll: boolean
    setMatchAll: (matchAll: boolean) => void
    /** By what {@link sort} holds. */
    sorts: Record<
        string,
        [
            icon: AssetId,
            compare: (a: AnyPlugin, b: AnyPlugin) => number,
            label: () => string,
        ]
    >
    sort: string
    setSort: (fn: string) => void
    reverse: boolean
    setReverse: (reverse: boolean) => void
}

const {
    ActionSheet,
    BottomSheetTitleHeader,
    TableCheckboxRow,
    TableRadioGroup,
    TableRadioRow,
    TableRowGroup,
    TableSwitchRow,
} = Design

export default function FilterAndSortActionSheet({
    filters,
    filter,
    setFilter,
    matchAll,
    setMatchAll,
    sorts,
    sort,
    setSort,
    reverse,
    setReverse,
}: FilterAndSortActionSheetProps) {
    const [filter_, setFilter_] = useState(filter)
    const [sort_, setSort_] = useState(sort)
    const [reverse_, setReverse_] = useState(reverse)
    const [matchAll_, setMatchAll_] = useState(matchAll ?? false)

    return (
        <ActionSheet>
            <BottomSheetTitleHeader title={t.filterAndSort} />
            <TableRowGroup hasIcons title={t.filterBy}>
                {Object.entries(filters).map(([key, { icon, label, desc }]) => {
                    const checked = filter_.includes(key)

                    return (
                        <TableCheckboxRow
                            key={key}
                            icon={<TableRowAssetIcon id={icon} />}
                            label={label()}
                            subLabel={desc?.()}
                            value={key}
                            checked={checked}
                            onPress={() => {
                                const v = checked
                                    ? filter_.filter(f => f !== key)
                                    : [...filter_, key]

                                setFilter(v)
                                setFilter_(v)
                            }}
                        />
                    )
                })}
            </TableRowGroup>
            <TableRowGroup>
                <TableSwitchRow
                    label={t.matchAll}
                    subLabel={t.matchAllDescription}
                    value={matchAll_}
                    onValueChange={v => {
                        setMatchAll(v)
                        setMatchAll_(v)
                    }}
                />
            </TableRowGroup>
            <TableRadioGroup
                title={t.sortBy}
                defaultValue={sort_}
                onChange={v => {
                    setSort(v)
                    setSort_(v)
                }}
            >
                {Object.entries(sorts).map(([key, [icon, , label]]) => (
                    <TableRadioRow
                        key={key}
                        icon={<TableRowAssetIcon id={icon} />}
                        label={label()}
                        value={key}
                    />
                ))}
            </TableRadioGroup>
            <TableRowGroup>
                <TableSwitchRow
                    label={t.reverseResults}
                    value={reverse_}
                    onValueChange={v => {
                        setReverse(v)
                        setReverse_(v)
                    }}
                />
            </TableRowGroup>
        </ActionSheet>
    )
}
