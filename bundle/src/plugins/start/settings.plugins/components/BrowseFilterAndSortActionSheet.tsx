import { getAssetIdByName } from '@duskcord/assets'
import TableRowAssetIcon from '@duskcord/components/TableRowAssetIcon'
import { Design } from '@duskcord/discord/design'
import { useState } from 'react'
import { t } from '../messages'
import type { AssetId } from '@duskcord/assets/types'

const {
    ActionSheet,
    BottomSheetTitleHeader,
    TableCheckboxRow,
    TableRadioGroup,
    TableRadioRow,
    TableRowGroup,
    TableSwitchRow,
} = Design

/** Labels are functions, as they are read when they are shown. */
export const BrowseSortLabels = {
    name: () => t.sortNameAZ,
    size: () => t.sortSizeSmallest,
    newest: () => t.sortNewest,
} as const

export type BrowseSortKey = keyof typeof BrowseSortLabels

const SortIcons: Record<BrowseSortKey, AssetId> = {
    name: getAssetIdByName('IdIcon')!,
    size: getAssetIdByName('DownloadIcon')!,
    newest: getAssetIdByName('ClockIcon')!,
}

export interface BrowseFilterAndSortActionSheetProps {
    /** Repositories that currently have entries to browse. */
    repos: Array<{ url: string; name: string | null }>
    /** Checked repository URLs. */
    checked: string[]
    setChecked: (urls: string[]) => void
    sort: BrowseSortKey
    setSort: (sort: BrowseSortKey) => void
    reverse: boolean
    setReverse: (reverse: boolean) => void
}

export default function BrowseFilterAndSortActionSheet({
    repos,
    checked,
    setChecked,
    sort,
    setSort,
    reverse,
    setReverse,
}: BrowseFilterAndSortActionSheetProps) {
    const [checked_, setChecked_] = useState(checked)
    const [reverse_, setReverse_] = useState(reverse)

    return (
        <ActionSheet>
            <BottomSheetTitleHeader title={t.filterAndSort} />
            <TableRowGroup hasIcons title={t.filterByRepositories}>
                {repos.map(repo => {
                    const isChecked = checked_.includes(repo.url)

                    return (
                        <TableCheckboxRow
                            key={repo.url}
                            label={repo.name ?? repo.url}
                            subLabel={repo.name ? repo.url : undefined}
                            value={repo.url}
                            checked={isChecked}
                            onPress={() => {
                                const v = isChecked
                                    ? checked_.filter(url => url !== repo.url)
                                    : [...checked_, repo.url]

                                setChecked(v)
                                setChecked_(v)
                            }}
                        />
                    )
                })}
            </TableRowGroup>
            <TableRadioGroup
                title={t.sortBy}
                defaultValue={sort}
                onChange={v => setSort(v as BrowseSortKey)}
            >
                {Object.entries(BrowseSortLabels).map(([key, label]) => (
                    <TableRadioRow
                        key={key}
                        icon={
                            <TableRowAssetIcon
                                id={SortIcons[key as BrowseSortKey]}
                            />
                        }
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
